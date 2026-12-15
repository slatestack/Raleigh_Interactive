// Detailed building shells from footprints: ground floor + repeating upper floors + cornice,
// facade family by building type, an entrance (with canopy) on the side facing the nearest
// path, pitched roofs on houses and rooftop units on big flat roofs. Everything uses the
// shared texture atlas (textures.js) so a whole map chunk is one draw call.
import * as THREE from 'three';
import { TILE, TILE_W, tileOrigin } from './textures.js';

const GROUND = 4.2, FLOOR = 3.6, CORNICE = 0.7;
const UP = [0, 1, 0];

export const FAMILY = {
  brick: { ground: TILE.brickGround, upper: TILE.brickUpper, plain: TILE.brickPlain, w: TILE_W.brick, tint: 0xffffff, roof: TILE.gravel },
  panel: { ground: TILE.panelGround, upper: TILE.panelUpper, plain: TILE.trim, w: TILE_W.panel, tint: 0xffffff, roof: TILE.gravel },
  glass: { ground: TILE.glassGround, upper: TILE.glassUpper, plain: TILE.trim, w: TILE_W.glass, tint: 0xffffff, roof: TILE.gravel },
  house: { ground: TILE.sidingGround, upper: TILE.sidingUpper, plain: TILE.sidingUpper, w: TILE_W.siding, tint: 0xffffff, roof: TILE.shingle },
  shop: { ground: TILE.shopGround, upper: TILE.stuccoUpper, plain: TILE.stuccoUpper, w: TILE_W.shop, tint: 0xffffff, roof: TILE.gravel },
  deck: { ground: TILE.deck, upper: TILE.deck, plain: TILE.trim, w: TILE_W.deck, tint: 0xffffff, roof: TILE.gravel, floor: 3.0 },
  plain: { ground: TILE.trim, upper: TILE.trim, plain: TILE.trim, w: 4, tint: 0xd8d4cc, roof: TILE.gravel },
  historic: { ground: TILE.historicGround, upper: TILE.historicUpper, plain: TILE.brickPlain, w: TILE_W.historic, tint: 0xffffff, roof: TILE.slate },
  tower: { ground: TILE.brickGround, upper: TILE.slitBrick, plain: TILE.brickPlain, w: TILE_W.slit, tint: 0xf0e0d8, roof: TILE.gravel },
};

// The historic core of North Campus (around the Court of North Carolina, Holladay Hall and the
// 1911 Building): older red-brick halls with white sash windows and slate hipped roofs.
const HISTORIC = { x: -190, y: -20, r: 330 };

/** Facts about specific buildings, from NC State sources, that the map data lacks or gets wrong. */
export function applyKnownFacts(b) {
  // D. H. Hill Jr. Library: an eleven-story bookstack tower (dedicated 1972).
  if (/^d\. h\. hill/i.test(b.n || '') && b.f === 6) { b.f = 11; b.h = 33; b.family = 'tower'; b.hd = 1; }
  // 1911 Building: Victorian, with a broad Doric verandah of cream-coloured brick columns.
  if (b.n === '1911 Building') { b.family = 'historic'; b.verandah = true; b.f = 3; b.h = Math.max(b.h, 12); }
  // Holladay Hall (1889): red brick, Classical/Romanesque; the campus's oldest building.
  if (b.n === 'Holladay Hall') b.family = 'historic';
}

