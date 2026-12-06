
let requestRows = [];
let receiptRows = [];
let selectedRequest = null;
let loadGeneration = 0;
let pendingReceipt = null;
const demoPaymentKey = 'cardsplit-demo-requests-v1';
let demoPayments = { requests: [], receipts: [] };
try { demoPayments = JSON.parse(localStorage.getItem(demoPaymentKey)) || demoPayments; } catch {}
const paymentMessage = value => { byId('payment-message').textContent = value; };
function saveDemoPayments() { localStorage.setItem(demoPaymentKey, JSON.stringify(demoPayments)); }
async function rpc(name, args) {
  return supabase('/rest/v1/rpc/cardsplit_' + name, args, await token());
}
function requestState(item) {
  if (item.revoked_at) return 'Revoked';
  if (item.received === item.requested) return 'Paid';
  return item.received ? 'Partially paid' : 'Pending';
}
function requestOptions(formId, field, accounts) {
  const select = byId(formId).elements.namedItem(field);
  const old = select.value;
  select.replaceChildren(new Option('Select an account', ''), ...accounts.map(item => new Option(item.name, item.id)));
  if (accounts.some(item => item.id === old)) select.value = old;
}
function paymentUrl(item) {
  return new URL('/pay?request=' + encodeURIComponent(item.share_token), location.origin).href;
}
function showRequest(item) {
  const detailsPanel = byId('request-detail');
  detailsPanel.hidden = !item;
  if (!item) return;
  byId('request-title').textContent = item.friend;
  byId('request-description').textContent = item.description;
  byId('request-state').textContent = requestState(item);
  const remaining = item.requested - item.received;
  const tiles = [['Requested', item.requested], ['Verified received', item.received], ['Remaining', remaining]];
  byId('request-totals').replaceChildren(...tiles.map(([label,value]) => {
    const tile = node('div');
    tile.append(node('span',label,'sub'),node('strong',amount(value)));
    return tile;
  }));
  const active = remaining > 0 && !item.revoked_at;
  const uri = isDemo ? 'cardsplit-demo:' + item.id : CardSplitUpi.intent({...item,remaining,reference:item.share_token.slice(0,8)});
  byId('request-qr-layout').hidden = !active || privateAmounts;
  if (active && !privateAmounts && uri) CardSplitUpi.render(byId('request-qr'),uri);
  else byId('request-qr').replaceChildren();
  byId('request-profile').textContent = isDemo ? 'Sample QR for demonstration only' : item.recipient + ' · ' + item.upi_id;
  byId('copy-pay-link').hidden = isDemo;
  const share = byId('share-pay-link');
  share.hidden = isDemo;
  if (!isDemo) share.href = 'https://wa.me/?text=' + encodeURIComponent('CardSplit repayment request: ' + paymentUrl(item));
  byId('receipt-form').hidden = !active || privateAmounts;
  requestOptions('receipt-form','bank',data.accounts.filter(account => account.kind === 'bank'));
  const receipts = receiptRows.filter(receipt => receipt.request_id === item.id);
  displayRows('receipt-history',receipts,receipt => row(
    'Confirmed receipt', new Date(receipt.created_at).toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata'})
      + (privateAmounts ? '' : ' · ' + receipt.reference), amount(receipt.amount)
  ),'No verified receipts yet.');
}
function renderRequests() {
  displayRows('request-list',requestRows,item => {
    const button = node('button','View');
    button.setAttribute('aria-label','View request for ' + item.friend);
    button.addEventListener('click',() => {
      selectedRequest = item.id;
      showRequest(item);
      byId('request-detail').scrollIntoView({block:'nearest'});
    });
    return row(item.friend, requestState(item) + ' · ' + amount(item.requested-item.received) + ' remaining',button);
  },'No payment requests yet.');
  showRequest(requestRows.find(item => item.id === selectedRequest));
  requestOptions('upi-form','account',data.accounts.filter(item => item.kind === 'receivable' && BigInt(item.balance)>0n));
}
async function loadRequests() {
  const generation = ++loadGeneration;
  const result = isDemo ? [demoPayments.requests,demoPayments.receipts] : await (async()=>{
    const bearer = await token();
    return Promise.all([
      supabase('/rest/v1/cardsplit_requests?order=created_at.desc&limit=100',undefined,bearer),
      supabase('/rest/v1/cardsplit_receipts?order=created_at.desc&limit=500',undefined,bearer),
    ]);
  })();
  if (generation !== loadGeneration) return;
  [requestRows,receiptRows] = result;
  renderRequests();
}
function runPaymentForm(id, save) {
  const form = byId(id);
  form.addEventListener('submit',async event => {
    event.preventDefault();
    const submit = event.submitter || form.querySelector('button');
    submit.disabled = true;
    paymentMessage('');
    try {
      await save(Object.fromEntries(new FormData(form)));
      form.reset();
      await refresh();
      await loadRequests();
    } catch (error) { paymentMessage(error.message || 'Unable to save the request.'); }
    finally { submit.disabled = false; }
  });
}
byId('show-upi-form').addEventListener('click',() => {
  byId('upi-panel').hidden = !byId('upi-panel').hidden;
  if (!byId('upi-panel').hidden) byId('upi-form').elements.namedItem('account').focus();
});
runPaymentForm('upi-form',async fields => {
  fields.vpa = fields.vpa.trim();
  if (!isDemo && !CardSplitUpi.vpa(fields.vpa)) throw new Error('Enter a valid receiving UPI ID.');
  const paise = CardSplitUpi.paise(fields.amount);
  const account = data.accounts.find(item => item.id === fields.account && item.kind === 'receivable');
  if (!account || BigInt(paise)>BigInt(account.balance)) throw new Error('Amount exceeds the receivable.');
  if (isDemo) {
    if (demoPayments.requests.some(item => item.receivable_id === fields.account && !item.revoked_at && item.received < item.requested)) {
      throw new Error('This receivable already has an open request.');
    }
    selectedRequest=crypto.randomUUID();
    demoPayments.requests.unshift({id:selectedRequest,receivable_id:fields.account,friend:fields.person,recipient:fields.payee,
      upi_id:'demo@invalid',description:fields.note,requested:paise,received:0,created_at:new Date().toISOString()});
    saveDemoPayments();
  } else {
    selectedRequest = await rpc('create_request',{account:fields.account,person:fields.person,payee:fields.payee,vpa:fields.vpa,note:fields.note,paise});
  }
  byId('upi-panel').hidden = true;
  paymentMessage('Payment request created.');
});
runPaymentForm('receipt-form',async fields => {
  const request = requestRows.find(item => item.id === selectedRequest);
  if (!request) throw new Error('Select a payment request.');
  const paise = CardSplitUpi.paise(fields.amount);
  const bank_reference = fields.reference.trim().toUpperCase();
  const parameters={request_id:request.id,bank_account:fields.bank,bank_reference,paise};
  if (isDemo) {
    if (request.revoked_at || paise>request.requested-request.received) throw new Error('Amount exceeds the outstanding balance.');
    if (demoPayments.receipts.some(item => item.reference === bank_reference)) throw new Error('That bank reference is already recorded.');
    const entry={id:crypto.randomUUID(),amount:paise,created_at:new Date().toISOString()};
    sample.journals.push({...entry,debit_id:fields.bank,credit_id:request.receivable_id,memo:'Verified UPI repayment'});
    saveSample();
    demoPayments.receipts.unshift({...entry,request_id:request.id,reference:bank_reference});
    request.received += paise;
    saveDemoPayments();
  } else {
    const key=JSON.stringify(parameters);
    if (pendingReceipt && pendingReceipt.key !== key) throw new Error('Retry the prior receipt with the same values before changing it.');
    pendingReceipt ??= {key,id:crypto.randomUUID()};
    try {
      await rpc('confirm_receipt',{...parameters,operation_id:pendingReceipt.id});
      pendingReceipt=null;
    } catch (error) {
      if (error.status >= 400 && error.status < 500) pendingReceipt=null;
      throw error;
    }
  }
  paymentMessage('Receipt recorded and ledger updated.');
});
byId('copy-pay-link').addEventListener('click',async () => {
  const item=requestRows.find(entry=>entry.id===selectedRequest);
  if (!item || isDemo) return;
  try { await navigator.clipboard.writeText(paymentUrl(item)); paymentMessage('Payment link copied.'); }
  catch { paymentMessage('Could not copy this link. Try sharing it instead.'); }
});
byId('download-qr').addEventListener('click',() => {
  const canvas=byId('request-qr').querySelector('canvas');
  if (!canvas) return;
  const download=node('a');
  const bordered=document.createElement('canvas');
  bordered.width=canvas.width+32; bordered.height=canvas.height+32;
  const context=bordered.getContext('2d');
  context.fillStyle='#fff'; context.fillRect(0,0,bordered.width,bordered.height);
  context.drawImage(canvas,16,16);
  download.href=bordered.toDataURL('image/png');
  download.download='cardsplit-upi.png';
  download.click();
});
byId('revoke-request').addEventListener('click',async event => {
  const item=requestRows.find(entry=>entry.id===selectedRequest);
  if (!item || !confirm('Revoke this request? A saved personal UPI QR may still be usable outside CardSplit.')) return;
  event.currentTarget.disabled=true;
  const button=event.currentTarget;
  try {
    if (isDemo) { item.revoked_at=new Date().toISOString(); saveDemoPayments(); }
    else await rpc('revoke_request',{request_id:item.id});
    await loadRequests();
    paymentMessage('Request revoked.');
  } catch(error) { paymentMessage(error.message); }
  finally { button.disabled=false; }
});
window.addEventListener('cardsplit:ledger',() => {
  if (location.hash === '#people') loadRequests().catch(error => paymentMessage(error.message));
});
window.addEventListener('hashchange',() => {
  if (location.hash === '#people' && !byId('workspace').hidden) loadRequests().catch(error => paymentMessage(error.message));
});
byId('privacy').addEventListener('click',() => { if (location.hash === '#people') renderRequests(); });
