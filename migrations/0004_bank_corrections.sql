CREATE TABLE `bank_chargebacks` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`credit_id` text NOT NULL,
	`debit_id` text NOT NULL,
	`request_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`credit_id`) REFERENCES `bank_transactions`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`debit_id`) REFERENCES `bank_transactions`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "chargeback_id" CHECK(typeof("bank_chargebacks"."id") = 'text'
    AND length("bank_chargebacks"."id") = 36 AND length(replace("bank_chargebacks"."id", '-', '')) = 32
    AND replace("bank_chargebacks"."id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("bank_chargebacks"."id", 9, 1) = '-' AND substr("bank_chargebacks"."id", 14, 2) = '-4'
    AND substr("bank_chargebacks"."id", 19, 1) = '-' AND substr("bank_chargebacks"."id", 20, 1) GLOB '[89ab]'
    AND substr("bank_chargebacks"."id", 24, 1) = '-'),
	CONSTRAINT "chargeback_hash" CHECK(typeof("bank_chargebacks"."request_hash") = 'text' AND length("bank_chargebacks"."request_hash") = 64 AND "bank_chargebacks"."request_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "chargeback_time" CHECK( (typeof("bank_chargebacks"."created_at") = 'integer' AND "bank_chargebacks"."created_at" BETWEEN 0 AND 8640000000000000))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `chargeback_credit_once` ON `bank_chargebacks` (`user_id`,`credit_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `chargeback_debit_once` ON `bank_chargebacks` (`user_id`,`debit_id`);--> statement-breakpoint
