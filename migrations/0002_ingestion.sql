CREATE TABLE `bank_event_links` (
	`user_id` text NOT NULL,
	`bank_id` text NOT NULL,
	`event_id` text NOT NULL,
	PRIMARY KEY(`user_id`, `bank_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`bank_id`) REFERENCES `bank_transactions`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`event_id`) REFERENCES `incoming_events`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bank_event_unique` ON `bank_event_links` (`user_id`,`event_id`);--> statement-breakpoint
CREATE TABLE `incoming_events` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`credential_id` text NOT NULL,
	`content_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`channel` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`direction` text,
	`amount` integer,
	`last4` text,
	`reference_hash` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`credential_id`) REFERENCES `api_credentials`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "event_id" CHECK(typeof("incoming_events"."id") = 'text'
    AND length("incoming_events"."id") = 36 AND length(replace("incoming_events"."id", '-', '')) = 32
    AND replace("incoming_events"."id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("incoming_events"."id", 9, 1) = '-' AND substr("incoming_events"."id", 14, 2) = '-4'
    AND substr("incoming_events"."id", 19, 1) = '-' AND substr("incoming_events"."id", 20, 1) GLOB '[89ab]'
    AND substr("incoming_events"."id", 24, 1) = '-'),
	CONSTRAINT "event_hash" CHECK(typeof("incoming_events"."content_hash") = 'text' AND length("incoming_events"."content_hash") = 64 AND "incoming_events"."content_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "event_time" CHECK( (typeof("incoming_events"."created_at") = 'integer' AND "incoming_events"."created_at" BETWEEN 0 AND 8640000000000000)),
	CONSTRAINT "event_channel" CHECK("incoming_events"."channel" IN ('sms','email')),
	CONSTRAINT "event_status" CHECK("incoming_events"."status" IN ('queued','candidate','unrecognized')),
	CONSTRAINT "event_projection" CHECK(("incoming_events"."direction" IS NULL AND "incoming_events"."amount" IS NULL AND "incoming_events"."last4" IS NULL AND "incoming_events"."reference_hash" IS NULL)
    OR ("incoming_events"."direction" IS NOT NULL AND "incoming_events"."amount" IS NOT NULL AND "incoming_events"."last4" IS NOT NULL
      AND "incoming_events"."direction" IN ('credit','debit') AND typeof("incoming_events"."amount")='integer' AND "incoming_events"."amount" BETWEEN 1 AND 1000000000000
      AND length("incoming_events"."last4")=4 AND "incoming_events"."last4" NOT GLOB '*[^0-9]*'
      AND ("incoming_events"."reference_hash" IS NULL OR (length("incoming_events"."reference_hash")=64 AND "incoming_events"."reference_hash" NOT GLOB '*[^0-9a-f]*')))),
	CONSTRAINT "event_status_projection" CHECK("incoming_events"."status"='queued' OR ("incoming_events"."status"='candidate')=("incoming_events"."amount" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `events_credential` ON `incoming_events` (`user_id`,`credential_id`);--> statement-breakpoint
CREATE INDEX `events_queue` ON `incoming_events` (`user_id`,`status`,`created_at`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `event_dedup` ON `incoming_events` (`user_id`,`content_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `event_tenant_id` ON `incoming_events` (`user_id`,`id`);
--> statement-breakpoint
CREATE TRIGGER event_transition BEFORE UPDATE ON incoming_events
WHEN OLD.status <> 'queued' OR NEW.status NOT IN ('candidate','unrecognized')
  OR NEW.id IS NOT OLD.id OR NEW.user_id IS NOT OLD.user_id OR NEW.credential_id IS NOT OLD.credential_id
  OR NEW.created_at IS NOT OLD.created_at OR NEW.content_hash IS NOT OLD.content_hash OR NEW.channel IS NOT OLD.channel
  OR NEW.direction IS NOT OLD.direction OR NEW.amount IS NOT OLD.amount OR NEW.last4 IS NOT OLD.last4
  OR NEW.reference_hash IS NOT OLD.reference_hash
BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER bank_event_compatible BEFORE INSERT ON bank_event_links
WHEN NOT EXISTS (
  SELECT 1 FROM bank_transactions b
  JOIN incoming_events e ON e.user_id=b.user_id AND e.id=NEW.event_id
  WHERE b.user_id=NEW.user_id AND b.id=NEW.bank_id
    AND e.status='candidate' AND e.direction=b.direction AND e.amount=b.amount
    AND (e.reference_hash IS NULL OR e.reference_hash=b.bank_reference)
)
BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER bank_event_no_update BEFORE UPDATE ON bank_event_links BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER bank_event_no_delete BEFORE DELETE ON bank_event_links BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
