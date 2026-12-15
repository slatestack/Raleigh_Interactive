// Builds the stylized campus from campus.json: ground, areas, roads, buildings, trees,
// the Belltower and landmark markers, plus the 2D collision/lookup grids the game uses.
// World axes: x = east (m), y = up, z = -north.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeAtlas, useAtlas } from './textures.js';
import { addDetailedBuilding, applyKnownFacts, chooseDoor, familyOf } from './buildings.js';
import { brickPaverTexture, herringboneTexture, makeBelltower, makeLamps, makeTunnel, tunnelSite, TUNNEL } from './details.js';
import { Terrain, groundMaterial, groundTexture } from './terrain.js';

const CHUNK = 256;            // metres per draw chunk (lets the GPU skip what is off screen)
const GRID = 16;              // metres per collision/lookup cell

// Heights above the terrain surface (metres) for things draped on it.
// heights above the ground; layers that overlap are kept a few cm apart so they never flicker
export const LAYER_Y = { ground: 0, plaza: 0.05, stream: 0.04, path: 0.06, steps: 0.06, rail: 0.1, road: 0.12, curb: 0.09, marking: 0.15 };
let G = () => 0; // ground height at (x, north); set by the World

const AREA_COLOR = {
  woods: 0x4f7a3a, dirt: 0xb59a74, grass: 0x7fae4f, pitch: 0x5fa845, track: 0xb5553e,
  parking: 0x8d8f94, plaza: 0xc98b6c, water: 0x3f8fc4, pool: 0x5cc4e0,
};
const CURB = new THREE.Color(0xc9c6bd);
const ROAD_COLOR = { road: 0x4a4d55, path: 0xe2d7c1, steps: 0xd0c4ad, rail: 0x6b5a4a, stream: 0x4b97c9 };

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
const ZERO2 = [0, 0];
class Builder {
  constructor() { this.p = []; this.n = []; this.c = []; this.u = []; this.t = []; this.yOff = 0; }
  tri(a, b, c, normal, color, ua = [0, 0], ub = [0, 0], uc = [0, 0], tile = ZERO2) {
    if (this.yOff) { a = [a[0], a[1] + this.yOff, a[2]]; b = [b[0], b[1] + this.yOff, b[2]]; c = [c[0], c[1] + this.yOff, c[2]]; }
    // a, b, c are [x, y, z]; make the winding agree with the intended normal.
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * normal[0] + ny * normal[1] + nz * normal[2] < 0) { [b, c] = [c, b]; [ub, uc] = [uc, ub]; }
    this.p.push(...a, ...b, ...c);
    this.n.push(...normal, ...normal, ...normal);
    this.c.push(color.r, color.g, color.b, color.r, color.g, color.b, color.r, color.g, color.b);
    this.u.push(...ua, ...ub, ...uc);
    this.t.push(tile[0], tile[1], tile[0], tile[1], tile[0], tile[1]);
  }
  get empty() { return this.p.length === 0; }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('tile', new THREE.Float32BufferAttribute(this.t, 2));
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
// Geometry builders
// ---------------------------------------------------------------------------------
const UP = [0, 1, 0];

function addPolygon(builder, outer, holes, y, color, uvScale = 0) {
  let contour = ringPoints(outer);
  if (area2(contour) < 0) contour = contour.reverse();
  const holePts = (holes || []).map((h) => { let p = ringPoints(h); if (area2(p) > 0) p = p.reverse(); return p; });
  const faces = THREE.ShapeUtils.triangulateShape(contour, holePts);
  const all = contour.concat(...holePts);
  for (const [i, j, k] of faces) {
    const a = all[i], b = all[j], c = all[k];
    if (uvScale) builder.tri([a.x, y, -a.y], [b.x, y, -b.y], [c.x, y, -c.y], UP, color, [a.x * uvScale, a.y * uvScale], [b.x * uvScale, b.y * uvScale], [c.x * uvScale, c.y * uvScale]);
    else builder.tri([a.x, y, -a.y], [b.x, y, -b.y], [c.x, y, -c.y], UP, color);
  }
}

