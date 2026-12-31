/* Actuate keyboard module: the 3D stages (exploded hero, configurator, type-to-test),
   the switch sound synth and sampler, the switch cut-away and the build guide.
   three.js lives in actuate-3d.js and is imported only when a stage is about to show.
   With reduced motion, Save-Data or no WebGL it never loads: the poster image stays,
   and every stage keeps a text equivalent in the page. */
import { defineElement, prefersReducedMotion, reportUnlessLeaving } from '@theme/global';

/* ---------- When may 3D run ---------- */
let webgl;
function hasWebGL() {
  if (webgl !== undefined) return webgl;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    webgl = Boolean(gl);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    webgl = false;
  }
  return webgl;
}

export function canAnimate3D() {
  const three = window.theme && window.theme.three;
  if (!three || !three.enabled || !three.url) return false;
  if (prefersReducedMotion()) return false;
  if (navigator.connection && navigator.connection.saveData) return false;
  return hasWebGL();
}

/* three.js waits for the first sign of a person (scroll, touch, pointer, key), so it never
   competes with the poster for the first paint or blocks the main thread of a page nobody
   has touched yet. The poster is the same camera and look, so nothing jumps when it swaps. */
let person;
function firstInput() {
  person ??= new Promise((resolve) => {
    const events = ['scroll', 'wheel', 'touchstart', 'pointerdown', 'pointermove', 'keydown'];
    const go = () => {
      for (const name of events) removeEventListener(name, go);
      resolve();
    };
    for (const name of events) addEventListener(name, go, { passive: true });
  });
  return person;
}

let bundle;
function loadThree() {
  // The scenes import three.js (a separate, minified third-party file) by its import-map name;
  // asking for both at once fetches them in parallel instead of one after the other.
  bundle ??= Promise.all([import('@theme/three'), import(window.theme.three.url)]).then(([, scenes]) => scenes).catch((error) => {
    bundle = undefined;
    throw error;
  });
  return bundle;
}

const readJSON = (node) => {
  try {
    return JSON.parse(node?.textContent || 'null');
  } catch {
    return null;
  }
};

const LAYOUTS = ['65', '75', 'tkl'];

/* ---------- Base stage: mount on demand, dispose when the section goes ---------- */
class StageElement extends HTMLElement {
  connectedCallback() {
    this.init();
  }

  disconnectedCallback() {
    this.teardown();
  }

  init() {
    if (this.armed) return;
    this.armed = true;
    this.look = { ...(readJSON(this.querySelector('[data-look]')) || {}), ...this.pendingLook };
    this.setup?.();
    // A stage without a known board layout keeps its poster (a section with no board picked).
    if (!LAYOUTS.includes(this.look.layout) || !canAnimate3D()) {
      this.fallback();
      return;
    }
    this.arm();
  }

  /** Default trigger: the stage comes within 200 px of the viewport after someone has interacted. */
  arm() {
    this.observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        this.observer.disconnect();
        this.startWhenTouched();
      },
      { rootMargin: '200px 0px' },
    );
    this.observer.observe(this);
  }

  startWhenTouched() {
    firstInput().then(() => {
      if (this.armed) this.start();
    });
  }

  async start() {
    if (this.controller || this.starting) return;
    this.starting = true;
    try {
      const three = await loadThree();
      if (!this.armed) return;
      const controller = await this.mount(three);
      if (!this.armed) {
        controller.dispose();
        return;
      }
      this.controller = controller;
    } catch (error) {
      // The poster stays at once; the console hears about it only if the page is staying.
      this.fallback();
      reportUnlessLeaving(error, (real) => console.warn('Actuate: 3D stage fell back to its poster.', real));
    } finally {
      this.starting = false;
    }
  }

  fallback() {
    this.classList.add('is-static');
  }

  setLook(next) {
    this.look = { ...this.look, ...next };
    if (!this.armed) this.pendingLook = { ...this.pendingLook, ...next };
    this.controller?.update(next);
  }

  teardown() {
    this.armed = false;
    this.observer?.disconnect();
    this.cleanup?.();
    this.controller?.dispose();
    this.controller = null;
    this.classList.remove('is-live');
  }
}

/* ---------- Hero: scroll-scrubbed exploded view ---------- */
class ExplodedView extends StageElement {
  /* The hero is on screen at load, so it only waits for the first interaction. */
  arm() {
    this.startWhenTouched();
  }

  mount(three) {
    return three.mountExploded(this, this.look);
  }
}
defineElement('exploded-view', ExplodedView);

