import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Conversation, Message, PublicUser } from "@/shared/chat";
import { api, uploadAsset } from "@/lib/chat-api";
import { useChat } from "@/lib/chat-context";
import {
  Avatar,
  Button,
  C,
  EmptyMark,
  Field,
  Icon,
  IconButton,
  Notice,
  Sheet,
  s,
} from "./ui";
import { ProfileSheet, UserRow, UserSearch } from "./PeopleScreen";
import { AttachmentPicker, MessageMedia } from "./ChatMedia";
import { VoiceRecorder } from "./VoiceRecorder";
import { useCall } from "@/lib/call-context";
import { getChatWallpaper, type ChatWallpaper } from "@/lib/chat-wallpapers";
import { ChatWallpaperSheet } from "./ChatWallpaper";
import {
  listLocalMessages,
  cacheMedia,
  newLocalId,
  putLocalMessage,
  removeLocalMessage,
  type LocalMessage,
} from "@/lib/local-chat";
function messageDay(date: string) {
  const d = new Date(date);
  return d.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: d.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined,
  });
}
function Bubble({
  message,
  own,
  group,
  showDay,
}: {
  message: Message;
  own: boolean;
  group: boolean;
  showDay: boolean;
}) {
  return (
    <View>
      {showDay && (
        <View style={{ alignItems: "center", paddingVertical: 20 }}>
          <Text
            style={{
              fontSize: 10,
              color: C.muted,
              backgroundColor: "#ECEFE5",
              borderRadius: 20,
              paddingVertical: 6,
              paddingHorizontal: 13,
            }}
          >
            {messageDay(message.createdAt)}
          </Text>
        </View>
      )}
      <View
        style={{
          alignItems: own ? "flex-end" : "flex-start",
          marginBottom: 9,
          paddingHorizontal: 20,
        }}
      >
        <View
          style={{
            maxWidth: "85%",
            minWidth: 88,
            backgroundColor: own ? C.green : C.white,
            borderRadius: 20,
            borderBottomRightRadius: own ? 5 : 20,
            borderBottomLeftRadius: own ? 20 : 5,
            padding: 13,
            borderWidth: own ? 0 : 1,
            borderColor: C.line,
          }}
        >
          {group && !own && (
            <Text
              style={{
                fontSize: 10,
                color: C.forest,
                fontWeight: "700",
                marginBottom: 6,
              }}
            >
              {message.sender.name}
            </Text>
          )}
          {message.kind !== "text" && <MessageMedia message={message} />}{" "}
          {!!message.text && (
            <Text style={{ fontSize: 15, lineHeight: 22, color: C.ink }}>
              {message.text}
            </Text>
          )}
          <View
            style={{
              flexDirection: "row",
              justifyContent: "flex-end",
              alignItems: "center",
              gap: 5,
              marginTop: 5,
            }}
          >
            <Text style={{ fontSize: 9, color: own ? "#4C6544" : C.muted }}>
              {new Date(message.createdAt).toLocaleTimeString(undefined, {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </Text>
            {own && (
              <Icon
                name={
                  message.status === "sent" ? "checkmark" : "checkmark-done"
                }
                size={13}
                color={message.status === "read" ? "#285F9B" : "#607852"}
              />
            )}
          </View>
        </View>
      </View>
    </View>
  );
}
export default function ConversationScreen({
  initial,
  onBack,
  onOpen,
}: {
  initial: Conversation;
  onBack: () => void;
  onOpen: (c: Conversation) => void;
}) {
  const { me, socket, revision, refresh } = useChat();
  const { startCall, activeCall, incomingCall } = useCall();
  const [c, setC] = useState(initial);
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState(false);
  const [profile, setProfile] = useState<PublicUser | null>(null);
  const [typing, setTyping] = useState<number[]>([]);
  const [wallpaper, setWallpaper] = useState<ChatWallpaper | null>(null);
  const [wallpaperOpen, setWallpaperOpen] = useState(false);
  const list = useRef<FlatList<Message>>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timeouts = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const insets = useSafeAreaInsets();
  const alive = useRef(true);
  useEffect(() => {
    void getChatWallpaper(initial.id).then(setWallpaper);
  }, [initial.id]);
  const load = useCallback(async () => {
    const local = await listLocalMessages(initial.id);
    if (alive.current && local.length) {
      setMessages((old) => {
        const remote = old.filter((m) => !m.localId);
        return [...remote, ...local].sort((a, b) =>
          a.createdAt.localeCompare(b.createdAt),
        );
      });
      setLoading(false);
    }
    const [conversation, rows] = await Promise.all([
      api<Conversation>(`/conversations/${initial.id}`),
      api<Message[]>(`/conversations/${initial.id}/messages`),
    ]);
    if (!alive.current) return;
    const localRows = await Promise.all(
      rows.map(async (message) => {
        let localMediaUri: string | null = null;
        if (message.mediaUrl) {
          try {
            localMediaUri = await cacheMedia(message.id, message.mediaUrl);
          } catch {
            // Do not acknowledge an attachment until its local download succeeds.
          }
        }
        const saved = {
          ...message,
          localMediaUri,
          localId: `remote-${message.id}`,
          syncState: "synced" as const,
        };
        await putLocalMessage(saved);
        if (message.senderId !== me?.id && (!message.mediaUrl || localMediaUri)) {
          await api(`/conversations/${initial.id}/messages/${message.id}/ack`, {
            method: "POST",
            body: {},
          });
        }
        return saved;
      }),
    );
    setC(conversation);
    setMessages((old) => {
      const pending = old.filter((m) => m.localId);
      const earlier = old.filter((m) => !m.localId && rows[0] && m.id < rows[0].id);
      return [...earlier, ...localRows, ...pending].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt),
      );
    });
    setHasOlder(localRows.length === 60);
    setLoading(false);
    if (AppState.currentState === "active")
      await api(`/conversations/${initial.id}/read`, {
        method: "POST",
        body: {},
      });
  }, [initial.id, me?.id]);
  useEffect(() => {
    alive.current = true;
    setMessages([]);
    setLoading(true);
    setError("");
    void load().catch((e) => {
      if (alive.current) {
        setError(e.message);
        setLoading(false);
      }
    });
    return () => {
      alive.current = false;
    };
  }, [load]);
  useEffect(() => {
    if (loading) return;
    void load().catch((e) => {
      if (alive.current) setError(e.message);
    });
  }, [revision, load]);
  useEffect(() => {
    const handler = (event: {
      conversationId: number;
      userId: number;
      isTyping: boolean;
    }) => {
      if (event.conversationId !== initial.id || event.userId === me?.id)
        return;
      clearTimeout(timeouts.current[event.userId]);
      setTyping((rows) =>
        event.isTyping
          ? [...rows.filter((v) => v !== event.userId), event.userId]
          : rows.filter((v) => v !== event.userId),
      );
      if (event.isTyping)
        timeouts.current[event.userId] = setTimeout(
          () => setTyping((rows) => rows.filter((v) => v !== event.userId)),
          5000,
        );
    };
    socket?.on("typing", handler);
    return () => {
      socket?.off("typing", handler);
      socket?.emit("typing", { conversationId: initial.id, isTyping: false });
      Object.values(timeouts.current).forEach(clearTimeout);
      if (typingTimer.current) clearTimeout(typingTimer.current);
    };
  }, [socket, initial.id, me?.id]);
  const sent = async () => {
    setError("");
    await load();
    await refresh();
    setTimeout(() => list.current?.scrollToEnd({ animated: true }), 80);
  };
  async function send() {
    const value = text.trim();
    if (!value || busy) return;
    setBusy(true);
    setError("");
    const localId = newLocalId();
    const optimistic: LocalMessage = {
      localId,
      id: -Date.now(),
      conversationId: c.id,
      senderId: me!.id,
      sender: me!,
      kind: "text",
      text: value,
      mediaUrl: null,
      fileName: null,
      duration: null,
      createdAt: new Date().toISOString(),
      status: "sent",
      syncState: "pending",
    };
    try {
      await putLocalMessage(optimistic);
      setMessages((old) => [...old, optimistic]);
      setText("");
      await api(`/conversations/${c.id}/messages`, {
        method: "POST",
        body: { kind: "text", text: value },
      });
      await removeLocalMessage(localId);
      socket?.emit("typing", { conversationId: c.id, isTyping: false });
      await sent();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function changeText(value: string) {
    setText(value);
    socket?.emit("typing", { conversationId: c.id, isTyping: !!value });
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(
      () => socket?.emit("typing", { conversationId: c.id, isTyping: false }),
      2000,
    );
  }
  async function older() {
    if (!messages.length) return;
    setLoadingMore(true);
    try {
      const rows = await api<Message[]>(
        `/conversations/${c.id}/messages?before=${messages[0].id}`,
      );
      setMessages((old) => [
        ...rows.filter((r) => !old.some((m) => m.id === r.id)),
        ...old,
      ]);
      setHasOlder(rows.length === 60);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingMore(false);
    }
  }
  const subtitle = typing.length
    ? `${c.kind === "group" ? "Someone is" : "is"} typing…`
    : c.kind === "group"
      ? `${c.members.length} people · your shared space`
      : c.peer?.online
        ? "Online now"
        : c.peer?.lastSeen
          ? `Last seen ${new Date(c.peer.lastSeen).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`
          : "Private conversation";
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: wallpaper?.color ?? C.bg }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={0}
    >
      <View
        style={{
          paddingTop: Math.max(insets.top, 14),
          backgroundColor: C.white,
          borderBottomWidth: 1,
          borderColor: C.line,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 10,
            paddingBottom: 14,
          }}
        >
          <IconButton
            name="arrow-back"
            label="Back to chats"
            onPress={onBack}
          />
          <Pressable
            style={[s.row, { flex: 1, gap: 11 }]}
            onPress={() =>
              c.kind === "group" ? setInfo(true) : setProfile(c.peer)
            }
          >
            <Avatar
              name={c.name}
              url={c.avatarUrl}
              size={43}
              online={c.peer?.online}
              group={c.kind === "group"}
            />
            <View style={{ flex: 1, gap: 4 }}>
              <Text
                numberOfLines={1}
                style={{ fontSize: 16, fontWeight: "700", color: C.ink }}
              >
                {c.name}
              </Text>
              <Text
                numberOfLines={1}
                style={{
                  fontSize: 10,
                  color: typing.length ? C.forest : C.muted,
                }}
              >
                {subtitle}
              </Text>
            </View>
          </Pressable>
          {c.kind === "direct" && (
            <>
              <IconButton
                name="call-outline"
                label={`Voice call ${c.name}`}
                disabled={!!activeCall || !!incomingCall}
                onPress={() => void startCall(c, "audio")}
              />
              <IconButton
                name="videocam-outline"
                label={`Video call ${c.name}`}
                disabled={!!activeCall || !!incomingCall}
                onPress={() => void startCall(c, "video")}
              />
            </>
          )}
          <IconButton
            name="color-palette-outline"
            label="Change chat wallpaper"
            onPress={() => setWallpaperOpen(true)}
          />
          <IconButton
            name="information-circle-outline"
            label="Conversation details"
            onPress={() =>
              c.kind === "group" ? setInfo(true) : setProfile(c.peer)
            }
          />
        </View>
      </View>
      {!!error && (
        <View style={{ padding: 12 }}>
          <Notice error text={error} />
          <Pressable
            onPress={() =>
              void load()
                .then(() => setError(""))
                .catch((e) => setError(e.message))
            }
            style={{ padding: 10 }}
          >
            <Text style={{ color: C.forest, fontWeight: "600", fontSize: 12 }}>
              Retry connection
            </Text>
          </Pressable>
        </View>
      )}
      {loading ? (
        <ActivityIndicator color={C.forest} style={{ flex: 1 }} />
      ) : (
        <FlatList
          ref={list}
          style={{ backgroundColor: wallpaper?.color ?? C.bg }}
          data={messages}
          keyExtractor={(m) => m.localId ?? String(m.id)}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 18 }}
          onLayout={() => list.current?.scrollToEnd({ animated: false })}
          ListHeaderComponent={
            <>
              {hasOlder && (
                <Pressable
                  onPress={() => void older()}
                  disabled={loadingMore}
                  style={{ alignSelf: "center", padding: 18 }}
                >
                  <Text
                    style={{ fontSize: 12, color: C.forest, fontWeight: "600" }}
                  >
                    {loadingMore ? "Loading…" : "Earlier messages"}
                  </Text>
                </Pressable>
              )}
              {messages.length > 0 && (
                <Text
                  style={{
                    fontSize: 10,
                    lineHeight: 16,
                    color: C.muted,
                    textAlign: "center",
                    padding: 18,
                  }}
                >
                  Only the people in this conversation can access it.
                </Text>
              )}
            </>
          }
          ListEmptyComponent={
            <View
              style={{
                flex: 1,
                justifyContent: "center",
                alignItems: "center",
                padding: 40,
              }}
            >
              <EmptyMark small />
              <Text
                style={{
                  fontSize: 23,
                  fontWeight: "700",
                  color: C.ink,
                  textAlign: "center",
                }}
              >
                Every connection starts{"\n"}with a hello.
              </Text>
              <Text style={[s.body, { textAlign: "center", marginTop: 12 }]}>
                No messages here yet. Say something to{" "}
                {c.kind === "group"
                  ? "your group"
                  : c.peer?.name || "your person"}
                .
              </Text>
            </View>
          }
          renderItem={({ item, index }) => (
            <Bubble
              message={item}
              own={item.senderId === me?.id}
              group={c.kind === "group"}
              showDay={
                index === 0 ||
                messageDay(messages[index - 1].createdAt) !==
                  messageDay(item.createdAt)
              }
            />
          )}
        />
      )}
      <View
        style={{
          paddingHorizontal: 12,
          paddingTop: 12,
          paddingBottom: Math.max(insets.bottom, 14),
          borderTopWidth: 1,
          borderColor: C.line,
          backgroundColor: C.white,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 7 }}>
          <AttachmentPicker
            conversationId={c.id}
            onSent={() => void sent().catch((e) => setError(e.message))}
            onError={setError}
            disabled={busy}
          />
          <TextInput
            accessibilityLabel="Message"
            placeholder="Say something…"
            placeholderTextColor={C.muted}
            value={text}
            onChangeText={changeText}
            multiline
            maxLength={10000}
            style={{
              flex: 1,
              maxHeight: 120,
              minHeight: 46,
              backgroundColor: C.bg,
              borderRadius: 22,
              paddingHorizontal: 17,
              paddingVertical: 13,
              color: C.ink,
              fontSize: 14,
            }}
          />
          {text.trim() ? (
            <IconButton
              name="arrow-up"
              label="Send message"
              disabled={busy}
              style={{ backgroundColor: C.green, width: 46, height: 46 }}
              onPress={() => void send()}
            />
          ) : (
            <VoiceRecorder
              conversationId={c.id}
              onSent={() => void sent().catch((e) => setError(e.message))}
              onError={setError}
              disabled={busy}
            />
          )}
        </View>
        {busy && (
          <Text
            style={{
              fontSize: 10,
              color: C.muted,
              paddingTop: 7,
              textAlign: "right",
            }}
          >
            Sending…
          </Text>
        )}
      </View>
      <GroupInfo
        conversation={c}
        visible={info}
        onClose={() => setInfo(false)}
        onRefresh={() => void load().catch((e) => setError(e.message))}
      />
      <ProfileSheet
        user={profile}
        onClose={() => setProfile(null)}
        onOpen={onOpen}
      />
      {wallpaper && (
        <ChatWallpaperSheet
          conversationId={c.id}
          visible={wallpaperOpen}
          selected={wallpaper}
          onClose={() => setWallpaperOpen(false)}
          onChange={setWallpaper}
        />
      )}
    </KeyboardAvoidingView>
  );
}
function GroupInfo({
  conversation: c,
  visible,
  onClose,
  onRefresh,
}: {
  conversation: Conversation;
  visible: boolean;
  onClose: () => void;
  onRefresh: () => void;
}) {
  const { me, refresh } = useChat();
  const [name, setName] = useState(c.name);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<PublicUser | null>(null);
  useEffect(() => {
    setName(c.name);
    setError("");
  }, [c.name, visible]);
  const admin = c.adminId === me?.id;
  async function update(body: unknown) {
    setBusy(true);
    try {
      await api(`/conversations/${c.id}`, { method: "PATCH", body });
      await refresh();
      onRefresh();
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function photo() {
    try {
      const p = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
      });
      if (p.canceled) return;
      setBusy(true);
      const a = p.assets[0];
      const upload = await uploadAsset({
        uri: a.uri,
        fileName: a.fileName ?? "group.jpg",
        mimeType: a.mimeType ?? "image/jpeg",
        purpose: "avatar",
      });
      await update({ avatarKey: upload.key });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function member(u: PublicUser, add: boolean) {
    setBusy(true);
    try {
      await api(`/conversations/${c.id}/members${add ? "" : `/${u.id}`}`, {
        method: add ? "POST" : "DELETE",
        ...(add ? { body: { userId: u.id } } : {}),
      });
      setRemoving(null);
      setAdding(false);
      await refresh();
      onRefresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet visible={visible} title="Your group" onClose={onClose}>
      <View style={{ alignItems: "center", gap: 12 }}>
        <Avatar name={c.name} url={c.avatarUrl} group size={82} />
        {admin && (
          <Pressable
            onPress={() => void photo()}
            disabled={busy}
            style={{ padding: 8 }}
          >
            <Text style={{ fontSize: 12, color: C.forest, fontWeight: "600" }}>
              Change group photo
            </Text>
          </Pressable>
        )}
      </View>
      {admin ? (
        <>
          <Field
            label="GROUP NAME"
            value={name}
            onChangeText={setName}
            maxLength={100}
          />
          <Button
            title="Save group name"
            secondary
            busy={busy}
            onPress={() => void update({ name: name.trim() })}
          />
        </>
      ) : (
        <Text
          style={{
            fontSize: 23,
            fontWeight: "700",
            textAlign: "center",
            color: C.ink,
          }}
        >
          {c.name}
        </Text>
      )}
      {!!error && <Notice error text={error} />}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <Text style={s.eyebrow}>{c.members.length} MEMBERS</Text>
        {admin && (
          <Pressable
            disabled={busy}
            onPress={() => setAdding((v) => !v)}
            style={{ padding: 8 }}
          >
            <Text style={{ fontSize: 12, fontWeight: "600", color: C.forest }}>
              {adding ? "Done" : "+ Add people"}
            </Text>
          </Pressable>
        )}
      </View>
      {adding && (
        <UserSearch
          excludeIds={c.members.map((u) => u.id)}
          onSelect={(u) => {
            if (!busy) void member(u, true);
          }}
        />
      )}
      {c.members.map((u) => (
        <UserRow
          key={u.id}
          user={u}
          onPress={() => {
            if (admin && u.id !== me?.id) setRemoving(u);
          }}
          trailing={
            <Text style={{ fontSize: 10, color: C.muted }}>
              {u.id === c.adminId ? "ADMIN" : admin ? "Remove" : ""}
            </Text>
          }
        />
      ))}
      {removing && (
        <View
          style={{
            gap: 12,
            padding: 16,
            backgroundColor: "#FCEEE9",
            borderRadius: 16,
          }}
        >
          <Text style={{ fontSize: 13, color: C.red }}>
            Remove {removing.name} from this group? They will lose access to
            this conversation.
          </Text>
          <Button
            title="Remove member"
            busy={busy}
            onPress={() => void member(removing, false)}
          />
          <Button
            title="Keep in group"
            secondary
            onPress={() => setRemoving(null)}
          />
        </View>
      )}
      <Text style={{ fontSize: 11, color: C.muted, lineHeight: 18 }}>
        Only the group creator can change details and manage members.
      </Text>
    </Sheet>
  );
}
