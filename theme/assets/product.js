/* Product page: the variant picker (radio groups that also work as plain GET forms),
   the deferred native 3D model and AR button, the quantity stepper, the sticky add
   bar and the recently-viewed record. */
import { defineElement, hasWebGL2 } from '@theme/global';

/* ---------- Variant picker ---------- */
class VariantPicker extends HTMLElement {
  connectedCallback() {
    this.variants = JSON.parse(this.querySelector('[data-variants]')?.textContent || '[]');
    // A picture is written once: later variants with the same one give the index that has it.
    for (const variant of this.variants) {
      if (typeof variant.image === 'number') variant.image = this.variants[variant.image]?.image ?? null;
    }
    this.section = this.closest('.shopify-section') || document;
    this.live = this.querySelector('[data-variant-live]');
    const id = Number(this.dataset.current);
    this.current = this.variants.find((variant) => variant.id === id) || null;
    this.onChange = (event) => {
      if (event.target.matches('input[data-option-position]')) this.update();
    };
    // Without JavaScript each option group is its own GET form; with it, nothing submits.
    this.onSubmit = (event) => event.preventDefault();
    this.addEventListener('change', this.onChange);
    this.addEventListener('submit', this.onSubmit);
    this.markAvailability();
  }

  disconnectedCallback() {
    this.removeEventListener('change', this.onChange);
    this.removeEventListener('submit', this.onSubmit);
  }

  selection() {
    const chosen = [];
    for (const input of this.querySelectorAll('input[data-option-position]:checked')) {
      chosen[Number(input.dataset.optionPosition) - 1] = input.dataset.value;
    }
    return chosen;
  }

  find(chosen) {
    return this.variants.find((variant) => variant.options.every((value, i) => chosen[i] === undefined || chosen[i] === value));
  }

  /** Each value shows whether the combination it would make can be bought. */
  markAvailability() {
    const chosen = this.selection();
    for (const input of this.querySelectorAll('input[data-option-position]')) {
      const position = Number(input.dataset.optionPosition) - 1;
      const next = [...chosen];
      next[position] = input.dataset.value;
      const variant = this.find(next);
      if (variant) input.value = String(variant.id);
      const label = this.querySelector(`label[for="${input.id}"]`);
      label?.classList.toggle('is-unavailable', !variant || !variant.available);
    }
  }

  update() {
    const variant = this.find(this.selection());
    const scope = this.section;
    const strings = window.theme.strings;
    const addButton = scope.querySelector('[data-add-button]');
    const addLabel = scope.querySelector('[data-add-label]');
    const stickyButton = scope.querySelector('[data-sticky-button]');
    this.markAvailability();

    if (!variant) {
      addButton?.setAttribute('aria-disabled', 'true');
      stickyButton?.setAttribute('aria-disabled', 'true');
      if (addLabel) addLabel.textContent = strings.unavailable;
      this.announce(null);
      return;
    }
    this.current = variant;
    const idInput = scope.querySelector('[data-variant-id]');
    if (idInput) idInput.value = variant.id;
    for (const button of [addButton, stickyButton]) {
      if (!button) continue;
      if (variant.available) button.removeAttribute('aria-disabled');
      else button.setAttribute('aria-disabled', 'true');
    }
    if (addLabel) addLabel.textContent = variant.available ? strings.addToCart : strings.soldOut;
    const stock = scope.querySelector('[data-stock]');
    if (stock) stock.textContent = variant.available ? this.dataset.inStock || '' : '';
    for (const price of scope.querySelectorAll('[data-product-price] [data-price], [data-sticky-price] [data-price]')) {
      const now = document.createElement('span');
      now.textContent = variant.price;
      price.replaceChildren(now);
      if (variant.compare) {
        const was = document.createElement('s');
        was.textContent = variant.compare;
        price.append(' ', was);
      }
    }
    for (const node of scope.querySelectorAll('[data-option-current]')) {
      node.textContent = variant.options[Number(node.dataset.optionCurrent) - 1] || '';
    }
    for (const node of scope.querySelectorAll('[data-sticky-variant]')) node.textContent = variant.options.join(' / ');
    this.swapPoster(variant.image);
    this.announce(variant);

    // Only the product page's own picker owns the address bar (a featured product leaves it alone).
    if (this.hasAttribute('data-update-url')) {
      const url = new URL(window.location.href);
      url.searchParams.set('variant', variant.id);
      window.history.replaceState(window.history.state, '', url);
    }
    document.dispatchEvent(new CustomEvent('variant:change', { detail: { section: this.dataset.section, variant } }));
  }