/* ---------- Configurator stage: follows the selected variant ---------- */
class BoardStage extends StageElement {
  setup() {
    this.onVariant = (event) => {
      if (event.detail?.section !== this.dataset.section || !event.detail.variant?.look) return;
      this.setLook(event.detail.variant.look);
    };
    document.addEventListener('variant:change', this.onVariant);
    // The picker may have changed before this module arrived.
    const picker = document.querySelector(`variant-picker[data-section="${this.dataset.section}"]`);
    if (picker?.current?.look) this.look = { ...this.look, ...picker.current.look };
  }

  mount(three) {
    return three.mountConfigurator(this, this.look);
  }

  teardown() {
    document.removeEventListener('variant:change', this.onVariant);
    super.teardown();
  }
}
defineElement('board-stage', BoardStage);

/* ---------- Switch sound: synthesised on demand, off until asked for ---------- */
const PROFILES = {
  linear: { body: 170, tone: 850, q: 0.9, decay: 0.05, up: 0.45, click: 0 },
  tactile: { body: 210, tone: 1250, q: 1.3, decay: 0.042, up: 0.4, click: 0 },
  clicky: { body: 240, tone: 1700, q: 1.5, decay: 0.036, up: 0.7, click: 1 },
};
let audio;
let noiseBuffer;
let master;
function audioContext() {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) return null;
  if (!audio) {
    audio = new Context();
    master = audio.createGain();
    master.gain.value = 0.6;
    master.connect(audio.destination);
    const length = Math.floor(audio.sampleRate * 0.08);
    noiseBuffer = audio.createBuffer(1, length, audio.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (audio.state === 'suspended') audio.resume();
  return audio;
}

function burst(ac, time, { type, frequency, q, peak, decay }) {
  const source = ac.createBufferSource();
  source.buffer = noiseBuffer;
  const filter = ac.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = frequency;
  filter.Q.value = q;
  const envelope = ac.createGain();
  envelope.gain.setValueAtTime(0.0001, time);
  envelope.gain.exponentialRampToValueAtTime(peak, time + 0.002);
  envelope.gain.exponentialRampToValueAtTime(0.0001, time + decay);
  source.connect(filter).connect(envelope).connect(master);
  source.start(time);
  source.stop(time + decay + 0.02);
}

/** One key event: down is the full stroke, up the quieter return. */
export function clack(type, down = true, delay = 0) {
  const ac = audioContext();
  if (!ac) return;
  const p = PROFILES[type] || PROFILES.linear;
  const t = ac.currentTime + delay;
  const level = down ? 1 : p.up;
  if (p.click) burst(ac, t, { type: 'highpass', frequency: 3800, q: 0.7, peak: 0.55 * level, decay: 0.012 });
  const strike = t + (p.click ? 0.012 : 0);
  burst(ac, strike, { type: 'bandpass', frequency: p.tone * (down ? 1 : 1.3), q: p.q, peak: 0.6 * level, decay: p.decay });
  const body = ac.createOscillator();
  body.frequency.setValueAtTime(p.body * (down ? 1 : 1.35), strike);
  body.frequency.exponentialRampToValueAtTime(p.body * 0.6, strike + 0.05);
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, strike);
  gain.gain.exponentialRampToValueAtTime(0.3 * level, strike + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, strike + 0.06);
  body.connect(gain).connect(master);
  body.start(strike);
  body.stop(strike + 0.08);
}

