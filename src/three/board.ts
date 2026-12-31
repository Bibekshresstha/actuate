/**
 * The keyboard as one object: case, gasket strips, PCB, plate, switches and keycaps, each a
 * layer that can be lifted for the exploded view. Keycaps and stems are each one merged mesh;
 * a per-vertex key index and a 1-pixel-high press texture move single keys in the shader.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { visibleBox } from './stage.js';
import { layout as getLayout, UNIT, type Key, type Layout, type LayoutId } from './layouts.js';
import { FINISHES, GASKET_COLOR, HOUSING_COLOR, KEYCAPS, PCB_COLOR, PLATES, STEMS, type Finish, type KeycapColors } from './palette.js';
import {
  STACK, capTop, caseGeometry, gasketGeometry, keyCentre, keycapGeometry, pcbGeometry, plateGeometry,
  stemGeometry, switchHousingGeometry, type Profile,
} from './parts.js';

export const LAYERS = ['case', 'gasket', 'pcb', 'plate', 'switches', 'keycaps'] as const;
export type LayerName = (typeof LAYERS)[number];
/** How far each layer lifts when fully exploded (mm). */
const LIFT: Record<LayerName, number> = { case: 0, gasket: 30, pcb: 18, plate: 46, switches: 74, keycaps: 108 };

export type BoardOptions = {
  layout: LayoutId;
  finish?: Finish;
  keycaps?: KeycapColors;
  stem?: string;
  plate?: Finish;
  profile?: Profile;
  angle?: number;
  font?: string;
  /** Leave out the switches and PCB (product GLBs only show what you see). */
  shell?: boolean;
};

const ATLAS_W = 2048;
const ATLAS_H = 1024;
const CELL = 128;
const PAD = 10;

type Slot = { x: number; y: number; w: number };

/** Atlas cells, shelf-packed: a key gets as many 128 px cells as its top is wide (max 4), so wide legends stay sharp. */
function atlasSlots(keys: readonly Key[]): Slot[] {
  let x = 0;
  let y = 0;
  return keys.map((key) => {
    const top = capTop(key.w);
    const w = CELL * Math.min(4, Math.max(1, Math.round(top.w / top.d)));
    if (x + w > ATLAS_W) {
      x = 0;
      y += CELL;
    }
    const slot = { x, y, w };
    x += w;
    if (y + CELL > ATLAS_H) throw new Error('keycap atlas full');
    return slot;
  });
}

export class Board {
  readonly group = new THREE.Group();
  readonly layout: Layout;
  readonly layers = {} as Record<LayerName, THREE.Group>;
  readonly width: number;
  readonly depth: number;
  readonly bezel = 10;
  readonly angle: number;
  readonly atlas: HTMLCanvasElement;
  private readonly slots: Slot[];
  private atlasTexture: THREE.CanvasTexture;
  private pressData: Uint8Array;
  private pressTexture: THREE.DataTexture;
  private press: Float32Array;
  private pressTarget: Float32Array;
  private indexByCode = new Map<string, number[]>();
  private materials: Record<'case' | 'plate' | 'pcb' | 'gasket' | 'housing' | 'stem' | 'caps', THREE.MeshStandardMaterial>;
  private keycapColors: KeycapColors;
  private font: string;
  private explode = 0;