  swapPoster(image) {
    if (!image) return;
    for (const img of this.section.querySelectorAll('img.variant-poster')) {
      if (img.currentSrc === image.src || img.getAttribute('src') === image.src) continue;
      img.srcset = image.srcset;
      img.src = image.src;
      img.alt = image.alt;
    }
  }

  /** One polite line for screen readers: what is selected, its price and stock. */
  announce(variant) {
    if (!this.live) return;
    const template = this.live.dataset.template || '';
    if (!variant) {
      this.live.textContent = window.theme.strings.unavailable;
      return;
    }
    this.live.textContent = template
      .replace('[options]', variant.options.join(', '))
      .replace('[price]', variant.price)
      .replace('[availability]', variant.available ? this.dataset.inStockShort || '' : window.theme.strings.soldOut);
  }
}
defineElement('variant-picker', VariantPicker);

/* ---------- Native 3D model (Shopify model viewer), loaded on request ---------- */
/* Shopify's model viewer UI (fullscreen and zoom controls) ships its stylesheet separately.
   Without it the controls render as tiles the size of the model and cover it, so the UI is
   only built once the stylesheet has loaded, and not at all if it fails. */
const MODEL_VIEWER_UI_CSS = 'https://cdn.shopify.com/shopifycloud/model-viewer-ui/assets/v1.0/model-viewer-ui.css';
function withModelViewerUIStyles(build) {
  let link = document.querySelector('link[data-model-viewer-ui]');
  if (link?.sheet) return build();
  if (!link) {
    link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = MODEL_VIEWER_UI_CSS;
    link.dataset.modelViewerUi = '';
    document.head.append(link);
  }
  link.addEventListener('load', build, { once: true });
}

/* Without WebGL 2 the model viewer opens as an empty tile and logs "Error creating WebGL context",
   so the photo stays and a short note takes the button's place. Asked as the tile nears the
   screen (not during page load), again on the tap, and once the viewer has loaded. */
const idle = window.requestIdleCallback ? (fn) => requestIdleCallback(fn, { timeout: 500 }) : (fn) => setTimeout(fn, 50);
const nearScreen =
  'IntersectionObserver' in window
    ? new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const tile = entry.target;
            nearScreen.unobserve(tile);
            idle(() => hasWebGL2() || tile.unavailable());
          }
        },
        { rootMargin: '300px' },
      )
    : null;

/* The keyboard ring on the model. model-viewer keeps the focused control in its shadow root, with
   its own 1 px line (in the browser's blue in Chrome); page CSS can't reach it, and the host never
   matches :focus-visible, so the theme's ring goes into that shadow root. Keyboard focus only;
   drawn inside the tile, whose rounded edge clips anything outside it. */
const MODEL_RING = '.userInput:focus-visible{outline:2px solid var(--color-text);outline-offset:-2px;border-radius:var(--radius)}';
function addModelRing(viewer) {
  const root = viewer.shadowRoot;
  if (!root || root.querySelector('style[data-theme-ring]')) return;
  const style = document.createElement('style');
  style.dataset.themeRing = '';
  style.textContent = MODEL_RING;
  root.append(style);
}

class ProductModel extends HTMLElement {
  connectedCallback() {
    this.button = this.querySelector('[data-model-load]');
    this.onClick = () => this.load();
    this.button?.addEventListener('click', this.onClick);
    nearScreen?.observe(this);
  }

