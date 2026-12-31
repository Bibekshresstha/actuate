/* Actuate 3D scenes: the procedural boards, keycaps and switches. three.js comes from @theme/three (three.min.js). */
var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

// src/three/theme.ts
import * as THREE4 from "@theme/three";

// src/three/board.ts
import * as THREE3 from "@theme/three";
import { mergeGeometries as mergeGeometries2 } from "@theme/three";

// src/three/stage.ts
import * as THREE from "@theme/three";
import { RoomEnvironment } from "@theme/three";
var Stage = class {
  constructor(options = {}) {
    __publicField(this, "renderer");
    __publicField(this, "scene", new THREE.Scene());
    __publicField(this, "camera", new THREE.PerspectiveCamera(28, 1, 5, 6e3));
    __publicField(this, "root", new THREE.Group());
    __publicField(this, "env");
    __publicField(this, "shadow");
    __publicField(this, "width", 1);
    __publicField(this, "height", 1);
    this.renderer = new THREE.WebGLRenderer({
      canvas: options.canvas,
      alpha: options.alpha ?? true,
      antialias: options.antialias ?? true,
      preserveDrawingBuffer: options.preserve ?? false,
      powerPreference: "high-performance"
    });
    this.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, options.maxDpr ?? 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0, 0);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.env = pmrem.fromScene(room, 0.04).texture;
    room.traverse((o) => o.geometry?.dispose());
    pmrem.dispose();
    this.scene.environment = this.env;
    this.scene.environmentIntensity = 0.85;
    const key = new THREE.DirectionalLight(16774892, 1.9);
    key.position.set(-0.6, 1, 0.75);
    const rim = new THREE.DirectionalLight(15265532, 0.6);
    rim.position.set(0.8, 0.5, -1);
    this.scene.add(key, rim, this.root);
  }
  setSize(width, height) {
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }
  /** A soft baked shadow under a footprint (mm), instead of shadow maps. */
  setShadow(width, depth, opacity = 0.32, blur = 0.07) {
    const pad = Math.max(width, depth) * blur * 3;
    const W = width + pad * 2;
    const D = depth + pad * 2;
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = Math.max(64, Math.round(512 * D / W));
    const ctx = canvas.getContext("2d");
    const k = canvas.width / W;
    ctx.filter = `blur(${Math.round(Math.max(width, depth) * blur * k)}px)`;
    ctx.fillStyle = "#000";
    const r = Math.min(width, depth) * 0.08 * k;
    ctx.beginPath();
    ctx.roundRect(pad * k, pad * k, width * k, depth * k, r);
    ctx.fill();
    this.setShadowCanvas(canvas, W, D, 0, 0, opacity);
  }
  /** A soft shadow from a canvas (black = shade), laid on the floor over W x D mm centred at (x, z). */
  setShadowCanvas(canvas, W, D, x, z, opacity) {
    this.clearShadow();
    const map = new THREE.CanvasTexture(canvas);
    const mat = new THREE.MeshBasicMaterial({ map, transparent: true, opacity, depthWrite: false, color: 1775378 });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(W, D), mat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(x, 0.05, z);
    plane.renderOrder = -1;
    plane.name = "contact-shadow";
    this.shadow = plane;
    this.root.add(plane);
  }
  clearShadow() {
    if (!this.shadow) return;
    this.shadow.geometry.dispose();
    const old = this.shadow.material;
    old.map?.dispose();
    old.dispose();
    this.root.remove(this.shadow);
    this.shadow = void 0;
  }
  render() {
    this.renderer.render(this.scene, this.camera);
  }
  dispose() {
    this.renderer.setAnimationLoop(null);
    this.scene.traverse((child) => {
      const mesh = child;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        for (const value of Object.values(m)) if (value?.isTexture) value.dispose();
        m.dispose();
      }
    });
    this.env.dispose();
    this.renderer.dispose();
  }
};
var VIEWS = {
  hero: { dir: [0.62, 0.78, 1], fov: 26, margin: 0.06 },
  heroMobile: { dir: [0.42, 1.05, 1], fov: 30, margin: 0.06 },
  top: { dir: [0, 1, 0.16], fov: 24, margin: 0.04 },
  exploded: { dir: [0.75, 0.62, 1], fov: 26, margin: 0.06 },
  product: { dir: [0.5, 0.72, 1], fov: 24, margin: 0.1 },
  close: { dir: [0.7, 0.9, 1], fov: 24, margin: 0.12 }
};
var tmp = new THREE.Vector3();
var corners = Array.from({ length: 8 }, () => new THREE.Vector3());
function fitCamera(camera, box, view, aspect = camera.aspect) {
  camera.fov = view.fov;
  camera.aspect = aspect;
  camera.up.set(0, 1, 0);
  const dir = new THREE.Vector3(...view.dir).normalize();
  const tanV = Math.tan(THREE.MathUtils.degToRad(view.fov / 2)) * (1 - view.margin * 2);
  const tanH = tanV * aspect;
  let i = 0;
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) corners[i++].set(x, y, z);
  const target = box.getCenter(new THREE.Vector3());
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  let d = 0;
  for (let pass = 0; pass < 4; pass++) {
    camera.position.copy(target).add(dir);
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
    const local = corners.map((c) => tmp.copy(c).applyMatrix4(camera.matrixWorldInverse).add(new THREE.Vector3(0, 0, 1)).clone());
    d = 0;
    for (const c of local) d = Math.max(d, c.z + Math.abs(c.x) / tanH, c.z + Math.abs(c.y) / tanV);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const c of local) {
      const depth = d - c.z;
      minX = Math.min(minX, c.x / depth);
      maxX = Math.max(maxX, c.x / depth);
      minY = Math.min(minY, c.y / depth);
      maxY = Math.max(maxY, c.y / depth);
    }
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);
    target.addScaledVector(right, (minX + maxX) / 2 * d).addScaledVector(up, (minY + maxY) / 2 * d);
  }
  camera.position.copy(target).addScaledVector(dir, d);
  camera.lookAt(target);
  camera.near = Math.max(1, d * 0.05);
  camera.far = d * 6;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return { target, distance: d };
}
function visibleBox(object, target = new THREE.Box3()) {
  object.updateMatrixWorld(true);
  target.makeEmpty();
  const part = new THREE.Box3();
  const walk = (o) => {
    if (!o.visible || o.name === "contact-shadow") return;
    const mesh = o;
    if (mesh.isMesh) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      target.union(part.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld));
    }
    o.children.forEach(walk);
  };
  walk(object);
  return target;
}

