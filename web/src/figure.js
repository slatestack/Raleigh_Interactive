// Rounded low-poly people shared by the player, the students outside (instanced) and the
// people inside buildings. Parts keep their pivots where they rotate: legs at the hips
// (y 0.85), arms at the shoulders (y 1.42). Every part carries a vertex colour so shoes can be
// darker than trousers while the instance/material colour tints the rest.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function paint(geo, c = 1) {
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 3).fill(c);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

let cached = null;
/** Geometries for one figure (shared, do not dispose). */
export function personGeometries() {
  if (cached) return cached;
  const torso = new THREE.CapsuleGeometry(0.19, 0.3, 6, 14).scale(1.2, 1, 0.72).translate(0, 1.16, 0);
  const neck = new THREE.CylinderGeometry(0.065, 0.075, 0.14, 10).translate(0, 1.52, 0);
  const head = new THREE.SphereGeometry(0.15, 18, 14).scale(1, 1.1, 1.02).translate(0, 1.67, 0);
  const hair = new THREE.SphereGeometry(0.16, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(1.02, 1.05, 1.05).translate(0, 1.69, 0.012);
  const bag = new THREE.CapsuleGeometry(0.14, 0.2, 4, 10).scale(1.1, 1, 0.55).translate(0, 1.2, 0.2);
  const legTop = new THREE.CapsuleGeometry(0.082, 0.64, 5, 10).translate(0, -0.41, 0);
  const shoe = new THREE.CapsuleGeometry(0.07, 0.13, 4, 10).rotateX(Math.PI / 2).scale(1.05, 0.8, 1).translate(0, -0.8, -0.06);
  const leg = mergeGeometries([paint(legTop), paint(shoe, 0.22)]);
  const arm = new THREE.CapsuleGeometry(0.062, 0.48, 5, 10).translate(0, -0.3, 0);
  cached = {
    torso: mergeGeometries([paint(torso), paint(neck)]),
    head: paint(head), hair: paint(hair), bag: paint(bag), leg, arm: paint(arm),
  };
  for (const g of Object.values(cached)) g.userData.shared = true; // never disposed
  return cached;
}

/** A person as a Group with animatable limbs (for the player and indoor people). */
export function makePerson({ shirt = 0xcc0000, pants = 0x2a3550, skin = 0xd9a07a, hair = 0x2b1d14, bag = null } = {}) {
  const G = personGeometries();
  const g = new THREE.Group();
  const mat = (c) => new THREE.MeshLambertMaterial({ color: c, vertexColors: true });
  const part = (geo, m, parent = g) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; parent.add(o); return o; };
  const torso = part(G.torso, mat(shirt));
  const head = part(G.head, mat(skin));
  part(G.hair, mat(hair), head); // child of the head so it bobs with it
  if (bag) part(G.bag, mat(bag));
  const limb = (geo, m, x, y) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    part(geo, m, pivot);
    g.add(pivot);
    return pivot;
  };
  const pm = mat(pants), sm = mat(shirt);
  const legL = limb(G.leg, pm, -0.11, 0.85);
  const legR = limb(G.leg, pm, 0.11, 0.85);
  const armL = limb(G.arm, sm, -0.29, 1.42);
  const armR = limb(G.arm, sm, 0.29, 1.42);
  armL.rotation.z = 0.08; armR.rotation.z = -0.08;
  return { group: g, parts: { torso, head, legL, legR, armL, armR } };
}

/** Walk cycle. amount 0..1 eases between standing and a full stride. */
export function animatePerson(parts, phase, amount, airborne = false) {
  if (airborne) {
    parts.legL.rotation.x = 0.45; parts.legR.rotation.x = -0.25;
    parts.armL.rotation.x = -0.7; parts.armR.rotation.x = -0.7;
    return;
  }
  const s = Math.sin(phase) * 0.62 * amount;
  parts.legL.rotation.x = s; parts.legR.rotation.x = -s;
  parts.armL.rotation.x = -s * 0.75; parts.armR.rotation.x = s * 0.75;
  const bob = Math.abs(Math.cos(phase)) * 0.035 * amount;
  parts.torso.position.y = bob;
  parts.head.position.y = bob;
}

/**
 * A seated person baked into one geometry with vertex colours (for car drivers and bus
 * passengers that never move). Origin is the hip point; faces -z. arms: 'wheel' or 'lap'.
 */
export function seatedFigureGeometry({ shirt = 0x445566, pants = 0x2a3040, skin = 0xc89070, hair = 0x2b1d14 } = {}, scale = 1, arms = 'lap') {
  const G = personGeometries();
  const col = new THREE.Color();
  const tint = (geo, c, m) => {
    const g = geo.clone();
    col.set(c);
    const a = g.attributes.color;
    for (let i = 0; i < a.count; i++) a.setXYZ(i, a.getX(i) * col.r, a.getY(i) * col.g, a.getZ(i) * col.b);
    if (m) g.applyMatrix4(m);
    return g;
  };
  const M = (rx, x, y) => new THREE.Matrix4().makeTranslation(x, y, 0).multiply(new THREE.Matrix4().makeRotationX(rx));
  const armRot = arms === 'wheel' ? 1.05 : 0.55;
  const parts = [
    tint(G.torso, shirt), tint(G.head, skin), tint(G.hair, hair),
    tint(G.leg, pants, M(1.38, -0.11, 0.85)), tint(G.leg, pants, M(1.38, 0.11, 0.85)),
    tint(G.arm, shirt, M(armRot, -0.27, 1.42)), tint(G.arm, shirt, M(armRot, 0.27, 1.42)),
  ];
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  g.translate(0, -0.85, 0).scale(scale, scale, scale);
  return g;
}

/** Pose a makePerson() figure sitting (legs forward); call after animatePerson each frame. */
export function poseSeated(parts, armsForward = true) {
  parts.legL.rotation.x = 1.38; parts.legR.rotation.x = 1.38;
  parts.armL.rotation.x = armsForward ? 1.05 : 0.55; parts.armR.rotation.x = armsForward ? 1.05 : 0.55;
  parts.torso.position.y = 0; parts.head.position.y = 0;
}
