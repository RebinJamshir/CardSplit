import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, primaryKey, sqliteTable, text, unique, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { hexCheck, intCheck, moneyCheck, timeCheck, uuidCheck } from './schema-constraints';
import { MAX_BALANCE, MAX_LINES } from './invariants';

const id = () => text('id').notNull().primaryKey();
const owner = () => text('user_id').notNull().references(() => users.id, { onDelete: 'restrict' });
const created = () => integer('created_at').notNull();

export const users = sqliteTable('users', {
  id: id(), googleSubject: text('google_subject').notNull().unique(),
  ownerSlot: integer('owner_slot').notNull().default(1).unique(), createdAt: created(),
}, (t) => [
  uuidCheck('users_id', t.id), check('users_slot', sql`${t.ownerSlot} = 1`),
  timeCheck('users_created', t.createdAt),
]);

export const oauthStates = sqliteTable('oauth_states', {
  stateHash: text('state_hash').notNull().primaryKey(), nonceHash: text('nonce_hash').notNull(),
  expiresAt: integer('expires_at').notNull(),
}, (t) => [hexCheck('oauth_state_hash', t.stateHash), hexCheck('oauth_nonce_hash', t.nonceHash),
  timeCheck('oauth_expires', t.expiresAt), index('oauth_expiry_idx').on(t.expiresAt)]);

export const sessions = sqliteTable('sessions', {
  id: id(), userId: owner(), tokenHash: text('token_hash').notNull().unique(),
  createdAt: created(), expiresAt: integer('expires_at').notNull(), revokedAt: integer('revoked_at'),
}, (t) => [uuidCheck('sessions_id', t.id), hexCheck('session_hash', t.tokenHash),
  timeCheck('sessions_created', t.createdAt), timeCheck('sessions_expiry', t.expiresAt),
  timeCheck('sessions_revoked', t.revokedAt, true), check('sessions_order', sql`${t.expiresAt} > ${t.createdAt} AND (${t.revokedAt} IS NULL OR ${t.revokedAt} >= ${t.createdAt})`),
  index('sessions_owner').on(t.userId, t.revokedAt), index('sessions_expiry_idx').on(t.expiresAt)]);

export const apiCredentials = sqliteTable('api_credentials', {
  id: id(), userId: owner(), tokenHash: text('token_hash').notNull().unique(),
  scope: text('scope', { enum: ['ingest'] }).notNull().default('ingest'),
  createdAt: created(), expiresAt: integer('expires_at').notNull(), revokedAt: integer('revoked_at'),
  lastUsedAt: integer('last_used_at'),
}, (t) => [uuidCheck('credential_id', t.id), hexCheck('credential_hash', t.tokenHash),
  check('credential_scope', sql`${t.scope} = 'ingest'`),
  timeCheck('credential_created', t.createdAt), timeCheck('credential_expires', t.expiresAt),
  timeCheck('credential_revoked', t.revokedAt, true),
  timeCheck('credential_last_used', t.lastUsedAt, true),
  check('credential_order', sql`${t.expiresAt} > ${t.createdAt} AND (${t.revokedAt} IS NULL OR ${t.revokedAt} >= ${t.createdAt})`),
  unique('credentials_tenant_id').on(t.userId, t.id)]);

export const auditLogs = sqliteTable('audit_logs', {
  id: id(), userId: owner(), action: text('action').notNull(), subjectId: text('subject_id').notNull(),
  createdAt: created(),
}, (t) => [uuidCheck('audit_id', t.id), uuidCheck('audit_subject', t.subjectId),
  check('audit_action', sql`${t.action} IN ('owner.created','session.created','session.revoked','credential.created','credential.revoked','account.created','card.created','journal.posted','journal.reversed','bank.confirmed','bank.classified','split.finalized','request.created','request.cancelled','token.created','token.revoked','claim.created','match.created','match.reversed')`),
  timeCheck('audit_created', t.createdAt), index('audit_owner_time').on(t.userId, t.createdAt)]);

