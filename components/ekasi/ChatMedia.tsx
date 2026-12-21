import { Ionicons } from "@expo/vector-icons";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import * as DocumentPicker from "expo-document-picker";
import { File as NativeFile } from "expo-file-system";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import { useVideoPlayer, VideoView } from "expo-video";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Keyboard,
  Linking,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { api, uploadAsset } from "@/lib/chat-api";
import { cacheMedia, getCachedMedia } from "@/lib/local-chat";
import type { Message } from "@shared/chat";

const colors = {
  cream: "#F6F5EF",
  ink: "#17221D",
  lime: "#B7E66B",
  forest: "#234A35",
  muted: "#7B8379",
};
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_VIDEO_BYTES = 5 * 1024 * 1024;
const EXPIRED_MEDIA =
  "This media could not be loaded. Refresh the conversation to get a new secure link.";

function timeLabel(seconds: number): string {
  const value = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function useCachedVoiceUri(messageId: number, remoteUri: string) {
  const [source, setSource] = useState<string | null>(null);
  useEffect(() => {
    let mounted = true;
    if (Platform.OS === "web") {
      setSource(remoteUri);
      return () => {
        mounted = false;
      };
    }
    void (async () => {
      try {
        const directory = `${FileSystem.cacheDirectory}ekasichat-voice/`;
        const fileUri = `${directory}${messageId}.audio`;
        const cached = await FileSystem.getInfoAsync(fileUri);
        if (cached.exists) {
          if (mounted) setSource(fileUri);
          return;
        }
        await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
        const downloaded = await FileSystem.downloadAsync(remoteUri, fileUri);
        if (mounted) setSource(downloaded.uri);
      } catch {
        if (mounted) setSource(remoteUri);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [messageId, remoteUri]);
  return source;
}

function useCachedMediaUri(
  messageId: number,
  remoteUri: string,
  enabled: boolean,
) {
  const [source, setSource] = useState(remoteUri);
  useEffect(() => {
    let mounted = true;
    if (!enabled || !remoteUri) {
      setSource(remoteUri);
      return () => {
        mounted = false;
      };
    }
    void (async () => {
      try {
        const cached = await getCachedMedia(messageId);
        const localUri = cached ?? (await cacheMedia(messageId, remoteUri));
        if (mounted) setSource(localUri);
      } catch {
        if (mounted) setSource(remoteUri);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [enabled, messageId, remoteUri]);
  return source;
}

function UnavailableMedia({
  onError,
}: {
  onError?: (message: string) => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Media unavailable. Refresh the conversation to try again."
      onPress={() => onError?.(EXPIRED_MEDIA)}
      style={({ pressed }) => [styles.unavailable, pressed && styles.pressed]}
    >
      <Ionicons name="cloud-offline-outline" size={23} color={colors.muted} />
      <Text style={styles.unavailableText}>Media unavailable</Text>
      <Text style={styles.helper}>Refresh the conversation to try again.</Text>
    </Pressable>
  );
}

function ImageMessage({
  uri,
  name,
  onError,
}: {
  uri: string;
  name: string | null;
  onError?: (message: string) => void;
}) {
  const [preview, setPreview] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const fail = () => {
    setFailed(true);
    setPreview(false);
    onError?.(EXPIRED_MEDIA);
  };

  if (failed) return <UnavailableMedia onError={onError} />;

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open photo${name ? `: ${name}` : ""} full screen`}
        onPress={() => setPreview(true)}
        style={({ pressed }) => [styles.imageFrame, pressed && styles.pressed]}
      >
        <Image
          source={{ uri }}
          style={styles.image}
          resizeMode="cover"
          accessibilityLabel={name || "Shared photo"}
          onLoadEnd={() => setLoading(false)}
          onError={fail}
        />
        {loading && (
          <ActivityIndicator color={colors.forest} style={styles.mediaLoader} />
        )}
        <View style={styles.expandBadge}>
          <Ionicons name="expand-outline" size={15} color={colors.cream} />
        </View>
      </Pressable>
      <Modal
        visible={preview}
        transparent={false}
        animationType="fade"
        onRequestClose={() => setPreview(false)}
        presentationStyle="fullScreen"
      >
        <SafeAreaView style={styles.preview}>
          <View style={styles.previewHeader}>
            <Text style={styles.previewTitle} numberOfLines={1}>
              {name || "Photo"}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close photo preview"
              onPress={() => setPreview(false)}
              style={({ pressed }) => [
                styles.previewClose,
                pressed && styles.pressed,
              ]}
            >
              <Ionicons name="close" size={25} color={colors.cream} />
            </Pressable>
          </View>
          <Image
            source={{ uri }}
            resizeMode="contain"
            style={styles.fullImage}
            accessibilityLabel={name || "Shared photo, full screen"}
            onError={fail}
          />
        </SafeAreaView>
      </Modal>
    </>
  );
}

function VideoMessage({
  uri,
  onError,
}: {
  uri: string;
  onError?: (message: string) => void;
}) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = false;
  });
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const reported = useRef(false);
  const errorCallback = useRef(onError);
  useEffect(() => {
    errorCallback.current = onError;
  }, [onError]);

  useEffect(() => {
    const update = (status: string) => {
      setLoading(status === "loading" || status === "idle");
      if (status === "error") {
        setFailed(true);
        if (!reported.current) {
          reported.current = true;
          errorCallback.current?.(EXPIRED_MEDIA);
        }
      }
    };
    update(player.status);
    const subscription = player.addListener("statusChange", ({ status }) =>
      update(status),
    );
    return () => subscription.remove();
  }, [player]);

  if (failed) return <UnavailableMedia onError={onError} />;
  return (
    <View style={styles.videoFrame}>
      <VideoView
        player={player}
        style={styles.video}
        nativeControls
        fullscreenOptions={{ enable: true }}
        contentFit="contain"
        accessibilityLabel="Shared video"
      />
      {loading && (
        <ActivityIndicator
          color={colors.lime}
          style={styles.mediaLoader}
          pointerEvents="none"
        />
      )}
    </View>
  );
}

// These bars are a decorative audio icon, not a representation of the recording.
const AUDIO_ICON_BARS = [
  8, 15, 23, 12, 28, 19, 10, 25, 16, 30, 12, 20, 27, 14, 23, 9, 18, 29, 15, 24,
  12,
];

function VoiceMessage({
  messageId,
  uri,
  duration,
  onError,
}: {
  messageId: number;
  uri: string;
  duration: number | null;
  onError?: (message: string) => void;
}) {
  const source = useCachedVoiceUri(messageId, uri);
  const player = useAudioPlayer(source, { updateInterval: 200 });
  const status = useAudioPlayerStatus(player);
  const [seeking, setSeeking] = useState(false);
  const [failed, setFailed] = useState(false);
  const seekWidth = useRef(1);
  const reportedError = useRef<string | null>(null);
  const total =
    Number.isFinite(status.duration) && status.duration > 0
      ? status.duration
      : Math.max(0, duration || 0);
  const position = Number.isFinite(status.currentTime)
    ? Math.max(0, status.currentTime)
    : 0;
  const progress = total > 0 ? Math.min(1, position / total) : 0;

  useEffect(() => {
    if (status.error && reportedError.current !== status.error) {
      reportedError.current = status.error;
      setFailed(true);
      onError?.(EXPIRED_MEDIA);
    }
  }, [onError, status.error]);

  if (!source)
    return (
      <View style={[styles.voice, styles.voiceLoading]}>
        <ActivityIndicator size="small" color={colors.forest} />
        <Text style={styles.helper}>Downloading once…</Text>
      </View>
    );

  const seek = async (seconds: number) => {
    if (!status.isLoaded || seeking) return;
    setSeeking(true);
    try {
      await player.seekTo(Math.min(total, Math.max(0, seconds)));
    } catch (error) {
      onError?.(errorText(error, "Unable to seek in this voice note."));
    } finally {
      setSeeking(false);
    }
  };

  const toggle = async () => {
    if (seeking) return;
    try {
      if (status.playing) {
        player.pause();
      } else {
        if (status.didJustFinish || (total > 0 && position >= total - 0.1)) {
          await player.seekTo(0);
        }
        player.play();
      }
    } catch (error) {
      onError?.(errorText(error, EXPIRED_MEDIA));
    }
  };

  if (failed) return <UnavailableMedia onError={onError} />;
  return (
    <View style={styles.voice}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          status.playing ? "Pause voice note" : "Play voice note"
        }
        disabled={seeking}
        onPress={() => {
          void toggle();
        }}
        style={({ pressed }) => [
          styles.audioButton,
          pressed && styles.pressed,
          seeking && styles.disabled,
        ]}
      >
        {status.isBuffering || seeking ? (
          <ActivityIndicator size="small" color={colors.cream} />
        ) : (
          <Ionicons
            name={status.playing ? "pause" : "play"}
            size={19}
            color={colors.cream}
          />
        )}
      </Pressable>
      <View style={styles.voiceBody}>
        <View
          style={styles.bars}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {AUDIO_ICON_BARS.map((height, index) => (
            <View key={index} style={[styles.bar, { height }]} />
          ))}
        </View>
        <Pressable
          accessibilityRole="adjustable"
          accessibilityLabel="Voice note playback position"
          accessibilityValue={{
            min: 0,
            max: Math.round(total),
            now: Math.round(position),
            text: `${timeLabel(position)} of ${timeLabel(total)}`,
          }}
          accessibilityActions={[
            { name: "increment", label: "Forward five seconds" },
            { name: "decrement", label: "Back five seconds" },
          ]}
          onAccessibilityAction={({ nativeEvent }) => {
            void seek(
              position + (nativeEvent.actionName === "increment" ? 5 : -5),
            );
          }}
          onLayout={({ nativeEvent }) => {
            seekWidth.current = nativeEvent.layout.width || 1;
          }}
          onPress={({ nativeEvent }) => {
            void seek((nativeEvent.locationX / seekWidth.current) * total);
          }}
          style={styles.seekArea}
        >
          <View style={styles.progressTrack}>
            <View
              style={[styles.progressFill, { width: `${progress * 100}%` }]}
            />
          </View>
        </Pressable>
        <View style={styles.voiceLabels}>
          <Text style={styles.duration}>{timeLabel(position)}</Text>
          <Text style={styles.duration}>
            −{timeLabel(Math.max(0, total - position))}
          </Text>
        </View>
      </View>
      <Ionicons name="mic-outline" size={17} color={colors.muted} />
    </View>
  );
}

export interface MessageMediaProps {
  message: Message;
  onError?: (message: string) => void;
}

export function MessageMedia({ message, onError }: MessageMediaProps) {
  const uri = message.mediaUrl ?? "";
  const cachedUri = useCachedMediaUri(
    message.id,
    uri,
    message.kind === "image" || message.kind === "video",
  );
  if (message.kind === "text") return null;
  if (!message.mediaUrl) return <UnavailableMedia onError={onError} />;

  // Message intentionally has no mediaId. A message id must never be used as a
  // media id to refresh a signed URL; the parent can refetch its messages instead.
  const key = `${message.id}:${uri}`;
  if (message.kind === "image")
    return (
      <ImageMessage
        key={key}
        uri={cachedUri}
        name={message.fileName}
        onError={onError}
      />
    );
  if (message.kind === "video")
    return <VideoMessage key={key} uri={cachedUri} onError={onError} />;
  if (message.kind === "voice")
    return (
      <VoiceMessage
        key={key}
        messageId={message.id}
        uri={uri}
        duration={message.duration}
        onError={onError}
      />
    );

  const openDocument = async () => {
    try {
      if (!/^https?:\/\//i.test(uri))
        throw new Error(
          "This document link is unavailable. Refresh the conversation.",
        );
      await Linking.openURL(uri);
    } catch (error) {
      onError?.(
        errorText(
          error,
          "Unable to open this document. Refresh the conversation and try again.",
        ),
      );
    }
  };
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Open document: ${message.fileName || "Attachment"}`}
      onPress={() => {
        void openDocument();
      }}
      style={({ pressed }) => [styles.document, pressed && styles.pressed]}
    >
      <View style={styles.documentIcon}>
        <Ionicons
          name="document-text-outline"
          size={25}
          color={colors.forest}
        />
      </View>
      <View style={styles.documentBody}>
        <Text numberOfLines={2} style={styles.documentName}>
          {message.fileName || "Document"}
        </Text>
        <Text style={styles.helper}>Tap to open</Text>
      </View>
      <Ionicons name="open-outline" size={18} color={colors.forest} />
    </Pressable>
  );
}

interface PickedAttachment {
  uri: string;
  fileName: string;
  mimeType: string;
  kind: "image" | "video" | "document";
  size?: number;
  duration?: number;
}

type UploadedAttachment = Awaited<ReturnType<typeof uploadAsset>>;

function inferMimeType(fileName: string, fallback: string): string {
  const extension = fileName.split(".").pop()?.toLowerCase() || "";
  const known: Record<string, string> = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    gif: "image/gif",
    webp: "image/webp",
    heic: "image/heic",
    heif: "image/heif",
    mp4: "video/mp4",
    mov: "video/quicktime",
    webm: "video/webm",
    m4v: "video/mp4",
    pdf: "application/pdf",
    txt: "text/plain",
    csv: "text/csv",
    zip: "application/zip",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ppt: "application/vnd.ms-powerpoint",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  };
  return known[extension] || fallback;
}

async function checkAttachmentSize(asset: PickedAttachment): Promise<void> {
  let size = asset.size;
  if (size === undefined || !Number.isFinite(size)) {
    if (Platform.OS === "web") {
      const response = await fetch(asset.uri);
      if (!response.ok)
        throw new Error("Unable to read the selected attachment.");
      size = (await response.blob()).size;
    } else {
      const file = new NativeFile(asset.uri);
      if (!file.exists)
        throw new Error(
          "The selected file is no longer available. Please select it again.",
        );
      size = file.size;
    }
  }
  if (!Number.isFinite(size) || size <= 0)
    throw new Error(
      "This file is empty or cannot be read. Please choose another file.",
    );
  const maxBytes = asset.kind === "video" ? MAX_VIDEO_BYTES : MAX_FILE_BYTES;
  if (size > maxBytes)
    throw new Error(
      asset.kind === "video"
        ? "Videos must be 5 MiB or smaller. Please choose a smaller video."
        : "Attachments must be 20 MiB or smaller. Please choose a smaller file.",
    );
}

export interface AttachmentPickerProps {
  conversationId: number;
  onSent: () => void;
  onError: (message: string) => void;
  disabled?: boolean;
}

export function AttachmentPicker({
  conversationId,
  onSent,
  onError,
  disabled = false,
}: AttachmentPickerProps) {
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState<
    "selecting" | "uploading" | "sending" | null
  >(null);
  const [draft, setDraft] = useState<PickedAttachment | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const uploaded = useRef<UploadedAttachment | null>(null);
  const busy = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const send = useCallback(
    async (attachment: PickedAttachment, targetConversationId: number) => {
      await checkAttachmentSize(attachment);
      if (!uploaded.current) {
        if (mounted.current) setPending("uploading");
        uploaded.current = await uploadAsset({
          uri: attachment.uri,
          fileName: attachment.fileName,
          mimeType: attachment.mimeType,
          conversationId: targetConversationId,
        });
      }
      if (!mounted.current) return;
      setPending("sending");
      await api<Message>(`/conversations/${targetConversationId}/messages`, {
        method: "POST",
        body: {
          kind: attachment.kind,
          mediaId: uploaded.current.id,
          text: "",
          ...(attachment.duration !== undefined
            ? { duration: attachment.duration }
            : {}),
        },
      });
      uploaded.current = null;
      if (mounted.current) {
        setDraft(null);
        setFailure(null);
        setVisible(false);
        onSent();
      }
    },
    [onSent],
  );

  // A draft/upload belongs to the conversation in which it was selected.
  const targetConversation = useRef(conversationId);
  useEffect(() => {
    if (!busy.current && targetConversation.current !== conversationId) {
      targetConversation.current = conversationId;
      uploaded.current = null;
      setDraft(null);
      setFailure(null);
      setVisible(false);
    }
  }, [conversationId, pending]);

  const choose = async (kind: "image" | "video" | "document") => {
    if (disabled || busy.current) return;
    busy.current = true;
    targetConversation.current = conversationId;
    uploaded.current = null;
    setDraft(null);
    setFailure(null);
    setPending("selecting");
    try {
      let asset: PickedAttachment;
      if (kind === "document") {
        const result = await DocumentPicker.getDocumentAsync({
          type: [
            "application/pdf",
            "text/plain",
            "text/csv",
            "application/zip",
            "application/msword",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "application/vnd.ms-excel",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "application/vnd.ms-powerpoint",
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          ],
          multiple: false,
          copyToCacheDirectory: true,
          base64: false,
        });
        if (result.canceled || !mounted.current) return;
        const document = result.assets[0];
        if (!document) return;
        asset = {
          uri: document.uri,
          fileName: document.name,
          mimeType:
            !document.mimeType ||
            document.mimeType === "application/octet-stream"
              ? inferMimeType(document.name, "application/octet-stream")
              : document.mimeType,
          kind: "document",
          size: document.size ?? document.file?.size,
        };
      } else {
        // On web the picker must launch directly from a user gesture, without a
        // permission await first. The browser owns file-picker permissions.
        if (Platform.OS !== "web") {
          const permission =
            await ImagePicker.requestMediaLibraryPermissionsAsync();
          if (!permission.granted)
            throw new Error(
              "Photo library permission is needed to attach photos or videos. Allow access in Settings.",
            );
        }
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: [kind === "image" ? "images" : "videos"],
          allowsMultipleSelection: false,
          quality: kind === "image" ? 0.7 : undefined,
          base64: false,
        });
        if (result.canceled || !mounted.current) return;
        const media = result.assets[0];
        if (!media) return;
        const fallbackName =
          media.uri.split(/[/?#]/).filter(Boolean).pop() || "";
        const fileName =
          media.fileName ||
          (fallbackName.includes(".")
            ? fallbackName
            : `attachment.${kind === "video" ? "mp4" : "jpg"}`);
        asset = {
          uri: media.uri,
          fileName,
          mimeType:
            media.mimeType ||
            inferMimeType(
              fileName,
              kind === "video" ? "video/mp4" : "image/jpeg",
            ),
          kind,
          size: media.fileSize ?? media.file?.size,
          ...(kind === "video" &&
          media.duration != null &&
          Number.isFinite(media.duration) &&
          media.duration > 0
            ? { duration: media.duration / 1000 }
            : {}),
        };
      }
      if (!mounted.current) return;
      setDraft(asset);
      await send(asset, targetConversation.current);
    } catch (error) {
      const message = errorText(
        error,
        "Unable to send this attachment. Please try again.",
      );
      if (mounted.current) {
        setFailure(message);
        onError(message);
      }
    } finally {
      busy.current = false;
      if (mounted.current) setPending(null);
    }
  };

  const retry = async () => {
    if (!draft || disabled || busy.current) return;
    busy.current = true;
    setFailure(null);
    setPending(uploaded.current ? "sending" : "uploading");
    try {
      await send(draft, targetConversation.current);
    } catch (error) {
      const message = errorText(
        error,
        "Unable to send this attachment. Please try again.",
      );
      if (mounted.current) {
        setFailure(message);
        onError(message);
      }
    } finally {
      busy.current = false;
      if (mounted.current) setPending(null);
    }
  };

  const close = () => {
    if (busy.current) return;
    setVisible(false);
    setDraft(null);
    setFailure(null);
    uploaded.current = null;
  };

  const blocked = disabled || pending !== null;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Attach a photo, video, or document"
        disabled={blocked}
        onPress={() => {
          Keyboard.dismiss();
          setVisible(true);
        }}
        style={({ pressed }) => [
          styles.attachButton,
          pressed && styles.pressed,
          blocked && styles.disabled,
        ]}
      >
        {pending ? (
          <ActivityIndicator color={colors.forest} size="small" />
        ) : (
          <Ionicons name="add" size={27} color={colors.forest} />
        )}
      </Pressable>
      <Modal
        visible={visible}
        transparent
        animationType="fade"
        onRequestClose={close}
      >
        <View style={styles.modalRoot}>
          <Pressable
            style={styles.backdrop}
            onPress={close}
            accessibilityLabel="Close attachment menu"
            accessibilityRole="button"
          />
          <SafeAreaView style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <View style={styles.flex}>
                <Text style={styles.sheetTitle}>Share something</Text>
                <Text style={styles.helper}>
                  Photos, videos & files · up to 20 MiB
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close attachment menu"
                disabled={pending !== null}
                onPress={close}
                style={({ pressed }) => [
                  styles.closeButton,
                  pressed && styles.pressed,
                  pending !== null && styles.disabled,
                ]}
              >
                <Ionicons name="close" size={23} color={colors.ink} />
              </Pressable>
            </View>
            <View style={styles.optionRow}>
              {(
                [
                  { kind: "image", icon: "image-outline", label: "Photo" },
                  { kind: "video", icon: "videocam-outline", label: "Video" },
                  {
                    kind: "document",
                    icon: "document-text-outline",
                    label: "Document",
                  },
                ] as const
              ).map((option) => (
                <Pressable
                  key={option.kind}
                  disabled={blocked}
                  accessibilityRole="button"
                  accessibilityLabel={`Choose ${option.label.toLowerCase()}`}
                  onPress={() => {
                    void choose(option.kind);
                  }}
                  style={({ pressed }) => [
                    styles.option,
                    pressed && styles.pressed,
                    blocked && styles.disabled,
                  ]}
                >
                  <View style={styles.optionIcon}>
                    <Ionicons
                      name={option.icon}
                      size={25}
                      color={colors.forest}
                    />
                  </View>
                  <Text style={styles.optionLabel}>{option.label}</Text>
                </Pressable>
              ))}
            </View>
            {pending && (
              <View style={styles.pendingRow} accessibilityLiveRegion="polite">
                <ActivityIndicator color={colors.forest} size="small" />
                <View style={styles.flex}>
                  <Text style={styles.pendingText}>
                    {pending === "selecting"
                      ? "Choose an attachment…"
                      : pending === "uploading"
                        ? "Uploading securely…"
                        : "Sending attachment…"}
                  </Text>
                  {draft && (
                    <Text style={styles.helper} numberOfLines={1}>
                      {draft.fileName}
                    </Text>
                  )}
                </View>
              </View>
            )}
            {failure && (
              <View style={styles.failure} accessibilityLiveRegion="polite">
                <Text style={styles.failureText}>{failure}</Text>
                {draft && (
                  <Pressable
                    disabled={blocked}
                    accessibilityRole="button"
                    onPress={() => {
                      void retry();
                    }}
                    style={({ pressed }) => [
                      styles.retry,
                      pressed && styles.pressed,
                      blocked && styles.disabled,
                    ]}
                  >
                    <Text style={styles.retryText}>Try again</Text>
                  </Pressable>
                )}
              </View>
            )}
          </SafeAreaView>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.45 },
  helper: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  imageFrame: {
    width: 270,
    maxWidth: "100%",
    aspectRatio: 4 / 3,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: "#E6EBDD",
  },
  image: { width: "100%", height: "100%" },
  mediaLoader: { position: "absolute", top: "45%", left: "45%" },
  expandBadge: {
    position: "absolute",
    right: 10,
    bottom: 10,
    padding: 7,
    borderRadius: 10,
    backgroundColor: "rgba(23,34,29,0.65)",
  },
  preview: { flex: 1, backgroundColor: colors.ink },
  previewHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
  },
  previewTitle: {
    flex: 1,
    color: colors.cream,
    fontSize: 15,
    fontWeight: "600",
  },
  previewClose: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    backgroundColor: "rgba(246,245,239,0.12)",
  },
  fullImage: { flex: 1, width: "100%" },
  videoFrame: {
    width: 285,
    maxWidth: "100%",
    aspectRatio: 4 / 3,
    backgroundColor: colors.ink,
    borderRadius: 16,
    overflow: "hidden",
  },
  video: { width: "100%", height: "100%" },
  unavailable: {
    minHeight: 100,
    maxWidth: 280,
    gap: 5,
    alignItems: "flex-start",
    justifyContent: "center",
    padding: 16,
    borderRadius: 14,
    backgroundColor: "#E8EBE3",
  },
  unavailableText: { color: colors.ink, fontWeight: "600", fontSize: 14 },
  voice: {
    width: 265,
    maxWidth: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
  },
  voiceLoading: { minHeight: 60, justifyContent: "center" },
  audioButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.forest,
  },
  voiceBody: { flex: 1, minWidth: 60 },
  bars: {
    height: 30,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 2,
  },
  bar: {
    width: 3,
    borderRadius: 2,
    backgroundColor: colors.forest,
    opacity: 0.6,
  },
  seekArea: { minHeight: 20, justifyContent: "center" },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: "#D3DACA",
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    backgroundColor: colors.forest,
    borderRadius: 2,
  },
  voiceLabels: { flexDirection: "row", justifyContent: "space-between" },
  duration: {
    fontSize: 10,
    color: colors.muted,
    fontVariant: ["tabular-nums"],
  },
  document: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    maxWidth: 285,
    padding: 12,
    borderRadius: 14,
    backgroundColor: "rgba(35,74,53,0.06)",
  },
  documentIcon: {
    width: 44,
    height: 48,
    borderRadius: 12,
    backgroundColor: "#E1EBCF",
    alignItems: "center",
    justifyContent: "center",
  },
  documentBody: { flex: 1, minWidth: 70, gap: 4 },
  documentName: {
    color: colors.ink,
    fontWeight: "600",
    fontSize: 13,
    lineHeight: 18,
  },
  attachButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    backgroundColor: colors.cream,
  },
  modalRoot: { flex: 1, alignItems: "center", justifyContent: "flex-end" },
  backdrop: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: "rgba(23,34,29,0.42)",
  },
  sheet: {
    backgroundColor: colors.cream,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    width: "100%",
    maxWidth: 480,
    padding: 24,
    paddingBottom: 30,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 24,
  },
  sheetTitle: {
    color: colors.ink,
    fontSize: 21,
    fontWeight: "700",
    marginBottom: 5,
  },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#E9EDE1",
  },
  optionRow: { flexDirection: "row", gap: 14 },
  option: { flex: 1, alignItems: "center", gap: 10, paddingVertical: 8 },
  optionIcon: {
    width: 60,
    height: 60,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.lime,
  },
  optionLabel: { color: colors.ink, fontSize: 13, fontWeight: "600" },
  pendingRow: {
    marginTop: 22,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 14,
    backgroundColor: "#E8EDDF",
  },
  pendingText: { color: colors.forest, fontSize: 13, fontWeight: "600" },
  failure: {
    marginTop: 18,
    gap: 12,
    padding: 14,
    backgroundColor: "#EBE9DD",
    borderRadius: 14,
  },
  failureText: { color: colors.ink, fontSize: 13, lineHeight: 19 },
  retry: {
    alignSelf: "flex-start",
    paddingHorizontal: 16,
    paddingVertical: 11,
    backgroundColor: colors.forest,
    borderRadius: 12,
  },
  retryText: { color: colors.cream, fontWeight: "600", fontSize: 13 },
});
