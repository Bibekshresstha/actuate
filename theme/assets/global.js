/* Actuate global module: cart API helpers, the cart drawer, product forms, dialogs,
   lazy section modules and the in-view flag that pauses ambient motion off-screen.
   No libraries; every component is a custom element. */

const routes = (window.theme && window.theme.routes) || { root: '/', cart: '/cart' };
const strings = (window.theme && window.theme.strings) || {};
// `t` hands translations over HTML-escaped ("you&#39;re"); every module shows these as text, so
// they are decoded once, here, before any other module reads them.
for (const [name, value] of Object.entries(strings)) {
  if (typeof value === 'string' && value.includes('&')) {
    strings[name] = new DOMParser().parseFromString(value, 'text/html').documentElement.textContent;
  }
}
const root = routes.root.endsWith('/') ? routes.root : `${routes.root}/`;

export const prefersReducedMotion = () => !document.documentElement.classList.contains('motion');

/** True when a WebGL 2 context can be made: three.js (the stages and Shopify's model viewer) has
    no WebGL 1 path. Asked once, or `again` for a fresh answer (the GPU can go away later), and the
    probe context is let go at once. A software renderer counts: the model viewer draws only while
    someone turns it, and CI's headless Chromium draws that way. */
let webgl2;
export function hasWebGL2(again = false) {
  if (webgl2 !== undefined && !again) return webgl2;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    webgl2 = Boolean(gl);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    webgl2 = false;
  }
  return webgl2;
}

// Safari and Firefox reject fetches and imports still in flight when the page navigates away,
// and Safari on iPhone can do it a moment before pagehide fires.
let leaving = false;
let departures = 0;
addEventListener('pagehide', () => {
  leaving = true;
  departures += 1;
});
addEventListener('pageshow', (event) => {
  leaving = false;
  if (event.persisted) {
    replayCartChanges();
    retryModules();
  }
});

/** A fetch that failed because the page is going away (or the request was cancelled), not a bug to report. */
export function isQuietFetchError(error) {
  return error?.name === 'AbortError' || (leaving && (error instanceof TypeError || error?.name === 'SyntaxError'));
}

/* A network failure (TypeError, which is also how import() fails) can come just before pagehide,
   so it waits a moment to see whether the page is leaving. Anything else is a real error at once. */
const LEAVE_GRACE_MS = 3000;
export function failedByLeaving(error) {
  if (isQuietFetchError(error)) return Promise.resolve(true);
  if (!(error instanceof TypeError)) return Promise.resolve(false);
  const before = departures;
  return new Promise((resolve) => {
    const left = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      removeEventListener('pagehide', left);
      resolve(leaving || departures !== before);
    }, LEAVE_GRACE_MS);
    addEventListener('pagehide', left, { once: true });
  });
}

/** True when a cart request got an answer and the cart refused it (4xx). Only that may drop a change:
    one that got no answer (offline, or cut off by a reload, which can come before pagehide) may
    still land, so it stays kept for pagehide and the next page. */
export const isCartRefusal = (error) => Number.isInteger(error?.status) && error.status >= 400 && error.status < 500;

/** Logs an error unless the page leaving caused it. */
export async function reportUnlessLeaving(error, log = console.error) {
  if (!(await failedByLeaving(error))) log(error);
}

export function defineElement(name, constructor) {
  if (!customElements.get(name)) customElements.define(name, constructor);
}

/* ---------- Toast ---------- */
let toastTimer;
export function toast(message) {
  // An open modal dialog (the cart drawer) sits in the top layer and leaves the page behind it
  // inert, so the page's own note would be hidden under it and not read out: the dialog's is used.
  const dialog = [...document.querySelectorAll('dialog[open]')].pop();
  const node = dialog?.querySelector('[data-toast]') ?? document.querySelector('body > [data-toast]');
  if (!node) return;
  for (const other of document.querySelectorAll('[data-toast].is-visible')) other.classList.remove('is-visible');
  node.textContent = message;
  node.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('is-visible'), 3200);
}

/* ---------- Section Rendering API ---------- */

/** Section ids to re-render after a cart change: every [data-cart-section] on the page. */
export function cartSectionIds() {
  const ids = [...document.querySelectorAll('[data-cart-section]')].map((node) => node.dataset.cartSection);
  return [...new Set(ids.filter(Boolean))];
}

