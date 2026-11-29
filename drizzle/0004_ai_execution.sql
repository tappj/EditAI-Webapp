CREATE TABLE `ai_owner_epochs` (
	`owner` text PRIMARY KEY NOT NULL,
	`generation` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `edit_checkpoints` (
	`owner` text NOT NULL,
	`job` text NOT NULL,
	`step` text NOT NULL,
	`input` text NOT NULL,
	`state` text NOT NULL,
	`result` text,
	`updated` integer NOT NULL,
	PRIMARY KEY(`owner`, `job`, `step`)
);