export const accounts = sqliteTable('accounts', {
  id: id(), userId: owner(),
  kind: text('kind', { enum: ['bank', 'cash', 'card_liability', 'income', 'expense', 'equity', 'suspense', 'receivable'] }).notNull(),
  name: text('name').notNull(), createdAt: created(),
  balance: integer('balance').notNull().default(0),
}, (t) => [
  uuidCheck('account_id', t.id), timeCheck('account_created', t.createdAt), unique('accounts_tenant_id').on(t.userId, t.id),
  check('account_kind', sql`${t.kind} IN ('bank','cash','card_liability','income','expense','equity','suspense','receivable')`),
  check('account_name', sql`length(${t.name}) BETWEEN 1 AND 60`),
  intCheck('account_balance', t.balance, -MAX_BALANCE, MAX_BALANCE),
  uniqueIndex('account_suspense_one').on(t.userId).where(sql`${t.kind} = 'suspense'`),
]);

export const cards = sqliteTable('cards', {
  id: id(), userId: owner(), accountId: text('account_id').notNull(), last4: text('last4').notNull(), createdAt: created(),
}, (t) => [
  uuidCheck('card_id', t.id), timeCheck('card_created', t.createdAt),
  check('card_last4', sql`length(${t.last4}) = 4 AND ${t.last4} NOT GLOB '*[^0-9]*'`),
  foreignKey({ columns: [t.userId, t.accountId], foreignColumns: [accounts.userId, accounts.id] }).onDelete('restrict'),
  index('cards_parent').on(t.userId, t.accountId),
]);

export const journalEntries = sqliteTable('journal_entries', {
  id: id(), userId: owner(), createdAt: created(),
  requestHash: text('request_hash').notNull(),
  status: text('status', { enum: ['draft','posted'] }).notNull().default('draft'),
  purpose: text('purpose', { enum: ['manual','bank','classify','split','repayment','reversal','repayment_reversal'] }).notNull(),
  reversesId: text('reverses_id'),
  memo: text('memo').notNull().default(''),
}, (t) => [
  uuidCheck('journal_id', t.id), timeCheck('journal_time', t.createdAt), hexCheck('journal_request_hash', t.requestHash),
  unique('journal_tenant_id').on(t.userId, t.id),
  foreignKey({ columns: [t.userId, t.reversesId], foreignColumns: [t.userId, t.id] }).onDelete('restrict'),
  uniqueIndex('journal_one_reversal').on(t.userId, t.reversesId).where(sql`${t.reversesId} IS NOT NULL`),
  index('journal_feed').on(t.userId, t.createdAt, t.id),
  check('journal_status', sql`${t.status} IN ('draft','posted')`),
  check('journal_purpose', sql`${t.purpose} IN ('manual','bank','classify','split','repayment','reversal','repayment_reversal')`),
  check('journal_reversal_pair', sql`(${t.reversesId} IS NOT NULL) = (${t.purpose} IN ('reversal','repayment_reversal'))`),
  check('journal_memo', sql`length(${t.memo}) <= 120`),
]);

export const journalLines = sqliteTable('journal_lines', {
  userId: owner(), journalEntryId: text('journal_entry_id').notNull(),
  lineNo: integer('line_no').notNull(), accountId: text('account_id').notNull(),
  side: text('side', { enum: ['debit','credit'] }).notNull(), amount: integer('amount').notNull(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.journalEntryId, t.lineNo] }),
  foreignKey({ columns: [t.userId, t.journalEntryId], foreignColumns: [journalEntries.userId, journalEntries.id] }).onDelete('restrict'),
  foreignKey({ columns: [t.userId, t.accountId], foreignColumns: [accounts.userId, accounts.id] }).onDelete('restrict'),
  index('journal_lines_account').on(t.userId, t.accountId, t.journalEntryId),
  intCheck('journal_line_no', t.lineNo, 0, MAX_LINES - 1), moneyCheck('journal_amount', t.amount),
  check('journal_side', sql`${t.side} IN ('debit','credit')`),
]);

