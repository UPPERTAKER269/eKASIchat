import { Platform } from "react-native";
import Dexie, { type Table } from "dexie";
import * as SQLite from "expo-sqlite";
import * as FileSystem from "expo-file-system/legacy";
import type { Message } from "@/shared/chat";

export type LocalMessage = Message & {
  localId: string;
  localMediaUri?: string | null;
  syncState: "pending" | "synced";
};

type LocalMedia = { messageId: string; uri: string; blob?: Blob };

const schema = {
  localId: "&localId",
  conversationId: "conversationId",
  createdAt: "createdAt",
};

class WebChatDatabase extends Dexie {
  messages!: Table<LocalMessage, string>;
  media!: Table<LocalMedia, string>;
  constructor() {
    super("ekasichat-local");
    this.version(1).stores({
      messages: "&localId, conversationId, createdAt",
      media: "&messageId",
    });
  }
}

let webDb: WebChatDatabase | null = null;
let nativeDb: SQLite.SQLiteDatabase | null = null;
let nativeReady: Promise<SQLite.SQLiteDatabase> | null = null;

async function getNativeDb() {
  if (nativeDb) return nativeDb;
  if (!nativeReady) {
    nativeReady = (async () => {
      const db = await SQLite.openDatabaseAsync("ekasichat-local.db");
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS local_messages (
          localId TEXT PRIMARY KEY NOT NULL,
          conversationId INTEGER NOT NULL,
          senderId INTEGER NOT NULL,
          payload TEXT NOT NULL,
          createdAt TEXT NOT NULL,
          syncState TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS local_messages_conversation_idx
          ON local_messages (conversationId, createdAt);
        CREATE TABLE IF NOT EXISTS local_media (
          messageId TEXT PRIMARY KEY NOT NULL,
          uri TEXT NOT NULL
        );
      `);
      nativeDb = db;
      return db;
    })();
  }
  return nativeReady;
}

function getWebDb() {
  return (webDb ??= new WebChatDatabase());
}

export function newLocalId() {
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function putLocalMessage(message: LocalMessage) {
  if (Platform.OS === "web") {
    await getWebDb().messages.put(message);
    return;
  }
  const db = await getNativeDb();
  await db.runAsync(
    `INSERT OR REPLACE INTO local_messages
      (localId, conversationId, senderId, payload, createdAt, syncState)
      VALUES (?, ?, ?, ?, ?, ?)`,
    message.localId,
    message.conversationId,
    message.senderId,
    JSON.stringify(message),
    message.createdAt,
    message.syncState,
  );
}

export async function listLocalMessages(conversationId: number) {
  if (Platform.OS === "web") {
    return getWebDb().messages
      .where("conversationId")
      .equals(conversationId)
      .sortBy("createdAt");
  }
  const db = await getNativeDb();
  const rows = await db.getAllAsync<{ payload: string }>(
    "SELECT payload FROM local_messages WHERE conversationId = ? ORDER BY createdAt ASC",
    conversationId,
  );
  return rows.map((row) => JSON.parse(row.payload) as LocalMessage);
}

export async function removeLocalMessage(localId: string) {
  if (Platform.OS === "web") {
    await getWebDb().messages.delete(localId);
    return;
  }
  const db = await getNativeDb();
  await db.runAsync("DELETE FROM local_messages WHERE localId = ?", localId);
}

export async function clearLocalMessages() {
  if (Platform.OS === "web") {
    await getWebDb().messages.clear();
    return;
  }
  const db = await getNativeDb();
  await db.runAsync("DELETE FROM local_messages");
}

export async function getCachedMedia(messageId: number) {
  const key = String(messageId);
  if (Platform.OS === "web") {
    const row = await getWebDb().media.get(key);
    if (!row) return null;
    return row.blob ? URL.createObjectURL(row.blob) : row.uri;
  }
  const db = await getNativeDb();
  const rows = await db.getAllAsync<{ uri: string }>(
    "SELECT uri FROM local_media WHERE messageId = ?",
    key,
  );
  return rows[0]?.uri ?? null;
}

export async function cacheMedia(messageId: number, remoteUri: string) {
  const existing = await getCachedMedia(messageId);
  if (existing) return existing;
  const key = String(messageId);
  if (Platform.OS === "web") {
    const response = await fetch(remoteUri);
    if (!response.ok) throw new Error("Unable to cache media locally.");
    const blob = await response.blob();
    await getWebDb().media.put({ messageId: key, uri: remoteUri, blob });
    return URL.createObjectURL(blob);
  }
  const directory = `${FileSystem.documentDirectory ?? ""}ekasi-media/`;
  await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
  const target = `${directory}${key.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
  const downloaded = await FileSystem.downloadAsync(remoteUri, target);
  const db = await getNativeDb();
  await db.runAsync(
    "INSERT OR REPLACE INTO local_media (messageId, uri) VALUES (?, ?)",
    key,
    downloaded.uri,
  );
  return downloaded.uri;
}