// src/three/layouts.ts
var UNIT = 19.05;
var MOD = /* @__PURE__ */ new Set([
  "Tab",
  "CapsLock",
  "ShiftLeft",
  "ShiftRight",
  "ControlLeft",
  "ControlRight",
  "MetaLeft",
  "MetaRight",
  "AltLeft",
  "AltRight",
  "Fn",
  "ContextMenu",
  "Backspace",
  "Delete",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "Insert",
  "PrintScreen",
  "ScrollLock",
  "Pause",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Backquote"
]);
var ACCENT = /* @__PURE__ */ new Set(["Escape", "Enter"]);
var F = (n) => [`F${n}`, `F${n}`, 1, "mod"];
var NUMBER = [
  ["1", "Digit1"],
  ["2", "Digit2"],
  ["3", "Digit3"],
  ["4", "Digit4"],
  ["5", "Digit5"],
  ["6", "Digit6"],
  ["7", "Digit7"],
  ["8", "Digit8"],
  ["9", "Digit9"],
  ["0", "Digit0"],
  ["-", "Minus"],
  ["=", "Equal"],
  ["Backspace", "Backspace", 2]
];
var QWERTY = [
  ["Tab", "Tab", 1.5],
  ["Q", "KeyQ"],
  ["W", "KeyW"],
  ["E", "KeyE"],
  ["R", "KeyR"],
  ["T", "KeyT"],
  ["Y", "KeyY"],
  ["U", "KeyU"],
  ["I", "KeyI"],
  ["O", "KeyO"],
  ["P", "KeyP"],
  ["[", "BracketLeft"],
  ["]", "BracketRight"],
  ["\\", "Backslash", 1.5]
];
var HOME = [
  ["Caps", "CapsLock", 1.75],
  ["A", "KeyA"],
  ["S", "KeyS"],
  ["D", "KeyD"],
  ["F", "KeyF"],
  ["G", "KeyG"],
  ["H", "KeyH"],
  ["J", "KeyJ"],
  ["K", "KeyK"],
  ["L", "KeyL"],
  [";", "Semicolon"],
  ["'", "Quote"],
  ["Enter", "Enter", 2.25]
];
var BOTTOM_ALPHA = [
  ["Z", "KeyZ"],
  ["X", "KeyX"],
  ["C", "KeyC"],
  ["V", "KeyV"],
  ["B", "KeyB"],
  ["N", "KeyN"],
  ["M", "KeyM"],
  [",", "Comma"],
  [".", "Period"],
  ["/", "Slash"]
];
var ARROWS = [["\u2190", "ArrowLeft"], ["\u2193", "ArrowDown"], ["\u2192", "ArrowRight"]];
var ROWS = {
  "65": {
    name: "65%",
    rows: [
      { y: 0, row: 1, keys: [["Esc", "Escape"], ...NUMBER, ["Del", "Delete"]] },
      { y: 1, row: 2, keys: [...QWERTY, ["PgUp", "PageUp"]] },
      { y: 2, row: 3, keys: [...HOME, ["PgDn", "PageDown"]] },
      { y: 3, row: 4, keys: [["Shift", "ShiftLeft", 2.25], ...BOTTOM_ALPHA, ["Shift", "ShiftRight", 1.75], ["\u2191", "ArrowUp"], ["End", "End"]] },
      { y: 4, row: 4, keys: [["Ctrl", "ControlLeft", 1.25], ["Win", "MetaLeft", 1.25], ["Alt", "AltLeft", 1.25], ["", "Space", 6.25], ["Alt", "AltRight"], ["Fn", "Fn"], ["Ctrl", "ControlRight"], ...ARROWS] }
    ]
  },
  "75": {
    name: "75%",
    rows: [
      { y: 0, row: 1, keys: [["Esc", "Escape"], ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(F), ["PrtSc", "PrintScreen"], ["Pause", "Pause"], ["Del", "Delete"]] },
      { y: 1.25, row: 1, keys: [["`", "Backquote"], ...NUMBER, ["Home", "Home"]] },
      { y: 2.25, row: 2, keys: [...QWERTY, ["PgUp", "PageUp"]] },
      { y: 3.25, row: 3, keys: [...HOME, ["PgDn", "PageDown"]] },
      { y: 4.25, row: 4, keys: [["Shift", "ShiftLeft", 2.25], ...BOTTOM_ALPHA, ["Shift", "ShiftRight", 1.75], ["\u2191", "ArrowUp"], ["End", "End"]] },
      { y: 5.25, row: 4, keys: [["Ctrl", "ControlLeft", 1.25], ["Win", "MetaLeft", 1.25], ["Alt", "AltLeft", 1.25], ["", "Space", 6.25], ["Alt", "AltRight"], ["Fn", "Fn"], ["Ctrl", "ControlRight"], ...ARROWS] }
    ]
  },
  tkl: {
    name: "TKL",
    rows: [
      { y: 0, row: 1, keys: [["Esc", "Escape"], 1, F(1), F(2), F(3), F(4), 0.5, F(5), F(6), F(7), F(8), 0.5, F(9), F(10), F(11), F(12), 0.25, ["PrtSc", "PrintScreen"], ["ScrLk", "ScrollLock"], ["Pause", "Pause"]] },
      { y: 1.25, row: 1, keys: [["`", "Backquote"], ...NUMBER, 0.25, ["Ins", "Insert"], ["Home", "Home"], ["PgUp", "PageUp"]] },
      { y: 2.25, row: 2, keys: [...QWERTY, 0.25, ["Del", "Delete"], ["End", "End"], ["PgDn", "PageDown"]] },
      { y: 3.25, row: 3, keys: HOME },
      { y: 4.25, row: 4, keys: [["Shift", "ShiftLeft", 2.25], ...BOTTOM_ALPHA, ["Shift", "ShiftRight", 2.75], 1.25, ["\u2191", "ArrowUp"]] },
      { y: 5.25, row: 4, keys: [["Ctrl", "ControlLeft", 1.25], ["Win", "MetaLeft", 1.25], ["Alt", "AltLeft", 1.25], ["", "Space", 6.25], ["Alt", "AltRight", 1.25], ["Win", "MetaRight", 1.25], ["Menu", "ContextMenu", 1.25], ["Ctrl", "ControlRight", 1.25], 0.25, ...ARROWS] }
    ]
  }
};
function layout(id) {
  const spec = ROWS[id];
  const keys = [];
  let width = 0;
  for (const { y, row, keys: specs } of spec.rows) {
    let x = 0;
    for (const entry of specs) {
      if (typeof entry === "number") {
        x += entry;
        continue;
      }
      const [label, code, w = 1, role] = entry;
      keys.push({ code, label, x, y, w, row, role: role ?? (ACCENT.has(code) ? "accent" : MOD.has(code) ? "mod" : "alpha") });
      x += w;
    }
    width = Math.max(width, x);
  }
  const depth = Math.max(...keys.map((key) => key.y + 1));
  return { id, name: spec.name, keys, width, depth };
}