function hash(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

export function familyOf(b, idx) {
  const r = hash(idx * 3.7);
  if (b.family) return b.family;
  if (b.s === 'concrete') return 'deck';
  // real facade material from the map, where tagged
  if (b.fm === 'glass') return 'glass';
  if (b.fm === 'concrete' || b.fm === 'stone') return 'panel';
  if (b.fm === 'wood' || b.fm === 'plaster' && b.s === 'house') return 'house';
  const inCore = Math.hypot(b.cx - HISTORIC.x, b.cy - HISTORIC.y) < HISTORIC.r;
  if (inCore && b.s === 'brick' && b.h <= 20 && b.area < 4500 && !/library|union|engineering|lab/i.test(b.n || '')) return 'historic';
  if (b.fm === 'brick') return 'brick';
  if (b.s === 'house') return 'house';
  if (b.s === 'shop') return 'shop';
  if (b.s === 'roof') return 'plain';
  if (/talley|engineering|lab|research|center for/i.test(b.n || '') && b.h > 10) return r < 0.5 ? 'glass' : 'panel';
  if (b.h >= 16 && r < 0.18) return 'glass';
  if (r < 0.3) return 'panel';
  return 'brick';
}

function ccw(flat) {
  const pts = [];
  for (let i = 0; i < flat.length; i += 2) pts.push(new THREE.Vector2(flat[i], flat[i + 1]));
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j].x * pts[i].y - pts[i].x * pts[j].y;
  return a < 0 ? pts.reverse() : pts;
}

/** Pick the entrance: the wall (>= 3.4 m) that faces the nearest path or road. */
export function chooseDoor(b, nearestWalk) {
  const pts = ccw(b.p);
  let best = null, bestScore = Infinity, longest = null, longLen = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], c = pts[(i + 1) % pts.length];
    const dx = c.x - a.x, dy = c.y - a.y, len = Math.hypot(dx, dy);
    if (len < 3.4) continue;
    const nx = dy / len, ny = -dx / len; // outward for a CCW ring
    const mx = (a.x + c.x) / 2, my = (a.y + c.y) / 2;
    const d = nearestWalk(mx + nx * 3, my + ny * 3);
    if (d < bestScore) { bestScore = d; best = { mx, my, nx, ny, len, i }; }
    if (len > longLen) { longLen = len; longest = { mx, my, nx, ny, len, i }; }
  }
  const e = best || longest;
  if (!e) return null;
  return { ex: e.mx, ey: e.my, nx: e.nx, ny: e.ny, x: e.mx + e.nx * 1.6, y: e.my + e.ny * 1.6, edge: e.i };
}

