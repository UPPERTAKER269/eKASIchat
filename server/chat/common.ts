import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { getDb } from "../db";

export class ChatError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const asyncRoute =
  (fn: RequestHandler): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
export async function database() {
  const db = await getDb();
  if (!db) throw new ChatError(503, "Chat database is unavailable.");
  return db;
}
export function numericId(value: unknown): number {
  if (typeof value !== "string" || !/^[1-9]\d{0,9}$/.test(value))
    throw new ChatError(400, "Invalid ID.");
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id > 2147483647)
    throw new ChatError(400, "Invalid ID.");
  return id;
}
export function duplicate(error: unknown): boolean {
  const e = error as { code?: string; cause?: unknown };
  return e?.code === "ER_DUP_ENTRY" || (!!e?.cause && duplicate(e.cause));
}
export const chatErrorHandler: ErrorRequestHandler = (
  error,
  _req,
  res,
  _next,
) => {
  if (error instanceof ChatError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  if (error instanceof ZodError) {
    res
      .status(400)
      .json({ error: error.issues[0]?.message || "Invalid request." });
    return;
  }
  if (duplicate(error)) {
    res.status(409).json({ error: "This record already exists." });
    return;
  }
  const status = (error as { status?: number })?.status;
  if (status === 413) {
    res.status(413).json({ error: "Upload exceeds the 20 MB limit." });
    return;
  }
  if (status === 400 && error instanceof SyntaxError) {
    res.status(400).json({ error: "Invalid JSON." });
    return;
  }
  // Never log SQL, identities, tokens, media URLs or upstream response bodies.
  console.error("[chat] request failed");
  res.status(500).json({ error: "Chat request failed. Please try again." });
};
