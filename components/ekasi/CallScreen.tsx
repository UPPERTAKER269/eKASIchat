import React from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useCall } from "@/lib/call-context";
import { Avatar, C, Icon, IconButton, s } from "./ui";
import { CallVideo } from "./CallVideo";

export function CallOverlay() {
  const { activeCall, incomingCall, acceptCall, rejectCall } = useCall();
  if (activeCall) return <ActiveCall />;
  if (!incomingCall) return null;
  return (
    <Modal visible transparent animationType="fade">
      <View style={styles.scrim}>
        <View style={styles.incomingCard}>
          <Text style={s.eyebrow}>INCOMING {incomingCall.mode === "video" ? "VIDEO" : "VOICE"} CALL</Text>
          <Avatar name={incomingCall.peer.name} url={incomingCall.peer.avatarUrl} size={82} online />
          <Text style={styles.name}>{incomingCall.peer.name}</Text>
          <Text style={styles.username}>@{incomingCall.peer.username}</Text>
          <View style={styles.incomingActions}>
            <ActionButton icon="close" label="Decline" color="#F6D7D1" iconColor={C.red} onPress={rejectCall} />
            <ActionButton icon={incomingCall.mode === "video" ? "videocam" : "call"} label="Answer" color={C.green} onPress={() => void acceptCall()} />
          </View>
        </View>
      </View>
    </Modal>
  );
}
function ActiveCall() {
  const { activeCall, endCall, toggleMute, toggleCamera } = useCall();
  if (!activeCall) return null;
  const video = activeCall.mode === "video";
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen">
      <View style={styles.callScreen}>
        {video && activeCall.remoteStream ? (
          <CallVideo stream={activeCall.remoteStream} style={styles.remoteVideo} />
        ) : (
          <View style={styles.voiceBackdrop}>
            <Avatar name={activeCall.peer.name} url={activeCall.peer.avatarUrl} size={118} online />
            <Text style={styles.callName}>{activeCall.peer.name}</Text>
            <Text style={styles.callStatus}>{statusLabel(activeCall.status)}</Text>
          </View>
        )}
        {video && activeCall.localStream && (
          <CallVideo stream={activeCall.localStream} style={styles.localVideo} mirror />
        )}
        <View style={styles.callTopBar}>
          <View>
            <Text style={styles.callType}>{video ? "VIDEO CALL" : "VOICE CALL"}</Text>
            <Text style={styles.callPeer}>{activeCall.peer.name}</Text>
          </View>
          {activeCall.status !== "connected" && <ActivityIndicator color={C.green} />}
        </View>
        <View style={styles.controls}>
          <CallControl icon={activeCall.muted ? "mic-off" : "mic"} label={activeCall.muted ? "Unmute" : "Mute"} onPress={toggleMute} active={activeCall.muted} />
          {video && <CallControl icon={activeCall.cameraOff ? "videocam-off" : "videocam"} label={activeCall.cameraOff ? "Camera on" : "Camera off"} onPress={toggleCamera} active={activeCall.cameraOff} />}
          <CallControl icon="call" label="End call" onPress={endCall} danger />
        </View>
      </View>
    </Modal>
  );
}
function statusLabel(status: string) {
  return status === "calling" ? "Calling…" : status === "connecting" ? "Connecting…" : "Connected";
}
function ActionButton({ icon, label, color, iconColor = C.ink, onPress }: { icon: any; label: string; color: string; iconColor?: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={[styles.actionButton, { backgroundColor: color }]}>
      <Icon name={icon} size={27} color={iconColor} />
      <Text style={styles.actionLabel}>{label}</Text>
    </Pressable>
  );
}
function CallControl({ icon, label, onPress, active = false, danger = false }: { icon: any; label: string; onPress: () => void; active?: boolean; danger?: boolean }) {
  return <IconButton name={icon} label={label} onPress={onPress} color={danger ? C.white : C.ink} style={{ width: 58, height: 58, backgroundColor: danger ? C.red : active ? C.green : "rgba(255,255,255,.85)" }} />;
}
const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: "rgba(23,34,29,.7)", alignItems: "center", justifyContent: "center", padding: 24 },
  incomingCard: { width: "100%", maxWidth: 380, backgroundColor: C.white, borderRadius: 28, padding: 30, alignItems: "center", gap: 10 },
  name: { color: C.ink, fontSize: 28, fontWeight: "800", marginTop: 8 },
  username: { color: C.muted, fontSize: 13 },
  incomingActions: { flexDirection: "row", gap: 18, marginTop: 22 },
  actionButton: { width: 112, height: 76, borderRadius: 22, alignItems: "center", justifyContent: "center", gap: 5 },
  actionLabel: { color: C.ink, fontSize: 11, fontWeight: "700" },
  callScreen: { flex: 1, backgroundColor: "#101713" },
  remoteVideo: { ...StyleSheet.absoluteFill },
  localVideo: { position: "absolute", top: 82, right: 18, width: 112, height: 160, borderRadius: 16, overflow: "hidden" },
  voiceBackdrop: { flex: 1, alignItems: "center", justifyContent: "center", gap: 14 },
  callName: { color: C.white, fontSize: 29, fontWeight: "800" },
  callStatus: { color: "#B8C8B7", fontSize: 14 },
  callTopBar: { position: "absolute", top: 58, left: 24, right: 24, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  callType: { color: "#B8C8B7", fontSize: 10, letterSpacing: 2, fontWeight: "700" },
  callPeer: { color: C.white, fontSize: 19, fontWeight: "700", marginTop: 5 },
  controls: { position: "absolute", bottom: 42, left: 0, right: 0, flexDirection: "row", justifyContent: "center", gap: 18 },
});
