import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { AppState, Platform } from "react-native";
import * as Linking from "expo-linking";
import { io, type Socket } from "socket.io-client";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { getApiBaseUrl } from "@/constants/oauth";
import type { Me, Conversation } from "@/shared/chat";
import { api, setAccessToken } from "./chat-api";
import { getSupabase } from "./supabase";
interface ChatContextValue {
  client: SupabaseClient | null;
  session: Session | null;
  me: Me | null;
  conversations: Conversation[];
  booting: boolean;
  error: string | null;
  setError: (s: string | null) => void;
  refresh: () => Promise<void>;
  reloadMe: () => Promise<void>;
  retry: () => void;
  logout: () => Promise<void>;
  socket: Socket | null;
  revision: number;
  connected: boolean;
  recovering: boolean;
  setRecovering: (v: boolean) => void;
}
const ChatContext = createContext<ChatContextValue>(null as never);
export function ChatProvider({ children }: { children: React.ReactNode }) {
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [booting, setBooting] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [revision, setRevision] = useState(0);
  const [connected, setConnected] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);
  const reloadMe = useCallback(async () => {
    const g = generation.current;
    const data = await api<Me>("/me");
    if (g === generation.current) setMe(data);
  }, []);
  const refresh = useCallback(async () => {
    const g = generation.current;
    const data = await api<Conversation[]>("/conversations");
    if (g === generation.current) setConversations(data);
  }, []);
  useEffect(() => {
    let active = true;
    let cleanup = () => {};
    (async () => {
      try {
        setBooting(true);
        setError(null);
        const sb = await getSupabase();
        if (!active) return;
        setClient(sb);
        const apply = (next: Session | null) => {
          generation.current++;
          setAccessToken(next?.access_token ?? null);
          setSession(next);
          if (!next) {
            setMe(null);
            setConversations([]);
            setRecovering(false);
          }
        };
        const { data } = sb.auth.onAuthStateChange((event, next) => {
          if (!active) return;
          apply(next);
          if (event === "PASSWORD_RECOVERY") setRecovering(true);
        });
        cleanup = () => data.subscription.unsubscribe();
        const result = await sb.auth.getSession();
        if (result.error) throw result.error;
        if (active) apply(result.data.session);
        const handleUrl = async (url: string) => {
          try {
            const parsed = new URL(url);
            if (parsed.searchParams.get("error_description"))
              throw new Error(parsed.searchParams.get("error_description")!);
            const code = parsed.searchParams.get("code");
            const hash = new URLSearchParams(parsed.hash.replace(/^#/, ""));
            if (code) {
              const r = await sb.auth.exchangeCodeForSession(code);
              if (r.error) throw r.error;
              if (parsed.searchParams.get("recovery") === "1")
                setRecovering(true);
            } else if (hash.get("access_token") && hash.get("refresh_token")) {
              const r = await sb.auth.setSession({
                access_token: hash.get("access_token")!,
                refresh_token: hash.get("refresh_token")!,
              });
              if (r.error) throw r.error;
              if (hash.get("type") === "recovery") setRecovering(true);
            }
            if (Platform.OS === "web" && (code || hash.get("access_token")))
              window.history.replaceState({}, "", parsed.pathname);
          } catch (e) {
            if (active)
              setError(
                e instanceof Error
                  ? e.message
                  : "This sign-in link could not be opened.",
              );
          }
        };
        // Do not hold the first screen hostage while the OS checks for a
        // deep-link. Normal launches have no link, and this lookup can be
        // noticeably slow on a cold native start.
        void Linking.getInitialURL()
          .then((initial) => {
            if (initial) void handleUrl(initial);
          })
          .catch(() => {});
        if (
          Platform.OS === "web" &&
          typeof window !== "undefined" &&
          (window.location.search.includes("code=") ||
            window.location.hash.includes("access_token="))
        )
          void handleUrl(window.location.href);
        const links = Linking.addEventListener(
          "url",
          ({ url }) => void handleUrl(url),
        );
        const prev = cleanup;
        cleanup = () => {
          prev();
          links.remove();
        };
      } catch (e) {
        if (active)
          setError(e instanceof Error ? e.message : "Could not connect.");
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
      cleanup();
    };
  }, [attempt]);
  useEffect(() => {
    if (!client) return;
    const syncAutoRefresh = (state: string | null | undefined) => {
      if (state === "active") client.auth.startAutoRefresh();
      else client.auth.stopAutoRefresh();
    };
    syncAutoRefresh(AppState.currentState);
    const subscription = AppState.addEventListener("change", syncAutoRefresh);
    return () => {
      subscription.remove();
      client.auth.stopAutoRefresh();
    };
  }, [client]);
  useEffect(() => {
    if (!session || !client) return;
    let active = true;
    setError(null);
    void Promise.all([reloadMe(), refresh()]).catch((e) => {
      if (active) setError(e.message);
    });
    const s = io(getApiBaseUrl() || undefined, {
      path: "/api/socket.io",
      auth: { token: session.access_token },
      transports: ["polling", "websocket"],
      reconnection: true,
    });
    setSocket(s);
    s.on("connect", () => {
      setConnected(true);
      setRevision((v) => v + 1);
      void refresh().catch(() => {});
    });
    s.on("disconnect", () => setConnected(false));
    s.on("changed", () => {
      setRevision((v) => v + 1);
      void refresh().catch(() => {});
    });
    s.on("presence", () => {
      setRevision((v) => v + 1);
      void refresh().catch(() => {});
    });
    const timer = setInterval(() => {
      if (AppState.currentState === "active") {
        setRevision((v) => v + 1);
        void refresh().catch(() => {});
      }
    }, 20000);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void (async () => {
          // A mobile app may have been suspended past the access-token lifetime.
          // Refresh before reconnecting Socket.IO so the server never sees a stale token.
          const result = await client.auth.refreshSession();
          if (!active || result.error) {
            if (active && result.error)
              setError("Your session could not be refreshed. Please try again.");
            return;
          }
          s.connect();
          setRevision((v) => v + 1);
          void refresh().catch(() => {});
        })();
      } else {
        s.disconnect();
      }
    });
    return () => {
      active = false;
      clearInterval(timer);
      subscription.remove();
      s.disconnect();
      setSocket(null);
      setConnected(false);
    };
  }, [client, session?.access_token, reloadMe, refresh]);
  const logout = async () => {
    setError(null);
    const result = await client?.auth.signOut();
    if (result?.error) throw result.error;
    generation.current++;
    setAccessToken(null);
    setSession(null);
    setMe(null);
    setConversations([]);
  };
  return (
    <ChatContext.Provider
      value={{
        client,
        session,
        me,
        conversations,
        booting,
        error,
        setError,
        refresh,
        reloadMe,
        retry: () => setAttempt((v) => v + 1),
        logout,
        socket,
        revision,
        connected,
        recovering,
        setRecovering,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
}
export function useChat() {
  return useContext(ChatContext);
}
export function authRedirect(recovery = false) {
  if (Platform.OS === "web" && typeof window !== "undefined")
    return `${window.location.origin}/reset-password${recovery ? "?recovery=1" : ""}`;
  return Linking.createURL("/reset-password", {
    queryParams: recovery ? { recovery: "1" } : undefined,
  });
}
