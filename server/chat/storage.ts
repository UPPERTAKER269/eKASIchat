import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { ChatError } from "./common";

export const MAX_MEDIA_BYTES = 20 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 5 * 1024 * 1024;
const allowed = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/3gpp",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/aac",
  "audio/mpeg",
  "audio/ogg",
  "audio/webm",
  "audio/wav",
  "audio/x-wav",
  "audio/3gpp",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/zip",
]);
export function mediaKind(
  mime: string,
): "image" | "video" | "voice" | "document" {
  return mime.startsWith("image/")
    ? "image"
    : mime.startsWith("video/")
      ? "video"
      : mime.startsWith("audio/")
        ? "voice"
        : "document";
}
export function validateMedia(data: string, mime: string, avatar: boolean) {
  if (
    !allowed.has(mime) ||
    (avatar &&
      ![
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/heic",
        "image/heif",
      ].includes(mime))
  )
    throw new ChatError(400, "Unsupported media type.");
  const maxBytes = mime.startsWith("video/") ? MAX_VIDEO_BYTES : MAX_MEDIA_BYTES;
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  if (
    data.length > Math.ceil(maxBytes / 3) * 4 ||
    (data.length / 4) * 3 - padding > maxBytes
  )
    throw new ChatError(
      413,
      mime.startsWith("video/") ? "Video exceeds 5 MB." : "File exceeds 20 MB.",
    );
  // Do not use a repeated-group regex on multi-megabyte inputs (V8 can exhaust its stack).
  if (
    !data ||
    data.length % 4 !== 0 ||
    /[^A-Za-z0-9+/=]/.test(data) ||
    data.slice(0, data.length - padding).includes("=")
  )
    throw new ChatError(400, "Invalid base64 upload.");
  const bytes = Buffer.from(data, "base64");
  if (!bytes.length || bytes.length > maxBytes)
    throw new ChatError(
      413,
      mime.startsWith("video/")
        ? "Video must be between 1 byte and 5 MB."
        : "File must be between 1 byte and 20 MB.",
    );
  const ascii = bytes.subarray(0, 512).toString("latin1");
  const hex = bytes.subarray(0, 16).toString("hex");
  const zip = hex.startsWith("504b0304");
  const iso = bytes.subarray(4, 8).toString() === "ftyp";
  const webm = hex.startsWith("1a45dfa3");
  let valid = true;
  if (mime === "image/jpeg") valid = hex.startsWith("ffd8ff");
  else if (mime === "image/png") valid = hex.startsWith("89504e470d0a1a0a");
  else if (mime === "image/gif")
    valid = ascii.startsWith("GIF87a") || ascii.startsWith("GIF89a");
  else if (mime === "image/webp")
    valid = ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP";
  else if (
    [
      "image/heic",
      "image/heif",
      "video/mp4",
      "video/quicktime",
      "video/3gpp",
      "audio/mp4",
      "audio/m4a",
      "audio/x-m4a",
      "audio/3gpp",
    ].includes(mime)
  )
    valid = iso;
  else if (mime.endsWith("webm")) valid = webm;
  else if (mime === "application/pdf") valid = ascii.startsWith("%PDF-");
  else if (mime === "audio/ogg") valid = ascii.startsWith("OggS");
  else if (mime.includes("wav"))
    valid = ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WAVE";
  else if (mime === "audio/mpeg")
    valid =
      ascii.startsWith("ID3") || (bytes[0] === 255 && (bytes[1] & 224) === 224);
  else if (mime === "audio/aac")
    valid = bytes[0] === 255 && (bytes[1] & 246) === 240;
  else if (mime.includes("openxmlformats") || mime === "application/zip")
    valid = zip;
  else if (
    [
      "application/msword",
      "application/vnd.ms-excel",
      "application/vnd.ms-powerpoint",
    ].includes(mime)
  )
    valid = hex.startsWith("d0cf11e0a1b11e1");
  else if (mime.startsWith("text/")) {
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      valid = !bytes.includes(0);
    } catch {
      valid = false;
    }
  }
  if (!valid)
    throw new ChatError(
      400,
      "File content does not match its declared media type.",
    );
  return bytes;
}
let client: SupabaseClient | null = null;
function supabase() {
  const base = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!base || !key)
    throw new ChatError(503, "Supabase chat-media storage is not configured.");
  return (client ??= createClient(base, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  }));
}
function storagePath(ownerId: number) {
  return `attachments/${ownerId}/${randomUUID()}`;
}
export async function putMedia(bytes: Buffer, mime: string, ownerId: number) {
  const key = storagePath(ownerId);
  const { error } = await supabase().storage.from("chat-media").upload(key, bytes, {
    contentType: mime,
    upsert: false,
  });
  if (error) throw new ChatError(503, "Media upload failed. Please try again.");
  return key;
}
export async function signMedia(key: string) {
  const { data, error } = await supabase().storage.from("chat-media").createSignedUrl(key, 300);
  if (error || !data?.signedUrl)
    throw new ChatError(503, "Media download is temporarily unavailable.");
  return data.signedUrl;
}
export async function removeMedia(key: string) {
  const { error } = await supabase().storage.from("chat-media").remove([key]);
  if (error) throw new ChatError(503, "Delivered media could not be removed from storage.");
}
/*
 * Legacy managed-storage configuration is intentionally not used for chat media.
 * The bucket path is retained in chat_media.key/mediaPath for signed access and cleanup.
 */
function legacyConfig() {
  const base = process.env.MANUS_API_URL;
  const key = process.env.MANUS_API_KEY;
  if (!base || !key)
    throw new ChatError(503, "Managed media storage is not configured.");
  return { base, key };
}
async function presign(path: string, operation: "put" | "get") {
  const { base, key } = legacyConfig();
  if (!path.startsWith("private/ekasichat/"))
    throw new ChatError(400, "Invalid private media key.");
  const url = new URL(
    `v1/storage/presign/${operation}`,
    base.replace(/\/+$/, "") + "/",
  );
  url.searchParams.set("path", path);
  if (operation === "get") url.searchParams.set("expires", "300");
  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(15000),
    });
    const body = (await response.json()) as { url?: string; error?: unknown };
    if (
      !response.ok ||
      body.error ||
      !body.url ||
      new URL(body.url).protocol !== "https:"
    )
      throw new Error("presign");
    return body.url;
  } catch {
    throw new ChatError(
      503,
      "Managed media storage is temporarily unavailable.",
    );
  }
}
