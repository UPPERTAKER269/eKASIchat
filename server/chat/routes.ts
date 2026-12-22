import express, { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { chatAccounts } from "../../drizzle/schema";
import { authenticate, authConfig, bearer, usernameSchema } from "./auth";
import { asyncRoute, chatErrorHandler, database, numericId } from "./common";
import { ChatService } from "./service";

const id = z.number().int().positive().max(2147483647);
const avatarKey = z.string().min(1).max(255).nullable().optional();
const profile = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    bio: z.string().trim().max(300).optional(),
    avatarKey,
    notifications: z.boolean().optional(),
    readReceipts: z.boolean().optional(),
    showLastSeen: z.boolean().optional(),
  })
  .strict();
const groupPatch = z
  .object({ name: z.string().trim().min(1).max(100).optional(), avatarKey })
  .strict();
const pushSchema = z
  .object({
    token: z
      .string()
      .max(200)
      .regex(
        /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/,
        "Invalid Expo push token.",
      ),
  })
  .strict();
function limiter(limit: number, windowMs = 60000) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many requests. Please try again shortly." },
  });
}
export function createChatRouter(service = new ChatService()) {
  const router = Router();
  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  router.use(limiter(300));
  router.get("/auth/config", (_req, res) => {
    res.json(authConfig());
  });
  router.get(
    "/auth/check-username",
    limiter(30),
    asyncRoute(async (req, res) => {
      const username = usernameSchema.parse(req.query.username);
      const db = await database();
      const rows = await db
        .select({ id: chatAccounts.id })
        .from(chatAccounts)
        .where(eq(chatAccounts.username, username))
        .limit(1);
      res.json({ available: rows.length === 0 });
    }),
  );
  router.use(
    asyncRoute(async (req, res, next) => {
      res.locals.identity = await authenticate(bearer(req));
      next();
    }),
  );
  // Authenticate BEFORE parsing potentially large base64 bodies. No cookies or preview auth bypass.
  router.use(express.json({ limit: "29mb" }));
  const userId = (res: express.Response): number =>
    res.locals.identity.account.id;
  router.get(
    "/me",
    asyncRoute(async (_req, res) => {
      res.json(await service.me(res.locals.identity.account));
    }),
  );
  router.patch(
    "/me",
    asyncRoute(async (req, res) => {
      res.json(await service.updateMe(userId(res), profile.parse(req.body)));
    }),
  );
  router.get(
    "/users",
    asyncRoute(async (req, res) => {
      const q = z
        .string()
        .max(30)
        .parse(req.query.q ?? "");
      res.json(await service.search(q, userId(res)));
    }),
  );
  router.get(
    "/users/:id",
    asyncRoute(async (req, res) => {
      const account = await service.account(numericId(req.params.id));
      res.json(await service.publicUser(account));
    }),
  );
  router.get(
    "/admin/verification/users",
    asyncRoute(async (_req, res) => {
      res.json(await service.verificationUsers(userId(res)));
    }),
  );
  router.patch(
    "/admin/verification/users/:id",
    asyncRoute(async (req, res) => {
      const input = z.object({ verified: z.boolean() }).strict().parse(req.body);
      res.json(
        await service.setVerified(
          userId(res),
          numericId(req.params.id),
          input.verified,
        ),
      );
    }),
  );
  router.get(
    "/contacts",
    asyncRoute(async (_req, res) => {
      res.json(await service.contacts(userId(res)));
    }),
  );
  router.post(
    "/contacts",
    asyncRoute(async (req, res) => {
      const input = z.object({ userId: id }).strict().parse(req.body);
      await service.saveContact(userId(res), input.userId);
      res.json({ ok: true });
    }),
  );
  router.delete(
    "/contacts/:id",
    asyncRoute(async (req, res) => {
      await service.removeContact(userId(res), numericId(req.params.id));
      res.json({ ok: true });
    }),
  );
  router.get(
    "/conversations",
    asyncRoute(async (_req, res) => {
      res.json(await service.listConversations(userId(res)));
    }),
  );
  router.post(
    "/conversations/direct",
    limiter(30),
    asyncRoute(async (req, res) => {
      const input = z.object({ userId: id }).strict().parse(req.body);
      res.json(await service.direct(userId(res), input.userId));
    }),
  );
  router.post(
    "/conversations/group",
    limiter(20),
    asyncRoute(async (req, res) => {
      const input = z
        .object({
          name: z.string().trim().min(1).max(100),
          memberIds: z.array(id).min(1).max(99),
        })
        .strict()
        .parse(req.body);
      res.json(await service.group(userId(res), input.name, input.memberIds));
    }),
  );
  router.get(
    "/conversations/:id",
    asyncRoute(async (req, res) => {
      res.json(
        await service.conversation(numericId(req.params.id), userId(res)),
      );
    }),
  );
  router.patch(
    "/conversations/:id",
    asyncRoute(async (req, res) => {
      res.json(
        await service.updateGroup(
          numericId(req.params.id),
          userId(res),
          groupPatch.parse(req.body),
        ),
      );
    }),
  );
  router.post(
    "/conversations/:id/members",
    asyncRoute(async (req, res) => {
      const input = z.object({ userId: id }).strict().parse(req.body);
      await service.manageMember(
        numericId(req.params.id),
        userId(res),
        input.userId,
        true,
      );
      res.json({ ok: true });
    }),
  );
  router.delete(
    "/conversations/:id/members/:userId",
    asyncRoute(async (req, res) => {
      await service.manageMember(
        numericId(req.params.id),
        userId(res),
        numericId(req.params.userId),
        false,
      );
      res.json({ ok: true });
    }),
  );
  router.get(
    "/conversations/:id/messages",
    asyncRoute(async (req, res) => {
      res.json(
        await service.history(
          numericId(req.params.id),
          userId(res),
          req.query.before === undefined
            ? undefined
            : numericId(req.query.before),
        ),
      );
    }),
  );
  router.post(
    "/conversations/:id/messages",
    limiter(90),
    asyncRoute(async (req, res) => {
      const input = z
        .object({
          kind: z.enum(["text", "image", "video", "document", "voice"]),
          text: z.string().max(10000).optional(),
          mediaId: id.optional(),
          duration: z.number().finite().positive().max(3600).optional(),
        })
        .strict()
        .parse(req.body);
      res.json(
        await service.send(numericId(req.params.id), userId(res), input),
      );
    }),
  );
  router.post(
    "/conversations/:id/read",
    asyncRoute(async (req, res) => {
      await service.cursor(numericId(req.params.id), userId(res), true);
      res.json({ ok: true });
    }),
  );
  router.post(
    "/conversations/:id/messages/:messageId/ack",
    asyncRoute(async (req, res) => {
      const conversationId = numericId(req.params.id);
      const result = await service.acknowledgeDelivery(
        numericId(req.params.messageId),
        userId(res),
      );
      if (result.ok && !result.deleted) await service.member(conversationId, userId(res));
      res.json(result);
    }),
  );
  router.post(
    "/uploads",
    limiter(30, 3600000),
    asyncRoute(async (req, res) => {
      const input = z
        .object({
          conversationId: id.optional(),
          purpose: z.literal("avatar").optional(),
          fileName: z.string().trim().min(1).max(180),
          mimeType: z
            .string()
            .max(100)
            .transform((value) => value.split(";")[0].trim().toLowerCase()),
          data: z.string().min(1),
        })
        .strict()
        .parse(req.body);
      res.json(await service.upload(userId(res), input));
    }),
  );
  router.get(
    "/media/:id",
    asyncRoute(async (req, res) => {
      res.json(await service.download(numericId(req.params.id), userId(res)));
    }),
  );
  router.post(
    "/push-token",
    asyncRoute(async (req, res) => {
      await service.savePush(userId(res), pushSchema.parse(req.body).token);
      res.json({ ok: true });
    }),
  );
  router.delete(
    "/push-token",
    asyncRoute(async (req, res) => {
      await service.removePush(userId(res), pushSchema.parse(req.body).token);
      res.json({ ok: true });
    }),
  );
  router.use((_req, res) => {
    res
      .status(404)
      .json({
        error:
          "Chat endpoint not found. Account sign-in and password flows are provided by Supabase.",
      });
  });
  router.use(chatErrorHandler);
  return router;
}