  constructor(private options: BoardOptions) {
    this.layout = getLayout(options.layout);
    this.slots = atlasSlots(this.layout.keys);
    this.width = this.layout.width * UNIT;
    this.depth = this.layout.depth * UNIT;
    this.angle = options.angle ?? 6.5;
    this.keycapColors = options.keycaps ?? KEYCAPS.workstation;
    this.font = options.font ?? 'Archivo, "Helvetica Neue", Arial, sans-serif';
    const n = this.layout.keys.length;
    this.press = new Float32Array(n);
    this.pressTarget = new Float32Array(n);
    this.pressData = new Uint8Array(128);
    this.pressTexture = new THREE.DataTexture(this.pressData, 128, 1, THREE.RedFormat, THREE.UnsignedByteType);
    this.pressTexture.needsUpdate = true;
    this.layout.keys.forEach((key, i) => this.indexByCode.set(key.code, [...(this.indexByCode.get(key.code) ?? []), i]));

    this.atlas = document.createElement('canvas');
    this.atlas.width = ATLAS_W;
    this.atlas.height = ATLAS_H;
    this.atlasTexture = new THREE.CanvasTexture(this.atlas);
    this.atlasTexture.colorSpace = THREE.SRGBColorSpace;
    this.atlasTexture.anisotropy = 4;
    this.paintAtlas();

    const finish = options.finish ?? FINISHES['warm-grey'];
    const plate = options.plate ?? PLATES.polycarbonate;
    const std = (color: string, metalness: number, roughness: number) => new THREE.MeshStandardMaterial({ color, metalness, roughness });
    this.materials = {
      case: std(finish.color, finish.metalness, finish.roughness),
      plate: std(plate.color, plate.metalness, plate.roughness),
      pcb: std(PCB_COLOR, 0.15, 0.7),
      gasket: std(GASKET_COLOR, 0, 0.9),
      housing: std(HOUSING_COLOR, 0, 0.45),
      stem: std(options.stem ?? STEMS.linear, 0, 0.5),
      caps: new THREE.MeshStandardMaterial({ map: this.atlasTexture, metalness: 0, roughness: 0.62 }),
    };
    this.pressable(this.materials.caps);
    this.pressable(this.materials.stem);
    this.build();
  }

  private build() {
    const { keys } = this.layout;
    const W = this.width;
    const D = this.depth;
    const layer = (name: LayerName, ...meshes: THREE.Mesh[]) => {
      const g = new THREE.Group();
      g.name = name;
      for (const m of meshes) g.add(m);
      this.layers[name] = g;
      this.group.add(g);
    };
    const mesh = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const m = new THREE.Mesh(geo, mat);
      m.name = name;
      return m;
    };

    layer('case', mesh('case', caseGeometry(W, D, this.bezel, this.angle), this.materials.case));
    layer('gasket', mesh('gaskets', gasketGeometry(W, D), this.materials.gasket));
    if (!this.options.shell) layer('pcb', mesh('pcb', pcbGeometry(W, D), this.materials.pcb));
    layer('plate', mesh('plate', plateGeometry(keys, W, D), this.materials.plate));

    if (!this.options.shell) {
      const housing = switchHousingGeometry();
      const stem = stemGeometry();
      const housings: THREE.BufferGeometry[] = [];
      const stems: THREE.BufferGeometry[] = [];
      keys.forEach((key, i) => {
        const [x, z] = keyCentre(key, W, D);
        housings.push(housing.clone().translate(x, STACK.pcb + STACK.pcbThickness, z));
        stems.push(withIndex(stem.clone().translate(x, STACK.pcb + STACK.pcbThickness, z), i));
      });
      layer(
        'switches',
        mesh('switch-housings', mergeGeometries(housings)!, this.materials.housing),
        mesh('switch-stems', mergeGeometries(stems)!, this.materials.stem),
      );
    }

    const cache = new Map<string, THREE.BufferGeometry>();
    const caps = keys.map((key, i) => {
      const id = `${key.w}-${key.row}`;
      let template = cache.get(id);
      if (!template) {
        template = keycapGeometry(key.w, key.row, this.options.profile ?? 'mid');
        cache.set(id, template);
      }
      const geo = template.clone();
      remapUV(geo, this.slots[i]);
      const [x, z] = keyCentre(key, W, D);
      geo.translate(x, STACK.capBase, z);
      return withIndex(geo, i);
    });
    layer('keycaps', mesh('keycaps', mergeGeometries(caps)!, this.materials.caps));

