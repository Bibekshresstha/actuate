/* Cart lines (drawer and cart page): quantity steppers, remove links and the gift note.
   Loaded when the cart first becomes visible. */
import {
  cart,
  defineElement,
  isCartRefusal,
  isQuietFetchError,
  lineQuantity,
  pendingCart,
  takeEarlyCartTaps,
  toast,
} from '@theme/global';

/**
 * Cart changes, one request at a time, each naming its line by key.
 *
 * A line is never named by its position: a removal moves the lines below it up, and a change
 * sent by position after it lands on the line that moved into that place. Taps on a stepper wait
 * a moment so three taps send one request; a removal goes at once and replaces a waiting tap on
 * the same line, so "+ then Remove" sends one request, not a change to a line that's gone.
 */
export class CartQueue {
  /**
   * @param {(key: string, quantity: number) => Promise<unknown>} send
   * @param {{
   *   delay?: number,
   *   onError?: (error: unknown, key: string) => void,
   *   memory?: { keep(key: string, quantity: number): void, settle(key: string, quantity?: number): void },
   *   refused?: (error: unknown) => boolean,
   * }} [options] `memory` keeps unconfirmed changes for the next page; `refused` says whether a
   *   failure was the cart refusing the change. Only a refusal drops it from memory: a request
   *   that got no answer (offline, cut off by a reload) stays kept for the next page to apply.
   */
  constructor(send, { delay = 350, onError = () => {}, memory = null, refused = () => true } = {}) {
    this.send = send;
    this.delay = delay;
    this.onError = onError;
    this.memory = memory;
    this.refused = refused;
    /** key -> quantity waiting for the timer */
    this.pending = new Map();
    /** key -> quantity the server hasn't confirmed yet (waiting or in flight) */
    this.unconfirmed = new Map();
    /** keys whose removal is waiting or in flight: later taps on them are ignored */
    this.removing = new Set();
    this.chain = Promise.resolve();
    this.timer = null;
    this.listeners = new Set();
  }

  get busy() {
    return this.unconfirmed.size > 0;
  }

  /** The quantity asked for on a line that the server hasn't confirmed yet, or undefined. */
  wanted(key) {
    return this.unconfirmed.get(key);
  }

  set(key, quantity) {
    if (this.removing.has(key)) return;
    this.pending.set(key, quantity);
    this.unconfirmed.set(key, quantity);
    this.memory?.keep(key, quantity);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), this.delay);
    this.notify();
  }

  remove(key) {
    if (this.removing.has(key)) return this.chain;
    this.pending.set(key, 0);
    this.unconfirmed.set(key, 0);
    this.memory?.keep(key, 0);
    return this.flush();
  }

  /** Sends everything waiting now. Resolves once every request so far has settled. */
  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    const batch = [...this.pending];
    this.pending.clear();
    for (const [key, quantity] of batch) {
      if (quantity === 0) this.removing.add(key);
      this.chain = this.chain.then(() => this.run(key, quantity));
    }
    this.notify();
    return this.chain;
  }

  async run(key, quantity) {
    let failed = false;
    try {
      await this.send(key, quantity);
      this.memory?.settle(key, quantity);
    } catch (error) {
      failed = true;
      // A refusal is forgotten (unless a newer tap is waiting); a change that got no answer stays
      // kept, so pagehide sends it and the next page applies it.
      if (this.refused(error) && !this.pending.has(key)) this.memory?.settle(key, quantity);
      this.onError(error, key);
    }
    if (!this.pending.has(key) && (failed || this.unconfirmed.get(key) === quantity)) this.unconfirmed.delete(key);
    // The same variant added again later gets the same key, so a finished removal frees it.
    if (quantity === 0) this.removing.delete(key);
    this.notify();
  }

  /** Calls `listener` whenever the queue's state changes; returns the unsubscribe function. */
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    for (const listener of this.listeners) listener();
  }
}

/** One queue for the page: the drawer and the cart page change the same cart. */
export const queue = new CartQueue((key, quantity) => cart.change(key, quantity), {
  memory: pendingCart,
  refused: isCartRefusal,
  onError(error) {
    if (isCartRefusal(error)) {
      toast(error.message);
      // Show the cart as the server has it, not as the refused change left it on screen.
      cart.refresh().catch(() => {});
    } else if (!isQuietFetchError(error)) {
      // No answer: the change is kept, and goes again when the connection is back (global.js),
      // as the page closes, or on the next page.
      const strings = window.theme?.strings ?? {};
      toast((navigator.onLine === false && strings.cartOffline) || strings.cartError || 'Cart error');
    }
  },
});

if (globalThis.window) {
  // Unconfirmed changes are already kept (queue memory); global.js sends them at pagehide and
  // the next page applies them. Hiding the page sends what is still waiting for its timer.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') queue.flush();
  });
}

/** A click that opens a new tab or window leaves this page running, so it needn't wait. */
function leavesWithModifier(event) {
  return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button > 0;
}