/** A strip of `width` along a polyline, draped over the ground (hf) `off` metres above it. */
function addRibbon(builder, flat, width, off, color, roundJoints, hf = G) {
  const hw = width / 2;
  // subdivide so the strip follows the terrain (every ~6 m)
  const pts = [flat[0], flat[1]];
  for (let i = 2; i < flat.length; i += 2) {
    const ax = flat[i - 2], ay = flat[i - 1], bx = flat[i], by = flat[i + 1];
    const k = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 6));
    for (let s = 1; s <= k; s++) pts.push(ax + ((bx - ax) * s) / k, ay + ((by - ay) * s) / k);
  }
  const n = pts.length / 2;
  let along = 0;
  const y = (x, yy) => hf(x, yy) + off;
  for (let i = 0; i < n - 1; i++) {
    const ax = pts[2 * i], ay = pts[2 * i + 1], bx = pts[2 * i + 2], by = pts[2 * i + 3];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
    if (len < 0.01) continue;
    const ox = (-dy / len) * hw, oy = (dx / len) * hw;
    const p1 = [ax + ox, y(ax + ox, ay + oy), -(ay + oy)], p2 = [ax - ox, y(ax - ox, ay - oy), -(ay - oy)];
    const p3 = [bx - ox, y(bx - ox, by - oy), -(by - oy)], p4 = [bx + ox, y(bx + ox, by + oy), -(by + oy)];
    const u0 = along, u1 = along + len;
    builder.tri(p1, p2, p3, UP, color, [u0, width], [u0, 0], [u1, 0]);
    builder.tri(p1, p3, p4, UP, color, [u0, width], [u1, 0], [u1, width]);
    along = u1;
  }
  if (roundJoints) {
    const seg = width > 6 ? 10 : 6;
    let u = 0;
    for (let i = 0; i < flat.length; i += 2) {
      const cx = flat[i], cy = flat[i + 1];
      if (i > 0) u += Math.hypot(cx - flat[i - 2], cy - flat[i - 1]);
      const yc = y(cx, cy);
      for (let s = 0; s < seg; s++) {
        const a0 = (s / seg) * Math.PI * 2, a1 = ((s + 1) / seg) * Math.PI * 2;
        const x0 = cx + Math.cos(a0) * hw, y0 = cy + Math.sin(a0) * hw, x1 = cx + Math.cos(a1) * hw, y1 = cy + Math.sin(a1) * hw;
        builder.tri([cx, yc, -cy], [x0, y(x0, y0), -y0], [x1, y(x1, y1), -y1], UP, color,
          [u, hw], [u + Math.cos(a0) * hw, hw + Math.sin(a0) * hw], [u + Math.cos(a1) * hw, hw + Math.sin(a1) * hw]);
      }
    }
  }
}

/** A polygon draped over the ground: clipped into 4 m cells so it follows the slopes. */
function drapePolygon(builder, ring, off, color, uvScale) {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  const poly = [];
  for (let i = 0; i < ring.length; i += 2) { poly.push([ring[i], ring[i + 1]]); minx = Math.min(minx, ring[i]); maxx = Math.max(maxx, ring[i]); miny = Math.min(miny, ring[i + 1]); maxy = Math.max(maxy, ring[i + 1]); }
  const C = 4;
  for (let cy = Math.floor(miny / C) * C; cy < maxy; cy += C) {
    for (let cx = Math.floor(minx / C) * C; cx < maxx; cx += C) {
      let part = poly;
      for (const [ax, ay, keep] of [[0, cx, (p) => p[0] >= cx], [0, cx + C, (p) => p[0] <= cx + C], [1, cy, (p) => p[1] >= cy], [1, cy + C, (p) => p[1] <= cy + C]]) {
        const out = [];
        for (let i = 0; i < part.length; i++) {
          const P = part[i], Q = part[(i + 1) % part.length];
          const pin = keep(P), qin = keep(Q);
          if (pin) out.push(P);
          if (pin !== qin) { const t = (ay - P[ax]) / (Q[ax] - P[ax]); out.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]); }
        }
        part = out;
        if (part.length < 3) break;
      }
      if (part.length < 3) continue;
      const v2 = part.map((p) => new THREE.Vector2(p[0], p[1]));
      let faces;
      try { faces = THREE.ShapeUtils.triangulateShape(v2, []); } catch (e) { continue; }
      for (const [i, j, k] of faces) {
        const A = v2[i], B = v2[j], Cc = v2[k];
        builder.tri([A.x, G(A.x, A.y) + off, -A.y], [B.x, G(B.x, B.y) + off, -B.y], [Cc.x, G(Cc.x, Cc.y) + off, -Cc.y], UP, color,
          [A.x * uvScale, A.y * uvScale], [B.x * uvScale, B.y * uvScale], [Cc.x * uvScale, Cc.y * uvScale]);
      }
    }
  }
}

