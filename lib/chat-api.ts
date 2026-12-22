import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { getApiBaseUrl } from "@/constants/oauth";

let accessToken: string | null = null;
export function setAccessToken(token: string | null) {
  accessToken = token;
}
export function getAccessToken() {
  return accessToken;
}
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const response = await fetch(`${getApiBaseUrl()}/api/chat${path}`, {
    method: options.method ?? "GET",
    headers: {
      Accept: "application/json",
      ...(options.body !== undefined
        ? { "Content-Type": "application/json" }
        : {}),
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    ...(options.body !== undefined
      ? { body: JSON.stringify(options.body) }
      : {}),
    signal: AbortSignal.timeout(12000),
  });
  const data = await response
    .json()
    .catch(() => ({ error: "The server returned an unexpected response." }));
  if (!response.ok)
    throw new ApiError(
      data.error ?? "Something went wrong. Please try again.",
      response.status,
    );
  return data as T;
}
export async function uploadAsset(input: {
  uri: string;
  fileName: string;
  mimeType: string;
  conversationId?: number;
  purpose?: "avatar";
}): Promise<{ id: number; key: string; mediaPath: string; url: string }> {
  let data: string;
  if (Platform.OS === "web") {
    const response = await fetch(input.uri);
    const blob = await response.blob();
    if (blob.size > 20 * 1024 * 1024)
      throw new Error("Choose a file smaller than 20 MB.");
    data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.onerror = () => reject(new Error("Could not read this file."));
      reader.readAsDataURL(blob);
    });
  } else {
    const info = await FileSystem.getInfoAsync(input.uri);
    if (!info.exists) throw new Error("This file is no longer available.");
    if (info.size > 20 * 1024 * 1024)
      throw new Error("Choose a file smaller than 20 MB.");
    data = await FileSystem.readAsStringAsync(input.uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
  }
  return api("/uploads", {
    method: "POST",
    body: {
      fileName: input.fileName,
      mimeType: input.mimeType,
      data,
      ...(input.conversationId ? { conversationId: input.conversationId } : {}),
      ...(input.purpose ? { purpose: input.purpose } : {}),
    },
  });
}
