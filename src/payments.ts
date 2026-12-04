import { Hono } from 'hono';
import QRCode from 'qrcode';
import { z } from 'zod';
import type { App } from './auth';
import { opaque, sha256, TOKEN_PATTERN } from './crypto';
import { stmt } from './db';
import { HttpError, json, label, objectId } from './http';
import { formatInr, paise, uuid } from './invariants';
import { referenceHash, saveOperation, utrSchema } from './ledger';
import { rateLimitPublic } from './rate-limit';

const nowSql = "CAST(unixepoch('subsec')*1000 AS INTEGER)";
const status = "CASE WHEN r.lifecycle='cancelled' THEN 'cancelled' WHEN r.remaining=0 THEN 'settled' WHEN r.remaining=r.requested_amount THEN 'open' ELSE 'partial' END";
const active = `FROM payment_tokens t JOIN payment_requests r ON r.user_id=t.user_id AND r.id=t.request_id
  WHERE t.token_hash=? AND t.revoked_at IS NULL AND (t.expires_at IS NULL OR t.expires_at>${nowSql})`;
const six = `r.payee_name AS payeeDisplayName,r.requested_amount AS requestedAmount,r.remaining AS remainingBalance,
  r.description,r.reference_code AS referenceCode,${status} AS status`;
type PublicPayment = { payeeDisplayName: string; requestedAmount: number; remainingBalance: number;
  description: string; referenceCode: string; status: string };
const idBody = z.strictObject({ id: uuid });
const requestBody = idBody.extend({
  participantId: uuid.optional(), creditAccountId: uuid, requestedAmount: paise, payeeDisplayName: label(60), description: label(120),
});
const payId = z.strictObject({ id: uuid, bankId: uuid, amount: paise, claimId: uuid.optional() });
const tokenBody = z.strictObject({ lifetimeMinutes: z.number().int().min(1).max(43_200).default(10_080) });
const claimBody = z.strictObject({ utr: utrSchema });
const randomReference = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (value) => value.toString(16).padStart(2,'0')).join('');

