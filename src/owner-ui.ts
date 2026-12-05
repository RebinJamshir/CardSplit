// Static owner UI. API values are rendered as text by the client.
export const ownerHtml = `<!doctype html>
<html lang="en" data-theme="dark">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light"><title>CardSplit</title><link rel="stylesheet" href="/assets/owner.css"><script src="/assets/owner.js" defer></script></head>
<body>
<div class="shell">
<aside><a class="brand" href="#home"><span>CS</span> CardSplit</a>
<nav aria-label="Main navigation">
<a href="#home">Overview</a><a href="#activity">Activity</a><a href="#accounts">Accounts</a><a href="#people">People</a><a href="#review">Review</a>
</nav><div class="aside-footer">Private INR workspace</div></aside>
<main>
<header><div><p class="eyebrow">PERSONAL FINANCE</p><h1 id="title">Overview</h1></div><div class="actions"><button id="privacy" aria-pressed="false">Hide amounts</button><button id="theme">Light mode</button><button id="logout" hidden>Sign out</button></div></header>
<div id="status" role="status" aria-live="polite"></div>
<section id="signed-out" class="panel intro" hidden><h2>Sign in to CardSplit</h2><p>Open your private ledger with the configured Google account.</p><a class="primary" href="/auth/google">Sign in with Google</a></section>
<div id="workspace" hidden>
<div id="home" class="view">
<div id="metrics" class="metrics"></div>
<div class="columns"><section class="panel"><div class="panel-heading"><h2>Recent bank activity</h2><a href="#activity">View all</a></div><div id="recent"></div></section>
<section class="panel"><div class="panel-heading"><h2>Accounts</h2><a href="#accounts">View all</a></div><div id="snapshot"></div></section></div>
</div>
<section id="activity" class="view panel" hidden><div class="panel-heading"><h2>Bank activity</h2><label>Direction <select id="direction"><option value="">All</option><option value="credit">Credits</option><option value="debit">Debits</option></select></label></div><div id="transactions"></div><h2 class="section-heading">Journals</h2><div id="journals"></div><div id="journal-detail"></div></section>
<section id="accounts" class="view panel" hidden><h2>Ledger accounts</h2><div id="account-list"></div><form id="account-form"><h3>Create an account</h3><label>Name<input name="name" required maxlength="60" placeholder="e.g. SBI savings"></label><label>Type<select name="kind"><option value="bank">Bank</option><option value="cash">Cash</option><option value="card_liability">Credit card liability</option><option value="expense">Expense</option><option value="income">Income</option><option value="equity">Opening balance / equity</option><option value="suspense">Suspense</option><option value="receivable">Receivable</option></select></label><button class="primary">Create account</button></form>
<form id="journal-form"><h3>Record a balanced entry</h3><label>Debit account<select name="debit" required></select></label><label>Credit account<select name="credit" required></select></label><label>Amount (₹)<input name="amount" required inputmode="decimal" pattern="[0-9]+([.][0-9]{1,2})?" placeholder="0.00"></label><label>Memo<input name="memo" maxlength="120"></label><button class="primary">Post entry</button></form></section>
<section id="people" class="view panel" hidden><h2>Receivables</h2><p>Balances in your receivable accounts reflect amounts posted to the ledger.</p><div id="receivables"></div></section>
<section id="review" class="view panel" hidden><h2>Imported alerts</h2><p>Review incoming alerts against your bank statement.</p><div id="events"></div></section>
</div>
</main>
</div>
</body></html>`;

