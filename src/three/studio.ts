/**
 * The photo studio: runs in headless Chromium (scripts/make-media.ts). Renders product photos
 * and posters of our own procedural models, and exports the product GLBs.
 */
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { Board } from './board.js';
import { coiledCable, deskmat, pullers, stabilizers, tester } from './accessories.js';
import { FINISHES, KEYCAPS, PLATES, STEMS, type SwitchKind } from './palette.js';
import { Stage, VIEWS, fitCamera, visibleBox, type View } from './stage.js';
import { switchModel } from './switch.js';
import type { LayoutId } from './layouts.js';

export type Spec =
  | { kind: 'board'; layout: LayoutId; finish?: string; keycaps?: string; stem?: SwitchKind; plate?: string; explode?: number; shell?: boolean }
  | { kind: 'keycaps'; set: string }
  | { kind: 'switch'; type: SwitchKind; single?: boolean }
  | { kind: 'deskmat'; color: 'warm-grey' | 'graphite' }
  | { kind: 'cable'; color: 'signal-orange' | 'bone' }
  | { kind: 'pullers' }
  | { kind: 'tester' }
  | { kind: 'stabilizers' };

export type Shot = { spec: Spec; view: keyof typeof VIEWS | View; width: number; height: number; shadow?: number };

const stage = new Stage({ preserve: true, maxDpr: 1 });
document.body.appendChild(stage.renderer.domElement);

const ready = Promise.all([
  document.fonts.load('600 40px Archivo'),
  document.fonts.load('500 20px "Azeret Mono"'),
]).then(() => true);

function build(spec: Spec): { object: THREE.Object3D; board?: Board } {
  switch (spec.kind) {
    case 'board': {
      const board = new Board({
        layout: spec.layout,
        finish: FINISHES[spec.finish ?? 'warm-grey'],
        keycaps: KEYCAPS[spec.keycaps ?? 'workstation'],
        stem: STEMS[spec.stem ?? 'linear'],
        plate: PLATES[spec.plate ?? 'polycarbonate'],
        shell: spec.shell,
      });
      board.setExplode(spec.explode ?? 0);
      return { object: board.group, board };
    }
    case 'keycaps': {
      const board = new Board({ layout: '65', keycaps: KEYCAPS[spec.set], shell: true, angle: 0 });
      for (const name of ['case', 'gasket', 'plate'] as const) board.layers[name].visible = false;
      board.group.position.y = 0;
      board.group.position.y = -visibleBox(board.group).min.y;
      return { object: board.group, board };
    }
    case 'switch': {
      if (spec.single) return { object: switchModel(spec.type).translateY(3.3) };
      const group = new THREE.Group();
      const kinds: SwitchKind[] = [spec.type, spec.type, spec.type];
      kinds.forEach((kind, i) => {
        const sw = switchModel(kind);
        sw.position.set((i - 1) * 24, 3.3, i === 1 ? 10 : -6);
        sw.rotation.y = (i - 1) * -0.35;
        group.add(sw);
      });
      return { object: group };
    }
    case 'deskmat': {
      const group = deskmat(spec.color === 'graphite' ? '#4a4a47' : '#b9b5aa', spec.color === 'graphite' ? '#d9d4c8' : '#3f3d38');
      const board = new Board({ layout: '65', finish: FINISHES[spec.color === 'graphite' ? 'bone' : 'graphite'], keycaps: KEYCAPS[spec.color === 'graphite' ? 'workstation' : 'graphite'] });
      board.group.position.set(-40, board.group.position.y + 4, -10);
      group.add(board.group);
      return { object: group, board };
    }
    case 'cable':
      return { object: coiledCable(spec.color === 'bone' ? '#ddd7c8' : '#e8590c') };
    case 'pullers':
      return { object: pullers() };
    case 'tester':
      return { object: tester() };
    case 'stabilizers':
      return { object: stabilizers() };
  }
}

/**
 * Contact shadow from the object's own footprint: render the slice nearest the floor from above
 * in flat black, blur it, lay it under the object. Works for cables and tools as well as boxes.
 */
