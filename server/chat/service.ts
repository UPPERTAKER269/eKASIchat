import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  like,
  lt,
  ne,
  sql,
} from "drizzle-orm";
import {
  chatAccounts as accounts,
  chatContacts as contacts,
  chatConversations as conversations,
  chatMedia as media,
  chatMembers as members,
  chatMessages as messages,
  chatMessageDeliveries as deliveries,
  chatPushTokens as pushTokens,
  type ChatAccount,
} from "../../drizzle/schema";
import type { Conversation, Me, Message, PublicUser } from "../../shared/chat";
import { ChatError, database, duplicate } from "./common";
import { mediaKind, putMedia, removeMedia, signMedia, validateMedia } from "./storage";

type DB = Awaited<ReturnType<typeof database>>;
type Executor = Pick<DB, "select" | "update" | "insert" | "delete">;
type MessageRow = typeof messages.$inferSelect;
export const VERIFICATION_ADMIN_EMAIL = "vukahleproductions@gmail.com";
export class ChatService {
  online = new Set<number>();
  changed: (conversationId?: number, userIds?: number[]) => Promise<void> =
    async () => {};
  membershipChanged: (
    conversationId: number,
    userId: number,
    joined: boolean,
  ) => Promise<void> = async () => {};
  async member(conversationId: number, userId: number, db?: Executor) {
    const executor = db || (await database());
    const [row] = await executor
      .select()
      .from(members)
      .where(
        and(
          eq(members.conversationId, conversationId),
          eq(members.userId, userId),
        ),
      )
      .limit(1);
    if (!row)
      throw new ChatError(403, "You are not a member of this conversation.");
    return row;
  }
  async account(id: number) {
    const db = await database();
    const [row] = await db
      .select()
      .from(accounts)
      .where(eq(accounts.id, id))
      .limit(1);
    if (!row) throw new ChatError(404, "User not found.");
    return row;
  }
  async publicUser(row: ChatAccount): Promise<PublicUser> {
    return {
      id: row.id,
      username: row.username,
      name: row.name,
      bio: row.bio,
      avatarUrl: row.avatarKey ? await signMedia(row.avatarKey) : null,
      lastSeen: row.showLastSeen ? row.lastSeen.toISOString() : null,
      online: row.showLastSeen && this.online.has(row.id),
      showLastSeen: row.showLastSeen,
      verified:
        row.verified || row.email.trim().toLowerCase() === VERIFICATION_ADMIN_EMAIL,
    };
  }
  async me(row: ChatAccount): Promise<Me> {
    return {
      ...(await this.publicUser(row)),
      email: row.email,
      notifications: row.notifications,
      readReceipts: row.readReceipts,
      showLastSeen: row.showLastSeen,
      canVerifyUsers:
        row.email.trim().toLowerCase() === VERIFICATION_ADMIN_EMAIL,
    };
  }
  async verificationUsers(adminId: number) {
    const admin = await this.account(adminId);
    if (admin.email.trim().toLowerCase() !== VERIFICATION_ADMIN_EMAIL)
      throw new ChatError(403, "Verification management is restricted to the owner account.");
    const db = await database();
    const rows = await db.select().from(accounts).orderBy(asc(accounts.username)).limit(1000);
    return Promise.all(rows.map((row) => this.publicUser(row)));
  }
  async setVerified(adminId: number, targetId: number, verified: boolean) {
    const admin = await this.account(adminId);
    if (admin.email.trim().toLowerCase() !== VERIFICATION_ADMIN_EMAIL)
      throw new ChatError(403, "Verification management is restricted to the owner account.");
    await this.account(targetId);
    const db = await database();
    await db.update(accounts).set({ verified }).where(eq(accounts.id, targetId));
    return this.publicUser(await this.account(targetId));
  }
  async ownAvatar(key: string, ownerId: number) {
    const db = await database();
    const [row] = await db
      .select()
      .from(media)
      .where(
        and(
          eq(media.key, key),
          eq(media.ownerId, ownerId),
          eq(media.purpose, "avatar"),
        ),
      )
      .limit(1);
    if (!row)
      throw new ChatError(403, "Use an avatar uploaded by your account.");
  }
  async updateMe(
    userId: number,
    input: Partial<
      Pick<
        ChatAccount,
        | "name"
        | "bio"
        | "avatarKey"
        | "notifications"
        | "readReceipts"
        | "showLastSeen"
      >
    >,
  ) {
    if (input.avatarKey) await this.ownAvatar(input.avatarKey, userId);
    const db = await database();
    if (Object.keys(input).length)
      await db.update(accounts).set(input).where(eq(accounts.id, userId));
    const ids = await db
      .select({ conversationId: members.conversationId })
      .from(members)
      .where(eq(members.userId, userId));
    for (const row of ids) await this.changed(row.conversationId);
    return this.me(await this.account(userId));
  }
  async search(q: string, userId: number) {
    if (!q.trim()) return [];
    const prefix = q
      .trim()
      .toLowerCase()
      .replace(/[\\%_]/g, "\\$&");
    const db = await database();
    const rows = await db
      .select()
      .from(accounts)
      .where(
        and(ne(accounts.id, userId), like(accounts.username, `${prefix}%`)),
      )
      .orderBy(asc(accounts.username))
      .limit(30);
    return Promise.all(rows.map((row) => this.publicUser(row)));
  }
  async contacts(userId: number) {
    const db = await database();
    const rows = await db
      .select({ account: accounts })
      .from(contacts)
      .innerJoin(accounts, eq(accounts.id, contacts.userId))
      .where(eq(contacts.ownerId, userId))
      .orderBy(asc(accounts.username))
      .limit(500);
    return Promise.all(rows.map((row) => this.publicUser(row.account)));
  }
  async saveContact(ownerId: number, userId: number) {
    if (ownerId === userId)
      throw new ChatError(400, "You cannot add yourself as a contact.");
    await this.account(userId);
    const db = await database();
    await db
      .insert(contacts)
      .values({ ownerId, userId })
      .onDuplicateKeyUpdate({ set: { ownerId } });
  }
  async removeContact(ownerId: number, userId: number) {
    const db = await database();
    await db
      .delete(contacts)
      .where(and(eq(contacts.ownerId, ownerId), eq(contacts.userId, userId)));
  }
  async memberIds(conversationId: number) {
    const db = await database();
    return (
      await db
        .select({ id: members.userId })
        .from(members)
        .where(eq(members.conversationId, conversationId))
    ).map((r) => r.id);
  }
  async message(row: MessageRow): Promise<Message> {
    const db = await database();
    const recipients = await db
      .select({ cursor: members, receipts: accounts.readReceipts })
      .from(members)
      .innerJoin(accounts, eq(accounts.id, members.userId))
      .where(
        and(
          eq(members.conversationId, row.conversationId),
          ne(members.userId, row.senderId),
        ),
      );
    const status =
      recipients.length &&
      recipients.every((r) => r.receipts && r.cursor.lastReadId >= row.id)
        ? "read"
        : recipients.length &&
            recipients.every((r) => r.cursor.lastDeliveredId >= row.id)
          ? "delivered"
          : "sent";
    const [attachment] = row.mediaId
      ? await db.select().from(media).where(eq(media.id, row.mediaId)).limit(1)
      : [];
    return {
      id: row.id,
      conversationId: row.conversationId,
      senderId: row.senderId,
      sender: await this.publicUser(await this.account(row.senderId)),
      kind: row.kind,
      text: row.text,
      mediaUrl: attachment ? await signMedia(attachment.key) : null,
      mediaPath: row.mediaPath,
      fileName: attachment?.fileName || null,
      duration: row.duration,
      createdAt: row.createdAt.toISOString(),
      status,
    };
  }
  async conversation(
    conversationId: number,
    userId: number,
  ): Promise<Conversation> {
    const own = await this.member(conversationId, userId);
    const db = await database();
    const [row] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .limit(1);
    if (!row) throw new ChatError(404, "Conversation not found.");
    const people = await db
      .select({ account: accounts })
      .from(members)
      .innerJoin(accounts, eq(accounts.id, members.userId))
      .where(eq(members.conversationId, conversationId));
    const profiles = await Promise.all(
      people.map((p) => this.publicUser(p.account)),
    );
    const [last] = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(desc(messages.id))
      .limit(1);
    const [unread] = await db
      .select({ value: count() })
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          gt(messages.id, own.lastReadId),
          ne(messages.senderId, userId),
        ),
      );
    const peer =
      row.kind === "direct"
        ? profiles.find((p) => p.id !== userId) || null
        : null;
    return {
      id: row.id,
      kind: row.kind,
      name: peer?.name || row.name,
      avatarUrl:
        peer?.avatarUrl ||
        (row.avatarKey ? await signMedia(row.avatarKey) : null),
      peer,
      members: profiles,
      adminId: row.adminId,
      updatedAt: row.updatedAt.toISOString(),
      unread: unread.value,
      lastMessage: last ? await this.message(last) : null,
    };
  }
  async listConversations(userId: number) {
    const db = await database();
    const rows = await db
      .select({ id: conversations.id })
      .from(members)
      .innerJoin(conversations, eq(conversations.id, members.conversationId))
      .where(eq(members.userId, userId))
      .orderBy(desc(conversations.updatedAt), desc(conversations.id))
      .limit(200);
    // Fetching the authenticated inbox acknowledges delivery, not reading.
    for (const row of rows) await this.cursor(row.id, userId, false);
    return Promise.all(rows.map((r) => this.conversation(r.id, userId)));
  }
  async direct(userId: number, peerId: number) {
    if (userId === peerId)
      throw new ChatError(400, "Choose another person to chat with.");
    await this.account(peerId);
    const directKey = [userId, peerId].sort((a, b) => a - b).join(":");
    const db = await database();
    let [row] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.directKey, directKey))
      .limit(1);
    if (!row) {
      try {
        await db.transaction(async (tx) => {
          const [created] = await tx
            .insert(conversations)
            .values({ kind: "direct", directKey })
            .$returningId();
          await tx.insert(members).values([
            { conversationId: created.id, userId },
            { conversationId: created.id, userId: peerId },
          ]);
        });
      } catch (error) {
        if (!duplicate(error)) throw error;
      }
      [row] = await db
        .select()
        .from(conversations)
        .where(eq(conversations.directKey, directKey))
        .limit(1);
    }
    await this.changed(row.id);
    return this.conversation(row.id, userId);
  }
  async group(userId: number, name: string, memberIds: number[]) {
    const ids = [...new Set([userId, ...memberIds])];
    if (ids.length < 2 || ids.length > 100)
      throw new ChatError(400, "Groups must have 2–100 members.");
    const db = await database();
    const existing = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(inArray(accounts.id, ids));
    if (existing.length !== ids.length)
      throw new ChatError(404, "One or more members were not found.");
    const id = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(conversations)
        .values({ kind: "group", name, adminId: userId })
        .$returningId();
      await tx
        .insert(members)
        .values(
          ids.map((member) => ({ conversationId: row.id, userId: member })),
        );
      return row.id;
    });
    await this.changed(id);
    return this.conversation(id, userId);
  }
  async admin(conversationId: number, userId: number, db: Executor) {
    // Serialize membership changes and sends on the conversation row.
    const [row] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .limit(1)
      .for("update");
    await this.member(conversationId, userId, db);
    if (!row || row.kind !== "group" || row.adminId !== userId)
      throw new ChatError(403, "Only the group admin can manage this group.");
    return row;
  }
  async updateGroup(
    conversationId: number,
    userId: number,
    input: { name?: string; avatarKey?: string | null },
  ) {
    if (input.avatarKey) await this.ownAvatar(input.avatarKey, userId);
    const db = await database();
    await db.transaction(async (tx) => {
      await this.admin(conversationId, userId, tx);
      if (Object.keys(input).length)
        await tx
          .update(conversations)
          .set({ ...input, updatedAt: new Date() })
          .where(eq(conversations.id, conversationId));
    });
    await this.changed(conversationId);
    return this.conversation(conversationId, userId);
  }
  async manageMember(
    conversationId: number,
    userId: number,
    targetId: number,
    add: boolean,
  ) {
    if (!add && targetId === userId)
      throw new ChatError(400, "The admin cannot remove themselves.");
    if (add) await this.account(targetId);
    const db = await database();
    await db.transaction(async (tx) => {
      await this.admin(conversationId, userId, tx);
      if (add) {
        const [total] = await tx
          .select({ value: count() })
          .from(members)
          .where(eq(members.conversationId, conversationId));
        if (total.value >= 100)
          throw new ChatError(400, "This group has reached 100 members.");
        await tx
          .insert(members)
          .values({ conversationId, userId: targetId })
          .onDuplicateKeyUpdate({ set: { userId: targetId } });
      } else
        await tx
          .delete(members)
          .where(
            and(
              eq(members.conversationId, conversationId),
              eq(members.userId, targetId),
            ),
          );
      await tx
        .update(conversations)
        .set({ updatedAt: new Date() })
        .where(eq(conversations.id, conversationId));
    });
    await this.membershipChanged(conversationId, targetId, add);
    await this.changed(conversationId);
    // Removed members only receive an unscoped inbox invalidation, never further conversation events.
    if (!add) await this.changed(undefined, [targetId]);
  }
  async cursor(conversationId: number, userId: number, read: boolean) {
    const db = await database();
    await this.member(conversationId, userId, db);
    const [last] = await db
      .select({ id: messages.id })
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(desc(messages.id))
      .limit(1);
    if (!last) return;
    const own = await this.member(conversationId, userId, db);
    if (own.lastDeliveredId >= last.id && (!read || own.lastReadId >= last.id))
      return;
    await db
      .update(members)
      .set({
        lastDeliveredId: sql`GREATEST(${members.lastDeliveredId}, ${last.id})`,
        ...(read
          ? { lastReadId: sql`GREATEST(${members.lastReadId}, ${last.id})` }
          : {}),
      })
      .where(
        and(
          eq(members.conversationId, conversationId),
          eq(members.userId, userId),
        ),
      );
    await this.changed(conversationId);
  }
  async history(conversationId: number, userId: number, before?: number) {
    await this.member(conversationId, userId);
    await this.cursor(conversationId, userId, false);
    const db = await database();
    const rows = await db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, conversationId),
          before ? lt(messages.id, before) : undefined,
        ),
      )
      .orderBy(desc(messages.id))
      .limit(60);
    return Promise.all(rows.reverse().map((row) => this.message(row)));
  }
  async send(
    conversationId: number,
    userId: number,
    input: {
      kind: Message["kind"];
      text?: string;
      mediaId?: number;
      duration?: number;
    },
  ) {
    const db = await database();
    const id = await db.transaction(async (tx) => {
      await tx
        .select({ id: conversations.id })
        .from(conversations)
        .where(eq(conversations.id, conversationId))
        .limit(1)
        .for("update");
      await this.member(conversationId, userId, tx);
      if (input.kind === "text") {
        if (
          !input.text?.trim() ||
          input.mediaId ||
          input.duration !== undefined
        )
          throw new ChatError(
            400,
            "Text messages need text and cannot attach media.",
          );
      } else {
        if (!input.mediaId)
          throw new ChatError(400, "Upload media before sending this message.");
        const [attachment] = await tx
          .select()
          .from(media)
          .where(eq(media.id, input.mediaId))
          .limit(1);
        if (
          !attachment ||
          attachment.ownerId !== userId ||
          attachment.conversationId !== conversationId ||
          attachment.purpose !== "attachment"
        )
          throw new ChatError(
            403,
            "This attachment is not owned by you and scoped to this conversation.",
          );
        if (mediaKind(attachment.mimeType) !== input.kind)
          throw new ChatError(
            400,
            "Attachment type does not match message kind.",
          );
        if (input.kind !== "voice" && input.duration !== undefined)
          throw new ChatError(
            400,
            "Duration is only valid for voice messages.",
          );
        if (
          input.kind === "voice" &&
          (!input.duration || input.duration > 3600)
        )
          throw new ChatError(
            400,
            "Voice messages need a valid duration (up to one hour).",
          );
      }
      const [row] = await tx
        .insert(messages)
        .values({
          conversationId,
          senderId: userId,
          kind: input.kind,
          text: input.text?.trim() || "",
          mediaId: input.mediaId || null,
          mediaPath: input.mediaId ? (await tx.select({ key: media.key }).from(media).where(eq(media.id, input.mediaId)).limit(1))[0]?.key ?? null : null,
          duration: input.duration ?? null,
        })
        .$returningId();
      await tx
        .update(conversations)
        .set({ updatedAt: new Date() })
        .where(eq(conversations.id, conversationId));
      await tx
        .update(members)
        .set({ lastReadId: row.id, lastDeliveredId: row.id })
        .where(
          and(
            eq(members.conversationId, conversationId),
            eq(members.userId, userId),
          ),
        );
      return row.id;
    });
    await this.changed(conversationId);
    void this.push(conversationId, userId).catch(() =>
      console.warn("[chat] push delivery unavailable"),
    );
    const [row] = await db
      .select()
      .from(messages)
      .where(eq(messages.id, id))
      .limit(1);
    return this.message(row);
  }
  async acknowledgeDelivery(messageId: number, userId: number) {
    const db = await database();
    const [row] = await db.select().from(messages).where(eq(messages.id, messageId)).limit(1);
    if (!row) return { ok: true, deleted: true };
    if (row.senderId === userId)
      throw new ChatError(403, "Only a recipient can acknowledge delivery.");
    await this.member(row.conversationId, userId, db);
    await db.insert(deliveries).values({ messageId, userId }).onDuplicateKeyUpdate({ set: { messageId } });
    const recipients = await db
      .select({ id: members.userId })
      .from(members)
      .where(and(eq(members.conversationId, row.conversationId), ne(members.userId, row.senderId)));
    const acknowledgements = await db
      .select({ id: deliveries.userId })
      .from(deliveries)
      .where(eq(deliveries.messageId, messageId));
    if (acknowledgements.length < recipients.length) return { ok: true, deleted: false };
    if (row.mediaPath) await removeMedia(row.mediaPath);
    await db.transaction(async (tx) => {
      await tx.delete(messages).where(eq(messages.id, messageId));
      if (row.mediaId) await tx.delete(media).where(eq(media.id, row.mediaId));
      await tx.delete(deliveries).where(eq(deliveries.messageId, messageId));
    });
    return { ok: true, deleted: true };
  }
  async upload(
    userId: number,
    input: {
      conversationId?: number;
      purpose?: "avatar";
      fileName: string;
      mimeType: string;
      data: string;
    },
  ) {
    if (input.purpose === "avatar" && input.conversationId)
      throw new ChatError(400, "Avatar uploads cannot be attachments.");
    if (input.purpose !== "avatar") {
      if (!input.conversationId)
        throw new ChatError(400, "An attachment must have a conversation.");
      await this.member(input.conversationId, userId);
    }
    const bytes = validateMedia(
      input.data,
      input.mimeType,
      input.purpose === "avatar",
    );
    const key = await putMedia(bytes, input.mimeType, userId);
    const db = await database();
    const id = await db.transaction(async (tx) => {
      if (input.conversationId) {
        await tx
          .select({ id: conversations.id })
          .from(conversations)
          .where(eq(conversations.id, input.conversationId))
          .limit(1)
          .for("update");
        await this.member(input.conversationId, userId, tx);
      }
      const [row] = await tx
        .insert(media)
        .values({
          ownerId: userId,
          conversationId: input.conversationId || null,
          purpose: input.purpose === "avatar" ? "avatar" : "attachment",
          key,
          mimeType: input.mimeType,
          fileName: input.fileName.replace(/[\x00-\x1f\x7f/\\]/g, "_"),
          size: bytes.length,
        })
        .$returningId();
      return row.id;
    });
    return { id, key, mediaPath: key, url: await signMedia(key) };
  }
  async download(id: number, userId: number) {
    const db = await database();
    const [row] = await db
      .select()
      .from(media)
      .where(eq(media.id, id))
      .limit(1);
    if (!row) throw new ChatError(404, "Media not found.");
    if (row.purpose === "attachment") {
      if (!row.conversationId)
        throw new ChatError(403, "Media has no authorized conversation.");
      await this.member(row.conversationId, userId);
      if (row.ownerId !== userId) {
        const [attached] = await db
          .select({ id: messages.id })
          .from(messages)
          .where(eq(messages.mediaId, row.id))
          .limit(1);
        if (!attached)
          throw new ChatError(403, "This attachment has not been shared.");
      }
    } else if (row.ownerId !== userId) {
      const [profile] = await db
        .select({ id: accounts.id })
        .from(accounts)
        .where(eq(accounts.avatarKey, row.key))
        .limit(1);
      const assignedGroups = await db
        .select({ id: conversations.id })
        .from(conversations)
        .innerJoin(members, eq(members.conversationId, conversations.id))
        .where(
          and(eq(conversations.avatarKey, row.key), eq(members.userId, userId)),
        )
        .limit(1);
      if (!profile && !assignedGroups.length)
        throw new ChatError(403, "This avatar is not shared with you.");
    }
    return { url: await signMedia(row.key), expiresIn: 300 };
  }
  async savePush(userId: number, token: string) {
    const db = await database();
    await db
      .insert(pushTokens)
      .values({ userId, token })
      .onDuplicateKeyUpdate({ set: { userId, updatedAt: new Date() } });
  }
  async removePush(userId: number, token: string) {
    const db = await database();
    await db
      .delete(pushTokens)
      .where(and(eq(pushTokens.userId, userId), eq(pushTokens.token, token)));
  }
  async push(conversationId: number, senderId: number) {
    const db = await database();
    const rows = await db
      .select({ token: pushTokens.token })
      .from(members)
      .innerJoin(accounts, eq(accounts.id, members.userId))
      .innerJoin(pushTokens, eq(pushTokens.userId, members.userId))
      .where(
        and(
          eq(members.conversationId, conversationId),
          ne(members.userId, senderId),
          eq(accounts.notifications, true),
        ),
      );
    // Never send message text or private media in a lock-screen notification.
    for (let i = 0; i < rows.length; i += 100) {
      const batch = rows.slice(i, i + 100);
      const response = await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(process.env.EXPO_ACCESS_TOKEN
            ? { Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` }
            : {}),
        },
        body: JSON.stringify(
          batch.map((r) => ({
            to: r.token,
            sound: "default",
            title: "eKASIchat",
            body: "You have a new message",
            data: { conversationId },
          })),
        ),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error("push failed");
      const payload = (await response.json()) as {
        data?: { status: string; details?: { error?: string } }[];
      };
      for (let j = 0; j < (payload.data?.length || 0); j++)
        if (payload.data?.[j].details?.error === "DeviceNotRegistered")
          await db
            .delete(pushTokens)
            .where(eq(pushTokens.token, batch[j].token));
    }
  }
}
