import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { reconcile } from '../scripts/reconcile.mjs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

test('upgrade preserves populated ledger history and snapshot reconciliation detects cache drift', () => {
  const directory = mkdtempSync(join(tmpdir(), 'cardsplit-upgrade-'));
  const filename = join(directory, 'snapshot.sqlite');
  const db = new DatabaseSync(filename);
  const user = randomUUID();
  const bank = randomUUID();
  const suspense = randomUUID();
  const income = randomUUID();
  const credit = randomUUID();
  const classification = randomUUID();
  const request = randomUUID();
  const token = randomUUID();
  const hash = 'a'.repeat(64);
  const migrationDir = new URL('../migrations/', import.meta.url);
  const migrations = readdirSync(migrationDir).filter((name) => name.endsWith('.sql')).sort();
  const migrate = (file) => db.exec(readFileSync(new URL(file,migrationDir),'utf8'));
  try {
    db.exec('PRAGMA foreign_keys=ON;');
    for (const name of migrations.slice(0,4)) migrate(name);
    db.prepare('INSERT INTO users (id,google_subject,created_at) VALUES (?,?,?)').run(user,'synthetic-owner',0);
    const addAccount = db.prepare('INSERT INTO accounts (id,user_id,kind,name,created_at) VALUES (?,?,?,?,?)');
    addAccount.run(bank,user,'bank','Bank',0);
    addAccount.run(suspense,user,'suspense','Suspense',0);
    addAccount.run(income,user,'income','Income',0);
    db.prepare('INSERT INTO bank_transactions VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(credit,user,bank,suspense,null,hash,hash,'credit',100,100,0,0);
    db.prepare('INSERT INTO bank_classifications VALUES (?,?,?,?,?,?,?,?)')
      .run(classification,user,credit,income,null,hash,0,'income');
    const accountSnapshot = () => db.prepare('SELECT id,balance FROM accounts WHERE user_id=? ORDER BY id').all(user);
    const before = accountSnapshot();
    const capIndex = migrations.indexOf('0005_payment_claim_cap.sql');
    assert.ok(capIndex >= 4);
    for (const name of migrations.slice(4,capIndex)) migrate(name);

    const equity = randomUUID();
    addAccount.run(equity,user,'equity','Equity',0);
    db.prepare(`INSERT INTO payment_requests
      (id,user_id,credit_account_id,requested_amount,remaining,payee_name,description,reference_code,request_hash,created_at)
      VALUES (?,?,?,?,?,'Owner','Legacy request','aabbccddeeff0011',?,0)`).run(request,user,equity,500,500,hash);
    db.prepare('INSERT INTO payment_tokens (id,user_id,request_id,token_hash,created_at) VALUES (?,?,?,?,0)')
      .run(token,user,request,hash);
    const insertClaim = db.prepare('INSERT INTO payment_claims VALUES (?,?,?,?,?,0)');
    for (let i=0;i<21;i++) insertClaim.run(randomUUID(),user,request,token,i.toString(16).padStart(64,'0'));
    const credential = randomUUID();
    const event = randomUUID();
    db.prepare('INSERT INTO api_credentials (id,user_id,token_hash,created_at,expires_at) VALUES (?,?,?,0,10)')
      .run(credential,user,hash);
    db.prepare(`INSERT INTO incoming_events (id,user_id,credential_id,content_hash,created_at,channel)
      VALUES (?,?,?,?,0,'sms')`).run(event,user,credential,hash);

    for (const name of migrations.slice(capIndex)) migrate(name);
    const persisted = db.prepare(`SELECT c.last_used_at AS last_used_at FROM api_credentials c JOIN incoming_events e
      ON e.user_id=c.user_id AND e.credential_id=c.id WHERE c.user_id=? AND e.id=?`);
    assert.equal(persisted.get(user,event).last_used_at,null);
    const use = db.prepare('UPDATE api_credentials SET last_used_at=? WHERE user_id=? AND id=?');
    assert.throws(()=>use.run(-1,user,credential),/credential_last_used/);
    use.run(5,user,credential);
    assert.equal(persisted.get(user,event).last_used_at,5);
    assert.throws(()=>db.prepare('UPDATE api_credentials SET expires_at=11 WHERE user_id=? AND id=?')
      .run(user,credential),/CS_CONFLICT/);
    assert.deepEqual(accountSnapshot().filter((row)=>row.id!==equity),before);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM payment_claims WHERE user_id=? AND token_id=?').get(user,token).n,21);
    assert.throws(()=>insertClaim.run(randomUUID(),user,request,token,'f'.repeat(64)),/CS_CLAIM_LIMIT/);
    assert.equal(db.prepare('SELECT id FROM active_bank_classifications WHERE user_id=? AND bank_id=?').get(user,credit).id,classification);
    assert.deepEqual(reconcile(filename,user),{
      foreignKeyErrors:0,unbalancedJournals:0,accountMismatches:0,bankMismatches:0,requestMismatches:0,
    });
    db.prepare('UPDATE accounts SET balance=0 WHERE user_id=? AND id=?').run(user,income);
    assert.equal(reconcile(filename,user).accountMismatches,1);
  } finally {
    db.close();
    rmSync(directory,{recursive:true,force:true});
  }
});
