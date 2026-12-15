// Vehicles: AI traffic on the real road network (instanced), campus buses you can ride,
// and your own car with arcade driving and building collision.
// Map metres: x east, y north. Models face -z; yaw for map direction (dx, dy) = atan2(-dx, dy).
import * as THREE from 'three';
import { CAR_PARTS, carGeometries, carMaterials, makeBusModel, makeCarModel } from './vehicles.js';
import { pointAlong } from './network.js';

// luxury paint: gloss black, pearl white, silver, graphite, deep blue, burgundy, champagne, British green
const CAR_COLORS = [0x0d0e10, 0xeeeeea, 0xb4b9bf, 0x4a4e54, 0x14284a, 0x5a1420, 0xc8b48c, 0x1f3a2c, 0x0d0e10, 0xeeeeea, 0x8a9199];
const SPEED = { primary: 14, secondary: 12.5, tertiary: 11, residential: 8.5, unclassified: 8, living_street: 5, service: 5, unknown: 7 };
const UP = new THREE.Vector3(0, 1, 0);
function rnd(i) { const s = Math.sin(i * 57.3 + 7.7) * 43758.5453; return s - Math.floor(s); }
export const yawOf = (dx, dy) => Math.atan2(-dx, dy);

export { makeCarModel };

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
    // two luxury body styles, each one instanced set of meshes (6 draw calls per style)
    const kinds = ['sedan', 'suv'];
    this.sets = kinds.map((kind) => {
      const geo = carGeometries(kind, true), mat = carMaterials(0xffffff);
      const meshes = {};
      for (const k of CAR_PARTS) {
        const m = new THREE.InstancedMesh(geo[k], mat[k], Math.max(1, count));
        m.castShadow = k === 'body' || k === 'wheels';
        m.frustumCulled = false; m.count = 0;
        if (k === 'glass') m.renderOrder = 2;
        scene.add(m); meshes[k] = m;
      }
      return { kind, meshes, cars: [] };
    });
    const col = new THREE.Color();
    this.cars = [];
    if (driveNet.mainNodes.length) {
      for (let i = 0; i < count; i++) {
        const d = new Driver(driveNet, i * 17 + 5);
        d.v = d.limit * 0.6;
        const set = this.sets[rnd(i + 11) < 0.4 ? 1 : 0];
        d.slot = set.cars.length; set.cars.push(d);
        set.meshes.body.setColorAt(d.slot, col.set(CAR_COLORS[Math.floor(rnd(i + 3) * CAR_COLORS.length)]));
        this.cars.push(d);
      }
      for (const set of this.sets) {
        for (const k of CAR_PARTS) set.meshes[k].count = set.cars.length;
        if (set.meshes.body.instanceColor) set.meshes.body.instanceColor.needsUpdate = true;
      }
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
    this.e = new THREE.Euler();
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
    for (const set of this.sets) {
      set.cars.forEach((c, i) => {
        const [gz, pitch] = this.slope(c.x, c.y, c.dx, c.dy, 1.6);
        this.q.setFromEuler(this.e.set(pitch, yawOf(c.dx, c.dy), 0, 'YXZ'));
        this.m.compose(this.p.set(c.x, gz, -c.y), this.q, this.one);
        for (const k of CAR_PARTS) set.meshes[k].setMatrixAt(i, this.m);
      });
      for (const k of CAR_PARTS) set.meshes[k].instanceMatrix.needsUpdate = true;
      set.meshes.lights.visible = night > 0.3;
    }
    for (const b of this.buses) {
      const [gz, pitch] = this.slope(b.x, b.y, b.dx, b.dy, 4);
      b.model.position.set(b.x, gz, -b.y);
      b.model.rotation.set(pitch, yawOf(b.dx, b.dy), 0, 'YXZ');
      b.model.userData.lights.visible = night > 0.3;
    }
  }

  /** Ground height under a vehicle and its nose-up pitch from the ground ahead and behind. */
  slope(x, y, dx, dy, half) {
    const g = this.world.roadGround; // streets keep their natural grade beside the rail bank
    const ahead = g(x + dx * half, y + dy * half), behind = g(x - dx * half, y - dy * half);
    return [(ahead + behind) / 2 + 0.1, Math.atan2(ahead - behind, 2 * half)]; // on the road surface (12 cm above the ground)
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
    this.model = makeCarModel(0x9e0b16, 'sedan', false); // your car: Wolfpack red luxury sedan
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
    const g = this.world.ground;
    const ahead = g(this.x + this.dx * 1.6, this.y + this.dy * 1.6), behind = g(this.x - this.dx * 1.6, this.y - this.dy * 1.6);
    this.model.position.set(this.x, (ahead + behind) / 2 + 0.1, -this.y);
    this.model.rotation.set(Math.atan2(ahead - behind, 3.2), yawOf(this.dx, this.dy), 0, 'YXZ');
  }
}