class CartItems extends HTMLElement {
  connectedCallback() {
    this.unsubscribe = queue.subscribe(() => this.paint());
    this.onRendered = () => this.paint();
    document.addEventListener('cart:rendered', this.onRendered);
    this.dialog = this.closest('dialog');
    // Closing sends waiting taps at once: `dialog:close` comes with the click, `cancel` with Escape,
    // `close` (a task later) covers any other way the dialog closes.
    this.onClose = () => queue.flush();
    for (const type of ['dialog:close', 'cancel', 'close']) this.dialog?.addEventListener(type, this.onClose);

    this.addEventListener('click', (event) => this.onClick(event));
    this.addEventListener('change', (event) => {
      const input = event.target.closest?.('input[data-line-key]');
      if (!input) return;
      const quantity = lineQuantity(input.value);
      input.value = String(quantity);
      queue.set(input.dataset.lineKey, quantity);
    });
    // Checkout waits for pending changes, then submits as the shopper asked.
    this.addEventListener('submit', async (event) => {
      if (!queue.busy) return;
      event.preventDefault();
      const { name, value } = event.submitter ?? {};
      const action = event.target.getAttribute('action');
      const formId = event.target.id;
      await queue.flush();
      // The answer re-rendered the cart, so the form clicked is gone: submit the one that replaced it.
      const form = event.target.isConnected
        ? event.target
        : (formId && document.getElementById(formId)) || this.querySelector(`form[action="${action}"]`);
      if (!form) return;
      const button = name ? form.querySelector(`[type="submit"][name="${name}"]`) : null;
      if (typeof form.requestSubmit === 'function') {
        form.requestSubmit(button ?? undefined);
      } else {
        if (name) form.append(Object.assign(document.createElement('input'), { type: 'hidden', name, value }));
        form.submit();
      }
    });
    this.paint();
  }

  disconnectedCallback() {
    this.unsubscribe?.();
    document.removeEventListener('cart:rendered', this.onRendered);
    for (const type of ['dialog:close', 'cancel', 'close']) this.dialog?.removeEventListener(type, this.onClose);
  }

  onClick(event) {
    const step = event.target.closest('[data-step]');
    if (step) {
      const input = step.parentElement.querySelector('input[data-line-key]');
      if (!input) return;
      const quantity = lineQuantity(Number(input.value) + Number(step.dataset.step));
      input.value = String(quantity);
      queue.set(input.dataset.lineKey, quantity);
      return;
    }
    const remove = event.target.closest('[data-remove-line]');
    if (remove) {
      event.preventDefault();
      queue.remove(remove.dataset.removeLine);
      return;
    }
    // View cart, a line's title: wait for pending changes, then follow the link.
    const link = event.target.closest('a[href]');
    if (link && queue.busy && !leavesWithModifier(event) && (!link.target || link.target === '_self')) {
      event.preventDefault();
      queue.flush().then(() => window.location.assign(link.href));
    }
  }

  /** Where focus goes when its line is removed: the next line, the previous one, or the cart heading. */
  focusAfterRemoving(line) {
    const lines = [...this.querySelectorAll('.cart-line')];
    const index = lines.indexOf(line);
    const others = lines.filter((node) => node !== line && !node.inert);
    const next = others.find((node) => lines.indexOf(node) > index) ?? others.at(-1);
    return next?.querySelector('.cart-line__title') ?? this.closest('dialog, .section')?.querySelector('[data-cart-heading]') ?? null;
  }

  /** Puts what the shopper asked for back on screen, also after a re-render from an earlier response. */
  paint() {
    for (const line of this.querySelectorAll('.cart-line[data-line-key]')) {
      const key = line.dataset.lineKey;
      const wanted = queue.wanted(key);
      // Quantity 0 dims the line at once (a tap on + can still undo it); it locks once sent.
      line.classList.toggle('is-removing', wanted === 0 || queue.removing.has(key));
      const locked = queue.removing.has(key);
      if (locked && !line.inert && line.contains(document.activeElement)) this.focusAfterRemoving(line)?.focus();
      line.inert = locked;
      const input = line.querySelector('input[data-line-key]');
      if (input && wanted !== undefined && document.activeElement !== input) input.value = String(wanted);
    }
    if (queue.busy) this.setAttribute('aria-busy', 'true');
    else this.removeAttribute('aria-busy');
  }
}
defineElement('cart-items', CartItems);
if (globalThis.window) {
  // Taps made while this module was on its way (global.js showed and kept them).
  for (const { key, quantity, remove } of takeEarlyCartTaps()) {
    if (remove) queue.remove(key);
    else queue.set(key, quantity);
  }
}

class CartNote extends HTMLElement {
  connectedCallback() {
    const field = this.querySelector('textarea');
    field?.addEventListener('input', () => {
      clearTimeout(this.timer);
      this.timer = setTimeout(async () => {
        try {
          // In the same queue as quantity changes, without re-rendering the field being typed in.
          await cart.update({ note: field.value }, { render: false });
        } catch {
          return; // offline or leaving the page: the field still holds the text
        }
        const status = this.querySelector('[data-note-status]');
        if (status) status.textContent = status.dataset.saved;
      }, 600);
    });
  }
}
defineElement('cart-note', CartNote);
