CREATE TABLE `chat_accounts` (
	`id` int AUTO_INCREMENT NOT NULL,
	`supabaseId` varchar(36) NOT NULL,
	`username` varchar(30) NOT NULL,
	`email` varchar(320) NOT NULL,
	`name` varchar(80) NOT NULL,
	`bio` varchar(300) NOT NULL DEFAULT '',
	`avatarKey` varchar(255),
	`notifications` boolean NOT NULL DEFAULT true,
	`readReceipts` boolean NOT NULL DEFAULT true,
	`showLastSeen` boolean NOT NULL DEFAULT true,
	`lastSeen` timestamp NOT NULL DEFAULT (now()),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `chat_accounts_id` PRIMARY KEY(`id`),
	CONSTRAINT `chat_accounts_supabaseId_unique` UNIQUE(`supabaseId`),
	CONSTRAINT `chat_accounts_username_unique` UNIQUE(`username`)
);
--> statement-breakpoint
CREATE TABLE `chat_contacts` (
	`ownerId` int NOT NULL,
	`userId` int NOT NULL,
	CONSTRAINT `chat_contacts_ownerId_userId_pk` PRIMARY KEY(`ownerId`,`userId`)
);
--> statement-breakpoint
CREATE TABLE `chat_conversations` (
	`id` int AUTO_INCREMENT NOT NULL,
	`kind` enum('direct','group') NOT NULL,
	`directKey` varchar(50),
	`name` varchar(100) NOT NULL DEFAULT '',
	`avatarKey` varchar(255),
	`adminId` int,
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `chat_conversations_id` PRIMARY KEY(`id`),
	CONSTRAINT `chat_conversations_directKey_unique` UNIQUE(`directKey`)
);
--> statement-breakpoint
CREATE TABLE `chat_media` (
	`id` int AUTO_INCREMENT NOT NULL,
	`ownerId` int NOT NULL,
	`conversationId` int,
	`purpose` enum('attachment','avatar') NOT NULL,
	`key` varchar(255) NOT NULL,
	`mimeType` varchar(100) NOT NULL,
	`fileName` varchar(180) NOT NULL,
	`size` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `chat_media_id` PRIMARY KEY(`id`),
	CONSTRAINT `chat_media_key_unique` UNIQUE(`key`)
);
--> statement-breakpoint
CREATE TABLE `chat_members` (
	`conversationId` int NOT NULL,
	`userId` int NOT NULL,
	`lastReadId` int NOT NULL DEFAULT 0,
	`lastDeliveredId` int NOT NULL DEFAULT 0,
	`joinedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `chat_members_conversationId_userId_pk` PRIMARY KEY(`conversationId`,`userId`)
);
--> statement-breakpoint
CREATE TABLE `chat_messages` (
	`id` int AUTO_INCREMENT NOT NULL,
	`conversationId` int NOT NULL,
	`senderId` int NOT NULL,
	`kind` enum('text','image','video','document','voice') NOT NULL,
	`text` text NOT NULL,
	`mediaId` int,
	`duration` double,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `chat_messages_id` PRIMARY KEY(`id`),
	CONSTRAINT `chat_messages_mediaId_unique` UNIQUE(`mediaId`)
);
--> statement-breakpoint
CREATE TABLE `chat_push_tokens` (
	`token` varchar(200) NOT NULL,
	`userId` int NOT NULL,
	`updatedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `chat_push_tokens_token` PRIMARY KEY(`token`)
);
--> statement-breakpoint
ALTER TABLE `chat_contacts` ADD CONSTRAINT `chat_contacts_ownerId_chat_accounts_id_fk` FOREIGN KEY (`ownerId`) REFERENCES `chat_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_contacts` ADD CONSTRAINT `chat_contacts_userId_chat_accounts_id_fk` FOREIGN KEY (`userId`) REFERENCES `chat_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_conversations` ADD CONSTRAINT `chat_conversations_adminId_chat_accounts_id_fk` FOREIGN KEY (`adminId`) REFERENCES `chat_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_media` ADD CONSTRAINT `chat_media_ownerId_chat_accounts_id_fk` FOREIGN KEY (`ownerId`) REFERENCES `chat_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_media` ADD CONSTRAINT `chat_media_conversationId_chat_conversations_id_fk` FOREIGN KEY (`conversationId`) REFERENCES `chat_conversations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_members` ADD CONSTRAINT `chat_members_conversationId_chat_conversations_id_fk` FOREIGN KEY (`conversationId`) REFERENCES `chat_conversations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_members` ADD CONSTRAINT `chat_members_userId_chat_accounts_id_fk` FOREIGN KEY (`userId`) REFERENCES `chat_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_messages` ADD CONSTRAINT `chat_messages_conversationId_chat_conversations_id_fk` FOREIGN KEY (`conversationId`) REFERENCES `chat_conversations`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_messages` ADD CONSTRAINT `chat_messages_senderId_chat_accounts_id_fk` FOREIGN KEY (`senderId`) REFERENCES `chat_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_messages` ADD CONSTRAINT `chat_messages_mediaId_chat_media_id_fk` FOREIGN KEY (`mediaId`) REFERENCES `chat_media`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_push_tokens` ADD CONSTRAINT `chat_push_tokens_userId_chat_accounts_id_fk` FOREIGN KEY (`userId`) REFERENCES `chat_accounts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `chat_members_user_idx` ON `chat_members` (`userId`);--> statement-breakpoint
CREATE INDEX `chat_messages_conversation_idx` ON `chat_messages` (`conversationId`,`id`);--> statement-breakpoint
CREATE INDEX `chat_push_user_idx` ON `chat_push_tokens` (`userId`);