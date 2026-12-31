/**
 * Renderer, light and camera helpers shared by the storefront scenes and the photo studio,
 * so a poster rendered by the studio lines up with the live canvas that replaces it.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export type StageOptions = { canvas?: HTMLCanvasElement; alpha?: boolean; preserve?: boolean; maxDpr?: number; antialias?: boolean };

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(28, 1, 5, 6000);
  readonly root = new THREE.Group();
  private env: THREE.Texture;
  private shadow?: THREE.Mesh;
  width = 1;
  height = 1;

  constructor(options: StageOptions = {}) {
    this.renderer = new THREE.WebGLRenderer({
      canvas: options.canvas,
      alpha: options.alpha ?? true,
      antialias: options.antialias ?? true,
      preserveDrawingBuffer: options.preserve ?? false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, options.maxDpr ?? 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x000000, 0);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.env = pmrem.fromScene(room, 0.04).texture;
    room.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    pmrem.dispose();
    this.scene.environment = this.env;
    this.scene.environmentIntensity = 0.85;

    const key = new THREE.DirectionalLight(0xfff6ec, 1.9);
    key.position.set(-0.6, 1, 0.75);
    const rim = new THREE.DirectionalLight(0xe8eefc, 0.6);
    rim.position.set(0.8, 0.5, -1);
    this.scene.add(key, rim, this.root);
  }

  setSize(width: number, height: number) {
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }

  /** A soft baked shadow under a footprint (mm), instead of shadow maps. */
  setShadow(width: number, depth: number, opacity = 0.32, blur = 0.07) {
    const pad = Math.max(width, depth) * blur * 3;
    const W = width + pad * 2;
    const D = depth + pad * 2;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = Math.max(64, Math.round((512 * D) / W));
    const ctx = canvas.getContext('2d')!;
    const k = canvas.width / W;
    ctx.filter = `blur(${Math.round(Math.max(width, depth) * blur * k)}px)`;
    ctx.fillStyle = '#000';
    const r = Math.min(width, depth) * 0.08 * k;
    ctx.beginPath();
    ctx.roundRect(pad * k, pad * k, width * k, depth * k, r);
    ctx.fill();
    this.setShadowCanvas(canvas, W, D, 0, 0, opacity);
  }

  /** A soft shadow from a canvas (black = shade), laid on the floor over W x D mm centred at (x, z). */
  setShadowCanvas(canvas: HTMLCanvasElement, W: number, D: number, x: number, z: number, opacity: number) {
    this.clearShadow();
    const map = new THREE.CanvasTexture(canvas);
    const mat = new THREE.MeshBasicMaterial({ map, transparent: true, opacity, depthWrite: false, color: 0x1b1712 });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(W, D), mat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(x, 0.05, z);
    plane.renderOrder = -1;
    plane.name = 'contact-shadow';
    this.shadow = plane;
    this.root.add(plane);
  }

  clearShadow() {
    if (!this.shadow) return;
    this.shadow.geometry.dispose();
    const old = this.shadow.material as THREE.MeshBasicMaterial;
    old.map?.dispose();
    old.dispose();
    this.root.remove(this.shadow);
    this.shadow = undefined;
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    this.scene.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        for (const value of Object.values(m)) if ((value as THREE.Texture)?.isTexture) (value as THREE.Texture).dispose();
        m.dispose();
      }
    });
    this.env.dispose();
    this.renderer.dispose();
  }
}

export type View = { dir: [number, number, number]; fov: number; margin: number; lift?: number };

/** Camera directions (from the target toward the camera) the photos and the scenes share. */
export const VIEWS = {
  hero: { dir: [0.62, 0.78, 1], fov: 26, margin: 0.06 },
  heroMobile: { dir: [0.42, 1.05, 1], fov: 30, margin: 0.06 },
  top: { dir: [0, 1, 0.16], fov: 24, margin: 0.04 },
  exploded: { dir: [0.75, 0.62, 1], fov: 26, margin: 0.06 },
  product: { dir: [0.5, 0.72, 1], fov: 24, margin: 0.1 },
  close: { dir: [0.7, 0.9, 1], fov: 24, margin: 0.12 },
} satisfies Record<string, View>;

const tmp = new THREE.Vector3();
const corners = Array.from({ length: 8 }, () => new THREE.Vector3());

/**
 * Points the camera along `view.dir` at `box` and backs off until every box corner sits inside
 * the frame (with `margin` on each side), then recentres on the projected extents.
 */
export function fitCamera(camera: THREE.PerspectiveCamera, box: THREE.Box3, view: View, aspect = camera.aspect) {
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
    // View space with the camera at the target: a corner at (x, y, z) sits at depth d - z once we back off by d.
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
    target.addScaledVector(right, ((minX + maxX) / 2) * d).addScaledVector(up, ((minY + maxY) / 2) * d);
  }
  camera.position.copy(target).addScaledVector(dir, d);
  camera.lookAt(target);
  camera.near = Math.max(1, d * 0.05);
  camera.far = d * 6;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return { target, distance: d };
}

/** Is WebGL 2 there, and should we use it? (Save-Data and reduced motion fall back to posters.) */
/** World bounds of the visible meshes only (hidden layers and the contact shadow are skipped). */
export function visibleBox(object: THREE.Object3D, target = new THREE.Box3()): THREE.Box3 {
  object.updateMatrixWorld(true);
  target.makeEmpty();
  const part = new THREE.Box3();
  const walk = (o: THREE.Object3D) => {
    if (!o.visible || o.name === 'contact-shadow') return;
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      target.union(part.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld));
    }
    o.children.forEach(walk);
  };
  walk(object);
  return target;
}

export function canAnimate3D(): boolean {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return false;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}
