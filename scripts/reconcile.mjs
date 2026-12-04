import { DatabaseSync } from 'node:sqlite';

import { pathToFileURL } from 'node:url';

export function reconcile(filename, user) {
  const db = new DatabaseSync(filename, { readOnly: true });
  db.exec('PRAGMA foreign_keys=ON; BEGIN;');
  try {
    if (!db.prepare('SELECT id FROM users WHERE id=?').get(user)) throw new Error('Owner missing from snapshot');
    const journals = db.prepare("SELECT id FROM journal_entries WHERE user_id=? AND status='posted'");
    const lines = db.prepare(`SELECT l.journal_entry_id,l.account_id,l.side,l.amount
      FROM journal_lines l JOIN journal_entries j ON j.user_id=l.user_id AND j.id=l.journal_entry_id
      WHERE l.user_id=? AND j.status='posted' ORDER BY l.journal_entry_id,l.line_no`);
    const entries = new Map(Array.from(journals.iterate(user), (row) => [row.id, { sum: 0n, lines: 0 }]));
    const balances = new Map();
    for (const line of lines.iterate(user)) {
      if (!Number.isSafeInteger(line.amount)) throw new Error('Invalid monetary value in snapshot');
      const amount = BigInt(line.amount) * (line.side === 'debit' ? 1n : -1n);
      const entry = entries.get(line.journal_entry_id);
      entry.lines++;
      entry.sum += amount;
      balances.set(line.account_id, (balances.get(line.account_id) ?? 0n) + amount);
    }
    const bankMismatch = db.prepare(`SELECT COUNT(*) AS n FROM bank_transactions b
      WHERE b.user_id=? AND b.unallocated<>CASE
        WHEN EXISTS(SELECT 1 FROM active_bank_classifications c WHERE c.user_id=b.user_id AND c.bank_id=b.id)
          OR EXISTS(SELECT 1 FROM bank_transfers t WHERE t.user_id=b.user_id AND (t.credit_id=b.id OR t.debit_id=b.id))
          OR EXISTS(SELECT 1 FROM bank_chargebacks q WHERE q.user_id=b.user_id AND (q.credit_id=b.id OR q.debit_id=b.id))
        THEN 0 ELSE b.amount-COALESCE((SELECT SUM(m.amount) FROM payment_matches m
          WHERE m.user_id=b.user_id AND m.bank_id=b.id AND NOT EXISTS (SELECT 1 FROM payment_match_reversals r
            WHERE r.user_id=m.user_id AND r.match_id=m.id)),0) END`);
    const requestMismatch = db.prepare(`SELECT COUNT(*) AS n FROM payment_requests p
      WHERE p.user_id=? AND p.remaining<>p.requested_amount-COALESCE((SELECT SUM(m.amount) FROM payment_matches m
        WHERE m.user_id=p.user_id AND m.request_id=p.id AND NOT EXISTS (SELECT 1 FROM payment_match_reversals r
          WHERE r.user_id=m.user_id AND r.match_id=m.id)),0)`);
    const accounts = db.prepare('SELECT id,balance FROM accounts WHERE user_id=?');
    const report = {
      foreignKeyErrors: db.prepare('PRAGMA foreign_key_check').all().length,
      unbalancedJournals: [...entries.values()].filter((entry) => entry.sum !== 0n || entry.lines < 2).length,
      accountMismatches: Array.from(accounts.iterate(user)).filter((account) => BigInt(account.balance) !== (balances.get(account.id) ?? 0n)).length,
      bankMismatches: bankMismatch.get(user).n,
      requestMismatches: requestMismatch.get(user).n,
    };
    return report;
  } finally {
    db.close();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [filename, user] = process.argv.slice(2);
  if (!filename || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(user ?? '')) {
    console.error('Usage: node scripts/reconcile.mjs /path/to/trusted-snapshot.sqlite owner-uuid');
    process.exit(2);
  }
  const report = reconcile(filename, user);
  console.log(JSON.stringify(report));
  if (Object.values(report).some((value) => value !== 0)) process.exitCode = 1;
}
