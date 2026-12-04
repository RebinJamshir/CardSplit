CREATE TABLE `expense_participants` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`expense_id` text NOT NULL,
	`position` integer NOT NULL,
	`name` text NOT NULL,
	`share` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`expense_id`) REFERENCES `split_expenses`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "participant_id" CHECK(typeof("expense_participants"."id") = 'text'
    AND length("expense_participants"."id") = 36 AND length(replace("expense_participants"."id", '-', '')) = 32
    AND replace("expense_participants"."id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("expense_participants"."id", 9, 1) = '-' AND substr("expense_participants"."id", 14, 2) = '-4'
    AND substr("expense_participants"."id", 19, 1) = '-' AND substr("expense_participants"."id", 20, 1) GLOB '[89ab]'
    AND substr("expense_participants"."id", 24, 1) = '-'),
	CONSTRAINT "participant_share" CHECK(typeof("expense_participants"."share") = 'integer' AND "expense_participants"."share" BETWEEN 1 AND 1000000000000),
	CONSTRAINT "participant_position" CHECK(typeof("expense_participants"."position") = 'integer' AND "expense_participants"."position" BETWEEN 0 AND 29),
	CONSTRAINT "participant_name" CHECK(length("expense_participants"."name") BETWEEN 1 AND 60)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `participant_tenant_id` ON `expense_participants` (`user_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `participant_position_once` ON `expense_participants` (`user_id`,`expense_id`,`position`);--> statement-breakpoint
CREATE TABLE `pay_rate_limits` (
	`bucket_key` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL,
	`expires_at` integer NOT NULL,
	CONSTRAINT "rate_key" CHECK(typeof("pay_rate_limits"."bucket_key") = 'text' AND length("pay_rate_limits"."bucket_key") = 64 AND "pay_rate_limits"."bucket_key" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "rate_expiry" CHECK( (typeof("pay_rate_limits"."expires_at") = 'integer' AND "pay_rate_limits"."expires_at" BETWEEN 0 AND 8640000000000000)),
	CONSTRAINT "rate_count" CHECK(typeof("pay_rate_limits"."count") = 'integer' AND "pay_rate_limits"."count" BETWEEN 1 AND 10000)
);
--> statement-breakpoint
CREATE INDEX `rate_expiry` ON `pay_rate_limits` (`expires_at`);--> statement-breakpoint
CREATE TABLE `payment_claims` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`request_id` text NOT NULL,
	`token_id` text NOT NULL,
	`reference_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`request_id`,`token_id`) REFERENCES `payment_tokens`(`user_id`,`request_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "claim_id" CHECK(typeof("payment_claims"."id") = 'text'
    AND length("payment_claims"."id") = 36 AND length(replace("payment_claims"."id", '-', '')) = 32
    AND replace("payment_claims"."id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("payment_claims"."id", 9, 1) = '-' AND substr("payment_claims"."id", 14, 2) = '-4'
    AND substr("payment_claims"."id", 19, 1) = '-' AND substr("payment_claims"."id", 20, 1) GLOB '[89ab]'
    AND substr("payment_claims"."id", 24, 1) = '-'),
	CONSTRAINT "claim_hash" CHECK(typeof("payment_claims"."reference_hash") = 'text' AND length("payment_claims"."reference_hash") = 64 AND "payment_claims"."reference_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "claim_time" CHECK( (typeof("payment_claims"."created_at") = 'integer' AND "payment_claims"."created_at" BETWEEN 0 AND 8640000000000000))
);
--> statement-breakpoint
CREATE INDEX `claim_token` ON `payment_claims` (`user_id`,`request_id`,`token_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `claim_dedup` ON `payment_claims` (`user_id`,`request_id`,`reference_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `claim_tenant_parent` ON `payment_claims` (`user_id`,`request_id`,`id`);--> statement-breakpoint
CREATE TABLE `payment_match_reversals` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`match_id` text NOT NULL,
	`request_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`match_id`) REFERENCES `payment_matches`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "unmatch_id" CHECK(typeof("payment_match_reversals"."id") = 'text'
    AND length("payment_match_reversals"."id") = 36 AND length(replace("payment_match_reversals"."id", '-', '')) = 32
    AND replace("payment_match_reversals"."id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("payment_match_reversals"."id", 9, 1) = '-' AND substr("payment_match_reversals"."id", 14, 2) = '-4'
    AND substr("payment_match_reversals"."id", 19, 1) = '-' AND substr("payment_match_reversals"."id", 20, 1) GLOB '[89ab]'
    AND substr("payment_match_reversals"."id", 24, 1) = '-'),
	CONSTRAINT "unmatch_hash" CHECK(typeof("payment_match_reversals"."request_hash") = 'text' AND length("payment_match_reversals"."request_hash") = 64 AND "payment_match_reversals"."request_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "unmatch_time" CHECK( (typeof("payment_match_reversals"."created_at") = 'integer' AND "payment_match_reversals"."created_at" BETWEEN 0 AND 8640000000000000))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `unmatch_once` ON `payment_match_reversals` (`user_id`,`match_id`);--> statement-breakpoint
CREATE TABLE `payment_matches` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`request_id` text NOT NULL,
	`bank_id` text NOT NULL,
	`claim_id` text,
	`amount` integer NOT NULL,
	`request_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`request_id`) REFERENCES `payment_requests`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`bank_id`) REFERENCES `bank_transactions`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`request_id`,`claim_id`) REFERENCES `payment_claims`(`user_id`,`request_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "match_id" CHECK(typeof("payment_matches"."id") = 'text'
    AND length("payment_matches"."id") = 36 AND length(replace("payment_matches"."id", '-', '')) = 32
    AND replace("payment_matches"."id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("payment_matches"."id", 9, 1) = '-' AND substr("payment_matches"."id", 14, 2) = '-4'
    AND substr("payment_matches"."id", 19, 1) = '-' AND substr("payment_matches"."id", 20, 1) GLOB '[89ab]'
    AND substr("payment_matches"."id", 24, 1) = '-'),
	CONSTRAINT "match_hash" CHECK(typeof("payment_matches"."request_hash") = 'text' AND length("payment_matches"."request_hash") = 64 AND "payment_matches"."request_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "match_time" CHECK( (typeof("payment_matches"."created_at") = 'integer' AND "payment_matches"."created_at" BETWEEN 0 AND 8640000000000000)),
	CONSTRAINT "match_amount" CHECK(typeof("payment_matches"."amount") = 'integer' AND "payment_matches"."amount" BETWEEN 1 AND 1000000000000)
);
--> statement-breakpoint
CREATE INDEX `match_by_bank` ON `payment_matches` (`user_id`,`bank_id`);--> statement-breakpoint
CREATE INDEX `match_by_request` ON `payment_matches` (`user_id`,`request_id`,`claim_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `match_tenant_id` ON `payment_matches` (`user_id`,`id`);--> statement-breakpoint
CREATE TABLE `payment_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`participant_id` text,
	`credit_account_id` text NOT NULL,
	`requested_amount` integer NOT NULL,
	`remaining` integer NOT NULL,
	`lifecycle` text DEFAULT 'open' NOT NULL,
	`payee_name` text NOT NULL,
	`description` text NOT NULL,
	`reference_code` text NOT NULL,
	`request_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`participant_id`) REFERENCES `expense_participants`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`credit_account_id`) REFERENCES `accounts`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "request_id" CHECK(typeof("payment_requests"."id") = 'text'
    AND length("payment_requests"."id") = 36 AND length(replace("payment_requests"."id", '-', '')) = 32
    AND replace("payment_requests"."id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("payment_requests"."id", 9, 1) = '-' AND substr("payment_requests"."id", 14, 2) = '-4'
    AND substr("payment_requests"."id", 19, 1) = '-' AND substr("payment_requests"."id", 20, 1) GLOB '[89ab]'
    AND substr("payment_requests"."id", 24, 1) = '-'),
	CONSTRAINT "request_hash" CHECK(typeof("payment_requests"."request_hash") = 'text' AND length("payment_requests"."request_hash") = 64 AND "payment_requests"."request_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "request_time" CHECK( (typeof("payment_requests"."created_at") = 'integer' AND "payment_requests"."created_at" BETWEEN 0 AND 8640000000000000)),
	CONSTRAINT "request_amount" CHECK(typeof("payment_requests"."requested_amount") = 'integer' AND "payment_requests"."requested_amount" BETWEEN 1 AND 1000000000000),
	CONSTRAINT "request_remaining" CHECK(typeof("payment_requests"."remaining") = 'integer' AND "payment_requests"."remaining" BETWEEN 0 AND 1000000000000),
	CONSTRAINT "request_state" CHECK("payment_requests"."lifecycle" IN ('open','cancelled') AND "payment_requests"."remaining"<="payment_requests"."requested_amount"),
	CONSTRAINT "request_public_text" CHECK(length("payment_requests"."payee_name") BETWEEN 1 AND 60 AND length("payment_requests"."description") BETWEEN 1 AND 120),
	CONSTRAINT "request_reference" CHECK(length("payment_requests"."reference_code")=16 AND "payment_requests"."reference_code" NOT GLOB '*[^0-9a-f]*')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payment_requests_reference_code_unique` ON `payment_requests` (`reference_code`);--> statement-breakpoint
CREATE UNIQUE INDEX `request_participant_once` ON `payment_requests` (`user_id`,`participant_id`) WHERE "payment_requests"."participant_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `request_account` ON `payment_requests` (`user_id`,`credit_account_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `request_tenant_id` ON `payment_requests` (`user_id`,`id`);--> statement-breakpoint
CREATE TABLE `payment_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`request_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer,
	`revoked_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`request_id`) REFERENCES `payment_requests`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "token_id" CHECK(typeof("payment_tokens"."id") = 'text'
    AND length("payment_tokens"."id") = 36 AND length(replace("payment_tokens"."id", '-', '')) = 32
    AND replace("payment_tokens"."id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("payment_tokens"."id", 9, 1) = '-' AND substr("payment_tokens"."id", 14, 2) = '-4'
    AND substr("payment_tokens"."id", 19, 1) = '-' AND substr("payment_tokens"."id", 20, 1) GLOB '[89ab]'
    AND substr("payment_tokens"."id", 24, 1) = '-'),
	CONSTRAINT "token_hash" CHECK(typeof("payment_tokens"."token_hash") = 'text' AND length("payment_tokens"."token_hash") = 64 AND "payment_tokens"."token_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "token_time" CHECK( (typeof("payment_tokens"."created_at") = 'integer' AND "payment_tokens"."created_at" BETWEEN 0 AND 8640000000000000)),
	CONSTRAINT "token_expires" CHECK("payment_tokens"."expires_at" IS NULL OR (typeof("payment_tokens"."expires_at") = 'integer' AND "payment_tokens"."expires_at" BETWEEN 0 AND 8640000000000000)),
	CONSTRAINT "token_revoked" CHECK("payment_tokens"."revoked_at" IS NULL OR (typeof("payment_tokens"."revoked_at") = 'integer' AND "payment_tokens"."revoked_at" BETWEEN 0 AND 8640000000000000)),
	CONSTRAINT "token_order" CHECK(("payment_tokens"."expires_at" IS NULL OR "payment_tokens"."expires_at">"payment_tokens"."created_at") AND
    ("payment_tokens"."revoked_at" IS NULL OR "payment_tokens"."revoked_at">="payment_tokens"."created_at"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payment_tokens_token_hash_unique` ON `payment_tokens` (`token_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `token_tenant_parent` ON `payment_tokens` (`user_id`,`request_id`,`id`);--> statement-breakpoint
CREATE TABLE `split_expenses` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`bank_id` text NOT NULL,
	`receivable_id` text NOT NULL,
	`total` integer NOT NULL,
	`owner_share` integer NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`request_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`bank_id`) REFERENCES `bank_transactions`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`receivable_id`) REFERENCES `accounts`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "split_id" CHECK(typeof("split_expenses"."id") = 'text'
    AND length("split_expenses"."id") = 36 AND length(replace("split_expenses"."id", '-', '')) = 32
    AND replace("split_expenses"."id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("split_expenses"."id", 9, 1) = '-' AND substr("split_expenses"."id", 14, 2) = '-4'
    AND substr("split_expenses"."id", 19, 1) = '-' AND substr("split_expenses"."id", 20, 1) GLOB '[89ab]'
    AND substr("split_expenses"."id", 24, 1) = '-'),
	CONSTRAINT "split_hash" CHECK(typeof("split_expenses"."request_hash") = 'text' AND length("split_expenses"."request_hash") = 64 AND "split_expenses"."request_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "split_time" CHECK( (typeof("split_expenses"."created_at") = 'integer' AND "split_expenses"."created_at" BETWEEN 0 AND 8640000000000000)),
	CONSTRAINT "split_total" CHECK(typeof("split_expenses"."total") = 'integer' AND "split_expenses"."total" BETWEEN 1 AND 1000000000000),
	CONSTRAINT "split_share" CHECK(typeof("split_expenses"."owner_share") = 'integer' AND "split_expenses"."owner_share" BETWEEN 0 AND 1000000000000),
	CONSTRAINT "split_status" CHECK("split_expenses"."status" IN ('draft','finalized') AND "split_expenses"."owner_share"<"split_expenses"."total")
);
--> statement-breakpoint
CREATE INDEX `split_receivable` ON `split_expenses` (`user_id`,`receivable_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `split_tenant_id` ON `split_expenses` (`user_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `split_bank_once` ON `split_expenses` (`user_id`,`bank_id`);
--> statement-breakpoint
CREATE TRIGGER split_expenses_no_delete BEFORE DELETE ON split_expenses BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER payment_requests_no_delete BEFORE DELETE ON payment_requests BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER payment_tokens_no_delete BEFORE DELETE ON payment_tokens BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER expense_participants_no_update BEFORE UPDATE ON expense_participants BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER expense_participants_no_delete BEFORE DELETE ON expense_participants BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER payment_claims_no_update BEFORE UPDATE ON payment_claims BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER payment_claims_no_delete BEFORE DELETE ON payment_claims BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER payment_matches_no_update BEFORE UPDATE ON payment_matches BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER payment_matches_no_delete BEFORE DELETE ON payment_matches BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER payment_match_reversals_no_update BEFORE UPDATE ON payment_match_reversals BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER payment_match_reversals_no_delete BEFORE DELETE ON payment_match_reversals BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER split_initial BEFORE INSERT ON split_expenses WHEN NEW.status<>'draft'
   BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER participant_draft BEFORE INSERT ON expense_participants
   WHEN NOT EXISTS (SELECT 1 FROM split_expenses WHERE user_id=NEW.user_id AND id=NEW.expense_id AND status='draft')
   BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER split_finalize BEFORE UPDATE ON split_expenses BEGIN
    SELECT CASE WHEN OLD.status<>'draft' OR NEW.status<>'finalized' OR NEW.id IS NOT OLD.id OR NEW.user_id IS NOT OLD.user_id OR NEW.bank_id IS NOT OLD.bank_id OR NEW.receivable_id IS NOT OLD.receivable_id OR NEW.total IS NOT OLD.total OR NEW.owner_share IS NOT OLD.owner_share OR NEW.request_hash IS NOT OLD.request_hash OR NEW.created_at IS NOT OLD.created_at THEN RAISE(ABORT, 'CS_CONFLICT') END;
    SELECT CASE WHEN NEW.total <> NEW.owner_share+(SELECT COALESCE(SUM(share),0) FROM expense_participants WHERE user_id=NEW.user_id AND expense_id=NEW.id) THEN RAISE(ABORT, 'CS_CONFLICT') END;
    SELECT CASE WHEN NOT EXISTS (
      SELECT 1 FROM bank_classifications c
      JOIN bank_transactions b ON b.user_id=c.user_id AND b.id=c.bank_id
      JOIN accounts a ON a.user_id=c.user_id AND a.id=NEW.receivable_id
      WHERE c.user_id=NEW.user_id AND c.bank_id=NEW.bank_id AND c.kind='expense'
        AND b.amount=NEW.total AND a.kind='receivable'
    ) OR (SELECT COALESCE(SUM(r.amount),0) FROM bank_classifications c
  JOIN bank_transactions r ON r.user_id=c.user_id AND r.id=c.bank_id
  WHERE c.user_id=NEW.user_id AND c.original_bank_id=NEW.bank_id)>NEW.owner_share THEN RAISE(ABORT, 'CS_CONFLICT') END;
  END;
--> statement-breakpoint
CREATE TRIGGER split_post AFTER UPDATE OF status ON split_expenses WHEN NEW.status='finalized' BEGIN
    
 INSERT INTO journal_entries (id,user_id,created_at,request_hash,purpose,reverses_id)
 VALUES (NEW.id,NEW.user_id,NEW.created_at,NEW.request_hash,'split',NULL);
    INSERT INTO journal_lines VALUES (NEW.user_id,NEW.id,0,NEW.receivable_id,'debit',NEW.total-NEW.owner_share);
    INSERT INTO journal_lines SELECT NEW.user_id,NEW.id,1,target_account_id,'credit',NEW.total-NEW.owner_share
      FROM bank_classifications WHERE user_id=NEW.user_id AND bank_id=NEW.bank_id;
    UPDATE journal_entries SET status='posted' WHERE user_id=NEW.user_id AND id=NEW.id;
    INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'split.finalized',NEW.id,CAST(unixepoch('subsec') * 1000 AS INTEGER));
  END;
--> statement-breakpoint
CREATE TRIGGER refund_respects_split BEFORE INSERT ON bank_classifications
    WHEN NEW.kind='refund' AND EXISTS (SELECT 1 FROM split_expenses s JOIN bank_transactions r
      ON r.user_id=s.user_id AND r.id=NEW.bank_id
      WHERE s.user_id=NEW.user_id AND s.bank_id=NEW.original_bank_id AND s.status='finalized'
        AND s.owner_share < (SELECT COALESCE(SUM(r.amount),0) FROM bank_classifications c
  JOIN bank_transactions r ON r.user_id=c.user_id AND r.id=c.bank_id
  WHERE c.user_id=NEW.user_id AND c.original_bank_id=NEW.original_bank_id)+r.amount)
    BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER request_create BEFORE INSERT ON payment_requests BEGIN
    SELECT CASE WHEN NEW.lifecycle<>'open' OR NEW.remaining<>NEW.requested_amount THEN RAISE(ABORT, 'CS_CONFLICT') END;
    SELECT CASE WHEN NEW.participant_id IS NULL AND NOT EXISTS (
      SELECT 1 FROM accounts WHERE user_id=NEW.user_id AND id=NEW.credit_account_id AND kind='equity'
    ) THEN RAISE(ABORT, 'CS_CONFLICT') END;
    SELECT CASE WHEN NEW.participant_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM expense_participants p JOIN split_expenses s ON s.user_id=p.user_id AND s.id=p.expense_id
      WHERE p.user_id=NEW.user_id AND p.id=NEW.participant_id AND s.status='finalized'
        AND p.share=NEW.requested_amount AND s.receivable_id=NEW.credit_account_id
    ) THEN RAISE(ABORT, 'CS_CONFLICT') END;
  END;
--> statement-breakpoint
CREATE TRIGGER request_update BEFORE UPDATE ON payment_requests BEGIN
    SELECT CASE WHEN NEW.id IS NOT OLD.id OR NEW.user_id IS NOT OLD.user_id OR NEW.participant_id IS NOT OLD.participant_id OR NEW.credit_account_id IS NOT OLD.credit_account_id OR NEW.requested_amount IS NOT OLD.requested_amount OR NEW.payee_name IS NOT OLD.payee_name OR NEW.description IS NOT OLD.description OR NEW.reference_code IS NOT OLD.reference_code OR NEW.request_hash IS NOT OLD.request_hash OR NEW.created_at IS NOT OLD.created_at THEN RAISE(ABORT, 'CS_CONFLICT') END;
    SELECT CASE WHEN NEW.lifecycle<>OLD.lifecycle AND (OLD.lifecycle<>'open' OR NEW.lifecycle<>'cancelled'
      OR NEW.participant_id IS NOT NULL OR OLD.remaining<>OLD.requested_amount OR NEW.remaining<>OLD.remaining) THEN RAISE(ABORT, 'CS_CONFLICT') END;
    SELECT CASE WHEN NEW.remaining<>NEW.requested_amount-(SELECT COALESCE(SUM(m.amount),0) FROM payment_matches m
  WHERE m.user_id=NEW.user_id AND m.request_id=NEW.id AND NOT EXISTS (
    SELECT 1 FROM payment_match_reversals r WHERE r.user_id=m.user_id AND r.match_id=m.id)) THEN RAISE(ABORT, 'CS_CONFLICT') END;
  END;
--> statement-breakpoint
CREATE TRIGGER bank_available_update BEFORE UPDATE OF unallocated ON bank_transactions
    WHEN NEW.unallocated <> CASE WHEN
      EXISTS (SELECT 1 FROM bank_classifications WHERE user_id=NEW.user_id AND bank_id=NEW.id)
      OR EXISTS (SELECT 1 FROM bank_transfers WHERE user_id=NEW.user_id AND (credit_id=NEW.id OR debit_id=NEW.id))
      THEN 0 ELSE NEW.amount-(SELECT COALESCE(SUM(m.amount),0) FROM payment_matches m
  WHERE m.user_id=NEW.user_id AND m.bank_id=NEW.id AND NOT EXISTS (
    SELECT 1 FROM payment_match_reversals r WHERE r.user_id=m.user_id AND r.match_id=m.id)) END
    BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER token_issue BEFORE INSERT ON payment_tokens
    WHEN NEW.revoked_at IS NOT NULL OR NOT EXISTS (
      SELECT 1 FROM payment_requests WHERE user_id=NEW.user_id AND id=NEW.request_id AND lifecycle='open' AND remaining>0
    ) BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER token_update BEFORE UPDATE ON payment_tokens
    WHEN NEW.id IS NOT OLD.id OR NEW.user_id IS NOT OLD.user_id OR NEW.request_id IS NOT OLD.request_id OR NEW.token_hash IS NOT OLD.token_hash OR NEW.created_at IS NOT OLD.created_at OR NEW.expires_at IS NOT OLD.expires_at OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NOT OLD.revoked_at)
    BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER claim_available BEFORE INSERT ON payment_claims WHEN NOT EXISTS (
    SELECT 1 FROM payment_tokens t JOIN payment_requests r ON r.user_id=t.user_id AND r.id=t.request_id
    WHERE t.user_id=NEW.user_id AND t.id=NEW.token_id AND r.id=NEW.request_id
      AND t.revoked_at IS NULL AND (t.expires_at IS NULL OR t.expires_at>CAST(unixepoch('subsec') * 1000 AS INTEGER)) AND r.lifecycle='open' AND r.remaining>0
  ) BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER match_insert AFTER INSERT ON payment_matches BEGIN
    SELECT CASE WHEN NEW.claim_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM payment_claims p JOIN bank_transactions b ON b.user_id=p.user_id AND b.id=NEW.bank_id
      WHERE p.user_id=NEW.user_id AND p.id=NEW.claim_id AND p.request_id=NEW.request_id AND p.reference_hash=b.bank_reference
    ) THEN RAISE(ABORT, 'CS_CONFLICT') END;
    UPDATE bank_transactions SET unallocated=unallocated-NEW.amount
      WHERE user_id=NEW.user_id AND id=NEW.bank_id AND direction='credit' AND unallocated>=NEW.amount;
    SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT, 'CS_CONFLICT') END;
    UPDATE payment_requests SET remaining=remaining-NEW.amount
      WHERE user_id=NEW.user_id AND id=NEW.request_id AND lifecycle='open' AND remaining>=NEW.amount;
    SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT, 'CS_CONFLICT') END;
    
 INSERT INTO journal_entries (id,user_id,created_at,request_hash,purpose,reverses_id)
 VALUES (NEW.id,NEW.user_id,NEW.created_at,NEW.request_hash,'repayment',NULL);
    INSERT INTO journal_lines SELECT NEW.user_id,NEW.id,0,suspense_id,'debit',NEW.amount
      FROM bank_transactions WHERE user_id=NEW.user_id AND id=NEW.bank_id;
    INSERT INTO journal_lines SELECT NEW.user_id,NEW.id,1,credit_account_id,'credit',NEW.amount
      FROM payment_requests WHERE user_id=NEW.user_id AND id=NEW.request_id;
    UPDATE journal_entries SET status='posted' WHERE user_id=NEW.user_id AND id=NEW.id;
    INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'match.created',NEW.id,CAST(unixepoch('subsec') * 1000 AS INTEGER));
  END;
