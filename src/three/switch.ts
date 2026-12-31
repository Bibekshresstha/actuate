/**
 * A single mechanical switch, for the switch-pack photos and 3D models. Millimetres, y = 0 at
 * the underside of the bottom housing (pins hang below).
 */
import * as THREE from 'three';
import { HOUSING_COLOR, STEMS, type SwitchKind } from './palette.js';
import { extrudeUp, merge, roundedRect, shapeFrom } from './parts.js';

export function switchModel(kind: SwitchKind, stemColor = STEMS[kind]): THREE.Group {
  const group = new THREE.Group();
  group.name = `switch-${kind}`;
  const housing = new THREE.MeshStandardMaterial({ color: kind === 'clicky' ? '#d8d4ca' : HOUSING_COLOR, roughness: 0.4, metalness: 0 });
  housing.name = 'housing';
  const top = new THREE.MeshStandardMaterial({ color: '#e9e5dc', roughness: 0.18, metalness: 0, transparent: true, opacity: 0.55, depthWrite: false });
  top.name = 'top-housing';
  const stem = new THREE.MeshStandardMaterial({ color: stemColor, roughness: 0.45, metalness: 0 });
  stem.name = 'stem';
  const metal = new THREE.MeshStandardMaterial({ color: '#c9a64a', roughness: 0.3, metalness: 1 });
  metal.name = 'contacts';
  const steel = new THREE.MeshStandardMaterial({ color: '#b9bcbf', roughness: 0.3, metalness: 1 });
  steel.name = 'spring';

  const bottom = merge([
    extrudeUp(shapeFrom(roundedRect(13.9, 13.9, 0.8, 2)), 5, 0.3, 2),
    extrudeUp(shapeFrom(roundedRect(15.6, 15.6, 0.9, 2)), 0.9, 0, 2).translate(0, 5, 0),
    new THREE.CylinderGeometry(2, 2, 3, 20).translate(0, -1.5, 0),
    new THREE.CylinderGeometry(0.85, 0.85, 1.8, 12).translate(-5.08, -0.9, 0),
    new THREE.CylinderGeometry(0.85, 0.85, 1.8, 12).translate(5.08, -0.9, 0),
  ]);
  const bottomMesh = new THREE.Mesh(bottom, housing);
  bottomMesh.name = 'bottom-housing';

  const pins = new THREE.Mesh(
    merge([
      new THREE.CylinderGeometry(0.75, 0.75, 3.3, 10).translate(-3.81, -1.65, 2.54),
      new THREE.CylinderGeometry(0.75, 0.75, 3.3, 10).translate(2.54, -1.65, 5.08),
    ]),
    metal,
  );
  pins.name = 'pins';

  const frustum = new THREE.CylinderGeometry(12.8 / Math.SQRT2, 15.2 / Math.SQRT2, 5.7, 4, 1, true).toNonIndexed();
  frustum.rotateY(Math.PI / 4);
  frustum.translate(0, 5.9 + 2.85, 0);
  const lid = new THREE.BoxGeometry(12.8 / 1, 0.6, 12.8).translate(0, 11.3, 0);
  const topMesh = new THREE.Mesh(merge([frustum, lid]), top);
  topMesh.name = 'top-housing';
  topMesh.renderOrder = 2;

  const stemGeo = merge([
    new THREE.BoxGeometry(6.6, 6.2, 6.6).translate(0, 8.4, 0),
    new THREE.BoxGeometry(4.1, 3.8, 1.25).translate(0, 11.5 + 1.9, 0),
    new THREE.BoxGeometry(1.15, 3.8, 4.1).translate(0, 11.5 + 1.9, 0),
    ...(kind === 'tactile' ? [new THREE.BoxGeometry(1.2, 2.4, 1.6).translate(4, 7.6, 0)] : []),
    ...(kind === 'clicky' ? [new THREE.BoxGeometry(5, 1.2, 1.4).translate(0, 6.4, -4.1)] : []),
  ]);
  const stemMesh = new THREE.Mesh(stemGeo, stem);
  stemMesh.name = 'stem';

  const coil: THREE.Vector3[] = [];
  const turns = 9;
  for (let i = 0; i <= turns * 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    coil.push(new THREE.Vector3(Math.cos(a) * 2.6, 0.6 + (i / (turns * 24)) * 5.8, Math.sin(a) * 2.6));
  }
  const spring = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coil), turns * 24, 0.22, 5), steel);
  spring.name = 'spring';

  group.add(bottomMesh, pins, spring, stemMesh, topMesh);
  return group;
}