export const paymentOwner = new Hono<App>();
paymentOwner.post('/payment-requests', async (c) => {
  const body = await json(c.req.raw, requestBody);
  const user = c.get('userId');
  const db = c.env.DB;
  return c.json(await saveOperation(db, 'payment_requests', user, body, (hash) => [
    stmt(db, `INSERT INTO payment_requests
      (id,user_id,participant_id,credit_account_id,requested_amount,remaining,payee_name,description,reference_code,request_hash,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`, body.id,user,body.participantId ?? null,body.creditAccountId,
      body.requestedAmount,body.requestedAmount,body.payeeDisplayName,body.description,randomReference(),hash,Date.now()),
  ]), 201);
});
paymentOwner.get('/payment-requests/:id', async (c) => {
  const user = c.get('userId');
  const id = objectId(c.req.param('id'));
  const rows = await c.env.DB.batch([
    stmt(c.env.DB, `SELECT r.id,${six}, (SELECT COUNT(*) FROM payment_claims p
      WHERE p.user_id=r.user_id AND p.request_id=r.id) AS claimCount
      FROM payment_requests r WHERE r.user_id=? AND r.id=?`, user, id),
    stmt(c.env.DB, 'SELECT id,created_at FROM payment_claims WHERE user_id=? AND request_id=? ORDER BY id LIMIT 100', user, id),
    stmt(c.env.DB, `SELECT m.id,m.bank_id,m.claim_id,m.amount,
      EXISTS(SELECT 1 FROM payment_match_reversals rv WHERE rv.user_id=m.user_id AND rv.match_id=m.id) AS reversed
      FROM payment_matches m WHERE m.user_id=? AND m.request_id=? ORDER BY m.id LIMIT 100`, user, id),
    stmt(c.env.DB, `SELECT id,expires_at,revoked_at FROM payment_tokens WHERE user_id=? AND request_id=? ORDER BY id LIMIT 100`, user, id),
  ]);
  if (!rows[0].results[0]) throw new HttpError(404, 'not_found');
  return c.json({ ...rows[0].results[0], claims: rows[1].results, matches: rows[2].results, tokens: rows[3].results });
});
paymentOwner.post('/payment-requests/:id/cancel', async (c) => {
  const row = await stmt(c.env.DB, `UPDATE payment_requests SET lifecycle='cancelled' WHERE user_id=? AND id=? RETURNING id`,
    c.get('userId'),objectId(c.req.param('id'))).first();
  if (!row) throw new HttpError(404, 'not_found');
  return c.body(null, 204);
});
paymentOwner.post('/payment-requests/:id/tokens', async (c) => {
  const { lifetimeMinutes } = await json(c.req.raw, tokenBody);
  const token = opaque();
  const id = crypto.randomUUID();
  const now = Date.now();
  const url = new URL('/pay/' + token, c.env.ORIGIN).toString();
  const svg = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M' });
  const expiresAt = now + lifetimeMinutes * 60_000;
  await stmt(c.env.DB, `INSERT INTO payment_tokens (id,user_id,request_id,token_hash,created_at,expires_at) VALUES (?,?,?,?,?,?)`,
    id,c.get('userId'),objectId(c.req.param('id')),await sha256(token),now,expiresAt).run();
  return c.json({ id,url,svg,expiresAt }, 201);
});
paymentOwner.delete('/payment-requests/:id/tokens/:tokenId', async (c) => {
  const row = await stmt(c.env.DB, `UPDATE payment_tokens SET revoked_at=COALESCE(revoked_at,?)
    WHERE user_id=? AND request_id=? AND id=? RETURNING id`,Date.now(),c.get('userId'),objectId(c.req.param('id')),objectId(c.req.param('tokenId'))).first();
  if (!row) throw new HttpError(404, 'not_found');
  return c.body(null, 204);
});
paymentOwner.get('/payment-requests/:id/upi-qr', async (c) => {
  const vpa = c.env.UPI_VPA;
  if (!vpa || !/^[a-zA-Z0-9._-]{2,120}@[a-zA-Z0-9.-]{2,40}$/.test(vpa)) throw new HttpError(503, 'upi_unconfigured');
  const row = await stmt(c.env.DB, `SELECT payee_name,remaining,reference_code FROM payment_requests
    WHERE user_id=? AND id=? AND lifecycle='open' AND remaining>0`,c.get('userId'),objectId(c.req.param('id')))
    .first<{ payee_name: string; remaining: number; reference_code: string }>();
  if (!row) throw new HttpError(404, 'not_found');
  const params = new URLSearchParams({ pa: vpa, pn: row.payee_name, am: formatInr(row.remaining), cu: 'INR', tn: row.reference_code });
  const intent = 'upi://pay?' + params.toString().replace(/\+/g, '%20');
  const svg = await QRCode.toString(intent, { type: 'svg', errorCorrectionLevel: 'M' });
  return c.body(svg, 200, { 'Content-Type': 'image/svg+xml; charset=utf-8' });
});
paymentOwner.post('/payment-requests/:id/matches', async (c) => {
  const body = { ...await json(c.req.raw, payId), requestId: objectId(c.req.param('id')) };
  const user = c.get('userId');
  const db = c.env.DB;
  return c.json(await saveOperation(db, 'payment_matches', user, body, (hash) => [
    stmt(db, 'INSERT INTO payment_matches (id,user_id,request_id,bank_id,claim_id,amount,request_hash,created_at) VALUES (?,?,?,?,?,?,?,?)',
      body.id,user,body.requestId,body.bankId,body.claimId ?? null,body.amount,hash,Date.now()),
  ]), 201);
});
paymentOwner.post('/matches/:id/reversal', async (c) => {
  const body = { ...await json(c.req.raw, idBody), matchId: objectId(c.req.param('id')) };
  const user = c.get('userId');
  const db = c.env.DB;
  return c.json(await saveOperation(db, 'payment_match_reversals', user, body, (hash) => [
    stmt(db, 'INSERT INTO payment_match_reversals (id,user_id,match_id,request_hash,created_at) VALUES (?,?,?,?,?)',
      body.id,user,body.matchId,hash,Date.now()),
  ]), 201);
});

