import Dexie, { type Table } from "dexie";
import type { Message } from "@/shared/chat";

export type LocalMessage = Message & {
  localId: string;
  localMediaUri?: string | null;
  syncState: "pending" | "synced";
};

type LocalMedia = { messageId: string; uri: string; blob?: Blob };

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

let db: WebChatDatabase | null = null;
function getDb() {
  return (db ??= new WebChatDatabase());
}

export function newLocalId() {
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function putLocalMessage(message: LocalMessage) {
  await getDb().messages.put(message);
}

export async function listLocalMessages(conversationId: number) {
  return getDb().messages
    .where("conversationId")
    .equals(conversationId)
    .sortBy("createdAt");
}

export async function removeLocalMessage(localId: string) {
  await getDb().messages.delete(localId);
}

export async function clearLocalMessages() {
  await getDb().messages.clear();
}

export async function getCachedMedia(messageId: number) {
  const row = await getDb().media.get(String(messageId));
  if (!row) return null;
  return row.blob ? URL.createObjectURL(row.blob) : row.uri;
}

export async function cacheMedia(messageId: number, remoteUri: string) {
  const existing = await getCachedMedia(messageId);
  if (existing) return existing;
  const response = await fetch(remoteUri);
  if (!response.ok) throw new Error("Unable to cache media locally.");
  const blob = await response.blob();
  await getDb().media.put({ messageId: String(messageId), uri: remoteUri, blob });
  return URL.createObjectURL(blob);
}