    // Tilt by the typing angle, then sit the case's lowest point on y = 0.
    this.group.rotation.x = (this.angle * Math.PI) / 180;
    this.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.layers.case);
    this.group.position.y = -box.min.y;
  }

  /** Patch a material so the key index + press texture push vertices down by up to 4 mm. */
  private pressable(material: THREE.MeshStandardMaterial) {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.pressMap = { value: this.pressTexture };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float keyIndex;\nuniform sampler2D pressMap;')
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\ntransformed.y -= texelFetch(pressMap, ivec2(int(keyIndex + 0.5), 0), 0).r * 4.0;',
        );
    };
    material.customProgramCacheKey = () => 'actuate-press';
  }

  paintAtlas() {
    const ctx = this.atlas.getContext('2d')!;
    const colors = this.keycapColors;
    ctx.clearRect(0, 0, ATLAS_W, ATLAS_H);
    this.layout.keys.forEach((key, i) => {
      const { x: cx, y: cy, w: cw } = this.slots[i];
      const fill = key.role === 'accent' ? colors.accent : key.role === 'mod' ? colors.mod : colors.alpha;
      const ink = key.role === 'accent' ? colors.legendAccent : key.role === 'mod' ? colors.legendMod : colors.legendAlpha;
      ctx.fillStyle = fill;
      ctx.fillRect(cx, cy, cw, CELL);
      if (!key.label) return;
      const top = capTop(key.w);
      const inner = CELL - PAD * 2;
      const innerW = cw - PAD * 2;
      // The cell maps onto the cap top; draw squashed by whatever aspect the cell does not cover.
      const aspect = top.w / top.d / (innerW / inner);
      ctx.save();
      ctx.beginPath();
      ctx.rect(cx + PAD, cy + PAD, innerW, inner);
      ctx.clip();
      ctx.setTransform(1 / aspect, 0, 0, 1, cx + PAD, cy + PAD);
      const wide = innerW * aspect;
      ctx.fillStyle = ink;
      const single = [...key.label].length === 1;
      if (single) {
        ctx.font = `600 ${Math.round(inner * 0.44)}px ${this.font}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(key.label, wide / 2, inner * 0.46);
      } else {
        ctx.font = `600 ${Math.round(inner * 0.2)}px ${this.font}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(key.label, inner * 0.12, inner * 0.14);
      }
      ctx.restore();
    });
    this.atlasTexture.needsUpdate = true;
  }

  setKeycaps(colors: KeycapColors) {
    this.keycapColors = colors;
    this.paintAtlas();
  }
  setFinish(finish: Finish) {
    this.materials.case.color.set(finish.color);
    this.materials.case.metalness = finish.metalness;
    this.materials.case.roughness = finish.roughness;
  }
  setStem(color: string) {
    this.materials.stem.color.set(color);
  }
  setPlate(finish: Finish) {
    this.materials.plate.color.set(finish.color);
    this.materials.plate.metalness = finish.metalness;
    this.materials.plate.roughness = finish.roughness;
  }
  setFont(font: string) {
    this.font = font;
    this.paintAtlas();
  }

  /** 0 = assembled, 1 = every layer lifted. Each layer moves on its own staggered, settling curve. */
  setExplode(t: number) {
    this.explode = t;
    LAYERS.forEach((name, i) => {
      const g = this.layers[name];
      if (!g) return;
      const start = (LAYERS.length - 1 - i) * 0.07;
      const local = Math.min(1, Math.max(0, (t - start) / (1 - 0.35)));
      g.position.y = LIFT[name] * actuate(local);
    });
  }
  get exploded() {
    return this.explode;
  }

  /** Where to pin a layer's label: its right-hand front corner, in world space. */
  layerAnchor(name: LayerName, target = new THREE.Vector3()): THREE.Vector3 {
    const y = { case: STACK.wallTop * 0.6, gasket: STACK.plate + 2, pcb: STACK.pcb + 1, plate: STACK.plate + 1, switches: STACK.plate + 5, keycaps: STACK.capBase + 7 }[name];
    target.set(this.width / 2 + (name === 'case' ? this.bezel : 2), y + (this.layers[name]?.position.y ?? 0), this.depth / 2);
    return this.group.localToWorld(target);
  }

  hasKey(code: string) {
    return this.indexByCode.has(code);
  }
  keyAt(index: number): Key | undefined {
    return this.layout.keys[index];
  }
  /** Set a key's target travel: 1 pressed, 0 released. */
  setPressed(code: string, down: boolean) {
    for (const i of this.indexByCode.get(code) ?? []) this.pressTarget[i] = down ? 1 : 0;
  }
  pressIndex(index: number, down: boolean) {
    if (index >= 0 && index < this.pressTarget.length) this.pressTarget[index] = down ? 1 : 0;
  }
  releaseAll() {
    this.pressTarget.fill(0);
  }
  /** Advance key travel; returns true while anything is still moving. */
  tick(dt: number): boolean {
    let moving = false;
    for (let i = 0; i < this.press.length; i++) {
      const target = this.pressTarget[i];
      const current = this.press[i];
      if (current === target) continue;
      // Down fast (about 40 ms), up a little slower: the spring returns the key.
      const speed = target > current ? 25 : 12;
      const next = target > current ? Math.min(target, current + speed * dt) : Math.max(target, current - speed * dt);
      this.press[i] = next;
      this.pressData[i] = Math.round(next * 255);
      moving = true;
    }
    if (moving) this.pressTexture.needsUpdate = true;
    return moving;
  }

  /** World-space bounding box of the assembled or exploded board. */
  bounds(target = new THREE.Box3()): THREE.Box3 {
    return visibleBox(this.group, target);
  }

  /** A copy for GLTFExporter: plain materials (no shader patch), no key index, metres. */
  exportable(): THREE.Object3D {
    const root = new THREE.Group();
    root.name = 'board';
    const clone = this.group.clone(true);
    clone.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      const geo = mesh.geometry.clone();
      geo.deleteAttribute('keyIndex');
      mesh.geometry = geo;
      const source = mesh.material as THREE.MeshStandardMaterial;
      const mat = new THREE.MeshStandardMaterial({ color: source.color, metalness: source.metalness, roughness: source.roughness, map: source.map });
      mat.name = mesh.name;
      mesh.material = mat;
    });
    root.add(clone);
    root.scale.setScalar(0.001);
    return root;
  }

  dispose() {
    this.group.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh) mesh.geometry.dispose();
    });
    for (const m of Object.values(this.materials)) m.dispose();
    this.atlasTexture.dispose();
    this.pressTexture.dispose();
  }
}

