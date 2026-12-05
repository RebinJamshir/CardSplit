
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


const config = window.cardSplitConfig;
let session = null;
let isDemo = false;
try {
  session = JSON.parse(sessionStorage.getItem('cardsplit-supabase-session') || 'null');
  isDemo = !session && sessionStorage.getItem('cardsplit-demo-mode') === 'yes';
} catch {}
function saveSession(value) {
  session = value;
  try {
    if (value) sessionStorage.setItem('cardsplit-supabase-session', JSON.stringify(value));
    else sessionStorage.removeItem('cardsplit-supabase-session');
  } catch {}
}
async function supabase(path, payload, token, preference) {
  const response = await fetch(config.url + path, {
    method: payload === undefined ? 'GET' : 'POST',
    cache: 'no-store',
    headers: {
      apikey: config.key,
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(preference ? { Prefer: preference } : {}),
    },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const message = response.status === 409 ? 'Duplicate entry or account' : body.message || body.msg || 'Request failed';
    throw Object.assign(new Error(message), { status: response.status });
  }
  return response.status === 204 ? null : response.json();
}
let refreshing;
async function token() {
  if (!session) throw Object.assign(new Error('Please sign in'), { status: 401 });
  if (session.expires_at * 1000 > Date.now() + 30000) return session.access_token;
  refreshing ??= supabase('/auth/v1/token?grant_type=refresh_token', { refresh_token: session.refresh_token })
    .then(result => { saveSession(result); return result.access_token; })
    .catch(() => {
      saveSession(null);
      throw Object.assign(new Error('Please sign in again'), { status: 401 });
    }).finally(() => { refreshing = null; });
  return refreshing;
}
const seedAccounts = [
  { id: 'bank', name: 'SBI Savings', kind: 'bank' },
  { id: 'card', name: 'Slice Card', kind: 'card_liability' },
  { id: 'friends', name: 'Shared expenses', kind: 'receivable' },
  { id: 'capital', name: 'Opening equity', kind: 'equity' },
  { id: 'food', name: 'Food & dining', kind: 'expense' },
];
const seedJournals = [
  { id: 'opening', debit_id: 'bank', credit_id: 'capital', amount: 9699900, memo: 'Opening deposit', created_at: '2026-12-01T06:00:00Z' },
  { id: 'purchase', debit_id: 'food', credit_id: 'bank', amount: 34900, memo: 'Lunch', created_at: '2026-12-04T06:00:00Z' },
  { id: 'card-use', debit_id: 'food', credit_id: 'card', amount: 1705000, memo: 'Card purchases', created_at: '2026-12-04T07:00:00Z' },
  { id: 'shared', debit_id: 'friends', credit_id: 'capital', amount: 480000, memo: 'Opening receivables', created_at: '2026-12-04T08:00:00Z' },
];
function sampleLedger() {
  try {
    const saved = localStorage.getItem('cardsplit-fictional-ledger-v1');
    if (saved) return JSON.parse(saved);
  } catch {}
  return { accounts: structuredClone(seedAccounts), journals: structuredClone(seedJournals) };
}
let sample = sampleLedger();
function saveSample() {
  try { localStorage.setItem('cardsplit-fictional-ledger-v1', JSON.stringify(sample)); } catch {}
}
function normalize(item) {
  return { ...item, created_at: Date.parse(item.created_at), purpose: 'journal' };
}
function details(item) {
  if (!item) throw Object.assign(new Error('Journal not found'), { status: 404 });
  return { ...item, lines: [
    { account_id: item.debit_id, side: 'debit', amount: item.amount },
    { account_id: item.credit_id, side: 'credit', amount: item.amount },
  ] };
}
function compareJournal(existing, expected) {
  if (!existing || ['debit_id','credit_id','amount','memo'].some(key => existing[key] !== expected[key])) {
    throw Object.assign(new Error('This journal reference already has different values'), { status: 409 });
  }
}
async function api(path, body) {
  if (path === 'logout') {
    if (!isDemo && session) await supabase('/auth/v1/logout?scope=local', {}, await token());
    saveSession(null);
    sessionStorage.removeItem('cardsplit-demo-mode');
    return;
  }
  if (path.startsWith('journals/')) {
    const id = decodeURIComponent(path.slice(9));
    if (isDemo) return details(sample.journals.find(item => item.id === id));
    const rows = await supabase('/rest/v1/cardsplit_journals?id=eq.' + encodeURIComponent(id), undefined, await token());
    return details(rows[0]);
  }
  if (path === 'accounts') {
    if (isDemo) {
      if (sample.accounts.some(item => item.name.toLowerCase() === body.name.toLowerCase())) throw new Error('Account name already exists');
      sample.accounts.push({ ...body, id: crypto.randomUUID() });
      saveSample();
      return;
    }
    return supabase('/rest/v1/cardsplit_accounts', body, await token(), 'return=representation');
  }
  const journal = { id: body.id, debit_id: body.lines[0].accountId, credit_id: body.lines[1].accountId, amount: body.lines[0].amount, memo: body.memo || '' };
  if (journal.amount > 1000000000000) throw Object.assign(new Error('Amount exceeds the per-entry limit'), { status: 400 });
  if (isDemo) {
    const existing = sample.journals.find(item => item.id === journal.id);
    if (existing) compareJournal(existing, journal);
    else sample.journals.push({ ...journal, created_at: new Date().toISOString() });
    saveSample();
    return;
  }
  const bearer = await token();
  const rows = await supabase('/rest/v1/cardsplit_journals?on_conflict=id', journal, bearer, 'resolution=ignore-duplicates,return=representation');
  if (!rows.length) {
    const existing = await supabase('/rest/v1/cardsplit_journals?id=eq.' + encodeURIComponent(journal.id), undefined, bearer);
    compareJournal(existing[0], journal);
  }
}
async function list(path) {
  if (path === 'bank' || path === 'events') return [];
  if (isDemo) {
    if (path === 'journals') return sample.journals.map(normalize);
    return sample.accounts.map(account => ({
      ...account,
      balance: sample.journals.reduce((sum,item) =>
        sum + (item.debit_id === account.id ? BigInt(item.amount) : item.credit_id === account.id ? -BigInt(item.amount) : 0n), 0n).toString(),
    }));
  }
  const bearer = await token();
  const table = path === 'accounts' ? 'cardsplit_balances' : 'cardsplit_journals';
  const items = [];
  let after;
  for (;;) {
    const page = await supabase('/rest/v1/' + table + '?order=id.asc&limit=100' + (after ? '&id=gt.' + encodeURIComponent(after) : ''), undefined, bearer);
    items.push(...page);
    if (page.length < 100) return path === 'journals' ? items.map(normalize) : items;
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
    const bankIds = new Set(accounts.filter(item => item.kind === 'bank' || item.kind === 'cash').map(item => item.id));
    for (const item of journals) {
      for (const direction of ['credit', 'debit']) {
        const id = direction === 'credit' ? item.debit_id : item.credit_id;
        if (bankIds.has(id)) bank.push({ account_id: id, direction, amount: item.amount, occurred_at: item.created_at, classification: item.memo || 'Journal entry' });
      }
    }
    byId('workspace-mode').textContent = isDemo ? 'SAMPLE WORKSPACE' : 'PERSONAL FINANCE';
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
    window.dispatchEvent(new Event('cardsplit:ledger'));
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
submit('login-form', async fields => {
  const result = await supabase('/auth/v1/token?grant_type=password', { email: fields.email, password: fields.password });
  isDemo = false;
  sessionStorage.removeItem('cardsplit-demo-mode');
  saveSession(result);
});
byId('demo').addEventListener('click', () => {
  saveSession(null);
  isDemo = true;
  try { sessionStorage.setItem('cardsplit-demo-mode', 'yes'); } catch {}
  refresh();
});
refresh();
