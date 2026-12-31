/* Gift card page: draws the QR code with Shopify's vendor/qrcode.js and wires the copy and print
   buttons (gift-card.css hides both without JavaScript, where they could not work). */
const qr = document.getElementById('GiftCardQr');
if (qr && typeof window.QRCode === 'function') {
  new window.QRCode(qr, {
    text: qr.dataset.identifier,
    width: 120,
    height: 120,
    imageAltText: qr.dataset.alt,
  });
}

const code = document.querySelector('[data-gift-code]');
const copy = document.querySelector('[data-copy-code]');
const status = document.querySelector('[data-copy-status]');
if (code && copy) {
  copy.addEventListener('click', async () => {
    const value = code.value.replace(/\s+/g, '');
    let copied = false;
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
    } catch {
      // No clipboard access (an insecure page or a denied permission): select the code to copy by hand.
      code.focus();
    }
    if (status) status.textContent = copied ? (copy.dataset.copied ?? '') : '';
  });
}
code?.addEventListener('focus', () => code.select());

const print = document.querySelector('[data-print]');
print?.addEventListener('click', () => window.print());