CREATE TABLE `bank_classification_reversals` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`classification_id` text NOT NULL,
	`request_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`user_id`,`classification_id`) REFERENCES `bank_classifications`(`user_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "classification_reversal_id" CHECK(typeof("bank_classification_reversals"."id") = 'text'
    AND length("bank_classification_reversals"."id") = 36 AND length(replace("bank_classification_reversals"."id", '-', '')) = 32
    AND replace("bank_classification_reversals"."id", '-', '') NOT GLOB '*[^0-9a-f]*'
    AND substr("bank_classification_reversals"."id", 9, 1) = '-' AND substr("bank_classification_reversals"."id", 14, 2) = '-4'
    AND substr("bank_classification_reversals"."id", 19, 1) = '-' AND substr("bank_classification_reversals"."id", 20, 1) GLOB '[89ab]'
    AND substr("bank_classification_reversals"."id", 24, 1) = '-'),
	CONSTRAINT "classification_reversal_hash" CHECK(typeof("bank_classification_reversals"."request_hash") = 'text' AND length("bank_classification_reversals"."request_hash") = 64 AND "bank_classification_reversals"."request_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "classification_reversal_at" CHECK( (typeof("bank_classification_reversals"."created_at") = 'integer' AND "bank_classification_reversals"."created_at" BETWEEN 0 AND 8640000000000000))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `classification_reversal_once` ON `bank_classification_reversals` (`user_id`,`classification_id`);--> statement-breakpoint
DROP INDEX `classification_once`;--> statement-breakpoint
CREATE INDEX `classification_by_bank` ON `bank_classifications` (`user_id`,`bank_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `classification_tenant_id` ON `bank_classifications` (`user_id`,`id`);
--> statement-breakpoint
CREATE VIEW active_bank_classifications AS SELECT c.* FROM bank_classifications c
  WHERE NOT EXISTS (SELECT 1 FROM bank_classification_reversals r WHERE r.user_id=c.user_id AND r.classification_id=c.id);
--> statement-breakpoint
CREATE TRIGGER bank_classification_reversals_no_update
  BEFORE UPDATE ON bank_classification_reversals BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER bank_classification_reversals_no_delete
  BEFORE DELETE ON bank_classification_reversals BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER bank_chargebacks_no_update
  BEFORE UPDATE ON bank_chargebacks BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER bank_chargebacks_no_delete
  BEFORE DELETE ON bank_chargebacks BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER audit_no_replace BEFORE INSERT ON audit_logs
    WHEN EXISTS (SELECT 1 FROM audit_logs WHERE id=NEW.id) BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER sessions_revoke_only BEFORE UPDATE ON sessions
    WHEN NEW.id IS NOT OLD.id OR NEW.user_id IS NOT OLD.user_id OR NEW.token_hash IS NOT OLD.token_hash
      OR NEW.created_at IS NOT OLD.created_at OR NEW.expires_at IS NOT OLD.expires_at
      OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NOT OLD.revoked_at)
    BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
CREATE TRIGGER credentials_revoke_only BEFORE UPDATE ON api_credentials
    WHEN NEW.id IS NOT OLD.id OR NEW.user_id IS NOT OLD.user_id OR NEW.token_hash IS NOT OLD.token_hash
      OR NEW.created_at IS NOT OLD.created_at OR NEW.expires_at IS NOT OLD.expires_at OR NEW.scope IS NOT OLD.scope
      OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NOT OLD.revoked_at)
    BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
DROP TRIGGER classify_bank;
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
      SELECT 1 FROM active_bank_classifications o JOIN bank_transactions original ON original.id=o.bank_id AND original.user_id=o.user_id
      WHERE o.user_id=NEW.user_id AND o.bank_id=NEW.original_bank_id AND o.kind='expense' AND o.target_account_id=NEW.target_account_id
      AND original.amount >= (SELECT COALESCE(SUM(b.amount),0) FROM active_bank_classifications r
        JOIN bank_transactions b ON b.id=r.bank_id AND b.user_id=r.user_id WHERE r.user_id=NEW.user_id AND r.original_bank_id=o.bank_id)
    ) THEN RAISE(ABORT, 'CS_CONFLICT') END;
    SELECT CASE WHEN EXISTS (SELECT 1 FROM active_bank_classifications
      WHERE user_id=NEW.user_id AND bank_id=NEW.bank_id AND id<>NEW.id) THEN RAISE(ABORT, 'CS_CONFLICT') END;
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
DROP TRIGGER bank_available_update;
--> statement-breakpoint
CREATE TRIGGER bank_available_update BEFORE UPDATE OF unallocated ON bank_transactions
    WHEN NEW.unallocated <> CASE WHEN
      EXISTS (SELECT 1 FROM active_bank_classifications WHERE user_id=NEW.user_id AND bank_id=NEW.id)
      OR EXISTS (SELECT 1 FROM bank_transfers WHERE user_id=NEW.user_id AND (credit_id=NEW.id OR debit_id=NEW.id))
      OR EXISTS (SELECT 1 FROM bank_chargebacks WHERE user_id=NEW.user_id AND (credit_id=NEW.id OR debit_id=NEW.id))
    THEN 0 ELSE NEW.amount-(SELECT COALESCE(SUM(m.amount),0) FROM payment_matches m
  WHERE m.user_id=NEW.user_id AND m.bank_id=NEW.id AND NOT EXISTS (
    SELECT 1 FROM payment_match_reversals r WHERE r.user_id=m.user_id AND r.match_id=m.id)) END
    BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
DROP TRIGGER split_finalize;
--> statement-breakpoint
CREATE TRIGGER split_finalize BEFORE UPDATE ON split_expenses BEGIN
    SELECT CASE WHEN OLD.status<>'draft' OR NEW.status<>'finalized' OR NEW.id IS NOT OLD.id OR NEW.user_id IS NOT OLD.user_id OR NEW.bank_id IS NOT OLD.bank_id OR NEW.receivable_id IS NOT OLD.receivable_id OR NEW.total IS NOT OLD.total OR NEW.owner_share IS NOT OLD.owner_share OR NEW.request_hash IS NOT OLD.request_hash OR NEW.created_at IS NOT OLD.created_at THEN RAISE(ABORT, 'CS_CONFLICT') END;
    SELECT CASE WHEN NEW.total <> NEW.owner_share+(SELECT COALESCE(SUM(share),0) FROM expense_participants WHERE user_id=NEW.user_id AND expense_id=NEW.id) THEN RAISE(ABORT, 'CS_CONFLICT') END;
    SELECT CASE WHEN NOT EXISTS (
      SELECT 1 FROM active_bank_classifications c
      JOIN bank_transactions b ON b.user_id=c.user_id AND b.id=c.bank_id
      JOIN accounts a ON a.user_id=c.user_id AND a.id=NEW.receivable_id
      WHERE c.user_id=NEW.user_id AND c.bank_id=NEW.bank_id AND c.kind='expense'
        AND b.amount=NEW.total AND a.kind='receivable'
    ) OR (SELECT COALESCE(SUM(r.amount),0) FROM active_bank_classifications c
  JOIN bank_transactions r ON r.user_id=c.user_id AND r.id=c.bank_id
  WHERE c.user_id=NEW.user_id AND c.original_bank_id=NEW.bank_id)>NEW.owner_share THEN RAISE(ABORT, 'CS_CONFLICT') END;
  END;
--> statement-breakpoint
DROP TRIGGER split_post;
--> statement-breakpoint
CREATE TRIGGER split_post AFTER UPDATE OF status ON split_expenses WHEN NEW.status='finalized' BEGIN
    
 INSERT INTO journal_entries (id,user_id,created_at,request_hash,purpose,reverses_id)
 VALUES (NEW.id,NEW.user_id,NEW.created_at,NEW.request_hash,'split',NULL);
    INSERT INTO journal_lines VALUES (NEW.user_id,NEW.id,0,NEW.receivable_id,'debit',NEW.total-NEW.owner_share);
    INSERT INTO journal_lines SELECT NEW.user_id,NEW.id,1,target_account_id,'credit',NEW.total-NEW.owner_share
      FROM active_bank_classifications WHERE user_id=NEW.user_id AND bank_id=NEW.bank_id;
    UPDATE journal_entries SET status='posted' WHERE user_id=NEW.user_id AND id=NEW.id;
    INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'split.finalized',NEW.id,CAST(unixepoch('subsec') * 1000 AS INTEGER));
  END;
--> statement-breakpoint
DROP TRIGGER refund_respects_split;
--> statement-breakpoint
CREATE TRIGGER refund_respects_split BEFORE INSERT ON bank_classifications
    WHEN NEW.kind='refund' AND EXISTS (SELECT 1 FROM split_expenses s JOIN bank_transactions r
      ON r.user_id=s.user_id AND r.id=NEW.bank_id
      WHERE s.user_id=NEW.user_id AND s.bank_id=NEW.original_bank_id AND s.status='finalized'
        AND s.owner_share < (SELECT COALESCE(SUM(r.amount),0) FROM active_bank_classifications c
  JOIN bank_transactions r ON r.user_id=c.user_id AND r.id=c.bank_id
  WHERE c.user_id=NEW.user_id AND c.original_bank_id=NEW.original_bank_id)+r.amount)
    BEGIN SELECT RAISE(ABORT, 'CS_CONFLICT'); END;
--> statement-breakpoint
DROP TRIGGER journal_validate;
--> statement-breakpoint
CREATE TRIGGER journal_validate BEFORE UPDATE ON journal_entries BEGIN
    SELECT CASE WHEN OLD.status <> 'draft' OR NEW.status <> 'posted' OR NEW.id IS NOT OLD.id OR NEW.user_id IS NOT OLD.user_id OR NEW.created_at IS NOT OLD.created_at OR NEW.request_hash IS NOT OLD.request_hash OR NEW.purpose IS NOT OLD.purpose OR NEW.reverses_id IS NOT OLD.reverses_id OR NEW.memo IS NOT OLD.memo THEN RAISE(ABORT, 'CS_CONFLICT') END;
    SELECT CASE WHEN (SELECT COUNT(*) FROM journal_lines WHERE user_id=NEW.user_id AND journal_entry_id=NEW.id) < 2 OR (SELECT COALESCE(SUM(CASE side WHEN 'debit' THEN amount ELSE -amount END),0) FROM journal_lines WHERE user_id=NEW.user_id AND journal_entry_id=NEW.id) <> 0 THEN RAISE(ABORT, 'CS_CONFLICT') END;
    SELECT CASE WHEN NEW.purpose='manual' AND EXISTS (
      SELECT 1 FROM journal_lines l JOIN accounts a ON a.user_id=l.user_id AND a.id=l.account_id
      WHERE l.user_id=NEW.user_id AND l.journal_entry_id=NEW.id AND a.kind='suspense') THEN RAISE(ABORT, 'CS_CONFLICT') END;
    SELECT CASE WHEN NEW.reverses_id IS NOT NULL AND (
      NOT EXISTS (SELECT 1 FROM journal_entries j WHERE j.user_id=NEW.user_id AND j.id=NEW.reverses_id AND j.status='posted'
        AND ((NEW.purpose='reversal' AND (j.purpose='manual' OR (j.purpose='classify' AND EXISTS (
      SELECT 1 FROM bank_classification_reversals r
      WHERE r.user_id=NEW.user_id AND r.id=NEW.id AND r.classification_id=j.id
    )))) OR (NEW.purpose='repayment_reversal' AND j.purpose='repayment')))
      OR (SELECT COUNT(*) FROM journal_lines WHERE user_id=NEW.user_id AND journal_entry_id=NEW.id) <> (SELECT COUNT(*) FROM journal_lines WHERE user_id=NEW.user_id AND journal_entry_id=NEW.reverses_id)
      OR EXISTS (SELECT 1 FROM journal_lines l WHERE l.user_id=NEW.user_id AND l.journal_entry_id=NEW.id
        AND NOT EXISTS (SELECT 1 FROM journal_lines o WHERE o.user_id=l.user_id AND o.journal_entry_id=NEW.reverses_id
          AND o.line_no=l.line_no AND o.account_id=l.account_id AND o.amount=l.amount AND o.side<>l.side))
    ) THEN RAISE(ABORT, 'CS_CONFLICT') END;
  END;
--> statement-breakpoint
CREATE TRIGGER classification_undo AFTER INSERT ON bank_classification_reversals BEGIN
    SELECT CASE WHEN EXISTS (SELECT 1 FROM bank_classifications c WHERE c.user_id=NEW.user_id
      AND c.id=NEW.classification_id AND c.kind='expense' AND (
        EXISTS (SELECT 1 FROM active_bank_classifications r WHERE r.user_id=c.user_id AND r.original_bank_id=c.bank_id) OR
        EXISTS (SELECT 1 FROM split_expenses s WHERE s.user_id=c.user_id AND s.bank_id=c.bank_id AND s.status='finalized')
      )) THEN RAISE(ABORT, 'CS_CONFLICT') END;
    UPDATE bank_transactions SET unallocated=amount WHERE user_id=NEW.user_id AND unallocated=0
      AND id=(SELECT bank_id FROM bank_classifications WHERE user_id=NEW.user_id AND id=NEW.classification_id);
    SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT, 'CS_CONFLICT') END;
    INSERT INTO journal_entries (id,user_id,created_at,request_hash,purpose,reverses_id)
      VALUES (NEW.id,NEW.user_id,NEW.created_at,NEW.request_hash,'reversal',NEW.classification_id);
    INSERT INTO journal_lines SELECT NEW.user_id,NEW.id,line_no,account_id,
      CASE side WHEN 'debit' THEN 'credit' ELSE 'debit' END,amount
      FROM journal_lines WHERE user_id=NEW.user_id AND journal_entry_id=NEW.classification_id;
    UPDATE journal_entries SET status='posted' WHERE user_id=NEW.user_id AND id=NEW.id;
  END;
--> statement-breakpoint
CREATE TRIGGER chargeback_pair AFTER INSERT ON bank_chargebacks BEGIN
    SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM bank_transactions c JOIN bank_transactions d
      ON d.user_id=c.user_id AND d.id=NEW.debit_id WHERE c.user_id=NEW.user_id AND c.id=NEW.credit_id
      AND c.direction='credit' AND d.direction='debit' AND c.account_id=d.account_id AND c.suspense_id=d.suspense_id
      AND c.amount=d.amount AND c.unallocated=c.amount AND d.unallocated=d.amount AND d.occurred_at>=c.occurred_at
    ) THEN RAISE(ABORT,'CS_CONFLICT') END;
    UPDATE bank_transactions SET unallocated=0 WHERE user_id=NEW.user_id AND id IN (NEW.credit_id,NEW.debit_id)
      AND unallocated=amount;
    SELECT CASE WHEN changes()<>2 THEN RAISE(ABORT,'CS_CONFLICT') END;
    INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'bank.classified',NEW.credit_id,CAST(unixepoch('subsec') * 1000 AS INTEGER));
    INSERT INTO audit_logs (id,user_id,action,subject_id,created_at) VALUES ((lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-8' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))),NEW.user_id,'bank.classified',NEW.debit_id,CAST(unixepoch('subsec') * 1000 AS INTEGER));
  END;
