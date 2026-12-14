// Builds the stylized campus from campus.json: ground, areas, roads, buildings, trees,
// the Belltower and landmark markers, plus the 2D collision/lookup grids the game uses.
// World axes: x = east (m), y = up, z = -north.
import * as THREE from 'three';

const CHUNK = 256;            // metres per draw chunk (lets the GPU skip what is off screen)
const GRID = 16;              // metres per collision/lookup cell

export const LAYER_Y = { ground: -0.32, woods: -0.27, dirt: -0.25, grass: -0.24, pitch: -0.2, track: -0.2,
  parking: -0.17, plaza: -0.16, water: -0.14, pool: -0.13, stream: -0.12, path: -0.08, steps: -0.08, rail: -0.04, road: -0.02, marking: 0.0 };

const AREA_COLOR = {
  woods: 0x4f7a3a, dirt: 0xb59a74, grass: 0x7fae4f, pitch: 0x5fa845, track: 0xb5553e,
  parking: 0x8d8f94, plaza: 0xc98b6c, water: 0x3f8fc4, pool: 0x5cc4e0,
};
const ROAD_COLOR = { road: 0x4a4d55, path: 0xe2d7c1, steps: 0xd0c4ad, rail: 0x6b5a4a, stream: 0x4b97c9 };
const STYLE = {
  brick: [0xa8432f, 0x9c3a28, 0xb24f36, 0x94402f, 0xb85a3e, 0xa04a3a],
  house: [0xe8dcc4, 0xd9c9a8, 0xcfd6dd, 0xe6d3b3, 0xc9bda3],
  shop: [0xe0c9a0, 0xc5d1d8, 0xd8b38c, 0xbfc9b4, 0xe6dfd2, 0xcf9f7f],
  concrete: [0xa6a6a2, 0x9c9d9a, 0xb2b0aa],
  roof: [0x8a8a8a],
};
const ROOF_TINT = { brick: 0x8e8983, house: 0x6f6a66, shop: 0x938e87, concrete: 0xa3a39f, roof: 0x8a8a8a };

