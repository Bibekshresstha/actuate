/** Desk accessories for the product photos: deskmat, coiled cable, pullers, tester, stabilizers. */
import * as THREE from 'three';
import { KEYCAPS, SIGNAL, STEMS, type SwitchKind } from './palette.js';
import { extrudeUp, keycapGeometry, merge, roundedRect, shapeFrom } from './parts.js';
import { switchModel } from './switch.js';

const std = (color: string, roughness = 0.5, metalness = 0, name = '') => {
  const m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
  m.name = name;
  return m;
};

/** 900 x 400 x 4 mm deskmat with a printed millimetre grid and a stitched edge. */
export function deskmat(base: string, ink: string): THREE.Group {
  const W = 900;
  const D = 400;
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = Math.round((2048 * D) / W);
  const ctx = canvas.getContext('2d')!;
  const sx = canvas.width / W;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = ink;
  for (let mm = 10; mm < W; mm += 10) {
    ctx.globalAlpha = mm % 50 === 0 ? 0.32 : 0.12;
    ctx.lineWidth = mm % 50 === 0 ? 1.6 : 1;
    ctx.beginPath();
    ctx.moveTo(mm * sx, 0);
    ctx.lineTo(mm * sx, canvas.height);
    ctx.stroke();
    if (mm < D) {
      ctx.beginPath();
      ctx.moveTo(0, mm * sx);
      ctx.lineTo(canvas.width, mm * sx);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = SIGNAL;
  ctx.fillRect(40 * sx, (D - 40) * sx, 30 * sx, 6 * sx);
  ctx.fillStyle = ink;
  ctx.font = `500 ${Math.round(9 * sx)}px "Azeret Mono", ui-monospace, monospace`;
  ctx.textBaseline = 'middle';
  ctx.fillText('~ TILDE WORKS  /  GRID 10 MM', 78 * sx, (D - 37) * sx);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const geo = extrudeUp(shapeFrom(roundedRect(W, D, 14, 6)), 4, 0, 6);
  // Planar uv from above.
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = (pos.getX(i) + W / 2) / W;
    uv[i * 2 + 1] = 1 - (pos.getZ(i) + D / 2) / D;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.92, metalness: 0 });
  mat.name = 'deskmat';
  const mat3 = new THREE.Mesh(geo, mat);
  const stitch = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(roundedRect(W - 3, D - 3, 12.5, 8).map(([x, z]) => new THREE.Vector3(x, 4, z)), true),
      400,
      0.9,
      4,
      true,
    ),
    std(ink, 0.9, 0, 'stitching'),
  );
  const group = new THREE.Group();
  group.add(mat3, stitch);
  return group;
}

/** A coiled cable with USB-C ends and an aviator connector, laid in a loose curve. */
export function coiledCable(color: string): THREE.Group {
  const group = new THREE.Group();
  const sleeve = std(color, 0.75, 0, 'sleeve');
  const metal = std('#c5c7c9', 0.25, 1, 'metal');
  const shell = std('#2c2b29', 0.5, 0.2, 'connector');
  // A relaxed loop laid on the desk: keyboard end bottom left, the coil across the top, the
  // aviator joint after it, the host end finishing inside the loop. Planar path, y added below.
  const path = new THREE.CatmullRomCurve3(
    [
      [-175, 118], [-60, 126], [60, 108], [148, 46], [152, -46], [84, -108], [-36, -116],
      [-136, -74], [-154, 8], [-92, 52], [20, 36],
    ].map(([x, z]) => new THREE.Vector3(x, 0, z)),
  );
  const R = 2.6;
  const coilStart = 0.36;
  const coilEnd = 0.66;
  const aviatorAt = 0.74;
  const turns = 36;
  const ramp = (s: number, a: number, b: number, edge: number) => Math.max(0, Math.min(1, (s - a) / edge, (b - s) / edge));
  const lift = (s: number) => R + 7 * ramp(s, coilStart, coilEnd, 0.03) + 4.6 * ramp(s, aviatorAt - 0.05, aviatorAt + 0.05, 0.03);
  const up = new THREE.Vector3(0, 1, 0);
  const side = new THREE.Vector3();
  const samples = 2000;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= samples; i++) {
    const s = i / samples;
    const p = path.getPointAt(s);
    p.y = lift(s);
    if (s > coilStart && s < coilEnd) {
      const k = (s - coilStart) / (coilEnd - coilStart);
      const r = 7 * Math.min(1, k * 14, (1 - k) * 14);
      const a = k * turns * Math.PI * 2;
      side.crossVectors(path.getTangentAt(s), up).normalize();
      p.addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r);
    }
    pts.push(p);
  }
  const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), samples * 2, R, 8), sleeve);
  cable.name = 'cable';
  group.add(cable);
  const endAt = (s: number, dir: number) => {
    const p = path.getPointAt(s).setY(3.6);
    const t = path.getTangentAt(s).multiplyScalar(dir);
    const body = new THREE.Mesh(new THREE.BoxGeometry(11, 7, 26).translate(0, 0, 13), shell);
    const plug = new THREE.Mesh(new THREE.BoxGeometry(8.4, 2.6, 7).translate(0, 0, 29), metal);
    const g = new THREE.Group();
    g.add(body, plug);
    g.position.copy(p);
    g.lookAt(p.clone().add(t));
    group.add(g);
  };
  endAt(0, -1);
  endAt(1, 1);
  const mid = path.getPointAt(aviatorAt).setY(7.4);
  const aviator = new THREE.Group();
  aviator.add(
    new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 18, 28).rotateX(Math.PI / 2).translate(0, 0, -9), metal),
    new THREE.Mesh(new THREE.CylinderGeometry(7.4, 7.4, 4, 28).rotateX(Math.PI / 2).translate(0, 0, 2), std(SIGNAL, 0.35, 0.4, 'ring')),
    new THREE.Mesh(new THREE.CylinderGeometry(6.4, 6.4, 18, 28).rotateX(Math.PI / 2).translate(0, 0, 13), metal),
  );
  aviator.position.copy(mid);
  aviator.lookAt(mid.clone().add(path.getTangentAt(aviatorAt)));
  group.add(aviator);
  void length;
  return group;
}

