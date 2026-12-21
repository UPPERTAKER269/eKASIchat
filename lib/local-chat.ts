import { Platform } from "react-native";
import Dexie, { type Table } from "dexie";
import * as SQLite from "expo-sqlite";
import type { Message } from "@/shared/chat";

export type LocalMessage = Message & {
  localId: string;
  localMediaUri?: string | null;
  syncState: "pending" | "synced";
};

const schema = {
  localId: "&localId",
  conversationId: "conversationId",
  createdAt: "createdAt",
};

class WebChatDatabase extends Dexie {
  messages!: Table<LocalMessage, string>;
  constructor() {
    super("ekasichat-local");
    this.version(1).stores({ messages: "&localId, conversationId, createdAt" });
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
