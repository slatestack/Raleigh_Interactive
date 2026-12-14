// Students walking the footpaths so campus feels alive. They stroll back and forth
// along real footway polylines and only animate when the player is near.
import { animatePerson, makePerson } from './player.js';

const SHIRTS = [0xcc0000, 0xffffff, 0x1f1f1f, 0x2f5d8a, 0x6c8f3d, 0xe0a21b, 0x7a3e8e, 0xcc0000, 0x9aa5b1, 0xd94f4f];
const PANTS = [0x283044, 0x3b3b3b, 0x5a4632, 0x2d4f6b, 0xb8a58a];
const SKIN = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac, 0xd9a07a];

function rnd(i) { const s = Math.sin(i * 91.7 + 13.1) * 43758.5453; return s - Math.floor(s); }

export class Crowd {
  constructor(world, scene, count = 70) {
    this.people = [];
    const paths = world.walkPaths.filter((r) => pathLength(r.p) > 40);
    // prefer central campus: sort by distance to the Brickyard area
    paths.sort((a, b) => Math.hypot(a.p[0] + 500, a.p[1]) - Math.hypot(b.p[0] + 500, b.p[1]));
    const pool = paths.slice(0, Math.min(paths.length, 400));
    for (let i = 0; i < count && pool.length; i++) {
      const path = pool[Math.floor(rnd(i) * pool.length)];
      const p = makePerson({
        shirt: SHIRTS[Math.floor(rnd(i + 1) * SHIRTS.length)], pants: PANTS[Math.floor(rnd(i + 2) * PANTS.length)],
        skin: SKIN[Math.floor(rnd(i + 3) * SKIN.length)], hair: rnd(i + 4) < 0.5 ? 0x2b1d14 : 0x6b4a2b,
        bag: rnd(i + 5) < 0.6 ? 0x333333 : null,
      });
      p.group.scale.setScalar(0.92 + rnd(i + 6) * 0.16);
      scene.add(p.group);
      const len = pathLength(path.p);
      this.people.push({ ...p, path: path.p, len, s: rnd(i + 7) * len, dir: rnd(i + 8) < 0.5 ? 1 : -1,
        speed: 1.1 + rnd(i + 9) * 0.6, side: (rnd(i + 10) - 0.5) * 1.2, phase: rnd(i + 11) * 10 });
    }
  }

  update(dt, playerX, playerY) {
    for (const n of this.people) {
      n.s += n.dir * n.speed * dt;
      if (n.s > n.len) { n.s = n.len; n.dir = -1; }
      if (n.s < 0) { n.s = 0; n.dir = 1; }
      const [x, y, hx, hy] = pointAt(n.path, n.s);
      const ox = -hy * n.side, oy = hx * n.side;
      const px = x + ox, py = y + oy;
      n.group.position.set(px, 0, -py);
      const fx = hx * n.dir, fy = hy * n.dir;
      n.group.rotation.y = Math.atan2(-fx, fy);
      const near = Math.abs(px - playerX) + Math.abs(py - playerY) < 180;
      n.group.visible = Math.abs(px - playerX) + Math.abs(py - playerY) < 700;
      if (near) { n.phase += dt * 5.2; animatePerson(n.parts, n.phase, 0.55); }
    }
  }
}

function pathLength(p) {
  let l = 0;
  for (let i = 0; i < p.length - 2; i += 2) l += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
  return l;
}
function pointAt(p, s) {
  for (let i = 0; i < p.length - 2; i += 2) {
    const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1];
    const l = Math.hypot(dx, dy);
    if (s <= l || i >= p.length - 4) {
      const t = l > 0 ? Math.min(1, s / l) : 0;
      return [p[i] + dx * t, p[i + 1] + dy * t, l > 0 ? dx / l : 1, l > 0 ? dy / l : 0];
    }
    s -= l;
  }
  return [p[0], p[1], 1, 0];
}