// ---------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------
function ringPoints(flat) {
  const pts = [];
  for (let i = 0; i < flat.length; i += 2) pts.push(new THREE.Vector2(flat[i], flat[i + 1]));
  return pts;
}
function area2(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j].x * pts[i].y - pts[i].x * pts[j].y);
  return a / 2;
}
export function pointInRing(x, y, flat) {
  let inside = false;
  for (let i = 0, j = flat.length - 2; i < flat.length; j = i, i += 2) {
    const xi = flat[i], yi = flat[i + 1], xj = flat[j], yj = flat[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function hash(n) { // deterministic 0..1
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function chunkKey(x, n) { return `${Math.floor(x / CHUNK)},${Math.floor(n / CHUNK)}`; }

/** Accumulates non-indexed triangles with normal, colour and uv; one per draw chunk. */
class Builder {
  constructor() { this.p = []; this.n = []; this.c = []; this.u = []; }
  tri(a, b, c, normal, color, ua = [0, 0], ub = [0, 0], uc = [0, 0]) {
    // a, b, c are [x, y, z]; make the winding agree with the intended normal.
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * normal[0] + ny * normal[1] + nz * normal[2] < 0) { [b, c] = [c, b]; [ub, uc] = [uc, ub]; }
    this.p.push(...a, ...b, ...c);
    this.n.push(...normal, ...normal, ...normal);
    this.c.push(color.r, color.g, color.b, color.r, color.g, color.b, color.r, color.g, color.b);
    this.u.push(...ua, ...ub, ...uc);
  }
  get empty() { return this.p.length === 0; }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.computeBoundingSphere();
    return g;
  }
}
class Chunks {
  constructor() { this.map = new Map(); }
  get(x, n) {
    const k = chunkKey(x, n);
    let b = this.map.get(k);
    if (!b) { b = new Builder(); this.map.set(k, b); }
    return b;
  }
}

/** Uniform grid over the map for collision and "what is here" lookups. */
export class Grid {
  constructor(bounds, cell = GRID) {
    this.cell = cell; this.x0 = bounds[0]; this.y0 = bounds[1];
    this.w = Math.ceil((bounds[2] - bounds[0]) / cell) + 1;
    this.h = Math.ceil((bounds[3] - bounds[1]) / cell) + 1;
    this.cells = new Map();
  }
  key(ix, iy) { return iy * this.w + ix; }
  addBox(minx, miny, maxx, maxy, item) {
    const ix0 = Math.max(0, Math.floor((minx - this.x0) / this.cell)), ix1 = Math.min(this.w - 1, Math.floor((maxx - this.x0) / this.cell));
    const iy0 = Math.max(0, Math.floor((miny - this.y0) / this.cell)), iy1 = Math.min(this.h - 1, Math.floor((maxy - this.y0) / this.cell));
    for (let iy = iy0; iy <= iy1; iy++) for (let ix = ix0; ix <= ix1; ix++) {
      const k = this.key(ix, iy);
      let a = this.cells.get(k);
      if (!a) { a = []; this.cells.set(k, a); }
      a.push(item);
    }
  }
  query(minx, miny, maxx, maxy, out = new Set()) {
    const ix0 = Math.max(0, Math.floor((minx - this.x0) / this.cell)), ix1 = Math.min(this.w - 1, Math.floor((maxx - this.x0) / this.cell));
    const iy0 = Math.max(0, Math.floor((miny - this.y0) / this.cell)), iy1 = Math.min(this.h - 1, Math.floor((maxy - this.y0) / this.cell));
    for (let iy = iy0; iy <= iy1; iy++) for (let ix = ix0; ix <= ix1; ix++) {
      const a = this.cells.get(this.key(ix, iy));
      if (a) for (const it of a) out.add(it);
    }
    return out;
  }
}

// ---------------------------------------------------------------------------------
// Textures: one tiling wall texture (windows) used by every building, with an
// emissive twin so windows glow at night.
// ---------------------------------------------------------------------------------
function makeWallTextures() {
  const S = 64;
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const base = mk(), glow = mk();
  const b = base.getContext('2d'), g = glow.getContext('2d');
  b.fillStyle = '#ffffff'; b.fillRect(0, 0, S, S);
  // subtle brick courses
  b.fillStyle = 'rgba(0,0,0,0.06)';
  for (let y = 0; y < S; y += 8) b.fillRect(0, y, S, 1);
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  // one window per tile, with a pale frame
  b.fillStyle = '#e9e4da'; b.fillRect(14, 12, 36, 34);
  b.fillStyle = '#2f3b48'; b.fillRect(17, 15, 30, 28);
  b.fillStyle = 'rgba(255,255,255,0.18)'; b.fillRect(17, 15, 30, 9);
  b.fillStyle = '#e9e4da'; b.fillRect(31, 15, 2, 28);
  g.fillStyle = '#fff'; g.fillRect(17, 15, 30, 28);
  g.fillStyle = '#000'; g.fillRect(31, 15, 2, 28);
  const tex = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: tex(base, true), emissiveMap: tex(glow, true) };
}

// ---------------------------------------------------------------------------------
// Geometry builders
// ---------------------------------------------------------------------------------
const UP = [0, 1, 0];

function addPolygon(builder, outer, holes, y, color) {
  let contour = ringPoints(outer);
  if (area2(contour) < 0) contour = contour.reverse();
  const holePts = (holes || []).map((h) => { let p = ringPoints(h); if (area2(p) > 0) p = p.reverse(); return p; });
  const faces = THREE.ShapeUtils.triangulateShape(contour, holePts);
  const all = contour.concat(...holePts);
  for (const [i, j, k] of faces) {
    const a = all[i], b = all[j], c = all[k];
    builder.tri([a.x, y, -a.y], [b.x, y, -b.y], [c.x, y, -c.y], UP, color);
  }
}

function addRibbon(builder, flat, width, y, color, roundJoints) {
  const hw = width / 2;
  const n = flat.length / 2;
  for (let i = 0; i < n - 1; i++) {
    const ax = flat[2 * i], ay = flat[2 * i + 1], bx = flat[2 * i + 2], by = flat[2 * i + 3];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    if (len < 0.01) continue;
    const ox = (-dy / len) * hw, oy = (dx / len) * hw;
    const p1 = [ax + ox, y, -(ay + oy)], p2 = [ax - ox, y, -(ay - oy)];
    const p3 = [bx - ox, y, -(by - oy)], p4 = [bx + ox, y, -(by + oy)];
    builder.tri(p1, p2, p3, UP, color);
    builder.tri(p1, p3, p4, UP, color);
  }
  if (roundJoints) {
    const seg = width > 6 ? 10 : 6;
    for (let i = 0; i < n; i++) {
      const cx = flat[2 * i], cy = flat[2 * i + 1];
      for (let s = 0; s < seg; s++) {
        const a0 = (s / seg) * Math.PI * 2, a1 = ((s + 1) / seg) * Math.PI * 2;
        builder.tri([cx, y, -cy], [cx + Math.cos(a0) * hw, y, -(cy + Math.sin(a0) * hw)],
          [cx + Math.cos(a1) * hw, y, -(cy + Math.sin(a1) * hw)], UP, color);
      }
    }
  }
}

function addDashes(builder, flat, y, color, dash = 3, gap = 6, w = 0.18) {
  let carry = 0;
  for (let i = 0; i < flat.length / 2 - 1; i++) {
    const ax = flat[2 * i], ay = flat[2 * i + 1], bx = flat[2 * i + 2], by = flat[2 * i + 3];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 0.01) continue;
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    let t = carry;
    while (t < len) {
      const t1 = Math.min(len, t + dash);
      addRibbon(builder, [ax + ux * t, ay + uy * t, ax + ux * t1, ay + uy * t1], w, y, color, false);
      t += dash + gap;
    }
    carry = t - len;
  }
}

