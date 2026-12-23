import * as FileSystem from "expo-file-system/legacy";
import * as SQLite from "expo-sqlite";
import type { Message } from "@/shared/chat";

export type LocalMessage = Message & {
  localId: string;
  localMediaUri?: string | null;
  syncState: "pending" | "synced";
};

let nativeDb: SQLite.SQLiteDatabase | null = null;
let nativeReady: Promise<SQLite.SQLiteDatabase> | null = null;

async function getDb() {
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

export function newLocalId() {
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function putLocalMessage(message: LocalMessage) {
  const db = await getDb();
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
  const db = await getDb();
  const rows = await db.getAllAsync<{ payload: string }>(
    "SELECT payload FROM local_messages WHERE conversationId = ? ORDER BY createdAt ASC",
    conversationId,
  );
  return rows.map((row) => JSON.parse(row.payload) as LocalMessage);
}

export async function removeLocalMessage(localId: string) {
  const db = await getDb();
  await db.runAsync("DELETE FROM local_messages WHERE localId = ?", localId);
}

export async function clearLocalMessages() {
  const db = await getDb();
  await db.runAsync("DELETE FROM local_messages");
}

export async function getCachedMedia(messageId: number) {
  const db = await getDb();
  const rows = await db.getAllAsync<{ uri: string }>(
    "SELECT uri FROM local_media WHERE messageId = ?",
    String(messageId),
  );
  return rows[0]?.uri ?? null;
}

export async function cacheMedia(messageId: number, remoteUri: string) {
  const existing = await getCachedMedia(messageId);
  if (existing) return existing;
  const directory = `${FileSystem.documentDirectory ?? ""}ekasi-media/`;
  await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
  const target = `${directory}${String(messageId).replace(/[^a-zA-Z0-9_-]/g, "_")}`;
  const downloaded = await FileSystem.downloadAsync(remoteUri, target);
  const db = await getDb();
  await db.runAsync(
    "INSERT OR REPLACE INTO local_media (messageId, uri) VALUES (?, ?)",
    String(messageId),
    downloaded.uri,
  );
  return downloaded.uri;
}
