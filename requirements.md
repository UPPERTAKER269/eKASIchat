# eKASIchat requirements

By Vukahle Productions. CONNECT. CHAT. BELONG.

Build an Expo native mobile app for Android and iPhone, with a responsive web Preview, managed MySQL database and private managed cloud storage. The user explicitly requires the full MVP and absolutely no fake users, messages, conversations or demo interactions. Empty states must be genuine.

## Product requirements
- Email/password registration, login, logout, unique usernames, password recovery, name, bio and profile photo.
- Search real registered users by username, view profiles, save contacts, start private conversations.
- Persistent real-time private and group messages, timestamps, sent/delivered/read receipts, presence and typing.
- Voice recording, cancel/send, duration and playback controls.
- Upload photos, videos and documents; preview images/video and open documents.
- Create groups, name/photo, add and remove members with admin authorization.
- Unread counters, new-message notifications, notification settings and privacy controls for last seen/read receipts.
- Authentication and conversation membership authorization on all private reads, writes, sockets and media downloads.
- Mobile-first one-handed portrait UI, accessible controls, loading/error states and no dead controls.

## Delivery boundaries
Native release builds are user-initiated in Manus Dashboard; do not claim an APK or App Store release exists. Password-recovery delivery requires a configured email delivery service; fail honestly if not configured, never expose reset tokens in API responses. Native microphone permissions, background push delivery and phone interoperability require device validation. Do not claim end-to-end encryption; conversations are access-controlled on the server.
