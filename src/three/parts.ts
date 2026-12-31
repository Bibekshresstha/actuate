/**
 * Procedural geometry for every part, in millimetres (y up, z toward the typist).
 * Each builder returns plain BufferGeometry so the board can be merged into a few draw calls.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { UNIT, type Key } from './layouts.js';

/** Rounded rectangle outline, counter-clockwise seen from above (+y), `seg` points per corner. */
export function roundedRect(w: number, d: number, r: number, seg = 4): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const hw = w / 2;
  const hd = d / 2;
  r = Math.min(r, hw, hd);
  const corners: Array<[number, number, number]> = [
    [hw - r, hd - r, Math.PI / 2],
    [hw - r, -hd + r, 0],
    [-hw + r, -hd + r, -Math.PI / 2],
    [-hw + r, hd - r, -Math.PI],
  ];
  for (const [cx, cz, start] of corners) {
    for (let i = 0; i <= seg; i++) {
      const a = start - (i / seg) * (Math.PI / 2);
      pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
    }
  }
  return pts;
}

export function shapeFrom(points: Array<[number, number]>): THREE.Shape {
  // Shapes live in x/y; we extrude along +z then rotate so the outline lies in x/z.
  return new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));
}

/** Extrudes a shape upward (along +y) by `height`, bottom at y = 0. */
export function extrudeUp(shape: THREE.Shape, height: number, bevel = 0, curveSegments = 6): THREE.BufferGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height - bevel * 2,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, bevel, 0);
  return geo;
}

/** Keeps only position + normal so merged parts share one attribute set. */
export function plain(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

export function merge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(geos.map(plain), false);
  if (!merged) throw new Error('merge failed');
  return merged;
}

// ---------------------------------------------------------------- keycaps

export type Profile = 'low' | 'mid' | 'high' | 'uniform';
const PROFILES: Record<Profile, { h: Record<Key['row'], number>; slope: Record<Key['row'], number>; dish: number; spherical?: boolean }> = {
  mid: { h: { 1: 9.6, 2: 8.3, 3: 7.8, 4: 8.6 }, slope: { 1: -0.17, 2: -0.08, 3: 0, 4: 0.1 }, dish: 0.8 },
  low: { h: { 1: 7.4, 2: 6.6, 3: 6.2, 4: 6.8 }, slope: { 1: -0.12, 2: -0.06, 3: 0, 4: 0.07 }, dish: 0.5 },
  high: { h: { 1: 11.8, 2: 10.6, 3: 10, 4: 10.9 }, slope: { 1: -0.2, 2: -0.1, 3: 0, 4: 0.12 }, dish: 1.1, spherical: true },
  uniform: { h: { 1: 9, 2: 9, 3: 9, 4: 9 }, slope: { 1: 0, 2: 0, 3: 0, 4: 0 }, dish: 0.7, spherical: true },
};
export const profileShape = (profile: Profile) => PROFILES[profile];

export const CAP_GAP = 0.9;
const TOP_INSET_X = 2.9;
const TOP_INSET_Z = 3.0;

/** Top-face size of a keycap, for drawing legends at the right aspect. */
export function capTop(w: number): { w: number; d: number } {
  return { w: w * UNIT - CAP_GAP - TOP_INSET_X * 2, d: UNIT - CAP_GAP - TOP_INSET_Z * 2 };
}

/**
 * A sculpted keycap, bottom at y = 0, indexed so the sides shade smoothly. The top face is its
 * own vertex set (crisp edge). Attribute `uv` is 0..1 over the top face and -1 elsewhere, so
 * the board can remap it into its legend atlas.
 */
