import type { Server as HttpServer } from "node:http";
import { randomUUID } from "node:crypto";
import { Server } from "socket.io";
import { and, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { chatAccounts, chatMembers } from "../../drizzle/schema";
import { isLoopbackApiHost, trustedExpoWebOrigins } from "../_core/cors";
import { authenticate } from "./auth";
import { ChatError, database } from "./common";
import { ChatService } from "./service";

const callInviteSchema = z.object({
  conversationId: z.number().int().positive(),
  mode: z.enum(["audio", "video"]),
}).strict();
const callActionSchema = z.object({ callId: z.string().uuid() }).strict();
const callSignalSchema = z.object({
  callId: z.string().uuid(),
  signal: z.unknown(),
}).strict();
type CallMode = "audio" | "video";
type ActiveCall = {
  callId: string;
  conversationId: number;
  callerId: number;
  calleeId: number;
  mode: CallMode;
};

export function attachChatSockets(server: HttpServer, service: ChatService) {
  const io = new Server(server, {
    path: "/api/socket.io",
    maxHttpBufferSize: 16384,
    cors: {
      origin: [
        ...trustedExpoWebOrigins(),
        ...[
          process.env.EXPO_PACKAGER_PROXY_URL,
          process.env.EXPO_WEB_PREVIEW_URL,
        ].filter((v): v is string => !!v),
      ],
      methods: ["GET", "POST"],
    },
    allowRequest: (req, done) => {
      const origin = req.headers.origin;
      let host: string;
      try {
        host = new URL(`http://${req.headers.host || "invalid"}`).hostname;
      } catch {
        done(null, false);
        return;
      }
      const local =
        isLoopbackApiHost(host) &&
        [
          process.env.EXPO_PACKAGER_PROXY_URL,
          process.env.EXPO_WEB_PREVIEW_URL,
        ].includes(origin);
      done(null, !origin || trustedExpoWebOrigins().has(origin) || local);
    },
  });
  const room = (userId: number) => `user:${userId}`;
  const conversationRoom = (id: number) => `conversation:${id}`;
  const calls = new Map<string, ActiveCall>();
  service.changed = async (conversationId, userIds) => {
    const ids = conversationId
      ? await service.memberIds(conversationId)
      : userIds || [];
    if (conversationId && ids.length)
      io.in(ids.map(room)).socketsJoin(conversationRoom(conversationId));
    if (ids.length)
      io.to(ids.map(room)).emit(
        "changed",
        conversationId ? { conversationId } : {},
      );
  };
  service.membershipChanged = async (conversationId, userId, joined) => {
    if (joined)
      io.in(room(userId)).socketsJoin(conversationRoom(conversationId));
    else io.in(room(userId)).socketsLeave(conversationRoom(conversationId));
  };
  async function presence(userId: number, online: boolean) {
    const account = await service.account(userId);
    if (!account.showLastSeen || service.online.has(userId) !== online) return;
    const db = await database();
    const own = await db
      .select({ id: chatMembers.conversationId })
      .from(chatMembers)
      .where(eq(chatMembers.userId, userId));
    if (!own.length) return;
    const recipients = await db
      .selectDistinct({ id: chatMembers.userId })
      .from(chatMembers)
      .where(
        and(
          inArray(
            chatMembers.conversationId,
            own.map((r) => r.id),
          ),
          ne(chatMembers.userId, userId),
        ),
      );
    if (recipients.length)
      io.to(recipients.map((r) => room(r.id))).emit("presence", {
        userId,
        online,
        lastSeen: account.lastSeen.toISOString(),
      });
  }
  io.use((socket, next) => {
    void authenticate(socket.handshake.auth?.token)
      .then((identity) => {
        socket.data.identity = identity;
        next();
      })
      .catch((error) => {
        const e = new Error(
          error instanceof ChatError
            ? error.message
            : "Socket authentication failed.",
        );
        (e as Error & { data: unknown }).data = {
          status: error instanceof ChatError ? error.status : 503,
        };
        next(e);
      });
  });
  const onlineCounts = new Map<number, number>();
  const connectionBuckets = new Map<string, { count: number; start: number }>();
  io.engine.use(
    (
      req: { _query?: { sid?: string }; socket: { remoteAddress?: string } },
      res: { writeHead: (status: number) => void; end: () => void },
      next: () => void,
    ) => {
      if (req._query?.sid) {
        next();
        return;
      }
      const ip = req.socket.remoteAddress || "unknown";
      const now = Date.now();
      if (connectionBuckets.size > 10000)
        for (const [key, value] of connectionBuckets)
          if (now - value.start > 60000) connectionBuckets.delete(key);
      let bucket = connectionBuckets.get(ip);
      if (!bucket || now - bucket.start > 60000) {
        bucket = { count: 0, start: now };
        connectionBuckets.set(ip, bucket);
      }
      if (++bucket.count > 60) {
        res.writeHead(429);
        res.end();
        return;
      }
      next();
    },
  );
  io.on("connection", (socket) => {
    const { account, expiresAt } = socket.data.identity;
    const userId: number = account.id;
    const remaining = expiresAt - Date.now();
    if (remaining <= 0) {
      socket.disconnect(true);
      return;
    }
    const expiry = setTimeout(
      () => socket.disconnect(true),
      Math.min(remaining, 2147483647),
    );
    expiry.unref();
    let joined = false;
    let lastTypingAt = 0;
    const ownCalls = () =>
      [...calls.values()].filter(
        (call) => call.callerId === userId || call.calleeId === userId,
      );
    const otherUser = (call: ActiveCall) =>
      call.callerId === userId ? call.calleeId : call.callerId;
    const ensureCallParticipant = (callId: string) => {
      const call = calls.get(callId);
      if (!call || (call.callerId !== userId && call.calleeId !== userId))
        throw new ChatError(404, "This call is no longer available.");
      return call;
    };
    socket.on("call:invite", (payload: unknown, ack?: (result: unknown) => void) => {
      void (async () => {
        const input = callInviteSchema.parse(payload);
        await service.member(input.conversationId, userId);
        const ids = await service.memberIds(input.conversationId);
        const peers = ids.filter((id) => id !== userId);
        if (peers.length !== 1)
          throw new ChatError(400, "Calls are currently available for private chats only.");
        if (ownCalls().length)
          throw new ChatError(409, "You are already in a call.");
        const call: ActiveCall = {
          callId: randomUUID(),
          conversationId: input.conversationId,
          callerId: userId,
          calleeId: peers[0],
          mode: input.mode,
        };
        calls.set(call.callId, call);
        const caller = await service.publicUser(account);
        io.to(room(call.calleeId)).emit("call:incoming", {
          callId: call.callId,
          conversationId: call.conversationId,
          mode: call.mode,
          caller,
        });
        ack?.({ ok: true, callId: call.callId });
      })().catch((error) => {
        ack?.({ ok: false, error: error instanceof Error ? error.message : "Could not start the call." });
      });
    });
    socket.on("call:accept", (payload: unknown, ack?: (result: unknown) => void) => {
      try {
        const call = ensureCallParticipant(callActionSchema.parse(payload).callId);
        if (call.calleeId !== userId) throw new ChatError(403, "Only the invited person can accept this call.");
        io.to(room(call.callerId)).emit("call:accepted", { callId: call.callId });
        ack?.({ ok: true });
      } catch (error) {
        ack?.({ ok: false, error: error instanceof Error ? error.message : "Could not accept the call." });
      }
    });
    socket.on("call:reject", (payload: unknown) => {
      try {
        const call = ensureCallParticipant(callActionSchema.parse(payload).callId);
        calls.delete(call.callId);
        io.to(room(otherUser(call))).emit("call:rejected", { callId: call.callId });
      } catch {
        /* Calls can expire while a notification is on screen. */
      }
    });
    socket.on("call:signal", (payload: unknown) => {
      try {
        const input = callSignalSchema.parse(payload);
        const call = ensureCallParticipant(input.callId);
        io.to(room(otherUser(call))).emit("call:signal", {
          callId: call.callId,
          signal: input.signal,
        });
      } catch {
        /* Invalid or unauthorized signaling is discarded. */
      }
    });
    socket.on("call:end", (payload: unknown) => {
      try {
        const call = ensureCallParticipant(callActionSchema.parse(payload).callId);
        calls.delete(call.callId);
        io.to(room(otherUser(call))).emit("call:ended", { callId: call.callId });
      } catch {
        /* Ending an already-ended call is idempotent. */
      }
    });
    socket.on("typing", (payload: unknown) => {
      void (async () => {
        if (Date.now() >= expiresAt) {
          socket.disconnect(true);
          return;
        }
        if (!joined || Date.now() - lastTypingAt < 150) return;
        lastTypingAt = Date.now();
        const input = z
          .object({
            conversationId: z.number().int().positive(),
            isTyping: z.boolean(),
          })
          .strict()
          .parse(payload);
        await service.member(input.conversationId, userId);
        const recipients = (
          await service.memberIds(input.conversationId)
        ).filter((id) => id !== userId);
        if (recipients.length)
          io.to(recipients.map(room)).emit("typing", { ...input, userId });
      })().catch(() => {
        /* Invalid/unauthorized typing is ignored without leaking membership. */
      });
    });
    socket.on("disconnect", () => {
      clearTimeout(expiry);
      for (const call of ownCalls()) {
        calls.delete(call.callId);
        io.to(room(otherUser(call))).emit("call:ended", { callId: call.callId });
      }
      if (!joined) return;
      const count = Math.max(0, (onlineCounts.get(userId) || 1) - 1);
      if (count) {
        onlineCounts.set(userId, count);
        return;
      }
      onlineCounts.delete(userId);
      service.online.delete(userId);
      void (async () => {
        const db = await database();
        await db
          .update(chatAccounts)
          .set({ lastSeen: new Date() })
          .where(eq(chatAccounts.id, userId));
        await presence(userId, false);
      })().catch(() => console.warn("[chat] presence update unavailable"));
    });
    void (async () => {
      await socket.join(room(userId));
      const db = await database();
      const ids = await db
        .select({ id: chatMembers.conversationId })
        .from(chatMembers)
        .where(eq(chatMembers.userId, userId));
      if (!socket.connected) return;
      for (const item of ids) await socket.join(conversationRoom(item.id));
      joined = true;
      onlineCounts.set(userId, (onlineCounts.get(userId) || 0) + 1);
      service.online.add(userId);
      await db
        .update(chatAccounts)
        .set({ lastSeen: new Date() })
        .where(eq(chatAccounts.id, userId));
      await presence(userId, true);
      for (const item of ids) await service.cursor(item.id, userId, false);
    })().catch(() => socket.disconnect(true));
  });
  return io;
}
