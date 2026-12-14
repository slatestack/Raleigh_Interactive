// Vehicles: AI traffic on the real road network (instanced), campus buses you can ride,
// and your own car with arcade driving and building collision.
// Map metres: x east, y north. Models face -z; yaw for map direction (dx, dy) = atan2(-dx, dy).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pointAlong } from './network.js';

const CAR_COLORS = [0xcc0000, 0xf2f2f2, 0x1d1d1f, 0x8a9199, 0x2a4d8f, 0x3f6b3a, 0xd9b44a, 0x6b2b2b, 0xb0b5ba, 0x14304f];
const SPEED = { primary: 14, secondary: 12.5, tertiary: 11, residential: 8.5, unclassified: 8, living_street: 5, service: 5, unknown: 7 };
const UP = new THREE.Vector3(0, 1, 0);
function rnd(i) { const s = Math.sin(i * 57.3 + 7.7) * 43758.5453; return s - Math.floor(s); }
export const yawOf = (dx, dy) => Math.atan2(-dx, dy);

function carGeometries() {
  const body = new THREE.BoxGeometry(1.9, 0.8, 4.4).translate(0, 0.72, 0);
  const cabin = new THREE.BoxGeometry(1.72, 0.72, 2.3).translate(0, 1.47, 0.25);
  const wheel = (x, z) => new THREE.CylinderGeometry(0.36, 0.36, 0.26, 10).rotateZ(Math.PI / 2).translate(x, 0.36, z);
  const wheels = mergeGeometries([wheel(-0.92, -1.4), wheel(0.92, -1.4), wheel(-0.92, 1.45), wheel(0.92, 1.45)]);
  const lights = mergeGeometries([new THREE.BoxGeometry(0.42, 0.16, 0.05).translate(-0.62, 0.86, -2.21),
    new THREE.BoxGeometry(0.42, 0.16, 0.05).translate(0.62, 0.86, -2.21)]);
  return { body, cabin, wheels, lights };
}

export function makeCarModel(color = 0xcc0000, stripe = true) {
  const g = new THREE.Group();
  const geo = carGeometries();
  const add = (geom, mat) => { const m = new THREE.Mesh(geom, mat); m.castShadow = true; g.add(m); return m; };
  add(geo.body, new THREE.MeshLambertMaterial({ color }));
  add(geo.cabin, new THREE.MeshLambertMaterial({ color: 0x27313b }));
  add(geo.wheels, new THREE.MeshLambertMaterial({ color: 0x1a1a1a }));
  if (stripe) add(new THREE.BoxGeometry(0.5, 0.02, 4.42).translate(0, 1.13, 0), new THREE.MeshLambertMaterial({ color: 0xffffff }));
  const lights = add(geo.lights, new THREE.MeshBasicMaterial({ color: 0xfff1c4 }));
  g.userData.lights = lights;
  return g;
}

function makeBusModel(n) {
  const g = new THREE.Group();
  const add = (geom, color, basic = false) => {
    const m = new THREE.Mesh(geom, basic ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshLambertMaterial({ color }));
    m.castShadow = true; g.add(m); return m;
  };
  add(new THREE.BoxGeometry(2.55, 2.5, 12).translate(0, 1.75, 0), 0xcc0000);
  add(new THREE.BoxGeometry(2.6, 0.9, 10.6).translate(0, 2.25, 0.3), 0x22303a);   // window band
  add(new THREE.BoxGeometry(2.5, 0.25, 11.8).translate(0, 3.1, 0), 0xf4f1ec);      // white roof
  add(new THREE.BoxGeometry(2.3, 1.1, 0.08).translate(0, 2.2, -6.02), 0x22303a);  // windshield
  const wheel = (x, z) => new THREE.CylinderGeometry(0.5, 0.5, 0.3, 12).rotateZ(Math.PI / 2).translate(x, 0.5, z);
  add(mergeGeometries([wheel(-1.2, -4), wheel(1.2, -4), wheel(-1.2, 3.8), wheel(1.2, 3.8)]), 0x1a1a1a);
  // destination sign
  const c = document.createElement('canvas'); c.width = 256; c.height = 40;
  const x = c.getContext('2d');
  x.fillStyle = '#111'; x.fillRect(0, 0, 256, 40);
  x.fillStyle = '#ffb000'; x.font = 'bold 26px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(`CAMPUS ${n}`, 128, 21);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.3), new THREE.MeshBasicMaterial({ map: tex }));
  sign.position.set(0, 2.85, -6.07); sign.rotation.y = Math.PI;
  g.add(sign);
  const lights = add(mergeGeometries([new THREE.BoxGeometry(0.4, 0.2, 0.05).translate(-0.9, 0.9, -6.02),
    new THREE.BoxGeometry(0.4, 0.2, 0.05).translate(0.9, 0.9, -6.02)]), 0xfff1c4, true);
  g.userData.lights = lights;
  return g;
}