export function keycapGeometry(w: number, row: Key['row'], profile: Profile = 'mid'): THREE.BufferGeometry {
  const p = PROFILES[profile];
  const W0 = w * UNIT - CAP_GAP;
  const D0 = UNIT - CAP_GAP;
  const { w: W1, d: D1 } = capTop(w);
  const H = p.h[row];
  const slope = p.slope[row];
  const dish = p.dish / Math.max(1, Math.sqrt(w));
  const seg = 4;
  const topR = 2.3;
  const top = (x: number, z: number) => {
    const u = x / (W1 / 2);
    const v = z / (D1 / 2);
    const curve = p.spherical ? 1 - Math.min(1, (u * u + v * v) / 2) : 1 - Math.min(1, u * u);
    return H + slope * z - dish * curve;
  };

  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  const add = (x: number, y: number, z: number, u = -1, v = -1) => {
    positions.push(x, y, z);
    uvs.push(u, v);
    return positions.length / 3 - 1;
  };

  // Sides: rings from the base to the top edge. f(t) = t^1.4 keeps the skirt upright and rounds the shoulder.
  const ts = [0, 0.3, 0.6, 0.85, 1];
  const ringIds = ts.map((t) => {
    const f = Math.pow(t, 1.4);
    const rw = W0 - (W0 - W1) * f;
    const rd = D0 - (D0 - D1) * f;
    return roundedRect(rw, rd, 0.8 + (topR - 0.8) * f, seg).map(([x, z]) => add(x, t * top(x * (W1 / rw), z * (D1 / rd)), z));
  });
  const n = ringIds[0].length;
  for (let r = 0; r < ringIds.length - 1; r++) {
    const lo = ringIds[r];
    const hi = ringIds[r + 1];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      index.push(lo[i], lo[j], hi[j], lo[i], hi[j], hi[i]);
    }
  }

  // Top: concentric rings of the top outline down to the centre, dished.
  const edge = roundedRect(W1, D1, topR, seg);
  const uvAt = (x: number, z: number): [number, number] => [(x + W1 / 2) / W1, (z + D1 / 2) / D1];
  const topIds = [1, 0.7, 0.42, 0.16].map((k) => edge.map(([x, z]) => add(x * k, top(x * k, z * k), z * k, ...uvAt(x * k, z * k))));
  const centre = add(0, top(0, 0), 0, ...uvAt(0, 0));
  for (let r = 0; r < topIds.length; r++) {
    const outer = topIds[r];
    const inner = topIds[r + 1];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (inner) index.push(outer[i], outer[j], inner[j], outer[i], inner[j], inner[i]);
      else index.push(outer[i], outer[j], centre);
    }
  }

  // Underside, so the cap is closed from every angle.
  const base = roundedRect(W0, D0, 0.8, seg).map(([x, z]) => add(x, 0, z));
  for (let i = 1; i < n - 1; i++) index.push(base[0], base[i + 1], base[i]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

// ---------------------------------------------------------------- switches (simplified, in-board)

/** Switch housing as it sits on the PCB: bottom housing, top housing. y = 0 at the PCB top. */
export function switchHousingGeometry(): THREE.BufferGeometry {
  const bottomPart = extrudeUp(shapeFrom(roundedRect(13.9, 13.9, 0.6, 1)), 5, 0, 2);
  const flange = extrudeUp(shapeFrom(roundedRect(15.6, 15.6, 0.8, 1)), 0.9, 0, 2);
  flange.translate(0, 6.5, 0);
  // Tapered square top housing: a four-sided frustum turned 45°, flat-shaded.
  const topPart = new THREE.CylinderGeometry(12.6 / Math.SQRT2, 15.2 / Math.SQRT2, 4.2, 4, 1).toNonIndexed();
  topPart.rotateY(Math.PI / 4);
  topPart.translate(0, 7.4 + 2.1, 0);
  topPart.computeVertexNormals();
  return merge([bottomPart, flange, topPart]);
}

/** The stem: a block with the cross on top. y = 0 at the PCB top. */
export function stemGeometry(): THREE.BufferGeometry {
  const block = new THREE.BoxGeometry(5.6, 2.2, 5.6);
  block.translate(0, 11.6 + 1.1, 0);
  const a = new THREE.BoxGeometry(4.1, 3.6, 1.25);
  a.translate(0, 13.8 + 1.8, 0);
  const b = new THREE.BoxGeometry(1.15, 3.6, 4.1);
  b.translate(0, 13.8 + 1.8, 0);
  return merge([block, a, b]);
}

// ---------------------------------------------------------------- case, plate, PCB

export type Shell = { width: number; depth: number; bezel: number; wallTop: number };

/** Board stack heights in board space (y from the case floor's underside). */
export const STACK = { floor: 3, pcb: 6, pcbThickness: 1.6, plate: 12.6, plateThickness: 1.5, wallTop: 20.2, capBase: 19.4 };

export function caseGeometry(width: number, depth: number, bezel: number, angleDeg: number, radius = 7): THREE.BufferGeometry {
  const W = width + bezel * 2;
  const D = depth + bezel * 2;
  const outer = shapeFrom(roundedRect(W, D, radius, 6));
  const inner = roundedRect(width + 9, depth + 9, 2.5, 3);
  outer.holes.push(new THREE.Path(inner.map(([x, z]) => new THREE.Vector2(x, -z)).reverse()));
  const walls = extrudeUp(outer, STACK.wallTop, 1.2, 8);
  const floor = extrudeUp(shapeFrom(roundedRect(W - 2, D - 2, radius - 1, 6)), STACK.floor, 0, 8);
  const geo = merge([walls, floor]);
  // Wedge: stretch the lower part down toward the back so that, tilted by the typing angle,
  // the case sits flat on the desk.
  const tan = Math.tan((angleDeg * Math.PI) / 180);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const zFront = D / 2;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const drop = (zFront - z) * tan;
    const w = 1 - Math.min(1, Math.max(0, y / STACK.wallTop));
    pos.setY(i, y - drop * w);
  }
  geo.computeVertexNormals();
  return geo;
}

