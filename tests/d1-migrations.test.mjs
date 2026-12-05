import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { Miniflare } from 'miniflare';

test('project migrations enforce account ownership through the D1 binding', async context => {
  const runtime = new Miniflare({
    modules: true,
    script: 'export default {}',
    compatibilityDate: '2026-07-30',
    d1Databases: ['DB'],
  });
  try {
    const binding = await runtime.getD1Database('DB');
    const migrations = new URL('../migrations/', import.meta.url);
    const files = (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort();
    assert.ok(files.length > 0);
    for (const name of files) {
      const sql = await readFile(new URL(name, migrations), 'utf8');
      const statements = sql.split('--> statement-breakpoint').map(part => part.trim()).filter(Boolean);
      await binding.batch(statements.map(statement => binding.prepare(statement)));
    }
    const owner = randomUUID();
    const account = randomUUID();
    const now = Date.now();
    await binding.prepare('INSERT INTO users (id, google_subject, created_at) VALUES (?, ?, ?)')
      .bind(owner, 'synthetic-owner', now).run();
    const insert = (id, user) => binding.prepare(
      "INSERT INTO accounts (id, user_id, name, kind, created_at) VALUES (?, ?, 'Test account', 'bank', ?)",
    ).bind(id, user, now).run();
    await insert(account, owner);
    const storedAccounts = async () => (await binding.prepare('SELECT id, user_id FROM accounts').all()).results;
    await context.test('1.1 rejects an orphan and preserves the valid account', async () => {
      await assert.rejects(insert(randomUUID(), randomUUID()), /FOREIGN KEY constraint failed/i);
      assert.deepEqual(await storedAccounts(), [{ id: account, user_id: owner }]);
    });
    await context.test('1.2 rejects invalid UUIDs and preserves the valid account', async () => {
      const invalidIds = [
        'invalid-id',
        account.slice(0, 14) + '1' + account.slice(15),
        account.slice(0, 19) + '7' + account.slice(20),
      ];
      for (const id of invalidIds) {
        await assert.rejects(insert(id, owner), /CHECK constraint failed: account_id/i);
      }
      assert.deepEqual(await storedAccounts(), [{ id: account, user_id: owner }]);
    });
    await context.test('1.3 stores integer paise and rolls back an overflowing post', async () => {
      const offset = randomUUID();
      await insert(offset, owner);
      const balance = id => binding.prepare('SELECT balance FROM accounts WHERE id = ?').bind(id).first('balance');
      await binding.prepare('UPDATE accounts SET balance = ? WHERE id = ?')
        .bind(Number.MAX_SAFE_INTEGER - 1, account).run();
      const makeJournal = (id, amount) => [
        binding.prepare("INSERT INTO journal_entries (id, user_id, created_at, request_hash, purpose) VALUES (?, ?, ?, ?, 'manual')")
          .bind(id, owner, now, 'a'.repeat(64)),
        binding.prepare("INSERT INTO journal_lines VALUES (?, ?, 0, ?, 'debit', ?)")
          .bind(owner, id, account, amount),
        binding.prepare("INSERT INTO journal_lines VALUES (?, ?, 1, ?, 'credit', ?)")
          .bind(owner, id, offset, amount),
        binding.prepare("UPDATE journal_entries SET status = 'posted' WHERE id = ?").bind(id),
      ];
      for (const invalid of [0, 1.5, 1_000_000_000_001]) {
        await assert.rejects(binding.batch(makeJournal(randomUUID(), invalid)), /journal_amount/i);
      }
      await binding.batch(makeJournal(randomUUID(), 1));
      assert.equal(await balance(account), Number.MAX_SAFE_INTEGER);
      assert.equal(await balance(offset), -1);
      const overflowId = randomUUID();
      await assert.rejects(binding.batch(makeJournal(overflowId, 1)), /account_balance/i);
      assert.equal(await balance(account), Number.MAX_SAFE_INTEGER);
      assert.equal(await balance(offset), -1);
      assert.equal(await binding.prepare('SELECT id FROM journal_entries WHERE id = ?').bind(overflowId).first(), null);
    });
    await context.test('1.4 preserves UTC epoch milliseconds and rejects invalid timestamps', async () => {
      const instant = Date.parse('2026-12-05T00:15:00.123+05:30');
      const insertJournal = (id, value) => binding.prepare(
        "INSERT INTO journal_entries (id, user_id, created_at, request_hash, purpose) VALUES (?, ?, ?, ?, 'manual')",
      ).bind(id, owner, value, 'b'.repeat(64)).run();
      const journal = randomUUID();
      await insertJournal(journal, instant);
      const stored = await binding.prepare(
        'SELECT created_at, typeof(created_at) AS storage_class FROM journal_entries WHERE id = ?',
      ).bind(journal).first();
      assert.deepEqual(stored, { created_at: instant, storage_class: 'integer' });
      assert.equal(new Date(stored.created_at).toISOString(), '2026-12-04T18:45:00.123Z');
      for (const value of [-1, instant + 0.5, 8_640_000_000_000_001, '2026-12-05T00:15:00']) {
        const id = randomUUID();
        await assert.rejects(insertJournal(id, value), /journal_time/i);
        assert.equal(await binding.prepare('SELECT id FROM journal_entries WHERE id = ?').bind(id).first(), null);
      }
    });
    await context.test('1.5 enforces account enums, required fields and nonempty labels', async () => {
      const write = (id, name, kind) => binding.prepare(
        'INSERT INTO accounts (id, user_id, name, kind, created_at) VALUES (?, ?, ?, ?, ?)',
      ).bind(id, owner, name, kind, now).run();
      for (const [name, kind, error] of [
        ['Example', 'unsupported_kind', /account_kind/i],
        ['', 'bank', /account_name/i],
        [null, 'bank', /NOT NULL constraint failed: accounts.name/i],
      ]) {
        const id = randomUUID();
        await assert.rejects(write(id, name, kind), error);
        assert.equal(await binding.prepare('SELECT id FROM accounts WHERE id = ?').bind(id).first(), null);
      }
    });
    await context.test('1.6 rejects a second suspense account for the same owner', async () => {
      const create = id => binding.prepare(
        "INSERT INTO accounts (id, user_id, name, kind, created_at) VALUES (?, ?, 'Suspense', 'suspense', ?)",
      ).bind(id, owner, now).run();
      const id = randomUUID();
      await create(id);
      await assert.rejects(create(randomUUID()), /UNIQUE constraint failed: accounts.user_id/i);
      const { results } = await binding.prepare(
        "SELECT id FROM accounts WHERE user_id = ? AND kind = 'suspense'",
      ).bind(owner).all();
      assert.deepEqual(results, [{ id }]);
    });
  } finally {
    await runtime.dispose();
  }
});
