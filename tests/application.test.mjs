import { createHash, createHmac, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { Miniflare } from 'miniflare';

let runtime, db, userId;
const sql = (query, ...values) => db.prepare(query).bind(...values);
const now = Date.now();
const origin = 'https://cardsplit.test';
const hash = (value) => createHash('sha256').update(value).digest('hex');
const appKey = randomBytes(32).toString('base64url');
const oauthTestKey = Buffer.from(hkdfSync('sha256', Buffer.from(appKey,'base64url'), Buffer.alloc(0), 'cardsplit-oauth-cookie-v1', 32));
const rateKey = (group, minute, subject) => createHmac('sha256', appKey)
  .update(JSON.stringify([group, minute, subject])).digest('hex');
let googleJwk;
const googleExchanges = new Map();
let sessionToken;
const oauthCookieName = '__Host-cs-oauth';

function testLoginCookie(issuedAt = Date.now(), key = oauthTestKey) {
  const state = randomBytes(32).toString('base64url');
  const payload = {state, nonce:randomBytes(32).toString('base64url'), verifier:randomBytes(32).toString('base64url'), issuedAt};
  const protectedHeader = Buffer.from(JSON.stringify({alg:'HS256',typ:'cardsplit-oauth-state'})).toString('base64url');
  const input = protectedHeader+'.'+Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256',key).update(input).digest('base64url');
  return {state, cookie:oauthCookieName+'='+input+'.'+signature};
}

async function simulateGoogle(request) {
  if (request.method==='GET' && request.url==='https://www.googleapis.com/oauth2/v3/certs') {
    return Response.json({keys:[googleJwk]});
  }
  if (request.method==='POST' && request.url==='https://oauth2.googleapis.com/token') {
    const form = new URLSearchParams(await request.text());
    const exchange = googleExchanges.get(form.get('code'));
    if (exchange) return exchange(form);
    return Response.json({error:'invalid_grant'},{status:400});
  }
  throw new Error('Unexpected outbound request');
}

before(async () => {
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), contents: `import worker from './src/index';
      export default { ...worker, async fetch(req, env, ctx) {
        if (new URL(req.url).pathname === '/__test/cron') {
          await worker.scheduled({},env); return new Response(null, {status: 204});
        }
        const access = req.headers.get('X-Test-D1');
        if (access === 'none' || access === 'read-only') {
          const restricted = {
            prepare(query) {
              if (access !== 'read-only' || !query.trimStart().startsWith('SELECT ')) {
                throw new Error('Unexpected D1 access');
              }
              return env.DB.prepare(query);
            },
          };
          return worker.fetch(req,{ ...env, DB:restricted },ctx);
        }
        if (req.headers.get('X-Test-D1') === 'lost-commit-and-read') {
          const injected = {
            prepare(query) {
              if (query.startsWith('SELECT request_hash FROM journal_entries')) {
                throw new Error('Network connection lost');
              }
              return env.DB.prepare(query);
            },
            async batch(statements) {
              await env.DB.batch(statements);
              throw new Error('Network connection lost');
            },
          };
          return worker.fetch(req,{ ...env, DB:injected },ctx);
        }
        return worker.fetch(req,env,ctx);
      } };` },
    platform: 'browser', conditions: ['workerd','worker','browser'], external: ['node:*'],
    bundle: true, format: 'esm', write: false,
  });
  runtime = new Miniflare({ modules: true, script: bundle.outputFiles[0].text, compatibilityDate: '2026-07-30',
    compatibilityFlags: ['nodejs_compat'], d1Databases: ['DB'], outboundService:simulateGoogle,
    bindings: { APP_HMAC_KEY: appKey, ORIGIN: origin, GOOGLE_CLIENT_ID: 'test-client',
      GOOGLE_CLIENT_SECRET: 'test-secret', GOOGLE_OWNER_SUBJECT: 'owner-subject', UPI_VPA: 'example@bank' },
  });
  db = await runtime.getD1Database('DB');
  for (const migration of (await readdir(new URL('../migrations/', import.meta.url))).filter((name) => name.endsWith('.sql')).sort()) {
    const contents = await readFile(new URL('../migrations/' + migration, import.meta.url), 'utf8');
    await db.batch(contents.split('--> statement-breakpoint').map((text) => text.trim()).filter(Boolean).map((text) => db.prepare(text)));
  }
  userId = randomUUID();
  await sql('INSERT INTO users (id,google_subject,created_at) VALUES (?,?,?)', userId, 'owner-subject', now).run();
  sessionToken = randomBytes(32).toString('base64url');
  await sql('INSERT INTO sessions (id,user_id,token_hash,created_at,expires_at) VALUES (?,?,?,?,?)',
    randomUUID(),userId,hash(sessionToken),now,now+600_000).run();
});

after(async () => { await runtime?.dispose(); });

async function account(kind) {
  const id = randomUUID();
  await sql('INSERT INTO accounts (id,user_id,kind,name,created_at) VALUES (?,?,?,?,?)', id, userId, kind, kind, now).run();
  return id;
}
test('owner singleton, masked card data, and append-only audit are enforced', async () => {
  await assert.rejects(sql('INSERT INTO users (id,google_subject,created_at) VALUES (?,?,?)', randomUUID(), 'other', now).run(), /UNIQUE/);
  const card = await account('card_liability');
  await assert.rejects(sql('INSERT INTO cards VALUES (?,?,?,?,?)', randomUUID(), userId, card, '1234567812345678', now).run(), /CHECK/);
  await sql('INSERT INTO cards VALUES (?,?,?,?,?)', randomUUID(), userId, card, '1234', now).run();
  await assert.rejects(sql('DELETE FROM audit_logs WHERE user_id=?', userId).run(), /CS_CONFLICT/);
  assert.deepEqual((await sql('PRAGMA foreign_key_check').all()).results, []);
});