/** Liquid's handle filter, near enough for option values ("Linear" -> "linear"). */
const handleize = (value = '') =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const keyLabel = (code, key) => {
  if (key && key.length === 1 && key !== ' ') return key.toUpperCase();
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code.replace(/(Left|Right)$/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
};

/* ---------- Type-to-test ---------- */
class TypeTest extends StageElement {
  setup() {
    this.field = this.querySelector('[data-type-field]');
    this.readout = this.querySelector('[data-readout]');
    this.soundButton = this.querySelector('[data-sound]');
    this.held = new Set();
    this.type = this.querySelector('input[data-switch]:checked')?.value || 'linear';

    const press = (code, down, key) => {
      const found = this.controller?.press?.(code, down);
      if (down) {
        if (this.readout) this.readout.textContent = keyLabel(code, key);
        this.classList.toggle('is-miss', found === false);
      }
      if (this.sound) clack(this.type, down);
    };
    this.press = press;

    this.onKeyDown = (event) => {
      if (event.repeat || this.held.has(event.code)) return;
      this.held.add(event.code);
      press(event.code, true, event.key);
    };
    this.onKeyUp = (event) => {
      if (!this.held.delete(event.code)) return;
      press(event.code, false);
    };
    this.onBlur = () => {
      for (const code of this.held) press(code, false);
      this.held.clear();
    };
    this.onInput = () => {
      if (this.field.value.length > 80) this.field.value = this.field.value.slice(-40);
    };
    this.onChange = (event) => {
      if (!event.target.matches('input[data-switch]')) return;
      this.useSwitch(event.target.value);
      this.pushToForm(event.target.value);
    };
    // The board's own form on the page (its options picker), kept on the same switch both ways.
    this.picker = this.findPicker();
    this.onPick = (event) => {
      const kind = this.switchIn(event.target);
      if (kind) this.pullFromForm(kind);
    };
    this.picker?.addEventListener('change', this.onPick);
    // The form may have changed before this module arrived.
    const picked = this.picker?.querySelector(`input[data-option-position="${this.dataset.switchOption}"]:checked`);
    if (picked) this.pullFromForm(this.switchIn(picked));
    this.onSound = () => {
      this.sound = !this.sound;
      this.soundButton.setAttribute('aria-pressed', String(this.sound));
      if (this.sound) audioContext();
    };
    this.onStageClick = (event) => {
      if (!this.controller && event.target.closest('[data-stage]')) this.field?.focus();
    };

    this.field?.addEventListener('keydown', this.onKeyDown);
    this.field?.addEventListener('keyup', this.onKeyUp);
    this.field?.addEventListener('blur', this.onBlur);
    this.field?.addEventListener('input', this.onInput);
    this.soundButton?.addEventListener('click', this.onSound);
    this.addEventListener('change', this.onChange);
    this.addEventListener('click', this.onStageClick);
    if (this.soundButton) this.soundButton.hidden = false;
    this.look.stem = this.type;
  }

  mount(three) {
    return three.mountTypeTest(this, this.look, (code, down) => this.press(code, down));
  }

  useSwitch(kind) {
    this.type = kind;
    this.setLook({ stem: kind });
  }

  /** The product page's picker for this board, else the nearest one above the test, else any. */
  findPicker() {
    const { board, switchOption } = this.dataset;
    if (!board || !switchOption) return null;
    const pickers = [...document.querySelectorAll(`variant-picker[data-product="${board}"]`)];
    const above = pickers.filter((picker) => picker.compareDocumentPosition(this) & Node.DOCUMENT_POSITION_FOLLOWING);
    return pickers.find((picker) => picker.hasAttribute('data-update-url')) || above.at(-1) || pickers[0] || null;
  }

  /** The test's switch kind for a picker input of the board's switch option, if it is one. */
  switchIn(input) {
    if (!input?.matches?.(`input[data-option-position="${this.dataset.switchOption}"]:checked`)) return null;
    const kind = handleize(input.dataset.value);
    return this.querySelector(`input[data-switch][value="${kind}"]`) ? kind : null;
  }

  pullFromForm(kind) {
    if (!kind) return;
    const radio = this.querySelector(`input[data-switch][value="${kind}"]`);
    if (radio && !radio.checked) radio.checked = true;
    if (kind !== this.type) this.useSwitch(kind);
  }

  pushToForm(kind) {
    const inputs = this.picker?.querySelectorAll(`input[data-option-position="${this.dataset.switchOption}"]`) || [];
    const input = [...inputs].find((candidate) => handleize(candidate.dataset.value) === kind);
    if (!input || input.checked) return;
    input.checked = true;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  teardown() {
    this.field?.removeEventListener('keydown', this.onKeyDown);
    this.field?.removeEventListener('keyup', this.onKeyUp);
    this.field?.removeEventListener('blur', this.onBlur);
    this.field?.removeEventListener('input', this.onInput);
    this.soundButton?.removeEventListener('click', this.onSound);
    this.removeEventListener('change', this.onChange);
    this.removeEventListener('click', this.onStageClick);
    this.picker?.removeEventListener('change', this.onPick);
    super.teardown();
  }
}
defineElement('type-test', TypeTest);

/* ---------- Sound samples: a typed phrase per switch, only on a click ---------- */
const PHRASE = [0, 0.11, 0.2, 0.34, 0.42, 0.55, 0.61, 0.74, 0.86, 0.93, 1.08, 1.16, 1.27, 1.4, 1.62];
class SoundSampler extends HTMLElement {
  connectedCallback() {
    this.onClick = (event) => {
      const button = event.target.closest('[data-sample]');
      if (!button || button.hasAttribute('data-playing')) return;
      const type = button.dataset.sample;
      if (!audioContext()) return;
      for (const at of PHRASE) {
        clack(type, true, at);
        clack(type, false, at + 0.07);
      }
      button.setAttribute('data-playing', '');
      clearTimeout(button.playTimer);
      button.playTimer = setTimeout(() => button.removeAttribute('data-playing'), 1800);
    };
    this.addEventListener('click', this.onClick);
    for (const button of this.querySelectorAll('[data-sample]')) button.disabled = false;
  }

  disconnectedCallback() {
    this.removeEventListener('click', this.onClick);
  }
}
defineElement('sound-sampler', SoundSampler);

/* ---------- Switch cut-away: drag the stem through its travel ---------- */
class SwitchCutaway extends HTMLElement {
  connectedCallback() {
    this.range = this.querySelector('[data-depth]');
    this.readout = this.querySelector('[data-depth-readout]');
    this.marker = this.querySelector('[data-marker]');
    if (!this.range) return;
    this.travel = Number(this.range.max) || 4;
    this.actuation = Number(this.dataset.actuation) || 2;
    this.points = (this.dataset.curve || '')
      .trim()
      .split(/\s+/)
      .map((pair) => pair.split(',').map(Number))
      .filter((pair) => pair.length === 2 && pair.every(Number.isFinite));
    this.onInput = () => this.set(Number(this.range.value));
    this.range.addEventListener('input', this.onInput);
    this.range.closest('[hidden]')?.removeAttribute('hidden');
    this.set(Number(this.range.value));
    if (!prefersReducedMotion() && 'IntersectionObserver' in window) {
      this.observer = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) return;
        this.observer.disconnect();
        this.demo();
      }, { threshold: 0.6 });
      this.observer.observe(this);
    }
  }

  disconnectedCallback() {
    this.range?.removeEventListener('input', this.onInput);
    this.observer?.disconnect();
    cancelAnimationFrame(this.frame);
  }

  /** One full press and release so the diagram explains itself; any input stops it. */
  demo() {
    const start = performance.now();
    const length = 1600;
    const stop = () => cancelAnimationFrame(this.frame);
    this.range.addEventListener('pointerdown', stop, { once: true });
    this.range.addEventListener('keydown', stop, { once: true });
    const step = (now) => {
      const t = Math.min(1, (now - start) / length);
      const wave = t < 0.5 ? t * 2 : 2 - t * 2;
      const eased = wave < 0.5 ? 2 * wave * wave : 1 - (-2 * wave + 2) ** 2 / 2;
      this.set(eased * this.travel, true);
      if (t < 1) this.frame = requestAnimationFrame(step);
      else this.set(Number(this.range.value));
    };
    this.frame = requestAnimationFrame(step);
  }

  set(depth, demo = false) {
    const fraction = Math.max(0, Math.min(1, depth / this.travel));
    this.style.setProperty('--depth', fraction.toFixed(4));
    this.toggleAttribute('data-actuated', depth >= this.actuation);
    if (!demo && this.readout) {
      const template = depth >= this.actuation ? this.dataset.labelOn : this.dataset.labelOff;
      this.readout.textContent = (template || '').replace('[mm]', depth.toFixed(1));
    }
    if (this.marker && this.points.length > 1) {
      const x = Number(this.dataset.originX) + depth * Number(this.dataset.scaleX);
      let y = this.points[0][1];
      for (let i = 1; i < this.points.length; i++) {
        const [x0, y0] = this.points[i - 1];
        const [x1, y1] = this.points[i];
        if (x >= x0 && x <= x1) {
          y = x1 === x0 ? y1 : y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
          break;
        }
        y = y1;
      }
      this.marker.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
    }
  }
}
defineElement('switch-cutaway', SwitchCutaway);