function addBuilding(builder, flat, h, color, roofColor, base = LAYER_Y.ground) {
  let pts = ringPoints(flat);
  if (area2(pts) < 0) pts = pts.reverse();
  const n = pts.length;
  let along = 0;
  const vTop = h / 3.4;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
    if (len < 0.05) continue;
    const normal = [dy / len, 0, dx / len]; // outward for CCW in (x, north) -> (x, -z)
    const u0 = along / 3.0, u1 = (along + len) / 3.0;
    const A = [a.x, base, -a.y], B = [b.x, base, -b.y], C = [b.x, h, -b.y], D = [a.x, h, -a.y];
    builder.tri(A, B, C, normal, color, [u0, 0], [u1, 0], [u1, vTop]);
    builder.tri(A, C, D, normal, color, [u0, 0], [u1, vTop], [u0, vTop]);
    along += len;
  }
  const faces = THREE.ShapeUtils.triangulateShape(pts, []);
  for (const [i, j, k] of faces) {
    const a = pts[i], b = pts[j], c = pts[k];
    builder.tri([a.x, h, -a.y], [b.x, h, -b.y], [c.x, h, -c.y], UP, roofColor, [0.03, 0.03], [0.03, 0.03], [0.03, 0.03]);
  }
}

// ---------------------------------------------------------------------------------
// The Memorial Belltower: a low-poly stand-in at its real footprint.
// ---------------------------------------------------------------------------------
function makeBelltower(footprint) {
  const pts = ringPoints(footprint);
  let cx = 0, cy = 0;
  for (const p of pts) { cx += p.x; cy += p.y; }
  cx /= pts.length; cy /= pts.length;
  let best = 0, angle = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const l = a.distanceTo(b);
    if (l > best) { best = l; angle = Math.atan2(b.y - a.y, b.x - a.x); }
  }
  const stone = new THREE.MeshLambertMaterial({ color: 0xcfc8bb });
  const trim = new THREE.MeshLambertMaterial({ color: 0xb9b0a1 });
  const dark = new THREE.MeshLambertMaterial({ color: 0x2b2d33 });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xcc0000 });
  const g = new THREE.Group();
  const box = (w, h, d, y, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.y = y + h / 2; m.castShadow = m.receiveShadow = true; g.add(m); return m; };
  box(13, 1.2, 13, -0.3, trim);
  box(10.5, 2.5, 10.5, 0.9, stone);
  box(8.4, 22, 8.4, 3.4, stone);
  box(9.2, 0.8, 9.2, 25.4, trim);
  box(8.6, 6.4, 8.6, 26.2, stone);
  // belfry openings on all four sides
  for (let s = 0; s < 4; s++) {
    for (const off of [-2, 2]) {
      const o = new THREE.Mesh(new THREE.BoxGeometry(2.2, 4.4, 0.3), dark);
      const r = (s * Math.PI) / 2;
      o.position.set(Math.cos(r) * 4.32 + Math.sin(r) * off, 27.4 + 2.2, Math.sin(r) * 4.32 - Math.cos(r) * off);
      o.rotation.y = -r + Math.PI / 2;
      g.add(o);
    }
  }
  box(9.4, 0.8, 9.4, 32.6, trim);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(6.2, 7.5, 4, 1), stone);
  spire.rotation.y = Math.PI / 4;
  spire.position.y = 33.4 + 3.75;
  spire.castShadow = true;
  g.add(spire);
  // crown light: shines red at night, like after a Wolfpack win
  const crown = new THREE.Mesh(new THREE.BoxGeometry(8.0, 0.35, 8.0), glowMat);
  crown.position.y = 33.45;
  g.add(crown);
  g.position.set(cx, 0, -cy);
  g.rotation.y = angle;
  g.userData.crown = crown;
  return g;
}

