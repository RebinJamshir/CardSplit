import { Hono } from 'hono';
import { z } from 'zod';
import type { App } from './auth';
import { hmac, sha256 } from './crypto';
import { stmt } from './db';
import { HttpError, json, label, objectId } from './http';
import { epochMs, MAX_LINES, paise, uuid } from './invariants';
import { writeOnce } from './retry';

export const finance = new Hono<App>();
const idBody = z.strictObject({ id: uuid });
const line = z.strictObject({ accountId: uuid, side: z.enum(['debit','credit']), amount: paise });
const journalBody = idBody.extend({ memo: label(120).optional(), lines: z.array(line).min(2).max(MAX_LINES) });
const boundaryReference = z.string().trim().min(1).max(96).regex(/^[A-Za-z0-9._:/ -]+$/);
export const utrSchema = z.string().regex(/^[0-9]{12}$/);
export const referenceHash = (key: string, userId: string, ref: string) =>
  hmac(key, JSON.stringify(['bank-ref', userId, ref.toUpperCase()]));

type IdempotentTable = 'journal_entries' | 'bank_transactions' | 'bank_classifications' | 'bank_transfers'
  | 'bank_classification_reversals' | 'bank_chargebacks' | 'split_expenses' | 'payment_requests' | 'payment_matches' | 'payment_match_reversals';

export async function saveOperation(db: D1Database, table: IdempotentTable, user: string, body: { id: string },
  makeStatements: (hash: string) => D1PreparedStatement[]) {
  const hash = await sha256(JSON.stringify([table, body]));
  await writeOnce(hash,
    () => stmt(db, `SELECT request_hash FROM ${table} WHERE user_id=? AND id=?`, user, body.id).first<string>('request_hash'),
    () => db.batch(makeStatements(hash)));
  return { id: body.id };
}

export const post = (db: D1Database, user: string, id: string) =>
  stmt(db, "UPDATE journal_entries SET status='posted' WHERE user_id=? AND id=?", user, id);

export function reverseStatements(db: D1Database, user: string, id: string, hash: string, original: string, now: number,
  purpose: 'reversal' | 'repayment_reversal') {
  return [
    stmt(db, `INSERT INTO journal_entries (id,user_id,created_at,request_hash,purpose,reverses_id)
      VALUES (?,?,?,?,?,?)`, id, user, now, hash, purpose, original),
    stmt(db, `INSERT INTO journal_lines (user_id,journal_entry_id,line_no,account_id,side,amount)
      SELECT user_id,?,line_no,account_id,CASE side WHEN 'debit' THEN 'credit' ELSE 'debit' END,amount
      FROM journal_lines WHERE user_id=? AND journal_entry_id=?`, id, user, original),
    post(db, user, id),
  ];
}

finance.post('/journals', async (c) => {
  const body = await json(c.req.raw, journalBody);
  const signed = body.lines.reduce((sum, item) => sum + (item.side === 'debit' ? item.amount : -item.amount), 0);
  if (signed !== 0) throw new HttpError(400, 'unbalanced_journal');
  const user = c.get('userId');
  const db = c.env.DB;
  const result = await saveOperation(db, 'journal_entries', user, body, (hash) => [
    stmt(db, "INSERT INTO journal_entries (id,user_id,created_at,request_hash,purpose,memo) VALUES (?,?,?,?,'manual',?)",
      body.id, user, Date.now(), hash, body.memo ?? ''),
    ...body.lines.map((l, i) => stmt(db, 'INSERT INTO journal_lines VALUES (?,?,?,?,?,?)',
      user, body.id, i, l.accountId, l.side, l.amount)),
    post(db, user, body.id),
  ]);
  return c.json(result, 201);
});
finance.post('/journals/:id/reversal', async (c) => {
  const body = { ...await json(c.req.raw, idBody), original: objectId(c.req.param('id')) };
  const user = c.get('userId');
  const db = c.env.DB;
  return c.json(await saveOperation(db, 'journal_entries', user, body,
    (hash) => reverseStatements(db, user, body.id, hash, body.original, Date.now(), 'reversal')), 201);
});
finance.get('/journals/:id', async (c) => {
  const user = c.get('userId');
  const id = objectId(c.req.param('id'));
  const db = c.env.DB;
  const [entries, lines] = await db.batch([
    stmt(db, "SELECT id,created_at,purpose,memo,reverses_id FROM journal_entries WHERE user_id=? AND id=? AND status='posted'", user, id),
    stmt(db, `SELECT l.line_no,l.account_id,l.side,l.amount FROM journal_lines l
      JOIN journal_entries j ON j.user_id=l.user_id AND j.id=l.journal_entry_id AND j.status='posted'
      WHERE l.user_id=? AND l.journal_entry_id=? ORDER BY l.line_no`, user, id),
  ]);
  if (!entries.results[0]) throw new HttpError(404, 'not_found');
  return c.json({ ...entries.results[0], lines: lines.results });
});
finance.get('/journals', async (c) => {
  const after = c.req.query('after');
  const rows = await stmt(c.env.DB, `SELECT id,created_at,purpose,reverses_id,memo FROM journal_entries
    WHERE user_id=? AND status='posted' AND id>? ORDER BY id LIMIT 100`, c.get('userId'), after ? objectId(after) : '').all();
  return c.json(rows.results);
});

