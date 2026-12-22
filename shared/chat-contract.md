# Frontend/backend contract

All endpoints under /api/chat. JSON responses directly (not wrapped). Errors: {error:string}. Authorization: Bearer <opaque token>. Dates ISO strings. IDs numeric. Parent owns frontend and dependencies; backend agent owns server/chat/*, shared/chat.ts, drizzle/schema.ts, server/db.ts (pool only), server/_core/index.ts integration, tests/chat* and migrations. Do not edit frontend, package.json, lockfile or app.config.ts.

Types exported from shared/chat.ts:
PublicUser {id:number, username:string, name:string, bio:string, avatarUrl:string|null, lastSeen:string|null, online:boolean, showLastSeen?:boolean}
Me extends PublicUser {email:string, notifications:boolean, readReceipts:boolean, showLastSeen:boolean}
Conversation {id:number, kind:'direct'|'group', name:string, avatarUrl:string|null, peer:PublicUser|null, lastMessage:Message|null, unread:number, members:PublicUser[], adminId:number|null, updatedAt:string}
Message {id:number, conversationId:number, senderId:number, sender:PublicUser, kind:'text'|'image'|'video'|'document'|'voice', text:string, mediaUrl:string|null, mediaPath?:string|null, fileName:string|null, duration:number|null, createdAt:string, status:'sent'|'delivered'|'read'}

POST /auth/register {email,password,username,name} -> {token,user:Me}
POST /auth/login {email,password} -> {token,user:Me}
POST /auth/logout {} -> {ok:true}
GET /me -> Me
PATCH /me {name?,bio?,avatarKey?,notifications?,readReceipts?,showLastSeen?} -> Me
POST /auth/forgot-password {email} -> {message:string} or 503 if email not configured. Never return token.
POST /auth/reset-password {token,password} -> {ok:true}
GET /users?q=... -> PublicUser[] (exclude self, no empty-query whole directory)
GET /users/:id -> PublicUser
GET /contacts -> PublicUser[]
POST /contacts {userId} -> {ok:true}
DELETE /contacts/:id -> {ok:true}
GET /conversations -> Conversation[]
POST /conversations/direct {userId} -> Conversation (idempotent)
POST /conversations/group {name,memberIds:number[]} -> Conversation
GET /conversations/:id -> Conversation
PATCH /conversations/:id {name?,avatarKey?} -> Conversation (group admin only)
POST /conversations/:id/members {userId} -> {ok:true} (admin only)
DELETE /conversations/:id/members/:userId -> {ok:true} (admin only, no removing self)
GET /conversations/:id/messages?before=ID -> Message[] (oldest-first, latest 60)
POST /conversations/:id/messages {kind,text?,mediaId?,duration?} -> Message
POST /conversations/:id/read {} -> {ok:true}
POST /uploads {conversationId?:number,purpose?:'avatar',fileName,mimeType,data:string(base64)} -> {id:number,key:string,mediaPath:string,url:string}; server uploads bytes to the private Supabase Storage bucket `chat-media`; Base64 is request transport only and is never stored in MySQL.
POST /conversations/:id/messages/:messageId/ack {} -> {ok:true,deleted:boolean}; recipient calls only after local message persistence and media download. The server records each recipient acknowledgement and, once all recipients acknowledge, removes the Supabase object at `mediaPath` and deletes the relay message/media rows.
POST /push-token {token:string} -> {ok:true}

Socket.IO path /api/socket.io, auth {token}, transports polling + websocket. Server connection authenticates and joins user:{id} and authorized conversation rooms. Client emits typing {conversationId,isTyping:boolean} (server membership verifies). Server emits changed {conversationId?:number}, typing {conversationId,userId,isTyping}, presence {userId,online,lastSeen}. On changed refetch conversations and active messages. Client also refetches on reconnect and 20s foreground fallback. Direct conversation status group-aggregated all recipient cursors. Only members receive chat events.

Parent installs bcryptjs socket.io socket.io-client express-rate-limit expo-image-picker expo-document-picker expo-file-system. Backend may use these. For reset email use RESEND_API_KEY + EKASI_FROM_EMAIL only if present; return 503 otherwise. No secret requests needed in initial build; document limitation.
