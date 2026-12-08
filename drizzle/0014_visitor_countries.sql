ALTER TABLE `access_log_entries` ADD `client_ip` text;--> statement-breakpoint
ALTER TABLE `access_log_entries` ADD `via_cloudflare` integer;--> statement-breakpoint
ALTER TABLE `access_log_entries` ADD `cloudflare_country` text;--> statement-breakpoint
CREATE INDEX `access_log_entries_ip_ts_idx` ON `access_log_entries` (`client_ip`,`ts`);--> statement-breakpoint
CREATE TABLE `ip_geo` (
	`ip` text PRIMARY KEY NOT NULL,
	`country` text,
	`db_build` integer NOT NULL,
	`looked_up_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `geo_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`build` integer NOT NULL,
	`size` integer NOT NULL,
	`month` text NOT NULL,
	`checked_at` integer NOT NULL,
	`last_error` text
);
