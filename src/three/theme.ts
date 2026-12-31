/**
 * Storefront scenes, loaded by theme/assets/keeb.js with a dynamic import only when a 3D
 * section is near the viewport (or, for the hero, on the first interaction). Each mount returns
 * a controller with update() and dispose(), so the theme editor can unload and reload sections.
 */
import * as THREE from 'three';
import { Board, LAYERS, actuate, type LayerName } from './board.js';
import { FINISHES, KEYCAPS, PLATES, STEMS, type Finish, type KeycapColors } from './palette.js';
import { Stage, VIEWS, fitCamera } from './stage.js';
import type { LayoutId } from './layouts.js';

export type Look = {
  layout: LayoutId;
  finish?: Finish | string;
  keycaps?: KeycapColors | string;
  stem?: string;
  plate?: Finish | string;
};
export type Controller = { update(look: Partial<Look>): void; dispose(): void; press?(code: string, down: boolean): boolean };

const finishOf = (v: Finish | string | undefined, fallback: Finish) => (typeof v === 'string' ? FINISHES[v] ?? fallback : v ?? fallback);
const capsOf = (v: KeycapColors | string | undefined) => (typeof v === 'string' ? KEYCAPS[v] ?? KEYCAPS.workstation : v ?? KEYCAPS.workstation);
const stemOf = (v: string | undefined) => (v && v.startsWith('#') ? v : STEMS[(v as keyof typeof STEMS) ?? 'linear'] ?? STEMS.linear);

async function fontFor(root: HTMLElement) {
  const family = getComputedStyle(root).getPropertyValue('--font-display-family').trim() || 'Archivo';
  try {
    await document.fonts.load(`600 40px ${family}`);
  } catch {
    /* the atlas falls back to the system sans */
  }
  return `${family}, "Helvetica Neue", Arial, sans-serif`;
}

/** Shared plumbing: canvas in [data-stage], resize, visibility pause, render on demand. */
class Scene {
  readonly stage: Stage;
  readonly board: Board;
  private resizer: ResizeObserver;
  private observer: IntersectionObserver;
  private visible = false;
  private dirty = true;
  private running = false;
  private last = 0;
  onFrame?: (dt: number) => boolean;
  onResize?: () => void;

  constructor(readonly root: HTMLElement, look: Look, font: string) {
    const box = (root.querySelector('[data-stage]') as HTMLElement | null) ?? root;
    const canvas = document.createElement('canvas');
    canvas.className = 'stage__canvas';
    canvas.setAttribute('aria-hidden', 'true');
    box.append(canvas);
    this.stage = new Stage({ canvas });
    this.board = new Board({
      layout: look.layout,
      finish: finishOf(look.finish, FINISHES['warm-grey']),
      keycaps: capsOf(look.keycaps),
      stem: stemOf(look.stem),
      plate: finishOf(look.plate, PLATES.polycarbonate),
      font,
    });
    this.stage.root.add(this.board.group);
    const size = this.board.bounds().getSize(new THREE.Vector3());
    this.stage.setShadow(size.x * 0.96, size.z * 0.96, 0.34);

    this.resizer = new ResizeObserver(() => {
      const rect = box.getBoundingClientRect();
      this.stage.setSize(rect.width, rect.height);
      this.onResize?.();
      this.invalidate();
    });
    this.resizer.observe(box);
    this.observer = new IntersectionObserver(([entry]) => {
      this.visible = entry.isIntersecting;
      this.kick();
    });
    this.observer.observe(box);
    document.addEventListener('visibilitychange', this.kick);
  }

  invalidate() {
    this.dirty = true;
    this.kick();
  }

  private kick = () => {
    const want = this.visible && document.visibilityState === 'visible';
    if (want && !this.running) {
      this.running = true;
      this.last = performance.now();
      this.stage.renderer.setAnimationLoop(this.frame);
    } else if (!want && this.running) {
      this.running = false;
      this.stage.renderer.setAnimationLoop(null);
    }
  };

