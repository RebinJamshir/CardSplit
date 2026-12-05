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
  } finally {
    await runtime.dispose();
  }
});
