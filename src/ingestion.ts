import { Hono } from 'hono';
import { z } from 'zod';
import type { App } from './auth';
import { hmac, sha256, TOKEN_PATTERN } from './crypto';
import { stmt } from './db';
import type { Env } from './env';
import { HttpError, json, objectId } from './http';
import { parseInr } from './invariants';
import { confirmation, confirmTransaction, referenceHash } from './ledger';
import { rateLimitIngest } from './rate-limit';

const envelope = z.strictObject({ channel: z.enum(['sms','email']), text: z.string().min(1).max(4096) });
const canonicalAlert = /^INR (0|[1-9][0-9]{0,10})(\.[0-9]{1,2})? (CREDIT|DEBIT) A\/C X([0-9]{4})(?: UTR ([0-9]{12}))?$/;

export function projectAlert(raw: string) {
  const match = canonicalAlert.exec(raw.trim());
  if (!match) return null;
  try {
    return { amount: parseInr(match[1] + (match[2] ?? '')), direction: match[3].toLowerCase(),
      last4: match[4], reference: match[5] ?? null };
  } catch {
    return null;
  }
}

export const ingestion = new Hono<App>();
ingestion.post('/', async (c) => {
  const token = c.req.header('Authorization')?.match(/^Bearer ([\w-]{43})$/)?.[1];
  if (!token || !TOKEN_PATTERN.test(token)) throw new HttpError(401, 'unauthorized');
  const hash = await sha256(token);
  const db = c.env.DB;
  const scopedCredential = "WHERE token_hash=? AND scope='ingest' AND revoked_at IS NULL";
  const databaseClock = "CAST(unixepoch('subsec')*1000 AS INTEGER)";
  const credential = await stmt(db, `SELECT id,user_id,${databaseClock} AS checked_at FROM api_credentials
    ${scopedCredential} AND expires_at>MAX(?,${databaseClock})`, hash, Date.now())
    .first<{ id: string; user_id: string; checked_at: number }>();
  if (!credential) throw new HttpError(401, 'unauthorized');
  await rateLimitIngest(c.env, credential.id);
  const body = await json(c.req.raw, envelope, 12_288);
  const parsed = projectAlert(body.text);
  const fingerprint = await hmac(c.env.APP_HMAC_KEY, JSON.stringify(['incoming-v1', credential.user_id, body.channel,
    parsed ?? body.text.replace(/\r\n/g, '\n').trim()]));
  const ref = parsed?.reference ? await referenceHash(c.env.APP_HMAC_KEY, credential.user_id, parsed.reference) : null;
  const clock = Math.max(credential.checked_at, Date.now());
  // Share the acceptance timestamp and credential predicate across both batch statements.
  const authorized = `${scopedCredential} AND expires_at>? AND user_id=? AND id=?`;
  const [, authorization] = await db.batch([
    stmt(db, `INSERT INTO incoming_events
      (id,user_id,credential_id,content_hash,created_at,channel,direction,amount,last4,reference_hash)
      SELECT ?,user_id,id,?,?,?,?,?,?,? FROM api_credentials ${authorized}
      ON CONFLICT(user_id,content_hash) DO NOTHING`,
      crypto.randomUUID(), fingerprint, clock, body.channel, parsed?.direction ?? null, parsed?.amount ?? null,
      parsed?.last4 ?? null, ref, hash, clock, credential.user_id, credential.id),
    stmt(db, `UPDATE api_credentials SET last_used_at=MAX(COALESCE(last_used_at,created_at),?) ${authorized} RETURNING id`,
      clock, hash, clock, credential.user_id, credential.id),
  ]);
  if (!authorization.results[0]) throw new HttpError(401, 'unauthorized');
  return c.json({ accepted: true }, 202);
});

export async function processEvents(env: Env) {
  const user = await stmt(env.DB, 'SELECT id FROM users WHERE google_subject=?', env.GOOGLE_OWNER_SUBJECT).first<string>('id');
  const clock = Date.now();
  const queries = [
    stmt(env.DB, 'DELETE FROM oauth_states WHERE state_hash IN (SELECT state_hash FROM oauth_states WHERE expires_at<=? LIMIT 150)', clock),
    stmt(env.DB, 'DELETE FROM pay_rate_limits WHERE bucket_key IN (SELECT bucket_key FROM pay_rate_limits WHERE expires_at<=? LIMIT 500)', clock),
  ];
  if (user) queries.push(
    stmt(env.DB, `UPDATE incoming_events SET status=CASE WHEN amount IS NULL THEN 'unrecognized' ELSE 'candidate' END
      WHERE user_id=? AND status='queued' AND id IN (
        SELECT id FROM incoming_events WHERE user_id=? AND status='queued' ORDER BY created_at,id LIMIT 100
      )`, user, user),
    stmt(env.DB, `DELETE FROM sessions WHERE user_id=? AND id IN (
      SELECT id FROM sessions WHERE user_id=? AND expires_at<=? LIMIT 150
    )`, user, user, clock),
  );
  await env.DB.batch(queries);
}

export const review = new Hono<App>();
review.get('/events', async (c) => {
  const after = c.req.query('after');
  const rows = await stmt(c.env.DB, `SELECT e.id,e.created_at,e.channel,e.status,e.direction,e.amount,e.last4,
       (SELECT bank_id FROM bank_event_links l WHERE l.user_id=e.user_id AND l.event_id=e.id) AS bank_id
    FROM incoming_events e WHERE e.user_id=? AND e.id>? ORDER BY e.id LIMIT 100`,
    c.get('userId'), after ? objectId(after) : '').all();
  return c.json(rows.results);
});
review.post('/bank/statement-rows', async (c) => {
  const { rows } = await json(c.req.raw, z.strictObject({ rows: z.array(confirmation).min(1).max(8) }));
  const results = [];
  for (const row of rows) {
    try {
      await confirmTransaction(c.env.DB, c.env.APP_HMAC_KEY, c.get('userId'), row);
      results.push({ id: row.id, status: 'confirmed' });
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      results.push({ id: row.id, status: error.code });
    }
  }
  return c.json({ results }, 207);
});
