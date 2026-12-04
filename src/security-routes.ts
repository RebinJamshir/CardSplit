import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { logout, type App } from './auth';
import { opaque, sha256 } from './crypto';
import { orm, stmt } from './db';
import { HttpError, json, label, objectId } from './http';
import { uuid } from './invariants';
import { accounts, cards } from './schema';

export const security = new Hono<App>();
security.post('/logout', logout);
security.post('/credentials', async (c) => {
  const { lifetimeDays } = await json(c.req.raw, z.strictObject({ lifetimeDays: z.number().int().min(1).max(90).default(30) }));
  const token = opaque();
  const id = crypto.randomUUID();
  const now = Date.now();
  const expiresAt = now + lifetimeDays * 86_400_000;
  await stmt(c.env.DB, 'INSERT INTO api_credentials (id,user_id,token_hash,created_at,expires_at) VALUES (?,?,?,?,?)',
    id, c.get('userId'), await sha256(token), now, expiresAt).run();
  return c.json({ id, token, expiresAt }, 201);
});
security.get('/credentials', async (c) => {
  const rows = await stmt(c.env.DB, `SELECT id,scope,created_at,expires_at,revoked_at,last_used_at FROM api_credentials
    WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 100`, c.get('userId')).all();
  return c.json(rows.results);
});
security.delete('/credentials/:id', async (c) => {
  const row = await stmt(c.env.DB, `UPDATE api_credentials SET revoked_at=COALESCE(revoked_at,?)
     WHERE user_id=? AND id=? RETURNING id`, Date.now(), c.get('userId'), objectId(c.req.param('id'))).first();
  if (!row) throw new HttpError(404, 'not_found');
  return c.body(null, 204);
});
security.post('/accounts', async (c) => {
  const body = await json(c.req.raw, z.strictObject({
    name: label(60), kind: z.enum(['bank','cash','card_liability','income','expense','equity','suspense','receivable']),
  }));
  const item = { id: crypto.randomUUID(), userId: c.get('userId'), ...body, createdAt: Date.now() };
  const row = await orm(c.env.DB).insert(accounts).values(item).onConflictDoNothing().returning({ id: accounts.id }).get();
  if (!row) throw new HttpError(409, 'account_conflict');
  return c.json(row, 201);
});
security.get('/accounts', async (c) => {
  const after = c.req.query('after');
  const rows = await stmt(c.env.DB, `SELECT id,name,kind,balance,created_at FROM accounts
    WHERE user_id=? AND id>? ORDER BY id LIMIT 100`, c.get('userId'), after ? objectId(after) : '').all();
  return c.json(rows.results);
});
security.post('/cards', async (c) => {
  const body = await json(c.req.raw, z.strictObject({ accountId: uuid, last4: z.string().regex(/^[0-9]{4}$/) }));
  const userId = c.get('userId');
  const db = orm(c.env.DB);
  const parent = await db.select({ id: accounts.id }).from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.id, body.accountId), eq(accounts.kind, 'card_liability'))).get();
  if (!parent) throw new HttpError(404, 'not_found');
  const id = crypto.randomUUID();
  await db.insert(cards).values({ id, userId, ...body, createdAt: Date.now() });
  return c.json({ id, ...body }, 201);
});
security.get('/audit', async (c) => {
  const rows = await stmt(c.env.DB, `SELECT id,action,subject_id,created_at FROM audit_logs
    WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 100`, c.get('userId')).all();
  return c.json(rows.results);
});