export const bankTransactions = sqliteTable('bank_transactions', {
  id: id(), userId: owner(), accountId: text('account_id').notNull(), suspenseId: text('suspense_id').notNull(),
  bankReference: text('bank_reference'), statementKey: text('statement_key').notNull(), requestHash: text('request_hash').notNull(),
  direction: text('direction', { enum: ['credit','debit'] }).notNull(),
  amount: integer('amount').notNull(), unallocated: integer('unallocated').notNull(),
  occurredAt: integer('occurred_at').notNull(), confirmedAt: integer('confirmed_at').notNull(),
}, (t) => [
  uuidCheck('bank_id', t.id), hexCheck('bank_statement_key', t.statementKey), hexCheck('bank_request_hash', t.requestHash),
  check('bank_reference_hash', sql`${t.bankReference} IS NULL OR (length(${t.bankReference}) = 64 AND ${t.bankReference} NOT GLOB '*[^0-9a-f]*')`),
  foreignKey({ columns: [t.userId, t.accountId], foreignColumns: [accounts.userId, accounts.id] }).onDelete('restrict'),
  foreignKey({ columns: [t.userId, t.suspenseId], foreignColumns: [accounts.userId, accounts.id] }).onDelete('restrict'),
  index('bank_suspense_idx').on(t.userId, t.suspenseId),
  unique('bank_tenant_id').on(t.userId, t.id), unique('bank_statement_unique').on(t.userId, t.accountId, t.statementKey),
  uniqueIndex('bank_reference_unique').on(t.userId, t.accountId, t.bankReference).where(sql`${t.bankReference} IS NOT NULL`),
  check('bank_direction', sql`${t.direction} IN ('credit','debit')`),
  moneyCheck('bank_amount', t.amount), moneyCheck('bank_unallocated', t.unallocated, 0),
  check('bank_remaining_cap', sql`${t.unallocated} <= ${t.amount}`),
  timeCheck('bank_occurred', t.occurredAt), timeCheck('bank_confirmed', t.confirmedAt),
  index('bank_feed').on(t.userId, t.occurredAt, t.id),
]);

export const bankClassifications = sqliteTable('bank_classifications', {
  id: id(), userId: owner(), bankId: text('bank_id').notNull(), targetAccountId: text('target_account_id').notNull(),
  originalBankId: text('original_bank_id'), requestHash: text('request_hash').notNull(), createdAt: created(),
  kind: text('kind', { enum: ['income','expense','refund'] }).notNull(),
}, (t) => [
  uuidCheck('classification_id', t.id), hexCheck('classification_hash', t.requestHash), timeCheck('classification_time', t.createdAt),
  check('classification_kind', sql`${t.kind} IN ('income','expense','refund') AND (${t.originalBankId} IS NOT NULL) = (${t.kind} = 'refund')`),
  index('classification_by_bank').on(t.userId, t.bankId), unique('classification_tenant_id').on(t.userId, t.id),
  foreignKey({ columns: [t.userId, t.bankId], foreignColumns: [bankTransactions.userId, bankTransactions.id] }).onDelete('restrict'),
  foreignKey({ columns: [t.userId, t.originalBankId], foreignColumns: [bankTransactions.userId, bankTransactions.id] }).onDelete('restrict'),
  foreignKey({ columns: [t.userId, t.targetAccountId], foreignColumns: [accounts.userId, accounts.id] }).onDelete('restrict'),
  index('classification_refunds').on(t.userId, t.originalBankId), index('classification_account').on(t.userId, t.targetAccountId),
]);

export const bankTransfers = sqliteTable('bank_transfers', {
  id: id(), userId: owner(), creditId: text('credit_id').notNull(), debitId: text('debit_id').notNull(),
  requestHash: text('request_hash').notNull(), createdAt: created(),
}, (t) => [
  uuidCheck('transfer_id', t.id), hexCheck('transfer_hash', t.requestHash), timeCheck('transfer_time', t.createdAt),
  unique('transfer_credit_once').on(t.userId, t.creditId), unique('transfer_debit_once').on(t.userId, t.debitId),
  foreignKey({ columns: [t.userId, t.creditId], foreignColumns: [bankTransactions.userId, bankTransactions.id] }).onDelete('restrict'),
  foreignKey({ columns: [t.userId, t.debitId], foreignColumns: [bankTransactions.userId, bankTransactions.id] }).onDelete('restrict'),
]);

