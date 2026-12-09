CREATE TABLE `identities` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`ranges` text DEFAULT '' NOT NULL,
	`remote_ranges` text,
	`source_url` text,
	`fetched_at` integer,
	`fetch_error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
