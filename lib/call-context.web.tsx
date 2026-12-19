import React, { createContext, useContext } from "react";
import type { Conversation, PublicUser } from "@/shared/chat";
import { useChat } from "./chat-context";
export type CallMode = "audio" | "video";
export type CallStatus = "calling" | "connecting" | "connected";
export type CallState = {
  callId: string;
  conversationId: number;
  peer: PublicUser;
  mode: CallMode;
  direction: "incoming" | "outgoing";
  status: CallStatus;
  localStream: null;
  remoteStream: null;
  muted: boolean;
  cameraOff: boolean;
};
type CallContextValue = {
  activeCall: CallState | null;
  incomingCall: null;
  startCall: (conversation: Conversation, mode: CallMode) => Promise<void>;
  acceptCall: () => Promise<void>;
  rejectCall: () => void;
  endCall: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
};
const CallContext = createContext<CallContextValue>(null as never);
export function CallProvider({ children }: { children: React.ReactNode }) {
  const { setError } = useChat();
  const startCall = async () => setError("Voice and video calls require the native Android or iPhone build.");
  return <CallContext.Provider value={{ activeCall: null, incomingCall: null, startCall, acceptCall: async () => {}, rejectCall: () => {}, endCall: () => {}, toggleMute: () => {}, toggleCamera: () => {} }}>{children}</CallContext.Provider>;
}
export function useCall() {
  return useContext(CallContext);
}
