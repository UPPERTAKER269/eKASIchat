import React from "react";
import { Pressable, Text, View } from "react-native";
import { CHAT_WALLPAPERS, type ChatWallpaper, setChatWallpaper } from "@/lib/chat-wallpapers";
import { C, Icon, Sheet } from "./ui";

export function ChatWallpaperSheet({ conversationId, visible, selected, onClose, onChange }: { conversationId: number; visible: boolean; selected: ChatWallpaper; onClose: () => void; onChange: (wallpaper: ChatWallpaper) => void }) {
  return (
    <Sheet visible={visible} title="Chat wallpaper" onClose={onClose}>
      <Text style={{ color: C.muted, fontSize: 13, lineHeight: 19 }}>Choose a background for this conversation. It is saved on this device.</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
        {CHAT_WALLPAPERS.map((wallpaper) => (
          <Pressable key={wallpaper.id} accessibilityRole="button" accessibilityLabel={`Use ${wallpaper.label} wallpaper`} onPress={() => { void setChatWallpaper(conversationId, wallpaper.id).then(onChange); onClose(); }} style={{ width: "30%", minWidth: 88, alignItems: "center", gap: 8 }}>
            <View style={{ width: 76, height: 76, borderRadius: 22, backgroundColor: wallpaper.color, borderWidth: selected.id === wallpaper.id ? 3 : 1, borderColor: selected.id === wallpaper.id ? C.forest : wallpaper.accent, alignItems: "center", justifyContent: "center" }}>
              <View style={{ width: 38, height: 23, borderRadius: 10, backgroundColor: wallpaper.accent, alignSelf: "flex-end", marginRight: 8, marginBottom: 6 }} />
              <Icon name={selected.id === wallpaper.id ? "checkmark-circle" : "chatbubble-outline"} size={19} color={selected.id === wallpaper.id ? C.forest : C.muted} />
            </View>
            <Text style={{ color: C.ink, fontSize: 12, fontWeight: "600" }}>{wallpaper.label}</Text>
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}