/** Emit one building into a chunk builder. `b` has p (footprint), h, plus family and door. */
export function addDetailedBuilding(builder, b, base, tint, idx) {
  const F = FAMILY[b.family] || FAMILY.brick;
  const pts = ccw(b.p);
  const h = b.h;
  const col = new THREE.Color(F.tint).multiply(tint);
  const n = pts.length;
  const simple = n <= 6 && b.area < 400 && h < 14;
  const gable = (b.family === 'house' && simple) || (b.rs === 'gabled' && simple);
  const hip = !gable && (b.family === 'historic' || b.rs === 'hipped' || b.rs === 'gabled' || b.rs === 'pyramidal');
  // real floor count -> window rows (ignored when it cannot fit the height)
  let floorH = F.floor || FLOOR;
  if (b.f >= 2 && b.f * 2.6 <= h + 1) floorH = Math.min(4.8, Math.max(2.8, (h - GROUND - CORNICE) / (b.f - 1)));
  const quad = (A, B, C, D, normal, tile, u1, v0, v1, color = col) => {
    const t = tileOrigin(tile);
    builder.tri(A, B, C, normal, color, [0, v0], [u1, v0], [u1, v1], t);
    builder.tri(A, C, D, normal, color, [0, v0], [u1, v1], [0, v1], t);
  };
  const short = h < GROUND + 1.2;
  for (let i = 0; i < n; i++) {
    const a = pts[i], c = pts[(i + 1) % n];
    const dx = c.x - a.x, dy = c.y - a.y, len = Math.hypot(dx, dy);
    if (len < 0.05) continue;
    const normal = [dy / len, 0, dx / len];
    const plain = len < 1.6;
    const k = Math.max(1, Math.round(len / F.w));
    const wall = (y0, y1, tile, v0, v1) => quad([a.x, y0, -a.y], [c.x, y0, -c.y], [c.x, y1, -c.y], [a.x, y1, -a.y], normal, plain ? F.plain : tile, plain ? len / 4 : k, v0, v1);
    if (short) {
      wall(base, h, F.ground, base / Math.max(h, 1), 1);
    } else {
      wall(base, GROUND, F.ground, base / GROUND, 1); // windows keep their size; the band runs below ground on slopes
      const top = gable ? h : h - CORNICE;
      if (top > GROUND + 0.2) wall(GROUND, top, F.upper, 0, (top - GROUND) / floorH);
      if (!gable) quad([a.x, h - CORNICE, -a.y], [c.x, h - CORNICE, -c.y], [c.x, h, -c.y], [a.x, h, -a.y], normal, TILE.trim, Math.max(1, len / 4), 0, 0.25, new THREE.Color(0xf2eee6));
    }
  }

  // Projecting cornice and a stone base: real depth so walls do not read as flat slabs.
  if (!short && !gable && b.family !== 'deck') {
    for (let i = 0; i < n; i++) ledge(builder, pts[i], pts[(i + 1) % n], 0.32, h - 0.42, h + 0.06, CORNICE_COL, true);
  }
  if (h > 3 && b.family !== 'house') {
    // stone base: shows as exposed foundation on the downhill side of sloping sites
    for (let i = 0; i < n; i++) ledge(builder, pts[i], pts[(i + 1) % n], 0.09, base, Math.max(base + 0.75, 0.6), BASE_COL, false);
  }

  // entrance with a canopy and a step
  if (b.door) {
    const d = b.door;
    const tx = -d.ny, ty = d.nx; // along the wall
    const db = b.doorBase ?? base; // the ground in front of the entrance
    const w = 2.7, dh = Math.min(3.2, h - db - 0.3), off = 0.05;
    const p = (s, y, o = off) => [d.ex + tx * s + d.nx * o, y, -(d.ey + ty * s + d.ny * o)];
    const nrm = [d.nx, 0, -d.ny];
    quad(p(-w / 2, db), p(w / 2, db), p(w / 2, db + dh), p(-w / 2, db + dh), nrm, TILE.door, 1, 0, 1, new THREE.Color(0xffffff));
    if (h - db > 3.8) box(builder, d, tx, ty, 0, db + dh + 0.05, 3.6, 0.22, 1.5, TILE.trim, new THREE.Color(0xe9e4da));
    box(builder, d, tx, ty, 0, db - 0.3, 3.8, 0.42, 1.9, TILE.trim, new THREE.Color(0xcdc7bb));
  }

  if (b.verandah && b.door) addVerandah(builder, b, b.doorBase ?? base);

  // roof
  if (gable) addGableRoof(builder, pts, h, F, col);
  else if (hip && addHipRoof(builder, pts, h, b.rh)) { /* slate hipped roof */ }
  else {
    const faces = THREE.ShapeUtils.triangulateShape(pts, []);
    const roofCol = new THREE.Color(0xffffff).multiplyScalar(0.92 + hash(idx) * 0.1);
    const t = tileOrigin(F.roof);
    for (const [i, j, k] of faces) {
      const A = pts[i], B = pts[j], C = pts[k];
      builder.tri([A.x, h, -A.y], [B.x, h, -B.y], [C.x, h, -C.y], UP, roofCol, [A.x / 6, A.y / 6], [B.x / 6, B.y / 6], [C.x / 6, C.y / 6], t);
    }
    if (b.area > 500 && b.family !== 'deck') {
      const units = Math.min(4, 1 + Math.floor(b.area / 1200));
      let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
      for (const q of pts) { minx = Math.min(minx, q.x); maxx = Math.max(maxx, q.x); miny = Math.min(miny, q.y); maxy = Math.max(maxy, q.y); }
      let placed = 0;
      for (let tries = 0; tries < 20 && placed < units; tries++) {
        const x = minx + hash(idx * 5 + tries) * (maxx - minx), y = miny + hash(idx * 9 + tries * 3) * (maxy - miny);
        if (!inside(x, y, pts) || !inside(x + 2, y + 2, pts) || !inside(x - 2, y - 2, pts)) continue;
        box(builder, { ex: x, ey: y, nx: 0, ny: 1 }, -1, 0, 0, h, 3.0, 1.5, 2.2, TILE.trim, new THREE.Color(0xb9bab7));
        placed++;
      }
    }
  }
}