export const confirmation = idBody.extend({
  accountId: uuid, suspenseId: uuid, statementKey: boundaryReference,
  bankReference: boundaryReference.optional(), direction: z.enum(['credit','debit']),
  amount: paise, occurredAt: epochMs, eventId: uuid.optional(),
});
export type Confirmation = z.infer<typeof confirmation>;

export async function confirmTransaction(db: D1Database, key: string, user: string, body: Confirmation) {
  if (body.occurredAt > Date.now() + 300_000) throw new HttpError(400, 'future_transaction');
  const { statementKey, bankReference, ...details } = body;
  const normalized = { ...details,
    statementKey: await hmac(key, JSON.stringify(['statement-row', user, body.accountId, statementKey.toUpperCase()])),
    bankReference: bankReference ? await referenceHash(key, user, bankReference) : null,
  };
  return saveOperation(db, 'bank_transactions', user, normalized, (hash) => [
    stmt(db, `INSERT INTO bank_transactions
      (id,user_id,account_id,suspense_id,bank_reference,statement_key,request_hash,direction,amount,unallocated,occurred_at,confirmed_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, body.id, user, body.accountId, body.suspenseId,
      normalized.bankReference, normalized.statementKey, hash, body.direction, body.amount, body.amount, body.occurredAt, Date.now()),
    ...(body.eventId ? [stmt(db, 'INSERT INTO bank_event_links (user_id,bank_id,event_id) VALUES (?,?,?)',
      user, body.id, body.eventId)] : []),
  ]);
}
finance.post('/bank/confirm', async (c) => {
  const body = await json(c.req.raw, confirmation);
  return c.json(await confirmTransaction(c.env.DB, c.env.APP_HMAC_KEY, c.get('userId'), body), 201);
});
finance.post('/bank/:id/classification', async (c) => {
  const body = { ...await json(c.req.raw, idBody.extend({ kind: z.enum(['income','expense','refund']),
    targetAccountId: uuid, originalBankId: uuid.optional(),
  })), bankId: objectId(c.req.param('id')) };
  const user = c.get('userId');
  const db = c.env.DB;
  return c.json(await saveOperation(db, 'bank_classifications', user, body, (hash) => [
    stmt(db, 'INSERT INTO bank_classifications (id,user_id,bank_id,target_account_id,original_bank_id,request_hash,created_at,kind) VALUES (?,?,?,?,?,?,?,?)',
      body.id, user, body.bankId, body.targetAccountId, body.originalBankId ?? null, hash, Date.now(), body.kind),
  ]), 201);
});
finance.post('/bank/transfers', async (c) => {
  const body = await json(c.req.raw, idBody.extend({ creditId: uuid, debitId: uuid }));
  const user = c.get('userId');
  const db = c.env.DB;
  return c.json(await saveOperation(db, 'bank_transfers', user, body, (hash) => [
    stmt(db, 'INSERT INTO bank_transfers (id,user_id,credit_id,debit_id,request_hash,created_at) VALUES (?,?,?,?,?,?)',
      body.id, user, body.creditId, body.debitId, hash, Date.now()),
  ]), 201);
});
finance.get('/bank', async (c) => {
  const after = c.req.query('after');
  const result = await stmt(c.env.DB, `SELECT b.id,b.account_id,b.direction,b.amount,b.unallocated,b.occurred_at,
      CASE WHEN cl.kind IS NOT NULL THEN cl.kind
           WHEN b.unallocated=b.amount THEN 'pending' WHEN b.unallocated>0 THEN 'partially_matched'
           WHEN EXISTS (SELECT 1 FROM bank_transfers t WHERE t.user_id=b.user_id AND (t.credit_id=b.id OR t.debit_id=b.id)) THEN 'transfer'
           WHEN EXISTS (SELECT 1 FROM bank_chargebacks q WHERE q.user_id=b.user_id AND (q.credit_id=b.id OR q.debit_id=b.id)) THEN 'reversed'
           ELSE 'repayment' END AS classification
    FROM bank_transactions b LEFT JOIN active_bank_classifications cl ON cl.user_id=b.user_id AND cl.bank_id=b.id
    WHERE b.user_id=? AND b.id>? ORDER BY b.id LIMIT 100`, c.get('userId'), after ? objectId(after) : '').all();
  return c.json(result.results);
});

finance.post('/bank/classifications/:id/reversal', async (c) => {
  const body = { ...await json(c.req.raw,idBody), classificationId:objectId(c.req.param('id')) };
  const user = c.get('userId');
  const db = c.env.DB;
  return c.json(await saveOperation(db,'bank_classification_reversals',user,body,(hash) => [
    stmt(db,'INSERT INTO bank_classification_reversals (id,user_id,classification_id,request_hash,created_at) VALUES (?,?,?,?,?)',
      body.id,user,body.classificationId,hash,Date.now()),
  ]),201);
});
finance.post('/bank/chargebacks', async (c) => {
  const body = await json(c.req.raw,idBody.extend({ creditId:uuid,debitId:uuid }));
  const user = c.get('userId');
  const db = c.env.DB;
  return c.json(await saveOperation(db,'bank_chargebacks',user,body,(hash) => [
    stmt(db,'INSERT INTO bank_chargebacks (id,user_id,credit_id,debit_id,request_hash,created_at) VALUES (?,?,?,?,?,?)',
      body.id,user,body.creditId,body.debitId,hash,Date.now()),
  ]),201);
});
