/**
 * What the runner adds around the theme, standing in for Shopify's own injections:
 * content_for_header (window.Shopify, preconnect, image preloads, cart refresh) and the
 * demo bar that says this is a theme demo rendered outside Shopify.
 */

export const GITHUB_URL = 'https://github.com/Bibekshresstha/actuate';
export const ZIP_PATH = '/actuate-theme.zip';

/** The theme's own words for the cart count (general.cart.count), plus the demo's loading line. */
export type CartStrings = { one: string; other: string; loading: string };

type HeadOptions = { preloads: string[]; shopName: string; currency: string; cartPage: boolean; cartStrings: CartStrings };

/**
 * Pages are CDN-cached without the visitor's cart. When the cart cookie holds items,
 * this asks the theme to refresh its cart UI through the theme's public `cart:refresh`
 * event (the same hook apps use after changing the cart). Until that refresh lands, a
 * cached page must not claim the cart is empty: the header count shows the cookie's
 * count from the first paint, and the cart drawer shows a loading line instead of its
 * empty message and free-shipping meter. The first `cart:rendered` ends that state.
 */
function cartRefresh(strings: CartStrings): string {
  const words = JSON.stringify(strings).replace(/</g, '\\u003c');
  return (
    `(function(){try{var m=document.cookie.match(/(?:^|; )cart=([^;]+)/);if(!m)return;` +
    `var c=JSON.parse(atob(m[1].replace(/-/g,'+').replace(/_/g,'/')));if(!c||!c.i||!c.i.length)return;` +
    `var n=0;c.i.forEach(function(l){n+=Math.max(0,+l[1]||0)});if(!n)return;` +
    `var S=${words},h=document.documentElement,doc=document;h.setAttribute('data-demo-cart','loading');` +
    // The count: the bubble and its screen-reader text, as the theme's cart-count snippet prints them.
    `var count=function(){var p=doc.querySelector('[data-cart-section="cart-icon-bubble"] [data-cart-part="count"]');if(!p)return false;` +
    `if(!p.querySelector('.cart-count')){var b=doc.createElement('span');b.className='cart-count';b.setAttribute('aria-hidden','true');b.textContent=String(Math.min(n,99));p.insertBefore(b,p.firstChild);` +
    `var t=p.querySelector('.visually-hidden');if(t)t.textContent=(n===1?S.one:S.other).replace(/\\{\\{\\s*count\\s*\\}\\}/,n)}return true};` +
    // The drawer: a loading line in place of the empty message, which CSS hides meanwhile.
    `var drawer=function(){var d=doc.querySelector('#CartDrawer [data-cart-part="body"]');if(!d)return false;` +
    `if(d.querySelector('.cart-empty')&&!d.querySelector('.demo-cart-loading')){var s=doc.createElement('p');s.className='demo-cart-loading muted';s.setAttribute('role','status');s.textContent=S.loading;d.insertBefore(s,d.firstChild);d.setAttribute('aria-busy','true')}return true};` +
    `var end=function(){if(!h.hasAttribute('data-demo-cart'))return;h.removeAttribute('data-demo-cart');doc.removeEventListener('cart:rendered',end);` +
    `var s=doc.querySelector('.demo-cart-loading');if(s){s.parentNode.removeAttribute('aria-busy');s.remove()}};` +
    `doc.addEventListener('cart:rendered',end);setTimeout(end,10000);` +
    // Each frame before parsing ends, so the header never paints without its count.
    `var tick=function(){var a=count(),b=drawer();if(!(a&&b)&&doc.readyState==='loading')requestAnimationFrame(tick)};tick();` +
    `var go=function(){count();drawer();doc.dispatchEvent(new CustomEvent('cart:refresh'))};` +
    `if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',go);else go()}catch(e){}})();`
  );
}

/** Hides the drawer's empty state while the cart refresh is on its way (see cartRefresh). */
const CART_LOADING_CSS = `html[data-demo-cart=loading] #CartDrawer .cart-empty,html[data-demo-cart=loading] #CartDrawer .shipping-progress{display:none}.demo-cart-loading{margin:0;padding-block:1.5rem}`;