/** Swaps fresh section HTML into the page, part by part ([data-cart-part]), keeping focus. */
export function applySections(sections) {
  if (!sections) return;
  const focusedId = document.activeElement?.id;
  for (const [id, html] of Object.entries(sections)) {
    if (!html) continue;
    const fresh = new DOMParser().parseFromString(html, 'text/html');
    for (const target of document.querySelectorAll(`[data-cart-section="${CSS.escape(id)}"]`)) {
      const parts = target.querySelectorAll('[data-cart-part]');
      if (parts.length === 0) {
        const source = fresh.querySelector(`[data-cart-section="${CSS.escape(id)}"]`);
        if (source) target.replaceChildren(...source.childNodes);
        continue;
      }
      for (const part of parts) {
        // Nested parts travel with their outer part.
        if (part.parentElement.closest('[data-cart-part]') && target.contains(part.parentElement.closest('[data-cart-part]'))) continue;
        const next = fresh.querySelector(`[data-cart-part="${CSS.escape(part.dataset.cartPart)}"]`);
        if (next) part.replaceWith(document.importNode(next, true));
        else part.remove();
      }
    }
  }
  if (focusedId && document.activeElement === document.body) document.getElementById(focusedId)?.focus();
  document.dispatchEvent(new CustomEvent('cart:rendered'));
}

/* Every cart request waits for the one before it: two changes in flight at once can land in
   either order, and the later response would re-render the cart without the other change. */
let cartTail = Promise.resolve();
function serial(task) {
  const result = cartTail.then(task, task);
  cartTail = result.catch(() => undefined);
  return result;
}

function cartRequest(path, body, { render = true } = {}) {
  return serial(async () => {
    const sections = render ? cartSectionIds() : [];
    const response = await fetch(`${root}${path}`, {
      method: 'POST',
      // keepalive: a change sent just before the shopper leaves still reaches the cart.
      keepalive: true,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(render ? { ...body, sections: sections.join(','), sections_url: window.location.pathname } : body),
    });
    const json = await response.json();
    if (!response.ok || json.status) {
      // The cart answered and refused (sold out, a line already gone): `status` marks it as a
      // refusal, unlike a request that got no answer (offline, cut off by a reload).
      const error = new Error(json.description || json.message || strings.cartError || 'Cart error');
      error.status = response.ok ? Number(json.status) || 422 : response.status;
      throw error;
    }
    if (render) {
      applySections(json.sections);
      bumpCount();
    }
    document.dispatchEvent(new CustomEvent('cart:updated', { detail: json }));
    return json;
  });
}

export const cart = {
  add: (items) => cartRequest('cart/add.js', { items }),
  /** Changes one line, named by its key (`item.key`), never by its position. */
  change: (key, quantity) => cartRequest('cart/change.js', { id: key, quantity }),
  update: (body, options) => cartRequest('cart/update.js', body, options),
  /** Re-renders the cart sections without changing anything (used by `cart:refresh`). Best effort. */
  refresh: () =>
    serial(async () => {
      const sections = cartSectionIds();
      if (!sections.length) return;
      try {
        const response = await fetch(`${window.location.pathname}?sections=${sections.join(',')}`, {
          headers: { Accept: 'application/json' },
        });
        if (response.ok) applySections(await response.json());
      } catch (error) {
        // The page keeps the cart it was rendered with; only a real bug is worth a console line.
        if (!(error instanceof TypeError || isQuietFetchError(error))) throw error;
      }
    }),
};

/* Cart changes the server hasn't confirmed, kept in this tab's sessionStorage from the tap on
   (not only at pagehide, whose timing differs by browser and comes after in-flight requests may
   already have been cut off). A change still in flight when the shopper leaves (closing the
   drawer and reloading, a link out of the cart) is applied again by the next page. Quantities
   are absolute and lines are named by key, so applying a change that did land changes nothing. */
const PENDING_CART = 'actuate:cart-pending';
const PENDING_FOR_MS = 15000;
function readPending() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(PENDING_CART) || 'null');
    if (saved?.updates && Date.now() - saved.at < PENDING_FOR_MS) return saved.updates;
  } catch {
    // storage off (private mode): nothing kept, nothing to replay
  }
  return {};
}
function writePending(updates) {
  try {
    if (Object.keys(updates).length) sessionStorage.setItem(PENDING_CART, JSON.stringify({ at: Date.now(), updates }));
    else sessionStorage.removeItem(PENDING_CART);
  } catch {
    // storage off: the keepalive requests still go
  }
}
/* This page's own unconfirmed changes, however long ago they were made: the window above is for
   the next page, while this one goes on showing them, so going back online sends them all. */
