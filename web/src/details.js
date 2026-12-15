// Hand-built campus details: the Memorial Belltower (Mount Airy granite, Romanesque/Gothic,
// ~35 m), the Free Expression Tunnel under the railroad with student paint, brick paving
// textures and campus lamp posts.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function rng(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------------------------------------
// Textures
// ---------------------------------------------------------------------------------------------
export function graniteTexture() {
  const R = rng(11);
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#cfcac0'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const k = R();
      g.fillStyle = k < 0.45 ? 'rgba(70,68,64,0.35)' : k < 0.8 ? 'rgba(255,255,255,0.35)' : 'rgba(150,120,100,0.3)';
      g.fillRect(R() * w, R() * h, 1 + R() * 1.6, 1 + R() * 1.6);
    }
    g.fillStyle = 'rgba(0,0,0,0.13)'; // ashlar courses
    for (let y = 0; y < h; y += 64) g.fillRect(0, y, w, 2);
    for (let y = 0, r = 0; y < h; y += 64, r++) for (let x = (r % 2) * 64; x < w; x += 128) g.fillRect(x, y, 2, 64);
  });
}

/** Red brick pavers in a running bond (1 texture = 1 m). */
export function brickPaverTexture() {
  const R = rng(5);
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#b8a48e'; g.fillRect(0, 0, w, h);
    const bh = 16, bw = 32;
    for (let y = 0, r = 0; y < h; y += bh, r++) {
      for (let x = -(r % 2) * (bw / 2); x < w; x += bw) {
        const k = 0.82 + R() * 0.3;
        g.fillStyle = `rgb(${172 * k | 0},${82 * k | 0},${62 * k | 0})`;
        g.fillRect(x + 1, y + 1, bw - 2, bh - 2);
      }
    }
  });
}

/** Herringbone brick for plazas such as the Brickyard. */
export function herringboneTexture() {
  const R = rng(9);
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#bba893'; g.fillRect(0, 0, w, h);
    const u = 8;
    for (let y = -4 * u; y < h + 4 * u; y += u) {
      for (let x = -4 * u; x < w + 4 * u; x += 4 * u) {
        const k = 0.8 + R() * 0.3, k2 = 0.8 + R() * 0.3;
        const off = ((y / u) % 4) * u;
        g.fillStyle = `rgb(${176 * k | 0},${86 * k | 0},${64 * k | 0})`;
        g.fillRect(x + off + 1, y + 1, 2 * u - 2, u - 2);
        g.fillStyle = `rgb(${168 * k2 | 0},${80 * k2 | 0},${60 * k2 | 0})`;
        g.fillRect(x + off + 2 * u + 1, y + 1, u - 2, 2 * u - 2);
      }
    }
  });
}