--> statement-breakpoint
CREATE TRIGGER unmatch_insert AFTER INSERT ON payment_match_reversals BEGIN
    UPDATE bank_transactions SET unallocated=unallocated+(SELECT amount FROM payment_matches WHERE user_id=NEW.user_id AND id=NEW.match_id)
      WHERE user_id=NEW.user_id AND id=(SELECT bank_id FROM payment_matches WHERE user_id=NEW.user_id AND id=NEW.match_id);
    SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT, 'CS_CONFLICT') END;
    UPDATE payment_requests SET remaining=remaining+(SELECT amount FROM payment_matches WHERE user_id=NEW.user_id AND id=NEW.match_id)
      WHERE user_id=NEW.user_id AND lifecycle='open' AND id=(SELECT request_id FROM payment_matches WHERE user_id=NEW.user_id AND id=NEW.match_id);
    SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT, 'CS_CONFLICT') END;
    
 INSERT INTO journal_entries (id,user_id,created_at,request_hash,purpose,reverses_id)
 VALUES (NEW.id,NEW.user_id,NEW.created_at,NEW.request_hash,'repayment_reversal',NEW.match_id);
    INSERT INTO journal_lines SELECT NEW.user_id,NEW.id,line_no,account_id,CASE side WHEN 'debit' THEN 'credit' ELSE 'debit' END,amount
      FROM journal_lines WHERE user_id=NEW.user_id AND journal_entry_id=NEW.match_id;
    UPDATE journal_entries SET status='posted' WHERE user_id=NEW.user_id AND id=NEW.id;
    INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'match.reversed',NEW.match_id,CAST(unixepoch('subsec') * 1000 AS INTEGER));
  END;
--> statement-breakpoint
CREATE TRIGGER audit_payment_requests_request_created AFTER INSERT ON payment_requests  BEGIN INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'request.created',NEW.id,CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER audit_payment_requests_request_cancelled AFTER UPDATE OF lifecycle ON payment_requests WHEN OLD.lifecycle<>NEW.lifecycle BEGIN INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'request.cancelled',NEW.id,CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER audit_payment_tokens_token_created AFTER INSERT ON payment_tokens  BEGIN INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'token.created',NEW.id,CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER audit_payment_tokens_token_revoked AFTER UPDATE OF revoked_at ON payment_tokens WHEN OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL BEGIN INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'token.revoked',NEW.id,CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
--> statement-breakpoint
CREATE TRIGGER audit_payment_claims_claim_created AFTER INSERT ON payment_claims  BEGIN INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'claim.created',NEW.id,CAST(unixepoch('subsec') * 1000 AS INTEGER)); END;