export const incomingEvents = sqliteTable('incoming_events', {
  id: id(), userId: owner(), credentialId: text('credential_id').notNull(),
  contentHash: text('content_hash').notNull(), createdAt: created(),
  channel: text('channel', { enum: ['sms','email'] }).notNull(),
  status: text('status', { enum: ['queued','candidate','unrecognized'] }).notNull().default('queued'),
  direction: text('direction', { enum: ['credit','debit'] }), amount: integer('amount'),
  last4: text('last4'), referenceHash: text('reference_hash'),
}, (t) => [
  uuidCheck('event_id', t.id), hexCheck('event_hash', t.contentHash), timeCheck('event_time', t.createdAt),
  unique('event_dedup').on(t.userId, t.contentHash), unique('event_tenant_id').on(t.userId, t.id),
  foreignKey({ columns: [t.userId, t.credentialId], foreignColumns: [apiCredentials.userId, apiCredentials.id] }).onDelete('restrict'),
  index('events_credential').on(t.userId, t.credentialId), index('events_queue').on(t.userId, t.status, t.createdAt, t.id),
  check('event_channel', sql`${t.channel} IN ('sms','email')`),
  check('event_status', sql`${t.status} IN ('queued','candidate','unrecognized')`),
  check('event_projection', sql`(${t.direction} IS NULL AND ${t.amount} IS NULL AND ${t.last4} IS NULL AND ${t.referenceHash} IS NULL)
    OR (${t.direction} IS NOT NULL AND ${t.amount} IS NOT NULL AND ${t.last4} IS NOT NULL
      AND ${t.direction} IN ('credit','debit') AND typeof(${t.amount})='integer' AND ${t.amount} BETWEEN 1 AND 1000000000000
      AND length(${t.last4})=4 AND ${t.last4} NOT GLOB '*[^0-9]*'
      AND (${t.referenceHash} IS NULL OR (length(${t.referenceHash})=64 AND ${t.referenceHash} NOT GLOB '*[^0-9a-f]*')))`),
  check('event_status_projection', sql`${t.status}='queued' OR (${t.status}='candidate')=(${t.amount} IS NOT NULL)`),
]);

export const bankEventLinks = sqliteTable('bank_event_links', {
  userId: owner(), bankId: text('bank_id').notNull(), eventId: text('event_id').notNull(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.bankId] }), unique('bank_event_unique').on(t.userId, t.eventId),
  foreignKey({ columns: [t.userId, t.bankId], foreignColumns: [bankTransactions.userId, bankTransactions.id] }).onDelete('restrict'),
  foreignKey({ columns: [t.userId, t.eventId], foreignColumns: [incomingEvents.userId, incomingEvents.id] }).onDelete('restrict'),
]);

export const splitExpenses = sqliteTable('split_expenses', {
  id: id(), userId: owner(), bankId: text('bank_id').notNull(), receivableId: text('receivable_id').notNull(),
  total: integer('total').notNull(), ownerShare: integer('owner_share').notNull(),
  status: text('status', { enum: ['draft','finalized'] }).notNull().default('draft'),
  requestHash: text('request_hash').notNull(), createdAt: created(),
}, (t) => [
  uuidCheck('split_id', t.id), hexCheck('split_hash', t.requestHash), timeCheck('split_time', t.createdAt),
  moneyCheck('split_total', t.total), moneyCheck('split_share', t.ownerShare, 0),
  check('split_status', sql`${t.status} IN ('draft','finalized') AND ${t.ownerShare}<${t.total}`),
  unique('split_tenant_id').on(t.userId, t.id), unique('split_bank_once').on(t.userId, t.bankId),
  foreignKey({ columns: [t.userId, t.bankId], foreignColumns: [bankTransactions.userId, bankTransactions.id] }).onDelete('restrict'),
  foreignKey({ columns: [t.userId, t.receivableId], foreignColumns: [accounts.userId, accounts.id] }).onDelete('restrict'),
  index('split_receivable').on(t.userId, t.receivableId),
]);

