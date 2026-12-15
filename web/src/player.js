// Third-person student: a low-poly figure with a procedural walk, building collision,
// jumping, sprinting and a free-fly mode, plus the follow camera.
import * as THREE from 'three';
import { distToSeg, pointInRing } from './world.js';
import { animatePerson, makePerson } from './figure.js';

export { animatePerson, makePerson };

export const TUNING = {
  walk: 2.2, jog: 4.8, sprint: 8.5, fly: 28, flyFast: 90,
  accel: 14, turnRate: 12, jump: 5.2, gravity: 16, radius: 0.42,
  camDist: 7, camMin: 2.2, camMax: 40, camHeight: 1.55, mouseSens: 0.0024,
};


export class Player {
  constructor(world, scene, camera) {
    this.world = world;
    this.camera = camera;
    const p = makePerson({ shirt: 0xcc0000, pants: 0x283044, bag: 0x1f1f1f });
    this.model = p.group;
    this.parts = p.parts;
    scene.add(this.model);
    this.pos = new THREE.Vector3();      // feet, world space
    this.vel = new THREE.Vector3();
    this.facing = 0;                      // model yaw
    this.yaw = 0; this.pitch = -0.18;      // camera
    this.camDist = TUNING.camDist;
    this.phase = 0;
    this.onGround = true;
    this.fly = false;
    this.walkToggle = false;
    this.camPos = new THREE.Vector3();
    this.camReady = false;
  }

  /** Put the player at map metres (x east, y north) facing a compass heading. */
  teleport(x, y, headingDeg = 0) {
    this.pos.set(x, this.groundAt(x, y), -y);
    this.vel.set(0, 0, 0);
    const yaw = (-headingDeg * Math.PI) / 180;
    this.facing = yaw; this.yaw = yaw;
    this.pitch = -0.18;
    this.resolveCollisions(true);
    this.camReady = false;
  }

  /** Ground height under (x, north): the terrain outdoors, the floor (0) inside buildings. */
  groundAt(x, y) { return this.world.ground ? this.world.ground(x, y) : 0; }

  get mapX() { return this.pos.x; }
  get mapY() { return -this.pos.z; }
  /** Compass heading the camera looks along (deg clockwise from north). */
  get heading() { return (((-this.yaw * 180) / Math.PI) % 360 + 360) % 360; }

