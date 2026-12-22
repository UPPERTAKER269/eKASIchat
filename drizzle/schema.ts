import { boolean, double, index, int, mysqlEnum, mysqlTable, primaryKey, text, timestamp, varchar } from "drizzle-orm/mysql-core";

/**
 * Core user table backing auth flow.
 * Extend this file with additional tables as your product grows.
 * Columns use camelCase to match both database fields and generated types.
 */
export const users = mysqlTable("users", {
  /**
   * Surrogate primary key. Auto-incremented numeric value managed by the database.
   * Use this for relations between tables.
   */
  id: int("id").autoincrement().primaryKey(),
  /** Manus OAuth identifier (openId) returned from the OAuth callback. Unique per user. */
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

// Credentials and sessions belong exclusively to Supabase.
export const chatAccounts = mysqlTable("chat_accounts", {
  id: int("id").autoincrement().primaryKey(),
  supabaseId: varchar("supabaseId", { length: 36 }).notNull().unique(),
  username: varchar("username", { length: 30 }).notNull().unique(),
  email: varchar("email", { length: 320 }).notNull(),
  name: varchar("name", { length: 80 }).notNull(),
  bio: varchar("bio", { length: 300 }).notNull().default(""),
  avatarKey: varchar("avatarKey", { length: 255 }),
  verified: boolean("verified").notNull().default(false),
  notifications: boolean("notifications").notNull().default(true),
  readReceipts: boolean("readReceipts").notNull().default(true),
  showLastSeen: boolean("showLastSeen").notNull().default(true),
  lastSeen: timestamp("lastSeen").defaultNow().notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export const chatConversations = mysqlTable("chat_conversations", {
  id: int("id").autoincrement().primaryKey(),
  kind: mysqlEnum("kind", ["direct", "group"]).notNull(),
  directKey: varchar("directKey", { length: 50 }).unique(),
  name: varchar("name", { length: 100 }).notNull().default(""),
  avatarKey: varchar("avatarKey", { length: 255 }),
  adminId: int("adminId").references(() => chatAccounts.id),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export const chatMembers = mysqlTable("chat_members", {
  conversationId: int("conversationId").notNull().references(() => chatConversations.id),
  userId: int("userId").notNull().references(() => chatAccounts.id),
  lastReadId: int("lastReadId").notNull().default(0),
  lastDeliveredId: int("lastDeliveredId").notNull().default(0),
  joinedAt: timestamp("joinedAt").defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.conversationId, t.userId] }), index("chat_members_user_idx").on(t.userId)]);
export const chatMedia = mysqlTable("chat_media", {
  id: int("id").autoincrement().primaryKey(),
  ownerId: int("ownerId").notNull().references(() => chatAccounts.id),
  conversationId: int("conversationId").references(() => chatConversations.id),
  purpose: mysqlEnum("purpose", ["attachment", "avatar"]).notNull(),
  key: varchar("key", { length: 255 }).notNull().unique(),
  mimeType: varchar("mimeType", { length: 100 }).notNull(),
  fileName: varchar("fileName", { length: 180 }).notNull(),
  size: int("size").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export const chatMessages = mysqlTable("chat_messages", {
  id: int("id").autoincrement().primaryKey(),
  conversationId: int("conversationId").notNull().references(() => chatConversations.id),
  senderId: int("senderId").notNull().references(() => chatAccounts.id),
  kind: mysqlEnum("kind", ["text", "image", "video", "document", "voice"]).notNull(),
  text: text("text").notNull(),
  mediaId: int("mediaId").references(() => chatMedia.id).unique(),
  duration: double("duration"),
  mediaPath: varchar("mediaPath", { length: 255 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (t) => [index("chat_messages_conversation_idx").on(t.conversationId, t.id)]);
export const chatMessageDeliveries = mysqlTable("chat_message_deliveries", {
  messageId: int("messageId").notNull().references(() => chatMessages.id),
  userId: int("userId").notNull().references(() => chatAccounts.id),
  acknowledgedAt: timestamp("acknowledgedAt").defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.messageId, t.userId] }), index("chat_delivery_user_idx").on(t.userId)]);
export const chatContacts = mysqlTable("chat_contacts", {
  ownerId: int("ownerId").notNull().references(() => chatAccounts.id),
  userId: int("userId").notNull().references(() => chatAccounts.id),
}, (t) => [primaryKey({ columns: [t.ownerId, t.userId] })]);
export const chatPushTokens = mysqlTable("chat_push_tokens", {
  token: varchar("token", { length: 200 }).primaryKey(),
  userId: int("userId").notNull().references(() => chatAccounts.id),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
}, (t) => [index("chat_push_user_idx").on(t.userId)]);
export type ChatAccount = typeof chatAccounts.$inferSelect;