export const expenseParticipants = sqliteTable('expense_participants', {
  id: id(), userId: owner(), expenseId: text('expense_id').notNull(),
  position: integer('position').notNull(), name: text('name').notNull(), share: integer('share').notNull(),
}, (t) => [
  uuidCheck('participant_id', t.id), moneyCheck('participant_share', t.share),
  intCheck('participant_position', t.position, 0, 29),
  check('participant_name', sql`length(${t.name}) BETWEEN 1 AND 60`),
  unique('participant_tenant_id').on(t.userId, t.id), unique('participant_position_once').on(t.userId, t.expenseId, t.position),
  foreignKey({ columns: [t.userId, t.expenseId], foreignColumns: [splitExpenses.userId, splitExpenses.id] }).onDelete('restrict'),
]);

export const paymentRequests = sqliteTable('payment_requests', {
  id: id(), userId: owner(), participantId: text('participant_id'), creditAccountId: text('credit_account_id').notNull(),
  requestedAmount: integer('requested_amount').notNull(), remaining: integer('remaining').notNull(),
  lifecycle: text('lifecycle', { enum: ['open','cancelled'] }).notNull().default('open'),
  payeeName: text('payee_name').notNull(), description: text('description').notNull(),
  referenceCode: text('reference_code').notNull().unique(), requestHash: text('request_hash').notNull(), createdAt: created(),
}, (t) => [
  uuidCheck('request_id', t.id), hexCheck('request_hash', t.requestHash), timeCheck('request_time', t.createdAt),
  unique('request_tenant_id').on(t.userId, t.id),
  uniqueIndex('request_participant_once').on(t.userId, t.participantId).where(sql`${t.participantId} IS NOT NULL`),
  foreignKey({ columns: [t.userId, t.participantId], foreignColumns: [expenseParticipants.userId, expenseParticipants.id] }).onDelete('restrict'),
  foreignKey({ columns: [t.userId, t.creditAccountId], foreignColumns: [accounts.userId, accounts.id] }).onDelete('restrict'),
  index('request_account').on(t.userId, t.creditAccountId),
  moneyCheck('request_amount', t.requestedAmount), moneyCheck('request_remaining', t.remaining, 0),
  check('request_state', sql`${t.lifecycle} IN ('open','cancelled') AND ${t.remaining}<=${t.requestedAmount}`),
  check('request_public_text', sql`length(${t.payeeName}) BETWEEN 1 AND 60 AND length(${t.description}) BETWEEN 1 AND 120`),
  check('request_reference', sql`length(${t.referenceCode})=16 AND ${t.referenceCode} NOT GLOB '*[^0-9a-f]*'`),
]);

export const paymentTokens = sqliteTable('payment_tokens', {
  id: id(), userId: owner(), requestId: text('request_id').notNull(),
  tokenHash: text('token_hash').notNull().unique(), createdAt: created(),
  expiresAt: integer('expires_at'), revokedAt: integer('revoked_at'),
}, (t) => [
  uuidCheck('token_id', t.id), hexCheck('token_hash', t.tokenHash), timeCheck('token_time', t.createdAt),
  timeCheck('token_expires', t.expiresAt, true), timeCheck('token_revoked', t.revokedAt, true),
  check('token_order', sql`(${t.expiresAt} IS NULL OR ${t.expiresAt}>${t.createdAt}) AND
    (${t.revokedAt} IS NULL OR ${t.revokedAt}>=${t.createdAt})`),
  unique('token_tenant_parent').on(t.userId, t.requestId, t.id),
  foreignKey({ columns: [t.userId, t.requestId], foreignColumns: [paymentRequests.userId, paymentRequests.id] }).onDelete('restrict'),
]);

export const paymentClaims = sqliteTable('payment_claims', {
  id: id(), userId: owner(), requestId: text('request_id').notNull(), tokenId: text('token_id').notNull(),
  referenceHash: text('reference_hash').notNull(), createdAt: created(),
}, (t) => [
  uuidCheck('claim_id', t.id), hexCheck('claim_hash', t.referenceHash), timeCheck('claim_time', t.createdAt),
  unique('claim_dedup').on(t.userId, t.requestId, t.referenceHash), unique('claim_tenant_parent').on(t.userId, t.requestId, t.id),
  foreignKey({ columns: [t.userId, t.requestId, t.tokenId], foreignColumns: [paymentTokens.userId, paymentTokens.requestId, paymentTokens.id] }).onDelete('restrict'),
  index('claim_token').on(t.userId, t.requestId, t.tokenId),
]);

