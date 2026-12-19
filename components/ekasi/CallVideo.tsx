import React from "react";
import { RTCView } from "react-native-webrtc";
import type { MediaStream } from "react-native-webrtc";
import type { ViewStyle } from "react-native";

export function CallVideo({ stream, style, mirror = false }: { stream: MediaStream; style?: ViewStyle; mirror?: boolean }) {
  return <RTCView streamURL={stream.toURL()} style={style} objectFit="cover" mirror={mirror} />;
}