  private frame = (now: number) => {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const moving = this.board.tick(dt);
    const animating = this.onFrame?.(dt) ?? false;
    if (this.dirty || moving || animating) {
      this.stage.render();
      if (this.dirty) this.root.classList.add('is-live');
      this.dirty = false;
    }
  };

  update(look: Partial<Look>) {
    if (look.finish) this.board.setFinish(finishOf(look.finish, FINISHES['warm-grey']));
    if (look.keycaps) this.board.setKeycaps(capsOf(look.keycaps));
    if (look.stem) this.board.setStem(stemOf(look.stem));
    if (look.plate) this.board.setPlate(finishOf(look.plate, PLATES.polycarbonate));
    this.invalidate();
  }

  dispose() {
    this.resizer.disconnect();
    this.observer.disconnect();
    document.removeEventListener('visibilitychange', this.kick);
    this.board.dispose();
    this.stage.dispose();
    this.stage.renderer.domElement.remove();
    this.root.classList.remove('is-live');
  }
}

const mobile = () => matchMedia('(max-width: 749px)').matches;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Exploded view: the section is tall, its stage is sticky. Scroll progress lifts the layers
 * apart (0.1 to 0.5), holds, and sets them back (0.65 to 0.95). Labels follow their layers.
 */
export async function mountExploded(root: HTMLElement, look: Look): Promise<Controller> {
  const scene = new Scene(root, look, await fontFor(root));
  const { board, stage } = scene;
  const labels = new Map<LayerName, HTMLElement>();
  root.querySelectorAll<HTMLElement>('[data-layer]').forEach((el) => labels.set(el.dataset.layer as LayerName, el));
  const start = { pos: new THREE.Vector3(), target: new THREE.Vector3() };
  const end = { pos: new THREE.Vector3(), target: new THREE.Vector3() };
  let explode = -1;
  const anchor = new THREE.Vector3();

  const poses = () => {
    const aspect = stage.width / stage.height;
    board.setExplode(0);
    const a = fitCamera(stage.camera, board.bounds(), VIEWS.product, aspect);
    start.pos.copy(stage.camera.position);
    start.target.copy(a.target);
    board.setExplode(1);
    const b = fitCamera(stage.camera, board.bounds(), { ...VIEWS.exploded, margin: mobile() ? 0.12 : 0.1 }, aspect);
    end.pos.copy(stage.camera.position);
    end.target.copy(b.target);
    board.setExplode(Math.max(0, explode));
    explode = -1;
    place();
  };

  // The scroll track is the tall part that pins the stage; without one, the whole section.
  const track = root.querySelector<HTMLElement>('[data-track]') ?? root;
  const progress = () => {
    const rect = track.getBoundingClientRect();
    const travel = rect.height - innerHeight;
    if (travel <= 0) return 0;
    return clamp01(-rect.top / travel);
  };
  const amount = (p: number) => (p < 0.1 ? 0 : p < 0.5 ? (p - 0.1) / 0.4 : p < 0.65 ? 1 : p < 0.95 ? 1 - (p - 0.65) / 0.3 : 0);
  const target = new THREE.Vector3();

  const place = () => {
    const t = amount(progress());
    if (t === explode) return;
    explode = t;
    board.setExplode(t);
    const e = actuate(t);
    stage.camera.position.lerpVectors(start.pos, end.pos, e);
    target.lerpVectors(start.target, end.target, e);
    stage.camera.lookAt(target);
    stage.camera.updateMatrixWorld(true);
    LAYERS.forEach((name, i) => {
      const el = labels.get(name);
      if (!el) return;
      board.layerAnchor(name, anchor).project(stage.camera);
      const x = (anchor.x * 0.5 + 0.5) * stage.width;
      const y = (-anchor.y * 0.5 + 0.5) * stage.height;
      const show = clamp01((t - 0.55 - i * 0.04) / 0.25);
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      el.style.opacity = show.toFixed(3);
    });
    root.style.setProperty('--explode', t.toFixed(3));
    scene.invalidate();
  };

  scene.onResize = poses;
  const onScroll = () => place();
  addEventListener('scroll', onScroll, { passive: true });
  return {
    update: (next) => scene.update(next),
    dispose() {
      removeEventListener('scroll', onScroll);
      scene.dispose();
    },
  };
}

