export interface PublicUser {
  id: number;
  username: string;
  name: string;
  bio: string;
  avatarUrl: string | null;
  lastSeen: string | null;
  online: boolean;
  verified: boolean;
  showLastSeen?: boolean;
}
export interface Me extends PublicUser {
  email: string;
  notifications: boolean;
  readReceipts: boolean;
  showLastSeen: boolean;
  canVerifyUsers: boolean;
}
export interface Message {
  id: number;
  localId?: string;
  conversationId: number;
  senderId: number;
  sender: PublicUser;
  kind: "text" | "image" | "video" | "document" | "voice";
  text: string;
  mediaUrl: string | null;
  mediaPath?: string | null;
  fileName: string | null;
  duration: number | null;
  createdAt: string;
  status: "sent" | "delivered" | "read";
  localMediaUri?: string | null;
  syncState?: "pending" | "synced";
}
export interface Conversation {
  id: number;
  kind: "direct" | "group";
  name: string;
  avatarUrl: string | null;
  peer: PublicUser | null;
  lastMessage: Message | null;
  unread: number;
  members: PublicUser[];
  adminId: number | null;
  updatedAt: string;
}
export interface AuthConfig {
  url: string;
  anonKey: string;
  configured: boolean;
}