// ---------------------------------------------------------------------------------
// Trees: instanced, scattered in parks and woods and along footpaths.
// ---------------------------------------------------------------------------------
function makeTrees(positions, shadows) {
  const n = positions.length;
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 2.4, 5);
  trunkGeo.translate(0, 1.2, 0);
  const roundGeo = new THREE.IcosahedronGeometry(2.3, 0);
  roundGeo.translate(0, 3.9, 0);
  const pineGeo = new THREE.ConeGeometry(1.9, 5.5, 6);
  pineGeo.translate(0, 4.4, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x6b4a32 }), n);
  const rounds = new THREE.InstancedMesh(roundGeo, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), n);
  const pines = new THREE.InstancedMesh(pineGeo, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const col = new THREE.Color();
  let nr = 0, np = 0;
  positions.forEach(([x, y, kind, seed], i) => {
    const scale = 0.75 + hash(seed) * 0.6;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), hash(seed + 1) * Math.PI * 2);
    s.set(scale, scale * (0.85 + hash(seed + 2) * 0.35), scale);
    p.set(x, LAYER_Y.grass, -y);
    m.compose(p, q, s);
    trunks.setMatrixAt(i, m);
    if (kind === 'pine') {
      pines.setMatrixAt(np, m);
      pines.setColorAt(np++, col.setHSL(0.3 + hash(seed + 3) * 0.05, 0.38, 0.24 + hash(seed + 4) * 0.08));
    } else {
      rounds.setMatrixAt(nr, m);
      rounds.setColorAt(nr++, col.setHSL(0.2 + hash(seed + 3) * 0.1, 0.42, 0.3 + hash(seed + 4) * 0.12));
    }
  });
  rounds.count = nr; pines.count = np;
  for (const mesh of [trunks, rounds, pines]) {
    mesh.castShadow = shadows; mesh.receiveShadow = false;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  const g = new THREE.Group();
  g.add(trunks, rounds, pines);
  return g;
}

