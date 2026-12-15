// Building interiors, generated when you walk in: sized from the building's footprint and
// furnished by what the building is (classrooms, library stacks, dining hall, residence
// lounge and bedrooms, gym court, shop, offices, parking). No ceiling: the camera looks in
// from above, like a doll's house. Only one interior exists at a time.
// Local coordinates: x across (metres), y "north" into the building; the entrance is at the
// middle of the south wall.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Grid } from './world.js';
import { makePerson } from './player.js';
import { seatedFigureGeometry } from './figure.js';
import { makeCarModel } from './traffic.js';

const WALL_H = 3.3, T = 0.2;
function rnd(seed) { let s = Math.floor(seed * 9973) % 2147483647 || 1; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

/** What a building is used for, from its name and type. */
export function kindOfBuilding(b) {
  const n = b.n || '';
  if (/library/i.test(n) || b.c === 'library') return 'library';
  if (/talley|dining|fountain|clark|case|market|food|caf[eé]|restaurant/i.test(n)) return 'dining';
  if (/carmichael|gym|recreation|aquatic|fitness|coliseum/i.test(n)) return 'gym';
  if (b.family === 'deck' || /parking|deck/i.test(n)) return 'parking';
  if (/residence|village|apartment|commons/i.test(n) || ['dormitory', 'residential', 'apartments'].includes(b.c)) return 'home';
  if (b.family === 'house') return 'house';
  if (b.family === 'shop' || ['retail', 'commercial', 'supermarket'].includes(b.c)) return 'shop';
  if (['university', 'college', 'school'].includes(b.c) || /hall$|building$|center$|lab/i.test(n)) return 'class';
  return 'office';
}

const ROOM_NAMES = { class: 'Classroom', home: 'Bedroom', house: 'Room', office: 'Office' };

/** How many floors you can visit (from the floor count or the height). */
export function floorsOf(b, kind) {
  if (!['class', 'office', 'home', 'library'].includes(kind)) return 1;
  const n = b.f || Math.round((b.h || 8) / 3.8);
  return Math.max(1, Math.min(6, n));
}

// Lecture slides: generic introductory topics, picked by what the building is named for.
const SLIDES = {
  eng: [['Statics', 'Lecture 9: Trusses and frames', ['Method of joints', 'Method of sections', 'Zero-force members']],
    ['Circuits I', 'Lecture 6: Thevenin equivalents', ['Open-circuit voltage', 'Short-circuit current', 'Maximum power transfer']],
    ['Data Structures', 'Lecture 14: Hash tables', ['Hash functions', 'Collisions: chaining vs probing', 'Load factor and resizing']],
    ['Thermodynamics', 'Lecture 11: The second law', ['Entropy', 'Carnot efficiency', 'Heat engines and refrigerators']]],
  sci: [['General Chemistry', 'Lecture 8: Chemical bonding', ['Ionic vs covalent', 'Lewis structures', 'VSEPR shapes']],
    ['Physics I', 'Lecture 12: Momentum', ['Impulse = change in momentum', 'Conservation in collisions', 'Centre of mass']],
    ['Calculus I', 'Lecture 5: Limits and continuity', ['One-sided limits', 'The squeeze theorem', 'Intermediate value theorem']],
    ['Biology', 'Lecture 10: Cell respiration', ['Glycolysis', 'Krebs cycle', 'Electron transport chain']]],
  design: [['Design Studio', 'Week 7: Form and space', ['Figure and ground', 'Scale and proportion', 'Studio critique Friday']],
    ['Textile Science', 'Lecture 4: Fibres and yarns', ['Natural vs synthetic fibres', 'Yarn twist', 'Woven vs knit structures']]],
  gen: [['Economics', 'Lecture 3: Supply and demand', ['Shifts vs movements', 'Equilibrium price', 'Elasticity']],
    ['Psychology', 'Lecture 6: Memory', ['Encoding, storage, retrieval', 'Working memory', 'The forgetting curve']],
    ['Statistics', 'Lecture 9: Confidence intervals', ['Sampling distributions', 'Margin of error', 'Interpreting 95%']],
    ['History', 'Lecture 12: The Industrial Revolution', ['Textiles and steam', 'Railroads', 'Cities and labour']]],
};
function slideSet(name) {
  if (/engineer|fitts|daniels|mann|riddick|broughton|burlington|monteith|eb[1-3]/i.test(name)) return SLIDES.eng;
  if (/textile|design|brooks|leazar|kamphoefner/i.test(name)) return SLIDES.design;
  if (/withers|dabney|cox|jordan|polk|gardner|williams|partners|science|chem|physic|bio/i.test(name)) return SLIDES.sci;
  return SLIDES.gen;
}
function slideTexture([course, title, bullets]) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#f7f5f0'; g.fillRect(0, 0, 512, 256);
  g.fillStyle = '#cc0000'; g.fillRect(0, 0, 512, 46);
  g.fillStyle = '#ffffff'; g.font = 'bold 26px sans-serif'; g.textBaseline = 'middle'; g.fillText(course, 18, 24);
  g.fillStyle = '#222'; g.font = 'bold 24px sans-serif'; g.fillText(title, 18, 80);
  g.font = '21px sans-serif';
  bullets.forEach((b, i) => { g.fillStyle = '#cc0000'; g.fillRect(26, 120 + i * 40, 8, 8); g.fillStyle = '#333'; g.fillText(b, 44, 125 + i * 40); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function labelTexture(text, bg = '#1d4f2a') {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#fff'; g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 34);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

class Mesher {
  constructor() { this.parts = new Map(); }
  add(geo, color) {
    const k = color;
    if (!this.parts.has(k)) this.parts.set(k, []);
    this.parts.get(k).push(geo);
  }
  box(x, y, z, w, h, d, color, rotY = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rotY) g.rotateY(rotY);
    g.translate(x, z + h / 2, -y);
    this.add(g, color);
  }
  /** Merge everything of one colour into one mesh. */
  build(group) {
    for (const [color, geos] of this.parts) {
      const merged = mergeAll(geos);
      const m = new THREE.Mesh(merged, new THREE.MeshLambertMaterial({ color }));
      group.add(m);
    }
  }
}

function mergeAll(geos) {
  let count = 0;
  for (const g of geos) count += g.index ? g.index.count : g.attributes.position.count;
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3);
  let o = 0;
  for (const g0 of geos) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    o += g.attributes.position.count;
    g.dispose(); if (g !== g0) g0.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.computeBoundingSphere();
  return out;
}

export class Interior {
  constructor(building, kind, occupants, seed = 1, level = 0) {
    this.building = building;
    this.kind = kind;
    this.level = level;
    this.floors = floorsOf(building, kind);
    this.tiers = [];
    this.stairs = [];
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1c1f25);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8478, 1.6));
    const sun = new THREE.DirectionalLight(0xfff4e0, 1.1);
    sun.position.set(30, 60, 20);
    this.scene.add(sun);
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.R = rnd(seed + building.idx * 1.37);
    this.mesh = new Mesher();
    this.rooms = [];
    this.people = [];
    this.seats = [];

    // footprint size -> interior size
    const [minx, miny, maxx, maxy] = building.box;
    const a = Math.max(maxx - minx, maxy - miny), b = Math.min(maxx - minx, maxy - miny);
    const small = kind === 'house';
    this.W = Math.round(THREE.MathUtils.clamp(a, small ? 9 : 18, small ? 14 : 54));
    this.D = Math.round(THREE.MathUtils.clamp(b, small ? 8 : 13, small ? 11 : 26));
    const W = this.W, D = this.D;
    this.bounds = [-W / 2 - 4, -D / 2 - 4, W / 2 + 4, D / 2 + 4];
    this.edgeGrid = new Grid(this.bounds, 4);
    this.buildingGrid = new Grid(this.bounds, 8);

    this.floor(-W / 2, -D / 2, W / 2, D / 2, 0xbdb5a8);
    this.wall(-W / 2, -D / 2, W / 2, -D / 2, level === 0 ? [[0, 2.6]] : [], true);   // south, with the entrance
    this.wall(-W / 2, D / 2, W / 2, D / 2, [], true);
    this.wall(-W / 2, -D / 2, -W / 2, D / 2, [], true);
    this.wall(W / 2, -D / 2, W / 2, D / 2, [], true);
    // doormat and the way out (ground floor only)
    if (level === 0) this.mesh.box(0, -D / 2 + 0.9, 0.01, 2.4, 0.02, 1.4, 0x7a1010);
    this.exit = level === 0 ? { x: 0, y: -D / 2 + 0.8 } : { x: 1e6, y: 1e6 };
    this.spawn = { x: 0, y: -D / 2 + 2.2 };

    const hall = ['library', 'dining', 'gym', 'shop', 'parking'].includes(kind);
    if (hall) this.buildHall(kind); else this.buildRooms(kind);
    if (this.floors > 1) this.buildStairs();
    this.mesh.build(this.group);
    this.seatPeople(occupants);
    this.fillLectureHalls();
    this.plan = this.makePlan();
  }

  // ---- stairs between floors -----------------------------------------------------------
  /** Two flights against the north wall of the lobby (or the south corners of a hall). */
  buildStairs() {
    const W = this.W, D = this.D;
    let ux, dx, y0, toward; // flights rise toward +y (north) from y0
    if (this.lobby) { ux = -this.lobby.lx + 0.95; dx = this.lobby.lx - 0.95; y0 = D / 2 - 2.8; toward = 1; }
    else { ux = -W / 2 + 1.05; dx = W / 2 - 1.05; y0 = D / 2 - 2.8; toward = 1; }
    void toward;
    const M = this.mesh;
    const flight = (x, up) => {
      if (up) for (let i = 0; i < 8; i++) M.box(x, y0 + 0.15 + i * 0.3, 0, 1.5, 0.22 * (i + 1), 0.3, 0xa8a196);
      else { M.box(x, y0 + 1.25, 0.004, 1.5, 0.02, 2.4, 0x23262b); for (let i = 0; i < 3; i++) M.box(x, y0 + 0.2 + i * 0.3, 0.006, 1.5, 0.02, 0.06, 0x7d776c); }
      for (const s of [-1, 1]) {
        M.box(x + s * 0.8, y0 + 1.25, 0, 0.06, 0.95, 2.4, 0x5a5048);           // side rails
        M.box(x + s * 0.8, y0 + 1.25, 0.95, 0.1, 0.06, 2.45, 0x6a4a32);         // handrail
      }
      this.solid(x, y0 + 1.25, 1.7, 2.4);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.35),
        new THREE.MeshBasicMaterial({ map: labelTexture(up ? `▲ Floor ${this.level + 2}` : `▼ Floor ${this.level}`) }));
      sign.position.set(x, 2.5, -(y0 + 2.5)); sign.rotation.y = 0;
      sign.position.z += 0.02;
      this.group.add(sign);
      this.stairs.push({ x, y: y0 - 0.6, dir: up ? 1 : -1 });
    };
    if (this.level < this.floors - 1) flight(ux, true);
    if (this.level > 0) flight(dx, false);
    this.room('Stairs', Math.min(ux, dx) - 0.9, y0, Math.min(ux, dx) + 0.9, y0 + 2.5);
  }
  stairNear(x, y) {
    for (const st of this.stairs) if (Math.hypot(st.x - x, st.y - y) < 1.8) return st;
    return null;
  }
  /** Where you appear after taking the stairs in direction dir (+1 came up, -1 came down). */
  arrival(dir) {
    const want = this.stairs.find((s) => s.dir === -dir) || this.stairs[0];
    return want ? { x: want.x, y: want.y - 0.8 } : this.spawn;
  }

  // ---- lecture halls -------------------------------------------------------------------
  /** A tiered hall: screen and lectern at the front (corridor side, y0), rows rising to y1. */
  lectureHall(x0, y0, x1, y1, name) {
    const M = this.mesh, R = this.R;
    const cx = (x0 + x1) / 2, w = x1 - x0;
    this.floor(x0, y0, x1, y1, 0x2e3a55, 0.004);
    // screen with a slide, and a board under it
    const set = slideSet(this.building.n || '');
    const slide = set[Math.floor(R() * set.length)];
    const sw = Math.min(6.4, w - 4.5), sh = sw * 0.5;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), new THREE.MeshBasicMaterial({ map: slideTexture(slide) }));
    scr.position.set(cx + 0.6, 1.25 + sh / 2, -(y0 + 0.14)); scr.rotation.y = Math.PI;
    this.group.add(scr);
    M.box(cx + 0.6, y0 + 0.12, 1.15, sw + 0.2, sh + 0.2, 0.03, 0x1a1a1a);
    // lectern and front bench
    const lx = cx + Math.min(3.2, w / 2 - 2.2);
    M.box(lx, y0 + 2.3, 0, 0.75, 1.15, 0.55, 0x5e3a22); this.solid(lx, y0 + 2.3, 0.75, 0.55);
    M.box(lx, y0 + 2.3, 1.15, 0.8, 0.05, 0.6, 0x6a4a32);
    this.table(cx - 1.5, y0 + 2.0, 2.6, 0.8, 0x6a4a32);
    this.board = this.board || [];
    this.board.push({ x: lx, y: y0 + 1.75, facing: 0, hall: true });
    // tiers
    const rowD = 0.95, rise = 0.3, yt = y0 + 3.7;
    const rows = Math.max(1, Math.floor((y1 - 0.4 - yt) / rowD));
    for (let r = 0; r < rows; r++) {
      const ya = yt + r * rowD, top = (r + 1) * rise;
      M.box(cx, (ya + y1) / 2, 0, w - 0.1, top, y1 - ya, r % 2 ? 0x3a4560 : 0x34405a);
      M.box(cx, ya + 0.02, top - 0.02, w - 0.1, 0.04, 0.05, 0xb59a52); // step nosing
      for (const [a, b] of [[x0 + 1.0, cx - 0.65], [cx + 0.65, x1 - 1.0]]) {
        if (b - a < 0.6) continue;
        M.box((a + b) / 2, ya + 0.2, top + 0.72, b - a, 0.04, 0.32, 0xb08a5a);    // writing ledge
        M.box((a + b) / 2, ya + 0.2, top, b - a, 0.72, 0.06, 0x2a2f3a);          // ledge front panel
        for (let x = a + 0.3; x <= b - 0.25; x += 0.62) this.chair(x, ya + 0.62, Math.PI, 0x8a1c1c, top, true);
      }
    }
    this.tiers.push({ x0, x1, yt, rowD, rise, y1, rows });
    this.room(name, x0, y0, x1, y1);
  }
  /** Students already seated in lecture halls (one merged mesh), around the occupants. */
  fillLectureHalls() {
    const R = this.R, free = this.seats.filter((s) => s.lecture && !s.taken);
    if (!free.length) return;
    const looks = [0xcc0000, 0xffffff, 0x2f5d8a, 0x1f1f1f, 0x6c8f3d, 0xe0a21b, 0x7a3e8e, 0x8a9199];
    const skins = [0xf1c27d, 0xc68642, 0x8d5524, 0xffdbac, 0xe0ac69];
    const hairs = [0x2b1d14, 0x111111, 0x5a3a22, 0xb98a4a, 0x3b2516];
    const geos = [];
    for (const s of free) {
      if (R() > 0.5 || geos.length >= 150) continue; // a busy but not packed hall; capped for slower GPUs
      const g = seatedFigureGeometry({ shirt: looks[Math.floor(R() * looks.length)], pants: 0x283044, skin: skins[Math.floor(R() * skins.length)], hair: hairs[Math.floor(R() * hairs.length)] }, 1, 'lap');
      g.rotateY(-s.facing).translate(s.x, s.z + 0.47, -s.y);
      geos.push(g);
    }
    if (!geos.length) return;
    const m = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.group.add(m);
    this.audience = geos.length;
  }

  // ---- primitives ----------------------------------------------------------------------
  floor(x0, y0, x1, y1, color, z = 0) {
    this.mesh.box((x0 + x1) / 2, (y0 + y1) / 2, z - 0.05, x1 - x0, 0.05, y1 - y0, color);
  }
  /** Axis-aligned wall from (x0,y0) to (x1,y1) with door gaps [[centre, width]] along it. */
  wall(x0, y0, x1, y1, gaps = [], outer = false) {
    const horiz = Math.abs(y1 - y0) < 1e-6;
    const a0 = horiz ? Math.min(x0, x1) : Math.min(y0, y1), a1 = horiz ? Math.max(x0, x1) : Math.max(y0, y1);
    const cuts = gaps.map(([c, w]) => [c - w / 2, c + w / 2]).sort((p, q) => p[0] - q[0]);
    let s = a0;
    const pieces = [];
    for (const [g0, g1] of cuts) { if (g0 > s) pieces.push([s, g0]); s = Math.max(s, g1); }
    if (s < a1) pieces.push([s, a1]);
    const color = outer ? 0xe9e2d3 : 0xd8d2c6;
    for (const [p0, p1] of pieces) {
      if (p1 - p0 < 0.05) continue;
      const m = (p0 + p1) / 2, len = p1 - p0;
      if (horiz) this.mesh.box(m, y0, 0, len + T, WALL_H, T, color);
      else this.mesh.box(x0, m, 0, T, WALL_H, len + T, color);
      // base trim
      if (horiz) this.mesh.box(m, y0, 0, len + T + 0.02, 0.12, T + 0.04, 0x6a5a4a);
      else this.mesh.box(x0, m, 0, T + 0.04, 0.12, len + T + 0.02, 0x6a5a4a);
      const e = horiz ? { ax: p0, ay: y0, bx: p1, by: y0, h: WALL_H } : { ax: x0, ay: p0, bx: x0, by: p1, h: WALL_H };
      this.edgeGrid.addBox(Math.min(e.ax, e.bx) - 0.5, Math.min(e.ay, e.by) - 0.5, Math.max(e.ax, e.bx) + 0.5, Math.max(e.ay, e.by) + 0.5, e);
    }
    if (outer) {
      // windows on the outer walls, seen from inside
      const step = 3.2;
      for (let t = a0 + 2; t < a1 - 1.5; t += step) {
        if (gaps.some(([c, w]) => Math.abs(t - c) < w / 2 + 1)) continue;
        const inset = horiz ? (y0 < 0 ? T / 2 + 0.01 : -T / 2 - 0.01) : (x0 < 0 ? T / 2 + 0.01 : -T / 2 - 0.01);
        if (horiz) this.mesh.box(t, y0 + inset, 1.0, 1.6, 1.6, 0.02, 0x9cc3db);
        else this.mesh.box(x0 + inset, t, 1.0, 0.02, 1.6, 1.6, 0x9cc3db);
      }
    }
  }
  solid(x, y, w, d) { // furniture you cannot walk through
    const e = (ax, ay, bx, by) => { const it = { ax, ay, bx, by, h: 1.0 }; this.edgeGrid.addBox(Math.min(ax, bx) - 0.5, Math.min(ay, by) - 0.5, Math.max(ax, bx) + 0.5, Math.max(ay, by) + 0.5, it); };
    const x0 = x - w / 2, x1 = x + w / 2, y0 = y - d / 2, y1 = y + d / 2;
    e(x0, y0, x1, y0); e(x1, y0, x1, y1); e(x1, y1, x0, y1); e(x0, y1, x0, y0);
  }
  room(name, x0, y0, x1, y1) { this.rooms.push({ name, x0, y0, x1, y1 }); }

  // ---- furniture ------------------------------------------------------------------------
  desk(x, y, rot = 0, color = 0x8a6a4a) {
    const M = this.mesh;
    M.box(x, y, 0.72, 1.2, 0.05, 0.6, color, rot);
    M.box(x - Math.cos(rot) * 0.55, y - Math.sin(rot) * 0.55, 0, 0.05, 0.72, 0.55, 0x3a3a3a, rot);
    M.box(x + Math.cos(rot) * 0.55, y + Math.sin(rot) * 0.55, 0, 0.05, 0.72, 0.55, 0x3a3a3a, rot);
  }
  chair(x, y, facing, color = 0x2f3d4f, z = 0, lecture = false) {
    // facing: map direction the sitter looks (radians, 0 = +y)
    const M = this.mesh, fx = Math.sin(facing), fy = Math.cos(facing);
    M.box(x, y, z + 0.42, 0.46, 0.06, 0.46, color, -facing);
    M.box(x - fx * 0.22, y - fy * 0.22, z + 0.45, 0.46, 0.5, 0.05, color, -facing);
    if (z > 0) M.box(x, y, z, 0.08, 0.42, 0.08, 0x2a2a2a);
    this.seats.push({ x, y, z, facing, lecture });
  }
  table(x, y, w, d, color = 0x9a7a55) {
    this.mesh.box(x, y, 0.72, w, 0.06, d, color);
    this.mesh.box(x, y, 0, Math.min(0.12, w), 0.72, Math.min(0.12, d), 0x3a3a3a);
    this.solid(x, y, w, d);
  }
  plant(x, y) { this.mesh.box(x, y, 0, 0.5, 0.45, 0.5, 0x7a5a3a); this.mesh.box(x, y, 0.45, 0.8, 0.9, 0.8, 0x4f8a3a); }

  // ---- layouts --------------------------------------------------------------------------
  buildRooms(kind) {
    const W = this.W, D = this.D, R = this.R, M = this.mesh;
    const lobbyW = kind === 'house' ? 2.6 : Math.min(10, W * 0.3);
    const cw = kind === 'house' ? 1.4 : 2.8; // corridor width
    const lx = lobbyW / 2;
    // corridor walls, open to the lobby
    this.floor(-W / 2, -cw / 2, W / 2, cw / 2, 0xcfc7b8, 0.002);
    if (lobbyW) {
      this.floor(-lx, -D / 2, lx, D / 2, 0xc9b9a0, 0.003);
      this.lobby = { lx };
      this.room(this.level > 0 ? 'Landing' : kind === 'home' ? 'Lounge' : kind === 'house' ? 'Entry hall' : 'Lobby', -lx, -D / 2, lx, D / 2);
      if (kind !== 'house') {
        M.box(0, 0, 0.012, Math.min(5, lobbyW - 1), 0.02, Math.min(6, D - 3), 0xa61c1c); // red rug
        this.plant(-lx + 0.7, -D / 2 + 0.7); this.plant(lx - 0.7, -D / 2 + 0.7);
      }
      if (kind === 'house') { /* just a hallway */ } else if (kind === 'home') {
        for (const s of [-1, 1]) { M.box(s * (lx - 1.2), -D / 4, 0, 0.9, 0.45, 2.4, 0x4a5a7a); M.box(s * (lx - 0.8), -D / 4, 0.45, 0.25, 0.45, 2.4, 0x4a5a7a); this.solid(s * (lx - 1.1), -D / 4, 1.1, 2.4); }
        this.table(0, -D / 4, 1.4, 0.8, 0x7a5a3a);
      } else {
        if (this.level === 0) this.table(0, D / 2 - 3.9, Math.min(3.2, lobbyW - 1.2), 0.9, 0x6a4a32); // front desk
        for (const s of [-1, 1]) { M.box(s * (lx - 1.0), 0, 0, 0.6, 0.45, 2.6, 0x6a4a32); this.solid(s * (lx - 1.0), 0, 0.6, 2.6); }
      }
    }
    this.room('Hallway', -W / 2, -cw / 2, W / 2, cw / 2);
    let n = (this.level + 1) * 100 + 1;
    const base = n;
    for (const side of [-1, 1]) {
      const y0 = side < 0 ? -D / 2 : cw / 2, y1 = side < 0 ? -cw / 2 : D / 2;
      const roomD = y1 - y0;
      for (const dir of [-1, 1]) {
        const xa = dir < 0 ? -W / 2 : lx, xb = dir < 0 ? -lx : W / 2;
        const span = xb - xa;
        if (span < 3) continue;
        // academic buildings: the north side holds tiered lecture halls (both on the ground
        // floor, the west one upstairs); the rest are classrooms and computer labs
        const lecture = kind === 'class' && side > 0 && span >= 9 && roomD >= 7.5 && (this.level === 0 || dir < 0);
        const target = kind === 'house' ? 4.5 : kind === 'class' ? 9 : kind === 'office' ? 4.5 : 4.2;
        const count = lecture ? 1 : Math.max(1, Math.round(span / target));
        const rw = span / count;
        const doors = [];
        for (let i = 0; i < count; i++) {
          const x0 = xa + i * rw, x1 = x0 + rw;
          if (i > 0) this.wall(x0, y0, x0, y1);
          if (lecture) {
            this.lectureHall(x0, y0, x1, y1, `Lecture Hall ${n}`);
            doors.push([dir < 0 ? x0 + 1.3 : x1 - 1.3, 1.6]);
          } else {
            const lab = kind === 'class' && (n - base) % 3 === 1;
            const name = kind === 'house' ? ['Living room', 'Kitchen', 'Bedroom', 'Bedroom', 'Study'][(n - base) % 5] : lab ? `Computer Lab ${n}` : `${ROOM_NAMES[kind] || 'Room'} ${n}`;
            this.room(name, x0, y0, x1, y1);
            this.furnish(lab ? 'lab' : kind, name, x0, y0, x1, y1, side, (n - base) % 5);
            doors.push([xa + (i + 0.5) * rw, 1.4]);
          }
          n++;
        }
        // corridor wall on this side, with a door into each room
        const wy = side < 0 ? -cw / 2 : cw / 2;
        this.wall(xa, wy, xb, wy, doors);
        if (lobbyW) this.wall(dir < 0 ? -lx : lx, y0, dir < 0 ? -lx : lx, y1);
      }
    }
    void R;
  }

  furnish(kind, name, x0, y0, x1, y1, side, k) {
    const M = this.mesh, R = this.R;
    const w = x1 - x0, d = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const away = side < 0 ? 0 : Math.PI; // students face away from the corridor wall... toward the board
    if (kind === 'lab') {
      // computer lab: benches of monitors along both side walls and down the middle
      const by = side < 0 ? y0 + 0.12 : y1 - 0.12;
      M.box(cx, by, 1.0, Math.min(3, w - 2), 1.1, 0.04, 0xf4f4f0);
      for (let rx = x0 + 1.2; rx < x1 - 0.9; rx += 1.3) {
        for (const ry of [d * 0.45, d * 0.78]) {
          if (ry > d - 1.2) continue;
          const y = side < 0 ? y0 + ry : y1 - ry;
          M.box(rx, y, 0.72, 1.2, 0.05, 0.7, 0xd8d4cc);
          M.box(rx, y, 0, 0.06, 0.72, 0.6, 0x3a3a3a);
          M.box(rx, y + (side < 0 ? -0.15 : 0.15), 0.77, 0.55, 0.36, 0.04, 0x111111); // monitor
          M.box(rx, y + (side < 0 ? -0.13 : 0.13), 0.8, 0.5, 0.3, 0.02, 0x2b6cb0);   // screen glow
          M.box(rx, y + (side < 0 ? 0.15 : -0.15), 0.775, 0.45, 0.02, 0.15, 0x2a2a2a); // keyboard
          this.chair(rx, y + (side < 0 ? 0.65 : -0.65), side < 0 ? Math.PI : 0, 0x2a2a2a);
        }
      }
      return;
    }
    if (kind === 'class') {
      // whiteboard on the far wall, teacher desk, rows of desks facing it
      const by = side < 0 ? y0 + 0.12 : y1 - 0.12;
      M.box(cx, by, 1.0, Math.min(4, w - 1.5), 1.2, 0.04, 0xf4f4f0);
      M.box(cx, by, 0.95, Math.min(4.1, w - 1.4), 0.08, 0.12, 0x9a9a9a);
      this.table(cx + w / 4, by + (side < 0 ? 1.2 : -1.2), 1.4, 0.7, 0x6a4a32);
      const facing = side < 0 ? Math.PI : 0;
      for (let ry = 2.4; ry < d - 1.6; ry += 1.5) {
        for (let rx = 1.2; rx < w - 1.0; rx += 1.5) {
          const x = x0 + rx, y = side < 0 ? y0 + ry : y1 - ry;
          this.desk(x, y, 0);
          this.chair(x, y + (side < 0 ? 0.55 : -0.55), facing);
        }
      }
      this.board = this.board || [];
      this.board.push({ x: cx + w / 4, y: by + (side < 0 ? 1.9 : -1.9), facing: side < 0 ? 0 : Math.PI });
    } else if (kind === 'home') {
      for (const s of [-1, 1]) {
        const bx = cx + s * (w / 2 - 0.6);
        M.box(bx, cy, 0, 1.0, 0.45, 2.0, 0x6a4a32);
        M.box(bx, cy, 0.45, 0.95, 0.15, 1.95, [0x3a5a8a, 0xa61c1c, 0x4a7a4a, 0x7a5a9a][Math.floor(R() * 4)]);
        M.box(bx, cy + (side < 0 ? -0.75 : 0.75), 0.6, 0.6, 0.12, 0.35, 0xf2efe6);
        this.solid(bx, cy, 1.0, 2.0);
      }
      this.desk(cx, side < 0 ? y0 + 0.5 : y1 - 0.5, 0, 0x7a5a3a);
      this.chair(cx, side < 0 ? y0 + 1.1 : y1 - 1.1, side < 0 ? Math.PI : 0);
    } else if (kind === 'house') {
      const what = ['living', 'kitchen', 'bed', 'bed', 'study'][k];
      if (what === 'living') { M.box(cx, cy, 0, 2.4, 0.45, 0.9, 0x5a6a8a); M.box(cx, cy - 0.35, 0.45, 2.4, 0.45, 0.2, 0x5a6a8a); this.solid(cx, cy, 2.4, 0.9); M.box(cx, cy + 1.6, 0, 1.6, 0.6, 0.4, 0x2a2a2a); }
      else if (what === 'kitchen') { M.box(cx, y1 - 0.4, 0, w - 1, 0.9, 0.6, 0xe6e2d8); this.solid(cx, y1 - 0.4, w - 1, 0.6); this.table(cx, cy, 1.4, 0.9); this.chair(cx - 0.9, cy, Math.PI / 2); this.chair(cx + 0.9, cy, -Math.PI / 2); }
      else if (what === 'bed') { M.box(cx, cy, 0, 1.6, 0.5, 2.1, 0x6a4a32); M.box(cx, cy, 0.5, 1.55, 0.15, 2.05, 0xdfe6ee); this.solid(cx, cy, 1.6, 2.1); }
      else { this.desk(cx, cy, 0); this.chair(cx, cy - 0.6, 0); }
    } else { // office
      this.desk(cx, cy, 0, 0x7a5a3a);
      M.box(cx, cy + 0.1, 0.77, 0.55, 0.35, 0.05, 0x1a1a1a);
      this.chair(cx, cy - 0.6, 0);
      M.box(x0 + 0.3, cy, 0, 0.4, 1.9, Math.min(2, d - 1), 0x7a5a3a);
    }
  }

  buildHall(kind) {
    const W = this.W, D = this.D, M = this.mesh, R = this.R;
    const names = { library: 'Stacks', dining: 'Dining hall', gym: 'Court', shop: 'Store', parking: 'Parking level' };
    this.room(names[kind], -W / 2, -D / 2, W / 2, D / 2);
    if (kind === 'library') {
      this.table(-W / 4, -D / 2 + 3, 4, 1, 0x6a4a32); // circulation desk, beside the entrance
      this.board = [{ x: -W / 4, y: -D / 2 + 4.0, facing: Math.PI }];
      const books = [0x8a2a2a, 0x2a4a8a, 0x2a6a3a, 0xc9a24a, 0x5a3a7a, 0x3a3a3a, 0xa65a2a];
      for (let x = -W / 2 + 2.5; x < W / 2 - 2; x += 2.6) {
        if (Math.abs(x) < 4) continue;
        for (const y of [D / 2 - 4.5, D / 2 - 9]) {
          if (y < -D / 2 + 6) continue;
          M.box(x, y, 0, 0.5, 2.2, 3.6, 0x6a4a32);
          this.solid(x, y, 0.5, 3.6);
          for (let shelf = 0; shelf < 5; shelf++) for (let i = 0; i < 9; i++) {
            M.box(x + (R() < 0.5 ? -0.2 : 0.2), y - 1.6 + i * 0.4, 0.1 + shelf * 0.42, 0.1, 0.3, 0.3, books[Math.floor(R() * books.length)]);
          }
        }
      }
      for (const [x, y] of [[-W / 4, -D / 2 + 6], [W / 4, -D / 2 + 6], [0, -D / 2 + 8.5]]) {
        if (Math.abs(y) > D / 2 - 1) continue;
        this.table(x, y, 3, 1.2);
        for (const s of [-1, 1]) for (const o of [-0.8, 0.8]) this.chair(x + o, y + s * 0.85, s < 0 ? 0 : Math.PI);
      }
    } else if (kind === 'dining') {
      M.box(0, D / 2 - 1.2, 0, W - 6, 1.0, 1.0, 0x8a8a8a);  // serving counter
      M.box(0, D / 2 - 1.2, 1.0, W - 6, 0.05, 1.05, 0xd8d8d8);
      this.solid(0, D / 2 - 1.2, W - 6, 1.0);
      this.board = [{ x: 0, y: D / 2 - 2.2, facing: Math.PI }];
      for (let x = -W / 2 + 3; x < W / 2 - 2.5; x += 4) {
        for (let y = -D / 2 + 4; y < D / 2 - 4; y += 3.2) {
          if (Math.abs(x) < 2 && y < -D / 2 + 6) continue;
          this.table(x, y, 2.2, 1.0, 0xb08a5a);
          for (const s of [-1, 1]) for (const o of [-0.6, 0.6]) this.chair(x + o, y + s * 0.8, s < 0 ? 0 : Math.PI, 0xa61c1c);
        }
      }
    } else if (kind === 'gym') {
      const cw = Math.min(W - 4, 28), cd = Math.min(D - 4, 15);
      this.floor(-cw / 2, -cd / 2 + 1, cw / 2, cd / 2 + 1, 0xd9a868, 0.004);
      for (const [x, w] of [[0, 0.08], [-cw / 2, 0.08], [cw / 2, 0.08]]) M.box(x, 1, 0.012, w, 0.01, cd, 0xffffff);
      M.box(0, -cd / 2 + 1, 0.012, cw, 0.01, 0.08, 0xffffff); M.box(0, cd / 2 + 1, 0.012, cw, 0.01, 0.08, 0xffffff);
      for (const s of [-1, 1]) {
        const x = s * (cw / 2 - 0.3);
        M.box(x + s * 0.3, 1, 0, 0.15, 3.05, 0.15, 0x555555);
        M.box(x, 1, 2.8, 0.06, 1.05, 1.8, 0xffffff);
        M.box(x - s * 0.3, 1, 3.05, 0.45, 0.03, 0.45, 0xe05a1a);
        this.solid(x + s * 0.3, 1, 0.3, 0.3);
      }
      for (let i = 0; i < 3; i++) { M.box(0, D / 2 - 1 - i * 0.6, i * 0.4, W - 2, 0.4, 0.6, 0x9a9a9a); } // bleachers on the far wall
      this.solid(0, D / 2 - 1.5, W - 2, 1.8);
      this.court = { cw, cd };
    } else if (kind === 'shop') {
      this.table(-W / 4, -D / 2 + 3, 3, 0.8, 0x7a5a3a);
      this.board = [{ x: -W / 4, y: -D / 2 + 3.8, facing: Math.PI }];
      const goods = [0xc94a4a, 0x4a8ac9, 0xe0c04a, 0x5aa65a, 0xf2f2f2];
      for (let x = -W / 2 + 2; x < W / 2 - 1.5; x += 3) {
        if (Math.abs(x + W / 4) < 2.5) continue;
        M.box(x, 1, 0, 0.8, 1.6, Math.max(2, D - 7), 0xdcdcdc);
        this.solid(x, 1, 0.8, Math.max(2, D - 7));
        for (let i = 0; i < 10; i++) M.box(x + (R() - 0.5) * 0.4, 1 + (R() - 0.5) * (D - 8), 0.5 + Math.floor(R() * 3) * 0.45, 0.3, 0.3, 0.3, goods[Math.floor(R() * goods.length)]);
      }
    } else if (kind === 'parking') {
      for (let x = -W / 2 + 6; x < W / 2 - 3; x += 8) for (let y = -D / 2 + 6; y < D / 2 - 3; y += 8) { M.box(x, y, 0, 0.6, WALL_H, 0.6, 0xa8a8a4); this.solid(x, y, 0.6, 0.6); }
      for (let x = -W / 2 + 3; x < W / 2 - 3; x += 2.8) for (const y of [D / 2 - 3.2]) {
        M.box(x, y + 2.6, 0.006, 0.1, 0.01, 5, 0xffffff);
        if (R() < 0.65) {
          const car = makeCarModel([0xcc0000, 0xf2f2f2, 0x1d1d1f, 0x8a9199, 0x2a4d8f][Math.floor(R() * 5)], R() < 0.4 ? 'suv' : 'sedan', false);
          car.position.set(x + 1.4, 0, -y); car.rotation.y = 0;
          this.group.add(car);
          this.solid(x + 1.4, y, 2, 4.4);
        }
      }
    }
  }

  // ---- people ----------------------------------------------------------------------------
  seatPeople(occupants) {
    const R = this.R;
    const seats = this.seats.slice().sort(() => R() - 0.5);
    const add = (x, y, facing, sitting, look, line, z = 0) => {
      const p = makePerson(look);
      p.group.position.set(x, z + (sitting ? -0.42 : 0), -y);
      p.group.rotation.y = -facing; // model faces -z (map +y); facing is clockwise from +y
      if (sitting) { p.parts.legL.rotation.x = 1.45; p.parts.legR.rotation.x = 1.45; p.parts.armL.rotation.x = -0.5; p.parts.armR.rotation.x = -0.5; }
      this.group.add(p.group);
      this.people.push({ x, y, line, group: p.group });
    };
    const looks = [0xcc0000, 0xffffff, 0x2f5d8a, 0x1f1f1f, 0x6c8f3d, 0xe0a21b, 0x7a3e8e];
    const list = occupants.slice(0, 36);
    list.forEach((o, i) => {
      const look = { shirt: o.shirt ?? looks[i % looks.length], pants: 0x283044, skin: [0xf1c27d, 0xc68642, 0x8d5524, 0xffdbac][i % 4], bag: null };
      if (this.kind === 'gym' && this.court) {
        add((R() - 0.5) * this.court.cw * 0.8, 1 + (R() - 0.5) * this.court.cd * 0.8, R() * 6.28, false, look, o.line);
      } else if (seats.length) {
        const s = seats.pop();
        s.taken = true;
        add(s.x, s.y, s.facing, true, look, o.line, s.z || 0);
      } else {
        const r = this.rooms[i % this.rooms.length];
        add(r.x0 + 1 + R() * Math.max(0.1, r.x1 - r.x0 - 2), r.y0 + 1 + R() * Math.max(0.1, r.y1 - r.y0 - 2), R() * 6.28, false, look, o.line);
      }
    });
    // staff: a lecturer at each front, a librarian, a server, a cashier
    const role = { class: 'Professor', library: 'Librarian', dining: 'Dining staff', shop: 'Cashier' }[this.kind];
    const staffLines = {
      class: ['Office hours are after class.', "Don't forget the reading for next week.", 'Any questions so far?', 'This will be on the midterm.', 'Let me know if the slides are hard to read from the back.'],
      library: ['Quiet floors are upstairs.', 'Need help finding a book?'],
      dining: ['Pizza and salad bar today.', 'Grab a tray and enjoy.'],
      shop: ['Let me know if you need anything.', 'We have new Wolfpack shirts in.'],
    }[this.kind];
    if (role) {
      for (const b of (this.board || []).slice(0, 6)) {
        add(b.x, b.y, b.facing, false, { shirt: 0x3a3a3a, pants: 0x4a4038, skin: 0xd9a07a, hair: 0x8a8a8a }, `${role}: ${staffLines[Math.floor(R() * staffLines.length)]}`);
      }
    }
  }

  nearestPerson(x, y, r = 2.4) {
    let best = null, bd = r;
    for (const p of this.people) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } }
    return best;
  }

  describe(x, y) {
    let room = null;
    for (const r of this.rooms) if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) { room = r.name; if (r.name !== 'Hallway') break; }
    const label = { home: 'Apartments', house: 'House', shop: 'Shop', office: 'Office building', parking: 'Parking deck', class: 'Academic building', library: 'Library', dining: 'Dining hall', gym: 'Gym' }[this.kind];
    const fl = this.floors > 1 ? ` · Floor ${this.level + 1}` : '';
    return `${this.building.n || label}${fl}${room && room !== label ? ` · ${room}` : ''}`;
  }
  isBlocked() { return false; }
  /** Floor height: the tiers of a lecture hall, 0 elsewhere. */
  ground(x, y) {
    for (const t of this.tiers) {
      if (x < t.x0 || x > t.x1 || y < t.yt || y > t.y1) continue;
      return Math.min(t.rows, Math.floor((y - t.yt) / t.rowD) + 1) * t.rise;
    }
    return 0;
  }

  /** Floor plan for the minimap, in the same {canvas, x0, y1, scale} form as the campus map. */
  makePlan() {
    const scale = 4, pad = 4;
    const W = this.W + pad * 2, D = this.D + pad * 2;
    const c = document.createElement('canvas');
    c.width = W * scale; c.height = D * scale;
    const g = c.getContext('2d');
    const x0 = -this.W / 2 - pad, y1 = this.D / 2 + pad;
    g.fillStyle = '#2a2d33'; g.fillRect(0, 0, c.width, c.height);
    for (const r of this.rooms) {
      g.fillStyle = r.name === 'Hallway' ? '#d9d2c2' : /Lobby|Lounge/.test(r.name) ? '#c9a98a' : '#ece6d8';
      g.fillRect((r.x0 - x0) * scale, (y1 - r.y1) * scale, (r.x1 - r.x0) * scale, (r.y1 - r.y0) * scale);
    }
    g.strokeStyle = '#3a3530'; g.lineWidth = 2;
    for (const [, cell] of this.edgeGrid.cells) for (const e of cell) {
      if (e.h < 2) continue;
      g.beginPath(); g.moveTo((e.ax - x0) * scale, (y1 - e.ay) * scale); g.lineTo((e.bx - x0) * scale, (y1 - e.by) * scale); g.stroke();
    }
    g.fillStyle = '#cc0000';
    g.fillRect((this.exit.x - 1.3 - x0) * scale, (y1 - this.exit.y - 1.2) * scale, 2.6 * scale, 1.2 * scale);
    return { canvas: c, x0, y1, scale };
  }

  dispose() {
    this.scene.traverse((o) => {
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); });
    });
  }
}
