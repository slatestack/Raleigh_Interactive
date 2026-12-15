// Vehicle models: a luxury sedan and a luxury SUV (with see-through glass and a full cabin:
// leather seats, wood trim, dashboard, steering wheel) and the Wolfline bus (low floor, seat
// rows, grab poles, passengers). Each model is a few merged meshes so traffic stays cheap.
// Model space: x right, y up, front = -z. Shape "along" (side profiles) maps to model z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seatedFigureGeometry } from './figure.js';

/** Extrude a side profile (points [along, up]; 4 numbers = quadratic curve) to a width. */
export function profile(points, width, bevel = 0.07, x = 0) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    if (p.length === 4) shape.quadraticCurveTo(p[0], p[1], p[2], p[3]);
    else shape.lineTo(p[0], p[1]);
  }
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: width - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 8 });
  g.rotateY(-Math.PI / 2);
  g.translate((width - 2 * bevel) / 2 + x, 0, 0);
  g.computeVertexNormals();
  return g;
}

/** Give every vertex one colour (hex) so parts can share a vertex-coloured material. */
export function paint(geo, c) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g.attributes.uv === undefined) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  const col = new THREE.Color(c);
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/** Point every normal up: a ceiling then takes the sky light instead of the green ground bounce. */
function upNormals(geo) {
  const n = geo.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return geo;
}
const box = (sx, sy, sz, x, y, z) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);
/** A bar between two side-profile points (along, up) at lateral x. */
function strut(a0, y0, a1, y1, x, thick, depth, toward = null) {
  const dz = a1 - a0, dy = y1 - y0, len = Math.hypot(dz, dy);
  let mz = (a0 + a1) / 2, my = (y0 + y1) / 2;
  if (toward) { // sit on the inside of the line (toward a point), not straddling it
    let nz = dy / len, ny = -dz / len;
    if ((toward[0] - mz) * nz + (toward[1] - my) * ny < 0) { nz = -nz; ny = -ny; }
    mz += (nz * depth) / 2; my += (ny * depth) / 2;
  }
  return new THREE.BoxGeometry(thick, len, depth).rotateX(Math.atan2(dz, dy)).translate(x, my, mz);
}
const arc = (cx, cy, r, a0, a1, n = 10) => {
  const out = [];
  for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return out;
};
/** Remove downward-facing triangles (the glass box has no floor). */
function dropBottom(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position, keep = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    if (n.y > -0.8) keep.push(i);
  }
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal']) {
    const src = g.attributes[name], arr = new Float32Array(keep.length * 9);
    keep.forEach((i, k) => { for (let j = 0; j < 9; j++) arr[k * 9 + j] = src.array[i * 3 + j]; });
    out.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  return out;
}

// ---- luxury cars -------------------------------------------------------------------------------------

export const CAR_SPECS = {
  sedan: { L: 2.45, W: 1.9, sill: 0.3, beltF: 0.97, beltR: 1.01, roof: 1.47, ws: -1.05, rf: -0.36, rb: 0.82, rear: 1.5,
    cabinEnd: 1.05, deck: 1.0, nose: 0.78, tireR: 0.36, axF: -1.55, axR: 1.5, grille: 0.62 },
  suv: { L: 2.45, W: 1.96, sill: 0.42, beltF: 1.2, beltR: 1.24, roof: 1.78, ws: -1.0, rf: -0.38, rb: 1.98, rear: 2.2,
    cabinEnd: 1.03, deck: 1.24, nose: 1.02, tireR: 0.42, axF: -1.55, axR: 1.55, grille: 0.78 },
};

/** Seat and camera positions for a car kind (model space). */
export function carLayout(kind) {
  const s = CAR_SPECS[kind];
  const cushion = s.sill + 0.18;
  const front = s.ws + 1.1, rear = s.cabinEnd - 0.4;
  return {
    driver: new THREE.Vector3(-0.4, cushion + 0.02, front + 0.05), // hip point
    scale: kind === 'suv' ? 0.95 : 0.88,
    cams: {
      driver: new THREE.Vector3(-0.4, cushion + 0.02 + 0.71 * (kind === 'suv' ? 0.95 : 0.88), front + 0.02),
      back: new THREE.Vector3(0, cushion + 0.78, rear + 0.1),
      hood: new THREE.Vector3(0, s.nose + 0.28, -s.L + 0.9),
    },
  };
}

