import "dotenv/config";
import path from "node:path";
import express from "express";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { registerStorageProxy } from "./storageProxy";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { createCorsMiddleware } from "./cors";
import { clearLegacySessionCookie } from "./cookies";
import { createChatRouter } from "../chat/routes";
import { ChatService } from "../chat/service";
import { attachChatSockets } from "../chat/socket";

async function startServer() {
  const app = express();
  app.set("trust proxy", 1);
  const server = createServer(app);

  app.use(createCorsMiddleware());
  app.use(clearLegacySessionCookie());

  const chat = new ChatService();
  app.use("/api/chat", createChatRouter(chat));
  attachChatSockets(server, chat);

  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));

  registerStorageProxy(app);
  registerOAuthRoutes(app);

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, timestamp: Date.now() });
  });

  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    }),
  );

  const webDist = path.join(process.cwd(), "web-dist");
  app.use(express.static(webDist, { index: "index.html" }));
  app.get("/privacy", (_req, res, next) => {
    res.sendFile(path.join(webDist, "privacy.html"), (error) => {
      if (error) next(error);
    });
  });
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api/") || req.path.includes(".")) return next();
    res.sendFile(path.join(webDist, "index.html"), (error) => {
      if (error) next(error);
    });
  });

  const port = parseInt(process.env.PORT || "3000");
  server.listen(port, () => {
    console.log("[api] server listening");
  });
}

startServer().catch(() => {
  console.error("[api] server failed to start");
});
