import "react-native-url-polyfill/auto";
import { AppState, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import Constants from "expo-constants";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { api } from "./chat-api";
import type { AuthConfig } from "@/shared/chat";

const secureStorage = {
  async getItem(key: string) {
    const count = Number(await SecureStore.getItemAsync(`${key}.count`));
    if (!count) return null;
    const chunks = await Promise.all(
      Array.from({ length: count }, (_, i) =>
        SecureStore.getItemAsync(`${key}.${i}`),
      ),
    );
    return chunks.every((v) => v !== null) ? chunks.join("") : null;
  },
  async setItem(key: string, value: string) {
    await this.removeItem(key);
    const parts = value.match(/[\s\S]{1,1800}/g) ?? [];
    await Promise.all(
      parts.map((part, i) => SecureStore.setItemAsync(`${key}.${i}`, part)),
    );
    await SecureStore.setItemAsync(`${key}.count`, String(parts.length));
  },
  async removeItem(key: string) {
    const count = Number(await SecureStore.getItemAsync(`${key}.count`));
    await Promise.all(
      Array.from({ length: count }, (_, i) =>
        SecureStore.deleteItemAsync(`${key}.${i}`),
      ),
    );
    await SecureStore.deleteItemAsync(`${key}.count`);
  },
};
let client: SupabaseClient | null = null;
let pending: Promise<SupabaseClient> | null = null;
const bundledConfig = (Constants.expoConfig?.extra ?? {}) as {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
};
// The APK receives only the public Supabase URL and publishable/anon key through
// Expo extra. SUPABASE_SERVICE_ROLE_KEY is never read by this module.
export async function getSupabase(): Promise<SupabaseClient> {
  if (client) return client;
  if (pending) return pending;
  pending = (async () => {
    const config =
      bundledConfig.supabaseUrl && bundledConfig.supabaseAnonKey
        ? {
            configured: true,
            url: bundledConfig.supabaseUrl,
            anonKey: bundledConfig.supabaseAnonKey,
          }
        : await api<AuthConfig>("/auth/config");
    if (!config.configured)
      throw new Error(
        "Supabase sign-in is not connected. Please check your project settings.",
      );
    client = createClient(config.url, config.anonKey, {
      auth: {
        storage: Platform.OS === "web" ? AsyncStorage : secureStorage,
        storageKey: "ekasichat.auth",
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        flowType: "pkce",
      },
    });
    if (Platform.OS !== "web") {
      if (AppState.currentState === "active") client.auth.startAutoRefresh();
      AppState.addEventListener("change", (state) => {
        if (state === "active") client?.auth.startAutoRefresh();
        else client?.auth.stopAutoRefresh();
      });
    }
    return client;
  })();
  try {
    return await pending;
  } finally {
    pending = null;
  }
}
