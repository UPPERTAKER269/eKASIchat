ALTER TABLE `chat_messages` ADD `mediaPath` varchar(255);
--> statement-breakpoint
CREATE TABLE `chat_message_deliveries` (
	`messageId` int NOT NULL,
	`userId` int NOT NULL,
	`acknowledgedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `chat_message_deliveries_messageId_userId_pk` PRIMARY KEY(`messageId`,`userId`)
);
--> statement-breakpoint
ALTER TABLE `chat_message_deliveries` ADD CONSTRAINT `chat_message_deliveries_messageId_chat_messages_id_fk` FOREIGN KEY (`messageId`) REFERENCES `chat_messages`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `chat_message_deliveries` ADD CONSTRAINT `chat_message_deliveries_userId_chat_accounts_id_fk` FOREIGN KEY (`userId`) REFERENCES `chat_accounts`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX `chat_delivery_user_idx` ON `chat_message_deliveries` (`userId`);
