// Campus life: students who live in real residence halls and follow a day:
// classes (out at ten to the hour), meals at Talley, study at the library, hanging out on
// the Brickyard, the gym, jogging, and home at night. Everyone shares 8 instanced meshes.
import * as THREE from 'three';
import { pointAlong, polyLength } from './network.js';

const SHIRTS = [0xcc0000, 0xffffff, 0x1f1f1f, 0x2f5d8a, 0x6c8f3d, 0xe0a21b, 0x7a3e8e, 0xcc0000, 0x9aa5b1, 0xd94f4f, 0x3a3f8f, 0xcc0000];
const PANTS = [0x283044, 0x3b3b3b, 0x5a4632, 0x2d4f6b, 0xb8a58a, 0x1f2633];
const SKIN = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac, 0xd9a07a, 0x7a4a2a];
const HAIR = [0x2b1d14, 0x6b4a2b, 0x1a1a1a, 0xc9a25a, 0x8a3a1a];
const NAMES = ['Aaliyah', 'Ben', 'Chloe', 'Darius', 'Emma', 'Felix', 'Grace', 'Hector', 'Isha', 'Jamal', 'Kayla', 'Liam',
  'Maya', 'Noah', 'Olivia', 'Priya', 'Quinn', 'Rosa', 'Sam', 'Tariq', 'Uma', 'Victor', 'Wren', 'Xavier', 'Yusuf', 'Zoe',
  'Ava', 'Caleb', 'Diego', 'Elena', 'Gabe', 'Hannah', 'Jordan', 'Leah', 'Marcus', 'Nina', 'Omar', 'Sofia', 'Tyler', 'Mei'];

function rnd(i) { const s = Math.sin(i * 91.7 + 13.1) * 43758.5453; return s - Math.floor(s); }
const pick = (arr, r) => arr[Math.floor(r * arr.length) % arr.length];

// Body parts: geometry pivots sit where the part rotates (hips, shoulders).
function partGeometries() {
  const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  return {
    torso: box(0.46, 0.6, 0.26, 0, 1.15, 0),
    head: new THREE.IcosahedronGeometry(0.17, 1).translate(0, 1.63, 0),
    hair: box(0.33, 0.1, 0.33, 0, 1.76, -0.01),
    bag: box(0.34, 0.42, 0.16, 0, 1.15, 0.22),
    leg: box(0.17, 0.85, 0.17, 0, -0.425, 0),
    arm: box(0.13, 0.62, 0.13, 0, -0.31, 0),
  };
}