export const ownerCss = `
:root{--bg:#09090b;--panel:#121214;--border:#27272a;--text:#f4f4f5;--muted:#a1a1aa;--accent:#6ee7b7;--ink:#06271f;--chip:#18181b;color-scheme:dark}
:root[data-theme=light]{--bg:#f6f7f8;--panel:#fff;--border:#dce0e4;--text:#17181c;--muted:#52575e;--accent:#087653;--ink:#fff;--chip:#edf0f2;color-scheme:light}
*{box-sizing:border-box} [hidden]{display:none!important} body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums}
a{color:var(--accent);text-decoration:none} a:hover{text-decoration:underline} :focus-visible{outline:2px solid var(--accent);outline-offset:4px}
.shell{display:grid;grid-template-columns:224px minmax(0,1fr);min-height:100vh}
aside{border-right:1px solid var(--border);padding:26px 18px;display:flex;flex-direction:column;gap:36px} .brand{color:var(--text);font-weight:750;font-size:21px;display:flex;align-items:center;gap:11px}
.brand span{font-size:12px;letter-spacing:.03em;background:var(--accent);color:var(--ink);border-radius:9px;padding:8px}
nav{display:grid;gap:5px} nav a{color:var(--muted);padding:11px 13px;border-radius:8px;font-weight:600}
nav a[aria-current]{background:var(--chip);color:var(--text)} .aside-footer{margin-top:auto;color:var(--muted);font-size:12px}
main{width:100%;max-width:1450px;margin-inline:auto;padding:40px clamp(20px,4vw,62px)}
header,.panel-heading,.row,.actions{display:flex;align-items:center;justify-content:space-between;gap:12px}
header{margin-bottom:24px;flex-wrap:wrap} h1,h2,h3,p{margin:0} h1{font-size:clamp(32px,5vw,46px);line-height:1.1;letter-spacing:-.045em}
h2{font-size:18px;letter-spacing:-.015em} h3{font-size:16px} p,.sub{color:var(--muted)} .eyebrow{font-size:11px;letter-spacing:.15em;font-weight:750;margin-bottom:8px}
button,input,select{font:inherit;color:inherit;background:var(--chip);border:1px solid var(--border);border-radius:8px;padding:10px 12px;min-height:44px}
button{cursor:pointer} button:disabled{opacity:.55;cursor:wait} .primary{display:inline-block;background:var(--accent);color:var(--ink);border:1px solid transparent;border-radius:8px;padding:10px 14px;min-height:44px;font-weight:750}
.metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin-bottom:16px} .panel,.metric{background:var(--panel);border:1px solid var(--border);border-radius:14px;padding:20px}
.metric strong{display:block;margin-top:8px;font-size:clamp(20px,2.5vw,34px);letter-spacing:-.04em;overflow-wrap:anywhere} .columns{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:16px}
.row{border-bottom:1px solid var(--border);padding:13px 0;overflow-wrap:anywhere} .row:last-child{border-bottom:0}
.sub{font-size:13px} .empty{padding:22px 0 8px} .intro{max-width:550px} .intro p{margin:8px 0 18px}
#status:not(:empty){padding:0 0 14px;color:var(--muted)} .section-heading{margin-top:28px}
form{margin-top:23px;padding-top:19px;border-top:1px solid var(--border);display:flex;align-items:end;flex-wrap:wrap;gap:12px} form h3{width:100%}
label{display:grid;gap:5px;color:var(--muted);font-size:13px} .actions{justify-content:start;flex-wrap:wrap}
@media(max-width:1000px){.metrics{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:740px){.shell{display:block} aside{padding:12px 18px;border-right:0;border-bottom:1px solid var(--border)} .aside-footer{display:none} nav{position:fixed;bottom:0;left:0;right:0;z-index:1;grid-template-columns:repeat(5,minmax(0,1fr));background:var(--panel);border-top:1px solid var(--border);padding:5px 3px calc(5px + env(safe-area-inset-bottom));gap:2px;text-align:center} nav a{font-size:12px;padding:13px 1px} main{padding-bottom:90px} .columns{grid-template-columns:1fr} .metric,.panel{padding:14px}}
`;

