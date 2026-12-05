
window.CardSplitUpi = {
  paise(value) {
    if (!/^[0-9]{1,12}(?:\.[0-9]{1,2})?$/.test(value)) throw new Error('Enter an amount with up to two decimals.');
    const [whole, fraction=''] = value.split('.');
    const result = Number(whole)*100 + Number(fraction.padEnd(2,'0'));
    if (result < 1 || result > 1000000000000) throw new Error('Enter a positive amount within the per-request limit.');
    return result;
  },
  vpa(value) {
    return typeof value === 'string' && value.length <= 100 && /^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$/.test(value);
  },
  intent({upi_id, recipient, remaining, reference}) {
    if (!this.vpa(upi_id) || !Number.isSafeInteger(remaining) || remaining < 1 || remaining > 1000000000000) return null;
    const rupees = Math.floor(remaining / 100) + '.' + String(remaining % 100).padStart(2,'0');
    const fields = {pa:upi_id,pn:recipient,am:rupees,cu:'INR',tr:reference,tn:'CardSplit ' + reference};
    return 'upi://pay?' + Object.entries(fields).map(([key,value]) => key+'='+encodeURIComponent(value)).join('&');
  },
  render(element, uri) {
    element.replaceChildren();
    new QRCode(element, {text:uri,width:168,height:168,correctLevel:QRCode.CorrectLevel.M});
    const image = element.querySelector('img');
    if (image) image.alt = 'Scan to open a UPI payment';
  },
};
