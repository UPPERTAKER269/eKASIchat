import React from "react";
import { View } from "react-native";
import type { MediaStream } from "react-native-webrtc";
import type { ViewStyle } from "react-native";

export function CallVideo({ stream, style }: { stream: MediaStream; style?: ViewStyle; mirror?: boolean }) {
  void stream;
  return <View style={[style, { backgroundColor: "#17221D" }]} />;
}