const carCache = {};
/** Merged geometries for one car kind: body (instance colour), trim, glass, cabin, wheels, lights. */
export function carGeometries(kind = 'sedan', withDriver = true) {
  const key = `${kind}:${withDriver}`;
  if (carCache[key]) return carCache[key];
  const s = CAR_SPECS[kind];
  const { L, W, sill, beltF, beltR, roof, ws, rf, rb, rear, cabinEnd, deck, nose, tireR, axF, axR } = s;
  const r = tireR + 0.08, cy = tireR;
  // front section: bumper, grille face and hood up to the windshield base
  const front = profile([
    [ws + 0.02, sill], [axF + r, sill], ...arc(axF, cy, r, 0, Math.PI), [-L + 0.16, sill],
    [-L, sill, -L, sill + 0.2], [-L + 0.02, nose - 0.12], [-L + 0.02, nose, -L + 0.22, nose + 0.02], [ws, beltF], [ws + 0.02, beltF],
  ], W, 0.07);
  // rear section: rear arch, bumper, trunk deck (SUV: tailgate)
  const back = profile([
    [cabinEnd, sill], [axR - r, sill], ...arc(axR, cy, r, Math.PI, 0), [L - 0.16, sill],
    [L, sill, L, sill + 0.2], [L - 0.01, deck - 0.12], [L - 0.01, deck, L - 0.2, deck], [rear, beltR], [cabinEnd, beltR],
  ], W, 0.07);
  // door skins (thin, so the cabin between them is open to view through the glass)
  const sideOutline = [[ws + 0.02, sill], [cabinEnd, sill], [cabinEnd, beltR], [ws + 0.02, beltF]];
  const doors = [-1, 1].map((sg) => profile(sideOutline, 0.08, 0.025, sg * (W / 2 - 0.04)));
  const rfE = rf - 0.12, rbE = rb + 0.12;
  const roofPanel = profile([
    [rfE, roof - 0.07], [rf, roof + 0.03, rf + 0.3, roof + 0.035], [rb - 0.3, roof + 0.035], [rb, roof + 0.03, rbE, roof - 0.07],
  ], W - 0.2, 0.025);
  const body = mergeGeometries([front, back, ...doors, roofPanel].map((g) => g.index ? g.toNonIndexed() : g));
  body.deleteAttribute('uv');

  // glass greenhouse, no bottom face
  const Wg = W - 0.22;
  const glass = dropBottom(profile([[ws, beltF], [rf, roof], [rb, roof], [rear, beltR]], Wg, 0));

  // trim: pillars, chrome, grille, lamps, mirrors, handles, exhausts
  const T = [];
  const gc = [(ws + rear) / 2, (beltF + roof) / 2];
  const BLACK = 0x0c0d10, CHROME = 0xd7dde3, LENS = 0xdfe8ee, TAIL = 0x6d0a0e, DARK = 0x18191c;
  for (const sg of [-1, 1]) {
    const x = sg * (Wg / 2 + 0.02);
    T.push(paint(strut(ws, beltF, rf, roof, x, 0.07, 0.08, gc), BLACK));                         // A pillar
    const bz = (ws + cabinEnd) / 2 + 0.05;
    T.push(paint(strut(bz, (beltF + beltR) / 2, bz, roof, x, 0.07, 0.11), BLACK));            // B pillar
    T.push(paint(strut(rb, roof, rear, beltR, x, 0.07, kind === 'suv' ? 0.14 : 0.2, gc), BLACK)); // C pillar
    if (kind === 'suv') T.push(paint(strut(cabinEnd + 0.05, beltR, cabinEnd + 0.05, roof, x, 0.07, 0.12), BLACK));
    T.push(paint(strut(ws + 0.05, beltF + 0.012, rear - 0.05, beltR + 0.012, sg * (W / 2 - 0.06), 0.05, 0.03), CHROME)); // belt chrome
    T.push(paint(strut(rf, roof + 0.005, rb, roof + 0.005, x + sg * 0.01, 0.03, 0.03), CHROME));                      // roof chrome
    T.push(paint(box(0.06, 0.1, 0.2, sg * (W / 2 + 0.07), beltF + 0.07, ws + 0.15), BLACK));    // mirror
    T.push(paint(box(0.12, 0.025, 0.04, sg * (W / 2 + 0.02), beltF + 0.04, ws + 0.13), BLACK)); // mirror arm
    for (const hz of [ws + 0.75, cabinEnd - 0.35]) T.push(paint(box(0.03, 0.035, 0.2, sg * (W / 2 + 0.005), beltF - 0.12, hz), CHROME)); // handles
    for (const dz of [ws + 0.04, (ws + cabinEnd) / 2 + 0.05, cabinEnd - 0.01]) T.push(paint(box(0.015, beltF - sill - 0.08, 0.012, sg * (W / 2 + 0.001), (sill + beltF) / 2, dz), DARK)); // door gaps
    T.push(paint(box(0.42, 0.075, 0.06, sg * 0.6, nose - 0.08, -L - 0.035), LENS));   // headlamp
    T.push(paint(box(0.4, 0.018, 0.06, sg * 0.6, nose - 0.03, -L - 0.03), CHROME));       // LED brow
    T.push(paint(box(0.24, 0.05, 0.05, sg * 0.62, sill + 0.13, -L - 0.065), DARK));            // lower intake
    T.push(paint(new THREE.CylinderGeometry(0.045, 0.045, 0.12, 12).rotateX(Math.PI / 2).translate(sg * 0.5, sill + 0.06, L + 0.05), CHROME)); // exhaust
    T.push(paint(box(0.06, 0.05, 0.75, sg * (W / 2 - 0.01), sill + 0.03, (ws + cabinEnd) / 2), CHROME)); // sill strip
  }
  const gw = s.grille;
  T.push(paint(box(gw + 0.08, 0.32, 0.05, 0, sill + 0.3, -L - 0.075), CHROME));          // grille surround
  T.push(paint(box(gw, 0.26, 0.05, 0, sill + 0.3, -L - 0.085), 0x121316));         // grille mesh
  for (let i = 0; i < 7; i++) T.push(paint(box(0.02, 0.26, 0.03, -gw / 2 + 0.04 + (i * (gw - 0.08)) / 6, sill + 0.3, -L - 0.105), CHROME));
  T.push(paint(box(W - 0.5, 0.05, 0.05, 0, sill + 0.03, -L - 0.03), DARK));                 // splitter
  T.push(paint(box(W - 0.24, 0.075, 0.05, 0, deck - 0.12, L + 0.06), TAIL));                 // full-width tail bar
  T.push(paint(box(0.5, 0.11, 0.03, 0, deck - 0.32, L + 0.075), 0xe9e9e9));                   // plate
  const trim = mergeGeometries(T);

  // wheels: tyre, dark barrel, ten-spoke alloy, centre cap
  const W2 = [];
  for (const [wx, wz] of [[-1, axF], [1, axF], [-1, axR], [1, axR]]) {
    const x = wx * (W / 2 - 0.13);
    const out = wx * 0.13;
    W2.push(paint(new THREE.CylinderGeometry(tireR, tireR, 0.26, 24).rotateZ(Math.PI / 2).translate(x, cy, wz), 0x141416));
    W2.push(paint(new THREE.CylinderGeometry(tireR * 0.7, tireR * 0.7, 0.27, 20).rotateZ(Math.PI / 2).translate(x, cy, wz), 0x2a2c30));
    W2.push(paint(new THREE.TorusGeometry(tireR * 0.71, 0.022, 6, 24).rotateY(Math.PI / 2).translate(x + out, cy, wz), 0xc9ced4));
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      W2.push(paint(new THREE.BoxGeometry(0.02, tireR * 0.62, 0.035).translate(0, tireR * 0.33, 0).rotateX(a).translate(x + out, cy, wz), 0xc9ced4));
    }
    W2.push(paint(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 12).rotateZ(Math.PI / 2).translate(x + out * 1.05, cy, wz), 0x2b2b2b));
  }
  const wheels = mergeGeometries(W2);

  // cabin: carpet, seats, dashboard with wood and screen, wheel, console, headliner, door cards
  const C = [];
  const LEATHER = kind === 'suv' ? 0x2b2522 : 0xb8916a, WOOD = 0x5e3519, DASH = 0x23201e, CARPET = 0x1d1b1a, HEAD = 0xd8d0c2;
  const cushion = sill + 0.18, fz = ws + 1.1, rz = cabinEnd - 0.4;
  C.push(paint(box(W - 0.16, 0.04, cabinEnd - ws - 0.04, 0, sill + 0.05, (ws + cabinEnd) / 2), CARPET));
  for (const sx of [-0.4, 0.4]) {
    C.push(paint(box(0.5, 0.14, 0.5, sx, cushion - 0.07, fz), LEATHER));
    C.push(paint(box(0.5, 0.62, 0.11, sx, 0, 0).rotateX(0.2).translate(0, cushion + 0.3, fz + 0.3), LEATHER));
    C.push(paint(box(0.28, 0.17, 0.09, sx, cushion + 0.7, fz + 0.38), LEATHER));
    C.push(paint(box(0.46, 0.18, 0.4, sx, sill + 0.13, fz - 0.02), DASH));            // seat base
  }
  C.push(paint(box(W - 0.36, 0.14, 0.48, 0, cushion - 0.07, rz), LEATHER));
  C.push(paint(box(W - 0.36, 0.6, 0.12, 0, 0, 0).rotateX(0.18).translate(0, cushion + 0.29, rz + 0.3), LEATHER));
  for (const sx of [-0.45, 0.45]) C.push(paint(box(0.26, 0.15, 0.09, sx, cushion + 0.66, rz + 0.37), LEATHER));
  C.push(paint(box(W - 0.2, 0.26, 0.3, 0, beltF - 0.14, ws + 0.16), DASH));                // dashboard
  C.push(paint(box(W - 0.24, 0.045, 0.02, 0, beltF - 0.17, ws + 0.315), WOOD));             // wood strip
  C.push(paint(box(0.62, 0.17, 0.02, 0.12, beltF + 0.02, ws + 0.29).rotateX(0), 0x0d1b2a));   // wide screen
  C.push(paint(box(0.56, 0.12, 0.012, 0.12, beltF + 0.02, ws + 0.301), 0x2f6f9f));
  C.push(paint(box(0.24, 0.3, cabinEnd - ws - 1.2, 0, sill + 0.2, ws + 0.3 + (cabinEnd - ws - 1.2) / 2), DASH)); // console
  C.push(paint(box(0.2, 0.015, 0.45, 0, sill + 0.355, ws + 0.62), WOOD));
  C.push(paint(new THREE.TorusGeometry(0.18, 0.024, 8, 24).rotateX(-0.42).translate(-0.4, beltF - 0.07, ws + 0.6), 0x1a1715)); // wheel
  C.push(paint(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 12).rotateX(Math.PI / 2 - 0.42).translate(-0.4, beltF - 0.07, ws + 0.6), 0x8a8f96));
  C.push(paint(new THREE.CylinderGeometry(0.035, 0.035, 0.3, 8).rotateX(Math.PI / 2 - 0.42).translate(-0.4, beltF - 0.12, ws + 0.45), DASH));
  C.push(upNormals(paint(box(W - 0.3, 0.02, rb - rf - 0.1, 0, roof - 0.08, (rf + rb) / 2), HEAD)));    // headliner
  for (const sg of [-1, 1]) {
    C.push(paint(box(0.03, beltF - sill - 0.12, cabinEnd - ws - 0.1, sg * (W / 2 - 0.1), (sill + beltF) / 2, (ws + cabinEnd) / 2), DASH));
    C.push(paint(box(0.035, 0.045, cabinEnd - ws - 0.2, sg * (W / 2 - 0.115), beltF - 0.16, (ws + cabinEnd) / 2), WOOD));
    C.push(paint(box(0.09, 0.05, 0.5, sg * (W / 2 - 0.15), cushion + 0.16, fz), LEATHER)); // armrest
  }
  if (kind === 'suv') C.push(paint(box(W - 0.2, 0.03, rear - cabinEnd, 0, beltR - 0.02, (cabinEnd + rear) / 2), CARPET)); // cargo cover
  if (withDriver) {
    const scale = kind === 'suv' ? 0.95 : 0.88;
    C.push(seatedFigureGeometry({ shirt: 0x3d4552, pants: 0x22252c, skin: 0xb98a66, hair: 0x231a14 }, scale, 'wheel').translate(-0.4, cushion + 0.02, fz + 0.05));
  }
  const cabin = mergeGeometries(C.map((g) => { const x = g.index ? g.toNonIndexed() : g; if (!x.attributes.uv) x.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(x.attributes.position.count * 2), 2)); return x; }));

  // night lights: headlamps white, tail bar red
  const lights = mergeGeometries([
    paint(box(0.4, 0.065, 0.02, -0.6, nose - 0.08, -L - 0.07), 0xfff6dc), paint(box(0.4, 0.065, 0.02, 0.6, nose - 0.08, -L - 0.07), 0xfff6dc),
    paint(box(W - 0.26, 0.065, 0.02, 0, deck - 0.12, L + 0.09), 0xff2020),
  ]);
  const geos = { body, trim, glass, cabin, wheels, lights };
  for (const g of Object.values(geos)) g.userData.shared = true;
  carCache[key] = geos;
  return geos;
}