/**
 * Mechanical ease: starts slowly (the spring loads), travels, overshoots by about 4% and settles,
 * like a key returning. backOut(t^1.6).
 */
export function actuate(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const c = 1.1;
  const u = Math.pow(t, 1.6) - 1;
  return 1 + (c + 1) * u * u * u + c * u * u;
}

function withIndex(geo: THREE.BufferGeometry, index: number): THREE.BufferGeometry {
  const count = geo.attributes.position.count;
  geo.setAttribute('keyIndex', new THREE.Float32BufferAttribute(new Float32Array(count).fill(index), 1));
  if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
  return geo;
}

/** Keycap uv: top face (0..1) into the key's atlas cell, sides onto the cell's plain margin. */
function remapUV(geo: THREE.BufferGeometry, slot: Slot) {
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const { x: cx, y: cy, w: cw } = slot;
  const inner = CELL - PAD * 2;
  const innerW = cw - PAD * 2;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    // Sides carry the sentinel uv (-1, -1); the top face is 0..1 (float noise can dip just below 0).
    const side = u < -0.5;
    const px = side ? cx + PAD / 2 : cx + PAD + Math.min(1, Math.max(0, u)) * innerW;
    const py = side ? cy + PAD / 2 : cy + PAD + Math.min(1, Math.max(0, v)) * inner;
    uv.setXY(i, px / ATLAS_W, 1 - py / ATLAS_H);
  }
  uv.needsUpdate = true;
}
