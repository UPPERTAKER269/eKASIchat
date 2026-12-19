import { Ionicons } from "@expo/vector-icons";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import { File as NativeFile } from "expo-file-system";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { api, uploadAsset } from "@/lib/chat-api";
import type { Message } from "@shared/chat";

const colors = {
  cream: "#F6F5EF",
  ink: "#17221D",
  lime: "#B7E66B",
  forest: "#234A35",
  muted: "#7B8379",
};
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_DURATION_SECONDS = 3600;

type Phase =
  | "idle"
  | "preparing"
  | "recording"
  | "stopping"
  | "preview"
  | "sending";
interface RecordingDraft {
  uri: string;
  duration: number;
  fileName: string;
  mimeType: string;
  size: number;
  conversationId: number;
}

function timeLabel(seconds: number): string {
  const value = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

async function playbackMode(): Promise<void> {
  await setAudioModeAsync({
    allowsRecording: false,
    playsInSilentMode: true,
    shouldPlayInBackground: false,
    allowsBackgroundRecording: false,
    shouldRouteThroughEarpiece: false,
    interruptionMode: "mixWithOthers",
  });
}

function removeDraftFile(uri: string | null) {
  if (!uri) return;
  try {
    if (Platform.OS === "web") {
      if (uri.startsWith("blob:")) URL.revokeObjectURL(uri);
    } else {
      const file = new NativeFile(uri);
      if (file.exists) file.delete();
    }
  } catch {
    // Cache cleanup must never turn a successfully sent note into an error.
  }
}

async function recordingMetadata(
  uri: string,
): Promise<{ size: number; mimeType: string; extension: string }> {
  if (Platform.OS !== "web") {
    const file = new NativeFile(uri);
    if (!file.exists)
      throw new Error(
        "The recording is no longer available. Please record another voice note.",
      );
    return { size: file.size, mimeType: "audio/mp4", extension: "m4a" };
  }
  const response = await fetch(uri);
  if (!response.ok)
    throw new Error(
      "Your browser could not read the recording. Please try again.",
    );
  const blob = await response.blob();
  // Do not label Safari's MP4 bytes as WebM. The actual recording Blob decides.
  const mimeType = blob.type.split(";")[0].trim().toLowerCase();
  const extensions: Record<string, string> = {
    "audio/webm": "webm",
    "video/webm": "webm",
    "audio/mp4": "m4a",
    "video/mp4": "m4a",
    "audio/ogg": "ogg",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/aac": "aac",
    "audio/mpeg": "mp3",
  };
  const extension = extensions[mimeType];
  if (!extension)
    throw new Error(
      "This browser recorded an unsupported audio format. Try a browser that supports WebM or MP4 audio.",
    );
  const normalizedMime =
    mimeType === "video/webm"
      ? "audio/webm"
      : mimeType === "video/mp4"
        ? "audio/mp4"
        : mimeType;
  return { size: blob.size, mimeType: normalizedMime, extension };
}

function RecordingPreview({
  draft,
  paused,
  onError,
}: {
  draft: RecordingDraft;
  paused: boolean;
  onError: (message: string) => void;
}) {
  const player = useAudioPlayer(draft.uri, { updateInterval: 200 });
  const status = useAudioPlayerStatus(player);
  const width = useRef(1);
  const reported = useRef<string | null>(null);
  const total =
    Number.isFinite(status.duration) && status.duration > 0
      ? status.duration
      : draft.duration;
  const position = Number.isFinite(status.currentTime)
    ? Math.max(0, status.currentTime)
    : 0;
  const progress = total > 0 ? Math.min(1, position / total) : 0;

  useEffect(() => {
    if (paused) player.pause();
  }, [paused, player]);
  useEffect(() => {
    if (status.error && reported.current !== status.error) {
      reported.current = status.error;
      onError(
        "Unable to preview this recording. You can record another voice note.",
      );
    }
  }, [onError, status.error]);

  const toggle = async () => {
    try {
      if (status.playing) player.pause();
      else {
        if (status.didJustFinish || position >= total - 0.1)
          await player.seekTo(0);
        player.play();
      }
    } catch (error) {
      onError(errorText(error, "Unable to preview this recording."));
    }
  };

  return (
    <View style={styles.previewPlayer}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          status.playing ? "Pause recording preview" : "Play recording preview"
        }
        disabled={paused}
        onPress={() => {
          void toggle();
        }}
        style={({ pressed }) => [
          styles.playButton,
          pressed && styles.pressed,
          paused && styles.disabled,
        ]}
      >
        {status.isBuffering ? (
          <ActivityIndicator size="small" color={colors.cream} />
        ) : (
          <Ionicons
            name={status.playing ? "pause" : "play"}
            size={22}
            color={colors.cream}
          />
        )}
      </Pressable>
      <View style={styles.flex}>
        <Text style={styles.previewName}>Your voice note</Text>
        <Pressable
          accessibilityRole="adjustable"
          accessibilityLabel="Recording preview position"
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
          disabled={paused || !status.isLoaded}
          onLayout={({ nativeEvent }) => {
            width.current = nativeEvent.layout.width || 1;
          }}
          onPress={({ nativeEvent }) => {
            void player
              .seekTo(
                Math.min(
                  total,
                  Math.max(0, (nativeEvent.locationX / width.current) * total),
                ),
              )
              .catch(() => onError("Unable to seek in this preview."));
          }}
          onAccessibilityAction={({ nativeEvent }) => {
            void player
              .seekTo(
                Math.min(
                  total,
                  Math.max(
                    0,
                    position +
                      (nativeEvent.actionName === "increment" ? 5 : -5),
                  ),
                ),
              )
              .catch(() => onError("Unable to seek in this preview."));
          }}
          style={styles.seekArea}
        >
          <View style={styles.progressTrack}>
            <View
              style={[styles.progressFill, { width: `${progress * 100}%` }]}
            />
          </View>
        </Pressable>
        <View style={styles.timeRow}>
          <Text style={styles.time}>{timeLabel(position)}</Text>
          <Text style={styles.time}>
            −{timeLabel(Math.max(0, total - position))}
          </Text>
        </View>
      </View>
    </View>
  );
}