const CORNICE_COL = new THREE.Color(0xf0ebe1), BASE_COL = new THREE.Color(0xc9c2b4);

/** Shrink a CCW ring inward by d (mitred). Returns null if it folds over itself. */
function insetRing(pts, d) {
  const n = pts.length, out = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n];
    const e1x = p1.x - p0.x, e1y = p1.y - p0.y, l1 = Math.hypot(e1x, e1y) || 1;
    const e2x = p2.x - p1.x, e2y = p2.y - p1.y, l2 = Math.hypot(e2x, e2y) || 1;
    const n1x = -e1y / l1, n1y = e1x / l1, n2x = -e2y / l2, n2y = e2x / l2; // inward (left) normals
    let mx = n1x + n2x, my = n1y + n2y;
    const ml = Math.hypot(mx, my);
    if (ml < 1e-6) { mx = n1x; my = n1y; } else { mx /= ml; my /= ml; }
    const dot = Math.max(0.3, mx * n1x + my * n1y);
    out.push(new THREE.Vector2(p1.x + (mx * d) / dot, p1.y + (my * d) / dot));
  }
  let a0 = 0, a1 = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) { a0 += pts[j].x * pts[i].y - pts[i].x * pts[j].y; a1 += out[j].x * out[i].y - out[i].x * out[j].y; }
  if (a1 <= 0.08 * a0) return null;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if ((pts[j].x - pts[i].x) * (out[j].x - out[i].x) + (pts[j].y - pts[i].y) * (out[j].y - out[i].y) <= 0) return null;
  }
  return out;
}

/** Hipped roof (with a flat deck where the slopes meet) over any simple footprint, in slate. */
function addHipRoof(builder, pts, h, realRise) {
  let minSide = Infinity;
  for (let i = 0; i < pts.length; i++) minSide = Math.min(minSide, Math.max(4, pts[i].distanceTo(pts[(i + 1) % pts.length])));
  let rise = realRise || Math.min(4.8, Math.max(2.2, minSide * 0.28));
  let inner = null;
  for (const f of [1.1, 0.75, 0.5]) { inner = insetRing(pts, rise * f); if (inner) { rise *= Math.min(1, f + 0.1); break; } }
  if (!inner) return false;
  const t = tileOrigin(TILE.slate);
  const col = new THREE.Color(0xffffff);
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], c = inner[(i + 1) % n], d = inner[i];
    const A = [a.x, h, -a.y], B = [b.x, h, -b.y], C = [c.x, h + rise, -c.y], D = [d.x, h + rise, -d.y];
    const ux = B[0] - A[0], uy = 0, uz = B[2] - A[2];
    const vx = D[0] - A[0], vy = D[1] - A[1], vz = D[2] - A[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const len = a.distanceTo(b) / 3, slope = Math.hypot(rise, a.distanceTo(d)) / 3;
    builder.tri(A, B, C, [nx, ny, nz], col, [0, 0], [len, 0], [len, slope], t);
    builder.tri(A, C, D, [nx, ny, nz], col, [0, 0], [len, slope], [0, slope], t);
  }
  const faces = THREE.ShapeUtils.triangulateShape(inner, []);
  for (const [i, j, k] of faces) {
    const A = inner[i], B = inner[j], C = inner[k];
    builder.tri([A.x, h + rise, -A.y], [B.x, h + rise, -B.y], [C.x, h + rise, -C.y], UP, col, [A.x / 3, A.y / 3], [B.x / 3, B.y / 3], [C.x / 3, C.y / 3], t);
  }
  return true;
}

