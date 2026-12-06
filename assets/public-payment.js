
(async () => {
  const get = id => document.getElementById(id);
  const token = new URLSearchParams(location.search).get('request');
  const status = get('public-status');
  if (!token || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) {
    status.textContent='Payment request unavailable.';
    return;
  }
  try {
    const config = window.cardSplitConfig;
    const response = await fetch(config.url+'/rest/v1/rpc/cardsplit_public_request',{
      method:'POST',cache:'no-store',headers:{apikey:config.key,'Content-Type':'application/json'},
      body:JSON.stringify({token}),
    });
    const item = response.ok ? await response.json() : null;
    if (!item) { status.textContent='Payment request unavailable.'; return; }
    const money = new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
    get('public-amount').textContent=money.format(item.requested/100);
    get('public-remaining').textContent=money.format(item.remaining/100);
    get('public-reference').textContent=item.reference;
    get('public-payee').textContent=item.recipient;
    get('public-description').textContent=item.description;
    const summaries={pending:'Awaiting payment',partial:'Partially paid',paid:'Paid',revoked:'Request revoked'};
    status.textContent=summaries[item.status] || 'Payment request unavailable.';
    get('public-details').hidden=false;
    const uri=CardSplitUpi.intent(item);
    if (uri && (item.status === 'pending' || item.status === 'partial')) {
      get('pay-upi').href=uri;
      CardSplitUpi.render(get('public-qr'),uri);
      get('public-actions').hidden=false;
    }
  } catch { status.textContent='Could not load the payment request. Try again.'; }
})();