export const paymentMatches = sqliteTable('payment_matches', {
  id: id(), userId: owner(), requestId: text('request_id').notNull(), bankId: text('bank_id').notNull(),
  claimId: text('claim_id'), amount: integer('amount').notNull(),
  requestHash: text('request_hash').notNull(), createdAt: created(),
}, (t) => [
  uuidCheck('match_id', t.id), hexCheck('match_hash', t.requestHash), timeCheck('match_time', t.createdAt),
  moneyCheck('match_amount', t.amount), unique('match_tenant_id').on(t.userId, t.id),
  foreignKey({ columns: [t.userId, t.requestId], foreignColumns: [paymentRequests.userId, paymentRequests.id] }).onDelete('restrict'),
  foreignKey({ columns: [t.userId, t.bankId], foreignColumns: [bankTransactions.userId, bankTransactions.id] }).onDelete('restrict'),
  foreignKey({ columns: [t.userId, t.requestId, t.claimId], foreignColumns: [paymentClaims.userId, paymentClaims.requestId, paymentClaims.id] }).onDelete('restrict'),
  index('match_by_bank').on(t.userId, t.bankId), index('match_by_request').on(t.userId, t.requestId, t.claimId),
]);

export const paymentMatchReversals = sqliteTable('payment_match_reversals', {
  id: id(), userId: owner(), matchId: text('match_id').notNull(), requestHash: text('request_hash').notNull(), createdAt: created(),
}, (t) => [
  uuidCheck('unmatch_id', t.id), hexCheck('unmatch_hash', t.requestHash), timeCheck('unmatch_time', t.createdAt),
  unique('unmatch_once').on(t.userId, t.matchId),
  foreignKey({ columns: [t.userId, t.matchId], foreignColumns: [paymentMatches.userId, paymentMatches.id] }).onDelete('restrict'),
]);

export const payRateLimits = sqliteTable('pay_rate_limits', {
  bucketKey: text('bucket_key').notNull().primaryKey(), count: integer('count').notNull(), expiresAt: integer('expires_at').notNull(),
}, (t) => [
  hexCheck('rate_key', t.bucketKey), timeCheck('rate_expiry', t.expiresAt), intCheck('rate_count', t.count, 1, 10000),
  index('rate_expiry').on(t.expiresAt),
]);

export const bankClassificationReversals = sqliteTable('bank_classification_reversals', {
  id: id(), userId: owner(), classificationId: text('classification_id').notNull(),
  requestHash: text('request_hash').notNull(), createdAt: created(),
}, (t) => [
  uuidCheck('classification_reversal_id', t.id), hexCheck('classification_reversal_hash', t.requestHash),
  timeCheck('classification_reversal_at', t.createdAt), unique('classification_reversal_once').on(t.userId, t.classificationId),
  foreignKey({ columns: [t.userId, t.classificationId], foreignColumns: [bankClassifications.userId, bankClassifications.id] }).onDelete('restrict'),
]);

export const bankChargebacks = sqliteTable('bank_chargebacks', {
  id: id(), userId: owner(), creditId: text('credit_id').notNull(), debitId: text('debit_id').notNull(),
  requestHash: text('request_hash').notNull(), createdAt: created(),
}, (t) => [
  uuidCheck('chargeback_id', t.id), hexCheck('chargeback_hash', t.requestHash), timeCheck('chargeback_time', t.createdAt),
  unique('chargeback_credit_once').on(t.userId, t.creditId), unique('chargeback_debit_once').on(t.userId, t.debitId),
  foreignKey({ columns: [t.userId, t.creditId], foreignColumns: [bankTransactions.userId, bankTransactions.id] }).onDelete('restrict'),
  foreignKey({ columns: [t.userId, t.debitId], foreignColumns: [bankTransactions.userId, bankTransactions.id] }).onDelete('restrict'),
]);