/** The 1911 Building's broad verandah: cream brick columns carrying a porch roof along the front. */
function addVerandah(builder, b, base) {
  const d = b.door, tx = -d.ny, ty = d.nx;
  const pts = ccw(b.p);
  const a = pts[d.edge], c = pts[(d.edge + 1) % pts.length];
  const half = Math.min(a.distanceTo(c) / 2 - 1.5, 30);
  const depth = 3.4, top = 4.3;
  const cream = new THREE.Color(0xe9dcc0), trim = new THREE.Color(0xf4efe4), floor = new THREE.Color(0xc9c2b4);
  box(builder, d, tx, ty, 0, base, half * 2 + 1.2, 0.4, depth + 0.4, TILE.trim, floor);            // porch floor
  box(builder, d, tx, ty, 0, base + top, half * 2 + 1.2, 0.35, depth + 0.6, TILE.trim, trim);      // porch roof
  for (let s = -half; s <= half + 0.01; s += 3.0) {
    const col = { ex: d.ex + tx * s + d.nx * (depth - 0.4), ey: d.ey + ty * s + d.ny * (depth - 0.4), nx: d.nx, ny: d.ny };
    box(builder, col, tx, ty, 0, base + 0.4, 0.55, top - 0.4, 0.55, TILE.trim, cream);
  }
}

/** A band standing `off` metres proud of the wall from y0 to y1 (front, top, optional underside). */
function ledge(builder, a, c, off, y0, y1, color, soffit) {
  const dx = c.x - a.x, dy = c.y - a.y, len = Math.hypot(dx, dy);
  if (len < 0.3) return;
  const ux = dx / len, uy = dy / len, nx = uy, ny = -ux; // outward for a CCW ring
  const ext = off; // run past the corners so neighbouring bands meet
  const p0x = a.x - ux * ext + nx * off, p0y = a.y - uy * ext + ny * off;
  const p1x = c.x + ux * ext + nx * off, p1y = c.y + uy * ext + ny * off;
  const w0x = a.x - ux * ext, w0y = a.y - uy * ext, w1x = c.x + ux * ext, w1y = c.y + uy * ext;
  const t = tileOrigin(TILE.trim);
  const u = Math.max(1, len / 4);
  const N = [nx, 0, -ny];
  builder.tri([p0x, y0, -p0y], [p1x, y0, -p1y], [p1x, y1, -p1y], N, color, [0, 0], [u, 0], [u, 0.2], t);
  builder.tri([p0x, y0, -p0y], [p1x, y1, -p1y], [p0x, y1, -p0y], N, color, [0, 0], [u, 0.2], [0, 0.2], t);
  builder.tri([w0x, y1, -w0y], [w1x, y1, -w1y], [p1x, y1, -p1y], UP, color, [0, 0], [u, 0], [u, 0.05], t);
  builder.tri([w0x, y1, -w0y], [p1x, y1, -p1y], [p0x, y1, -p0y], UP, color, [0, 0], [u, 0.05], [0, 0.05], t);
  if (soffit) {
    const shade = color.clone().multiplyScalar(0.8);
    builder.tri([w0x, y0, -w0y], [p1x, y0, -p1y], [w1x, y0, -w1y], [0, -1, 0], shade, [0, 0], [u, 0.05], [u, 0], t);
    builder.tri([w0x, y0, -w0y], [p0x, y0, -p0y], [p1x, y0, -p1y], [0, -1, 0], shade, [0, 0], [0, 0.05], [u, 0.05], t);
  }
}

function inside(x, y, pts) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    if ((pts[i].y > y) !== (pts[j].y > y) && x < ((pts[j].x - pts[i].x) * (y - pts[i].y)) / (pts[j].y - pts[i].y) + pts[i].x) c = !c;
  }
  return c;
}

