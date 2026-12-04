import { Hono } from 'hono';
import { z } from 'zod';
import type { App } from './auth';
import { stmt } from './db';
import { HttpError, json, label, objectId } from './http';
import { uuid } from './invariants';
import { saveOperation } from './ledger';

export function divide(total: number, weights: number[]) {
  const denominator = weights.reduce((sum, weight) => sum + BigInt(weight), 0n);
  const quotients = weights.map((weight, index) => {
    const numerator = BigInt(total) * BigInt(weight);
    return { share: Number(numerator / denominator), remainder: numerator % denominator, index };
  });
  const extra = total - quotients.reduce((sum, item) => sum + item.share, 0);
  const ranked = [...quotients].sort((a, b) => a.remainder === b.remainder
    ? a.index - b.index : a.remainder > b.remainder ? -1 : 1);
  for (const item of ranked.slice(0, extra)) item.share++;
  return quotients.map((item) => item.share);
}

const weight = z.number().int().min(1).max(1_000_000);
const splitBody = z.strictObject({
  id: uuid, bankId: uuid, receivableId: uuid, ownerWeight: weight,
  participants: z.array(z.strictObject({ id: uuid, name: label(60), weight })).min(1).max(30),
});
export const splits = new Hono<App>();
splits.post('/splits', async (c) => {
  const body = await json(c.req.raw, splitBody);
  if (new Set(body.participants.map((p) => p.id)).size !== body.participants.length) throw new HttpError(400, 'duplicate_participant');
  const db = c.env.DB;
  const user = c.get('userId');
  const amount = await stmt(db, 'SELECT amount FROM bank_transactions WHERE user_id=? AND id=?', user, body.bankId).first<number>('amount');
  if (!amount) throw new HttpError(404, 'not_found');
  const [ownerShare, ...shares] = divide(amount, [body.ownerWeight, ...body.participants.map((p) => p.weight)]);
  if (shares.some((share) => share === 0)) throw new HttpError(400, 'participant_share_below_one_paise');
  const result = await saveOperation(db, 'split_expenses', user, body, (hash) => [
    stmt(db, `INSERT INTO split_expenses (id,user_id,bank_id,receivable_id,total,owner_share,request_hash,created_at)
      VALUES (?,?,?,?,?,?,?,?)`, body.id, user, body.bankId, body.receivableId, amount, ownerShare, hash, Date.now()),
    ...body.participants.map((p,i) => stmt(db, `INSERT INTO expense_participants (id,user_id,expense_id,position,name,share)
      VALUES (?,?,?,?,?,?)`, p.id, user, body.id, i, p.name, shares[i])),
    stmt(db, "UPDATE split_expenses SET status='finalized' WHERE user_id=? AND id=?", user, body.id),
  ]);
  return c.json({ ...result, ownerShare, shares }, 201);
});
splits.get('/splits/:id', async (c) => {
  const user = c.get('userId');
  const id = objectId(c.req.param('id'));
  const rows = await c.env.DB.batch([
    stmt(c.env.DB, "SELECT id,total,owner_share,bank_id,receivable_id FROM split_expenses WHERE user_id=? AND id=? AND status='finalized'",user,id),
    stmt(c.env.DB, 'SELECT id,name,share FROM expense_participants WHERE user_id=? AND expense_id=? ORDER BY position',user,id),
  ]);
  if (!rows[0].results[0]) throw new HttpError(404, 'not_found');
  return c.json({ ...rows[0].results[0], participants: rows[1].results });
});
