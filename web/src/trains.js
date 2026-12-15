// Trains on the railroad through campus: freight (two locomotives and a mixed consist) and
// passenger trains run end to end along the main line, alternating direction, with level
// crossings whose lights flash and gates drop while a train is near. Cars and buses stop
// at lowered gates. Map metres: x east, y north. Models face -z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Network } from './network.js';
import { paint } from './vehicles.js';

const SPEED = 19;            // m/s (about 42 mph)
const box = (sx, sy, sz, x, y, z) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);
const cyl = (r, len, x, y, z, seg = 14) => new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2).translate(x, y, z);

function trucks(L, out, color = 0x1b1b1b) {
  for (const z of [-L / 2 + 2.6, L / 2 - 2.6]) {
    out.push(paint(box(2.5, 0.55, 3.0, 0, 0.75, z), color));
    for (const dz of [-1.0, 1.0]) for (const x of [-0.75, 0.75]) out.push(paint(new THREE.CylinderGeometry(0.46, 0.46, 0.14, 14).rotateZ(Math.PI / 2).translate(x, 0.46, z + dz), 0x2b2b2b));
  }
}

/** Vehicle geometries by type, each one merged mesh with vertex colours. */
const GEO = {};
function geometry(type) {
  if (GEO[type]) return GEO[type];
  const P = [];
  let L = 17;
  if (type === 'loco' || type === 'loco2') {
    L = 22;
    const body = type === 'loco' ? 0x1f2d44 : 0x262626, stripe = type === 'loco' ? 0xd9b44a : 0xe8e8e8;
    P.push(paint(box(3.1, 0.45, L, 0, 1.35, 0), 0x202020));                     // deck
    P.push(paint(box(2.6, 2.9, L - 7.5, 0, 3.0, 2.6), body));                   // long hood
    P.push(paint(box(3.1, 3.2, 3.6, 0, 3.15, -L / 2 + 4.6), body));             // cab
    P.push(paint(box(3.12, 0.9, 3.0, 0, 4.0, -L / 2 + 4.6), 0x10151c));         // cab windows band
    P.push(paint(box(2.4, 1.6, 2.6, 0, 2.4, -L / 2 + 1.6), body));              // short nose
    P.push(paint(box(3.14, 0.3, L - 0.2, 0, 1.75, 0), stripe));                 // side stripe
    P.push(paint(box(2.0, 0.35, 0.05, 0, 2.9, -L / 2 + 0.28), stripe));         // nose stripe
    P.push(paint(box(1.4, 1.0, 5.0, 0, 0.95, 0), 0x333333));                    // fuel tank
    P.push(paint(box(1.2, 0.5, 2.2, 0, 4.7, 5.5), 0x333333));                   // radiator fans
    P.push(paint(box(0.5, 0.3, 0.06, 0, 3.0, -L / 2 + 0.3), 0xfff3c4));         // headlight
    for (const x of [-1.5, 1.5]) P.push(paint(box(0.05, 0.9, L - 6, x, 2.15, 2.0), 0xd9d9d9)); // handrails
    trucks(L, P);
  } else if (type === 'box') {
    P.push(paint(box(3.1, 3.6, L, 0, 3.0, 0), 0x7a3324));
    P.push(paint(box(3.14, 2.9, 2.8, 0, 2.75, 0), 0x6a2b1e));                    // door
    P.push(paint(box(3.0, 0.3, L, 0, 1.1, 0), 0x222222));
    trucks(L, P);
  } else if (type === 'hopper') {
    L = 18;
    P.push(paint(box(3.1, 2.4, L - 1, 0, 3.3, 0), 0x9a9c9e));
    P.push(paint(new THREE.CylinderGeometry(1.55, 1.55, L - 1, 16, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2 * 0).translate(0, 4.5, 0), 0x9a9c9e));
    for (const z of [-4.5, 0, 4.5]) P.push(paint(new THREE.ConeGeometry(1.2, 1.3, 4).rotateX(Math.PI).rotateY(Math.PI / 4).translate(0, 1.6, z), 0x8a8c8e));
    P.push(paint(box(3.0, 0.3, L, 0, 1.1, 0), 0x222222));
    trucks(L, P);
  } else if (type === 'tank') {
    L = 18;
    P.push(paint(cyl(1.45, L - 1.5, 0, 3.0, 0, 18), 0x1c1c1c));
    for (const z of [-(L - 1.5) / 2, (L - 1.5) / 2]) P.push(paint(new THREE.SphereGeometry(1.45, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(z < 0 ? -Math.PI / 2 : Math.PI / 2).scale(1, 1, 0.35).translate(0, 3.0, z), 0x1c1c1c));
    P.push(paint(box(0.9, 0.4, 0.9, 0, 4.6, 0), 0x2a2a2a));
    P.push(paint(box(3.0, 0.3, L, 0, 1.1, 0), 0x222222));
    trucks(L, P);
  } else if (type === 'stack') {
    L = 20;
    P.push(paint(box(2.9, 0.5, L, 0, 1.2, 0), 0x3a3a3a));
    const cols = [0x2a5d9f, 0xb03a2e, 0x3f7f4f, 0xd9a13b, 0x8a8f96];
    for (const [z, k] of [[-4.6, 0], [4.6, 1]]) {
      P.push(paint(box(2.5, 2.6, 9.0, 0, 2.75, z), cols[(k * 3 + 1) % 5]));
      for (let r = -4; r <= 4; r += 0.6) P.push(paint(box(2.52, 2.5, 0.06, 0, 2.75, z + r), 0x000000 + ((cols[(k * 3 + 1) % 5] >> 1) & 0x7f7f7f)));
    }
    trucks(L, P);
  } else if (type === 'coach' || type === 'cab') {
    L = 25;
    P.push(paint(box(3.1, 3.4, L, 0, 3.0, 0), 0xb8bcc2));
    P.push(paint(box(3.12, 0.85, L - 1.2, 0, 3.4, 0), 0x1a2129));               // window band
    P.push(paint(box(3.13, 0.18, L - 0.4, 0, 2.7, 0), 0x2a4d8f));               // blue stripe
    P.push(paint(box(3.13, 0.12, L - 0.4, 0, 2.5, 0), 0xb0302a));               // red stripe
    P.push(paint(box(2.9, 0.25, L, 0, 4.8, 0), 0x9aa0a6));                      // roof
    for (const z of [-L / 2 + 1.6, L / 2 - 1.6]) P.push(paint(box(3.14, 2.4, 1.0, 0, 2.4, z), 0x8a9096)); // doors
    if (type === 'cab') {
      P.push(paint(box(2.6, 0.9, 0.05, 0, 3.9, -L / 2 - 0.02), 0x10151c));
      P.push(paint(box(0.5, 0.3, 0.06, 0, 2.4, -L / 2 - 0.03), 0xfff3c4));
    }
    trucks(L, P, 0x2b2b2b);
  }
  const g = mergeGeometries(P);
  g.userData.shared = true;
  GEO[type] = { g, L };
  return GEO[type];
}

/** Sample a polyline at arc length s, extending straight past either end. */
function along(route, s) {
  const { p, cum, total } = route;
  if (s <= 0) {
    const dx = p[2] - p[0], dy = p[3] - p[1], l = Math.hypot(dx, dy) || 1;
    return [p[0] + (dx / l) * s, p[1] + (dy / l) * s];
  }
  if (s >= total) {
    const n = p.length;
    const dx = p[n - 2] - p[n - 4], dy = p[n - 1] - p[n - 3], l = Math.hypot(dx, dy) || 1;
    return [p[n - 2] + (dx / l) * (s - total), p[n - 1] + (dy / l) * (s - total)];
  }
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
  const t = (s - cum[lo]) / Math.max(1e-6, cum[lo + 1] - cum[lo]);
  return [p[lo * 2] + (p[lo * 2 + 2] - p[lo * 2]) * t, p[lo * 2 + 1] + (p[lo * 2 + 3] - p[lo * 2 + 1]) * t];
}

function segHit(a, b, c, d) {
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

export class Trains {
  constructor(world, scene, roads) {
    this.world = world; this.scene = scene;
    this.material = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
    this.vehicles = [];
    this.wait = 20; this.dir = 1; this.trip = 0; this.s = 0;
    this.events = [];
    this.route = this.mainLine(roads.filter((r) => r.k === 'rail'));
    this.crossings = [];
    if (this.route) this.buildCrossings(roads.filter((r) => r.k === 'road' && r.w >= 4));
  }

  /** The longest run of track: the farthest pair of nodes in the rail network. */
  mainLine(rails) {
    if (!rails.length) return null;
    const net = new Network(rails);
    const far = (s) => {
      const dist = new Map([[s, 0]]), q = [s];
      // Dijkstra-lite: networks are small, a relaxing BFS is fine
      while (q.length) {
        const n = q.shift();
        for (const e of net.nodes[n].edges) {
          const o = net.other(e, n), d = dist.get(n) + net.edges[e].len;
          if (d < (dist.get(o) ?? Infinity)) { dist.set(o, d); q.push(o); }
        }
      }
      let best = s, bd = -1;
      for (const [n, d] of dist) if (d > bd) { bd = d; best = n; }
      return best;
    };
    const start = net.nodes.findIndex((n, i) => net.comp[i] === net.main);
    if (start < 0) return null;
    const a = far(start), b = far(a);
    const p = net.route(a, b);
    if (!p || p.length < 4) return null;
    const cum = [0];
    for (let i = 2; i < p.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
    return { p, cum, total: cum[cum.length - 1] };
  }

  buildCrossings(roads) {
    const { p, cum } = this.route;
    const seen = [];
    for (const r of roads) {
      const q = r.p;
      for (let j = 0; j < q.length - 2; j += 2) {
        for (let i = 0; i < p.length - 2; i += 2) {
          const t = segHit([p[i], p[i + 1]], [p[i + 2], p[i + 3]], [q[j], q[j + 1]], [q[j + 2], q[j + 3]]);
          if (t === null) continue;
          const x = p[i] + (p[i + 2] - p[i]) * t, y = p[i + 1] + (p[i + 3] - p[i + 1]) * t;
          if (seen.some((c) => Math.hypot(c.x - x, c.y - y) < 15)) continue;
          const l = Math.hypot(q[j + 2] - q[j], q[j + 3] - q[j + 1]) || 1;
          const c = { x, y, s: cum[i / 2] + t * (cum[i / 2 + 1] - cum[i / 2]), rx: (q[j + 2] - q[j]) / l, ry: (q[j + 3] - q[j + 1]) / l, w: r.w, active: false, gate: 0, horned: -1 };
          seen.push(c);
          this.crossings.push(c);
          this.buildSignals(c);
        }
      }
    }
  }

  /** Two signal masts (one per approach) with crossbucks, flashing lights and a gate arm. */
  buildSignals(c) {
    const g = this.world.terrain ? (x, y) => this.world.terrain.natural(x, y) : () => 0;
    const lampMats = [0, 1].map(() => new THREE.MeshLambertMaterial({ color: 0x3a0a0a, emissive: 0xff1a1a, emissiveIntensity: 0 }));
    c.lamps = lampMats; c.arms = [];
    const pole = new THREE.MeshLambertMaterial({ color: 0xd8d8d8 }), dark = new THREE.MeshLambertMaterial({ color: 0x1a1a1a });
    const white = new THREE.MeshLambertMaterial({ color: 0xf4f4f4 }), stripe = new THREE.MeshLambertMaterial({ color: 0xc81e1e });
    for (const sgn of [-1, 1]) {
      // approach from -sgn along the road; mast on that approach's right-hand side, 6 m before the track
      const ax = -sgn * c.rx, ay = -sgn * c.ry;                // direction from crossing back up the approach
      const nx = sgn * c.ry, ny = -sgn * c.rx;                 // right side for traffic heading toward the track
      const mx = c.x + ax * 6 + nx * (c.w / 2 + 1.1), my = c.y + ay * 6 + ny * (c.w / 2 + 1.1);
      const grp = new THREE.Group();
      grp.position.set(mx, g(mx, my), -my);
      grp.rotation.y = Math.atan2(-ax, ay);                     // local -z faces approaching traffic
      grp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 4.4, 8).translate(0, 2.2, 0), pole));
      for (const r of [0.6, -0.6]) grp.add(new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.26, 0.04).rotateZ(r).translate(0, 3.9, -0.12), white));
      grp.add(new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.12, 0.1).translate(0, 3.05, -0.12), dark));
      for (const [i, x] of [[0, -0.48], [1, 0.48]]) {
        grp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.08, 14).rotateX(Math.PI / 2).translate(x, 3.05, -0.22), dark));
        grp.add(new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8).translate(x, 3.05, -0.28), lampMats[i]));
      }
      grp.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5).translate(0, 0.25, 0), pole));
      // gate arm: pivots at 1.1 m, reaches across the approach lane toward the road centre
      const pivot = new THREE.Group();
      pivot.position.set(0.35, 1.1, 0);
      const armLen = Math.max(3, c.w / 2 + 0.4);
      for (let k = 0; k < armLen; k += 0.6) {
        const seg = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.12, 0.08).translate(k + 0.3, 0, 0), (k / 0.6) % 2 < 1 ? white : stripe);
        pivot.add(seg);
      }
      pivot.rotation.z = Math.PI / 2 * 0.95; // raised
      grp.add(pivot);
      c.arms.push(pivot);
      this.scene.add(grp);
    }
  }

  newTrip() {
    this.trip++;
    this.dir = this.trip % 2 ? 1 : -1;
    const freight = this.trip % 3 !== 0;
    const types = freight ? ['loco', 'loco2'] : ['loco'];
    if (freight) { const n = 9 + (this.trip * 7) % 7; for (let i = 0; i < n; i++) types.push(['box', 'hopper', 'tank', 'stack', 'box', 'hopper'][(i * 5 + this.trip) % 6]); }
    else types.push('coach', 'coach', 'coach', 'cab');
    for (const v of this.vehicles) this.scene.remove(v.mesh);
    this.vehicles = types.map((t) => {
      const { g, L } = geometry(t);
      const mesh = new THREE.Mesh(g, this.material);
      mesh.castShadow = true;
      this.scene.add(mesh);
      return { mesh, L, x: 0, y: 0, dx: 1, dy: 0 };
    });
    this.length = this.vehicles.reduce((a, v) => a + v.L + 1, 0);
    this.s = this.dir > 0 ? -150 : this.route.total + 150; // head position along the route
    for (const c of this.crossings) c.horned = -1;
    this.running = true;
  }

  /** Per frame. Returns what the sound needs about the nearest train and crossing. */
  update(dt, px, py) {
    this.events.length = 0;
    const R = this.route;
    if (!R) return null;
    if (!this.running) { this.wait -= dt; if (this.wait <= 0) this.newTrip(); }
    let nearest = Infinity, headDist = Infinity;
    if (this.running) {
      this.s += this.dir * SPEED * dt;
      let s = this.s;
      const ground = (x, y) => this.world.terrain.raw(x, y) + 0.22;
      for (const v of this.vehicles) {
        const f = along(R, s), b = along(R, s - this.dir * v.L);
        const dx = f[0] - b[0], dy = f[1] - b[1], l = Math.hypot(dx, dy) || 1;
        v.x = (f[0] + b[0]) / 2; v.y = (f[1] + b[1]) / 2; v.dx = dx / l; v.dy = dy / l;
        const gf = ground(f[0], f[1]), gb = ground(b[0], b[1]);
        v.mesh.position.set(v.x, (gf + gb) / 2, -v.y);
        v.mesh.rotation.set(Math.atan2(gf - gb, l), Math.atan2(-v.dx, v.dy), 0, 'YXZ');
        nearest = Math.min(nearest, segDist(px, py, f[0], f[1], b[0], b[1]));
        s -= this.dir * (v.L + 1);
      }
      const head = along(R, this.s);
      headDist = Math.hypot(head[0] - px, head[1] - py);
      // finished when the tail has left the far end
      const tail = this.s - this.dir * this.length;
      if ((this.dir > 0 && tail > R.total + 150) || (this.dir < 0 && tail < -150)) {
        this.running = false; this.wait = 35 + (this.trip * 13) % 40;
        for (const v of this.vehicles) this.scene.remove(v.mesh);
        this.vehicles = [];
      }
    }
    // crossings: active from 380 m before the head arrives until the tail has cleared
    let bell = Infinity;
    const lo = Math.min(this.s, this.s - this.dir * this.length), hi = Math.max(this.s, this.s - this.dir * this.length);
    for (const c of this.crossings) {
      const ahead = this.dir * (c.s - this.s); // metres until the head reaches it
      c.active = this.running && ((ahead > 0 && ahead < 380) || (c.s > lo - 8 && c.s < hi + 8));
      if (this.running && ahead > 0 && ahead < 320 && c.horned !== this.trip) { c.horned = this.trip; this.events.push('horn'); }
      c.gate += ((c.active ? 1 : 0) - c.gate) * Math.min(1, dt * 0.9);
      for (const arm of c.arms) arm.rotation.z = Math.PI / 2 * 0.95 * (1 - c.gate);
      const on = c.active && Math.floor(performance.now() / 500) % 2;
      c.lamps[0].emissiveIntensity = c.active ? (on ? 2 : 0) : 0;
      c.lamps[1].emissiveIntensity = c.active ? (on ? 0 : 2) : 0;
      if (c.active) bell = Math.min(bell, Math.hypot(c.x - px, c.y - py));
    }
    return { running: !!this.running, nearest, headDist, speed: this.running ? SPEED : 0, bell, events: this.events };
  }

  /** Points along the track at lowered crossings, so traffic stops short of them. */
  crossingObstacles(out) {
    if (!this.route) return out;
    for (const c of this.crossings) {
      if (c.gate < 0.3) continue;
      for (let k = -8; k <= 8; k += 2.5) {
        const [x, y] = along(this.route, c.s + k);
        out.push({ x, y, r: 2.5 });
      }
    }
    return out;
  }

  /** Circles along every train car near (x, y), for the player's car to bump into. */
  collisionPoints(x, y, range = 80, out = []) {
    for (const v of this.vehicles) {
      if (Math.hypot(v.x - x, v.y - y) > range + v.L) continue;
      for (let k = -v.L / 2 + 1.5; k <= v.L / 2 - 1.5; k += 2.5) out.push({ x: v.x + v.dx * k, y: v.y + v.dy * k, isBus: true, train: true });
    }
    return out;
  }

  /** Push a point (the player on foot) out of any train car; returns the new position or null. */
  pushOut(x, y, r = 0.5) {
    for (const v of this.vehicles) {
      const rx = x - v.x, ry = y - v.y;
      const a = rx * v.dx + ry * v.dy, lat = rx * v.dy - ry * v.dx;
      if (Math.abs(a) < v.L / 2 + 0.3 && Math.abs(lat) < 1.6 + r) {
        const side = lat >= 0 ? 1 : -1, need = 1.6 + r - Math.abs(lat);
        return [x + v.dy * side * need, y - v.dx * side * need];
      }
    }
    return null;
  }
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
