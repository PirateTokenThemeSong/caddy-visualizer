ALTER TABLE `ip_geo` ADD `city` text;--> statement-breakpoint
ALTER TABLE `ip_geo` ADD `region` text;--> statement-breakpoint
ALTER TABLE `ip_geo` ADD `latitude` real;--> statement-breakpoint
ALTER TABLE `ip_geo` ADD `longitude` real;--> statement-breakpoint
ALTER TABLE `ip_geo` ADD `db_kind` text DEFAULT 'country' NOT NULL;--> statement-breakpoint
CREATE INDEX `ip_geo_kind_idx` ON `ip_geo` (`db_kind`);
