import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import express from "express";
import { createServer, type Server } from "node:http";
import { randomUUID } from "node:crypto";
import { io as connect, type Socket } from "socket.io-client";
import { eq } from "drizzle-orm";

const external = vi.hoisted(() => ({
  identities: new Map<string, Record<string, unknown>>(),
  calls: [] as string[],
  uploads: 0,
  signed: 0,
}));
// Only the external provider is doubled. Production authenticate/getUser flow still executes on every request.
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: {
      getUser: async (token: string) => {
        external.calls.push(token);
        const user = external.identities.get(token);
        return user
          ? { data: { user }, error: null }
          : { data: { user: null }, error: { status: 401 } };
      },
    },
  }),
}));
vi.mock("../server/chat/storage", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../server/chat/storage")>();
  return {
    ...actual,
    putMedia: async (_bytes: Buffer, _mime: string, owner: number) => {
      external.uploads++;
      return `private/ekasichat/${owner}/${randomUUID()}`;
    },
    signMedia: async (key: string) => {
      external.signed++;
      return `https://storage.example.test/signed/${encodeURIComponent(key)}?expires=300`;
    },
  };
});
import { createChatRouter } from "../server/chat/routes";
import { ChatService } from "../server/chat/service";
import { attachChatSockets } from "../server/chat/socket";
import { chatAccounts, chatMedia, chatPushTokens } from "../drizzle/schema";
import { getDb } from "../server/db";
import type { Conversation, Me, Message } from "../shared/chat";