export function plateGeometry(keys: Key[], width: number, depth: number): THREE.BufferGeometry {
  const shape = shapeFrom(roundedRect(width + 1, depth + 1, 1.5, 2));
  for (const key of keys) {
    const [cx, cz] = keyCentre(key, width, depth);
    const hole = roundedRect(14, 14, 0.4, 1).map(([x, z]) => new THREE.Vector2(cx + x, -(cz + z)));
    shape.holes.push(new THREE.Path(hole.reverse()));
  }
  const geo = extrudeUp(shape, STACK.plateThickness, 0, 2);
  geo.translate(0, STACK.plate, 0);
  return geo;
}

export function pcbGeometry(width: number, depth: number): THREE.BufferGeometry {
  const geo = extrudeUp(shapeFrom(roundedRect(width + 1, depth + 1, 1, 2)), STACK.pcbThickness, 0, 2);
  geo.translate(0, STACK.pcb, 0);
  return geo;
}

/** Short Poron strips along the front and back edge of the plate, above and below it. */
export function gasketGeometry(width: number, depth: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const count = Math.max(3, Math.round(width / UNIT / 4));
  for (let i = 0; i < count; i++) {
    const x = -width / 2 + ((i + 0.5) / count) * width;
    for (const z of [-depth / 2 - 0.2, depth / 2 + 0.2]) {
      // Under the plate edge only: the case has no top frame, so strips on top would show.
      const strip = new THREE.BoxGeometry(18, 1.4, 4.2);
      strip.translate(x, STACK.plate - 0.7, z - Math.sign(z) * 2.4);
      parts.push(strip);
    }
  }
  return merge(parts);
}

/** Centre of a key in board space (x right, z toward the typist), layout centred on 0. */
export function keyCentre(key: Key, width: number, depth: number): [number, number] {
  return [(key.x + key.w / 2) * UNIT - width / 2, (key.y + 0.5) * UNIT - depth / 2];
}