  disconnectedCallback() {
    this.button?.removeEventListener('click', this.onClick);
    nearScreen?.unobserve(this);
  }

  /** No 3D here: the photo stays and the note says so (the AR button keeps its own check).
      `focus` after a tap: the pressed button is gone, so the note takes the focus (Safari
      doesn't focus a tapped button, so this can't wait for document.activeElement). */
  unavailable(focus = false) {
    const note = this.querySelector('[data-model-unavailable]');
    if (!note || !this.button) return;
    this.button.hidden = true;
    note.hidden = false;
    // "Open the 3D model" links would lead to a photo now.
    if (this.id) for (const link of document.querySelectorAll(`a[href="#${CSS.escape(this.id)}"]`)) link.hidden = true;
    if (focus) {
      note.tabIndex = -1;
      note.focus({ preventScroll: true });
    }
  }

  load() {
    const template = this.querySelector('template');
    const slot = this.querySelector('[data-model-slot]');
    if (!template || !slot || this.loaded) return;
    if (!hasWebGL2(true)) return this.unavailable(true);
    this.loaded = true;
    const poster = [...slot.childNodes];
    const putPosterBack = () => {
      slot.replaceChildren(...poster);
      this.classList.remove('is-loaded');
      this.removeAttribute('tabindex');
      this.loaded = false;
    };
    slot.replaceChildren(template.content.cloneNode(true));
    /* The pressed button hides now, so the tile holds the keyboard focus while the model
       loads; once it shows, focus moves to model-viewer's own control in its shadow root,
       where the arrow keys turn the model. Focus the person moved elsewhere stays put. */
    const hadFocus = this.contains(document.activeElement);
    this.tabIndex = -1;
    if (hadFocus) this.focus({ preventScroll: true });
    this.classList.add('is-loaded');
    const viewer = slot.querySelector('model-viewer');
    const focusModel = () => {
      if (document.activeElement !== this) return;
      viewer.shadowRoot?.querySelector('.userInput')?.focus({ preventScroll: true });
    };
    viewer?.addEventListener('poster-dismissed', focusModel, { once: true });
    // The GPU went away while it showed (a driver reset, too many contexts): back to the photo.
    const holdsFocus = () => this.contains(document.activeElement) || document.activeElement === this;
    viewer?.addEventListener('error', (event) => {
      if (event.detail?.type !== 'webglcontextlost') return;
      const refocus = holdsFocus();
      putPosterBack();
      this.unavailable(refocus);
    });
    const ready = (errors) => {
      const refocus = holdsFocus();
      if (errors || !viewer) {
        // model-viewer didn't load: the poster and the button come back, so it can be tried again.
        putPosterBack();
        if (refocus) this.button?.focus({ preventScroll: true });
        return;
      }
      if (!hasWebGL2(true)) {
        // Loaded, but no context could be made after the tap: keep the photo, say why.
        putPosterBack();
        this.unavailable(refocus);
        return;
      }
      customElements.whenDefined('model-viewer').then(() => addModelRing(viewer));
      /* The button click is the request for the model, so skip model-viewer's own
         poster step (reveal="interaction" otherwise waits for a second click). */
      viewer.dismissPoster?.();
      if (window.Shopify?.ModelViewerUI) {
        withModelViewerUIStyles(() => {
          // Shopify's UI starts paused behind its own poster button; play it, as the click asked for the model.
          this.ui = new window.Shopify.ModelViewerUI(viewer);
          this.ui.play?.();
        });
      }
    };
    if (window.Shopify?.loadFeatures) {
      window.Shopify.loadFeatures([{ name: 'model-viewer-ui', version: '1.0', onLoad: ready }]);
    } else {
      ready(new Error('Shopify.loadFeatures is not available'));
    }
  }
}
defineElement('product-model', ProductModel);

/* AR: Shopify XR adds the models and reveals [data-shopify-xr] buttons where AR works.
   It loads on the first sign of a person, so it stays off the first paint. */