export interface VoiceRecorderProps {
  conversationId: number;
  onSent: () => void;
  onError: (message: string) => void;
  disabled?: boolean;
}

export function VoiceRecorder({
  conversationId,
  onSent,
  onError,
  disabled = false,
}: VoiceRecorderProps) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [draft, setDraft] = useState<RecordingDraft | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [sendStage, setSendStage] = useState<"uploading" | "sending">(
    "uploading",
  );
  const phaseRef = useRef<Phase>("idle");
  const mounted = useRef(true);
  const locked = useRef(false);
  const preparing = useRef(false);
  const activeUri = useRef<string | null>(null);
  const targetConversation = useRef(conversationId);
  const uploaded = useRef<Awaited<ReturnType<typeof uploadAsset>> | null>(null);
  const errorCallback = useRef(onError);
  const currentConversation = useRef(conversationId);
  useEffect(() => {
    errorCallback.current = onError;
    currentConversation.current = conversationId;
  }, [conversationId, onError]);

  const changePhase = (next: Phase) => {
    phaseRef.current = next;
    if (mounted.current) setPhase(next);
  };
  const report = (message: string) => {
    if (!mounted.current) return;
    setFailure(message);
    errorCallback.current(message);
  };

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY, (status) => {
    if (status.hasError && mounted.current) {
      changePhase("idle");
      locked.current = false;
      report(status.error || "Recording was interrupted. Please try again.");
      void playbackMode().catch(() => undefined);
    }
  });
  const recorderState = useAudioRecorderState(recorder, 200);
  const latestRecorderState = useRef(recorderState);
  useEffect(() => {
    latestRecorderState.current = recorderState;
  }, [recorderState]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const cleanup = async () => {
        try {
          // Native's hook also releases its recorder. Web needs an explicit stop
          // so that all microphone tracks and the browser indicator are closed.
          if (recorder.isRecording) await recorder.stop();
          else if (recorder.getStatus().canRecord) {
            recorder.record();
            await recorder.stop();
          }
          if (recorder.uri !== activeUri.current) removeDraftFile(recorder.uri);
        } catch {
          /* The hook may already have released its native recorder. */
        }
        removeDraftFile(activeUri.current);
        activeUri.current = null;
        await playbackMode().catch(() => undefined);
      };
      void cleanup();
    };
  }, [recorder]);

  const start = async () => {
    if (disabled || locked.current || phaseRef.current !== "idle") return;
    Keyboard.dismiss();
    locked.current = true;
    preparing.current = true;
    targetConversation.current = conversationId;
    setFailure(null);
    uploaded.current = null;
    changePhase("preparing");
    try {
      if (Platform.OS === "web") {
        if (
          typeof navigator === "undefined" ||
          !navigator.mediaDevices?.getUserMedia ||
          typeof MediaRecorder === "undefined"
        ) {
          throw new Error(
            "Voice recording is not supported here. Use a supported browser over HTTPS and allow microphone access.",
          );
        }
      }
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        throw new Error(
          Platform.OS === "web"
            ? "Microphone access was denied. Allow the microphone in your browser’s site settings, then try again."
            : "Microphone permission is required for voice notes. Allow microphone access in Settings, then try again.",
        );
      }
      if (!mounted.current) return;
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        shouldPlayInBackground: false,
        allowsBackgroundRecording: false,
        shouldRouteThroughEarpiece: false,
        interruptionMode: "doNotMix",
      });
      if (!mounted.current) {
        await playbackMode();
        return;
      }
      await recorder.prepareToRecordAsync();
      if (
        !mounted.current ||
        currentConversation.current !== targetConversation.current ||
        (AppState.currentState && AppState.currentState !== "active")
      ) {
        // A prepared Web MediaRecorder already owns microphone tracks.
        recorder.record();
        await recorder.stop();
        removeDraftFile(recorder.uri);
        await playbackMode();
        changePhase("idle");
        return;
      }
      recorder.record();
      changePhase("recording");
    } catch (error) {
      try {
        if (recorder.isRecording) await recorder.stop();
        else if (recorder.getStatus().canRecord) {
          recorder.record();
          await recorder.stop();
        }
        removeDraftFile(recorder.uri);
      } catch {
        /* A failed preparation may not have created a recorder yet. */
      }
      changePhase("idle");
      const fallback =
        Platform.OS === "web"
          ? "Unable to start recording. Check microphone access in your browser’s site settings and try again."
          : "Unable to start recording. Check your microphone permission and try again.";
      const detail = errorText(error, fallback);
      const permissionError =
        error instanceof Error &&
        /notallowed|permission|denied/i.test(`${error.name} ${error.message}`);
      report(
        permissionError && Platform.OS === "web"
          ? "Microphone access was denied. Allow the microphone in your browser’s site settings, then try again."
          : detail,
      );
      await playbackMode().catch(() => undefined);
    } finally {
      preparing.current = false;
      locked.current = false;
    }
  };

  const finish = async (discard: boolean) => {
    if (locked.current || phaseRef.current !== "recording") return;
    locked.current = true;
    changePhase("stopping");
    let uri: string | null = null;
    try {
      const duration =
        Math.max(
          recorder.getStatus().durationMillis,
          latestRecorderState.current.durationMillis,
        ) / 1000;
      await recorder.stop();
      uri = recorder.uri;
      await playbackMode();
      if (discard || !mounted.current) {
        removeDraftFile(uri);
        changePhase("idle");
        return;
      }
      if (!uri)
        throw new Error("No recording was saved. Please try recording again.");
      if (!Number.isFinite(duration) || duration < 0.2)
        throw new Error(
          "That recording was too short. Please record a little longer.",
        );
      const metadata = await recordingMetadata(uri);
      if (metadata.size <= 0)
        throw new Error(
          "The recording is empty. Please record another voice note.",
        );
      if (metadata.size > MAX_FILE_BYTES)
        throw new Error(
          "Voice notes must be 20 MiB or smaller. Please record a shorter note.",
        );
      if (duration > MAX_DURATION_SECONDS)
        throw new Error(
          "Voice notes can be up to 60 minutes. Please record a shorter note.",
        );
      if (!mounted.current) {
        removeDraftFile(uri);
        return;
      }
      activeUri.current = uri;
      setDraft({
        uri,
        duration,
        fileName: `voice-note-${Date.now()}.${metadata.extension}`,
        mimeType: metadata.mimeType,
        size: metadata.size,
        conversationId: targetConversation.current,
      });
      setFailure(null);
      changePhase("preview");
    } catch (error) {
      removeDraftFile(uri);
      changePhase("idle");
      report(
        errorText(error, "Unable to save this recording. Please try again."),
      );
      await playbackMode().catch(() => undefined);
    } finally {
      locked.current = false;
    }
  };

  const discardPreview = () => {
    if (locked.current || phaseRef.current !== "preview") return;
    const uri = activeUri.current;
    activeUri.current = null;
    setDraft(null);
    setFailure(null);
    uploaded.current = null;
    changePhase("idle");
    // Give the preview's managed player time to unmount before removing its file.
    setTimeout(() => removeDraftFile(uri), 0);
    void playbackMode().catch(() => undefined);
  };

  const send = async () => {
    if (disabled || locked.current || !draft || phaseRef.current !== "preview")
      return;
    locked.current = true;
    changePhase("sending");
    setFailure(null);
    try {
      if (draft.size <= 0 || draft.size > MAX_FILE_BYTES)
        throw new Error("Voice notes must be non-empty and 20 MiB or smaller.");
      if (!uploaded.current) {
        setSendStage("uploading");
        uploaded.current = await uploadAsset({
          uri: draft.uri,
          fileName: draft.fileName,
          mimeType: draft.mimeType,
          conversationId: draft.conversationId,
        });
      }
      if (!mounted.current) return;
      setSendStage("sending");
      await api<Message>(`/conversations/${draft.conversationId}/messages`, {
        method: "POST",
        body: {
          kind: "voice",
          mediaId: uploaded.current.id,
          text: "",
          duration: draft.duration,
        },
      });
      uploaded.current = null;
      const uri = activeUri.current;
      activeUri.current = null;
      if (mounted.current) {
        setDraft(null);
        changePhase("idle");
        setTimeout(() => removeDraftFile(uri), 0);
        onSent();
      }
    } catch (error) {
      if (mounted.current) {
        changePhase("preview");
        report(
          errorText(
            error,
            "Unable to send this voice note. Your recording is kept so you can try again.",
          ),
        );
      }
    } finally {
      locked.current = false;
      await playbackMode().catch(() => undefined);
    }
  };

  // Never keep capturing after the app is backgrounded or the user changes chat.
  const finishRef = useRef(finish);
  useEffect(() => {
    finishRef.current = finish;
  });
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active" && phaseRef.current === "recording")
        void finishRef.current(true);
    });
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    if (targetConversation.current === conversationId) return;
    if (phase === "recording") void finishRef.current(true);
    else if (phase === "preview") discardPreview();
    else if (phase === "idle" && !preparing.current)
      targetConversation.current = conversationId;
    // Re-evaluate once preparation/upload completes if the chat changed mid-flight.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, phase]);
  useEffect(() => {
    if (phase !== "recording") return;
    if (
      recorderState.fileSize >= MAX_FILE_BYTES ||
      recorderState.durationMillis >= MAX_DURATION_SECONDS * 1000
    ) {
      void finishRef.current(false);
    }
  }, [phase, recorderState.fileSize, recorderState.durationMillis]);

  const busy =
    phase === "preparing" || phase === "stopping" || phase === "sending";
  const elapsed = recorderState.durationMillis / 1000;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Record a voice note"
        disabled={disabled || phase !== "idle"}
        onPress={() => {
          void start();
        }}
        style={({ pressed }) => [
          styles.micButton,
          pressed && styles.pressed,
          (disabled || phase !== "idle") && styles.disabled,
        ]}
      >
        {phase === "preparing" ? (
          <ActivityIndicator color={colors.cream} size="small" />
        ) : (
          <Ionicons name="mic" size={22} color={colors.cream} />
        )}
      </Pressable>
      <Modal
        visible={phase !== "idle"}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (phaseRef.current === "recording") void finish(true);
          else if (phaseRef.current === "preview") discardPreview();
        }}
      >
        <View style={styles.modalRoot}>
          <View style={styles.backdrop} />
          <SafeAreaView style={styles.sheet}>
            <View style={styles.headingRow}>
              <View style={styles.headingIcon}>
                <Ionicons name="mic-outline" size={24} color={colors.forest} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.title}>
                  {phase === "preview" || phase === "sending"
                    ? "Ready when you are"
                    : "Say it your way"}
                </Text>
                <Text style={styles.helper}>
                  {phase === "preview" || phase === "sending"
                    ? "Listen back before you send."
                    : "Your voice, a little closer."}
                </Text>
              </View>
            </View>
            {phase === "recording" && (
              <>
                <View
                  style={styles.recordingStrip}
                  accessibilityLiveRegion="polite"
                >
                  <View style={styles.recordingDot} />
                  <Text style={styles.recordingLabel}>Recording</Text>
                  <Text style={styles.elapsed}>{timeLabel(elapsed)}</Text>
                  <Ionicons name="mic" size={23} color={colors.forest} />
                </View>
                <View style={styles.actions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Cancel and delete recording"
                    onPress={() => {
                      void finish(true);
                    }}
                    style={({ pressed }) => [
                      styles.secondaryButton,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Ionicons
                      name="trash-outline"
                      size={19}
                      color={colors.forest}
                    />
                    <Text style={styles.secondaryText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Stop recording and review voice note"
                    onPress={() => {
                      void finish(false);
                    }}
                    style={({ pressed }) => [
                      styles.primaryButton,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Ionicons name="stop" size={16} color={colors.cream} />
                    <Text style={styles.primaryText}>Stop & review</Text>
                  </Pressable>
                </View>
              </>
            )}
            {draft && (phase === "preview" || phase === "sending") && (
              <>
                <RecordingPreview
                  key={draft.uri}
                  draft={draft}
                  paused={phase === "sending"}
                  onError={onError}
                />
                <View style={styles.actions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Discard voice note"
                    disabled={busy}
                    onPress={discardPreview}
                    style={({ pressed }) => [
                      styles.secondaryButton,
                      pressed && styles.pressed,
                      busy && styles.disabled,
                    ]}
                  >
                    <Ionicons
                      name="trash-outline"
                      size={19}
                      color={colors.forest}
                    />
                    <Text style={styles.secondaryText}>Discard</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Send voice note"
                    disabled={disabled || busy}
                    onPress={() => {
                      void send();
                    }}
                    style={({ pressed }) => [
                      styles.primaryButton,
                      pressed && styles.pressed,
                      (disabled || busy) && styles.disabled,
                    ]}
                  >
                    {phase === "sending" ? (
                      <ActivityIndicator color={colors.cream} size="small" />
                    ) : (
                      <Ionicons
                        name="arrow-up"
                        size={20}
                        color={colors.cream}
                      />
                    )}
                    <Text style={styles.primaryText}>
                      {phase === "sending"
                        ? "Sending…"
                        : failure
                          ? "Try sending again"
                          : "Send voice note"}
                    </Text>
                  </Pressable>
                </View>
              </>
            )}
            {busy && (
              <View style={styles.busyRow} accessibilityLiveRegion="polite">
                <ActivityIndicator color={colors.forest} size="small" />
                <Text style={styles.helper}>
                  {phase === "preparing"
                    ? "Getting your microphone ready…"
                    : phase === "stopping"
                      ? "Saving your recording…"
                      : sendStage === "uploading"
                        ? "Uploading your recording securely…"
                        : "Sending your voice note…"}
                </Text>
              </View>
            )}
            {failure && (
              <Text style={styles.error} accessibilityLiveRegion="polite">
                {failure}
              </Text>
            )}
          </SafeAreaView>
        </View>
      </Modal>
    </>
  );
}

export default VoiceRecorder;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.45 },
  micButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.forest,
    alignItems: "center",
    justifyContent: "center",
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
    width: "100%",
    maxWidth: 480,
    padding: 24,
    paddingBottom: 30,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
  },
  headingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    marginBottom: 24,
  },
  headingIcon: {
    width: 48,
    height: 48,
    borderRadius: 17,
    backgroundColor: colors.lime,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    color: colors.ink,
    fontSize: 21,
    fontWeight: "700",
    marginBottom: 5,
  },
  helper: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  recordingStrip: {
    backgroundColor: "#E8EDDF",
    borderRadius: 17,
    padding: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 22,
  },
  recordingDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: colors.forest,
  },
  recordingLabel: { color: colors.forest, fontSize: 13, fontWeight: "600" },
  elapsed: {
    flex: 1,
    color: colors.ink,
    fontSize: 22,
    fontWeight: "600",
    textAlign: "right",
    marginRight: 10,
    fontVariant: ["tabular-nums"],
  },
  actions: { flexDirection: "row", alignItems: "center", gap: 12 },
  secondaryButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    minHeight: 48,
    paddingHorizontal: 15,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: "#D6DDCE",
  },
  secondaryText: { color: colors.forest, fontWeight: "600", fontSize: 13 },
  primaryButton: {
    flex: 1,
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 15,
    backgroundColor: colors.forest,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  primaryText: { color: colors.cream, fontWeight: "600", fontSize: 13 },
  previewPlayer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: "#E8EDDF",
    borderRadius: 17,
    padding: 17,
    marginBottom: 22,
  },
  playButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.forest,
    alignItems: "center",
    justifyContent: "center",
  },
  previewName: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: "600",
    marginBottom: 3,
  },
  seekArea: { minHeight: 24, justifyContent: "center" },
  progressTrack: {
    height: 5,
    backgroundColor: "#C9D4BE",
    borderRadius: 3,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    backgroundColor: colors.forest,
    borderRadius: 3,
  },
  timeRow: { flexDirection: "row", justifyContent: "space-between" },
  time: { color: colors.muted, fontSize: 11, fontVariant: ["tabular-nums"] },
  busyRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingTop: 20,
    paddingBottom: 4,
  },
  error: {
    marginTop: 18,
    padding: 13,
    backgroundColor: "#EBE9DD",
    borderRadius: 12,
    fontSize: 13,
    lineHeight: 19,
    color: colors.ink,
  },
});
