CREATE TABLE `bank_classifications` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`bank_id` text NOT NULL,
	`target_account_id` text NOT NULL,
	`original_bank_id` text,
	`request_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`kind` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`bank_id`) REFERENCES `bank_transactions`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`original_bank_id`) REFERENCES `bank_transactions`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`target_account_id`) REFERENCES `accounts`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "classification_id" CHECK(typeof("bank_classifications"."id") = 'text'
    AND length("bank_classifications"."id") = 36 AND length(replace("bank_classifications"."id", '-', '')) = 32
    AND replace("bank_classifications"."id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("bank_classifications"."id", 9, 1) = '-' AND substr("bank_classifications"."id", 14, 2) = '-4'
    AND substr("bank_classifications"."id", 19, 1) = '-' AND substr("bank_classifications"."id", 20, 1) GLOB '[89ab]'
    AND substr("bank_classifications"."id", 24, 1) = '-'),
	CONSTRAINT "classification_hash" CHECK(typeof("bank_classifications"."request_hash") = 'text' AND length("bank_classifications"."request_hash") = 64 AND "bank_classifications"."request_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "classification_time" CHECK( (typeof("bank_classifications"."created_at") = 'integer' AND "bank_classifications"."created_at" BETWEEN 0 AND 8640000000000000)),
	CONSTRAINT "classification_kind" CHECK("bank_classifications"."kind" IN ('income','expense','refund') AND ("bank_classifications"."original_bank_id" IS NOT NULL) = ("bank_classifications"."kind" = 'refund'))
);
--> statement-breakpoint
CREATE INDEX `classification_refunds` ON `bank_classifications` (`user_id`,`original_bank_id`);--> statement-breakpoint
CREATE INDEX `classification_account` ON `bank_classifications` (`user_id`,`target_account_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `classification_once` ON `bank_classifications` (`user_id`,`bank_id`);--> statement-breakpoint
CREATE TABLE `bank_transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`account_id` text NOT NULL,
	`suspense_id` text NOT NULL,
	`bank_reference` text,
	`statement_key` text NOT NULL,
	`request_hash` text NOT NULL,
	`direction` text NOT NULL,
	`amount` integer NOT NULL,
	`unallocated` integer NOT NULL,
	`occurred_at` integer NOT NULL,
	`confirmed_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`account_id`) REFERENCES `accounts`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`suspense_id`) REFERENCES `accounts`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "bank_id" CHECK(typeof("bank_transactions"."id") = 'text'
    AND length("bank_transactions"."id") = 36 AND length(replace("bank_transactions"."id", '-', '')) = 32
    AND replace("bank_transactions"."id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("bank_transactions"."id", 9, 1) = '-' AND substr("bank_transactions"."id", 14, 2) = '-4'
    AND substr("bank_transactions"."id", 19, 1) = '-' AND substr("bank_transactions"."id", 20, 1) GLOB '[89ab]'
    AND substr("bank_transactions"."id", 24, 1) = '-'),
	CONSTRAINT "bank_statement_key" CHECK(typeof("bank_transactions"."statement_key") = 'text' AND length("bank_transactions"."statement_key") = 64 AND "bank_transactions"."statement_key" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "bank_request_hash" CHECK(typeof("bank_transactions"."request_hash") = 'text' AND length("bank_transactions"."request_hash") = 64 AND "bank_transactions"."request_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "bank_reference_hash" CHECK("bank_transactions"."bank_reference" IS NULL OR (length("bank_transactions"."bank_reference") = 64 AND "bank_transactions"."bank_reference" NOT GLOB '*[^0-9a-f]*')),
	CONSTRAINT "bank_direction" CHECK("bank_transactions"."direction" IN ('credit','debit')),
	CONSTRAINT "bank_amount" CHECK(typeof("bank_transactions"."amount") = 'integer' AND "bank_transactions"."amount" BETWEEN 1 AND 1000000000000),
	CONSTRAINT "bank_unallocated" CHECK(typeof("bank_transactions"."unallocated") = 'integer' AND "bank_transactions"."unallocated" BETWEEN 0 AND 1000000000000),
	CONSTRAINT "bank_remaining_cap" CHECK("bank_transactions"."unallocated" <= "bank_transactions"."amount"),
	CONSTRAINT "bank_occurred" CHECK( (typeof("bank_transactions"."occurred_at") = 'integer' AND "bank_transactions"."occurred_at" BETWEEN 0 AND 8640000000000000)),
	CONSTRAINT "bank_confirmed" CHECK( (typeof("bank_transactions"."confirmed_at") = 'integer' AND "bank_transactions"."confirmed_at" BETWEEN 0 AND 8640000000000000))
);
--> statement-breakpoint
CREATE INDEX `bank_suspense_idx` ON `bank_transactions` (`user_id`,`suspense_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `bank_reference_unique` ON `bank_transactions` (`user_id`,`account_id`,`bank_reference`) WHERE "bank_transactions"."bank_reference" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `bank_feed` ON `bank_transactions` (`user_id`,`occurred_at`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `bank_tenant_id` ON `bank_transactions` (`user_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `bank_statement_unique` ON `bank_transactions` (`user_id`,`account_id`,`statement_key`);--> statement-breakpoint
CREATE TABLE `bank_transfers` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`credit_id` text NOT NULL,
	`debit_id` text NOT NULL,
	`request_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`credit_id`) REFERENCES `bank_transactions`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`debit_id`) REFERENCES `bank_transactions`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "transfer_id" CHECK(typeof("bank_transfers"."id") = 'text'
    AND length("bank_transfers"."id") = 36 AND length(replace("bank_transfers"."id", '-', '')) = 32
    AND replace("bank_transfers"."id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("bank_transfers"."id", 9, 1) = '-' AND substr("bank_transfers"."id", 14, 2) = '-4'
    AND substr("bank_transfers"."id", 19, 1) = '-' AND substr("bank_transfers"."id", 20, 1) GLOB '[89ab]'
    AND substr("bank_transfers"."id", 24, 1) = '-'),
	CONSTRAINT "transfer_hash" CHECK(typeof("bank_transfers"."request_hash") = 'text' AND length("bank_transfers"."request_hash") = 64 AND "bank_transfers"."request_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "transfer_time" CHECK( (typeof("bank_transfers"."created_at") = 'integer' AND "bank_transfers"."created_at" BETWEEN 0 AND 8640000000000000))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `transfer_credit_once` ON `bank_transfers` (`user_id`,`credit_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `transfer_debit_once` ON `bank_transfers` (`user_id`,`debit_id`);--> statement-breakpoint
CREATE TABLE `journal_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`request_hash` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`purpose` text NOT NULL,
	`reverses_id` text,
	`memo` text DEFAULT '' NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`reverses_id`) REFERENCES `journal_entries`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "journal_id" CHECK(typeof("journal_entries"."id") = 'text'
    AND length("journal_entries"."id") = 36 AND length(replace("journal_entries"."id", '-', '')) = 32
    AND replace("journal_entries"."id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("journal_entries"."id", 9, 1) = '-' AND substr("journal_entries"."id", 14, 2) = '-4'
    AND substr("journal_entries"."id", 19, 1) = '-' AND substr("journal_entries"."id", 20, 1) GLOB '[89ab]'
    AND substr("journal_entries"."id", 24, 1) = '-'),
	CONSTRAINT "journal_time" CHECK( (typeof("journal_entries"."created_at") = 'integer' AND "journal_entries"."created_at" BETWEEN 0 AND 8640000000000000)),
	CONSTRAINT "journal_request_hash" CHECK(typeof("journal_entries"."request_hash") = 'text' AND length("journal_entries"."request_hash") = 64 AND "journal_entries"."request_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "journal_status" CHECK("journal_entries"."status" IN ('draft','posted')),
	CONSTRAINT "journal_purpose" CHECK("journal_entries"."purpose" IN ('manual','bank','classify','split','repayment','reversal','repayment_reversal')),
	CONSTRAINT "journal_reversal_pair" CHECK(("journal_entries"."reverses_id" IS NOT NULL) = ("journal_entries"."purpose" IN ('reversal','repayment_reversal'))),
	CONSTRAINT "journal_memo" CHECK(length("journal_entries"."memo") <= 120)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `journal_one_reversal` ON `journal_entries` (`user_id`,`reverses_id`) WHERE "journal_entries"."reverses_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `journal_feed` ON `journal_entries` (`user_id`,`created_at`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `journal_tenant_id` ON `journal_entries` (`user_id`,`id`);--> statement-breakpoint
CREATE TABLE `journal_lines` (
	`user_id` text NOT NULL,
	`journal_entry_id` text NOT NULL,
	`line_no` integer NOT NULL,
	`account_id` text NOT NULL,
	`side` text NOT NULL,
	`amount` integer NOT NULL,
	PRIMARY KEY(`user_id`, `journal_entry_id`, `line_no`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`journal_entry_id`) REFERENCES `journal_entries`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`account_id`) REFERENCES `accounts`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "journal_line_no" CHECK(typeof("journal_lines"."line_no") = 'integer' AND "journal_lines"."line_no" BETWEEN 0 AND 63),
	CONSTRAINT "journal_amount" CHECK(typeof("journal_lines"."amount") = 'integer' AND "journal_lines"."amount" BETWEEN 1 AND 1000000000000),
	CONSTRAINT "journal_side" CHECK("journal_lines"."side" IN ('debit','credit'))
);
--> statement-breakpoint
CREATE INDEX `journal_lines_account` ON `journal_lines` (`user_id`,`account_id`,`journal_entry_id`);
--> statement-breakpoint
CREATE TRIGGER accounts_identity BEFORE UPDATE OF id,user_id,kind ON accounts BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER journal_draft_only BEFORE INSERT ON journal_entries WHEN NEW.status <> 'draft' BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER journal_line_draft BEFORE INSERT ON journal_lines
   WHEN NOT EXISTS (SELECT 1 FROM journal_entries WHERE user_id=NEW.user_id AND id=NEW.journal_entry_id AND status='draft')
   BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER journal_lines_no_delete BEFORE DELETE ON journal_lines BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER journal_lines_no_update BEFORE UPDATE ON journal_lines BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER journal_entries_no_delete BEFORE DELETE ON journal_entries BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER journal_validate BEFORE UPDATE ON journal_entries BEGIN
    SELECT CASE WHEN OLD.status <> 'draft' OR NEW.status <> 'posted' OR NEW.id IS NOT OLD.id OR NEW.user_id IS NOT OLD.user_id OR NEW.created_at IS NOT OLD.created_at OR NEW.request_hash IS NOT OLD.request_hash OR NEW.purpose IS NOT OLD.purpose OR NEW.reverses_id IS NOT OLD.reverses_id OR NEW.memo IS NOT OLD.memo THEN RAISE(ABORT, 'CS_CONFLICT') END;
    SELECT CASE WHEN (SELECT COUNT(*) FROM journal_lines WHERE user_id=NEW.user_id AND journal_entry_id=NEW.id) < 2 OR (SELECT COALESCE(SUM(CASE side WHEN 'debit' THEN amount ELSE -amount END),0) FROM journal_lines WHERE user_id=NEW.user_id AND journal_entry_id=NEW.id) <> 0 THEN RAISE(ABORT, 'CS_CONFLICT') END;
    SELECT CASE WHEN NEW.purpose='manual' AND EXISTS (
      SELECT 1 FROM journal_lines l JOIN accounts a ON a.user_id=l.user_id AND a.id=l.account_id
      WHERE l.user_id=NEW.user_id AND l.journal_entry_id=NEW.id AND a.kind='suspense') THEN RAISE(ABORT, 'CS_CONFLICT') END;
    SELECT CASE WHEN NEW.reverses_id IS NOT NULL AND (
      NOT EXISTS (SELECT 1 FROM journal_entries j WHERE j.user_id=NEW.user_id AND j.id=NEW.reverses_id AND j.status='posted'
        AND j.purpose=CASE NEW.purpose WHEN 'reversal' THEN 'manual' ELSE 'repayment' END)
      OR (SELECT COUNT(*) FROM journal_lines WHERE user_id=NEW.user_id AND journal_entry_id=NEW.id) <> (SELECT COUNT(*) FROM journal_lines WHERE user_id=NEW.user_id AND journal_entry_id=NEW.reverses_id)
      OR EXISTS (SELECT 1 FROM journal_lines l WHERE l.user_id=NEW.user_id AND l.journal_entry_id=NEW.id
        AND NOT EXISTS (SELECT 1 FROM journal_lines o WHERE o.user_id=l.user_id AND o.journal_entry_id=NEW.reverses_id
          AND o.line_no=l.line_no AND o.account_id=l.account_id AND o.amount=l.amount AND o.side<>l.side))
    ) THEN RAISE(ABORT, 'CS_CONFLICT') END;
  END;
--> statement-breakpoint
CREATE TRIGGER journal_apply AFTER UPDATE OF status ON journal_entries WHEN NEW.status='posted' BEGIN
    UPDATE accounts SET balance=balance+(SELECT SUM(CASE side WHEN 'debit' THEN amount ELSE -amount END)
      FROM journal_lines WHERE user_id=NEW.user_id AND journal_entry_id=NEW.id AND account_id=accounts.id)
    WHERE user_id=NEW.user_id AND id IN (SELECT account_id FROM journal_lines WHERE user_id=NEW.user_id AND journal_entry_id=NEW.id);
    INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,CASE WHEN NEW.reverses_id IS NULL THEN 'journal.posted' ELSE 'journal.reversed' END,NEW.id,CAST(unixepoch('subsec') * 1000 AS INTEGER));
  END;
--> statement-breakpoint
CREATE TRIGGER bank_transactions_no_delete BEFORE DELETE ON bank_transactions BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER bank_classifications_no_delete BEFORE DELETE ON bank_classifications BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER bank_transfers_no_delete BEFORE DELETE ON bank_transfers BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER bank_classifications_no_update BEFORE UPDATE ON bank_classifications BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER bank_transfers_no_update BEFORE UPDATE ON bank_transfers BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER bank_identity BEFORE UPDATE ON bank_transactions
    WHEN NEW.id IS NOT OLD.id OR NEW.user_id IS NOT OLD.user_id OR NEW.account_id IS NOT OLD.account_id OR NEW.suspense_id IS NOT OLD.suspense_id OR NEW.bank_reference IS NOT OLD.bank_reference OR NEW.statement_key IS NOT OLD.statement_key OR NEW.request_hash IS NOT OLD.request_hash OR NEW.direction IS NOT OLD.direction OR NEW.amount IS NOT OLD.amount OR NEW.occurred_at IS NOT OLD.occurred_at OR NEW.confirmed_at IS NOT OLD.confirmed_at
    BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER bank_post AFTER INSERT ON bank_transactions BEGIN
    SELECT CASE WHEN NEW.unallocated<>NEW.amount OR NOT EXISTS (SELECT 1 FROM accounts WHERE user_id=NEW.user_id AND id=NEW.account_id AND kind IN ('bank','card_liability'))
      OR NOT EXISTS (SELECT 1 FROM accounts WHERE user_id=NEW.user_id AND id=NEW.suspense_id AND kind='suspense') THEN RAISE(ABORT, 'CS_CONFLICT') END;
    INSERT INTO journal_entries (id,user_id,created_at,request_hash,purpose)
 VALUES (NEW.id,NEW.user_id,NEW.confirmed_at,NEW.request_hash,'bank');
    INSERT INTO journal_lines VALUES
      (NEW.user_id,NEW.id,0,NEW.account_id,CASE NEW.direction WHEN 'credit' THEN 'debit' ELSE 'credit' END,NEW.amount),
      (NEW.user_id,NEW.id,1,NEW.suspense_id,CASE NEW.direction WHEN 'credit' THEN 'credit' ELSE 'debit' END,NEW.amount);
    UPDATE journal_entries SET status='posted' WHERE user_id=NEW.user_id AND id=NEW.id;
    INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'bank.confirmed',NEW.id,CAST(unixepoch('subsec') * 1000 AS INTEGER));
  END;
--> statement-breakpoint
CREATE TRIGGER classify_bank AFTER INSERT ON bank_classifications BEGIN
    SELECT CASE WHEN NOT EXISTS (
      SELECT 1 FROM bank_transactions b JOIN accounts a ON a.user_id=b.user_id AND a.id=NEW.target_account_id
      WHERE b.user_id=NEW.user_id AND b.id=NEW.bank_id AND b.unallocated=b.amount AND (
        (NEW.kind='income' AND b.direction='credit' AND a.kind='income') OR
        (NEW.kind='expense' AND b.direction='debit' AND a.kind='expense') OR
        (NEW.kind='refund' AND b.direction='credit' AND a.kind='expense')
      )
    ) THEN RAISE(ABORT, 'CS_CONFLICT') END;
    SELECT CASE WHEN NEW.kind='refund' AND NOT EXISTS (
      SELECT 1 FROM bank_classifications o JOIN bank_transactions original ON original.id=o.bank_id AND original.user_id=o.user_id
      WHERE o.user_id=NEW.user_id AND o.bank_id=NEW.original_bank_id AND o.kind='expense' AND o.target_account_id=NEW.target_account_id
      AND original.amount >= (SELECT COALESCE(SUM(b.amount),0) FROM bank_classifications r
        JOIN bank_transactions b ON b.id=r.bank_id AND b.user_id=r.user_id WHERE r.user_id=NEW.user_id AND r.original_bank_id=o.bank_id)
    ) THEN RAISE(ABORT, 'CS_CONFLICT') END;
    UPDATE bank_transactions SET unallocated=0 WHERE user_id=NEW.user_id AND id=NEW.bank_id AND unallocated=amount;
    SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT, 'CS_CONFLICT') END;
    INSERT INTO journal_entries (id,user_id,created_at,request_hash,purpose)
 VALUES (NEW.id,NEW.user_id,NEW.created_at,NEW.request_hash,'classify');
    INSERT INTO journal_lines
      SELECT NEW.user_id,NEW.id,0,suspense_id,CASE direction WHEN 'credit' THEN 'debit' ELSE 'credit' END,amount
      FROM bank_transactions WHERE user_id=NEW.user_id AND id=NEW.bank_id
      UNION ALL
      SELECT NEW.user_id,NEW.id,1,NEW.target_account_id,CASE direction WHEN 'credit' THEN 'credit' ELSE 'debit' END,amount
      FROM bank_transactions WHERE user_id=NEW.user_id AND id=NEW.bank_id;
    UPDATE journal_entries SET status='posted' WHERE user_id=NEW.user_id AND id=NEW.id;
    INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'bank.classified',NEW.bank_id,CAST(unixepoch('subsec') * 1000 AS INTEGER));
  END;
--> statement-breakpoint
CREATE TRIGGER pair_transfer AFTER INSERT ON bank_transfers BEGIN
    SELECT CASE WHEN NOT EXISTS (
      SELECT 1 FROM bank_transactions c JOIN bank_transactions d ON d.user_id=c.user_id AND d.id=NEW.debit_id
      WHERE c.user_id=NEW.user_id AND c.id=NEW.credit_id AND c.direction='credit' AND d.direction='debit'
      AND c.suspense_id=d.suspense_id AND c.account_id<>d.account_id AND c.amount=d.amount
      AND c.unallocated=c.amount AND d.unallocated=d.amount
    ) THEN RAISE(ABORT, 'CS_CONFLICT') END;
    UPDATE bank_transactions SET unallocated=0 WHERE user_id=NEW.user_id AND id IN (NEW.credit_id,NEW.debit_id) AND unallocated=amount;
    SELECT CASE WHEN changes()<>2 THEN RAISE(ABORT, 'CS_CONFLICT') END;
    INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'bank.classified',NEW.credit_id,CAST(unixepoch('subsec') * 1000 AS INTEGER));
    INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'bank.classified',NEW.debit_id,CAST(unixepoch('subsec') * 1000 AS INTEGER));
  END;