/** Layers of student paint for the Free Expression Tunnel. */
function graffitiTexture() {
  const R = rng(23);
  const colors = ['#cc0000', '#ffffff', '#111111', '#f2c230', '#2f7fd1', '#3cb44b', '#f58231', '#911eb4', '#ff69b4', '#46f0f0'];
  const words = ['GO PACK', 'WOLFPACK', 'CLASS OF 27', 'HAPPY BDAY SAM', 'THINK AND DO', 'HOWL', 'PACK PRIDE', 'GOOD LUCK ON FINALS', 'WE LOVE YOU', 'RED AND WHITE', 'HI MOM', 'CLUB RUSH', 'ENGINEERS', 'GRAD 2027'];
  return canvasTex(1024, 256, (g, w, h) => {
    g.fillStyle = '#d9d4ca'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) { // big paint fields
      g.fillStyle = colors[Math.floor(R() * colors.length)];
      g.globalAlpha = 0.9;
      g.fillRect(R() * w - 60, R() * h - 40, 120 + R() * 260, 60 + R() * 160);
    }
    g.globalAlpha = 1;
    for (let i = 0; i < 60; i++) { // drips and splats
      g.fillStyle = colors[Math.floor(R() * colors.length)];
      const x = R() * w, y = R() * h;
      g.beginPath(); g.arc(x, y, 4 + R() * 18, 0, Math.PI * 2); g.fill();
      g.fillRect(x - 2, y, 4, 10 + R() * 40);
    }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < 16; i++) {
      const size = 22 + R() * 46;
      g.font = `900 ${size}px Impact, "Arial Black", sans-serif`;
      g.save();
      g.translate(R() * w, 30 + R() * (h - 60));
      g.rotate((R() - 0.5) * 0.35);
      const word = words[Math.floor(R() * words.length)];
      g.lineWidth = size / 8; g.strokeStyle = colors[Math.floor(R() * colors.length)];
      g.strokeText(word, 0, 0);
      g.fillStyle = colors[Math.floor(R() * colors.length)];
      g.fillText(word, 0, 0);
      g.restore();
    }
    for (let i = 0; i < 12; i++) { // hearts and stars
      g.fillStyle = colors[Math.floor(R() * colors.length)];
      const x = R() * w, y = R() * h, s = 10 + R() * 18;
      g.beginPath(); g.moveTo(x, y + s); g.bezierCurveTo(x - 2 * s, y - s / 2, x - s / 2, y - 1.6 * s, x, y - s / 2); g.bezierCurveTo(x + s / 2, y - 1.6 * s, x + 2 * s, y - s / 2, x, y + s); g.fill();
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Memorial Belltower
// ---------------------------------------------------------------------------------------------
export function makeBelltower(footprint) {
  const pts = [];
  for (let i = 0; i < footprint.length; i += 2) pts.push(new THREE.Vector2(footprint[i], footprint[i + 1]));
  let cx = 0, cy = 0;
  for (const p of pts) { cx += p.x; cy += p.y; }
  cx /= pts.length; cy /= pts.length;
  let best = 0, angle = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const l = a.distanceTo(b);
    if (l > best) { best = l; angle = Math.atan2(b.y - a.y, b.x - a.x); }
  }
  const tex = graniteTexture();
  const granite = (scale) => { const t = tex.clone(); t.needsUpdate = true; t.repeat.set(scale, scale); return new THREE.MeshLambertMaterial({ map: t, color: 0xffffff }); };
  const stone = granite(1.6), stoneDark = new THREE.MeshLambertMaterial({ map: tex, color: 0xc9c2b6 });
  const shadow = new THREE.MeshLambertMaterial({ color: 0x3a3a3e });
  const glow = new THREE.MeshBasicMaterial({ color: 0xcc0000 });
  const g = new THREE.Group();
  const box = (w, h, d, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y + h / 2, z); m.castShadow = m.receiveShadow = true; g.add(m); return m; };

  // terrace and stepped base
  box(14.5, 0.5, 14.5, 0, -0.3, 0, stoneDark);
  box(11.6, 1.4, 11.6, 0, 0.2, 0, stoneDark);
  // main shaft
  const S = 7.6, TOP = 27.5;
  box(S, TOP - 1.6, S, 0, 1.6, 0, stone);
  // stepped corner buttresses running the full height
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (S / 2), z = sz * (S / 2);
    box(2.0, 10.4, 2.0, x, 1.6, z, stone);
    box(1.7, 11, 1.7, x, 12, z, stone);
    box(1.45, 10.6, 1.45, x, 23, z, stone);
    // weathering caps where the buttress steps in
    box(2.15, 0.35, 2.15, x, 11.8, z, stoneDark);
    box(1.85, 0.35, 1.85, x, 22.8, z, stoneDark);
  }
  // tall recessed panels: Gothic verticality on each face
  const pointedArch = (w, h) => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0); s.lineTo(-w / 2, h - w * 0.65);
    s.quadraticCurveTo(-w / 2, h - w * 0.1, 0, h);
    s.quadraticCurveTo(w / 2, h - w * 0.1, w / 2, h - w * 0.65);
    s.lineTo(w / 2, 0); s.closePath();
    return new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: false, curveSegments: 6 });
  };
  const panelGeo = pointedArch(1.3, 15);
  const openGeo = pointedArch(1.15, 4.6);
  for (let k = 0; k < 4; k++) {
    const r = (k * Math.PI) / 2;
    const place = (geo, mat, y, along) => {
      const m = new THREE.Mesh(geo, mat);
      const out = S / 2 + 0.01;
      m.position.set(Math.sin(r) * out + Math.cos(r) * along, y, Math.cos(r) * out - Math.sin(r) * along);
      m.rotation.y = r;
      g.add(m);
    };
    place(panelGeo, stoneDark, 6, 0);                 // long memorial panel
    for (const off of [-1.45, 1.45]) place(openGeo, shadow, 21.6, off); // belfry openings
    place(new THREE.BoxGeometry(2.6, 0.4, 0.12), stoneDark, 5.4, 0); // panel sill
  }
  // string course below the belfry, then the crown
  box(S + 0.5, 0.45, S + 0.5, 0, 20.6, 0, stoneDark);
  box(S + 0.7, 0.6, S + 0.7, 0, TOP - 0.6, 0, stoneDark);
  // crenellated parapet: merlons around the top
  const P = S / 2 + 0.2;
  for (let k = 0; k < 4; k++) {
    for (let t = -P + 0.6; t <= P - 0.5; t += 1.25) {
      const r = (k * Math.PI) / 2;
      const x = Math.sin(r) * P + Math.cos(r) * t, z = Math.cos(r) * P - Math.sin(r) * t;
      box(0.7, 1.4, 0.7, x, TOP, z, stone);
    }
  }
  // corner pinnacles
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (S / 2 + 0.1), z = sz * (S / 2 + 0.1);
    box(1.35, 2.4, 1.35, x, TOP, z, stone);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.85, 4.2, 4), stone);
    spire.position.set(x, TOP + 2.4 + 2.1, z); spire.rotation.y = Math.PI / 4; spire.castShadow = true;
    g.add(spire);
  }
  // the tower is lit red at night (after Wolfpack wins)
  const crown = new THREE.Mesh(new THREE.BoxGeometry(S + 0.75, 0.25, S + 0.75), glow);
  crown.position.y = TOP - 0.05;
  g.add(crown);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(S + 0.06, 6.8, S + 0.06), new THREE.MeshBasicMaterial({ color: 0xff2020, transparent: true, opacity: 0.18, depthWrite: false }));
  beam.position.y = 20.9 + 3.4;
  g.add(beam);
  g.position.set(cx, 0, -cy);
  g.rotation.y = angle;
  g.userData.crown = crown;
  g.userData.nightGlow = [crown, beam];
  return g;
}