test('credential rows store only a hash and revocation is audited once', async () => {
  const id = randomUUID();
  await sql('INSERT INTO api_credentials (id,user_id,token_hash,created_at,expires_at) VALUES (?,?,?,?,?)',
    id, userId, 'a'.repeat(64), now, now + 1000).run();
  for (let i = 0; i < 2; i++) {
    await sql('UPDATE api_credentials SET revoked_at=COALESCE(revoked_at,?) WHERE user_id=? AND id=?', now, userId, id).run();
  }
  assert.equal(await sql("SELECT COUNT(*) AS n FROM audit_logs WHERE user_id=? AND subject_id=? AND action='credential.revoked'", userId, id).first('n'), 1);
});

test('an unbalanced journal rolls back, a balanced journal posts once and reverses exactly', async () => {
  const source = await account('bank');
  const destination = await account('expense');
  const id = randomUUID();
  const reverse = randomUUID();
  const hash = 'a'.repeat(64);
  const newEntry = (entry, purpose, reverseOf = null) => sql(`INSERT INTO journal_entries
    (id,user_id,created_at,request_hash,purpose,reverses_id) VALUES (?,?,?,?,?,?)`, entry, userId, now, hash, purpose, reverseOf);
  const line = (entry, no, target, side, amount) => sql('INSERT INTO journal_lines VALUES (?,?,?,?,?,?)',
    userId, entry, no, target, side, amount);
  const post = (entry) => sql("UPDATE journal_entries SET status='posted' WHERE user_id=? AND id=?", userId, entry);
  const balance = (id) => sql('SELECT balance FROM accounts WHERE user_id=? AND id=?', userId, id).first('balance');
  await assert.rejects(db.batch([newEntry(id, 'manual'), line(id, 0, source, 'credit', 500),
    line(id, 1, destination, 'debit', 499), post(id)]), /CS_CONFLICT/);
  assert.equal(await sql('SELECT id FROM journal_entries WHERE user_id=? AND id=?', userId, id).first(), null);
  assert.equal(await balance(source), 0);
  await db.batch([newEntry(id, 'manual'), line(id, 0, source, 'credit', 500),
    line(id, 1, destination, 'debit', 500), post(id)]);
  assert.equal(await balance(source), -500);
  await assert.rejects(line(id, 2, source, 'credit', 1).run(), /CS_CONFLICT/);
  await assert.rejects(db.batch([newEntry(reverse, 'reversal', id), line(reverse, 0, source, 'debit', 499),
    line(reverse, 1, destination, 'credit', 499), post(reverse)]), /CS_CONFLICT/);
  await db.batch([newEntry(reverse, 'reversal', id), line(reverse, 0, source, 'debit', 500),
    line(reverse, 1, destination, 'credit', 500), post(reverse)]);
  assert.equal(await balance(source), 0);
  assert.equal(await balance(destination), 0);
});

