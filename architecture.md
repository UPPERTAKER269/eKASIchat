# eKASIchat architecture

## Authentication decision
The user explicitly selected Supabase for account registration and sign-in. This supersedes references to independent passwords or opaque sessions below: use the Supabase SDK with persisted refreshing sessions, server-side getUser(accessToken) verification, and Supabase email confirmation/password recovery. Managed MySQL stores only application profiles keyed by verified Supabase user IDs. No custom password table. SUPABASE_URL and SUPABASE_ANON_KEY are required configuration; never use a service-role key in the client.

## Stack and structure
Keep the fixed Expo Router / React Native / TypeScript / NativeWind starter, Express server on 3000 and Metro on 8081. Managed MySQL through Drizzle/mysql2 pool. New feature code: server/chat/*, shared/chat.ts, lib/chat-api.ts, lib/chat-context.tsx, lib/call-context.native.tsx, lib/call-context.web.tsx, components/ekasi/* and app/(tabs)/index.tsx. Existing OAuth remains isolated; eKASIchat explicitly uses email/password accounts, Bearer authentication on HTTP and Socket.IO. SecureStore for native tokens, AsyncStorage for web. REST routes under /api/chat; Socket.IO path /api/socket.io. Membership-based authorization, private/* media and short-lived signed downloads. Persistent messages and unread cursors are database-backed. Local socket presence/typing and call session metadata are ephemeral; database lastSeen is persisted. Authenticated Socket.IO call events (`call:invite`, `call:accept`, `call:signal`, `call:end`) authorize both participants against a private conversation before relaying WebRTC offers, answers and ICE candidates. Native media uses `react-native-webrtc` with a local Expo config plugin for camera/microphone permissions; the browser preview uses a safe no-native-call implementation. STUN is configured for connectivity discovery; no TURN relay is provisioned in this MVP. Background push via Expo tokens where enabled. Password-recovery email uses a configured mail provider and must report unavailable setup truthfully. Official implementation references: https://github.com/react-native-webrtc/react-native-webrtc and https://github.com/expo/config-plugins/tree/main/packages/react-native-webrtc.

## Visual direction
Considered: Township editorial modernism (0.07), cobalt digital zine (0.04), monochrome utility with orange accents (0.06). Selected Township editorial modernism.

- Design movement: Swiss editorial clarity softened by contemporary South African community branding.
- Principles: human warmth, unmistakable hierarchy, generous touch targets, genuinely empty conversations.
- Colors: cream #F6F5EF, ink #17221D, signature community green #B7E66B, forest #234A35, muted #7B8379. Green represents belonging, not a copied WhatsApp interface.
- Layout: portrait full-height screens, editorial masthead, pill filters, generous empty-state illustration built from purposeful speech-bubble primitives, grounded bottom tabs. On wide web, a split welcome/auth composition; native remains a single flowing page.
- Signature motifs: overlapping outlined speech marks, a tiny green signal dot, condensed uppercase eyebrow labels and an italic expressive brand accent.
- Interactions: 44px+ tap targets, clear submit states, visible error feedback and native-like bottom-sheet modals.
- Animation: subtle 150–220ms opacity and scale on selected tabs and sheets; no distracting looping animations or fake activity indicators.
- Typography: native system sans for legibility, bold tightly tracked display wordmark and headlines; small letter-spaced uppercase labels. No remote font dependency.
- Essence: the everyday space to connect with your people. Warm, confident, local.
- Voice: short, inviting and honest. Examples: “Your people. One conversation away.” / “No chats yet. Say the first hello.”
- Wordmark: eKASI in bold ink with chat in green/forest; overlapping speech-bubble mark with three connection dots, no phone icon.
- Brand color: community green #B7E66B.

## Local-first messaging
Browser messages use Dexie over IndexedDB; Android and iPhone use Expo SQLite because Dexie depends on IndexedDB and is not a native-device database. Conversation screens hydrate from the local store first and optimistically persist outgoing text before the authenticated API relay completes. The relay phase must add a client message ID and recipient acknowledgements so server message/media rows are soft-deleted only after every recipient has durably stored the payload; never delete a relay row merely because the sender uploaded it. The managed runtime storage contract exposes upload/download but not physical object deletion, so permanent file deletion requires the operator storage workflow rather than an invented runtime endpoint. Image picker uploads use compression quality settings and video uploads are capped at 5 MB on both client and server.

## Release and publishing
The release target is version 1.0.0 with Android versionCode 1 and iOS buildNumber 1. The Android package is `space.manus.ekasichat.t001468157487437`. Native APK/AAB and iOS builds must be started from the Manus Dashboard so the managed signing credentials are used; private keystores and passwords are never committed or pasted into chat. Uptodown’s official developer console is https://developers.uptodown.com/ and its developer terms are https://en.uptodown.com/developers-zone/services. Uptodown requires a registered and activated Developer Account, accurate application information and materials, contact/support information, age-rating/privacy information, a working installable application, and compliance with its current review/publication criteria.

## Reliability and verification
Persistent backend authorization/integration tests in isolated ephemeral MySQL, no writes of test accounts into managed production database. Typecheck and finite Expo web export, API and Metro health checks; no initial browser automation. Native-only capabilities explicitly require device testing. Save intended working implementation to canonical origin/main.
