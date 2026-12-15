// Real ground elevation (USGS 3DEP via AWS Terrain Tiles, 8 m grid, see Tools/pipeline/
// fetch_terrain.py): height lookup, the railroad embankment over the Free Expression Tunnel,
// and the textured ground mesh. Map metres: x east, y north; world y is up.
import * as THREE from 'three';

export class Terrain {
  constructor(t) {
    this.flat = !t;
    if (this.flat) return;
    this.x0 = t.x0; this.y0 = t.y0; this.step = t.step; this.nx = t.nx; this.ny = t.ny;
    const bin = atob(t.decimetres_b64);
    const raw = new Int16Array(bin.length / 2);
    for (let i = 0; i < raw.length; i++) raw[i] = (bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8)) << 16 >> 16;
    this.h = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i++) this.h[i] = raw[i] / 10;
    // The 30 m-class elevation tiles carry small bumps (resampling noise) that make roads and
    // lawns look lumpy. A Gaussian blur (sigma 2 cells = 16 m) keeps the real hills and valleys.
    gaussianBlur(this.h, this.nx, this.ny, 2);
    this.h0 = this.h.slice(); // natural ground, before the railroad embankment
    this.tunnelBox = null;
  }

  /** Natural ground (no embankment): streets keep their real grade beside the bank. */
  natural(x, y) { return this.sample(this.h0, x, y); }

  /** Ground height including the embankment (what the rails and slopes sit on). */
  raw(x, y) { return this.sample(this.h, x, y); }

  sample(H, x, y) {
    if (this.flat) return 0;
    const fx = Math.min(Math.max((x - this.x0) / this.step, 0), this.nx - 1.001);
    const fy = Math.min(Math.max((y - this.y0) / this.step, 0), this.ny - 1.001);
    const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
    const n = this.nx;
    const a = H[j * n + i], b = H[j * n + i + 1], c = H[(j + 1) * n + i], d = H[(j + 1) * n + i + 1];
    // the same two triangles per cell as the rendered mesh (a,b,c / b,d,c), so anything placed
    // with this height sits exactly on the visible ground
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }

  /** Walkable ground: like raw(), but the floor inside the tunnel. */
  ground(x, y) {
    const t = this.tunnelBox;
    if (t) {
      const dx = x - t.x, dy = y - t.y;
      if (Math.abs(dx * t.ux + dy * t.uy) < t.halfL && Math.abs(-dx * t.uy + dy * t.ux) < t.halfW) {
        const r = this.raw(x, y);
        return r > t.floor + 0.8 ? t.floor : r; // under the bank you walk on the tunnel floor
      }
    }
    return this.raw(x, y);
  }

  /**
   * Raise the railroad onto an embankment where the tunnel passes under it: rails sit
   * `rise` metres above the tunnel floor at the crossing and ease back down to the natural
   * ground at a 2% grade; the bank has a flat top and 1:1.6 side slopes.
   */
  embank(rail, crossing, floor, rise) {
    if (this.flat) return;
    // arc length along the rail of every vertex, and the crossing position
    const p = rail.p;
    const segs = [];
    let acc = 0, s0 = 0, best = Infinity;
    for (let i = 0; i < p.length - 2; i += 2) {
      const ax = p[i], ay = p[i + 1], bx = p[i + 2], by = p[i + 3], l = Math.hypot(bx - ax, by - ay);
      segs.push({ ax, ay, bx, by, l, s: acc });
      const d = distSeg(crossing.x, crossing.y, ax, ay, bx, by);
      if (d.d < best) { best = d.d; s0 = acc + d.t * l; }
      acc += l;
    }
    const top = floor + rise;
    const reach = 260, half = 3.5, slope = 1.3, grade = 0.03;
    for (let j = 0; j < this.ny; j++) {
      const y = this.y0 + j * this.step;
      for (let i = 0; i < this.nx; i++) {
        const x = this.x0 + i * this.step;
        if (Math.abs(x - crossing.x) > reach + 40 || Math.abs(y - crossing.y) > reach + 40) continue;
        let dmin = Infinity, sAt = 0;
        for (const sg of segs) {
          const r = distSeg(x, y, sg.ax, sg.ay, sg.bx, sg.by);
          if (r.d < dmin) { dmin = r.d; sAt = sg.s + r.t * sg.l; }
        }
        const ds = Math.abs(sAt - s0);
        if (ds > reach || dmin > 40) continue;
        const k = j * this.nx + i;
        const railH = Math.max(top - grade * ds, this.h[k]);
        const bank = railH - Math.max(0, dmin - half) / slope;
        if (bank > this.h[k]) this.h[k] = bank;
      }
    }
  }

  /** Ground mesh in 512 m patches with a hole where the tunnel runs through the bank. */
  mesh(material, texRect) {
    const group = new THREE.Group();
    if (this.flat) return group;
    const n = this.nx, P = 64; // cells per patch
    const normalAt = (i, j) => {
      const H = this.h, s = this.step;
      const hl = H[j * n + Math.max(0, i - 1)], hr = H[j * n + Math.min(n - 1, i + 1)];
      const hd = H[Math.max(0, j - 1) * n + i], hu = H[Math.min(this.ny - 1, j + 1) * n + i];
      const v = new THREE.Vector3(-(hr - hl) / (2 * s), 1, (hu - hd) / (2 * s)); // world z = -north
      return v.normalize();
    };
    // The tunnel opening is cut in the ground shader (exactly to the tunnel walls), not by
    // dropping whole 8 m grid cells.
    if (this.tunnelBox && material.userData.setTunnel) material.userData.setTunnel(this.tunnelBox);
    for (let pj = 0; pj < this.ny - 1; pj += P) {
      for (let pi = 0; pi < n - 1; pi += P) {
        const cj = Math.min(P, this.ny - 1 - pj), ci = Math.min(P, n - 1 - pi);
        const vcount = (ci + 1) * (cj + 1);
        const pos = new Float32Array(vcount * 3), nor = new Float32Array(vcount * 3), uv = new Float32Array(vcount * 2);
        let o = 0;
        for (let j = 0; j <= cj; j++) for (let i = 0; i <= ci; i++) {
          const gi = pi + i, gj = pj + j;
          const x = this.x0 + gi * this.step, y = this.y0 + gj * this.step;
          pos[o * 3] = x; pos[o * 3 + 1] = this.h[gj * n + gi]; pos[o * 3 + 2] = -y;
          const nm = normalAt(gi, gj);
          nor[o * 3] = nm.x; nor[o * 3 + 1] = nm.y; nor[o * 3 + 2] = nm.z;
          uv[o * 2] = (x - texRect.x0) / texRect.w; uv[o * 2 + 1] = (y - texRect.y0) / texRect.h;
          o++;
        }
        const idx = [];
        for (let j = 0; j < cj; j++) for (let i = 0; i < ci; i++) {
          const a = j * (ci + 1) + i, b = a + 1, c = a + ci + 1, d = c + 1;
          idx.push(a, b, c, b, d, c); // counter-clockwise seen from above
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        g.setIndex(idx);
        g.computeBoundingSphere();
        const m = new THREE.Mesh(g, material);
        m.receiveShadow = true;
        m.matrixAutoUpdate = false;
        group.add(m);
      }
    }
    return group;
  }
}