/** Axis-aligned-to-the-wall box: centre at door point + along*s, sticking out along the normal. */
function box(builder, d, tx, ty, s, y0, w, hgt, depth, tile, color) {
  const cx = d.ex + tx * s + d.nx * (depth / 2), cy = d.ey + ty * s + d.ny * (depth / 2);
  const ax = [tx * w / 2, ty * w / 2], nx = [d.nx * depth / 2, d.ny * depth / 2];
  const corner = (sa, sn, y) => [cx + ax[0] * sa + nx[0] * sn, y, -(cy + ax[1] * sa + nx[1] * sn)];
  const t = tileOrigin(tile);
  const face = (A, B, C, D, normal) => {
    builder.tri(A, B, C, normal, color, [0, 0], [0.3, 0], [0.3, 0.2], t);
    builder.tri(A, C, D, normal, color, [0, 0], [0.3, 0.2], [0, 0.2], t);
  };
  const y1 = y0 + hgt;
  face(corner(-1, -1, y1), corner(1, -1, y1), corner(1, 1, y1), corner(-1, 1, y1), UP);
  face(corner(-1, 1, y0), corner(1, 1, y0), corner(1, 1, y1), corner(-1, 1, y1), [d.nx, 0, -d.ny]);
  face(corner(1, -1, y0), corner(-1, -1, y0), corner(-1, -1, y1), corner(1, -1, y1), [-d.nx, 0, d.ny]);
  face(corner(1, 1, y0), corner(1, -1, y0), corner(1, -1, y1), corner(1, 1, y1), [tx, 0, -ty]);
  face(corner(-1, -1, y0), corner(-1, 1, y0), corner(-1, 1, y1), corner(-1, -1, y1), [-tx, 0, ty]);
}

/** Gable roof over the footprint's oriented bounding rectangle, ridge along the long side. */
function addGableRoof(builder, pts, h, F, wallCol) {
  let best = 0, ux = 1, uy = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const l = a.distanceTo(b);
    if (l > best) { best = l; ux = (b.x - a.x) / l; uy = (b.y - a.y) / l; }
  }
  const vx = -uy, vy = ux;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const p of pts) {
    const u = p.x * ux + p.y * uy, v = p.x * vx + p.y * vy;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  if (u1 - u0 < v1 - v0) { // ridge along the longer side
    [ux, uy, vx, vy] = [vx, vy, -ux, -uy];
    [u0, u1, v0, v1] = [-v1, -v0, u0, u1];
    // recompute cleanly
    u0 = Infinity; u1 = -Infinity; v0 = Infinity; v1 = -Infinity;
    for (const p of pts) {
      const u = p.x * ux + p.y * uy, v = p.x * vx + p.y * vy;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
  }
  const o = 0.45; // overhang
  u0 -= o; u1 += o; v0 -= o; v1 += o;
  const rise = Math.min(4, (v1 - v0) * 0.38);
  const vm = (v0 + v1) / 2;
  const P = (u, v, y) => [u * ux + v * vx, y, -(u * uy + v * vy)];
  const eave = h - 0.05;
  const roofCol = new THREE.Color(0xffffff);
  const ts = tileOrigin(TILE.shingle), tw = tileOrigin(F.upper);
  const slope = (va, sign) => {
    const A = P(u0, va, eave), B = P(u1, va, eave), C = P(u1, vm, h + rise), D = P(u0, vm, h + rise);
    const run = Math.abs(vm - va), len = Math.hypot(run, rise);
    const nV = sign * rise / len, nY = run / len; // normal in (v, y)
    const normal = [vx * nV, nY, -(vy * nV)];
    const su = (u1 - u0) / 3, sv = len / 3;
    builder.tri(A, B, C, normal, roofCol, [0, 0], [su, 0], [su, sv], ts);
    builder.tri(A, C, D, normal, roofCol, [0, 0], [su, sv], [0, sv], ts);
  };
  slope(v0, -1);
  slope(v1, 1);
  for (const [u, sign] of [[u0 + o, -1], [u1 - o, 1]]) {
    const A = P(u, v0 + o, eave), B = P(u, v1 - o, eave), C = P(u, vm, h + rise);
    builder.tri(A, B, C, [ux * sign, 0, -uy * sign], wallCol, [0, 0], [1, 0], [0.5, rise / FLOOR], tw);
  }
}
