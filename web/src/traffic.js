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

/** Extrude a side profile (points as [along, up], front = negative along) to a given width. */
function profile(points, width, bevel = 0.07) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    if (p.length === 4) shape.quadraticCurveTo(p[0], p[1], p[2], p[3]);
    else shape.lineTo(p[0], p[1]);
  }
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: width - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 8 });
  g.rotateY(-Math.PI / 2);                 // shape x -> model z (length), extrusion -> model x
  g.translate((width - 2 * bevel) / 2, 0, 0);
  g.computeVertexNormals();
  return g;
}

function paintGeo(geo, c) {
  const n = geo.attributes.position.count;
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(c), 3));
  return geo;
}

let carCache = null;
function carGeometries() {
  if (carCache) return carCache;
  // side silhouette: bumper, hood, windshield, roof, rear window, trunk
  const body = profile([
    [-2.15, 0.3], [-2.28, 0.32, -2.28, 0.58], [-2.25, 0.8, -2.0, 0.85], [-1.05, 0.95],
    [-0.38, 1.4], [-0.25, 1.47, -0.05, 1.47], [0.65, 1.47], [0.85, 1.46, 0.95, 1.36],
    [1.55, 1.0], [2.12, 0.96], [2.3, 0.92, 2.27, 0.6], [2.25, 0.32, 2.12, 0.3],
  ], 1.84);
  // tinted glass: wraps the cabin slightly outside the body so it shows on every side
  const cabin = profile([
    [-1.08, 0.93], [-0.42, 1.43], [-0.3, 1.38], [0.72, 1.38], [0.9, 1.43], [1.6, 1.0], [1.5, 0.95],
  ], 1.9, 0);
  const wheel = (x, z) => [
    paintGeo(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 20).rotateZ(Math.PI / 2).translate(x, 0.34, z), 0.14),
    paintGeo(new THREE.CylinderGeometry(0.2, 0.2, 0.25, 16).rotateZ(Math.PI / 2).translate(x, 0.34, z), 0.78),
  ];
  const wheels = mergeGeometries([...wheel(-0.86, -1.38), ...wheel(0.86, -1.38), ...wheel(-0.86, 1.42), ...wheel(0.86, 1.42)]);
  const lamp = (x) => new THREE.CapsuleGeometry(0.09, 0.22, 3, 8).rotateZ(Math.PI / 2).translate(x, 0.72, -2.24);
  const lights = mergeGeometries([lamp(-0.6), lamp(0.6)]);
  carCache = { body, cabin, wheels, lights };
  for (const g of Object.values(carCache)) g.userData.shared = true; // never disposed
  return carCache;
}

export function makeCarModel(color = 0xcc0000, stripe = true) {
  const g = new THREE.Group();
  const geo = carGeometries();
  const add = (geom, mat) => { const m = new THREE.Mesh(geom, mat); m.castShadow = true; g.add(m); return m; };
  add(geo.body, new THREE.MeshLambertMaterial({ color }));
  add(geo.cabin, new THREE.MeshLambertMaterial({ color: 0x1f2a33 }));
  add(geo.wheels, new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true }));
  if (stripe) {
    for (const x of [-0.16, 0.16]) add(new THREE.BoxGeometry(0.14, 0.02, 1.2).translate(x, 0.965, -1.6).rotateX(0), new THREE.MeshLambertMaterial({ color: 0xffffff }));
  }
  const lights = add(geo.lights, new THREE.MeshBasicMaterial({ color: 0xfff1c4 }));
  g.userData.lights = lights;
  return g;
}

function makeBusModel(n) {
  const g = new THREE.Group();
  const add = (geom, color, basic = false) => {
    const m = new THREE.Mesh(geom, basic ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshLambertMaterial({ color, vertexColors: !!geom.attributes.color }));
    m.castShadow = true; g.add(m); return m;
  };
  add(profile([[-5.95, 0.32], [-6.05, 0.32, -6.05, 0.6], [-6.1, 2.6], [-6.05, 3.2, -5.6, 3.22], [5.7, 3.22], [6.05, 3.2, 6.05, 2.8], [6.05, 0.6], [6.05, 0.32, 5.9, 0.32]], 2.55, 0.1), 0xcc0000);
  add(profile([[-6.16, 1.35], [-6.17, 2.85], [5.55, 2.85], [5.55, 1.75], [-4.9, 1.75], [-5.2, 1.35]], 2.62, 0), 0x1c2731);   // windshield + window band
  add(new THREE.BoxGeometry(2.3, 0.08, 11.2).translate(0, 3.27, 0), 0xf4f1ec);       // white roof
  add(new THREE.BoxGeometry(2.62, 0.28, 11.6).translate(0, 0.62, 0), 0xf4f1ec);      // white skirt stripe
  const wheel = (x, z) => [
    paintGeo(new THREE.CylinderGeometry(0.5, 0.5, 0.3, 22).rotateZ(Math.PI / 2).translate(x, 0.5, z), 0.14),
    paintGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.31, 16).rotateZ(Math.PI / 2).translate(x, 0.5, z), 0.75),
  ];
  add(mergeGeometries([...wheel(-1.16, -4), ...wheel(1.16, -4), ...wheel(-1.16, 3.8), ...wheel(1.16, 3.8)]), 0xffffff);
  // destination sign
  const c = document.createElement('canvas'); c.width = 256; c.height = 40;
  const x = c.getContext('2d');
  x.fillStyle = '#111'; x.fillRect(0, 0, 256, 40);
  x.fillStyle = '#ffb000'; x.font = 'bold 26px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(`CAMPUS ${n}`, 128, 21);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.3), new THREE.MeshBasicMaterial({ map: tex }));
  sign.position.set(0, 2.98, -6.2); sign.rotation.y = Math.PI;
  g.add(sign);
  const lamp = (lx) => new THREE.CapsuleGeometry(0.11, 0.3, 3, 8).rotateZ(Math.PI / 2).translate(lx, 0.95, -6.13);
  const lights = add(mergeGeometries([lamp(-0.85), lamp(0.85)]), 0xfff1c4, true);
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
    this.inst = { body: mk(geo.body, lam(0xffffff)), cabin: mk(geo.cabin, lam(0x1f2a33)), wheels: mk(geo.wheels, new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true })),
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
    this.cars.forEach((c, i) => {
      const [gz, pitch] = this.slope(c.x, c.y, c.dx, c.dy, 1.6);
      this.q.setFromEuler(this.e.set(pitch, yawOf(c.dx, c.dy), 0, 'YXZ'));
      this.m.compose(this.p.set(c.x, gz, -c.y), this.q, this.one);
      for (const k of ['body', 'cabin', 'wheels', 'lights']) this.inst[k].setMatrixAt(i, this.m);
    });
    for (const k of ['body', 'cabin', 'wheels', 'lights']) this.inst[k].instanceMatrix.needsUpdate = true;
    this.inst.lights.visible = night > 0.3;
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
    return [(ahead + behind) / 2 - 0.02, Math.atan2(ahead - behind, 2 * half)];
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
    const g = this.world.ground;
    const ahead = g(this.x + this.dx * 1.6, this.y + this.dy * 1.6), behind = g(this.x - this.dx * 1.6, this.y - this.dy * 1.6);
    this.model.position.set(this.x, (ahead + behind) / 2 - 0.02, -this.y);
    this.model.rotation.set(Math.atan2(ahead - behind, 3.2), yawOf(this.dx, this.dy), 0, 'YXZ');
  }
}