// ---------------------------------------------------------------------------------------------
// Free Expression Tunnel: concrete portals and walls under the railroad embankment, painted
// ---------------------------------------------------------------------------------------------
/** Where the tunnel path passes under the tracks (else the middle of the path), with its axis. */
export function tunnelSite(path, rails) {
  const p = path.p;
  let hit = null, rail = rails[0];
  for (let i = 0; i < p.length - 2 && !hit; i += 2) {
    for (const r of rails) {
      const q = r.p;
      for (let j = 0; j < q.length - 2; j += 2) {
        const t = segX(p[i], p[i + 1], p[i + 2], p[i + 3], q[j], q[j + 1], q[j + 2], q[j + 3]);
        if (t) { hit = { x: t[0], y: t[1], i }; rail = r; break; }
      }
      if (hit) break;
    }
  }
  if (!hit) { const k = Math.floor(p.length / 4) * 2; hit = { x: (p[k] + p[k + 2]) / 2, y: (p[k + 1] + p[k + 3]) / 2, i: k }; }
  const dx = p[hit.i + 2] - p[hit.i], dy = p[hit.i + 3] - p[hit.i + 1], l = Math.hypot(dx, dy) || 1;
  return { x: hit.x, y: hit.y, ux: dx / l, uy: dy / l, rail };
}

export const TUNNEL = { L: 34, half: 3.3, H: 3.7, top: 5.4 };