function gaussianBlur(H, nx, ny, sigma) {
  const r = Math.ceil(sigma * 3), k = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) { const w = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(w); sum += w; }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(H.length);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let acc = 0;
    for (let o = -r; o <= r; o++) acc += k[o + r] * H[j * nx + Math.min(nx - 1, Math.max(0, i + o))];
    tmp[j * nx + i] = acc;
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let acc = 0;
    for (let o = -r; o <= r; o++) acc += k[o + r] * tmp[Math.min(ny - 1, Math.max(0, j + o)) * nx + i];
    H[j * nx + i] = acc;
  }
}

function distSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return { d: Math.hypot(px - (ax + t * dx), py - (ay + t * dy)), t };
}

/** Paint the ground at 1 px per metre: grass with natural variation, woods, fields, water, paving. */
export function groundTexture(data, rect) {
  const W = Math.ceil(rect.w), H = Math.ceil(rect.h);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const X = (x) => x - rect.x0, Y = (y) => rect.y0 + rect.h - y;
  // grass base with soft blotches
  g.fillStyle = '#6f9e48'; g.fillRect(0, 0, W, H);
  let s = 3;
  const R = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  for (let i = 0; i < 9000; i++) {
    const r = 6 + R() * 26;
    g.fillStyle = R() < 0.5 ? 'rgba(130,170,80,0.10)' : 'rgba(70,110,45,0.10)';
    g.beginPath(); g.arc(R() * W, R() * H, r, 0, Math.PI * 2); g.fill();
  }
  const colors = { woods: '#4b6f35', dirt: '#a08a66', grass: '#79aa4c', pitch: '#5ea442', track: '#b4573f', parking: '#7c7e83', plaza: '#a86650', water: '#3d7fb0', pool: '#5cc4e0' };
  const poly = (ring) => { g.moveTo(X(ring[0]), Y(ring[1])); for (let i = 2; i < ring.length; i += 2) g.lineTo(X(ring[i]), Y(ring[i + 1])); g.closePath(); };
  const order = ['woods', 'dirt', 'grass', 'pitch', 'track', 'parking', 'plaza', 'water', 'pool'];
  for (const k of order) {
    for (const a of data.areas) {
      if (a.k !== k) continue;
      g.fillStyle = colors[k] || colors.grass;
      g.beginPath(); poly(a.p); for (const h of a.holes || []) poly(h); g.fill('evenodd');
      if (k === 'pitch') { // mowing stripes
        g.save(); g.beginPath(); poly(a.p); g.clip();
        g.fillStyle = 'rgba(255,255,255,0.06)';
        const [x0, , x1] = boxOf(a.p);
        for (let x = X(x0); x < X(x1); x += 12) g.fillRect(x, 0, 6, H);
        g.restore();
      }
    }
  }
  // worn edges under paths and roads (the draped ribbons sit on top)
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const r of data.roads) {
    if (r.k === 'stream') g.strokeStyle = '#3d7fb0';
    else if (r.k === 'road') g.strokeStyle = '#6d6a62';
    else if (r.k === 'rail') g.strokeStyle = '#8a8378';
    else g.strokeStyle = '#8d7d64';
    g.lineWidth = r.w + (r.k === 'road' ? 1.5 : r.k === 'rail' ? 4 : 0.8);
    g.beginPath(); g.moveTo(X(r.p[0]), Y(r.p[1])); for (let i = 2; i < r.p.length; i += 2) g.lineTo(X(r.p[i]), Y(r.p[i + 1])); g.stroke();
  }
  // darker soil right around buildings
  g.fillStyle = 'rgba(60,50,35,0.35)';
  for (const b of data.buildings) { g.beginPath(); poly(b.p); g.fill(); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function boxOf(p) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); c = Math.max(c, p[i]); b = Math.min(b, p[i + 1]); d = Math.max(d, p[i + 1]); }
  return [a, b, c, d];
}