/** Configurator: the selected variant's look, a small settle on every change, drag to turn. */
export async function mountConfigurator(root: HTMLElement, look: Look): Promise<Controller> {
  const scene = new Scene(root, look, await fontFor(root));
  const { board, stage } = scene;
  const home = board.group.position.y;
  let settle = 1;
  let yaw = 0;
  let yawTarget = 0;
  let dragging: { x: number; yaw: number } | null = null;
  const canvas = stage.renderer.domElement;

  scene.onResize = () => fitCamera(stage.camera, board.bounds(), VIEWS.product, stage.width / stage.height);
  scene.onFrame = (dt) => {
    let moving = false;
    if (settle < 1) {
      settle = Math.min(1, settle + dt / 0.42);
      board.group.position.y = home + 7 * (1 - actuate(settle));
      moving = true;
    }
    if (Math.abs(yawTarget - yaw) > 1e-4) {
      yaw += (yawTarget - yaw) * Math.min(1, dt * 14);
      board.group.rotation.y = yaw;
      moving = true;
    }
    return moving;
  };
  const down = (e: PointerEvent) => {
    dragging = { x: e.clientX, yaw: yawTarget };
    canvas.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    if (!dragging) return;
    yawTarget = Math.max(-0.7, Math.min(0.7, dragging.yaw + (e.clientX - dragging.x) / 260));
    scene.invalidate();
  };
  const up = () => {
    dragging = null;
  };
  canvas.style.touchAction = 'pan-y';
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  return {
    update(next) {
      scene.update(next);
      if (!reduce.matches) settle = 0;
    },
    dispose() {
      scene.dispose();
    },
  };
}

/** Type-to-test: keys travel 4 mm on keydown and spring back on keyup; tap a key to press it. */
export async function mountTypeTest(root: HTMLElement, look: Look, onTap?: (code: string, down: boolean) => void): Promise<Controller> {
  const scene = new Scene(root, look, await fontFor(root));
  const { board, stage } = scene;
  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const caps = board.layers.keycaps.children[0] as THREE.Mesh;
  const keyIndex = caps.geometry.getAttribute('keyIndex') as THREE.BufferAttribute;
  const index = caps.geometry.index!;
  let held: string | null = null;
  scene.onResize = () => fitCamera(stage.camera, board.bounds(), VIEWS.top, stage.width / stage.height);
  const canvas = stage.renderer.domElement;
  const pick = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(pointer, stage.camera);
    const hit = ray.intersectObject(caps, false)[0];
    if (!hit || hit.faceIndex == null) return null;
    const vertex = index.getX(hit.faceIndex * 3);
    return board.keyAt(Math.round(keyIndex.getX(vertex)))?.code ?? null;
  };
  const down = (e: PointerEvent) => {
    const code = pick(e);
    if (!code) return;
    held = code;
    board.setPressed(code, true);
    onTap?.(code, true);
    scene.invalidate();
  };
  const up = () => {
    if (!held) return;
    board.setPressed(held, false);
    onTap?.(held, false);
    held = null;
    scene.invalidate();
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointerleave', up);
  canvas.addEventListener('pointercancel', up);
  return {
    update: (next) => scene.update(next),
    press(code, isDown) {
      if (!board.hasKey(code)) return false;
      board.setPressed(code, isDown);
      scene.invalidate();
      return true;
    },
    dispose() {
      scene.dispose();
    },
  };
}