/** Shared car materials (paint is per-instance or per-model colour). */
export function carMaterials(color = 0xffffff) {
  return {
    body: new THREE.MeshPhongMaterial({ color, shininess: 70, specular: 0x555555 }),
    trim: new THREE.MeshPhongMaterial({ color: 0xffffff, vertexColors: true, shininess: 60, specular: 0x444444 }),
    glass: new THREE.MeshPhongMaterial({ color: 0x1e2c3a, transparent: true, opacity: 0.55, shininess: 100, specular: 0x888888, depthWrite: false }),
    cabin: new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true }),
    wheels: new THREE.MeshPhongMaterial({ color: 0xffffff, vertexColors: true, shininess: 40, specular: 0x333333 }),
    lights: new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }),
  };
}
export const CAR_PARTS = ['body', 'trim', 'glass', 'cabin', 'wheels', 'lights'];

export function makeCarModel(color = 0xa30d14, kind = 'sedan', withDriver = false) {
  const g = new THREE.Group();
  const geo = carGeometries(kind, withDriver), mat = carMaterials(color);
  for (const k of CAR_PARTS) {
    const m = new THREE.Mesh(geo[k], mat[k]);
    m.castShadow = k === 'body' || k === 'wheels' || k === 'trim';
    m.receiveShadow = k === 'cabin';
    if (k === 'glass') m.renderOrder = 2;
    g.add(m);
    if (k === 'lights') g.userData.lights = m;
  }
  g.userData.layout = carLayout(kind);
  return g;
}