/** Ground material: the painted map plus a tiling grass detail so it stays crisp up close. */
export function groundMaterial(map, rect) {
  const d = document.createElement('canvas'); d.width = d.height = 128;
  const g = d.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, 128, 128);
  let s = 9;
  const R = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  for (let i = 0; i < 2600; i++) { const k = 100 + R() * 70 | 0; g.fillStyle = `rgb(${k},${k},${k})`; g.fillRect(R() * 128, R() * 128, 1, 2 + R() * 3); }
  const detail = new THREE.CanvasTexture(d);
  detail.wrapS = detail.wrapT = THREE.RepeatWrapping;
  const m = new THREE.MeshLambertMaterial({ map });
  // tunnel opening: centre (x, -north), axis, half length and half width (to the outer wall faces)
  const tunnel = { value: new THREE.Vector4(0, 0, 0, 0) }, tunnelAxis = { value: new THREE.Vector2(1, 0) };
  m.userData.setTunnel = (t) => { tunnel.value.set(t.x, t.y, t.halfL - 0.25, t.halfW + 0.55); tunnelAxis.value.set(t.ux, t.uy); };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.detailMap = { value: detail };
    sh.uniforms.detailScale = { value: new THREE.Vector2(rect.w / 2.5, rect.h / 2.5) };
    sh.uniforms.tunnel = tunnel; sh.uniforms.tunnelAxis = tunnelAxis;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D detailMap;\nuniform vec2 detailScale;\nuniform vec4 tunnel;\nuniform vec2 tunnelAxis;\nvarying vec2 vGround;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if (tunnel.z > 0.0) {
          vec2 d = vec2(vGround.x - tunnel.x, -vGround.y - tunnel.y);
          float along = dot(d, tunnelAxis), across = dot(d, vec2(-tunnelAxis.y, tunnelAxis.x));
          if (abs(along) < tunnel.z && abs(across) < tunnel.w) discard;
        }`)
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= 0.55 + 0.9 * texture2D(detailMap, vMapUv * detailScale).r;');
  };
  return m;
}
