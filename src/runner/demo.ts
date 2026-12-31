/**
 * What the runner adds around the theme, standing in for Shopify's own injections:
 * content_for_header (window.Shopify, preconnect, image preloads, cart refresh) and the
 * demo bar that says this is a theme demo rendered outside Shopify.
 */

export const GITHUB_URL = 'https://github.com/Bibekshresstha/actuate';
export const ZIP_PATH = '/actuate-theme.zip';

type HeadOptions = { preloads: string[]; shopName: string; currency: string; cartPage: boolean };

/**
 * Pages are CDN-cached without the visitor's cart. When the cart cookie holds items,
 * this asks the theme to refresh its cart UI through the theme's public `cart:refresh`
 * event (the same hook apps use after changing the cart).
 */
const CART_REFRESH = `(function(){try{var m=document.cookie.match(/(?:^|; )cart=([^;]+)/);if(!m)return;var b=m[1].replace(/-/g,'+').replace(/_/g,'/');var c=JSON.parse(atob(b));if(!c||!c.i||!c.i.length)return;var go=function(){document.dispatchEvent(new CustomEvent('cart:refresh'))};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',go);else go()}catch(e){}})();`;

/**
 * Shopify.loadFeatures stand-in. On Shopify, 'model-viewer-ui' loads Google's <model-viewer>
 * and Shopify's controls, and 'shopify-xr' the AR launcher. The demo loads a vendored
 * model-viewer on demand and has no AR (the XR button stays hidden, as on desktop Shopify).
 */
const LOAD_FEATURES = `(function(){var S=window.Shopify,mv;function loadMv(){return mv||(mv=new Promise(function(ok,no){var s=document.createElement('script');s.type='module';s.src='/vendor/model-viewer.min.js';s.onload=ok;s.onerror=no;document.head.appendChild(s)}))}S.loadFeatures=function(list){(list||[]).forEach(function(f){var done=function(e){if(f.onLoad)f.onLoad(e)};if(f.name==='model-viewer-ui'){loadMv().then(function(){S.ModelViewerUI=S.ModelViewerUI||function(el){this.el=el;this.play=function(){};this.pause=function(){}};done()},function(){done(new Error('model-viewer failed to load'))})}else if(f.name==='shopify-xr'){window.ShopifyXR=window.ShopifyXR||{addModels:function(){},setupXRElements:function(){},launchXR:function(){}};done();document.dispatchEvent(new Event('shopify_xr_initialized'))}else done(new Error('Unknown feature '+f.name))})}})();`;

const BAR_CSS = `.actuate-demo{position:relative;z-index:60;display:flex;flex-wrap:wrap;justify-content:center;align-items:center;gap:.25rem .9rem;min-height:2rem;padding:.35rem 1rem;background:#2b2a27;color:#ecebe6;font:500 .75rem/1.35 "Azeret Mono",ui-monospace,monospace;letter-spacing:0;text-align:center}.actuate-demo a{color:#ffb98a;text-decoration:underline;text-underline-offset:.2em;text-decoration-thickness:1px}.actuate-demo a:hover{text-decoration-thickness:2px}.actuate-demo a:focus-visible{outline:2px solid #ffb98a;outline-offset:2px;border-radius:2px}.actuate-demo span[aria-hidden]{opacity:.5}`;

export function demoHead({ preloads, shopName, currency, cartPage }: HeadOptions): string {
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
    '<link rel="preconnect" href="https://cdn.shopify.com">',
    ...preloads,
    `<style>${BAR_CSS}</style>`,
    cartPage ? '' : `<script>${CART_REFRESH}</script>`,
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