// ---- Wolfline bus ------------------------------------------------------------------------------------

const BUS = { L: 6.1, W: 2.55, floor: 0.62, win0: 1.3, win1: 2.75, roof: 3.15, doorF: [-5.55, -4.45], doorM: [0.2, 1.4] };

/** Seats: [x, z] hip points (model space) for forward-facing rows on both sides. */
function busSeats() {
  const out = [];
  for (let z = -3.4; z <= 4.4; z += 0.92) {
    for (const x of [-0.95, -0.48, 0.48, 0.95]) {
      if (x > 0 && z > BUS.doorM[0] - 0.6 && z < BUS.doorM[1] + 0.3) continue; // middle door area
      out.push([x, z]);
    }
  }
  return out;
}

const PASSENGER = [
  { shirt: 0xcc0000, pants: 0x2a3550, skin: 0xe0b08a, hair: 0x2b1d14 }, { shirt: 0x2f5d8a, pants: 0x3a3a3a, skin: 0x8d5a3c, hair: 0x111111 },
  { shirt: 0xf2f2f2, pants: 0x1f2a44, skin: 0xc58c64, hair: 0x5a3a22 }, { shirt: 0x3f6b3a, pants: 0x6b5a45, skin: 0xf0c8a6, hair: 0xb98a4a },
  { shirt: 0x6b2b6b, pants: 0x222222, skin: 0x6e4630, hair: 0x101010 }, { shirt: 0xd9b44a, pants: 0x34405a, skin: 0xd9a07a, hair: 0x3b2516 },
];