const keptHere = new Map();
const allKept = () => ({ ...readPending(), ...Object.fromEntries(keptHere) });
export const pendingCart = {
  /** Remembers that the line `key` should end at `quantity`. */
  keep(key, quantity) {
    keptHere.set(key, quantity);
    writePending({ ...readPending(), [key]: quantity });
  },
  /** Forgets `key` once the server holds `quantity`; with no quantity, forgets it whatever it was. */
  settle(key, quantity) {
    if (keptHere.has(key) && (quantity === undefined || keptHere.get(key) === quantity)) keptHere.delete(key);
    const updates = readPending();
    if (!(key in updates) || (quantity !== undefined && updates[key] !== quantity)) return;
    delete updates[key];
    writePending(updates);
  },
};

// Leaving with changes unconfirmed: send them all at once with keepalive, so they reach the cart
// even when no page follows (the tab is closed) and even if a request ahead of them never answers.
addEventListener('pagehide', () => {
  const updates = allKept();
  if (!Object.keys(updates).length) return;
  writePending(updates); // the next page gets its full window from now, not from the last tap
  fetch(`${root}cart/update.js`, {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ updates }),
  }).catch(() => undefined);
});

/* The next page (or this one back from the back-forward cache) applies what is still unconfirmed,
   by key with the absolute quantity, and renders the cart sections and count from those answers:
   the page's own cart render may have been made before the change landed. */
function replayCartChanges({ updates = readPending(), skip = new Set(), refused = warnRefused } = {}) {
  writePending(updates); // drops an expired marker, and gives what is left a fresh window
  for (const [key, quantity] of Object.entries(updates)) {
    if (skip.has(key)) continue;
    cart.change(key, quantity).then(
      () => pendingCart.settle(key, quantity),
      (error) => {
        if (!isCartRefusal(error)) return; // no answer: still kept, for the connection or the page after this one
        pendingCart.settle(key);
        refused(error, quantity);
      },
    );
  }
}
// A removal whose line is already gone did land; anything else is worth a console line.
function warnRefused(error, quantity) {
  if (quantity !== 0) console.warn('Actuate: could not replay a cart change.', error);
}
// Taps made on this page before this module ran go through the cart queue instead (in order).
replayCartChanges({ skip: new Set((window.earlyCartTaps || []).map(([key]) => key)) });

// Back online: what this page kept while the connection was down goes now, as the offline
// message promised. The shopper is still here, so a refusal is said, and the cart shown as it is.
addEventListener('online', () => {
  replayCartChanges({
    updates: allKept(),
    refused(error, quantity) {
      if (quantity !== 0) toast(error.message);
      cart.refresh().catch(() => {});
    },
  });
});

function bumpCount() {
  const count = document.querySelector('.cart-count');
  if (!count) return;
  count.classList.remove('is-bumped');
  void count.offsetWidth;
  count.classList.add('is-bumped');
}

// Public hook: apps (and the demo runner) dispatch this after changing the cart themselves.
document.addEventListener('cart:refresh', () => {
  cart.refresh().catch((error) => reportUnlessLeaving(error));
});

/* ---------- Dialogs: menu drawer, cart drawer, search ---------- */

export function openDialog(dialog, opener) {
  if (!dialog || dialog.open) return;
  dialog.showModal();
  dialog._opener = opener || document.activeElement;
  document.documentElement.style.overflow = 'hidden';
  dialog.dispatchEvent(new CustomEvent('dialog:open', { bubbles: true }));
}

export function closeDialog(dialog) {
  if (!dialog || !dialog.open) return;
  // Before closing: the dialog's own `close` event comes a task later (after a reload that
  // follows straight away has already begun), so work that must start now listens to this one.
  dialog.dispatchEvent(new CustomEvent('dialog:close'));
  dialog.close();
}