/** A wire keycap puller and a switch puller. */
export function pullers(): THREE.Group {
  const group = new THREE.Group();
  const wire = std('#c8cbce', 0.28, 1, 'wire');
  const grip = std(SIGNAL, 0.55, 0, 'grip');
  const handle = new THREE.Mesh(merge([extrudeUp(shapeFrom(roundedRect(20, 62, 9, 6)), 9, 2, 6)]), grip);
  handle.position.set(-40, 0, 20);
  const loopPts = (side: number) => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const a = t * Math.PI;
      pts.push(new THREE.Vector3(side * (6 + Math.sin(a) * 18), 4.5 + Math.sin(a) * 3, -10 - (1 - Math.cos(a)) * 34));
    }
    return pts;
  };
  for (const side of [-1, 1]) {
    const loop = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(loopPts(side)), 60, 1, 6), wire);
    loop.position.set(-40, 0, 20);
    group.add(loop);
  }
  group.add(handle);
  // Switch puller: two sprung steel arms with hooked tips.
  const arm = (side: number) => {
    const pts = [
      new THREE.Vector3(0, 3, 60),
      new THREE.Vector3(side * 6, 3, 20),
      new THREE.Vector3(side * 9, 3, -30),
      new THREE.Vector3(side * 8, 3, -42),
    ];
    return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 1.4, 6), wire);
  };
  const tool = new THREE.Group();
  tool.add(arm(-1), arm(1), new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 16, 20).rotateX(Math.PI / 2).translate(0, 4, 60), grip));
  tool.position.set(45, 0, -5);
  tool.rotation.y = -0.35;
  group.add(tool);
  return group;
}

/** A 3 x 3 switch tester: a base with nine switches, three of each kind, and capped centre row. */
export function tester(): THREE.Group {
  const group = new THREE.Group();
  const base = new THREE.Mesh(extrudeUp(shapeFrom(roundedRect(74, 74, 6, 6)), 12, 1.5, 6), std('#3a3936', 0.55, 0.2, 'base'));
  group.add(base);
  const kinds: SwitchKind[] = ['linear', 'tactile', 'clicky'];
  const caps = KEYCAPS.workstation;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const kind = kinds[c];
      const sw = switchModel(kind, STEMS[kind]);
      sw.position.set((c - 1) * 21, 7, (r - 1) * 21);
      group.add(sw);
      if (r === 1) {
        const cap = new THREE.Mesh(keycapGeometry(1, 3), std(c === 1 ? caps.accent : caps.alpha, 0.6, 0, 'keycap'));
        cap.position.set((c - 1) * 21, 7 + 12.6, 0);
        group.add(cap);
      }
    }
  }
  return group;
}

/** Plate-mount stabilizers: four pairs of housings with their wires. */
export function stabilizers(): THREE.Group {
  const group = new THREE.Group();
  const housing = std('#e9e6de', 0.45, 0, 'housing');
  const stem = std('#3a3936', 0.45, 0, 'stem');
  const wire = std('#c8cbce', 0.3, 1, 'wire');
  const spans = [23.8, 23.8, 23.8, 100];
  spans.forEach((span, i) => {
    const g = new THREE.Group();
    for (const side of [-1, 1]) {
      g.add(
        new THREE.Mesh(merge([extrudeUp(shapeFrom(roundedRect(7, 13, 1, 2)), 9, 0.4, 2)]), housing).translateX(side * span / 2),
        new THREE.Mesh(merge([new THREE.BoxGeometry(4.2, 8, 4.2).translate(0, 9, 0), new THREE.BoxGeometry(4.1, 3.6, 1.2).translate(0, 14.6, 0), new THREE.BoxGeometry(1.15, 3.6, 4.1).translate(0, 14.6, 0)]), stem).translateX(side * span / 2),
      );
    }
    const pts = [
      new THREE.Vector3(-span / 2, 2, 4),
      new THREE.Vector3(-span / 2, 2, 9),
      new THREE.Vector3(span / 2, 2, 9),
      new THREE.Vector3(span / 2, 2, 4),
    ];
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.05), 60, 0.8, 6), wire));
    g.position.set(i < 3 ? -60 + i * 40 : 0, 0, i < 3 ? -24 : 26);
    group.add(g);
  });
  return group;
}