// src/three/palette.ts
var FINISHES = {
  "warm-grey": { color: "#a7a397", metalness: 0.55, roughness: 0.5 },
  bone: { color: "#ddd7c8", metalness: 0.45, roughness: 0.55 },
  graphite: { color: "#4a4a47", metalness: 0.6, roughness: 0.45 }
};
var KEYCAPS = {
  workstation: { alpha: "#ebe7dc", mod: "#b8b3a6", accent: "#e8590c", legendAlpha: "#3a3833", legendMod: "#33312c", legendAccent: "#fff3e8" },
  graphite: { alpha: "#3c3c3a", mod: "#2b2b2a", accent: "#e8590c", legendAlpha: "#e8e2d4", legendMod: "#d9d3c4", legendAccent: "#fff3e8" },
  signal: { alpha: "#e8e3d6", mod: "#e8590c", accent: "#2b2a27", legendAlpha: "#2b2a27", legendMod: "#fff3e8", legendAccent: "#f2eee5" },
  sandstone: { alpha: "#d8c9ad", mod: "#b38a66", accent: "#8a9e86", legendAlpha: "#4a3b2d", legendMod: "#fbf4ea", legendAccent: "#f6f3ea" }
};
var STEMS = { linear: "#e6dcc0", tactile: "#6e7f8d", clicky: "#e8590c" };
var PLATES = {
  polycarbonate: { color: "#e9e6df", metalness: 0, roughness: 0.35 },
  fr4: { color: "#2c2f2b", metalness: 0.1, roughness: 0.6 },
  brass: { color: "#9a7d4c", metalness: 1, roughness: 0.42 }
};
var PCB_COLOR = "#2f3933";
var GASKET_COLOR = "#3a3936";
var HOUSING_COLOR = "#d7d3c9";

