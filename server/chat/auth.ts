import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { eq } from "drizzle-orm";
import type { Request } from "express";
import { z } from "zod";
import { chatAccounts, type ChatAccount } from "../../drizzle/schema";
import { ChatError, database, duplicate } from "./common";

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(30)
  .regex(
    /^[a-z0-9_]+$/,
    "Username must contain only letters, numbers and underscores (3–30 characters).",
  );
let client: SupabaseClient | undefined;
let clientConfig = "";
export function authConfig() {
  const url = process.env.SUPABASE_URL?.trim() || "";
  const anonKey = process.env.SUPABASE_ANON_KEY?.trim() || "";
  let configured = false;
  try {
    configured = !!anonKey && new URL(url).protocol === "https:";
  } catch {
    /* fail closed */
  }
  // Refuse an accidentally mislabelled privileged key; this endpoint is intentionally public.
  if (anonKey.startsWith("sb_secret_")) configured = false;
  if (anonKey.split(".").length === 3) {
    try {
      const payload = JSON.parse(
        Buffer.from(anonKey.split(".")[1], "base64url").toString("utf8"),
      );
      if (payload.role !== "anon") configured = false;
    } catch {
      configured = false;
    }
  }
  return configured
    ? { url, anonKey, configured }
    : { url: "", anonKey: "", configured: false };
}
function supabase() {
  const config = authConfig();
  if (!config.configured)
    throw new ChatError(
      503,
      "Supabase authentication is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY.",
    );
  const key = config.url + config.anonKey;
  if (!client || clientConfig !== key) {
    client = createClient(config.url, config.anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        fetch: (input, init) =>
          fetch(input, { ...init, signal: AbortSignal.timeout(10000) }),
      },
    });
    clientConfig = key;
  }
  return client;
}
export interface Identity {
  account: ChatAccount;
  expiresAt: number;
}
export async function authenticate(token: unknown): Promise<Identity> {
  const auth = supabase(); // Missing configuration is always an explicit 503, including unauthenticated calls.
  if (typeof token !== "string" || !token || token.length > 16384)
    throw new ChatError(401, "A valid Supabase access token is required.");
  let verified;
  try {
    verified = await auth.auth.getUser(token);
  } catch {
    throw new ChatError(
      503,
      "The authentication provider is temporarily unavailable.",
    );
  }
  if (verified.error || !verified.data.user) {
    const status = verified.error?.status;
    throw new ChatError(
      verified.error && (!status || status >= 500) ? 503 : 401,
      "Your session could not be verified. Please sign in again.",
    );
  }
  const user = verified.data.user;
  if (
    !z.uuid().safeParse(user.id).success ||
    !user.email ||
    !user.email_confirmed_at
  )
    throw new ChatError(401, "A verified email account is required.");
  // Expiry is read ONLY after server-side getUser verification; it never authenticates a token.
  let expiresAt = 0;
  try {
    const payload = JSON.parse(
      Buffer.from(token.split(".")[1], "base64url").toString("utf8"),
    );
    if (Number.isSafeInteger(payload.exp)) expiresAt = payload.exp * 1000;
  } catch {
    /* reject malformed/opaque access tokens rather than create unbounded sockets */
  }
  if (expiresAt <= Date.now())
    throw new ChatError(401, "Your session has expired. Please sign in again.");
  const db = await database();
  let [account] = await db
    .select()
    .from(chatAccounts)
    .where(eq(chatAccounts.supabaseId, user.id))
    .limit(1);
  if (!account) {
    const username = usernameSchema.safeParse(user.user_metadata?.username);
    const name = z
      .string()
      .trim()
      .min(1)
      .max(80)
      .safeParse(user.user_metadata?.name);
    if (!username.success || !name.success)
      throw new ChatError(
        409,
        "Your verified account needs a valid username (3–30 letters, numbers or underscores) and name in Supabase profile metadata.",
      );
    try {
      await db
        .insert(chatAccounts)
        .values({
          supabaseId: user.id,
          email: user.email,
          username: username.data,
          name: name.data,
        });
    } catch (error) {
      if (!duplicate(error)) throw error;
      // A simultaneous bootstrap of this identity is safe; a different identity's username is not.
      const [existing] = await db
        .select()
        .from(chatAccounts)
        .where(eq(chatAccounts.supabaseId, user.id))
        .limit(1);
      if (!existing)
        throw new ChatError(
          409,
          "This username is already taken. Choose another username in your Supabase profile and try again.",
        );
    }
    [account] = await db
      .select()
      .from(chatAccounts)
      .where(eq(chatAccounts.supabaseId, user.id))
      .limit(1);
  }
  if (!account)
    throw new ChatError(503, "Profile provisioning is unavailable.");
  if (account.email !== user.email) {
    await db
      .update(chatAccounts)
      .set({ email: user.email })
      .where(eq(chatAccounts.id, account.id));
    account.email = user.email;
  }
  return { account, expiresAt };
}
export function bearer(req: Request) {
  const header = req.headers.authorization;
  return header?.startsWith("Bearer ") ? header.slice(7) : undefined;
}