const isolated = process.env.MANUS_WEBDEV_TEST_ACTIVE === "1";
describe.skipIf(!isolated)(
  "chat actual routes with isolated MySQL and external Supabase/storage doubles",
  () => {
    let http: Server;
    let sockets: ReturnType<typeof attachChatSockets>;
    let base: string;
    let alice: Me, bob: Me, carol: Me;
    let direct: Conversation, group: Conversation;
    let message: Message;
    const clients: Socket[] = [];
    function token(
      username: string,
      exp = Math.floor(Date.now() / 1000) + 3600,
      metadata: Record<string, unknown> = {},
    ) {
      const value = `test.${Buffer.from(JSON.stringify({ exp, nonce: randomUUID() })).toString("base64url")}.signature`;
      external.identities.set(value, {
        id: randomUUID(),
        email: `${username}@example.test`,
        email_confirmed_at: new Date().toISOString(),
        user_metadata: { username, name: username.toUpperCase(), ...metadata },
      });
      return value;
    }
    const a = token("alice"),
      b = token("bob"),
      c = token("carol");
    async function request(
      path: string,
      bearer?: string,
      method = "GET",
      body?: unknown,
    ) {
      const response = await fetch(`${base}/api/chat${path}`, {
        method,
        headers: {
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return {
        status: response.status,
        body: await response.json(),
        cache: response.headers.get("cache-control"),
      };
    }
    function socket(tokenValue: string, transports = ["websocket"]) {
      const client = connect(base, {
        path: "/api/socket.io",
        auth: { token: tokenValue },
        transports,
        reconnection: false,
      });
      clients.push(client);
      return client;
    }
    async function connected(client: Socket) {
      await new Promise<void>((resolve, reject) => {
        client.once("connect", () => resolve());
        client.once("connect_error", reject);
      });
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    const pause = (ms = 120) =>
      new Promise((resolve) => setTimeout(resolve, ms));
    beforeAll(async () => {
      if (!isolated)
        throw new Error(
          "Never write integration fixtures outside manus-webdev-test.",
        );
      delete process.env.SUPABASE_URL;
      delete process.env.SUPABASE_ANON_KEY;
      const app = express();
      const service = new ChatService();
      app.use("/api/chat", createChatRouter(service));
      http = createServer(app);
      sockets = attachChatSockets(http, service);
      await new Promise<void>((resolve) =>
        http.listen(0, "127.0.0.1", resolve),
      );
      const address = http.address() as { port: number };
      base = `http://127.0.0.1:${address.port}`;
    });
    afterAll(async () => {
      clients.forEach((client) => client.disconnect());
      await new Promise<void>((resolve) => sockets?.close(() => resolve()));
      await pause(200); // Let real disconnect/presence database writes settle before closing the pool.
      await (await getDb())?.$client.end();
    });
    it("reports missing public config and fails closed before auth or database provisioning", async () => {
      expect((await request("/auth/config")).body).toEqual({
        url: "",
        anonKey: "",
        configured: false,
      });
      expect((await request("/me", a)).status).toBe(503);
      expect(external.calls).toHaveLength(0);
      expect(await (await getDb())!.select().from(chatAccounts)).toHaveLength(
        0,
      );
      process.env.SUPABASE_URL = "https://project.supabase.test";
      process.env.SUPABASE_ANON_KEY = "public-anon-test-key";
      expect((await request("/auth/config")).body.configured).toBe(true);
    });
    it("never exposes a mistakenly supplied privileged Supabase key", async () => {
      process.env.SUPABASE_ANON_KEY = "sb_secret_do_not_expose";
      expect((await request("/auth/config")).body).toEqual({
        url: "",
        anonKey: "",
        configured: false,
      });
      expect((await request("/me", a)).status).toBe(503);
      process.env.SUPABASE_ANON_KEY = `header.${Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url")}.signature`;
      expect((await request("/auth/config")).body).toEqual({
        url: "",
        anonKey: "",
        configured: false,
      });
      process.env.SUPABASE_ANON_KEY = "public-anon-test-key";
    });
    it("rejects missing, invalid, expired and unverified identities without provisioning", async () => {
      expect((await request("/me")).status).toBe(401);
      expect((await request("/me", "invalid")).status).toBe(401);
      expect((await request("/me", token("expired", 1))).status).toBe(401);
      const unverified = token("unverified");
      external.identities.get(unverified)!.email_confirmed_at = null;
      expect((await request("/me", unverified)).status).toBe(401);
      expect(await (await getDb())!.select().from(chatAccounts)).toHaveLength(
        0,
      );
    });
    it("provisions only verified real identities, remains idempotent and hides email publicly", async () => {
      const [ar, br, cr] = await Promise.all([
        request("/me", a),
        request("/me", b),
        request("/me", c),
      ]);
      expect([ar.status, br.status, cr.status]).toEqual([200, 200, 200]);
      alice = ar.body;
      bob = br.body;
      carol = cr.body;
      const before = external.calls.length;
      expect((await request("/me", a)).body.id).toBe(alice.id);
      expect(external.calls.length).toBe(before + 1);
      const publicProfile = await request(`/users/${bob.id}`, a);
      expect(publicProfile.body.email).toBeUndefined();
      expect(publicProfile.body.supabaseId).toBeUndefined();
      expect(publicProfile.cache).toBe("no-store");
      expect((await request("/conversations", a)).body).toEqual([]);
    });
    it("handles concurrent first requests for the same verified identity", async () => {
      const simultaneous = token("simultaneous");
      const results = await Promise.all(
        Array.from({ length: 4 }, () => request("/me", simultaneous)),
      );
      expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200]);
      expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    });
    it("rejects invalid metadata and username collisions rather than impersonating another user", async () => {
      expect((await request("/me", token("alice"))).status).toBe(409);
      expect(
        (await request("/me", token("other", undefined, { username: "!bad" })))
          .status,
      ).toBe(409);
      expect(
        (await request("/auth/check-username?username=ALICE")).body,
      ).toEqual({ available: false });
      expect(
        (await request("/auth/check-username?username=fresh_name")).body,
      ).toEqual({ available: true });
      expect((await request("/auth/check-username?username=!!")).status).toBe(
        400,
      );
    });
    it("provides prefix search without an entire empty-query directory or wildcard bypass", async () => {
      expect((await request("/users?q=", a)).body).toEqual([]);
      expect(
        (await request("/users?q=bo", a)).body.map((u: Me) => u.id),
      ).toEqual([bob.id]);
      expect((await request("/users?q=%25", a)).body).toEqual([]);
      expect((await request("/users?q=al", a)).body).toEqual([]);
      expect((await request("/users/not-a-number", a)).status).toBe(400);
    });
    it("stores contacts idempotently and keeps contact lists isolated", async () => {
      expect(
        (await request("/contacts", a, "POST", { userId: bob.id })).status,
      ).toBe(200);
      expect(
        (await request("/contacts", a, "POST", { userId: bob.id })).status,
      ).toBe(200);
      expect((await request("/contacts", a)).body).toHaveLength(1);
      expect((await request("/contacts", b)).body).toEqual([]);
      expect(
        (await request("/contacts", a, "POST", { userId: alice.id })).status,
      ).toBe(400);
      expect((await request(`/contacts/${bob.id}`, a, "DELETE")).status).toBe(
        200,
      );
      expect((await request("/contacts", a)).body).toEqual([]);
    });
    it("creates an idempotent direct chat and denies outsider reads, sends and receipts", async () => {
      const simultaneous = await Promise.all([
        request("/conversations/direct", a, "POST", { userId: bob.id }),
        request("/conversations/direct", b, "POST", { userId: alice.id }),
      ]);
      expect(simultaneous.map((r) => r.status)).toEqual([200, 200]);
      expect(simultaneous[0].body.id).toBe(simultaneous[1].body.id);
      direct = simultaneous[0].body;
      expect(direct.members).toHaveLength(2);
      expect(
        (
          await request("/conversations/direct", b, "POST", {
            userId: alice.id,
          })
        ).body.id,
      ).toBe(direct.id);
      expect((await request(`/conversations/${direct.id}`, c)).status).toBe(
        403,
      );
      expect(
        (await request(`/conversations/${direct.id}/messages`, c)).status,
      ).toBe(403);
      expect(
        (
          await request(`/conversations/${direct.id}/messages`, c, "POST", {
            kind: "text",
            text: "intrusion",
          })
        ).status,
      ).toBe(403);
      expect(
        (await request(`/conversations/${direct.id}/read`, c, "POST", {}))
          .status,
      ).toBe(403);
      expect((await request("/conversations", c)).body).toEqual([]);
    });
    it("persists messages, unread counters and sent/delivered/read cursors", async () => {
      const sent = await request(
        `/conversations/${direct.id}/messages`,
        a,
        "POST",
        { kind: "text", text: "A real test message" },
      );
      expect(sent.status).toBe(200);
      message = sent.body;
      expect(message.status).toBe("sent");
      expect(
        (await request(`/conversations/${direct.id}`, b)).body.unread,
      ).toBe(1);
      await request(`/conversations/${direct.id}/messages`, b);
      expect(
        (await request(`/conversations/${direct.id}/messages`, a)).body[0]
          .status,
      ).toBe("delivered");
      await request(`/conversations/${direct.id}/read`, b, "POST", {});
      expect(
        (await request(`/conversations/${direct.id}/messages`, a)).body[0]
          .status,
      ).toBe("read");
      expect(
        (await request(`/conversations/${direct.id}`, b)).body.unread,
      ).toBe(0);
      expect(
        (
          await request(
            `/conversations/${direct.id}/messages?before=${message.id}`,
            a,
          )
        ).body,
      ).toEqual([]);
    });
    it("validates messages and honors disabled read receipts and last-seen privacy", async () => {
      expect(
        (
          await request(`/conversations/${direct.id}/messages`, a, "POST", {
            kind: "text",
            text: " ",
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await request(`/conversations/${direct.id}/messages`, a, "POST", {
            kind: "text",
            text: "x",
            senderId: bob.id,
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await request("/me", b, "PATCH", {
            readReceipts: false,
            showLastSeen: false,
          })
        ).status,
      ).toBe(200);
      expect(
        (await request("/me", b, "PATCH", { email: "other@example.test" }))
          .status,
      ).toBe(400);
      const sent = await request(
        `/conversations/${direct.id}/messages`,
        a,
        "POST",
        { kind: "text", text: "Private receipts" },
      );
      await request(`/conversations/${direct.id}/read`, b, "POST", {});
      const history = (await request(`/conversations/${direct.id}/messages`, a))
        .body;
      expect(history.find((m: Message) => m.id === sent.body.id).status).toBe(
        "delivered",
      );
      const peer = (await request(`/users/${bob.id}`, a)).body;
      expect(peer.lastSeen).toBeNull();
      expect(peer.online).toBe(false);
    });
    it("enforces group-admin-only member and profile management", async () => {
      group = (
        await request("/conversations/group", a, "POST", {
          name: "Test group",
          memberIds: [bob.id],
        })
      ).body;
      expect(group.adminId).toBe(alice.id);
      expect(
        (
          await request(`/conversations/${group.id}`, b, "PATCH", {
            name: "Hijacked",
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await request(`/conversations/${group.id}/members`, b, "POST", {
            userId: carol.id,
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await request(`/conversations/${group.id}/members`, a, "POST", {
            userId: carol.id,
          })
        ).status,
      ).toBe(200);
      expect((await request(`/conversations/${group.id}`, c)).status).toBe(200);
      expect(
        (
          await request(
            `/conversations/${group.id}/members/${alice.id}`,
            a,
            "DELETE",
          )
        ).status,
      ).toBe(400);
      expect(
        (
          await request(`/conversations/${direct.id}`, a, "PATCH", {
            name: "Not group",
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await request(`/conversations/${group.id}`, a, "PATCH", {
            name: "Renamed",
          })
        ).body.name,
      ).toBe("Renamed");
    });
    it("aggregates group receipts across every recipient, not just the first reader", async () => {
      await request("/me", b, "PATCH", { readReceipts: true });
      const sent = await request(
        `/conversations/${group.id}/messages`,
        a,
        "POST",
        { kind: "text", text: "All recipients matter" },
      );
      await request(`/conversations/${group.id}/read`, b, "POST", {});
      let history = (await request(`/conversations/${group.id}/messages`, a))
        .body;
      expect(history.find((m: Message) => m.id === sent.body.id).status).toBe(
        "sent",
      );
      await request(`/conversations/${group.id}/messages`, c);
      history = (await request(`/conversations/${group.id}/messages`, a)).body;
      expect(history.find((m: Message) => m.id === sent.body.id).status).toBe(
        "delivered",
      );
      await request(`/conversations/${group.id}/read`, c, "POST", {});
      history = (await request(`/conversations/${group.id}/messages`, a)).body;
      expect(history.find((m: Message) => m.id === sent.body.id).status).toBe(
        "read",
      );
    });
    it("authorizes uploads before storage and validates MIME content and size", async () => {
      const initialUploads = external.uploads;
      const upload = {
        conversationId: direct.id,
        fileName: "note.txt",
        mimeType: "text/plain",
        data: Buffer.from("hello media").toString("base64"),
      };
      expect((await request("/uploads", c, "POST", upload)).status).toBe(403);
      expect(external.uploads).toBe(initialUploads);
      expect(
        (
          await request("/uploads", a, "POST", {
            ...upload,
            mimeType: "text/html",
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await request("/uploads", a, "POST", {
            ...upload,
            mimeType: "image/png",
          })
        ).status,
      ).toBe(400);
      expect(
        (await request("/uploads", a, "POST", { ...upload, data: "!!!!" }))
          .status,
      ).toBe(400);
      expect(
        (
          await request("/uploads", a, "POST", {
            ...upload,
            data: Buffer.alloc(20 * 1024 * 1024 + 1, 65).toString("base64"),
          })
        ).status,
      ).toBe(413);
      expect(external.uploads).toBe(initialUploads);
    }, 20000);
    it("scopes private attachments to their owner and conversation and signs authorized downloads", async () => {
      const upload = (
        await request("/uploads", a, "POST", {
          conversationId: direct.id,
          fileName: "note.txt",
          mimeType: "text/plain",
          data: Buffer.from("hello media").toString("base64"),
        })
      ).body;
      expect(upload.key).toMatch(/^private\/ekasichat\//);
      expect(upload.url).toContain("expires=300");
      expect((await request(`/media/${upload.id}`, b)).status).toBe(403); // not sent yet
      expect(
        (
          await request(`/conversations/${group.id}/messages`, a, "POST", {
            kind: "document",
            mediaId: upload.id,
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await request(`/conversations/${direct.id}/messages`, b, "POST", {
            kind: "document",
            mediaId: upload.id,
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await request(`/conversations/${direct.id}/messages`, a, "POST", {
            kind: "image",
            mediaId: upload.id,
          })
        ).status,
      ).toBe(400);
      const sent = await request(
        `/conversations/${direct.id}/messages`,
        a,
        "POST",
        { kind: "document", mediaId: upload.id },
      );
      expect(sent.status).toBe(200);
      expect(sent.body.fileName).toBe("note.txt");
      expect((await request(`/media/${upload.id}`, b)).body.expiresIn).toBe(
        300,
      );
      const signed = external.signed;
      expect((await request(`/media/${upload.id}`, c)).status).toBe(403);
      expect(external.signed).toBe(signed);
      expect(
        (
          await request(`/conversations/${direct.id}/messages`, a, "POST", {
            kind: "document",
            mediaId: upload.id,
          })
        ).status,
      ).toBe(409);
      const stored = (
        await (await getDb())!
          .select()
          .from(chatMedia)
          .where(eq(chatMedia.id, upload.id))
      )[0];
      expect(stored.key).toBe(upload.key);
      expect((stored as unknown as { url?: string }).url).toBeUndefined();
    });
    it("validates image, video and voice formats and prevents avatar theft", async () => {
      const png = Buffer.from(
        "89504e470d0a1a0a0000000d49484452",
        "hex",
      ).toString("base64");
      const avatar = (
        await request("/uploads", a, "POST", {
          purpose: "avatar",
          fileName: "avatar.png",
          mimeType: "image/png",
          data: png,
        })
      ).body;
      expect(
        (await request("/me", b, "PATCH", { avatarKey: avatar.key })).status,
      ).toBe(403);
      expect(
        (await request("/me", a, "PATCH", { avatarKey: avatar.key })).body
          .avatarUrl,
      ).toContain("expires=300");
      expect((await request(`/media/${avatar.id}`, b)).status).toBe(200);
      const mediaCases = [
        { kind: "image", mimeType: "image/png", data: png },
        {
          kind: "video",
          mimeType: "video/mp4",
          data: Buffer.from("000000186674797069736f6d00000200", "hex").toString(
            "base64",
          ),
        },
        {
          kind: "voice",
          mimeType: "audio/mp4",
          data: Buffer.from("00000018667479704d34412000000200", "hex").toString(
            "base64",
          ),
        },
      ];
      for (const item of mediaCases) {
        const upload = await request("/uploads", a, "POST", {
          conversationId: direct.id,
          fileName: "test",
          mimeType: item.mimeType,
          data: item.data,
        });
        expect(upload.status).toBe(200);
        const sent = await request(
          `/conversations/${direct.id}/messages`,
          a,
          "POST",
          {
            kind: item.kind,
            mediaId: upload.body.id,
            ...(item.kind === "voice" ? { duration: 2.5 } : {}),
          },
        );
        expect(sent.status).toBe(200);
        expect(sent.body.kind).toBe(item.kind);
      }
    });
    it("verifies socket auth and supports both polling and websocket transports", async () => {
      const denied = socket("bad-token");
      const error = await new Promise<Error>((resolve) =>
        denied.once("connect_error", resolve),
      );
      expect(error.message).toContain("verified");
      const client = socket(a, ["polling", "websocket"]);
      await connected(client);
      expect(client.connected).toBe(true);
    });
    it("sends typing only to current members and blocks outsider typing", async () => {
      const ac = socket(a),
        bc = socket(b),
        cc = socket(c);
      await Promise.all([connected(ac), connected(bc), connected(cc)]);
      const typingB: unknown[] = [],
        typingC: unknown[] = [];
      bc.on("typing", (payload) => typingB.push(payload));
      cc.on("typing", (payload) => typingC.push(payload));
      ac.emit("typing", { conversationId: direct.id, isTyping: true });
      await pause();
      expect(typingB).toContainEqual({
        conversationId: direct.id,
        userId: alice.id,
        isTyping: true,
      });
      expect(typingC).toEqual([]);
      cc.emit("typing", { conversationId: direct.id, isTyping: true });
      await pause();
      expect(typingB).toHaveLength(1);
    });
    it("immediately revokes removed members' route, media, typing and changed-event access", async () => {
      const ac = socket(a),
        cc = socket(c);
      await Promise.all([connected(ac), connected(cc)]);
      const upload = (
        await request("/uploads", a, "POST", {
          conversationId: group.id,
          fileName: "group.txt",
          mimeType: "text/plain",
          data: Buffer.from("group media").toString("base64"),
        })
      ).body;
      await request(`/conversations/${group.id}/messages`, a, "POST", {
        kind: "document",
        mediaId: upload.id,
      });
      expect((await request(`/media/${upload.id}`, c)).status).toBe(200);
      await request(
        `/conversations/${group.id}/members/${carol.id}`,
        a,
        "DELETE",
      );
      await pause();
      const changed: unknown[] = [],
        typing: unknown[] = [];
      cc.on("changed", (payload) => changed.push(payload));
      ac.on("typing", (payload) => typing.push(payload));
      expect(
        (await request(`/conversations/${group.id}/messages`, c)).status,
      ).toBe(403);
      expect((await request(`/media/${upload.id}`, c)).status).toBe(403);
      expect(
        (await request(`/conversations/${group.id}/read`, c, "POST", {}))
          .status,
      ).toBe(403);
      cc.emit("typing", { conversationId: group.id, isTyping: true });
      await request(`/conversations/${group.id}/messages`, a, "POST", {
        kind: "text",
        text: "After removal",
      });
      await pause();
      expect(changed).toEqual([]);
      expect(typing).toEqual([]);
    });
    it("disconnects sockets when the Supabase access token expires", async () => {
      const short = token("short", Math.floor(Date.now() / 1000) + 2);
      const client = socket(short);
      await connected(client);
      await new Promise<void>((resolve) =>
        client.once("disconnect", () => resolve()),
      );
      expect(client.connected).toBe(false);
    }, 5000);
    it("stores Expo tokens, respects notifications disabled and unregisters only own tokens", async () => {
      const pushToken = "ExponentPushToken[isolated_test_token]";
      await request("/me", b, "PATCH", { notifications: false });
      expect(
        (await request("/push-token", b, "POST", { token: pushToken })).status,
      ).toBe(200);
      expect(
        (await request("/push-token", b, "POST", { token: "invalid" })).status,
      ).toBe(400);
      expect(
        (await request("/push-token", a, "DELETE", { token: pushToken }))
          .status,
      ).toBe(200);
      expect(await (await getDb())!.select().from(chatPushTokens)).toHaveLength(
        1,
      );
      expect(
        (
          await request(`/conversations/${direct.id}/messages`, a, "POST", {
            kind: "text",
            text: "Notifications disabled",
          })
        ).status,
      ).toBe(200);
      expect(
        (await request("/push-token", b, "DELETE", { token: pushToken }))
          .status,
      ).toBe(200);
      expect(await (await getDb())!.select().from(chatPushTokens)).toHaveLength(
        0,
      );
    });
    it("returns validation errors and rate limits username availability checks", async () => {
      const invalid = await fetch(`${base}/api/chat/me`, {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${a}`,
          "Content-Type": "application/json",
        },
        body: "{",
      });
      expect(invalid.status).toBe(400);
      let status = 0;
      for (let i = 0; i < 31; i++)
        status = (await request("/auth/check-username?username=free")).status;
      expect(status).toBe(429);
    });
  },
);