export class Campus {
  constructor(world, scene, walk, count) {
    this.world = world;
    this.walk = walk;
    this.findPlaces(world.data);
    const geo = partGeometries();
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
    const mk = (g) => { const m = new THREE.InstancedMesh(g, mat, count); m.castShadow = true; m.frustumCulled = false; scene.add(m); return m; };
    this.mesh = { torso: mk(geo.torso), head: mk(geo.head), hair: mk(geo.hair), bag: mk(geo.bag),
      legL: mk(geo.leg), legR: mk(geo.leg), armL: mk(geo.arm), armR: mk(geo.arm) };
    this.people = [];
    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const shirt = pick(SHIRTS, rnd(i + 1)), pants = pick(PANTS, rnd(i + 2)), skin = pick(SKIN, rnd(i + 3));
      this.mesh.torso.setColorAt(i, col.set(shirt)); this.mesh.armL.setColorAt(i, col); this.mesh.armR.setColorAt(i, col);
      this.mesh.legL.setColorAt(i, col.set(pants)); this.mesh.legR.setColorAt(i, col);
      this.mesh.head.setColorAt(i, col.set(skin));
      this.mesh.hair.setColorAt(i, col.set(pick(HAIR, rnd(i + 4))));
      this.mesh.bag.setColorAt(i, col.set(rnd(i + 5) < 0.5 ? 0x2a2a2a : 0x4a5d7a));
      const home = this.places.home.length ? pick(this.places.home, rnd(i + 6)) : this.places.class[0];
      this.people.push({
        i, name: pick(NAMES, rnd(i + 7)), home, bag: rnd(i + 8) < 0.7, jogger: rnd(i + 9) < 0.12,
        scale: 0.9 + rnd(i + 10) * 0.18, speed: 1.15 + rnd(i + 11) * 0.5,
        x: 0, y: 0, yaw: 0, visible: false, state: 'inside', place: home, until: 0, path: null, s: 0, len: 0,
        phase: rnd(i + 12) * 10, side: (rnd(i + 13) - 0.5) * 1.6, activity: 'home',
      });
    }
    for (const m of Object.values(this.mesh)) m.instanceColor.needsUpdate = true;
    this.m4 = new THREE.Matrix4(); this.base = new THREE.Matrix4(); this.tmp = new THREE.Matrix4();
    this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.sc = new THREE.Vector3();
    this.zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this.started = false;
    this.seq = 1;
  }

  findPlaces(data) {
    const P = { home: [], class: [], dining: [], library: [], gym: [], hangout: [] };
    const seen = new Set();
    for (const b of this.world.buildings) {
      if (!b.n || seen.has(b.n)) continue;
      const n = b.n;
      let kind = null;
      if (/library/i.test(n) || b.c === 'library') kind = 'library';
      else if (/talley|dining|fountain|clark|case|market|food|caf[eé]/i.test(n)) kind = 'dining';
      else if (/carmichael|gym|recreation|aquatic|fitness/i.test(n)) kind = 'gym';
      else if (/residence|village|apartment|commons/i.test(n) || ['dormitory', 'residential', 'apartments'].includes(b.c)) kind = 'home';
      else if (['university', 'college', 'school'].includes(b.c) || /hall$|building$|center$|lab/i.test(n)) kind = 'class';
      if (!kind) continue;
      const node = this.walk.nearest(b.cx, b.cy, 90);
      if (node < 0) continue;
      seen.add(n);
      P[kind].push({ name: n, node, x: this.walk.nodes[node].x, y: this.walk.nodes[node].y, kind });
    }
    for (const id of ['brickyard', 'court_of_nc', 'belltower', 'talley', 'free_expression_tunnel']) {
      const l = data.landmarks.find((x) => x.id === id);
      if (!l) continue;
      const node = this.walk.nearest(l.x, l.y, 90);
      if (node >= 0) P.hangout.push({ name: l.name, node, x: l.x, y: l.y, kind: 'hangout', open: true, members: 0 });
    }
    if (!P.class.length) P.class = P.home.slice();
    if (!P.dining.length) P.dining = P.class.slice(0, 3);
    if (!P.library.length) P.library = P.class.slice(0, 2);
    if (!P.gym.length) P.gym = P.class.slice(0, 2);
    if (!P.hangout.length) P.hangout = P.class.slice(0, 2);
    this.places = P;
  }

  /** Choose the next activity for a student given the Raleigh clock time (hours). */
  plan(p, hours) {
    const r = rnd(p.i * 7.3 + this.seq++);
    const night = hours >= 23 || hours < 7;
    const meal = (hours >= 11 && hours < 13.5) || (hours >= 17 && hours < 19.5);
    let kind;
    if (night) kind = 'home';
    else if (p.jogger && r < 0.25 && (hours < 9 || hours > 16)) kind = 'jog';
    else if (meal && r < 0.45) kind = 'dining';
    else if (hours >= 8 && hours < 17 && r < 0.62) kind = 'class';
    else if (r < 0.72) kind = 'library';
    else if (r < 0.84) kind = 'hangout';
    else if (r < 0.9) kind = 'gym';
    else kind = hours > 20 ? 'home' : 'class';
    let dest;
    if (kind === 'home') dest = p.home;
    else if (kind === 'jog') {
      const nodes = this.walk.mainNodes;
      const n = nodes[Math.floor(rnd(p.i + this.seq) * nodes.length)];
      dest = { name: 'a run', node: n, x: this.walk.nodes[n].x, y: this.walk.nodes[n].y, kind: 'jog' };
    } else dest = pick(this.places[kind], rnd(p.i * 3.1 + this.seq++));
    return { kind, dest };
  }

  /** How long (game hours) a student stays at a place of this kind, starting at `hours`. */
  stay(kind, hours, p) {
    const r = rnd(p.i * 1.7 + this.seq++);
    if (kind === 'class') { // out at ten to the hour
      let end = Math.floor(hours) + 0.83 + r * 0.08;
      if (end - hours < 0.35) end += 1;
      return end - hours;
    }
    if (kind === 'dining') return 0.4 + r * 0.4;
    if (kind === 'library') return 0.8 + r * 1.5;
    if (kind === 'hangout') return 0.15 + r * 0.35;
    if (kind === 'gym') return 0.75 + r * 0.5;
    if (kind === 'jog') return 0;
    // home: sleep through the night, or a short break in the day
    if (hours >= 22 || hours < 7) return (hours >= 22 ? 24 - hours + 7 : 7 - hours) + r * 2;
    return 0.6 + r * 1.2;
  }

  depart(p, hours) {
    const { kind, dest } = this.plan(p, hours);
    const from = p.place?.node ?? this.walk.nearest(p.x, p.y, 200);
    const path = this.walk.route(from, dest.node);
    p.activity = kind;
    p.target = dest;
    if (!path || path.length < 4) { this.arrive(p, hours); return; }
    p.path = path; p.len = polyLength(path); p.s = 0;
    p.state = 'walk';
    p.run = kind === 'jog' || (p.jogger && rnd(p.i + this.seq) < 0.3);
  }

  arrive(p, hours) {
    const d = p.target || p.home;
    p.place = d;
    p.path = null;
    if (p.activity === 'hangout') {
      // stand in a loose circle at the spot, chatting
      const k = (d.members = (d.members || 0) + 1);
      const a = k * 2.399, rad = 2.2 + (k % 5) * 0.9;
      p.x = d.x + Math.cos(a) * rad; p.y = d.y + Math.sin(a) * rad;
      p.yaw = Math.atan2(-(d.x - p.x), d.y - p.y); // face the middle
      p.state = 'hang';
    } else if (p.activity === 'jog') {
      p.state = 'inside';
      p.place = { ...d, node: d.node };
      p.until = 0; // turn straight round
      p.activity = 'home';
      return;
    } else {
      p.state = 'inside';
    }
    p.until = this.stay(p.activity, hours, p);
  }

  start(hours) {
    // Scatter everyone over the day's activities so campus is busy from the first frame.
    for (const p of this.people) {
      p.place = p.home;
      const { kind, dest } = this.plan(p, hours);
      p.activity = kind; p.target = dest;
      const r = rnd(p.i + 99);
      if (kind !== 'home' && r < 0.55) {
        const path = this.walk.route(p.home.node, dest.node);
        if (path && path.length >= 4) {
          p.path = path; p.len = polyLength(path); p.s = r / 0.55 * p.len; p.state = 'walk';
          p.run = kind === 'jog';
          continue;
        }
      }
      this.arrive(p, hours);
      p.until *= rnd(p.i + 5);
    }
    this.started = true;
  }

  /** dtGame: game hours elapsed this frame. */
  update(dt, dtGame, hours, px, py, t) {
    if (!this.started) this.start(hours);
    const M = this.mesh;
    for (const p of this.people) {
      if (p.state === 'inside' || p.state === 'hang') {
        p.until -= dtGame;
        if (p.until <= 0) {
          if (p.state === 'hang' && p.place) p.place.members = Math.max(0, (p.place.members || 1) - 1);
          this.depart(p, hours);
        }
      }
      if (p.state === 'walk') {
        const speed = p.run ? 3.1 : p.speed;
        p.s += speed * dt;
        if (p.s >= p.len) { const [x, y] = pointAlong(p.path, p.len); p.x = x; p.y = y; this.arrive(p, hours); }
        else {
          const [x, y, hx, hy] = pointAlong(p.path, p.s);
          p.x = x + hy * p.side; p.y = y - hx * p.side; // keep to one side of the path
          p.yaw = Math.atan2(-hx, hy);
          p.phase += dt * (p.run ? 9 : 5.2);
        }
      }
      p.visible = p.state === 'walk' || p.state === 'hang';
      const near = Math.abs(p.x - px) + Math.abs(p.y - py) < 600;
      if (!p.visible || !near) {
        for (const m of Object.values(M)) m.setMatrixAt(p.i, this.zero);
        continue;
      }
      this.base.compose(this.v.set(p.x, -0.02, -p.y), this.q.setFromAxisAngle(UPV, p.yaw), this.sc.setScalar(p.scale));
      M.torso.setMatrixAt(p.i, this.base);
      M.head.setMatrixAt(p.i, this.base);
      M.hair.setMatrixAt(p.i, this.base);
      M.bag.setMatrixAt(p.i, p.bag ? this.base : this.zero);
      const walking = p.state === 'walk';
      const sw = walking ? Math.sin(p.phase) * (p.run ? 0.95 : 0.6) : 0;
      const idle = walking ? 0 : Math.sin(t * 1.3 + p.i) * 0.08;
      this.limb(M.legL, p.i, -0.12, 0.85, sw);
      this.limb(M.legR, p.i, 0.12, 0.85, -sw);
      this.limb(M.armL, p.i, -0.31, 1.42, -sw * 0.8 + idle);
      this.limb(M.armR, p.i, 0.31, 1.42, sw * 0.8 - idle);
    }
    for (const m of Object.values(M)) m.instanceMatrix.needsUpdate = true;
  }

  limb(mesh, i, x, y, angle) {
    this.tmp.makeRotationX(angle).setPosition(x, y, 0);
    this.m4.multiplyMatrices(this.base, this.tmp);
    mesh.setMatrixAt(i, this.m4);
  }

  /** Visible students as [x, y] for traffic to yield to. */
  walkers() { return this.people.filter((p) => p.state === 'walk'); }

  nearest(x, y, maxD = 3) {
    let best = null, bd = maxD;
    for (const p of this.people) {
      if (!p.visible) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  line(p, hours) {
    const where = p.target?.name || 'campus';
    const r = rnd(p.i + Math.floor(hours * 4));
    const lines = {
      class: [`Running to class in ${where}.`, `I have a lab in ${where} and I'm late.`, `Quiz in ${where}. Wish me luck.`],
      dining: [`Grabbing food at ${where}.`, `Lunch at ${where}, want to come?`],
      library: [`Studying at ${where} till it closes.`, `Group project at ${where}. Again.`],
      hangout: ['Just hanging out. Go Pack!', 'Have you seen what they painted in the Tunnel?', 'Nice day to sit outside.'],
      gym: [`Heading to ${where} for a workout.`, 'Leg day.'],
      jog: ['On a run, can\'t stop!', 'Three more miles.'],
      home: [`Going back to ${where}.`, 'Done for the day.', `Heading home to ${where}.`],
    }[p.activity] || ['Go Pack!'];
    return `${p.name}: ${pick(lines, r)}`;
  }

  counts() {
    const c = { walking: 0, inside: 0, hangout: 0 };
    for (const p of this.people) c[p.state === 'walk' ? 'walking' : p.state === 'hang' ? 'hangout' : 'inside']++;
    return c;
  }
}

const UPV = new THREE.Vector3(0, 1, 0);
