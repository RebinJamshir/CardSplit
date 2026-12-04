import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Miniflare } from 'miniflare';
import { schema } from './fixtures/d1-contract-schema.mjs';

let miniflare;
let db;

before(async () => {
  miniflare = new Miniflare({
    modules: true,
    script: 'export default {}',
    compatibilityDate: '2026-07-30',
    d1Databases: ['DB'],
  });
  db = await miniflare.getD1Database('DB');
  await db.batch(schema.map((sql) => db.prepare(sql)));
});

after(async () => {
  await miniflare?.dispose();
});

async function seed(credit = 150_000, request = 150_000) {
  const userId = randomUUID();
  const creditId = randomUUID();
  const requestId = randomUUID();
  await db.batch([
    db.prepare('INSERT INTO probe_credits VALUES (?, ?, ?)').bind(userId, creditId, credit),
    db.prepare('INSERT INTO probe_requests VALUES (?, ?, ?)').bind(userId, requestId, request),
  ]);
  return { userId, creditId, requestId };
}

function insertAllocation({ userId, creditId, requestId }, id, amount) {
  return db.prepare(`
    INSERT INTO probe_allocations (user_id, id, credit_id, request_id, amount)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (user_id, id) DO NOTHING
    RETURNING id
  `).bind(userId, id, creditId, requestId, amount);
}

// The insert and readback share a batch so replay compares against the committed operation.
async function allocate(fixture, id, amount) {
  const [insert, readback] = await db.batch([
    insertAllocation(fixture, id, amount),
    db.prepare(`
      SELECT credit_id, request_id, amount FROM probe_allocations WHERE user_id = ? AND id = ?
    `).bind(fixture.userId, id),
  ]);
  const existing = readback.results[0];
  assert.ok(existing);
  if (existing.credit_id !== fixture.creditId || existing.request_id !== fixture.requestId || existing.amount !== amount) {
    throw new Error('idempotency key reused with different inputs');
  }
  assert.ok(insert.results.length <= 1);
  return insert.results.length === 1;
}

async function snapshot({ userId, creditId, requestId }) {
  return db.prepare(`
    SELECT
      (SELECT remaining FROM probe_credits WHERE user_id = ?1 AND id = ?2) AS credit,
      (SELECT remaining FROM probe_requests WHERE user_id = ?1 AND id = ?3) AS request,
      (SELECT COUNT(*) FROM probe_allocations WHERE user_id = ?1) AS allocations,
      (SELECT COUNT(*) FROM probe_audit WHERE user_id = ?1) AS audit
  `).bind(userId, creditId, requestId).first();
}

test('foreign keys reject an orphan without an application pragma', async () => {
  await assert.rejects(
    db.prepare('INSERT INTO probe_audit VALUES (?, ?)').bind(randomUUID(), randomUUID()).run(),
    /FOREIGN KEY constraint failed/i,
  );
});

test('a failed schema batch rolls back a table creation', async () => {
  await assert.rejects(db.batch([
    db.prepare('CREATE TABLE probe_failed_migration (id TEXT NOT NULL PRIMARY KEY)'),
    db.prepare('INSERT INTO probe_audit VALUES (?, ?)').bind(randomUUID(), randomUUID()),
  ]), /FOREIGN KEY constraint failed/i);
  assert.equal(await db.prepare(`
    SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'probe_failed_migration'
  `).first(), null);
  assert.deepEqual((await db.prepare('PRAGMA foreign_key_check').all()).results, []);
});

test('a zero-row guarded update allows later statements to commit', async () => {
  const fixture = await seed();
  const [update] = await db.batch([
    db.prepare('UPDATE probe_credits SET remaining = 0 WHERE user_id = ? AND id = ? AND remaining >= ?')
      .bind(fixture.userId, fixture.creditId, 200_000),
    db.prepare('UPDATE probe_requests SET remaining = 0 WHERE user_id = ? AND id = ?')
      .bind(fixture.userId, fixture.requestId),
  ]);
  assert.equal(update.meta.changes, 0);
  assert.deepEqual(await snapshot(fixture), { credit: 150_000, request: 0, allocations: 0, audit: 0 });
});

test('failure in a later batch statement rolls back the allocation, both balances, and audit', async () => {
  const fixture = await seed();
  const id = randomUUID();
  await assert.rejects(db.batch([
    insertAllocation(fixture, id, 100_000),
    db.prepare('INSERT INTO probe_audit VALUES (?, ?)').bind(fixture.userId, id),
  ]), /UNIQUE constraint failed/i);
  assert.deepEqual(await snapshot(fixture), { credit: 150_000, request: 150_000, allocations: 0, audit: 0 });
  assert.equal(await allocate(fixture, id, 100_000), true);
});

test('parallel allocations cannot exhaust the same bank credit twice', async () => {
  const fixture = await seed(150_000, 300_000);
  const results = await Promise.allSettled([
    allocate(fixture, randomUUID(), 100_000),
    allocate(fixture, randomUUID(), 100_000),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled' && result.value).length, 1);
  assert.match(String(results.find((result) => result.status === 'rejected')?.reason), /credit unavailable/i);
  assert.deepEqual(await snapshot(fixture), { credit: 50_000, request: 200_000, allocations: 1, audit: 1 });
});

test('parallel allocations from different bank credits cannot overpay the same request', async () => {
  const fixture = await seed();
  const otherCredit = { ...fixture, creditId: randomUUID() };
  await db.prepare('INSERT INTO probe_credits VALUES (?, ?, ?)').bind(fixture.userId, otherCredit.creditId, 150_000).run();
  const results = await Promise.allSettled([
    allocate(fixture, randomUUID(), 100_000),
    allocate(otherCredit, randomUUID(), 100_000),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled' && result.value).length, 1);
  assert.match(String(results.find((result) => result.status === 'rejected')?.reason), /request unavailable/i);
  const first = await snapshot(fixture);
  const second = await snapshot(otherCredit);
  assert.deepEqual([first.credit, second.credit].sort((a, b) => a - b), [50_000, 150_000]);
  assert.deepEqual(first, { credit: first.credit, request: 50_000, allocations: 1, audit: 1 });
});

test('an allocation aimed at another tenant rolls back the first decrement', async () => {
  const fixture = await seed();
  const otherTenant = await seed();
  await assert.rejects(
    allocate({ ...fixture, requestId: otherTenant.requestId }, randomUUID(), 100_000),
    /request unavailable/i,
  );
  for (const tenant of [fixture, otherTenant]) {
    assert.deepEqual(await snapshot(tenant), { credit: 150_000, request: 150_000, allocations: 0, audit: 0 });
  }
});

test('retry after a committed write replays the result and rejects conflicting inputs', async () => {
  const fixture = await seed();
  const id = randomUUID();
  // Commit the first attempt, then discard its response as if the connection were lost.
  await db.batch([insertAllocation(fixture, id, 100_000)]);
  assert.equal(await allocate(fixture, id, 100_000), false);
  await assert.rejects(allocate(fixture, id, 100_001), /idempotency key reused/i);
  assert.deepEqual(await snapshot(fixture), { credit: 50_000, request: 50_000, allocations: 1, audit: 1 });
});

test('simultaneous retries with the same key apply once', async () => {
  const fixture = await seed();
  const id = randomUUID();
  const results = await Promise.all([
    allocate(fixture, id, 100_000),
    allocate(fixture, id, 100_000),
  ]);
  assert.deepEqual(results.sort(), [false, true]);
  assert.deepEqual(await snapshot(fixture), { credit: 50_000, request: 50_000, allocations: 1, audit: 1 });
});