function addDashes(builder, flat, y, color, dash = 3, gap = 6, w = 0.18, hf = G) {
  let carry = 0;
  for (let i = 0; i < flat.length / 2 - 1; i++) {
    const ax = flat[2 * i], ay = flat[2 * i + 1], bx = flat[2 * i + 2], by = flat[2 * i + 3];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 0.01) continue;
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    let t = carry;
    while (t < len) {
      const t1 = Math.min(len, t + dash);
      addRibbon(builder, [ax + ux * t, ay + uy * t, ax + ux * t1, ay + uy * t1], w, y, color, false, hf);
      t += dash + gap;
    }
    carry = t - len;
  }
}

// ---------------------------------------------------------------------------------
// Trees: instanced, scattered in parks and woods and along footpaths.
// ---------------------------------------------------------------------------------
function treeGeometries(low) {
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.26, 2.6, low ? 5 : 8);
  trunkGeo.translate(0, 1.3, 0);
  const det = low ? 0 : 1, cs = low ? 6 : 10;
  // leafy crown: a few overlapping soft blobs, smooth-shaded
  // weld each lobe's vertices so normals are shared: soft, round shading at the same triangle count
  const blob = (r, x, y, z) => { const g = mergeVertices(new THREE.IcosahedronGeometry(r, det).deleteAttribute('uv').deleteAttribute('normal')); g.computeVertexNormals(); return g.translate(x, y, z); };
  const roundGeo = mergeGeometries([blob(2.0, 0, 4.1, 0), blob(1.45, 1.0, 3.6, 0.3), blob(1.4, -0.9, 3.7, -0.35)]);
  // pine: three stacked cones
  const pineGeo = mergeGeometries([
    new THREE.ConeGeometry(1.9, 2.8, cs).translate(0, 3.0, 0),
    new THREE.ConeGeometry(1.5, 2.5, cs).translate(0, 4.4, 0),
    new THREE.ConeGeometry(1.05, 2.2, cs).translate(0, 5.7, 0),
  ]);
  for (const g of [trunkGeo, roundGeo, pineGeo]) g.userData.shared = true;
  return { trunkGeo, roundGeo, pineGeo };
}

