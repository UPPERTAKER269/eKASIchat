import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import { and, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { chatAccounts, chatMembers } from "../../drizzle/schema";
import { isLoopbackApiHost, trustedExpoWebOrigins } from "../_core/cors";
import { authenticate } from "./auth";
import { ChatError, database } from "./common";
import { ChatService } from "./service";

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