export function makeBusModel(n) {
  const g = new THREE.Group();
  const { L, W, floor, win0, win1, roof } = BUS;
  const RED = 0xcc0000, WHITE = 0xf4f1ec, BLACK = 0x15171a, GREY = 0x9aa1a8;
  const B = [];
  const hw = W / 2;
  // lower body sides (door gaps on the right), skirt, front and rear faces, roof
  const cut = (spans, [c0, c1]) => spans.flatMap(([a, b]) => (c1 <= a || c0 >= b ? [[a, b]] : [[a, c0], [c1, b]].filter(([u, v]) => v - u > 0.02)));
  const WHEELS = [[-4.62, -3.18], [2.98, 4.42]];
  for (const sg of [-1, 1]) {
    let spans = [[-L + 0.15, L - 0.15]];
    if (sg > 0) spans = cut(cut(spans, BUS.doorF), BUS.doorM);
    let low = spans;
    for (const w of WHEELS) low = cut(low, w);
    for (const [a, b] of low) {
      B.push(paint(box(0.08, 1.05 - 0.28, b - a, sg * (hw - 0.04), (1.05 + 0.28) / 2, (a + b) / 2), RED));
      B.push(paint(box(0.1, 0.16, b - a, sg * (hw - 0.03), 0.34, (a + b) / 2), 0x2a2c30));                // rubbing strip
    }
    for (const [a, b] of spans) {
      B.push(paint(box(0.08, win0 - 1.05, b - a, sg * (hw - 0.04), (win0 + 1.05) / 2, (a + b) / 2), RED));
      B.push(paint(box(0.085, 0.12, b - a, sg * (hw - 0.04), 0.98, (a + b) / 2), WHITE));      // white stripe
      B.push(paint(box(0.06, win0 - floor - 0.05, b - a, sg * (hw - 0.12), (win0 + floor) / 2, (a + b) / 2), 0x6d7177)); // inner panel
    }
    for (const [a, b] of WHEELS) B.push(paint(box(0.12, 0.06, b - a + 0.1, sg * (hw - 0.03), 1.06, (a + b) / 2), 0x2a2c30)); // arch lip
    B.push(paint(box(0.08, roof - win1, 2 * L - 0.3, sg * (hw - 0.04), (roof + win1) / 2, 0), WHITE));  // above windows
    for (let z = -L + 0.3; z <= L - 0.2; z += 1.45) {                                                       // window posts
      if (sg > 0 && ((z > BUS.doorF[0] - 0.1 && z < BUS.doorF[1] + 0.1) || (z > BUS.doorM[0] - 0.1 && z < BUS.doorM[1] + 0.1))) continue;
      B.push(paint(box(0.09, win1 - win0, 0.1, sg * (hw - 0.04), (win0 + win1) / 2, z), BLACK));
    }
    // door frames
    if (sg > 0) for (const [a, b] of [BUS.doorF, BUS.doorM]) {
      for (const z of [a, b]) B.push(paint(box(0.1, win1 - 0.35, 0.08, hw - 0.04, (win1 + 0.35) / 2, z), BLACK));
      B.push(paint(box(0.04, win1 - 0.4, 0.03, hw - 0.02, (win1 + 0.4) / 2, (a + b) / 2), BLACK)); // leaf split
    }
  }
  B.push(paint(box(W, win0 - 0.32, 0.14, 0, (win0 + 0.32) / 2, -L + 0.07), RED));             // front lower
  B.push(paint(box(W, 0.14, 0.15, 0, 0.98, -L + 0.06), WHITE));
  B.push(paint(box(W, roof - win1 + 0.05, 0.14, 0, (roof + win1) / 2, -L + 0.07), BLACK));     // sign band
  B.push(paint(box(W, roof - 0.32, 0.5, 0, (roof + 0.32) / 2, L - 0.25), RED));                // rear engine bay
  B.push(paint(box(W - 0.2, 0.7, 0.04, 0, 2.3, L + 0.005), BLACK));                           // rear window (dark)
  B.push(paint(box(W + 0.01, 0.12, 0.52, 0, 0.98, L - 0.25), WHITE));
  B.push(paint(box(W - 0.06, 0.1, 2 * L - 0.1, 0, roof + 0.04, 0), WHITE));                   // roof
  B.push(paint(box(1.6, 0.32, 2.6, 0, roof + 0.25, 1.2), 0xe2e0dc));                           // roof AC pod
  B.push(paint(box(W - 0.1, 0.12, 2 * L - 0.2, 0, floor - 0.06, 0), 0x3b3f45));                 // floor
  for (const z of [-L, L]) B.push(paint(box(W + 0.04, 0.3, 0.16, 0, 0.4, z), 0x2a2c30));        // bumpers
  for (const sg of [-1, 1]) B.push(paint(box(0.3, 0.18, 0.06, sg * 0.85, 0.75, -L - 0.01), 0xdfe8ee)); // headlamps
  for (const sg of [-1, 1]) B.push(paint(box(0.22, 0.35, 0.06, sg * 1.0, 1.0, L + 0.01), 0x7a0c10));   // tail lamps
  // wheels
  for (const [x, z] of [[-1, -3.9], [1, -3.9], [-1, 3.7], [1, 3.7]]) {
    B.push(paint(new THREE.CylinderGeometry(0.5, 0.5, 0.3, 22).rotateZ(Math.PI / 2).translate(x * 1.1, 0.5, z), 0x141416));
    B.push(paint(new THREE.CylinderGeometry(0.3, 0.3, 0.31, 16).rotateZ(Math.PI / 2).translate(x * 1.1, 0.5, z), GREY));
    B.push(paint(box(0.5, 0.34, 1.3, x * 0.95, floor + 0.17, z), 0x55595f));                   // wheel housing inside
  }
  // interior: seats, grab poles, ceiling, driver's cab
  const seats = busSeats();
  const SEAT = 0x1f3a66, POLE = 0xf2c200;
  for (const [x, z] of seats) {
    B.push(paint(box(0.44, 0.12, 0.44, x, floor + 0.4, z), SEAT));
    B.push(paint(box(0.44, 0.58, 0.08, x, 0, 0).rotateX(0.12).translate(0, floor + 0.75, z + 0.27), SEAT));
    B.push(paint(box(0.08, 0.36, 0.3, x, floor + 0.17, z), 0x2b2e33));
  }
  for (let z = -3.4; z <= 4.4; z += 1.84) for (const x of [-0.25, 0.25]) B.push(paint(new THREE.CylinderGeometry(0.025, 0.025, roof - floor - 0.1, 8).translate(x, (roof + floor) / 2, z + 0.5), POLE));
  for (const x of [-0.4, 0.4]) B.push(paint(new THREE.CylinderGeometry(0.02, 0.02, 2 * L - 1.4, 8).rotateX(Math.PI / 2).translate(x, roof - 0.32, 0), POLE));
  B.push(upNormals(paint(box(W - 0.24, 0.04, 2 * L - 0.4, 0, roof - 0.08, 0), 0xe8e6e0)));                // ceiling
  for (const x of [-0.75, 0.75]) B.push(paint(box(0.12, 0.02, 2 * L - 1.2, x, roof - 0.11, 0), 0xfffbe8)); // light strips
  B.push(paint(box(0.55, 0.12, 0.5, -0.75, floor + 0.42, -4.9), 0x222222));                     // driver seat
  B.push(paint(box(0.55, 0.65, 0.1, -0.75, floor + 0.78, -4.62), 0x222222));
  B.push(paint(box(W - 0.3, 0.45, 0.5, 0, floor + 0.55, -L + 0.45), 0x2b2e33));                // dash
  B.push(paint(new THREE.TorusGeometry(0.24, 0.025, 8, 24).rotateX(-1.0).translate(-0.75, floor + 0.95, -5.35), 0x111111));
  B.push(paint(box(0.1, 0.9, 0.1, -0.15, floor + 0.6, -4.7), 0x8a8f96));                         // fare box
  B.push(seatedFigureGeometry({ shirt: 0x34405a, pants: 0x22252c, skin: 0x8d5a3c, hair: 0x111111 }, 1, 'wheel').translate(-0.75, floor + 0.48, -4.85));
  // passengers on some seats; the player sits at seat index `free`
  const free = seats.findIndex(([x, z]) => x === 0.95 && z > 2);
  seats.forEach(([x, z], i) => {
    if (i === free || ((i * 7 + n * 3) % 5) > 1) return;
    B.push(seatedFigureGeometry(PASSENGER[(i + n) % PASSENGER.length], 0.94, 'lap').translate(x, floor + 0.48, z - 0.02));
  });
  const body = mergeGeometries(B.map((x) => { const y = x.index ? x.toNonIndexed() : x; if (!y.attributes.uv) y.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(y.attributes.position.count * 2), 2)); return y; }));
  const bodyMesh = new THREE.Mesh(body, new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true }));
  bodyMesh.castShadow = true; bodyMesh.receiveShadow = true;
  g.add(bodyMesh);

  // glass: side window bands, door glass, windshield
  const G = [];
  for (const sg of [-1, 1]) G.push(box(0.03, win1 - win0, 2 * L - 0.6, sg * (hw - 0.02), (win0 + win1) / 2, -0.15));
  for (const [a, b] of [BUS.doorF, BUS.doorM]) G.push(box(0.03, win0 - 0.4, b - a, hw - 0.02, (win0 + 0.4) / 2, (a + b) / 2));
  G.push(box(W - 0.1, win1 - 1.1, 0.03, 0, (win1 + 1.1) / 2, -L + 0.02).rotateX(0));
  const glass = new THREE.Mesh(mergeGeometries(G.map((x) => x.toNonIndexed())),
    new THREE.MeshPhongMaterial({ color: 0x1d2b36, transparent: true, opacity: 0.32, shininess: 100, specular: 0x888888, depthWrite: false }));
  glass.renderOrder = 2;
  g.add(glass);

  // destination sign
  const c = document.createElement('canvas'); c.width = 512; c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#111'; x.fillRect(0, 0, 512, 64);
  x.fillStyle = '#ffb000'; x.font = 'bold 40px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(`${n}  WOLFLINE`, 256, 34);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 0.26), new THREE.MeshBasicMaterial({ map: tex }));
  sign.position.set(0, (roof + win1) / 2 + 0.02, -L - 0.01); sign.rotation.y = Math.PI;
  g.add(sign);
  // side livery text
  const c2 = document.createElement('canvas'); c2.width = 512; c2.height = 96;
  const y = c2.getContext('2d');
  y.fillStyle = '#ffffff'; y.font = 'italic bold 72px sans-serif'; y.textBaseline = 'middle'; y.fillText('Wolfline', 10, 50);
  const tex2 = new THREE.CanvasTexture(c2); tex2.colorSpace = THREE.SRGBColorSpace;
  const lm = new THREE.MeshBasicMaterial({ map: tex2, transparent: true });
  for (const sg of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.45), lm);
    p.position.set(sg * (hw + 0.002), 0.68, 2.6); p.rotation.y = sg * Math.PI / 2;
    g.add(p);
  }
  const lights = new THREE.Mesh(mergeGeometries([
    paint(box(0.3, 0.18, 0.02, -0.85, 0.75, -L - 0.05), 0xfff6dc), paint(box(0.3, 0.18, 0.02, 0.85, 0.75, -L - 0.05), 0xfff6dc),
    paint(box(0.22, 0.35, 0.02, -1.0, 1.0, L + 0.05), 0xff2020), paint(box(0.22, 0.35, 0.02, 1.0, 1.0, L + 0.05), 0xff2020),
    paint(box(0.12, 0.01, 2 * L - 1.2, -0.75, roof - 0.125, 0), 0xfffbe8), paint(box(0.12, 0.01, 2 * L - 1.2, 0.75, roof - 0.125, 0), 0xfffbe8),
  ]), new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }));
  g.add(lights);
  g.userData.lights = lights;
  const [sx, sz] = seats[free];
  g.userData.layout = {
    seat: new THREE.Vector3(sx, floor + 0.48, sz - 0.02), scale: 0.94,
    cams: {
      seat: new THREE.Vector3(sx, floor + 0.48 + 0.7 * 0.94, sz - 0.05),
      aisle: new THREE.Vector3(0, 2.2, L - 0.9),
      front: new THREE.Vector3(0.45, 2.15, -4.3),
    },
  };
  return g;
}