  look(dx, dy) {
    this.yaw -= dx * TUNING.mouseSens;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * TUNING.mouseSens, -1.35, 0.6);
  }
  zoom(delta) {
    this.camDist = THREE.MathUtils.clamp(this.camDist * (delta > 0 ? 1.12 : 1 / 1.12), TUNING.camMin, TUNING.camMax);
  }
  toggleFly() {
    this.fly = !this.fly;
    if (!this.fly) this.vel.y = 0;
    return this.fly;
  }

  update(dt, input) {
    // Desired direction from WASD, relative to where the camera looks.
    const fwd = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
    const right = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const sinY = Math.sin(this.yaw), cosY = Math.cos(this.yaw);
    // camera forward on the ground is (-sin, 0, -cos) in three.js for yaw about +Y
    let dx = -sinY * fwd + cosY * right;
    let dz = -cosY * fwd - sinY * right;
    const len = Math.hypot(dx, dz);
    if (len > 0) { dx /= len; dz /= len; }

    if (this.fly) {
      const speed = input.sprint ? TUNING.flyFast : TUNING.fly;
      const up = (input.jump ? 1 : 0) - (input.down ? 1 : 0);
      const target = new THREE.Vector3(dx * speed, up * speed * 0.6, dz * speed);
      this.vel.lerp(target, 1 - Math.exp(-6 * dt));
      this.pos.addScaledVector(this.vel, dt);
      this.pos.y = Math.max(this.groundAt(this.mapX, this.mapY), this.pos.y);
      if (this.pos.y < 120) this.resolveCollisions(false);
      if (len > 0) this.facing = turnToward(this.facing, Math.atan2(-dx, -dz), TUNING.turnRate * dt);
      animatePerson(this.parts, this.phase, 0, true);
      this.parts.legL.rotation.x = 0.2; this.parts.legR.rotation.x = 0.2;
      this.parts.armL.rotation.z = 0.9; this.parts.armR.rotation.z = -0.9;
    } else {
      this.parts.armL.rotation.z = 0; this.parts.armR.rotation.z = 0;
      const speed = input.sprint ? TUNING.sprint : (this.walkToggle ? TUNING.walk : TUNING.jog);
      const k = 1 - Math.exp(-TUNING.accel * dt * (this.onGround ? 1 : 0.25));
      this.vel.x += (dx * speed - this.vel.x) * k;
      this.vel.z += (dz * speed - this.vel.z) * k;
      if (input.jump && this.onGround) { this.vel.y = TUNING.jump; this.onGround = false; }
      this.vel.y -= TUNING.gravity * dt;
      // sub-steps so fast movement never tunnels through thin walls
      const steps = Math.max(1, Math.ceil((Math.hypot(this.vel.x, this.vel.z) * dt) / 0.25));
      for (let i = 0; i < steps; i++) {
        this.pos.x += (this.vel.x * dt) / steps;
        this.pos.z += (this.vel.z * dt) / steps;
        this.resolveCollisions(false);
      }
      this.pos.y += this.vel.y * dt;
      const g = this.groundAt(this.mapX, this.mapY);
      // land, and stay glued to the ground walking downhill instead of hopping off each slope
      if (this.pos.y <= g || (this.onGround && this.vel.y <= 0 && this.pos.y - g < 0.7)) { this.pos.y = g; this.vel.y = 0; this.onGround = true; }
      else this.onGround = false;
      const hs = Math.hypot(this.vel.x, this.vel.z);
      if (len > 0) this.facing = turnToward(this.facing, Math.atan2(-dx, -dz), TUNING.turnRate * dt);
      this.phase += dt * (3 + hs * 1.6);
      // ease the stride in and out instead of snapping when you start or stop
      this.anim = (this.anim || 0) + (Math.min(1, hs / TUNING.jog) - (this.anim || 0)) * (1 - Math.exp(-10 * dt));
      animatePerson(this.parts, this.phase, this.anim, !this.onGround);
      this.speed = hs;
    }
    this.model.position.copy(this.pos);
    this.model.rotation.y = this.facing;
    this.updateCamera(dt);
  }

  /** Push the player's circle out of building walls taller than their feet. */
  resolveCollisions(hard) {
    const r = TUNING.radius;
    const x = this.pos.x, y = -this.pos.z;
    const near = this.world.edgeGrid.query(x - r - 1, y - r - 1, x + r + 1, y + r + 1);
    let px = x, py = y;
    for (let iter = 0; iter < 3; iter++) {
      for (const e of near) {
        if (e.h <= this.pos.y + 0.3) continue;
        const ex = e.bx - e.ax, ey = e.by - e.ay;
        const l2 = ex * ex + ey * ey;
        if (l2 < 1e-6) continue;
        let t = ((px - e.ax) * ex + (py - e.ay) * ey) / l2;
        t = Math.max(0, Math.min(1, t));
        const cx = e.ax + t * ex, cy = e.ay + t * ey;
        const ddx = px - cx, ddy = py - cy;
        const d = Math.hypot(ddx, ddy);
        if (d < r && d > 1e-5) { px = cx + (ddx / d) * r; py = cy + (ddy / d) * r; }
      }
    }
    // Ended up inside a footprint (spawn, or a very thin corner): step out to the nearest wall.
    const seen = this.world.buildingGrid.query(px, py, px, py);
    for (const b of seen) {
      if ((b.top ?? b.h) <= this.pos.y + 0.3 || !pointInRing(px, py, b.p)) continue;
      let best = null, bestD = Infinity;
      for (let i = 0; i < b.p.length; i += 2) {
        const j = (i + 2) % b.p.length;
        const ax = b.p[i], ay = b.p[i + 1], bx = b.p[j], by = b.p[j + 1];
        const d = distToSeg(px, py, ax, ay, bx, by);
        if (d < bestD) {
          const ex = bx - ax, ey = by - ay, l2 = ex * ex + ey * ey || 1;
          const t = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / l2));
          bestD = d; best = [ax + t * ex, ay + t * ey, ey / Math.sqrt(l2), -ex / Math.sqrt(l2)];
        }
      }
      if (best && (hard || bestD < 3)) {
        // outward normal depends on ring winding: test both sides
        let nx = best[2], ny = best[3];
        if (pointInRing(best[0] + nx * 0.5, best[1] + ny * 0.5, b.p)) { nx = -nx; ny = -ny; }
        px = best[0] + nx * (r + 0.05); py = best[1] + ny * (r + 0.05);
      }
    }
    this.pos.x = px; this.pos.z = -py;
  }

  updateCamera(dt) {
    const target = new THREE.Vector3(this.pos.x, this.pos.y + TUNING.camHeight, this.pos.z);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const dir = new THREE.Vector3(Math.sin(this.yaw) * cp, -sp, Math.cos(this.yaw) * cp); // from target toward camera
    let dist = this.camDist;
    // Pull the camera in front of any building between it and the player: in quickly,
    // back out gently, and never past the wall.
    const hit = this.occlusion(target, dir, dist);
    if (hit < dist) dist = Math.max(0.8, hit - 0.4);
    if (!this.camReady) { this.camCur = dist; this.camTarget = target.clone(); this.camReady = true; }
    const rate = dist < this.camCur ? 22 : 3.5;
    this.camCur += (dist - this.camCur) * (1 - Math.exp(-rate * dt));
    if (hit < this.camCur + 0.2) this.camCur = Math.max(0.8, Math.min(this.camCur, hit - 0.2));
    // the look-at point follows smoothly (no jitter from footsteps); rotation stays direct
    this.camTarget.lerp(target, 1 - Math.exp(-18 * dt));
    const desired = this.camTarget.clone().addScaledVector(dir, this.camCur);
    desired.y = Math.max(desired.y, this.groundAt(desired.x, -desired.z) + 0.5); // never inside a hill
    this.camPos.copy(desired);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);
  }

  /** Distance along dir (from target) to the first building wall, in 2D, accounting for height. */
  occlusion(target, dir, maxDist) {
    const ax = target.x, ay = -target.z;
    const bx = ax + dir.x * maxDist, by = ay - dir.z * maxDist;
    let best = maxDist;
    const near = this.world.edgeGrid.query(Math.min(ax, bx) - 1, Math.min(ay, by) - 1, Math.max(ax, bx) + 1, Math.max(ay, by) + 1);
    for (const e of near) {
      const t = segIntersect(ax, ay, bx, by, e.ax, e.ay, e.bx, e.by);
      if (t === null) continue;
      const d = t * maxDist;
      const yAt = target.y + dir.y * d;
      if (yAt < e.h && d < best) best = d;
    }
    return best;
  }
}

function turnToward(a, b, maxStep) {
  let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  return a + Math.max(-maxStep, Math.min(maxStep, d));
}

function segIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
  const rx = bx - ax, ry = by - ay, sx = dx - cx, sy = dy - cy;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((cx - ax) * sy - (cy - ay) * sx) / den;
  const u = ((cx - ax) * ry - (cy - ay) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}