/** An agent that follows the road graph: edge by edge, choosing a turn at each junction. */
class Driver {
  constructor(net, seed, lane = true) {
    this.net = net; this.seed = seed; this.lane = lane;
    const nodes = net.mainNodes;
    const n = nodes[Math.floor(rnd(seed) * nodes.length)];
    this.enter(n, -1);
    this.s = rnd(seed + 1) * this.len;
    this.v = 0; this.x = 0; this.y = 0; this.dx = 1; this.dy = 0;
    this.place();
  }
  enter(node, cameFrom) {
    const N = this.net.nodes[node];
    let options = N.edges.filter((e) => e !== cameFrom);
    if (!options.length) options = N.edges;
    // prefer carrying on roughly straight
    let e = options[Math.floor(rnd(this.seed * 13.1 + node) * options.length)];
    if (cameFrom >= 0 && options.length > 1 && rnd(this.seed + node * 0.7) < 0.55) {
      let best = Infinity;
      for (const o of options) {
        const pts = this.net.edgePoints(o, node);
        const ang = Math.atan2(pts[3] - pts[1], pts[2] - pts[0]);
        const d = Math.abs(((ang - this.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
        if (d < best) { best = d; e = o; }
      }
    }
    this.e = e; this.from = node;
    this.pts = this.net.edgePoints(e, node);
    this.len = this.net.edges[e].len;
    this.item = this.net.edges[e].item;
    this.limit = SPEED[this.item.c] ?? 8;
    this.s = 0;
    this.seed += 1;
  }
  place() {
    const [x, y, dx, dy] = pointAlong(this.pts, this.s);
    const off = this.lane && this.item.w >= 6 ? Math.min(this.item.w / 4, 2.6) : 0;
    this.x = x + dy * off; this.y = y - dx * off;
    this.dx = dx; this.dy = dy;
    this.heading = Math.atan2(dy, dx);
  }
  advance(dist) {
    this.s += dist;
    while (this.s > this.len) {
      const over = this.s - this.len;
      const to = this.net.other(this.e, this.from);
      this.enter(to, this.e);
      this.s = over;
    }
    this.place();
  }
}

export class Traffic {
  constructor(world, scene, driveNet, busNet, count, buses = 4) {
    this.world = world; this.scene = scene;
    const geo = carGeometries();
    const lam = (c) => new THREE.MeshLambertMaterial({ color: c });
    const mk = (g, m) => { const x = new THREE.InstancedMesh(g, m, count); x.castShadow = true; x.frustumCulled = false; scene.add(x); return x; };
    this.inst = { body: mk(geo.body, lam(0xffffff)), cabin: mk(geo.cabin, lam(0x27313b)), wheels: mk(geo.wheels, lam(0x1a1a1a)),
      lights: mk(geo.lights, new THREE.MeshBasicMaterial({ color: 0xfff1c4 })) };
    const col = new THREE.Color();
    this.cars = [];
    if (driveNet.mainNodes.length) {
      for (let i = 0; i < count; i++) {
        this.inst.body.setColorAt(i, col.set(CAR_COLORS[Math.floor(rnd(i + 3) * CAR_COLORS.length)]));
        const d = new Driver(driveNet, i * 17 + 5);
        d.v = d.limit * 0.6;
        this.cars.push(d);
      }
      this.inst.body.instanceColor.needsUpdate = true;
    }
    this.buses = [];
    if (busNet.mainNodes.length) {
      for (let b = 0; b < buses; b++) {
        const d = new Driver(busNet, 900 + b * 31);
        d.limit = Math.min(d.limit, 10);
        d.model = makeBusModel(b + 1);
        d.stopIn = 150 + rnd(b) * 250; d.stopped = 0; d.isBus = true; d.n = b + 1;
        scene.add(d.model);
        this.buses.push(d);
      }
    }
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.p = new THREE.Vector3(); this.one = new THREE.Vector3(1, 1, 1);
  }

  /** obstacles: [{x, y}] (player, player car, walkers) that traffic must not hit. */
  update(dt, obstacles, night) {
    const all = this.cars.concat(this.buses);
    for (const c of all) {
      let gap = Infinity;
      const look = c.isBus ? 18 : 14, width = c.isBus ? 2.4 : 2.0;
      const test = (ox, oy, extra = 0) => {
        const rx = ox - c.x, ry = oy - c.y;
        const along = rx * c.dx + ry * c.dy;
        if (along <= 0.5 || along > look + extra) return;
        const lat = Math.abs(rx * c.dy - ry * c.dx);
        if (lat < width) gap = Math.min(gap, along - extra);
      };
      for (const o of all) if (o !== c) test(o.x, o.y, o.isBus ? 6 : 2.5);
      for (const o of obstacles) test(o.x, o.y, o.r || 0);
      let target = c.limit;
      if (gap < Infinity) target = Math.min(target, Math.max(0, (gap - (c.isBus ? 7 : 5)) * 1.1));
      if (c.isBus) {
        if (c.stopped > 0) { c.stopped -= dt; target = 0; }
        else if (c.stopIn <= 0) { target = 0; if (c.v < 0.3) { c.stopped = 8; c.stopIn = 280 + rnd(c.seed) * 260; } }
      }
      const a = target > c.v ? 2.6 : 7;
      c.v += Math.max(-a * dt, Math.min(a * dt, target - c.v));
      const dist = c.v * dt;
      c.advance(dist);
      if (c.isBus) c.stopIn -= dist;
    }
    this.cars.forEach((c, i) => {
      this.q.setFromAxisAngle(UP, yawOf(c.dx, c.dy));
      this.m.compose(this.p.set(c.x, -0.02, -c.y), this.q, this.one);
      for (const k of ['body', 'cabin', 'wheels', 'lights']) this.inst[k].setMatrixAt(i, this.m);
    });
    for (const k of ['body', 'cabin', 'wheels', 'lights']) this.inst[k].instanceMatrix.needsUpdate = true;
    this.inst.lights.visible = night > 0.3;
    for (const b of this.buses) {
      b.model.position.set(b.x, -0.02, -b.y);
      b.model.rotation.y = yawOf(b.dx, b.dy);
      b.model.userData.lights.visible = night > 0.3;
    }
  }

  nearestBus(x, y, maxD) {
    let best = null, bd = maxD;
    for (const b of this.buses) { const d = Math.hypot(b.x - x, b.y - y); if (d < bd) { bd = d; best = b; } }
    return best;
  }
}

/** The player's own car. */
export class PlayerCar {
  constructor(world, scene) {
    this.world = world;
    this.model = makeCarModel(0xcc0000, true);
    this.model.visible = false;
    scene.add(this.model);
    this.x = 0; this.y = 0; this.ang = 0; this.v = 0; this.placed = false;
  }
  get dx() { return Math.cos(this.ang); }
  get dy() { return Math.sin(this.ang); }
  /** Park next to (x, y) facing compass heading; tries a few spots that are not inside buildings. */
  summon(x, y, headingDeg) {
    const h = (headingDeg * Math.PI) / 180;
    const fx = Math.sin(h), fy = Math.cos(h); // compass heading -> map direction
    const rx = fy, ry = -fx;
    for (const [a, b] of [[3.2, 0], [-3.2, 0], [0, -6], [0, 6], [5, 4], [-5, 4]]) {
      const cx = x + rx * a + fx * b, cy = y + ry * a + fy * b;
      if (!this.blocked(cx, cy, Math.atan2(fy, fx))) {
        this.x = cx; this.y = cy; this.ang = Math.atan2(fy, fx); this.v = 0;
        this.placed = true; this.model.visible = true; this.sync();
        return true;
      }
    }
    return false;
  }
  blocked(x, y, ang) {
    for (const k of [-1.6, 0, 1.6]) if (this.world.isBlocked(x + Math.cos(ang) * k, y + Math.sin(ang) * k, 1.1)) return true;
    return false;
  }
  update(dt, input, others) {
    const throttle = input.forward ? 1 : 0, brake = input.back ? 1 : 0;
    const steer = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const max = input.sprint ? 34 : 22;
    if (throttle) this.v = Math.min(max, this.v + (input.sprint ? 13 : 8.5) * dt);
    if (brake) this.v = this.v > 0.5 ? this.v - 18 * dt : Math.max(-7, this.v - 5 * dt);
    if (!throttle && !brake) this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), (2.2 + 0.012 * this.v * this.v) * dt);
    if (input.jump) this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), 14 * dt);
    if (this.v > max) this.v = Math.max(max, this.v - 10 * dt);
    const grip = Math.min(1, Math.abs(this.v) / 5) * (1 - 0.45 * Math.min(1, Math.abs(this.v) / 34));
    this.ang -= steer * 1.7 * grip * Math.sign(this.v || 1) * dt;
    const steps = Math.max(1, Math.ceil((Math.abs(this.v) * dt) / 0.4));
    let hit = false;
    for (let i = 0; i < steps; i++) {
      this.x += (this.dx * this.v * dt) / steps;
      this.y += (this.dy * this.v * dt) / steps;
      hit = this.collide(others) || hit;
    }
    if (hit && Math.abs(this.v) > 2) this.v *= -0.3;
    else if (hit) this.v *= 0.5;
    this.sync();
    return hit;
  }
  /** Push out of building walls (three circles along the car) and other vehicles. */
  collide(others) {
    const r = 1.05;
    let hit = false;
    for (const k of [-1.55, 0, 1.55]) {
      let px = this.x + this.dx * k, py = this.y + this.dy * k;
      const near = this.world.edgeGrid.query(px - r - 1, py - r - 1, px + r + 1, py + r + 1);
      for (const e of near) {
        if (e.h < 0.5) continue;
        const ex = e.bx - e.ax, ey = e.by - e.ay, l2 = ex * ex + ey * ey;
        if (l2 < 1e-6) continue;
        const t = Math.max(0, Math.min(1, ((px - e.ax) * ex + (py - e.ay) * ey) / l2));
        const cx = e.ax + t * ex, cy = e.ay + t * ey;
        const dx = px - cx, dy = py - cy, d = Math.hypot(dx, dy);
        if (d < r && d > 1e-5) {
          const push = r - d;
          this.x += (dx / d) * push; this.y += (dy / d) * push;
          px += (dx / d) * push; py += (dy / d) * push;
          hit = true;
        }
      }
    }
    for (const o of others) {
      const rr = o.isBus ? 3.4 : 2.3;
      const dx = this.x - o.x, dy = this.y - o.y, d = Math.hypot(dx, dy);
      if (d < rr && d > 1e-3) { this.x += (dx / d) * (rr - d); this.y += (dy / d) * (rr - d); hit = true; }
    }
    return hit;
  }
  sync() {
    this.model.position.set(this.x, -0.02, -this.y);
    this.model.rotation.y = yawOf(this.dx, this.dy);
  }
}