export function makeTunnel(site) {
  const hit = site;
  const ux = site.ux, uy = site.uy, nx = -uy, ny = ux;
  const { L, half, H, top } = TUNNEL;
  const g = new THREE.Group();
  const conc = new THREE.MeshLambertMaterial({ color: 0xbdb8ae });
  const gtex = graffitiTexture();
  const paint = new THREE.MeshLambertMaterial({ map: gtex });
  const edges = [];
  const at = (s, o, y) => new THREE.Vector3(hit.x + ux * s + nx * o, y, -(hit.y + uy * s + ny * o));
  const yaw = Math.atan2(-ux, uy);
  const slab = (w, h, d, s, o, y, mat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.copy(at(s, o, y + h / 2)); m.rotation.y = yaw; m.castShadow = m.receiveShadow = true; g.add(m); return m;
  };
  for (const side of [-1, 1]) {
    slab(0.6, top, L, 0, side * (half + 0.3), -0.3, conc);              // side walls (x = across, z = along)
    // painted inner face
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(L - 0.2, H - 0.1), paint);
    plane.position.copy(at(0, side * (half - 0.005), (H - 0.1) / 2 - 0.2));
    plane.lookAt(at(0, -side * half, (H - 0.1) / 2 - 0.2)); // paint faces into the tunnel
    g.add(plane);
    gtex.repeat.set(2.2, 1);
    edges.push({ ax: hit.x - ux * L / 2 + nx * side * half, ay: hit.y - uy * L / 2 + ny * side * half, bx: hit.x + ux * L / 2 + nx * side * half, by: hit.y + uy * L / 2 + ny * side * half, h: top });
  }
  // concrete floor through the tunnel (covers the tracks drawn at ground level)
  slab(2 * half, 0.1, L + 0.2, 0, 0, -0.03, new THREE.MeshLambertMaterial({ color: 0xa9a49a, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
  // embankment deck with ballast and rails across the top
  slab(2 * half + 1.2, top - H, L + 0.4, 0, 0, H - 0.2, conc);
  // ballast and the two rails run across the tunnel, along the railroad
  slab(2 * half + 8, 0.5, 4.2, 0, 0, top - 0.2, new THREE.MeshLambertMaterial({ color: 0x8a8378 }));
  const rail = new THREE.MeshLambertMaterial({ color: 0x4a4038 });
  for (const s of [-0.75, 0.75]) slab(2 * half + 8, 0.16, 0.12, s, 0, top + 0.3, rail);
  for (let t = -half - 3.5; t <= half + 3.5; t += 0.7) slab(0.25, 0.1, 2.4, 0, t, top + 0.22, new THREE.MeshLambertMaterial({ color: 0x5a4636 })).rotation.y = yaw + Math.PI / 2;
  // portal headers
  for (const s of [-L / 2, L / 2]) slab(2 * half + 1.6, 0.9, 0.7, s, 0, top - 0.4, conc);
  // light inside
  const lamp = new THREE.PointLight(0xfff0d0, 6, 18, 2);
  lamp.position.copy(at(0, 0, H - 0.4));
  g.add(lamp);
  return { group: g, edges, center: hit, light: lamp };
}

function segX(ax, ay, bx, by, cx, cy, dx, dy) {
  const rx = bx - ax, ry = by - ay, sx = dx - cx, sy = dy - cy;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((cx - ax) * sy - (cy - ay) * sx) / den, u = ((cx - ax) * ry - (cy - ay) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [ax + rx * t, ay + ry * t] : null;
}

// ---------------------------------------------------------------------------------------------
// Lamp posts: black poles with lantern heads along the footpaths (instanced per 512 m patch)
// ---------------------------------------------------------------------------------------------
export function makeLamps(positions) {
  const pole = mergeGeometries([
    new THREE.CylinderGeometry(0.16, 0.2, 0.35, 10).translate(0, 0.17, 0),
    new THREE.CylinderGeometry(0.06, 0.075, 3.6, 8).translate(0, 2.0, 0),
    new THREE.ConeGeometry(0.32, 0.28, 8).translate(0, 4.32, 0),
  ]);
  const head = new THREE.CylinderGeometry(0.2, 0.15, 0.5, 8).translate(0, 3.95, 0);
  const poleMat = new THREE.MeshLambertMaterial({ color: 0x1d2024 });
  const headMat = new THREE.MeshLambertMaterial({ color: 0xf4efe0, emissive: new THREE.Color(0xffd890), emissiveIntensity: 0 });
  const group = new THREE.Group();
  const patches = new Map();
  for (const p of positions) {
    const k = `${Math.floor(p[0] / 512)},${Math.floor(p[1] / 512)}`;
    if (!patches.has(k)) patches.set(k, []);
    patches.get(k).push(p);
  }
  const m = new THREE.Matrix4();
  for (const list of patches.values()) {
    const a = new THREE.InstancedMesh(pole, poleMat, list.length), b = new THREE.InstancedMesh(head, headMat, list.length);
    list.forEach(([x, y, z = 0], i) => { m.makeTranslation(x, z - 0.25, -y); a.setMatrixAt(i, m); b.setMatrixAt(i, m); });
    a.castShadow = true;
    a.computeBoundingSphere(); b.computeBoundingSphere();
    group.add(a, b);
  }
  group.userData.headMat = headMat;
  return group;
}
