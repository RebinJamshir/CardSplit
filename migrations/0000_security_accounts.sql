CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`balance` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "account_id" CHECK(typeof("accounts"."id") = 'text'
    AND length("accounts"."id") = 36 AND length(replace("accounts"."id", '-', '')) = 32
    AND replace("accounts"."id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("accounts"."id", 9, 1) = '-' AND substr("accounts"."id", 14, 2) = '-4'
    AND substr("accounts"."id", 19, 1) = '-' AND substr("accounts"."id", 20, 1) GLOB '[89ab]'
    AND substr("accounts"."id", 24, 1) = '-'),
	CONSTRAINT "account_created" CHECK( (typeof("accounts"."created_at") = 'integer' AND "accounts"."created_at" BETWEEN 0 AND 8640000000000000)),
	CONSTRAINT "account_kind" CHECK("accounts"."kind" IN ('bank','cash','card_liability','income','expense','equity','suspense','receivable')),
	CONSTRAINT "account_name" CHECK(length("accounts"."name") BETWEEN 1 AND 60),
	CONSTRAINT "account_balance" CHECK(typeof("accounts"."balance") = 'integer' AND "accounts"."balance" BETWEEN -9007199254740991 AND 9007199254740991)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `account_suspense_one` ON `accounts` (`user_id`) WHERE "accounts"."kind" = 'suspense';--> statement-breakpoint
CREATE UNIQUE INDEX `accounts_tenant_id` ON `accounts` (`user_id`,`id`);--> statement-breakpoint
CREATE TABLE `api_credentials` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`scope` text DEFAULT 'ingest' NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`revoked_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "credential_id" CHECK(typeof("api_credentials"."id") = 'text'
    AND length("api_credentials"."id") = 36 AND length(replace("api_credentials"."id", '-', '')) = 32
    AND replace("api_credentials"."id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("api_credentials"."id", 9, 1) = '-' AND substr("api_credentials"."id", 14, 2) = '-4'
    AND substr("api_credentials"."id", 19, 1) = '-' AND substr("api_credentials"."id", 20, 1) GLOB '[89ab]'
    AND substr("api_credentials"."id", 24, 1) = '-'),
	CONSTRAINT "credential_hash" CHECK(typeof("api_credentials"."token_hash") = 'text' AND length("api_credentials"."token_hash") = 64 AND "api_credentials"."token_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "credential_scope" CHECK("api_credentials"."scope" = 'ingest'),
	CONSTRAINT "credential_created" CHECK( (typeof("api_credentials"."created_at") = 'integer' AND "api_credentials"."created_at" BETWEEN 0 AND 8640000000000000)),
	CONSTRAINT "credential_expires" CHECK( (typeof("api_credentials"."expires_at") = 'integer' AND "api_credentials"."expires_at" BETWEEN 0 AND 8640000000000000)),
	CONSTRAINT "credential_revoked" CHECK("api_credentials"."revoked_at" IS NULL OR (typeof("api_credentials"."revoked_at") = 'integer' AND "api_credentials"."revoked_at" BETWEEN 0 AND 8640000000000000)),
	CONSTRAINT "credential_order" CHECK("api_credentials"."expires_at" > "api_credentials"."created_at" AND ("api_credentials"."revoked_at" IS NULL OR "api_credentials"."revoked_at" >= "api_credentials"."created_at"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `api_credentials_token_hash_unique` ON `api_credentials` (`token_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `credentials_tenant_id` ON `api_credentials` (`user_id`,`id`);--> statement-breakpoint
CREATE TABLE `audit_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`action` text NOT NULL,
	`subject_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "audit_id" CHECK(typeof("audit_logs"."id") = 'text'
    AND length("audit_logs"."id") = 36 AND length(replace("audit_logs"."id", '-', '')) = 32
    AND replace("audit_logs"."id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("audit_logs"."id", 9, 1) = '-' AND substr("audit_logs"."id", 14, 2) = '-4'
    AND substr("audit_logs"."id", 19, 1) = '-' AND substr("audit_logs"."id", 20, 1) GLOB '[89ab]'
    AND substr("audit_logs"."id", 24, 1) = '-'),
	CONSTRAINT "audit_subject" CHECK(typeof("audit_logs"."subject_id") = 'text'
    AND length("audit_logs"."subject_id") = 36 AND length(replace("audit_logs"."subject_id", '-', '')) = 32
    AND replace("audit_logs"."subject_id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("audit_logs"."subject_id", 9, 1) = '-' AND substr("audit_logs"."subject_id", 14, 2) = '-4'
    AND substr("audit_logs"."subject_id", 19, 1) = '-' AND substr("audit_logs"."subject_id", 20, 1) GLOB '[89ab]'
    AND substr("audit_logs"."subject_id", 24, 1) = '-'),
	CONSTRAINT "audit_action" CHECK("audit_logs"."action" IN ('owner.created','session.created','session.revoked','credential.created','credential.revoked','account.created','card.created','journal.posted','journal.reversed','bank.confirmed','bank.classified','split.finalized','request.created','request.cancelled','token.created','token.revoked','claim.created','match.created','match.reversed')),
	CONSTRAINT "audit_created" CHECK( (typeof("audit_logs"."created_at") = 'integer' AND "audit_logs"."created_at" BETWEEN 0 AND 8640000000000000))
);
--> statement-breakpoint
CREATE INDEX `audit_owner_time` ON `audit_logs` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `cards` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`account_id` text NOT NULL,
	`last4` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`account_id`) REFERENCES `accounts`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "card_id" CHECK(typeof("cards"."id") = 'text'
    AND length("cards"."id") = 36 AND length(replace("cards"."id", '-', '')) = 32
    AND replace("cards"."id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("cards"."id", 9, 1) = '-' AND substr("cards"."id", 14, 2) = '-4'
    AND substr("cards"."id", 19, 1) = '-' AND substr("cards"."id", 20, 1) GLOB '[89ab]'
    AND substr("cards"."id", 24, 1) = '-'),
	CONSTRAINT "card_created" CHECK( (typeof("cards"."created_at") = 'integer' AND "cards"."created_at" BETWEEN 0 AND 8640000000000000)),
	CONSTRAINT "card_last4" CHECK(length("cards"."last4") = 4 AND "cards"."last4" NOT GLOB '*[^0-9]*')
);
--> statement-breakpoint
CREATE INDEX `cards_parent` ON `cards` (`user_id`,`account_id`);--> statement-breakpoint
CREATE TABLE `oauth_states` (
	`state_hash` text PRIMARY KEY NOT NULL,
	`nonce_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	CONSTRAINT "oauth_state_hash" CHECK(typeof("oauth_states"."state_hash") = 'text' AND length("oauth_states"."state_hash") = 64 AND "oauth_states"."state_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "oauth_nonce_hash" CHECK(typeof("oauth_states"."nonce_hash") = 'text' AND length("oauth_states"."nonce_hash") = 64 AND "oauth_states"."nonce_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "oauth_expires" CHECK( (typeof("oauth_states"."expires_at") = 'integer' AND "oauth_states"."expires_at" BETWEEN 0 AND 8640000000000000))
);
--> statement-breakpoint
CREATE INDEX `oauth_expiry_idx` ON `oauth_states` (`expires_at`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`revoked_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "sessions_id" CHECK(typeof("sessions"."id") = 'text'
    AND length("sessions"."id") = 36 AND length(replace("sessions"."id", '-', '')) = 32
    AND replace("sessions"."id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("sessions"."id", 9, 1) = '-' AND substr("sessions"."id", 14, 2) = '-4'
    AND substr("sessions"."id", 19, 1) = '-' AND substr("sessions"."id", 20, 1) GLOB '[89ab]'
    AND substr("sessions"."id", 24, 1) = '-'),
	CONSTRAINT "session_hash" CHECK(typeof("sessions"."token_hash") = 'text' AND length("sessions"."token_hash") = 64 AND "sessions"."token_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "sessions_created" CHECK( (typeof("sessions"."created_at") = 'integer' AND "sessions"."created_at" BETWEEN 0 AND 8640000000000000)),
	CONSTRAINT "sessions_expiry" CHECK( (typeof("sessions"."expires_at") = 'integer' AND "sessions"."expires_at" BETWEEN 0 AND 8640000000000000)),
	CONSTRAINT "sessions_revoked" CHECK("sessions"."revoked_at" IS NULL OR (typeof("sessions"."revoked_at") = 'integer' AND "sessions"."revoked_at" BETWEEN 0 AND 8640000000000000)),
	CONSTRAINT "sessions_order" CHECK("sessions"."expires_at" > "sessions"."created_at" AND ("sessions"."revoked_at" IS NULL OR "sessions"."revoked_at" >= "sessions"."created_at"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_hash_unique` ON `sessions` (`token_hash`);--> statement-breakpoint
CREATE INDEX `sessions_owner` ON `sessions` (`user_id`,`revoked_at`);--> statement-breakpoint
CREATE INDEX `sessions_expiry_idx` ON `sessions` (`expires_at`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`google_subject` text NOT NULL,
	`owner_slot` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT "users_id" CHECK(typeof("users"."id") = 'text'
    AND length("users"."id") = 36 AND length(replace("users"."id", '-', '')) = 32
    AND replace("users"."id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("users"."id", 9, 1) = '-' AND substr("users"."id", 14, 2) = '-4'
    AND substr("users"."id", 19, 1) = '-' AND substr("users"."id", 20, 1) GLOB '[89ab]'
    AND substr("users"."id", 24, 1) = '-'),
	CONSTRAINT "users_slot" CHECK("users"."owner_slot" = 1),
	CONSTRAINT "users_created" CHECK( (typeof("users"."created_at") = 'integer' AND "users"."created_at" BETWEEN 0 AND 8640000000000000))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_google_subject_unique` ON `users` (`google_subject`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_owner_slot_unique` ON `users` (`owner_slot`);
--> statement-breakpoint
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_logs BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_logs BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER audit_users_owner_created AFTER INSERT ON users  BEGIN INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.id,'owner.created',NEW.id,CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER audit_sessions_session_created AFTER INSERT ON sessions  BEGIN INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'session.created',NEW.id,CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER audit_sessions_session_revoked AFTER UPDATE OF revoked_at ON sessions WHEN OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL BEGIN INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'session.revoked',NEW.id,CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER audit_api_credentials_credential_created AFTER INSERT ON api_credentials  BEGIN INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'credential.created',NEW.id,CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER audit_api_credentials_credential_revoked AFTER UPDATE OF revoked_at ON api_credentials WHEN OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL BEGIN INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'credential.revoked',NEW.id,CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER audit_accounts_account_created AFTER INSERT ON accounts  BEGIN INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'account.created',NEW.id,CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER accounts_zero_insert BEFORE INSERT ON accounts WHEN NEW.balance <> 0 BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER cards_account_type BEFORE INSERT ON cards WHEN NOT EXISTS (SELECT 1 FROM accounts WHERE user_id=NEW.user_id AND id=NEW.account_id AND kind='card_liability') BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER audit_cards_card_created AFTER INSERT ON cards  BEGIN INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'card.created',NEW.id,CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