function silhouetteShadow(object: THREE.Object3D, opacity: number, blur = 0.05) {
  stage.clearShadow();
  const box = visibleBox(object);
  const size = box.getSize(new THREE.Vector3());
  const pad = Math.max(size.x, size.z) * blur * 3 + 4;
  const W = size.x + pad * 2;
  const D = size.z + pad * 2;
  const cx = (box.min.x + box.max.x) / 2;
  const cz = (box.min.z + box.max.z) / 2;
  const slice = Math.max(4, size.y * 0.35);
  const cam = new THREE.OrthographicCamera(-W / 2, W / 2, D / 2, -D / 2, 0, slice);
  cam.position.set(cx, box.min.y + slice, cz);
  cam.up.set(0, 0, -1);
  cam.lookAt(cx, box.min.y - 1, cz);
  cam.updateMatrixWorld(true);
  const w = 640;
  const h = Math.max(64, Math.round((w * D) / W));
  const target = new THREE.WebGLRenderTarget(w, h);
  const black = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide });
  const { renderer, scene } = stage;
  const background = scene.background;
  const environment = scene.environment;
  scene.overrideMaterial = black;
  scene.background = null;
  renderer.setRenderTarget(target);
  renderer.setClearColor(0xffffff, 1);
  renderer.clear();
  renderer.render(scene, cam);
  const pixels = new Uint8Array(w * h * 4);
  renderer.readRenderTargetPixels(target, 0, 0, w, h, pixels);
  renderer.setRenderTarget(null);
  renderer.setClearColor(0x000000, 0);
  scene.overrideMaterial = null;
  scene.background = background;
  scene.environment = environment;
  target.dispose();
  black.dispose();
  // Pixels come bottom-up; white = floor, black = footprint. Into alpha, flipped to canvas order.
  const raw = document.createElement('canvas');
  raw.width = w;
  raw.height = h;
  const image = raw.getContext('2d')!.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const from = ((h - 1 - y) * w + x) * 4;
      const to = (y * w + x) * 4;
      image.data[to + 3] = 255 - pixels[from];
    }
  }
  raw.getContext('2d')!.putImageData(image, 0, 0);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const k = w / W;
  ctx.filter = `blur(${Math.max(2, Math.round(Math.max(size.x, size.z) * blur * k))}px)`;
  ctx.drawImage(raw, 0, 0);
  ctx.filter = `blur(${Math.max(1, Math.round(Math.max(size.x, size.z) * blur * k * 0.25))}px)`;
  ctx.globalAlpha = 0.6;
  ctx.drawImage(raw, 0, 0);
  stage.setShadowCanvas(canvas, W, D, cx, cz, opacity);
}

function clear() {
  for (const child of [...stage.root.children]) {
    if (child.name === 'contact-shadow') continue;
    stage.root.remove(child);
    child.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      for (const m of [mesh.material].flat()) {
        (m as THREE.MeshStandardMaterial).map?.dispose();
        m.dispose();
      }
    });
  }
}

async function render(shot: Shot): Promise<string> {
  await ready;
  clear();
  const { object, board } = build(shot.spec);
  board?.paintAtlas();
  stage.root.add(object);
  object.updateMatrixWorld(true);
  const box = visibleBox(object);
  silhouetteShadow(object, shot.shadow ?? 0.5);
  stage.setSize(shot.width, shot.height);
  const view = typeof shot.view === 'string' ? VIEWS[shot.view] : shot.view;
  fitCamera(stage.camera, box, view, shot.width / shot.height);
  await stage.renderer.compileAsync(stage.scene, stage.camera);
  stage.render();
  return stage.renderer.domElement.toDataURL('image/png');
}

async function exportGLB(spec: Spec): Promise<string> {
  await ready;
  clear();
  let root: THREE.Object3D;
  if (spec.kind === 'board') {
    const { board } = build({ ...spec, shell: true });
    board!.paintAtlas();
    root = board!.exportable();
  } else {
    const { object } = build(spec);
    root = new THREE.Group();
    root.add(object);
    root.scale.setScalar(0.001);
  }
  root.updateMatrixWorld(true);
  const exporter = new GLTFExporter();
  const glb = (await exporter.parseAsync(root, { binary: true, maxTextureSize: 2048, onlyVisible: true })) as ArrayBuffer;
  let binary = '';
  const bytes = new Uint8Array(glb);
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Debug: the keycap legend atlas of a board spec, as a PNG data URL. */
async function atlas(spec: Spec): Promise<string> {
  await ready;
  clear();
  const { board } = build(spec);
  board?.paintAtlas();
  return board ? board.atlas.toDataURL('image/png') : '';
}

Object.assign(window, { studio: { ready, render, exportGLB, atlas, stage } });
