import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import type { Conversation, PublicUser } from "@/shared/chat";
import { useChat } from "./chat-context";
import {
  RTCPeerConnection,
  mediaDevices,
  type MediaStream,
  type RTCPeerConnection as RTCPeerConnectionType,
} from "react-native-webrtc";

export type CallMode = "audio" | "video";
export type CallStatus = "calling" | "connecting" | "connected";
export type CallState = {
  callId: string;
  conversationId: number;
  peer: PublicUser;
  mode: CallMode;
  direction: "incoming" | "outgoing";
  status: CallStatus;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  muted: boolean;
  cameraOff: boolean;
};
type PendingCall = Pick<CallState, "callId" | "conversationId" | "peer" | "mode"> & {
  direction: "incoming";
};
type CallContextValue = {
  activeCall: CallState | null;
  incomingCall: PendingCall | null;
  startCall: (conversation: Conversation, mode: CallMode) => Promise<void>;
  acceptCall: () => Promise<void>;
  rejectCall: () => void;
  endCall: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
};
const CallContext = createContext<CallContextValue>(null as never);
const rtcConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" },
  ],
};
function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Could not start the call.";
}
export function CallProvider({ children }: { children: React.ReactNode }) {
  const { socket, setError } = useChat();
  const [activeCall, setActiveCall] = useState<CallState | null>(null);
  const [incomingCall, setIncomingCall] = useState<PendingCall | null>(null);
  const peerRef = useRef<RTCPeerConnectionType | null>(null);
  const activeRef = useRef<CallState | null>(null);
  const incomingRef = useRef<PendingCall | null>(null);
  const localRef = useRef<MediaStream | null>(null);

  const update = useCallback((next: CallState | null) => {
    activeRef.current = next;
    setActiveCall(next);
  }, []);
  const closeMedia = useCallback(() => {
    peerRef.current?.close();
    peerRef.current = null;
    localRef.current?.getTracks().forEach((track) => track.stop());
    localRef.current = null;
  }, []);
  const finish = useCallback((notify: boolean) => {
    const call = activeRef.current;
    if (notify && call) socket?.emit("call:end", { callId: call.callId });
    closeMedia();
    update(null);
    setIncomingCall(null);
    incomingRef.current = null;
  }, [closeMedia, socket, update]);
  const createPeer = useCallback(async (call: CallState, offer: boolean) => {
    if (!socket) throw new Error("The messaging connection is not ready.");
    const peer = new RTCPeerConnection(rtcConfiguration);
    peerRef.current = peer;
    const events = peer as any;
    events.addEventListener("icecandidate", (event: any) => {
      if (event.candidate) socket.emit("call:signal", { callId: call.callId, signal: { type: "candidate", candidate: event.candidate } });
    });
    events.addEventListener("track", (event: any) => {
      const stream = event.streams?.[0];
      if (stream) update({ ...(activeRef.current || call), remoteStream: stream, status: "connected" });
    });
    events.addEventListener("connectionstatechange", () => {
      if (["failed", "closed", "disconnected"].includes(peer.connectionState)) finish(true);
      else if (peer.connectionState === "connected") update({ ...(activeRef.current || call), status: "connected" });
    });
    const local = await mediaDevices.getUserMedia({ audio: true, video: call.mode === "video" });
    localRef.current = local;
    local.getTracks().forEach((track) => peer.addTrack(track, local));
    update({ ...call, localStream: local, status: "connecting" });
    if (offer) {
      const description = await peer.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: call.mode === "video" });
      await peer.setLocalDescription(description);
      socket.emit("call:signal", { callId: call.callId, signal: description });
    }
  }, [finish, socket, update]);
  const acceptCall = useCallback(async () => {
    const pending = incomingRef.current;
    if (!pending) return;
    setIncomingCall(null);
    const call: CallState = { ...pending, direction: "incoming", status: "connecting", localStream: null, remoteStream: null, muted: false, cameraOff: false };
    try {
      socket?.emit("call:accept", { callId: call.callId });
      update(call);
      await createPeer(call, false);
    } catch (error) {
      setError(errorText(error));
      socket?.emit("call:reject", { callId: call.callId });
      finish(false);
    }
  }, [createPeer, finish, setError, socket, update]);
  const startCall = useCallback(async (conversation: Conversation, mode: CallMode) => {
    if (conversation.kind !== "direct" || !conversation.peer || !socket) {
      setError("Voice and video calls are available for private chats only.");
      return;
    }
    if (!socket.connected) {
      setError("The messaging connection is offline. Wait for Connected and try again.");
      return;
    }
    if (activeRef.current || incomingRef.current) return;
    try {
      const result = await new Promise<{ ok: boolean; callId?: string; error?: string }>((resolve, reject) => {
        socket.timeout(8000).emit("call:invite", { conversationId: conversation.id, mode }, (error: Error | null, response: { ok: boolean; callId?: string; error?: string }) => {
          if (error) reject(new Error("The call server did not respond. Check your connection and try again."));
          else resolve(response);
        });
      });
      if (!result.ok || !result.callId) throw new Error(result.error || "Could not start the call.");
      const call: CallState = { callId: result.callId, conversationId: conversation.id, peer: conversation.peer, mode, direction: "outgoing", status: "calling", localStream: null, remoteStream: null, muted: false, cameraOff: false };
      update(call);
    } catch (error) {
      setError(errorText(error));
      finish(false);
    }
  }, [createPeer, finish, setError, socket, update]);
  useEffect(() => {
    if (!socket) return;
    const onIncoming = (event: { callId: string; conversationId: number; mode: CallMode; caller: PublicUser }) => {
      if (activeRef.current || incomingRef.current) {
        socket.emit("call:reject", { callId: event.callId });
        return;
      }
      const pending: PendingCall = { callId: event.callId, conversationId: event.conversationId, mode: event.mode, peer: event.caller, direction: "incoming" };
      incomingRef.current = pending;
      setIncomingCall(pending);
    };
    const onAccepted = async ({ callId }: { callId: string }) => {
      const call = activeRef.current;
      if (!call || call.callId !== callId || call.direction !== "outgoing") return;
      try {
        await createPeer({ ...call, status: "connecting" }, true);
      } catch (error) {
        setError(errorText(error));
        finish(true);
      }
    };
    const onSignal = async ({ callId, signal }: { callId: string; signal: any }) => {
      const call = activeRef.current;
      const peer = peerRef.current;
      if (!call || call.callId !== callId || !peer) return;
      try {
        if (signal.type === "candidate") {
          await peer.addIceCandidate(signal.candidate);
        } else if (signal.type === "offer") {
          await peer.setRemoteDescription(signal);
          const answer = await peer.createAnswer();
          await peer.setLocalDescription(answer);
          socket.emit("call:signal", { callId, signal: answer });
        } else if (signal.type === "answer") {
          await peer.setRemoteDescription(signal);
        }
      } catch (error) {
        setError(errorText(error));
        finish(true);
      }
    };
    const onRejected = () => finish(false);
    const onEnded = () => finish(false);
    socket.on("call:incoming", onIncoming);
    socket.on("call:accepted", onAccepted);
    socket.on("call:signal", onSignal);
    socket.on("call:rejected", onRejected);
    socket.on("call:ended", onEnded);
    return () => {
      socket.off("call:incoming", onIncoming);
      socket.off("call:accepted", onAccepted);
      socket.off("call:signal", onSignal);
      socket.off("call:rejected", onRejected);
      socket.off("call:ended", onEnded);
    };
  }, [finish, setError, socket, update]);
  useEffect(() => () => finish(false), [finish]);
  const rejectCall = useCallback(() => {
    const pending = incomingRef.current;
    if (pending) socket?.emit("call:reject", { callId: pending.callId });
    setIncomingCall(null);
    incomingRef.current = null;
  }, [socket]);
  const endCall = useCallback(() => finish(true), [finish]);
  const toggleMute = useCallback(() => {
    const call = activeRef.current;
    const track = localRef.current?.getAudioTracks()[0];
    if (!call || !track) return;
    track.enabled = !track.enabled;
    update({ ...call, muted: !track.enabled });
  }, [update]);
  const toggleCamera = useCallback(() => {
    const call = activeRef.current;
    const track = localRef.current?.getVideoTracks()[0];
    if (!call || !track) return;
    track.enabled = !track.enabled;
    update({ ...call, cameraOff: !track.enabled });
  }, [update]);
  // Native WebRTC requires a development/release build; browser preview uses the installed web shim when available.
  void Platform.OS;
  return <CallContext.Provider value={{ activeCall, incomingCall, startCall, acceptCall, rejectCall, endCall, toggleMute, toggleCamera }}>{children}</CallContext.Provider>;
}
export function useCall() {
  return useContext(CallContext);
}