/* ---------- Build guide: the step in view lights its layer ---------- */
class BuildGuide extends HTMLElement {
  connectedCallback() {
    const steps = [...this.querySelectorAll('[data-step-layer]')];
    if (!steps.length || !('IntersectionObserver' in window)) return;
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) this.dataset.activeLayer = entry.target.dataset.stepLayer;
        }
      },
      { rootMargin: '-40% 0px -50% 0px' },
    );
    for (const step of steps) this.observer.observe(step);
    this.onFocus = (event) => {
      const step = event.target.closest('[data-step-layer]');
      if (step) this.dataset.activeLayer = step.dataset.stepLayer;
    };
    this.addEventListener('focusin', this.onFocus);
    this.addEventListener('pointerover', this.onFocus);
  }

  disconnectedCallback() {
    this.observer?.disconnect();
    this.removeEventListener('focusin', this.onFocus);
    this.removeEventListener('pointerover', this.onFocus);
  }
}
defineElement('build-guide', BuildGuide);

/* ---------- Theme editor: dispose on unload, re-init on load ---------- */
const STAGES = 'exploded-view, board-stage, type-test';
document.addEventListener('shopify:section:unload', (event) => {
  for (const stage of event.target.querySelectorAll(STAGES)) stage.teardown();
});
document.addEventListener('shopify:section:load', (event) => {
  for (const stage of event.target.querySelectorAll(STAGES)) stage.init();
});