// src/three/parts.ts
import * as THREE2 from "@theme/three";
import { mergeGeometries } from "@theme/three";
function roundedRect(w, d, r, seg = 4) {
  const pts = [];
  const hw = w / 2;
  const hd = d / 2;
  r = Math.min(r, hw, hd);
  const corners2 = [
    [hw - r, hd - r, Math.PI / 2],
    [hw - r, -hd + r, 0],
    [-hw + r, -hd + r, -Math.PI / 2],
    [-hw + r, hd - r, -Math.PI]
  ];
  for (const [cx, cz, start] of corners2) {
    for (let i = 0; i <= seg; i++) {
      const a = start - i / seg * (Math.PI / 2);
      pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
    }
  }
  return pts;
}
function shapeFrom(points) {
  return new THREE2.Shape(points.map(([x, z]) => new THREE2.Vector2(x, -z)));
}
function extrudeUp(shape, height, bevel = 0, curveSegments = 6) {
  const geo = new THREE2.ExtrudeGeometry(shape, {
    depth: height - bevel * 2,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, bevel, 0);
  return geo;
}
function plain(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal") g.deleteAttribute(name);
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}
function merge(geos) {
  const merged = mergeGeometries(geos.map(plain), false);
  if (!merged) throw new Error("merge failed");
  return merged;
}
var PROFILES = {
  mid: { h: { 1: 9.6, 2: 8.3, 3: 7.8, 4: 8.6 }, slope: { 1: -0.17, 2: -0.08, 3: 0, 4: 0.1 }, dish: 0.8 },
  low: { h: { 1: 7.4, 2: 6.6, 3: 6.2, 4: 6.8 }, slope: { 1: -0.12, 2: -0.06, 3: 0, 4: 0.07 }, dish: 0.5 },
  high: { h: { 1: 11.8, 2: 10.6, 3: 10, 4: 10.9 }, slope: { 1: -0.2, 2: -0.1, 3: 0, 4: 0.12 }, dish: 1.1, spherical: true },
  uniform: { h: { 1: 9, 2: 9, 3: 9, 4: 9 }, slope: { 1: 0, 2: 0, 3: 0, 4: 0 }, dish: 0.7, spherical: true }
};
var CAP_GAP = 0.9;
var TOP_INSET_X = 2.9;
var TOP_INSET_Z = 3;
function capTop(w) {
  return { w: w * UNIT - CAP_GAP - TOP_INSET_X * 2, d: UNIT - CAP_GAP - TOP_INSET_Z * 2 };
}
function keycapGeometry(w, row, profile = "mid") {
  const p = PROFILES[profile];
  const W0 = w * UNIT - CAP_GAP;
  const D0 = UNIT - CAP_GAP;
  const { w: W1, d: D1 } = capTop(w);
  const H = p.h[row];
  const slope = p.slope[row];
  const dish = p.dish / Math.max(1, Math.sqrt(w));
  const seg = 4;
  const topR = 2.3;
  const top = (x, z) => {
    const u = x / (W1 / 2);
    const v = z / (D1 / 2);
    const curve = p.spherical ? 1 - Math.min(1, (u * u + v * v) / 2) : 1 - Math.min(1, u * u);
    return H + slope * z - dish * curve;
  };
  const positions = [];
  const uvs = [];
  const index = [];
  const add = (x, y, z, u = -1, v = -1) => {
    positions.push(x, y, z);
    uvs.push(u, v);
    return positions.length / 3 - 1;
  };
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
  const edge = roundedRect(W1, D1, topR, seg);
  const uvAt = (x, z) => [(x + W1 / 2) / W1, (z + D1 / 2) / D1];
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
  const base = roundedRect(W0, D0, 0.8, seg).map(([x, z]) => add(x, 0, z));
  for (let i = 1; i < n - 1; i++) index.push(base[0], base[i + 1], base[i]);
  const geo = new THREE2.BufferGeometry();
  geo.setAttribute("position", new THREE2.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE2.Float32BufferAttribute(uvs, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}
function switchHousingGeometry() {
  const bottomPart = extrudeUp(shapeFrom(roundedRect(13.9, 13.9, 0.6, 1)), 5, 0, 2);
  const flange = extrudeUp(shapeFrom(roundedRect(15.6, 15.6, 0.8, 1)), 0.9, 0, 2);
  flange.translate(0, 6.5, 0);
  const topPart = new THREE2.CylinderGeometry(12.6 / Math.SQRT2, 15.2 / Math.SQRT2, 4.2, 4, 1).toNonIndexed();
  topPart.rotateY(Math.PI / 4);
  topPart.translate(0, 7.4 + 2.1, 0);
  topPart.computeVertexNormals();
  return merge([bottomPart, flange, topPart]);
}
function stemGeometry() {
  const block = new THREE2.BoxGeometry(5.6, 2.2, 5.6);
  block.translate(0, 11.6 + 1.1, 0);
  const a = new THREE2.BoxGeometry(4.1, 3.6, 1.25);
  a.translate(0, 13.8 + 1.8, 0);
  const b = new THREE2.BoxGeometry(1.15, 3.6, 4.1);
  b.translate(0, 13.8 + 1.8, 0);
  return merge([block, a, b]);
}
var STACK = { floor: 3, pcb: 6, pcbThickness: 1.6, plate: 12.6, plateThickness: 1.5, wallTop: 20.2, capBase: 19.4 };
function caseGeometry(width, depth, bezel, angleDeg, radius = 7) {
  const W = width + bezel * 2;
  const D = depth + bezel * 2;
  const outer = shapeFrom(roundedRect(W, D, radius, 6));
  const inner = roundedRect(width + 9, depth + 9, 2.5, 3);
  outer.holes.push(new THREE2.Path(inner.map(([x, z]) => new THREE2.Vector2(x, -z)).reverse()));
  const walls = extrudeUp(outer, STACK.wallTop, 1.2, 8);
  const floor = extrudeUp(shapeFrom(roundedRect(W - 2, D - 2, radius - 1, 6)), STACK.floor, 0, 8);
  const geo = merge([walls, floor]);
  const tan = Math.tan(angleDeg * Math.PI / 180);
  const pos = geo.attributes.position;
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
function plateGeometry(keys, width, depth) {
  const shape = shapeFrom(roundedRect(width + 1, depth + 1, 1.5, 2));
  for (const key of keys) {
    const [cx, cz] = keyCentre(key, width, depth);
    const hole = roundedRect(14, 14, 0.4, 1).map(([x, z]) => new THREE2.Vector2(cx + x, -(cz + z)));
    shape.holes.push(new THREE2.Path(hole.reverse()));
  }
  const geo = extrudeUp(shape, STACK.plateThickness, 0, 2);
  geo.translate(0, STACK.plate, 0);
  return geo;
}
function pcbGeometry(width, depth) {
  const geo = extrudeUp(shapeFrom(roundedRect(width + 1, depth + 1, 1, 2)), STACK.pcbThickness, 0, 2);
  geo.translate(0, STACK.pcb, 0);
  return geo;
}
function gasketGeometry(width, depth) {
  const parts = [];
  const count = Math.max(3, Math.round(width / UNIT / 4));
  for (let i = 0; i < count; i++) {
    const x = -width / 2 + (i + 0.5) / count * width;
    for (const z of [-depth / 2 - 0.2, depth / 2 + 0.2]) {
      const strip = new THREE2.BoxGeometry(18, 1.4, 4.2);
      strip.translate(x, STACK.plate - 0.7, z - Math.sign(z) * 2.4);
      parts.push(strip);
    }
  }
  return merge(parts);
}
function keyCentre(key, width, depth) {
  return [(key.x + key.w / 2) * UNIT - width / 2, (key.y + 0.5) * UNIT - depth / 2];
}

// src/three/board.ts
var LAYERS = ["case", "gasket", "pcb", "plate", "switches", "keycaps"];
var LIFT = { case: 0, gasket: 30, pcb: 18, plate: 46, switches: 74, keycaps: 108 };
var ATLAS_W = 2048;
var ATLAS_H = 1024;
var CELL = 128;
var PAD = 10;
function atlasSlots(keys) {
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
    if (y + CELL > ATLAS_H) throw new Error("keycap atlas full");
    return slot;
  });
}
var Board = class {
  constructor(options) {
    __publicField(this, "options", options);
    __publicField(this, "group", new THREE3.Group());
    __publicField(this, "layout");
    __publicField(this, "layers", {});
    __publicField(this, "width");
    __publicField(this, "depth");
    __publicField(this, "bezel", 10);
    __publicField(this, "angle");
    __publicField(this, "atlas");
    __publicField(this, "slots");
    __publicField(this, "atlasTexture");
    __publicField(this, "pressData");
    __publicField(this, "pressTexture");
    __publicField(this, "press");
    __publicField(this, "pressTarget");
    __publicField(this, "indexByCode", /* @__PURE__ */ new Map());
    __publicField(this, "materials");
    __publicField(this, "keycapColors");
    __publicField(this, "font");
    __publicField(this, "explode", 0);
    this.layout = layout(options.layout);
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
    this.pressTexture = new THREE3.DataTexture(this.pressData, 128, 1, THREE3.RedFormat, THREE3.UnsignedByteType);
    this.pressTexture.needsUpdate = true;
    this.layout.keys.forEach((key, i) => this.indexByCode.set(key.code, [...this.indexByCode.get(key.code) ?? [], i]));
    this.atlas = document.createElement("canvas");
    this.atlas.width = ATLAS_W;
    this.atlas.height = ATLAS_H;
    this.atlasTexture = new THREE3.CanvasTexture(this.atlas);
    this.atlasTexture.colorSpace = THREE3.SRGBColorSpace;
    this.atlasTexture.anisotropy = 4;
    this.paintAtlas();
    const finish = options.finish ?? FINISHES["warm-grey"];
    const plate = options.plate ?? PLATES.polycarbonate;
    const std = (color, metalness, roughness) => new THREE3.MeshStandardMaterial({ color, metalness, roughness });
    this.materials = {
      case: std(finish.color, finish.metalness, finish.roughness),
      plate: std(plate.color, plate.metalness, plate.roughness),
      pcb: std(PCB_COLOR, 0.15, 0.7),
      gasket: std(GASKET_COLOR, 0, 0.9),
      housing: std(HOUSING_COLOR, 0, 0.45),
      stem: std(options.stem ?? STEMS.linear, 0, 0.5),
      caps: new THREE3.MeshStandardMaterial({ map: this.atlasTexture, metalness: 0, roughness: 0.62 })
    };
    this.pressable(this.materials.caps);
    this.pressable(this.materials.stem);
    this.build();
  }
  build() {
    const { keys } = this.layout;
    const W = this.width;
    const D = this.depth;
    const layer = (name, ...meshes) => {
      const g = new THREE3.Group();
      g.name = name;
      for (const m of meshes) g.add(m);
      this.layers[name] = g;
      this.group.add(g);
    };
    const mesh = (name, geo, mat) => {
      const m = new THREE3.Mesh(geo, mat);
      m.name = name;
      return m;
    };
    layer("case", mesh("case", caseGeometry(W, D, this.bezel, this.angle), this.materials.case));
    layer("gasket", mesh("gaskets", gasketGeometry(W, D), this.materials.gasket));
    if (!this.options.shell) layer("pcb", mesh("pcb", pcbGeometry(W, D), this.materials.pcb));
    layer("plate", mesh("plate", plateGeometry(keys, W, D), this.materials.plate));
    if (!this.options.shell) {
      const housing = switchHousingGeometry();
      const stem = stemGeometry();
      const housings = [];
      const stems = [];
      keys.forEach((key, i) => {
        const [x, z] = keyCentre(key, W, D);
        housings.push(housing.clone().translate(x, STACK.pcb + STACK.pcbThickness, z));
        stems.push(withIndex(stem.clone().translate(x, STACK.pcb + STACK.pcbThickness, z), i));
      });
      layer(
        "switches",
        mesh("switch-housings", mergeGeometries2(housings), this.materials.housing),
        mesh("switch-stems", mergeGeometries2(stems), this.materials.stem)
      );
    }
    const cache = /* @__PURE__ */ new Map();
    const caps = keys.map((key, i) => {
      const id = `${key.w}-${key.row}`;
      let template = cache.get(id);
      if (!template) {
        template = keycapGeometry(key.w, key.row, this.options.profile ?? "mid");
        cache.set(id, template);
      }
      const geo = template.clone();
      remapUV(geo, this.slots[i]);
      const [x, z] = keyCentre(key, W, D);
      geo.translate(x, STACK.capBase, z);
      return withIndex(geo, i);
    });
    layer("keycaps", mesh("keycaps", mergeGeometries2(caps), this.materials.caps));
    this.group.rotation.x = this.angle * Math.PI / 180;
    this.group.updateMatrixWorld(true);
    const box = new THREE3.Box3().setFromObject(this.layers.case);
    this.group.position.y = -box.min.y;
  }
  /** Patch a material so the key index + press texture push vertices down by up to 4 mm. */
  pressable(material) {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.pressMap = { value: this.pressTexture };
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute float keyIndex;\nuniform sampler2D pressMap;").replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\ntransformed.y -= texelFetch(pressMap, ivec2(int(keyIndex + 0.5), 0), 0).r * 4.0;"
      );
    };
    material.customProgramCacheKey = () => "actuate-press";
  }
  paintAtlas() {
    const ctx = this.atlas.getContext("2d");
    const colors = this.keycapColors;
    ctx.clearRect(0, 0, ATLAS_W, ATLAS_H);
    this.layout.keys.forEach((key, i) => {
      const { x: cx, y: cy, w: cw } = this.slots[i];
      const fill = key.role === "accent" ? colors.accent : key.role === "mod" ? colors.mod : colors.alpha;
      const ink = key.role === "accent" ? colors.legendAccent : key.role === "mod" ? colors.legendMod : colors.legendAlpha;
      ctx.fillStyle = fill;
      ctx.fillRect(cx, cy, cw, CELL);
      if (!key.label) return;
      const top = capTop(key.w);
      const inner = CELL - PAD * 2;
      const innerW = cw - PAD * 2;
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
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(key.label, wide / 2, inner * 0.46);
      } else {
        ctx.font = `600 ${Math.round(inner * 0.2)}px ${this.font}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(key.label, inner * 0.12, inner * 0.14);
      }
      ctx.restore();
    });
    this.atlasTexture.needsUpdate = true;
  }
  setKeycaps(colors) {
    this.keycapColors = colors;
    this.paintAtlas();
  }
  setFinish(finish) {
    this.materials.case.color.set(finish.color);
    this.materials.case.metalness = finish.metalness;
    this.materials.case.roughness = finish.roughness;
  }
  setStem(color) {
    this.materials.stem.color.set(color);
  }
  setPlate(finish) {
    this.materials.plate.color.set(finish.color);
    this.materials.plate.metalness = finish.metalness;
    this.materials.plate.roughness = finish.roughness;
  }
  setFont(font) {
    this.font = font;
    this.paintAtlas();
  }
  /** 0 = assembled, 1 = every layer lifted. Each layer moves on its own staggered, settling curve. */
  setExplode(t) {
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
  layerAnchor(name, target = new THREE3.Vector3()) {
    const y = { case: STACK.wallTop * 0.6, gasket: STACK.plate + 2, pcb: STACK.pcb + 1, plate: STACK.plate + 1, switches: STACK.plate + 5, keycaps: STACK.capBase + 7 }[name];
    target.set(this.width / 2 + (name === "case" ? this.bezel : 2), y + (this.layers[name]?.position.y ?? 0), this.depth / 2);
    return this.group.localToWorld(target);
  }
  hasKey(code) {
    return this.indexByCode.has(code);
  }
  keyAt(index) {
    return this.layout.keys[index];
  }
  /** Set a key's target travel: 1 pressed, 0 released. */
  setPressed(code, down) {
    for (const i of this.indexByCode.get(code) ?? []) this.pressTarget[i] = down ? 1 : 0;
  }
  pressIndex(index, down) {
    if (index >= 0 && index < this.pressTarget.length) this.pressTarget[index] = down ? 1 : 0;
  }
  releaseAll() {
    this.pressTarget.fill(0);
  }
  /** Advance key travel; returns true while anything is still moving. */
  tick(dt) {
    let moving = false;
    for (let i = 0; i < this.press.length; i++) {
      const target = this.pressTarget[i];
      const current = this.press[i];
      if (current === target) continue;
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
  bounds(target = new THREE3.Box3()) {
    return visibleBox(this.group, target);
  }
  /** A copy for GLTFExporter: plain materials (no shader patch), no key index, metres. */
  exportable() {
    const root = new THREE3.Group();
    root.name = "board";
    const clone = this.group.clone(true);
    clone.traverse((child) => {
      const mesh = child;
      if (!mesh.isMesh) return;
      const geo = mesh.geometry.clone();
      geo.deleteAttribute("keyIndex");
      mesh.geometry = geo;
      const source = mesh.material;
      const mat = new THREE3.MeshStandardMaterial({ color: source.color, metalness: source.metalness, roughness: source.roughness, map: source.map });
      mat.name = mesh.name;
      mesh.material = mat;
    });
    root.add(clone);
    root.scale.setScalar(1e-3);
    return root;
  }
  dispose() {
    this.group.traverse((child) => {
      const mesh = child;
      if (mesh.isMesh) mesh.geometry.dispose();
    });
    for (const m of Object.values(this.materials)) m.dispose();
    this.atlasTexture.dispose();
    this.pressTexture.dispose();
  }
};
function actuate(t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const c = 1.1;
  const u = Math.pow(t, 1.6) - 1;
  return 1 + (c + 1) * u * u * u + c * u * u;
}
function withIndex(geo, index) {
  const count = geo.attributes.position.count;
  geo.setAttribute("keyIndex", new THREE3.Float32BufferAttribute(new Float32Array(count).fill(index), 1));
  if (!geo.attributes.uv) geo.setAttribute("uv", new THREE3.Float32BufferAttribute(new Float32Array(count * 2), 2));
  return geo;
}
function remapUV(geo, slot) {
  const uv = geo.attributes.uv;
  const { x: cx, y: cy, w: cw } = slot;
  const inner = CELL - PAD * 2;
  const innerW = cw - PAD * 2;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    const side = u < -0.5;
    const px = side ? cx + PAD / 2 : cx + PAD + Math.min(1, Math.max(0, u)) * innerW;
    const py = side ? cy + PAD / 2 : cy + PAD + Math.min(1, Math.max(0, v)) * inner;
    uv.setXY(i, px / ATLAS_W, 1 - py / ATLAS_H);
  }
  uv.needsUpdate = true;
}

// src/three/theme.ts
var finishOf = (v, fallback) => typeof v === "string" ? FINISHES[v] ?? fallback : v ?? fallback;
var capsOf = (v) => typeof v === "string" ? KEYCAPS[v] ?? KEYCAPS.workstation : v ?? KEYCAPS.workstation;
var stemOf = (v) => v && v.startsWith("#") ? v : STEMS[v ?? "linear"] ?? STEMS.linear;
async function fontFor(root) {
  const family = getComputedStyle(root).getPropertyValue("--font-display-family").trim() || "Archivo";
  try {
    await document.fonts.load(`600 40px ${family}`);
  } catch {
  }
  return `${family}, "Helvetica Neue", Arial, sans-serif`;
}
var Scene2 = class {
  constructor(root, look, font) {
    __publicField(this, "root", root);
    __publicField(this, "stage");
    __publicField(this, "board");
    __publicField(this, "resizer");
    __publicField(this, "observer");
    __publicField(this, "visible", false);
    __publicField(this, "dirty", true);
    __publicField(this, "running", false);
    __publicField(this, "last", 0);
    __publicField(this, "onFrame");
    __publicField(this, "onResize");
    __publicField(this, "kick", () => {
      const want = this.visible && document.visibilityState === "visible";
      if (want && !this.running) {
        this.running = true;
        this.last = performance.now();
        this.stage.renderer.setAnimationLoop(this.frame);
      } else if (!want && this.running) {
        this.running = false;
        this.stage.renderer.setAnimationLoop(null);
      }
    });
    __publicField(this, "frame", (now) => {
      const dt = Math.min(0.05, (now - this.last) / 1e3);
      this.last = now;
      const moving = this.board.tick(dt);
      const animating = this.onFrame?.(dt) ?? false;
      if (this.dirty || moving || animating) {
        this.stage.render();
        if (this.dirty) this.root.classList.add("is-live");
        this.dirty = false;
      }
    });
    const box = root.querySelector("[data-stage]") ?? root;
    const canvas = document.createElement("canvas");
    canvas.className = "stage__canvas";
    canvas.setAttribute("aria-hidden", "true");
    box.append(canvas);
    this.stage = new Stage({ canvas });
    this.board = new Board({
      layout: look.layout,
      finish: finishOf(look.finish, FINISHES["warm-grey"]),
      keycaps: capsOf(look.keycaps),
      stem: stemOf(look.stem),
      plate: finishOf(look.plate, PLATES.polycarbonate),
      font
    });
    this.stage.root.add(this.board.group);
    const size = this.board.bounds().getSize(new THREE4.Vector3());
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
    document.addEventListener("visibilitychange", this.kick);
  }
  invalidate() {
    this.dirty = true;
    this.kick();
  }
  update(look) {
    if (look.finish) this.board.setFinish(finishOf(look.finish, FINISHES["warm-grey"]));
    if (look.keycaps) this.board.setKeycaps(capsOf(look.keycaps));
    if (look.stem) this.board.setStem(stemOf(look.stem));
    if (look.plate) this.board.setPlate(finishOf(look.plate, PLATES.polycarbonate));
    this.invalidate();
  }
  dispose() {
    this.resizer.disconnect();
    this.observer.disconnect();
    document.removeEventListener("visibilitychange", this.kick);
    this.board.dispose();
    this.stage.dispose();
    this.stage.renderer.domElement.remove();
    this.root.classList.remove("is-live");
  }
};
var mobile = () => matchMedia("(max-width: 749px)").matches;
var clamp01 = (v) => Math.min(1, Math.max(0, v));
async function mountExploded(root, look) {
  const scene = new Scene2(root, look, await fontFor(root));
  const { board, stage } = scene;
  const labels = /* @__PURE__ */ new Map();
  root.querySelectorAll("[data-layer]").forEach((el) => labels.set(el.dataset.layer, el));
  const start = { pos: new THREE4.Vector3(), target: new THREE4.Vector3() };
  const end = { pos: new THREE4.Vector3(), target: new THREE4.Vector3() };
  let explode = -1;
  const anchor = new THREE4.Vector3();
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
  const track = root.querySelector("[data-track]") ?? root;
  const progress = () => {
    const rect = track.getBoundingClientRect();
    const travel = rect.height - innerHeight;
    if (travel <= 0) return 0;
    return clamp01(-rect.top / travel);
  };
  const amount = (p) => p < 0.1 ? 0 : p < 0.5 ? (p - 0.1) / 0.4 : p < 0.65 ? 1 : p < 0.95 ? 1 - (p - 0.65) / 0.3 : 0;
  const target = new THREE4.Vector3();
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
    root.style.setProperty("--explode", t.toFixed(3));
    scene.invalidate();
  };
  scene.onResize = poses;
  const onScroll = () => place();
  addEventListener("scroll", onScroll, { passive: true });
  return {
    update: (next) => scene.update(next),
    dispose() {
      removeEventListener("scroll", onScroll);
      scene.dispose();
    }
  };
}
async function mountConfigurator(root, look) {
  const scene = new Scene2(root, look, await fontFor(root));
  const { board, stage } = scene;
  const home = board.group.position.y;
  let settle = 1;
  let yaw = 0;
  let yawTarget = 0;
  let dragging = null;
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
  const down = (e) => {
    dragging = { x: e.clientX, yaw: yawTarget };
    canvas.setPointerCapture(e.pointerId);
  };
  const move = (e) => {
    if (!dragging) return;
    yawTarget = Math.max(-0.7, Math.min(0.7, dragging.yaw + (e.clientX - dragging.x) / 260));
    scene.invalidate();
  };
  const up = () => {
    dragging = null;
  };
  canvas.style.touchAction = "pan-y";
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  return {
    update(next) {
      scene.update(next);
      if (!reduce.matches) settle = 0;
    },
    dispose() {
      scene.dispose();
    }
  };
}
async function mountTypeTest(root, look, onTap) {
  const scene = new Scene2(root, look, await fontFor(root));
  const { board, stage } = scene;
  const ray = new THREE4.Raycaster();
  const pointer = new THREE4.Vector2();
  const caps = board.layers.keycaps.children[0];
  const keyIndex = caps.geometry.getAttribute("keyIndex");
  const index = caps.geometry.index;
  let held = null;
  scene.onResize = () => fitCamera(stage.camera, board.bounds(), VIEWS.top, stage.width / stage.height);
  const canvas = stage.renderer.domElement;
  const pick = (e) => {
    const rect = canvas.getBoundingClientRect();
    pointer.set((e.clientX - rect.left) / rect.width * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(pointer, stage.camera);
    const hit = ray.intersectObject(caps, false)[0];
    if (!hit || hit.faceIndex == null) return null;
    const vertex = index.getX(hit.faceIndex * 3);
    return board.keyAt(Math.round(keyIndex.getX(vertex)))?.code ?? null;
  };
  const down = (e) => {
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
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointerleave", up);
  canvas.addEventListener("pointercancel", up);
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
    }
  };
}
export {
  mountConfigurator,
  mountExploded,
  mountTypeTest
};
