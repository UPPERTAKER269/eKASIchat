import AsyncStorage from "@react-native-async-storage/async-storage";

export type ChatWallpaper = {
  id: string;
  label: string;
  color: string;
  accent: string;
};

export const CHAT_WALLPAPERS: ChatWallpaper[] = [
  { id: "cream", label: "Cream", color: "#F6F5EF", accent: "#E5E7DE" },
  { id: "meadow", label: "Meadow", color: "#EEF5E7", accent: "#D8EAC4" },
  { id: "sand", label: "Sand", color: "#F6EFE5", accent: "#EAD8BF" },
  { id: "sky", label: "Sky", color: "#EDF4F7", accent: "#CFE4EA" },
  { id: "lavender", label: "Lavender", color: "#F1EEF8", accent: "#DDD5EF" },
  { id: "night", label: "Night", color: "#1E2B25", accent: "#34483B" },
];

const keyFor = (conversationId: number) =>
  `ekasichat.wallpaper.conversation.${conversationId}`;

export async function getChatWallpaper(conversationId: number) {
  const stored = await AsyncStorage.getItem(keyFor(conversationId));
  return CHAT_WALLPAPERS.find((item) => item.id === stored) || CHAT_WALLPAPERS[0];
}

export async function setChatWallpaper(conversationId: number, wallpaperId: string) {
  const wallpaper = CHAT_WALLPAPERS.find((item) => item.id === wallpaperId) || CHAT_WALLPAPERS[0];
  await AsyncStorage.setItem(keyFor(conversationId), wallpaper.id);
  return wallpaper;
}