let suspenseId;
async function bank(amount, direction, options = {}) {
  suspenseId ??= await account('suspense');
  const id = options.id ?? randomUUID();
  const accountId = options.accountId ?? await account('bank');
  const hash = (id + id).replaceAll('-', '').slice(0, 64);
  await sql('INSERT INTO bank_transactions VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    id,userId,accountId,suspenseId,options.reference ?? null,options.statementKey ?? hash,hash,direction,amount,amount,now,now).run();
  return { id, accountId };
}
test('bank uniqueness, suspense, refund caps, and transfer pairing', async () => {
  const purchase = await bank(150_000, 'debit', { reference: '1'.repeat(64) });
  await assert.rejects(bank(150_000, 'debit', { accountId: purchase.accountId, reference: '1'.repeat(64) }), /UNIQUE/);
  const target = await account('expense');
  const classify = (bankId, kind, original = null) => sql('INSERT INTO bank_classifications VALUES (?,?,?,?,?,?,?,?)',
    randomUUID(), userId, bankId, target, original, '0'.repeat(64), now, kind).run();
  await classify(purchase.id, 'expense');
  const refund = await bank(100_000, 'credit');
  await classify(refund.id, 'refund', purchase.id);
  const excess = await bank(50_001, 'credit');
  await assert.rejects(classify(excess.id, 'refund', purchase.id), /CS_CONFLICT/);
  assert.equal(await sql('SELECT balance FROM accounts WHERE user_id=? AND id=?', userId, target).first('balance'), 50_000);
  const credit = await bank(11_000, 'credit');
  const debit = await bank(11_000, 'debit');
  await sql('INSERT INTO bank_transfers VALUES (?,?,?,?,?,?)', randomUUID(), userId, credit.id, debit.id, '0'.repeat(64), now).run();
  assert.equal(await sql('SELECT unallocated FROM bank_transactions WHERE user_id=? AND id=?', userId, credit.id).first('unallocated'), 0);
});

test('a candidate alert has no journal effect and cannot be linked to a credit of a different amount', async () => {
  const credential = randomUUID();
  const event = randomUUID();
  await sql('INSERT INTO api_credentials (id,user_id,token_hash,created_at,expires_at) VALUES (?,?,?,?,?)',
    credential,userId,'2'.repeat(64),now,now+1000).run();
  await sql(`INSERT INTO incoming_events
    (id,user_id,credential_id,content_hash,created_at,channel,direction,amount,last4) VALUES (?,?,?,?,?,'sms','credit',500,'1234')`,
    event,userId,credential,'3'.repeat(64),now).run();
  await assert.rejects(sql(`INSERT INTO incoming_events (id,user_id,credential_id,content_hash,created_at,channel)
    VALUES (?,?,?,?,?,'sms')`, randomUUID(),userId,credential,'3'.repeat(64),now).run(), /UNIQUE/);
  await sql("UPDATE incoming_events SET status='candidate' WHERE user_id=? AND id=? AND status='queued'",userId,event).run();
  assert.equal(await sql('SELECT id FROM journal_entries WHERE user_id=? AND id=?',userId,event).first(), null);
  const wrong = await bank(501,'credit');
  await assert.rejects(sql('INSERT INTO bank_event_links VALUES (?,?,?)',userId,wrong.id,event).run(),/CS_CONFLICT/);
  const right = await bank(500,'credit');
  await sql('INSERT INTO bank_event_links VALUES (?,?,?)',userId,right.id,event).run();
});

function request(path, { method = 'GET', body, owner = false, headers = {} } = {}) {
  return runtime.dispatchFetch(origin + path, {
    method,
    redirect: 'manual',
    headers: {
      'CF-Connecting-IP': '192.0.2.15',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(owner ? { Origin: origin, Cookie: '__Host-cs-session=' + sessionToken } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
async function expectStatus(response, status) {
  const content = await response.text();
  assert.equal(response.status, status, content);
  return content && response.headers.get('content-type')?.includes('json') ? JSON.parse(content) : content;
}
async function rateBuckets() {
  return (await sql('SELECT bucket_key,count,expires_at FROM pay_rate_limits ORDER BY bucket_key').all()).results;
}
async function oauthStates() {
  return (await sql('SELECT state_hash,nonce_hash,expires_at FROM oauth_states ORDER BY state_hash').all()).results;
}
async function makeRequest(creditAccountId, amount = 150_000, participantId) {
  const id = randomUUID();
  await expectStatus(await request('/api/payment-requests', { method:'POST', owner:true, body:{
    id, creditAccountId, requestedAmount:amount, payeeDisplayName:'Owner', description:'Dinner <script>alert(1)</script>', participantId,
  } }),201);
  return id;
}
const selectRemaining = (id) => sql('SELECT remaining FROM payment_requests WHERE user_id=? AND id=?',userId,id).first('remaining');
const postMatch = (requestId, bankId, amount, id = randomUUID(), claimId) => request('/api/payment-requests/'+requestId+'/matches',
  { method:'POST', owner:true, body:{ id, bankId, amount, claimId } });

test('split rounding conserves paise and the linked request cannot change a participant share', async () => {
  const purchase = await bank(100,'debit');
  const expense = await account('expense');
  const receivable = await account('receivable');
  await expectStatus(await request('/api/bank/'+purchase.id+'/classification',{ method:'POST',owner:true,
    body:{ id:randomUUID(),kind:'expense',targetAccountId:expense } }),201);
  const id = randomUUID();
  const participants = [{ id:randomUUID(),name:'A',weight:1 },{ id:randomUUID(),name:'B',weight:1 }];
  const data = await expectStatus(await request('/api/splits',{ method:'POST',owner:true,
    body:{ id,bankId:purchase.id,receivableId:receivable,ownerWeight:1,participants } }),201);
  assert.equal(data.ownerShare,34);
  assert.deepEqual(data.shares,[33,33]);
  assert.equal(await sql('SELECT balance FROM accounts WHERE user_id=? AND id=?',userId,receivable).first('balance'),66);
  await expectStatus(await request('/api/payment-requests',{ method:'POST',owner:true,body:{
    id:randomUUID(),participantId:participants[0].id,creditAccountId:receivable,requestedAmount:34,payeeDisplayName:'Owner',description:'Dinner',
  } }),409);
  await makeRequest(receivable,33,participants[0].id);
});

test('public responses are minimal, escape markup and enforce expiry, revocation, and claim trust', async () => {
  const equity = await account('equity');
  const id = await makeRequest(equity);
  const issuance = await request('/api/payment-requests/'+id+'/tokens',{ method:'POST',owner:true,body:{} });
  const token = await expectStatus(issuance,201);
  assert.match(token.svg,/<svg/);
  const path = new URL(token.url).pathname;
  const publicResponse = await request(path);
  assert.equal(publicResponse.headers.get('Cache-Control'),'no-store');
  assert.equal(publicResponse.headers.get('Referrer-Policy'),'no-referrer');
  const page = await expectStatus(publicResponse,200);
  assert.deepEqual(Object.keys(page).sort(), ['description','payeeDisplayName','referenceCode','remainingBalance','requestedAmount','status'].sort());
  const html = await expectStatus(await request(path,{headers:{Accept:'text/html'}}),200);
  assert.match(html,/&lt;script&gt;/);
  assert.doesNotMatch(html,/<script>/);
  await expectStatus(await request(path,{method:'POST',body:{utr:'123456789012'}}),202);
  await expectStatus(await request(path,{method:'POST',body:{utr:'123456789012'}}),202);
  const claim = await sql('SELECT id FROM payment_claims WHERE user_id=? AND request_id=?',userId,id).first('id');
  const claims = await sql('SELECT COUNT(*) AS n FROM payment_claims WHERE user_id=? AND request_id=?',userId,id).first('n');
  assert.equal(claims,1);
  assert.equal(await selectRemaining(id),150_000);
  const wrongCredit = await bank(150_000,'credit');
  await expectStatus(await postMatch(id,wrongCredit.id,150_000,randomUUID(),claim),409);
  assert.equal(await selectRemaining(id),150_000);
  const qr = await request('/api/payment-requests/'+id+'/upi-qr',{owner:true});
  assert.match(await expectStatus(qr,200),/<svg/);
  await expectStatus(await request('/api/payment-requests/'+id+'/tokens/'+token.id,{method:'DELETE',owner:true}),204);
  await expectStatus(await request(path),404);
  await expectStatus(await request(path,{method:'POST',body:{utr:'123456789012'}}),404);
  const expired = randomBytes(32).toString('base64url');
  await sql('INSERT INTO payment_tokens VALUES (?,?,?,?,?,?,NULL)', randomUUID(),userId,id,hash(expired),now-10_000,now-1000).run();
  await expectStatus(await request('/pay/'+expired),404);
});

test('actual allocation routes race at both caps, reconcile retry, and reverse exactly once', async () => {
  const equity = await account('equity');
  const first = await makeRequest(equity);
  const second = await makeRequest(equity);
  const { id: credit } = await bank(150_000,'credit');
  const a = randomUUID(), b = randomUUID();
  const result = await Promise.all([postMatch(first,credit,100_000,a),postMatch(second,credit,100_000,b)]);
  assert.deepEqual(result.map((r) => r.status).sort(),[201,409]);
  const won = result[0].status === 201 ? { match:a, requestId:first } : { match:b, requestId:second };
  await expectStatus(await postMatch(won.requestId,credit,100_000,won.match),201);
  await expectStatus(await postMatch(won.requestId,credit,100_001,won.match),409);
  const credit2 = await bank(100_000,'credit');
  await expectStatus(await postMatch(won.requestId,credit2.id,50_001),409);
  assert.equal(await selectRemaining(won.requestId),50_000);
  assert.equal(await sql('SELECT unallocated FROM bank_transactions WHERE user_id=? AND id=?',userId,credit2.id).first('unallocated'),100_000);
  const reverse = randomUUID();
  const undo = (id) => request('/api/matches/'+won.match+'/reversal',{ method:'POST',owner:true,body:{id} });
  await expectStatus(await undo(reverse),201);
  await expectStatus(await undo(reverse),201);
  await expectStatus(await undo(randomUUID()),409);
  assert.equal(await selectRemaining(won.requestId),150_000);
  assert.equal(await sql('SELECT unallocated FROM bank_transactions WHERE user_id=? AND id=?',userId,credit).first('unallocated'),150_000);
  assert.equal(await sql('SELECT balance FROM accounts WHERE user_id=? AND id=?',userId,equity).first('balance'),0);
});

test('ingestion auth, masking, bounds, queue overlap, confirmation and matching are end-to-end', async () => {
  await expectStatus(await request('/api/credentials',{method:'POST',body:{}}),401);
  await expectStatus(await request('/api/credentials',{method:'POST',owner:true,headers:{Origin:'https://other.test'},body:{}}),403);
  const credential = await expectStatus(await request('/api/credentials',{method:'POST',owner:true,body:{}}),201);
  const submit = (text) => request('/ingest',{ method:'POST',headers:{Authorization:'Bearer '+credential.token},body:{channel:'sms',text} });
  const secretPayload = 'OTP 912345. Card 1234567890123456, CVV 184';
  await expectStatus(await submit(secretPayload),202);
  await expectStatus(await submit('x'.repeat(16_000)),413);
  const attempt = 'INR 1500.00 CREDIT A/C X1234 UTR 111222333444';
  await Promise.all([submit(attempt),submit(attempt)].map(async (res) => expectStatus(await res,202)));
  await Promise.all([request('/__test/cron'),request('/__test/cron')].map(async (res) => expectStatus(await res,204)));
  const stored = (await sql('SELECT * FROM incoming_events WHERE user_id=? AND credential_id=? ORDER BY status',userId,credential.id).all()).results;
  assert.equal(stored.length,2);
  assert.equal(stored[0].status,'candidate');
  assert.equal(stored[0].amount,150_000);
  assert.equal(stored[0].last4,'1234');
  assert.equal(stored[1].status,'unrecognized');
  assert.doesNotMatch(JSON.stringify(stored),/912345|1234567890123456|111222333444/);
  const equity = await account('equity');
  const pay = await makeRequest(equity);
  await expectStatus(await postMatch(pay,stored[0].id,150_000),409);
  const token = await expectStatus(await request('/api/payment-requests/'+pay+'/tokens',{method:'POST',owner:true,body:{}}),201);
  await expectStatus(await request(new URL(token.url).pathname,{method:'POST',body:{utr:'111222333444'}}),202);
  assert.equal(await selectRemaining(pay),150_000);
  const confirmed = { id:randomUUID(),accountId:await account('bank'),suspenseId,amount:150_000,direction:'credit',
    statementKey:'statement-2026-entry-7',bankReference:'111222333444',occurredAt:now,eventId:stored[0].id };
  const confirm = (body) => request('/api/bank/confirm',{method:'POST',owner:true,body});
  await expectStatus(await confirm(confirmed),201);
  await expectStatus(await confirm(confirmed),201);
  await expectStatus(await confirm({ ...confirmed,id:randomUUID() }),409);
  const claim = await sql('SELECT id FROM payment_claims WHERE user_id=? AND request_id=?',userId,pay).first('id');
  await expectStatus(await postMatch(pay,confirmed.id,150_000,randomUUID(),claim),201);
  assert.equal(await selectRemaining(pay),0);
  await expectStatus(await request('/api/credentials/'+credential.id,{method:'DELETE',owner:true}),204);
  await expectStatus(await submit(attempt),401);
});

test('Google OAuth enforces nonce and owner subject, and Google rejects a replayed code', async () => {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  googleJwk = { ...await exportJWK(publicKey), kid:'test-key', alg:'RS256', use:'sig' };
  async function loginAs(subject, wrongNonce = false) {
    const before = await oauthStates();
    const start = await request('/auth/google',{headers:{'X-Test-D1':'none'}});
    assert.equal(start.status,302);
    assert.equal(start.headers.get('Cache-Control'),'no-store');
    const cookies = start.headers.getSetCookie();
    assert.equal(cookies.length,1);
    for (const attribute of ['HttpOnly','Secure','SameSite=Lax','Max-Age=300','Path=/']) assert.ok(cookies[0].includes(attribute));
    assert.ok(cookies[0].startsWith(oauthCookieName+'='));
    const sentCookie = cookies[0].split(';')[0];
    const signedPayload = JSON.parse(Buffer.from(sentCookie.split('.')[1],'base64url').toString('utf8'));
    const params = new URL(start.headers.get('Location')).searchParams;
    assert.equal(params.get('state'),signedPayload.state);
    assert.equal(params.get('code_challenge'),createHash('sha256').update(signedPayload.verifier).digest('base64url'));
    const token = await new SignJWT({ nonce:wrongNonce ? 'wrong' : params.get('nonce') }).setProtectedHeader({alg:'RS256',kid:'test-key'})
      .setIssuer('https://accounts.google.com').setAudience('test-client').setSubject(subject).setIssuedAt().setExpirationTime('5m').sign(privateKey);
    const code = randomUUID();
    let exchanges = 0;
    googleExchanges.set(code,(form)=>{
      assert.equal(form.get('code_verifier'),signedPayload.verifier);
      exchanges++;
      return exchanges===1 ? Response.json({id_token:token}) : Response.json({error:'invalid_grant'},{status:400});
    });
    const path = '/auth/google/callback?code='+code+'&state='+params.get('state');
    const response = await request(path,{headers:{Cookie:sentCookie}});
    assert.equal(exchanges,1);
    assert.ok(response.headers.getSetCookie().some((line)=>line.startsWith(oauthCookieName+'=') && line.includes('Max-Age=0')));
    assert.deepEqual(await oauthStates(),before);
    return {response,path,sentCookie,exchanges:()=>exchanges};
  }
  await expectStatus((await loginAs('other-subject')).response,401);
  await expectStatus((await loginAs('owner-subject',true)).response,401);
  const valid = await loginAs('owner-subject');
  assert.equal(valid.response.status,302);
  assert.ok(valid.response.headers.getSetCookie().some((line)=>line.startsWith('__Host-cs-session=') && line.includes('Secure')));
  await expectStatus(await request(valid.path,{headers:{Cookie:valid.sentCookie,'X-Test-D1':'none'}}),401);
  assert.equal(valid.exchanges(),2);
});

test('public claim rate limiter refuses the ninth submission in one source bucket', async () => {
  const id = await makeRequest(await account('equity'));
  const token = await expectStatus(await request('/api/payment-requests/'+id+'/tokens',{method:'POST',owner:true,body:{}}),201);
  const path = new URL(token.url).pathname;
  const before = await rateBuckets();
  const call = () => request(path,{method:'POST',body:{utr:'123456789012'},headers:{'CF-Connecting-IP':'192.0.2.99'}});
  for (let i=0; i<8; i++) await expectStatus(await call(),202);
  const limited = await call();
  await expectStatus(limited,429);
  assert.equal(limited.headers.get('Retry-After'),'60');
  assert.deepEqual(await rateBuckets(),before);
});

test('invalid public claims return 404 without D1 writes', async () => {
  const before = await rateBuckets();
  const states = await oauthStates();
  const body = {utr:'123456789012'};
  await expectStatus(await request('/pay/invalid',{method:'POST',body,headers:{'X-Test-D1':'none'}}),404);
  const unknown = randomBytes(32).toString('base64url');
  await expectStatus(await request('/pay/'+unknown,{method:'POST',body,headers:{'X-Test-D1':'read-only'}}),404);
  assert.deepEqual(await rateBuckets(),before);
  assert.deepEqual(await oauthStates(),states);
});

test('OAuth rejects missing state, missing cookie, and state mismatch before D1 or Google', async () => {
  const {state,cookie} = testLoginCookie();
  const other = testLoginCookie();
  const code = randomUUID();
  const path = '/auth/google/callback?code='+code+'&state='+state;
  const before = await rateBuckets();
  const states = await oauthStates();
  let exchanges = 0;
  googleExchanges.set(code,()=>{ exchanges++; return Response.json({error:'invalid_grant'},{status:400}); });
  await expectStatus(await request('/auth/google/callback?code='+code,{headers:{'X-Test-D1':'none',Cookie:cookie}}),401);
  await expectStatus(await request(path,{headers:{'X-Test-D1':'none'}}),401);
  await expectStatus(await request(path,{headers:{'X-Test-D1':'none',Cookie:other.cookie}}),401);
  assert.equal(exchanges,0);
  assert.deepEqual(await rateBuckets(),before);
  assert.deepEqual(await oauthStates(),states);
});

test('OAuth rejects tampered, expired and future-dated cookies before D1 or Google', async () => {
  const fresh = testLoginCookie();
  const [header,payload,signature] = fresh.cookie.split('.');
  const fields = JSON.parse(Buffer.from(payload,'base64url').toString('utf8'));
  fields.nonce = randomBytes(32).toString('base64url');
  const tampered = {state:fresh.state,cookie:header+'.'+Buffer.from(JSON.stringify(fields)).toString('base64url')+'.'+signature};
  const expired = testLoginCookie(Date.now()-301_000);
  const future = testLoginCookie(Date.now()+60_000);
  const states = await oauthStates();
  const before = await rateBuckets();
  const code = randomUUID();
  let exchanges = 0;
  googleExchanges.set(code,()=>{ exchanges++; return Response.json({error:'invalid_grant'},{status:400}); });
  for (const {state,cookie} of [tampered,expired,future]) {
    await expectStatus(await request('/auth/google/callback?code='+code+'&state='+state,{headers:{'X-Test-D1':'none',Cookie:cookie}}),401);
  }
  assert.equal(exchanges,0);
  assert.deepEqual(await rateBuckets(),before);
  assert.deepEqual(await oauthStates(),states);
});

test('OAuth rejects a cookie signed with the raw app HMAC key before D1 or Google', async () => {
  const {state,cookie} = testLoginCookie(Date.now(),Buffer.from(appKey,'base64url'));
  const code = randomUUID();
  let exchanges = 0;
  googleExchanges.set(code,()=>{ exchanges++; return Response.json({error:'invalid_grant'},{status:400}); });
  await expectStatus(await request('/auth/google/callback?code='+code+'&state='+state,{headers:{'X-Test-D1':'none',Cookie:cookie}}),401);
  assert.equal(exchanges,0);
});

test('OAuth starts write no D1 rows and the ninth request returns 429', async () => {
  const before = await rateBuckets();
  const states = await oauthStates();
  const call = () => request('/auth/google',{headers:{'CF-Connecting-IP':'192.0.2.71','X-Test-D1':'none'}});
  for (let i=0; i<8; i++) await expectStatus(await call(),302);
  await expectStatus(await call(),429);
  assert.deepEqual(await oauthStates(),states);
  assert.deepEqual(await rateBuckets(),before);
});

test('OAuth callback limits the thirteenth request without clearing its cookie', async () => {
  const cookies = Array.from({length:13},()=>testLoginCookie());
  const states = await oauthStates();
  const before = await rateBuckets();
  let exchanges=0;
  googleExchanges.set('test-code',()=>{ exchanges++; return Response.json({error:'invalid_grant'},{status:400}); });
  const call = ({state,cookie}) => request('/auth/google/callback?code=test-code&state='+state,{headers:{
    'CF-Connecting-IP':'192.0.2.72','X-Test-D1':'none',Cookie:cookie,
  }});
  for (const login of cookies.slice(0,12)) await expectStatus(await call(login),401);
  const limited = await call(cookies[12]);
  await expectStatus(limited,429);
  assert.equal(exchanges,12);
  assert.deepEqual(limited.headers.getSetCookie(),[]);
  assert.deepEqual(await oauthStates(),states);
  assert.deepEqual(await rateBuckets(),before);
});

test('public payment reads leave D1 rate buckets untouched', async () => {
  const id = await makeRequest(await account('equity'));
  const token = await expectStatus(await request('/api/payment-requests/'+id+'/tokens',{method:'POST',owner:true,body:{}}),201);
  const before = await rateBuckets();
  const path = new URL(token.url).pathname;
  await expectStatus(await request(path),200);
  await expectStatus(await request(path,{headers:{Accept:'text/html'}}),200);
  await expectStatus(await request('/pay/'+randomBytes(32).toString('base64url')),404);
  assert.deepEqual(await rateBuckets(),before);
});

test('claim cap is atomic per token and owner counts include claims beyond the page', async () => {
  const id = await makeRequest(await account('equity'));
  const url = '/api/payment-requests/'+id;
  const token = await expectStatus(await request(url+'/tokens',{method:'POST',owner:true,body:{}}),201);
  const path = new URL(token.url).pathname;
  const insertClaim = (tokenId, claimId, reference) => sql('INSERT INTO payment_claims VALUES (?,?,?,?,?,?)',
    claimId,userId,id,tokenId,hash(reference),now);
  const seedClaims = (tokenId, size) => db.batch(Array.from({ length:size }, (_,i) =>
    insertClaim(tokenId,randomUUID(),tokenId+':'+i)));
  await seedClaims(token.id,19);
  const sendClaim = (utr) => request(path,{ method:'POST',body:{utr},headers:{'CF-Connecting-IP':'192.0.2.46'} });
  const references = ['100000000001','100000000002'];
  const attempts = await Promise.all(references.map(sendClaim));
  assert.deepEqual(attempts.map((response)=>response.status).sort(),[202,409]);
  const lost = attempts.find((response)=>response.status===409);
  assert.deepEqual(await expectStatus(lost,409),{error:'claim_limit_reached'});
  await expectStatus(await sendClaim(references[attempts.findIndex((response)=>response.status===202)]),202);
  const rejectedId = randomUUID();
  await assert.rejects(insertClaim(token.id,rejectedId,'above-cap').run(),/CS_CLAIM_LIMIT/);
  assert.equal(await sql('SELECT id FROM audit_logs WHERE user_id=? AND subject_id=?',userId,rejectedId).first(),null);
  const existing = await expectStatus(await request(url,{owner:true}),200);
  assert.equal(existing.claimCount,20);
  assert.equal(existing.claims.length,20);
  assert.equal(existing.remainingBalance,150_000);
  for (const size of [20,20,20,20,1]) {
    const second = await expectStatus(await request(url+'/tokens',{method:'POST',owner:true,body:{}}),201);
    await seedClaims(second.id,size);
  }
  const paged = await expectStatus(await request(url,{owner:true}),200);
  assert.equal(paged.claims.length,100);
  assert.equal(paged.claimCount,101);
});

test('ingest enforces ten attempts per credential per minute without counting anonymous requests', async () => {
  const issue = async () => expectStatus(await request('/api/credentials',{method:'POST',owner:true,body:{}}),201);
  const first = await issue();
  const second = await issue();
  const invalid = randomBytes(32).toString('base64url');
  const submit = (token) => request('/ingest',{method:'POST',body:{channel:'sms',text:'candidate'},
    headers:token ? {Authorization:'Bearer '+token} : {}});
  const before = await rateBuckets();
  for (const headers of [{'X-Test-D1':'none'},{'X-Test-D1':'none',Authorization:'Bearer malformed'}]) {
    await expectStatus(await request('/ingest',{method:'POST',body:{channel:'sms',text:'candidate'},headers}),401);
  }
  for (let batch=0;batch<12;batch++) {
    await Promise.all(Array.from({length:10}, async (_,i) => expectStatus(await submit(i%2 ? invalid : null),401)));
  }
  assert.deepEqual(await rateBuckets(),before);
  await expectStatus(await submit(first.token),202);
  async function seedCount(count) {
    const minute = Math.floor(Date.now() / 60_000);
    for (const window of [minute,minute+1]) {
      await sql(`INSERT INTO pay_rate_limits VALUES (?,?,?) ON CONFLICT(bucket_key) DO UPDATE SET count=excluded.count`,
        rateKey('ingest',window,first.id),count,(window+2)*60_000).run();
    }
  }
  await seedCount(9);
  await expectStatus(await submit(first.token),202);
  await seedCount(10);
  const atMinuteCap = await rateBuckets();
  await expectStatus(await submit(first.token),429);
  assert.deepEqual(await rateBuckets(),atMinuteCap);
  await expectStatus(await submit(second.token),202);
});

test('the 301st ingest in a UTC day returns 429 without advancing either bucket or limiting another credential', async () => {
  const issue = async () => expectStatus(await request('/api/credentials',{method:'POST',owner:true,body:{}}),201);
  const first = await issue();
  const second = await issue();
  const utcDay = Math.floor(Date.now()/86_400_000);
  const oldKey = rateKey('ingest-daily',utcDay-1,first.id);
  const currentKey = rateKey('ingest-daily',utcDay,first.id);
  await sql('INSERT INTO pay_rate_limits VALUES (?,?,?)',oldKey,300,(utcDay+1)*86_400_000).run();
  await sql('INSERT INTO pay_rate_limits VALUES (?,?,?)',currentKey,299,(utcDay+2)*86_400_000).run();
  const submit = (token,text) => request('/ingest',{method:'POST',body:{channel:'sms',text},headers:{Authorization:'Bearer '+token}});
  const replies = await Promise.all([submit(first.token,'final daily slot'),submit(first.token,'daily slot contender')]);
  assert.deepEqual(replies.map((reply)=>reply.status).sort(),[202,429]);
  const capped = await rateBuckets();
  assert.equal(capped.find((bucket)=>bucket.bucket_key===currentKey).count,300);
  assert.equal(capped.find((bucket)=>bucket.bucket_key===oldKey).count,300);
  assert.deepEqual(await expectStatus(await submit(first.token,'past the daily cap'),429),{error:'rate_limited'});
  assert.deepEqual(await rateBuckets(),capped);
  await expectStatus(await submit(second.token,'separate credential'),202);
});

test('label screening accepts dates and rupee amounts and rejects nine-digit identifiers and secret codes', async () => {
  for (const name of ['Trip 2026-12-04','Rent 1,20,000','Groceries ₹1,200']) {
    await expectStatus(await request('/api/accounts',{method:'POST',owner:true,body:{kind:'expense',name}}),201);
  }
  for (const name of ['123456789','12345678901','4111 1111 1111 1111','1234-5678-9012','OTP 123456','CVV 123','PIN 1234']) {
    await expectStatus(await request('/api/accounts',{method:'POST',owner:true,body:{kind:'expense',name}}),400);
  }
});

test('credential last_used_at changes only after a successful ingest', async () => {
  const credential = await expectStatus(await request('/api/credentials',{method:'POST',owner:true,body:{}}),201);
  const lastUsed = () => sql('SELECT last_used_at FROM api_credentials WHERE user_id=? AND id=?',userId,credential.id).first('last_used_at');
  const send = (body) => request('/ingest',{method:'POST',body,headers:{Authorization:'Bearer '+credential.token}});
  assert.equal(await lastUsed(),null);
  await expectStatus(await send({channel:'sms',text:'last-use test'}),202);
  const accepted = await lastUsed();
  assert.ok(Number.isSafeInteger(accepted) && accepted>=now);
  await expectStatus(await send({channel:'invalid',text:'last-use test'}),400);
  assert.equal(await lastUsed(),accepted);
  await expectStatus(await request('/api/credentials/'+credential.id,{method:'DELETE',owner:true}),204);
  await expectStatus(await send({channel:'sms',text:'last-use test'}),401);
  assert.equal(await lastUsed(),accepted);
  const listed = await expectStatus(await request('/api/credentials',{owner:true}),200);
  assert.equal(listed.find((item)=>item.id===credential.id).last_used_at,accepted);
});

test('authenticated owner writes reject a non-JSON content type with 415', async () => {
  const result = await expectStatus(await request('/api/accounts',{method:'POST',owner:true,body:{kind:'expense',name:'Expense'},
    headers:{'Content-Type':'text/plain'}}),415);
  assert.deepEqual(result,{error:'json_required'});
});

test('transient commit error and reconciliation failure return 503 and retry safely', async () => {
  const bankId = await account('bank');
  const expenseId = await account('expense');
  const body = {id:randomUUID(),lines:[{accountId:bankId,side:'credit',amount:400},
    {accountId:expenseId,side:'debit',amount:400}]};
  const result = await expectStatus(await request('/api/journals',{method:'POST',owner:true,body,
    headers:{'X-Test-D1':'lost-commit-and-read'}}),503);
  assert.deepEqual(result,{error:'outcome_unknown_retry_same_id'});
  await expectStatus(await request('/api/journals',{method:'POST',owner:true,body}),201);
  assert.equal(await sql('SELECT balance FROM accounts WHERE user_id=? AND id=?',userId,expenseId).first('balance'),400);
});

test('classification reversals reopen suspense, and real chargebacks consume both bank legs', async () => {
  const original = await bank(900,'credit');
  const income = await account('income');
  const cls = randomUUID();
  const classify = (id) => request('/api/bank/'+original.id+'/classification',
    {method:'POST',owner:true,body:{id,kind:'income',targetAccountId:income}});
  await expectStatus(await classify(cls),201);
  await expectStatus(await classify(randomUUID()),409);
  const reverse = randomUUID();
  const undo = () => request('/api/bank/classifications/'+cls+'/reversal',{method:'POST',owner:true,body:{id:reverse}});
  await expectStatus(await undo(),201);
  await expectStatus(await undo(),201);
  assert.equal(await sql('SELECT balance FROM accounts WHERE user_id=? AND id=?',userId,income).first('balance'),0);
  assert.equal(await sql('SELECT unallocated FROM bank_transactions WHERE user_id=? AND id=?', userId, original.id).first('unallocated'),900);
  const chargeback = await bank(900,'debit',{accountId:original.accountId});
  const id = randomUUID();
  await expectStatus(await request('/api/bank/chargebacks',{method:'POST',owner:true,
    body:{id,creditId:original.id,debitId:chargeback.id}}),201);
  assert.equal(await sql('SELECT balance FROM accounts WHERE user_id=? AND id=?',userId,original.accountId).first('balance'),0);
  assert.equal(await sql('SELECT unallocated FROM bank_transactions WHERE user_id=? AND id=?',userId,original.id).first('unallocated'),0);
  await expectStatus(await classify(randomUUID()),409);
});

test('two different confirmed credits racing one request leave the losing credit untouched', async () => {
  const pay = await makeRequest(await account('equity'));
  const credits = [(await bank(100_000,'credit')).id, (await bank(100_000,'credit')).id];
  const results = await Promise.all(credits.map((id) => postMatch(pay,id,100_000)));
  assert.deepEqual(results.map((r)=>r.status).sort(),[201,409]);
  const untouched = credits[results.findIndex((r)=>r.status===409)];
  assert.equal(await sql('SELECT unallocated FROM bank_transactions WHERE user_id=? AND id=?',userId,untouched).first('unallocated'),100_000);
  assert.equal(await selectRemaining(pay),50_000);
});

test('final database reconciles all posted journals and cached account balances', async () => {
  assert.deepEqual((await sql('PRAGMA foreign_key_check').all()).results,[]);
  const journals = await sql("SELECT id FROM journal_entries WHERE user_id=? AND status='posted'",userId).all();
  const lines = await sql(`SELECT l.* FROM journal_lines l JOIN journal_entries j ON j.user_id=l.user_id
    AND j.id=l.journal_entry_id AND j.status='posted' WHERE l.user_id=?`,userId).all();
  const totals = new Map(journals.results.map((j)=>[j.id,0n]));
  const balances = new Map();
  for (const line of lines.results) {
    const signed = BigInt(line.amount) * (line.side==='debit' ? 1n : -1n);
    totals.set(line.journal_entry_id,totals.get(line.journal_entry_id)+signed);
    balances.set(line.account_id,(balances.get(line.account_id) ?? 0n)+signed);
  }
  assert.ok([...totals.values()].every((sum)=>sum===0n));
  const accounts = await sql('SELECT id,balance FROM accounts WHERE user_id=?',userId).all();
  for (const item of accounts.results) assert.equal(BigInt(item.balance),balances.get(item.id) ?? 0n);
});