document.addEventListener('click', (event) => {
  const opener = event.target.closest('[data-open-dialog]');
  if (opener) {
    const dialog = document.getElementById(opener.dataset.openDialog);
    if (dialog) {
      event.preventDefault();
      openDialog(dialog, opener);
    }
    return;
  }
  const closer = event.target.closest('[data-close-dialog]');
  if (closer) {
    closeDialog(closer.closest('dialog'));
    return;
  }
  // A click on the backdrop lands on the dialog element itself.
  if (event.target instanceof HTMLDialogElement && event.target.open) closeDialog(event.target);
});

document.addEventListener(
  'close',
  (event) => {
    if (!(event.target instanceof HTMLDialogElement)) return;
    document.documentElement.style.overflow = '';
    const opener = event.target._opener;
    if (opener && opener.isConnected) opener.focus();
  },
  true,
);

/* ---------- Product form (product page, quick add, tasting flights) ---------- */

class ProductForm extends HTMLElement {
  connectedCallback() {
    this.form = this.querySelector('form');
    this.button = this.querySelector('[type="submit"]');
    this.form?.addEventListener('submit', (event) => this.onSubmit(event));
  }

  async onSubmit(event) {
    event.preventDefault();
    if (this.button?.getAttribute('aria-disabled') === 'true') return;
    const data = new FormData(this.form);
    const properties = {};
    for (const [key, value] of data.entries()) {
      const match = /^properties\[(.+)\]$/.exec(key);
      if (match && value) properties[match[1]] = value;
    }
    const item = { id: data.get('id'), quantity: Number(data.get('quantity') || 1), properties };
    this.setBusy(true);
    try {
      await cart.add([item]);
      this.afterAdd();
    } catch (error) {
      // A refusal (sold out, no more in stock) comes in the cart's own words; no answer gets ours,
      // never the browser's ("Failed to fetch", "Load failed").
      if (isCartRefusal(error)) toast(error.message);
      else if (!isQuietFetchError(error)) toast((navigator.onLine === false && strings.addOffline) || strings.cartError || 'Cart error');
    } finally {
      this.setBusy(false);
    }
  }

  afterAdd() {
    const drawer = document.getElementById('CartDrawer');
    if (window.theme.cartType === 'drawer' && drawer) {
      openDialog(drawer, this.button);
    } else if (window.theme.cartType === 'page') {
      window.location.href = routes.cart;
    } else {
      toast(strings.added || 'Added to cart');
    }
  }

  setBusy(busy) {
    if (!this.button) return;
    this.button.setAttribute('aria-busy', String(busy));
    this.button.disabled = busy;
  }
}
defineElement('product-form', ProductForm);

/* ---------- Type-to-test, before its module arrives ----------
   keeb.js (3D and sound) loads when the section nears the viewport. On a slow network a
   keyboard or screen reader user can be typing before it lands, so the text answer starts
   here, with no wait for any module; keeb.js takes over once it defines <type-test>. */