function setupXR() {
  const sources = document.querySelectorAll('script[data-product-models]');
  if (!sources.length || !window.Shopify?.loadFeatures) return;
  const attach = (errors) => {
    if (errors) return;
    if (!window.ShopifyXR) {
      document.addEventListener('shopify_xr_initialized', () => attach(), { once: true });
      return;
    }
    for (const node of sources) {
      try {
        window.ShopifyXR.addModels(JSON.parse(node.textContent));
      } catch {
        /* a broken model list simply leaves the AR button hidden */
      }
      node.remove();
    }
    window.ShopifyXR.setupXRElements();
  };
  window.Shopify.loadFeatures([{ name: 'shopify-xr', version: '1.0', onLoad: attach }]);
}
if (document.querySelector('script[data-product-models]')) {
  const events = ['scroll', 'touchstart', 'pointerdown', 'pointermove', 'keydown'];
  const go = () => {
    for (const name of events) removeEventListener(name, go);
    setupXR();
  };
  for (const name of events) addEventListener(name, go, { passive: true, once: true });
}

/* ---------- Quantity stepper ---------- */
document.addEventListener('click', (event) => {
  const step = event.target.closest('[data-qty-step]');
  if (!step) return;
  const input = step.parentElement.querySelector('input');
  input.value = String(Math.min(99, Math.max(1, Number(input.value || 1) + Number(step.dataset.qtyStep))));
});

/* ---------- Sticky add bar ---------- */
/* Matches the short-screen rules in section-main-product.css (phones on their side). */
const SHORT_SCREEN = '(min-width: 600px) and (max-height: 500px)';

class StickyAdd extends HTMLElement {
  connectedCallback() {
    this.source = document.querySelector('[data-sticky-source]');
    if (!this.source || !('IntersectionObserver' in window)) return;
    this.hidden = false;
    this.inert = true;
    this.short = window.matchMedia(SHORT_SCREEN);
    this.onTurn = () => this.watch();
    this.short.addEventListener?.('change', this.onTurn);
    this.watch();
  }

  /* Elsewhere it is shown once the main buy buttons have scrolled away above, so the action
     stays in reach. That root reaches far below the screen, so "not intersecting" can only
     mean "above it": on phones the buttons start below the fold, and a fling or a jump link
     that carries them straight past the screen would otherwise never cross a threshold.
     On a short screen the buttons start a screen or two down, so the bar is there from the
     start and steps aside only while the whole Add to cart button is on screen. */
  watch() {
    this.observer?.disconnect();
    const short = this.short.matches;
    const target = (short && this.source.querySelector('[data-add-button]')) || this.source;
    this.observer = new IntersectionObserver(
      (entries) => {
        // A jump can queue several entries for the one target before this runs: the last is now.
        const entry = entries[entries.length - 1];
        const away = short ? entry.intersectionRatio < 0.98 : !entry.isIntersecting;
        this.classList.toggle('is-visible', away);
        this.inert = !away;
      },
      short ? { threshold: [0, 0.98] } : { rootMargin: '0px 0px 100000px 0px' },
    );
    this.observer.observe(target);
  }

  disconnectedCallback() {
    this.observer?.disconnect();
    this.short?.removeEventListener?.('change', this.onTurn);
  }
}
defineElement('sticky-add', StickyAdd);

/* ---------- Recently viewed (newest first, 8 kept) ---------- */
try {
  const entry = JSON.parse(document.querySelector('[data-recently-viewed-entry]')?.textContent || 'null');
  if (entry) {
    const key = 'actuate:recently-viewed';
    const list = JSON.parse(localStorage.getItem(key) || '[]').filter((item) => item.handle !== entry.handle);
    list.unshift({ ...entry, at: Date.now() });
    localStorage.setItem(key, JSON.stringify(list.slice(0, 8)));
  }
} catch {
  /* storage can be unavailable (private mode); recently viewed simply stays empty */
}