export const ownerJs = `
const byId = id => document.getElementById(id);
const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });
const assets = new Set(['bank', 'cash']);
const pages = { home: 'Overview', activity: 'Activity', accounts: 'Accounts', people: 'People', review: 'Review' };
let data = { accounts: [], bank: [], events: [], journals: [] };
let privateAmounts = false;
let selectedJournal = null;
let pendingJournal = null;

function node(tag, value, className) {
  const element = document.createElement(tag);
  if (value !== undefined) element.textContent = value;
  if (className) element.className = className;
  return element;
}

function amount(paise) {
  if (privateAmounts) return '••••';
  const value = BigInt(paise);
  const whole = value / 100n;
  const remainder = value < 0n ? -value % 100n : value % 100n;
  const fraction = remainder.toString().padStart(2, '0');
  const signedWhole = value < 0n && whole === 0n ? -0 : whole;
  return money.formatToParts(signedWhole)
    .map(part => part.type === 'fraction' ? fraction : part.value)
    .join('');
}

function title(value) {
  return value.replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase());
}

function go() {
  const route = location.hash.slice(1);
  const active = Object.hasOwn(pages, route) ? route : 'home';
  for (const key of Object.keys(pages)) {
    byId(key).hidden = key !== active;
    const link = document.querySelector('nav a[href="#' + key + '"]');
    if (key === active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  byId('title').textContent = pages[active];
}
window.addEventListener('hashchange', go);
go();

async function api(path, body) {
  const response = await fetch('/api/' + path, {
    cache: 'no-store',
    ...(body === undefined ? {} : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw Object.assign(new Error(result.error || 'request_failed'), { status: response.status });
  }
  return response.status === 204 ? null : response.json();
}

async function list(path) {
  const items = [];
  let after = '';
  for (;;) {
    const page = await api(path + '?after=' + encodeURIComponent(after));
    items.push(...page);
    if (page.length < 100) return items;
    after = page.at(-1).id;
  }
}

function displayRows(target, items, draw, empty) {
  const rows = items.map(draw);
  byId(target).replaceChildren(...(rows.length ? rows : [node('p', empty, 'empty')]));
}

function row(label, detail, end) {
  const element = node('div', undefined, 'row');
  const first = node('div');
  first.append(node('strong', label), node('div', detail, 'sub'));
  element.append(first);
  if (typeof end === 'string') element.append(node('strong', end));
  else if (end) element.append(end);
  return element;
}

function render() {
  const accountName = id => data.accounts.find(account => account.id === id)?.name ?? 'Ledger account';
  const sum = predicate => data.accounts.filter(predicate).reduce((total, item) => total + BigInt(item.balance), 0n);
  const bank = sum(account => assets.has(account.kind));
  const credit = -sum(account => account.kind === 'card_liability');
  const owed = sum(account => account.kind === 'receivable');
  const metrics = [['Net ledger position', bank + owed - credit], ['Bank & cash', bank], ['Credit outstanding', credit], ['Receivables', owed]];
  byId('metrics').replaceChildren(...metrics.map(([name, value]) => {
    const tile = node('div', undefined, 'metric');
    tile.append(node('p', name), node('strong', amount(value)));
    return tile;
  }));
  const accountRow = item => row(item.name, title(item.kind), amount(item.kind === 'card_liability' ? -item.balance : item.balance));
  const bankRow = item => row(accountName(item.account_id),
    date.format(item.occurred_at) + ' · ' + title(item.classification),
    amount(item.direction === 'debit' ? -item.amount : item.amount));
  displayRows('snapshot', data.accounts.filter(item => assets.has(item.kind) || item.kind === 'card_liability').slice(0, 6), accountRow, 'Add a bank, cash or credit account to get started.');
  displayRows('account-list', data.accounts, accountRow, 'No ledger accounts yet.');
  displayRows('receivables', data.accounts.filter(item => item.kind === 'receivable'), accountRow, 'No receivable accounts yet.');
  displayRows('recent', data.bank.slice(0, 6), bankRow, 'Confirmed bank activity will appear here.');
  displayRows('transactions', data.bank.filter(item => !byId('direction').value || byId('direction').value === item.direction), bankRow, 'No matching bank activity.');
  displayRows('events', data.events, item => row(title(item.channel),
    date.format(item.created_at) + ' · ' + title(item.status) + (item.last4 ? ' · •••• ' + item.last4 : ''),
    item.amount == null ? '' : amount(item.direction === 'debit' ? -item.amount : item.amount)), 'No imported alerts.');
  displayRows('journals', data.journals, item => {
    const button = node('button', 'Details');
    button.addEventListener('click', async () => {
      try {
        selectedJournal = await api('journals/' + encodeURIComponent(item.id));
        render();
        byId('journal-detail').scrollIntoView({ block: 'nearest' });
      } catch (error) {
        byId('status').textContent = title(error.message);
      }
    });
    return row(item.memo || title(item.purpose), date.format(item.created_at), button);
  }, 'No posted journals.');
  byId('journal-detail').replaceChildren();
  if (selectedJournal) {
    byId('journal-detail').append(node('h3', 'Journal lines', 'section-heading'));
    for (const line of selectedJournal.lines) {
      byId('journal-detail').append(row(accountName(line.account_id), title(line.side), amount(line.amount)));
    }
  }
  const form = byId('journal-form');
  for (const select of form.querySelectorAll('select')) {
    const selected = select.value;
    select.replaceChildren(new Option('Choose an account', ''), ...data.accounts.map(item => new Option(item.name, item.id)));
    if (data.accounts.some(item => item.id === selected)) select.value = selected;
  }
}

async function refresh() {
  byId('status').textContent = 'Loading ledger…';
  try {
    const [accounts, bank, events, journals] = await Promise.all(['accounts', 'bank', 'events', 'journals'].map(list));
    data = {
      accounts,
      bank: bank.sort((a, b) => b.occurred_at - a.occurred_at),
      events: events.sort((a, b) => b.created_at - a.created_at),
      journals: journals.sort((a, b) => b.created_at - a.created_at),
    };
    render();
    byId('signed-out').hidden = true;
    byId('workspace').hidden = false;
    byId('logout').hidden = false;
    byId('status').textContent = '';
  } catch (error) {
    byId('workspace').hidden = true;
    byId('logout').hidden = true;
    byId('signed-out').hidden = error.status !== 401;
    byId('status').textContent = error.status === 401 ? '' : 'CardSplit could not load. Try refreshing the page.';
  }
}
function submit(formId, save) {
  const form = byId(formId);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      await save(Object.fromEntries(new FormData(form)));
      form.reset();
      await refresh();
    } catch (error) {
      byId('status').textContent = title(error.message);
    } finally {
      button.disabled = false;
    }
  });
}
submit('account-form', fields => api('accounts', { name: fields.name.trim(), kind: fields.kind }));
submit('journal-form', async fields => {
  if (fields.debit === fields.credit) throw new Error('Choose two different accounts');
  const [whole, fraction = ''] = fields.amount.split('.');
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(paise) || paise < 1) throw new Error('Enter a positive amount with up to two decimals');
  const body = {
    ...(fields.memo.trim() ? { memo: fields.memo.trim() } : {}),
    lines: [
      { accountId: fields.debit, side: 'debit', amount: paise },
      { accountId: fields.credit, side: 'credit', amount: paise },
    ],
  };
  const key = JSON.stringify(body);
  if (pendingJournal && pendingJournal.key !== key) throw new Error('Restore the previous entry and retry before changing it');
  pendingJournal ??= { id: crypto.randomUUID(), key };
  try {
    await api('journals', { id: pendingJournal.id, ...body });
    pendingJournal = null;
  } catch (error) {
    if (error.status >= 400 && error.status < 500) pendingJournal = null;
    throw error;
  }
});
byId('direction').addEventListener('change', render);
byId('privacy').addEventListener('click', () => {
  privateAmounts = !privateAmounts;
  byId('privacy').setAttribute('aria-pressed', String(privateAmounts));
  byId('privacy').textContent = privateAmounts ? 'Show amounts' : 'Hide amounts';
  if (!byId('workspace').hidden) render();
});
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  byId('theme').textContent = theme === 'light' ? 'Dark mode' : 'Light mode';
}
try { if (localStorage.getItem('cardsplit-theme') === 'light') applyTheme('light'); } catch {}
byId('theme').addEventListener('click', () => {
  const theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  applyTheme(theme);
  try { localStorage.setItem('cardsplit-theme', theme); } catch {}
});
byId('logout').addEventListener('click', async () => {
  try {
    await api('logout', {});
    location.replace('/');
  } catch {
    byId('status').textContent = 'Sign-out failed. Try again.';
  }
});
refresh();
`;