function escapeHtml(value: string) {
  return value.replace(/[<>&"'\u0060]/g, (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;', '`': '&#96;' })[char]!);
}
function page(row: PublicPayment) {
  const canClaim = row.status === 'open' || row.status === 'partial';
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>CardSplit payment request</title><main><h1>${escapeHtml(row.payeeDisplayName)}</h1><p>${escapeHtml(row.description)}</p>
<dl><dt>Requested</dt><dd>₹${formatInr(row.requestedAmount)}</dd><dt>Remaining</dt><dd>₹${row.remainingBalance === 0 ? '0.00' : formatInr(row.remainingBalance)}</dd>
<dt>Reference</dt><dd>${escapeHtml(row.referenceCode)}</dd><dt>Status</dt><dd>${escapeHtml(row.status)}</dd></dl>
${canClaim ? '<form method="post"><label>UPI transaction reference <input name="utr" required pattern="[0-9]{12}" maxlength="12" inputmode="numeric"></label> <button>Submit reference</button></form>' : ''}
</main></html>`;
}

async function parseClaim(request: Request) {
  if (request.headers.get('content-type')?.split(';', 1)[0] !== 'application/x-www-form-urlencoded') {
    return json(request, claimBody, 512);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'body_required');
  const bytes = new Uint8Array(64);
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (size + value.length > bytes.length) {
        void reader.cancel().catch(() => {});
        throw new HttpError(413, 'body_too_large');
      }
      bytes.set(value, size);
      size += value.length;
    }
  } finally {
    reader.releaseLock();
  }
  const body = new TextDecoder().decode(bytes.subarray(0, size));
  if (!/^utr=[0-9]{12}$/.test(body)) throw new HttpError(400, 'invalid_body');
  return { utr: body.slice(4) };
}

export const publicPayments = new Hono<App>();
publicPayments.get('/:token', async (c) => {
  const token = c.req.param('token');
  if (!TOKEN_PATTERN.test(token)) throw new HttpError(404,'not_found');
  const row = await stmt(c.env.DB,`SELECT ${six} ${active}`,await sha256(token)).first<PublicPayment>();
  if (!row) throw new HttpError(404,'not_found');
  c.header('Vary','Accept');
  if (c.req.header('Accept')?.includes('text/html')) return c.html(page(row));
  return c.json(row);
});
publicPayments.post('/:token', async (c) => {
  const token = c.req.param('token');
  if (!TOKEN_PATTERN.test(token)) throw new HttpError(404,'not_found');
  const origin = c.req.header('Origin');
  if (origin && origin !== c.env.ORIGIN) throw new HttpError(403,'origin_denied');
  const hash = await sha256(token);
  const openToken = active + " AND r.lifecycle='open' AND r.remaining>0";
  const id = await stmt(c.env.DB,`SELECT t.user_id ${openToken}`,hash).first<string>('user_id');
  if (!id) throw new HttpError(404,'not_found');
  rateLimitPublic(c.req.raw, 'pay-claim');
  const { utr } = await parseClaim(c.req.raw);
  const ref = await referenceHash(c.env.APP_HMAC_KEY,id,utr);
  const payable = openToken + ' AND t.user_id=?';
  const [, permitted] = await c.env.DB.batch([
    stmt(c.env.DB,`INSERT INTO payment_claims (id,user_id,request_id,token_id,reference_hash,created_at)
      SELECT ?,t.user_id,t.request_id,t.id,?,${nowSql} ${payable}
      ON CONFLICT(user_id,request_id,reference_hash) DO NOTHING`,crypto.randomUUID(),ref,hash,id),
    stmt(c.env.DB,`SELECT 1 ${payable}`,hash,id),
  ]);
  if (!permitted.results[0]) throw new HttpError(404,'not_found');
  if (c.req.header('Accept')?.includes('text/html')) {
    return c.html('<!doctype html><html lang="en"><meta charset="utf-8"><title>Reference received</title><p>Reference received. Payment is pending bank verification.</p></html>',202);
  }
  return c.json({ accepted: true },202);
});