/**
 * Shopify.loadFeatures stand-in. On Shopify, 'model-viewer-ui' loads Google's <model-viewer>
 * and Shopify's controls, and 'shopify-xr' the AR launcher. The demo loads a vendored
 * model-viewer on demand and has no AR (the XR button stays hidden, as on desktop Shopify).
 */
const LOAD_FEATURES = `(function(){var S=window.Shopify,mv;function loadMv(){return mv||(mv=new Promise(function(ok,no){var s=document.createElement('script');s.type='module';s.src='/vendor/model-viewer.min.js';s.onload=ok;s.onerror=function(e){mv=null;s.remove();no(e)};document.head.appendChild(s)}))}S.loadFeatures=function(list){(list||[]).forEach(function(f){var done=function(e){if(f.onLoad)f.onLoad(e)};if(f.name==='model-viewer-ui'){loadMv().then(function(){S.ModelViewerUI=S.ModelViewerUI||function(el){this.el=el;this.play=function(){};this.pause=function(){}};done()},function(){done(new Error('model-viewer failed to load'))})}else if(f.name==='shopify-xr'){window.ShopifyXR=window.ShopifyXR||{addModels:function(){},setupXRElements:function(){},launchXR:function(){}};done();document.dispatchEvent(new Event('shopify_xr_initialized'))}else done(new Error('Unknown feature '+f.name))})}})();`;

const BAR_CSS = `.actuate-demo{position:relative;z-index:60;display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:.25rem .9rem;min-height:2rem;padding:.35rem 1rem;background:#2b2a27;color:#ecebe6;font:500 .75rem/1.35 "Azeret Mono",ui-monospace,monospace;letter-spacing:0;text-align:center}.actuate-demo a{color:#ffb98a;text-decoration:underline;text-underline-offset:.2em;text-decoration-thickness:1px}.actuate-demo a:hover{text-decoration-thickness:2px}.actuate-demo a:focus-visible{outline:2px solid #ffb98a;outline-offset:2px;border-radius:2px}.actuate-demo span[aria-hidden]{opacity:.5}`;

export function demoHead({ preloads, shopName, currency, cartPage, cartStrings }: HeadOptions): string {
  const shopify = JSON.stringify({
    shop: 'tilde-works.myshopify.com',
    locale: 'en',
    currency: { active: currency, rate: '1.0' },
    country: 'US',
    routes: { root: '/' },
    designMode: false,
    theme: { name: 'Actuate', role: 'main' },
    demo: { name: shopName },
  }).replace(/</g, '\\u003c');
  return [
    `<script>window.Shopify=${shopify};${LOAD_FEATURES}</script>`,
    ...preloads,
    `<style>${BAR_CSS}${cartPage ? '' : CART_LOADING_CSS}</style>`,
    cartPage ? '' : `<script>${cartRefresh(cartStrings)}</script>`,
  ].join('');
}

export function demoBar(): string {
  return `<div class="actuate-demo" role="note"><span>Theme demo rendered outside Shopify</span><span aria-hidden="true">·</span><a href="${ZIP_PATH}" download>Download Actuate</a><span aria-hidden="true">·</span><a href="${GITHUB_URL}" rel="noopener">GitHub</a></div>`;
}

/** A sample gift card for /gift_cards/demo (Shopify's gift card object; money in cents). */
export function demoGiftCard(currency: string) {
  const issued = new Date(Date.UTC(2026, 11, 1));
  const expires = new Date(Date.UTC(2027, 11, 1));
  return {
    balance: 6500,
    code: 'TILDE7Q4M2XW8K3R',
    currency,
    customer: null,
    enabled: true,
    expired: false,
    expires_on: expires.toISOString(),
    initial_value: 10000,
    last_four_characters: '8K3R',
    message: null,
    pass_url: null,
    product: null,
    properties: {},
    qr_identifier: 'demo-gift-card',
    recipient: null,
    send_on: null,
    template_suffix: null,
    created_at: issued.toISOString(),
  };
}