const treeGeoCache = {};
function makeTrees(positions, shadows, low = false) {
  const n = positions.length;
  const cache = treeGeoCache[low ? 'lo' : 'hi'] || (treeGeoCache[low ? 'lo' : 'hi'] = treeGeometries(low));
  const { trunkGeo, roundGeo, pineGeo } = cache;
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x6b4a32 }), n);
  const rounds = new THREE.InstancedMesh(roundGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), n);
  const pines = new THREE.InstancedMesh(pineGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const col = new THREE.Color();
  let nr = 0, np = 0;
  positions.forEach(([x, y, kind, seed], i) => {
    const scale = 0.75 + hash(seed) * 0.6;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), hash(seed + 1) * Math.PI * 2);
    s.set(scale, scale * (0.85 + hash(seed + 2) * 0.35), scale);
    p.set(x, G(x, y) - 0.1, -y);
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
    mesh.computeBoundingSphere();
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
    // real ground; the railroad rises onto an embankment over the Free Expression Tunnel
    this.terrain = new Terrain(data.terrain);
    const tPath = data.roads.find((r) => r.n === 'Free Expression Tunnel');
    const rails = data.roads.filter((r) => r.k === 'rail');
    if (tPath && rails.length) {
      const site = tunnelSite(tPath, rails);
      site.floor = this.terrain.raw(site.x, site.y);
      this.terrain.embank(site.rail, site, site.floor, TUNNEL.top + 0.45);
      this.terrain.tunnelBox = { x: site.x, y: site.y, ux: site.ux, uy: site.uy, halfL: TUNNEL.L / 2, halfW: TUNNEL.half, floor: site.floor };
      this.tunnelSite = site;
    }
    this.ground = (x, y) => this.terrain.ground(x, y);
    this.roadGround = (x, y) => this.terrain.natural(x, y);
    G = this.ground;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.textures = makeAtlas();
    this.buildingMaterial = useAtlas(new THREE.MeshLambertMaterial({
      vertexColors: true, map: this.textures.map, emissiveMap: this.textures.emissiveMap,
      emissive: new THREE.Color(0xffd890), emissiveIntensity: 0,
    }));
    this.groundMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.flatMaterial = (offset) => new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset });
    this.buildGround();
    this.buildAreas();
    this.buildRoads();
    this.buildBuildings();
    this.treeLimit = opts.treeLimit ?? 6000;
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
    const rect = { x0: x0 - 100, y0: y0 - 100, w: x1 - x0 + 200, h: y1 - y0 + 200 };
    const mat = groundMaterial(groundTexture(this.data, rect), rect);
    if (this.terrain.flat) {
      const geo = new THREE.PlaneGeometry(rect.w + 1200, rect.h + 1200).rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x6f9e48 }));
      mesh.position.set((x0 + x1) / 2, 0, -(y0 + y1) / 2);
      mesh.receiveShadow = true;
      this.group.add(mesh);
      return;
    }
    this.group.add(this.terrain.mesh(mat, rect));
  }

  buildAreas() {
    // Grass, woods, fields and water are painted into the ground texture; brick plazas
    // (such as the Brickyard) are draped over the terrain as their own paved surface.
    const plazas = new Chunks();
    const white = new THREE.Color(0xffffff);
    for (const a of this.data.areas) {
      const c = a.p;
      if (a.k === 'plaza') drapePolygon(plazas.get(c[0], c[1]), a.p, LAYER_Y.plaza, white, 0.7);
      let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
      for (let i = 0; i < c.length; i += 2) { minx = Math.min(minx, c[i]); maxx = Math.max(maxx, c[i]); miny = Math.min(miny, c[i + 1]); maxy = Math.max(maxy, c[i + 1]); }
      a.box = [minx, miny, maxx, maxy];
      this.areaGrid.addBox(minx, miny, maxx, maxy, a);
    }
    const herring = new THREE.MeshLambertMaterial({ vertexColors: true, map: herringboneTexture(), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.addChunks(plazas, herring, { name: 'plazas' });
  }

  buildRoads() {
    const paths = new Chunks(), roads = new Chunks(), marks = new Chunks(), brickPaths = new Chunks();
    const col = new THREE.Color();
    const white = new THREE.Color(0xf2efe6), yellow = new THREE.Color(0xe8c24a);
    for (const r of this.data.roads) {
      const k = r.k;
      col.set(ROAD_COLOR[k] ?? ROAD_COLOR.road);
      const isRoad = k === 'road' || k === 'rail';
      const brick = k === 'path' && (r.c === 'footway' || r.c === 'pedestrian');
      const target = isRoad ? roads : brick ? brickPaths : paths;
      if (brick) col.set(0xffffff);
      const b = target.get(r.p[0], r.p[1]);
      // rails ride the embankment; streets keep the natural grade; paths follow the walkable ground
      const hf = k === 'rail' ? (x, y) => this.terrain.raw(x, y) : k === 'road' ? (x, y) => this.terrain.natural(x, y) : G;
      addRibbon(b, r.p, r.w, LAYER_Y[k] ?? LAYER_Y.road, col, true, hf);
      if (k === 'road' && r.w >= 5) addRibbon(paths.get(r.p[0], r.p[1]), r.p, r.w + 0.8, LAYER_Y.curb, CURB, true, hf); // curb edge
      if (k === 'road' && r.w >= 9) addDashes(marks.get(r.p[0], r.p[1]), r.p, LAYER_Y.marking, r.w >= 11 ? yellow : white, 3, 6, 0.18, hf);
      if (k === 'rail') addDashes(marks.get(r.p[0], r.p[1]), r.p, LAYER_Y.marking, new THREE.Color(0x3b2f26), 0.25, 0.45, 2.4, hf);
      let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
      for (let i = 0; i < r.p.length; i += 2) { minx = Math.min(minx, r.p[i]); maxx = Math.max(maxx, r.p[i]); miny = Math.min(miny, r.p[i + 1]); maxy = Math.max(maxy, r.p[i + 1]); }
      this.roadGrid.addBox(minx - r.w, miny - r.w, maxx + r.w, maxy + r.w, r);
      if (k === 'path' && r.p.length >= 6) this.walkPaths.push(r);
    }
    this.addChunks(paths, this.flatMaterial(-2), { name: 'paths' });
    const bricks = new THREE.MeshLambertMaterial({ vertexColors: true, map: brickPaverTexture(), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.addChunks(brickPaths, bricks, { name: 'brick paths' });
    this.addChunks(roads, this.flatMaterial(-3), { name: 'roads' });
    this.addChunks(marks, this.flatMaterial(-4), { name: 'markings' });
  }

  buildBuildings() {
    const chunks = new Chunks();
    const col = new THREE.Color();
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
      applyKnownFacts(b);
      // ground: floors are measured from the average ground under the footprint; walls reach
      // down to the lowest corner so nothing floats on a slope
      let gSum = 0, gMin = Infinity;
      for (let i = 0; i < p.length; i += 2) { const gz = this.ground(p[i], p[i + 1]); gSum += gz; gMin = Math.min(gMin, gz); }
      b.g0 = gSum / (p.length / 2);
      b.gMin = gMin;
      b.top = b.g0 + b.h;
      this.buildings.push(b);
      this.buildingGrid.addBox(minx, miny, maxx, maxy, b);
      for (let i = 0; i < p.length; i += 2) {
        const j = (i + 2) % p.length;
        const e = { ax: p[i], ay: p[i + 1], bx: p[j], by: p[j + 1], h: b.top, b };
        this.edgeGrid.addBox(Math.min(e.ax, e.bx), Math.min(e.ay, e.by), Math.max(e.ax, e.bx), Math.max(e.ay, e.by), e);
      }
      if (/^memorial bell ?tower$/i.test(bd.n)) { this.belltowerFootprint = p; this.belltowerGround = gMin; b.h = 38; b.top = b.g0 + 38; return; }
      b.area = Math.abs(ringArea(p));
      b.family = familyOf(b, idx);
      if (b.area > 40 && b.h > 2.6 && b.family !== 'plain') b.door = chooseDoor(b, (x, y) => this.distToWalk(x, y));
      if (b.door) { b.door.g = this.ground(b.door.x, b.door.y); b.doorBase = this.ground(b.door.ex, b.door.ey) - b.g0; }
      // brick and siding vary a little from building to building
      col.setRGB(1, 1, 1).offsetHSL((hash(idx) - 0.5) * 0.03, 0, (hash(idx + 9) - 0.5) * 0.14);
      const builder = chunks.get(cx, cy);
      builder.yOff = b.g0;
      try { addDetailedBuilding(builder, b, gMin - 0.6 - b.g0, col, idx); } catch (e) { /* skip degenerate */ }
      builder.yOff = 0;
    });
    this.addChunks(chunks, this.buildingMaterial, { cast: true, receive: true, name: 'buildings' });
    if (this.belltowerFootprint) {
      this.belltower = makeBelltower(this.belltowerFootprint);
      this.belltower.position.y = this.belltowerGround;
      this.group.add(this.belltower);
    }
    this.buildTunnel();
    this.buildLamps();
  }

  /** The Free Expression Tunnel: a real walk-through tunnel under the railroad embankment. */
  buildTunnel() {
    if (!this.tunnelSite) return;
    const t = makeTunnel(this.tunnelSite);
    t.group.position.y = this.tunnelSite.floor;
    this.tunnel = t;
    this.group.add(t.group);
    for (const e of t.edges) {
      e.h += this.tunnelSite.floor;
      this.edgeGrid.addBox(Math.min(e.ax, e.bx), Math.min(e.ay, e.by), Math.max(e.ax, e.bx), Math.max(e.ay, e.by), e);
    }
  }

  /** Black lamp posts with lantern heads every ~26 m along the footpaths; lit at night. */
  buildLamps() {
    const out = [];
    let seed = 7;
    for (const r of this.data.roads) {
      if (r.k !== 'path' || r.c !== 'footway') continue;
      const p = r.p;
      let acc = 13;
      for (let i = 0; i < p.length - 2; i += 2) {
        const ax = p[i], ay = p[i + 1], bx = p[i + 2], by = p[i + 3];
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 0.1) continue;
        const ux = (bx - ax) / len, uy = (by - ay) / len;
        for (let t = 26 - acc; t < len; t += 26) {
          seed++;
          const side = seed % 2 ? 1 : -1, off = r.w / 2 + 0.6;
          const x = ax + ux * t - uy * off * side, y = ay + uy * t + ux * off * side;
          if (!this.isBlocked(x, y, 1) && !this.nearRoad(x, y, 0.4)) out.push([x, y, this.ground(x, y)]);
        }
        acc = (acc + len) % 26;
      }
    }
    this.lampCount = Math.min(out.length, 3000);
    this.lamps = makeLamps(out.slice(0, this.lampCount));
    this.group.add(this.lamps);
  }

  /** Distance to the nearest footpath or road centreline (searches 60 m). */
  distToWalk(x, y) {
    let best = 1e9;
    for (const r of this.roadGrid.query(x - 60, y - 60, x + 60, y + 60)) {
      if (r.k === 'stream' || r.k === 'rail') continue;
      const p = r.p;
      for (let i = 0; i < p.length - 2; i += 2) best = Math.min(best, distToSeg(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) - (r.k === 'path' ? 1 : 0));
    }
    return best;
  }

  /** Building whose entrance is within `r` metres of (x, y). */
  doorNear(x, y, r = 2.6) {
    let best = null, bd = r;
    for (const b of this.buildingGrid.query(x - 12, y - 12, x + 12, y + 12)) {
      if (!b.door) continue;
      const d = Math.hypot(b.door.x - x, b.door.y - y);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  isBlocked(x, y, r = 1.0) {
    for (const b of this.buildingGrid.query(x - r, y - r, x + r, y + r)) {
      if (x >= b.box[0] - r && x <= b.box[2] + r && y >= b.box[1] - r && y <= b.box[3] + r && pointInRing(x, y, b.p)) return true;
    }
    return false;
  }

  /** Within d metres of a railway centreline (trees keep clear of passing trains). */
  nearRail(x, y, d) {
    for (const r of this.roadGrid.query(x - d, y - d, x + d, y + d)) {
      if (r.k !== 'rail') continue;
      const p = r.p;
      for (let i = 0; i < p.length - 2; i += 2) if (distToSeg(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) < d) return true;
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
      if (this.isBlocked(x, y, 2.5) || this.nearRoad(x, y, 1.2) || this.nearRail(x, y, 7)) return;
      out.push([x, y, kind, seed]);
    };
    for (const a of this.data.areas) {
      const density = a.k === 'woods' ? 1 / 45 : a.k === 'grass' ? 1 / 260 : 0;
      if (!density) continue;
      const [minx, miny, maxx, maxy] = a.box;
      const areaM2 = Math.abs(area2(ringPoints(a.p)));
      const count = Math.min(1600, Math.floor(areaM2 * density));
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
    // Trees along footpaths and both sides of streets (the campus is leafy).
    const STREET = ['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street'];
    for (const r of this.data.roads) {
      const street = r.k === 'road' && STREET.includes(r.c);
      if (r.k !== 'path' && !street) continue;
      const p = r.p, every = street ? 12 : 11, off = street ? r.w / 2 + 3.2 : 4.2;
      let acc = 0;
      for (let i = 0; i < p.length - 2; i += 2) {
        const ax = p[i], ay = p[i + 1], bx = p[i + 2], by = p[i + 3];
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 0.1) continue;
        const ux = (bx - ax) / len, uy = (by - ay) / len;
        for (let t = (every - acc) % every; t < len; t += every) {
          for (const side of street ? [-1, 1] : [hash(seed + t) < 0.5 ? -1 : 1]) {
            if (hash(seed * 1.7 + t + side) < 0.6) tryAdd(ax + ux * t - uy * off * side, ay + uy * t + ux * off * side, 'round');
          }
        }
        acc = (acc + len) % every;
      }
    }
    // A loose scatter over open ground that is not mapped as a lawn (not on pitches, car parks,
    // water or plazas).
    const NO = new Set(['pitch', 'track', 'parking', 'water', 'pool', 'plaza']);
    const [bx0, by0, bx1, by1] = this.bounds;
    for (let y = by0 + 10; y < by1 - 10; y += 20) {
      for (let x = bx0 + 10; x < bx1 - 10; x += 20) {
        seed++;
        if (hash(seed * 2.3) > 0.32) continue;
        const px = x + (hash(seed * 5.1) - 0.5) * 16, py = y + (hash(seed * 6.7) - 0.5) * 16;
        let bad = false;
        for (const a of this.areaGrid.query(px, py, px, py)) if (NO.has(a.k) && pointInRing(px, py, a.p)) { bad = true; break; }
        if (!bad) tryAdd(px, py, hash(seed * 9.1) < 0.25 ? 'pine' : 'round');
      }
    }
    this.treeCount = Math.min(out.length, this.treeLimit);
    // keep an even spread when capping, and split into 512 m patches so off-screen ones are skipped
    const step = out.length / this.treeCount;
    const patches = new Map();
    const P = 256;
    for (let i = 0; i < this.treeCount; i++) {
      const t = out[Math.floor(i * step)];
      const k = `${Math.floor(t[0] / P)},${Math.floor(t[1] / P)}`;
      if (!patches.has(k)) patches.set(k, []);
      patches.get(k).push(t);
    }
    // each patch has a full and a low-detail version; update() shows one by distance
    this.trees = new THREE.Group();
    this.treePatches = [];
    for (const [k, list] of patches) {
      const [ix, iy] = k.split(',').map(Number);
      const hi = makeTrees(list, shadows, false), lo = makeTrees(list, false, true);
      lo.visible = false;
      this.trees.add(hi, lo);
      this.treePatches.push({ cx: (ix + 0.5) * P, cy: (iy + 0.5) * P, hi, lo });
    }
    this.group.add(this.trees);
  }

  setTreeShadows(on) {
    if (this.treePatches) for (const tp of this.treePatches) tp.hi.traverse((m) => { if (m.isMesh) m.castShadow = on; });
  }

  /** Top of whatever stands at (x, y): a roof, or the ground. */
  heightAt(x, y) {
    let h = this.ground(x, y);
    for (const b of this.buildingGrid.query(x, y, x, y)) {
      if (x >= b.box[0] && x <= b.box[2] && y >= b.box[1] && y <= b.box[3] && pointInRing(x, y, b.p)) h = Math.max(h, b.top);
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
      const top = Math.max(this.heightAt(lm.x, lm.y), this.ground(lm.x, lm.y) + 2) + 5;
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
    if (this.treePatches) for (const tp of this.treePatches) {
      const far = Math.max(Math.abs(tp.cx - px), Math.abs(tp.cy - py)) > 128 + 260; // patch edge more than ~260 m away
      tp.hi.visible = !far; tp.lo.visible = far;
    }
    this.buildingMaterial.emissiveIntensity = night * 0.85;
    if (this.belltower) for (const m of this.belltower.userData.nightGlow) m.visible = night > 0.3;
    if (this.lamps) this.lamps.userData.headMat.emissiveIntensity = night * 1.6;
    if (this.tunnel) this.tunnel.light.intensity = 3 + night * 6;
    for (const m of this.markers) {
      const { diamond, top, lm } = m.userData;
      m.visible = Math.hypot(lm.x - px, lm.y - py) > 40;
      diamond.position.y = top + Math.sin(t * 2 + m.position.x) * 0.35;
      diamond.rotation.y = t * 1.2;
    }
  }

  setBeamsVisible(on) { for (const m of this.markers) m.userData.beam.visible = on; }
}

function ringArea(p) {
  let a = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1];
  return a / 2;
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