// ---------------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------------
export class World {
  constructor(data, scene, opts = {}) {
    this.data = data;
    this.scene = scene;
    this.bounds = data.bounds;
    this.buildingGrid = new Grid(this.bounds);
    this.edgeGrid = new Grid(this.bounds);
    this.roadGrid = new Grid(this.bounds, 24);
    this.areaGrid = new Grid(this.bounds, 48);
    this.walkPaths = [];
    this.group = new THREE.Group();
    scene.add(this.group);
    this.textures = makeWallTextures();
    this.buildingMaterial = new THREE.MeshLambertMaterial({
      vertexColors: true, map: this.textures.map, emissiveMap: this.textures.emissiveMap,
      emissive: new THREE.Color(0xffd890), emissiveIntensity: 0,
    });
    this.groundMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.flatMaterial = (offset) => new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset });
    this.buildGround();
    this.buildAreas();
    this.buildRoads();
    this.buildBuildings();
    this.buildTrees(opts.treeShadows ?? false);
    this.buildLandmarks();
  }

  addChunks(chunks, material, { cast = false, receive = true, name = '' } = {}) {
    for (const [, b] of chunks.map) {
      if (b.empty) continue;
      const mesh = new THREE.Mesh(b.geometry(), material);
      mesh.castShadow = cast; mesh.receiveShadow = receive; mesh.name = name;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
    }
  }

  buildGround() {
    const [x0, y0, x1, y1] = this.bounds;
    const pad = 600;
    const geo = new THREE.PlaneGeometry(x1 - x0 + pad * 2, y1 - y0 + pad * 2);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x92b765 }));
    mesh.position.set((x0 + x1) / 2, LAYER_Y.ground, -(y0 + y1) / 2);
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  buildAreas() {
    const chunks = new Chunks();
    const col = new THREE.Color();
    for (const a of this.data.areas) {
      const color = AREA_COLOR[a.k] ?? AREA_COLOR.grass;
      col.set(color);
      const y = LAYER_Y[a.k] ?? LAYER_Y.grass;
      const c = a.p;
      const b = chunks.get(c[0], c[1]);
      try { addPolygon(b, a.p, a.holes, y, col); } catch (e) { /* skip degenerate */ }
      let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
      for (let i = 0; i < c.length; i += 2) { minx = Math.min(minx, c[i]); maxx = Math.max(maxx, c[i]); miny = Math.min(miny, c[i + 1]); maxy = Math.max(maxy, c[i + 1]); }
      a.box = [minx, miny, maxx, maxy];
      this.areaGrid.addBox(minx, miny, maxx, maxy, a);
    }
    this.addChunks(chunks, this.flatMaterial(-1), { name: 'areas' });
  }

  buildRoads() {
    const paths = new Chunks(), roads = new Chunks(), marks = new Chunks();
    const col = new THREE.Color();
    const white = new THREE.Color(0xf2efe6), yellow = new THREE.Color(0xe8c24a);
    for (const r of this.data.roads) {
      const k = r.k;
      col.set(ROAD_COLOR[k] ?? ROAD_COLOR.road);
      const isRoad = k === 'road' || k === 'rail';
      const target = isRoad ? roads : paths;
      const b = target.get(r.p[0], r.p[1]);
      addRibbon(b, r.p, r.w, LAYER_Y[k] ?? LAYER_Y.road, col, true);
      if (k === 'road' && r.w >= 9) addDashes(marks.get(r.p[0], r.p[1]), r.p, LAYER_Y.marking, r.w >= 11 ? yellow : white);
      if (k === 'rail') addDashes(marks.get(r.p[0], r.p[1]), r.p, LAYER_Y.marking, new THREE.Color(0x3b2f26), 0.25, 0.45, 2.4);
      let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
      for (let i = 0; i < r.p.length; i += 2) { minx = Math.min(minx, r.p[i]); maxx = Math.max(maxx, r.p[i]); miny = Math.min(miny, r.p[i + 1]); maxy = Math.max(maxy, r.p[i + 1]); }
      this.roadGrid.addBox(minx - r.w, miny - r.w, maxx + r.w, maxy + r.w, r);
      if (k === 'path' && r.p.length >= 6) this.walkPaths.push(r);
    }
    this.addChunks(paths, this.flatMaterial(-2), { name: 'paths' });
    this.addChunks(roads, this.flatMaterial(-3), { name: 'roads' });
    this.addChunks(marks, this.flatMaterial(-4), { name: 'markings' });
  }

  buildBuildings() {
    const chunks = new Chunks();
    const col = new THREE.Color(), roof = new THREE.Color();
    this.buildings = [];
    this.data.buildings.forEach((bd, idx) => {
      const p = bd.p;
      let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity, cx = 0, cy = 0;
      for (let i = 0; i < p.length; i += 2) {
        minx = Math.min(minx, p[i]); maxx = Math.max(maxx, p[i]); miny = Math.min(miny, p[i + 1]); maxy = Math.max(maxy, p[i + 1]);
        cx += p[i]; cy += p[i + 1];
      }
      cx /= p.length / 2; cy /= p.length / 2;
      const b = { ...bd, box: [minx, miny, maxx, maxy], cx, cy, idx };
      this.buildings.push(b);
      this.buildingGrid.addBox(minx, miny, maxx, maxy, b);
      for (let i = 0; i < p.length; i += 2) {
        const j = (i + 2) % p.length;
        const e = { ax: p[i], ay: p[i + 1], bx: p[j], by: p[j + 1], h: bd.h, b };
        this.edgeGrid.addBox(Math.min(e.ax, e.bx), Math.min(e.ay, e.by), Math.max(e.ax, e.bx), Math.max(e.ay, e.by), e);
      }
      if (/^memorial bell ?tower$/i.test(bd.n)) { this.belltowerFootprint = p; b.h = 38; return; }
      const palette = STYLE[bd.s] ?? STYLE.brick;
      col.set(palette[Math.floor(hash(idx) * palette.length)]);
      col.offsetHSL(0, 0, (hash(idx + 9) - 0.5) * 0.05);
      roof.set(ROOF_TINT[bd.s] ?? 0x707070).offsetHSL(0, 0, (hash(idx + 5) - 0.5) * 0.08);
      try { addBuilding(chunks.get(cx, cy), p, bd.h, col, roof); } catch (e) { /* skip */ }
    });
    this.addChunks(chunks, this.buildingMaterial, { cast: true, receive: true, name: 'buildings' });
    if (this.belltowerFootprint) {
      this.belltower = makeBelltower(this.belltowerFootprint);
      this.group.add(this.belltower);
    }
  }

  isBlocked(x, y, r = 1.0) {
    for (const b of this.buildingGrid.query(x - r, y - r, x + r, y + r)) {
      if (x >= b.box[0] - r && x <= b.box[2] + r && y >= b.box[1] - r && y <= b.box[3] + r && pointInRing(x, y, b.p)) return true;
    }
    return false;
  }

  nearRoad(x, y, margin = 1.5) {
    for (const r of this.roadGrid.query(x - 8, y - 8, x + 8, y + 8)) {
      if (r.k === 'stream') continue;
      const p = r.p, hw = r.w / 2 + margin;
      for (let i = 0; i < p.length - 2; i += 2) {
        if (distToSeg(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) < hw) return true;
      }
    }
    return false;
  }

  buildTrees(shadows) {
    const out = [];
    let seed = 1;
    const tryAdd = (x, y, kind) => {
      seed++;
      if (this.isBlocked(x, y, 2.5) || this.nearRoad(x, y, 1.2)) return;
      out.push([x, y, kind, seed]);
    };
    for (const a of this.data.areas) {
      const density = a.k === 'woods' ? 1 / 70 : a.k === 'grass' ? 1 / 520 : 0;
      if (!density) continue;
      const [minx, miny, maxx, maxy] = a.box;
      const areaM2 = Math.abs(area2(ringPoints(a.p)));
      const count = Math.min(900, Math.floor(areaM2 * density));
      let tries = 0, placed = 0;
      while (placed < count && tries < count * 4) {
        tries++;
        const x = minx + hash(seed * 3.1 + tries) * (maxx - minx);
        const y = miny + hash(seed * 7.7 + tries * 1.3) * (maxy - miny);
        if (!pointInRing(x, y, a.p)) continue;
        if (a.holes && a.holes.some((h) => pointInRing(x, y, h))) continue;
        tryAdd(x, y, a.k === 'woods' && hash(tries) < 0.45 ? 'pine' : 'round');
        placed++;
      }
    }
    // Street trees along footpaths (campus is leafy).
    for (const r of this.data.roads) {
      if (r.k !== 'path') continue;
      const p = r.p;
      let acc = 0;
      for (let i = 0; i < p.length - 2; i += 2) {
        const ax = p[i], ay = p[i + 1], bx = p[i + 2], by = p[i + 3];
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 0.1) continue;
        const ux = (bx - ax) / len, uy = (by - ay) / len;
        for (let t = (14 - acc) % 14; t < len; t += 14) {
          const side = hash(seed + t) < 0.5 ? -1 : 1;
          if (hash(seed * 1.7 + t) < 0.45) tryAdd(ax + ux * t - uy * 4.2 * side, ay + uy * t + ux * 4.2 * side, 'round');
        }
        acc = (acc + len) % 14;
      }
    }
    this.treeCount = out.length;
    this.trees = makeTrees(out.slice(0, 9000), shadows);
    this.group.add(this.trees);
  }

  setTreeShadows(on) {
    if (this.trees) for (const m of this.trees.children) m.castShadow = on;
  }

  heightAt(x, y) {
    let h = 0;
    for (const b of this.buildingGrid.query(x, y, x, y)) {
      if (x >= b.box[0] && x <= b.box[2] && y >= b.box[1] && y <= b.box[3] && pointInRing(x, y, b.p)) h = Math.max(h, b.h);
    }
    return h;
  }

  buildLandmarks() {
    this.markers = [];
    const diamondGeo = new THREE.OctahedronGeometry(1.1, 0);
    const mat = new THREE.MeshBasicMaterial({ color: 0xcc0000 });
    const beamGeo = new THREE.CylinderGeometry(0.35, 0.35, 1, 6, 1, true);
    beamGeo.translate(0, 0.5, 0);
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0.22, depthWrite: false });
    for (const lm of this.data.landmarks) {
      const top = Math.max(this.heightAt(lm.x, lm.y), 2) + 5;
      const g = new THREE.Group();
      const d = new THREE.Mesh(diamondGeo, mat);
      d.position.y = top;
      d.scale.set(1, 1.6, 1);
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.scale.y = 160;
      beam.position.y = top + 1.5;
      g.add(d, beam);
      g.position.set(lm.x, 0, -lm.y);
      g.userData = { lm, diamond: d, beam, top };
      this.group.add(g);
      this.markers.push(g);
    }
  }

  /** Name of the place at (x, y): building you are in or next to, a named area, a street, or the campus. */
  describe(x, y) {
    let best = null, bestD = 18;
    for (const b of this.buildingGrid.query(x - 18, y - 18, x + 18, y + 18)) {
      if (!b.n) continue;
      if (pointInRing(x, y, b.p)) return b.n;
      const d = distToRing(x, y, b.p);
      if (d < bestD) { bestD = d; best = b.n; }
    }
    if (best) return best;
    for (const a of this.areaGrid.query(x, y, x, y)) {
      if (a.n && pointInRing(x, y, a.p)) return a.n;
    }
    let road = null, roadD = 14;
    for (const r of this.roadGrid.query(x - 14, y - 14, x + 14, y + 14)) {
      if (!r.n || r.k === 'stream') continue;
      for (let i = 0; i < r.p.length - 2; i += 2) {
        const d = distToSeg(x, y, r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]);
        if (d < roadD) { roadD = d; road = r.n; }
      }
    }
    return road || 'NC State University';
  }

  update(t, night, px = 1e9, py = 1e9) {
    this.buildingMaterial.emissiveIntensity = night * 0.85;
    if (this.belltower) this.belltower.userData.crown.visible = night > 0.3;
    for (const m of this.markers) {
      const { diamond, top, lm } = m.userData;
      m.visible = Math.hypot(lm.x - px, lm.y - py) > 40;
      diamond.position.y = top + Math.sin(t * 2 + m.position.x) * 0.35;
      diamond.rotation.y = t * 1.2;
    }
  }

  setBeamsVisible(on) { for (const m of this.markers) m.userData.beam.visible = on; }
}

export function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
function distToRing(x, y, p) {
  let d = Infinity;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    d = Math.min(d, distToSeg(x, y, p[i], p[i + 1], p[j], p[j + 1]));
  }
  return d;
}