export const keyLabel = (code, key) => {
  if (key && key.length === 1 && key !== ' ') return key.toUpperCase();
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code.replace(/(Left|Right)$/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
};
document.addEventListener('keydown', (event) => {
  if (event.repeat || customElements.get('type-test')) return;
  const field = event.target.closest?.('type-test [data-type-field]');
  const readout = field?.closest('type-test').querySelector('[data-readout]');
  if (readout) readout.textContent = keyLabel(event.code, event.key);
});

/* ---------- Cart taps before cart-items.js arrives ----------
   cart-items.js loads when the cart first shows, which on a slow network can be a second or two
   after the drawer opens. A tap on + or −, a typed amount or Remove in that time is never lost:
   it shows at once, is kept for the next page like any change, and goes to the cart's queue as
   soon as the module defines <cart-items> (it calls takeEarlyCartTaps). */
export const lineQuantity = (value) => Math.min(99, Math.max(0, Math.floor(Number(value) || 0)));
const earlyCartTaps = new Map();
const earlyRemovals = new Set(); // like the queue: once Remove is tapped, later taps on that line wait it out
function earlyCartTap(event) {
  if (customElements.get('cart-items')) return null;
  const host = event.target.closest?.('cart-items[data-module]');
  if (host) load(host.dataset.module);
  return host;
}
function keepEarlyCartTap(key, quantity, line) {
  if (earlyRemovals.has(key)) return;
  earlyCartTaps.set(key, quantity);
  pendingCart.keep(key, quantity);
  line?.classList.toggle('is-removing', quantity === 0);
}
document.addEventListener('click', (event) => {
  if (!earlyCartTap(event)) return;
  const step = event.target.closest('[data-step]');
  const input = step?.parentElement.querySelector('input[data-line-key]');
  if (input) {
    if (earlyRemovals.has(input.dataset.lineKey)) return;
    input.value = String(lineQuantity(Number(input.value) + Number(step.dataset.step)));
    keepEarlyCartTap(input.dataset.lineKey, Number(input.value), input.closest('.cart-line'));
    return;
  }
  const remove = event.target.closest('[data-remove-line]');
  if (remove) {
    event.preventDefault();
    keepEarlyCartTap(remove.dataset.removeLine, 0, remove.closest('.cart-line'));
    earlyRemovals.add(remove.dataset.removeLine);
  }
});
document.addEventListener('change', (event) => {
  if (!earlyCartTap(event)) return;
  const input = event.target.closest?.('input[data-line-key]');
  if (!input || earlyRemovals.has(input.dataset.lineKey)) return;
  input.value = String(lineQuantity(input.value));
  keepEarlyCartTap(input.dataset.lineKey, Number(input.value), input.closest('.cart-line'));
});
/** Hands the taps made before cart-items.js loaded to its queue (once). */
export function takeEarlyCartTaps() {
  const taps = [...earlyCartTaps].map(([key, quantity]) => ({ key, quantity, remove: earlyRemovals.has(key) }));
  earlyCartTaps.clear();
  earlyRemovals.clear();
  return taps;
}

/* ---------- Lazy section modules ---------- */

const loaded = new Set();
const cutOff = new Set(); // modules the page's departure interrupted
function load(url) {
  if (!url || loaded.has(url)) return;
  loaded.add(url);
  import(url).catch(async (error) => {
    loaded.delete(url); // a later trigger can try again (browsers fetch a failed module afresh)
    if (await failedByLeaving(error)) cutOff.add(url);
    else console.error(error);
  });
}

/** Back from the back-forward cache: load what leaving cut off, so its section works again. */
function retryModules() {
  for (const url of cutOff) {
    cutOff.delete(url);
    load(url);
  }
}

const lazyObserver =
  'IntersectionObserver' in window
    ? new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            lazyObserver.unobserve(entry.target);
            load(entry.target.dataset.module);
          }
        },
        { rootMargin: '400px 0px' },
      )
    : null;

/* In-view flags: [data-ambient] gets data-inview while on screen and data-seen once seen (mask reveals, pausing loops). */
const viewObserver =
  'IntersectionObserver' in window
    ? new IntersectionObserver((entries) => {
        for (const entry of entries) {
          entry.target.toggleAttribute('data-inview', entry.isIntersecting);
          if (entry.isIntersecting) entry.target.setAttribute('data-seen', '');
        }
      })
    : null;

function scan(scope = document) {
  for (const node of scope.querySelectorAll('[data-module]')) {
    if (lazyObserver && node.dataset.moduleEager === undefined) lazyObserver.observe(node);
    else load(node.dataset.module);
  }
  for (const node of scope.querySelectorAll('[data-ambient]')) {
    if (viewObserver) viewObserver.observe(node);
    else node.setAttribute('data-inview', ''), node.setAttribute('data-seen', '');
  }
}
scan();

// Modules can also be pulled in early on intent (hover, focus or touch).
document.addEventListener(
  'pointerover',
  (event) => {
    const node = event.target.closest?.('[data-module-intent]');
    if (node) load(node.dataset.moduleIntent);
  },
  { passive: true },
);
document.addEventListener('focusin', (event) => {
  const node = event.target.closest?.('[data-module-intent]');
  if (node) load(node.dataset.moduleIntent);
});

// Theme editor: sections re-render in place.
document.addEventListener('shopify:section:load', (event) => scan(event.target));

/* Cart taps made before this module ran, caught by the inline script in theme.liquid: from now on
   the handlers above answer, and these join the early taps that cart-items.js takes. */
const inlineCartTaps = window.earlyCartTaps || [];
inlineCartTaps.off = true;
for (const [key, quantity] of inlineCartTaps) {
  const input = document.querySelector(`cart-items input[data-line-key="${CSS.escape(key)}"]`);
  keepEarlyCartTap(key, quantity, input?.closest('.cart-line'));
  const host = input?.closest('cart-items[data-module]');
  if (host) load(host.dataset.module);
}
window.earlyCartTaps = []; // handed over: a later replay (back from the back-forward cache) skips none
