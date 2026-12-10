CREATE TABLE `asset_uploads` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`token` text NOT NULL,
	`upload_id` text,
	`bytes` integer NOT NULL,
	`mime` text NOT NULL,
	`name` text NOT NULL,
	`generation` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`ready` integer DEFAULT 0 NOT NULL
);
