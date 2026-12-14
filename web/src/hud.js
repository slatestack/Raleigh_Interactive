// HUD: compass, rotating minimap, location + clock, prompts, plaques, toasts and the
// full-screen map with fast travel. The map is pre-drawn once into an offscreen canvas.
const MAP_SCALE = 1.0; // pixels per metre in the base map
const COLORS = {
  bg: '#9cbf6e', woods: '#5d8a45', grass: '#8dbd5c', pitch: '#6fb54f', track: '#c06a52', dirt: '#c6ab84',
  parking: '#a2a4a8', plaza: '#c98a6f', water: '#4a9bd0', pool: '#69cfe8', stream: '#4a9bd0',
  path: '#efe6d2', steps: '#e2d6bf', road: '#ffffff', roadEdge: '#7c7f86', rail: '#6b5a4a',
  brick: '#a8432f', house: '#d6c7a6', shop: '#d2bf9c', concrete: '#9d9d9a', roof: '#8a8a8a',
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function buildBaseMap(data) {
  const [x0, y0, x1, y1] = data.bounds;
  const w = Math.ceil((x1 - x0) * MAP_SCALE), h = Math.ceil((y1 - y0) * MAP_SCALE);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const X = (x) => (x - x0) * MAP_SCALE, Y = (y) => (y1 - y) * MAP_SCALE;
  const poly = (p) => { g.beginPath(); g.moveTo(X(p[0]), Y(p[1])); for (let i = 2; i < p.length; i += 2) g.lineTo(X(p[i]), Y(p[i + 1])); g.closePath(); };
  const line = (p) => { g.beginPath(); g.moveTo(X(p[0]), Y(p[1])); for (let i = 2; i < p.length; i += 2) g.lineTo(X(p[i]), Y(p[i + 1])); };
  g.fillStyle = COLORS.bg; g.fillRect(0, 0, w, h);
  for (const a of data.areas) {
    g.fillStyle = COLORS[a.k] || COLORS.grass;
    g.beginPath();
    for (const ring of [a.p, ...(a.holes || [])]) {
      g.moveTo(X(ring[0]), Y(ring[1]));
      for (let i = 2; i < ring.length; i += 2) g.lineTo(X(ring[i]), Y(ring[i + 1]));
      g.closePath();
    }
    g.fill('evenodd');
  }
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const r of data.roads) if (r.k === 'stream') { g.strokeStyle = COLORS.stream; g.lineWidth = r.w * MAP_SCALE; line(r.p); g.stroke(); }
  for (const r of data.roads) if (r.k === 'path' || r.k === 'steps') { g.strokeStyle = COLORS.path; g.lineWidth = Math.max(1.5, r.w * MAP_SCALE); line(r.p); g.stroke(); }
  for (const r of data.roads) if (r.k === 'road') { g.strokeStyle = COLORS.roadEdge; g.lineWidth = (r.w + 1.6) * MAP_SCALE; line(r.p); g.stroke(); }
  for (const r of data.roads) if (r.k === 'road') { g.strokeStyle = COLORS.road; g.lineWidth = r.w * MAP_SCALE; line(r.p); g.stroke(); }
  for (const r of data.roads) if (r.k === 'rail') { g.strokeStyle = COLORS.rail; g.lineWidth = 2.5; g.setLineDash([5, 4]); line(r.p); g.stroke(); g.setLineDash([]); }
  for (const b of data.buildings) {
    g.fillStyle = COLORS[b.s] || COLORS.brick;
    poly(b.p); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1; g.stroke();
  }
  return { canvas: c, x0, y1, scale: MAP_SCALE };
}

export class HUD {
  constructor(root, data, world) {
    this.root = root;
    this.data = data;
    this.world = world;
    this.base = buildBaseMap(data);
    this.el = (id) => root.querySelector(`#${id}`);
    this.compass = this.el('compass-strip');
    this.mini = this.el('minimap');
    this.miniCtx = this.mini.getContext('2d');
    this.location = this.el('loc-name');
    this.clock = this.el('loc-clock');
    this.prompt = this.el('prompt');
    this.plaque = this.el('plaque');
    this.toasts = this.el('toasts');
    this.mapScreen = this.el('map-screen');
    this.mapCanvas = this.el('map-canvas');
    this.mapList = this.el('map-list');
    this.mapView = { cx: 0, cy: 0, zoom: 0.6 };
    this.miniZoom = 1.4; // pixels per metre on the minimap
    this.speedo = this.el('speedo');
    this.dynamic = []; // moving markers: buses, your car
    this.lastLoc = 0;
    this.buildCompass();
    this.buildMapList();
  }

  buildCompass() {
    const marks = [];
    const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    for (let d = -360; d <= 720; d += 15) {
      const a = ((d % 360) + 360) % 360;
      marks.push(`<span class="tick ${names[a] ? 'major' : ''} ${a === 0 ? 'north' : ''}" style="left:${(d + 360) * 4}px">${names[a] || '·'}</span>`);
    }
    this.compass.innerHTML = marks.join('');
    this.compassPips = this.data.landmarks.filter((l) => l.priority === 1).map((l) => {
      const s = document.createElement('span');
      s.className = 'pip';
      s.title = l.name;
      this.el('compass').appendChild(s);
      return { l, s };
    });
  }

  buildMapList() {
    const items = [...this.data.landmarks].sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
    this.mapList.innerHTML = items.map((l) => `<li><button data-id="${esc(l.id)}"><b>${esc(l.name)}</b><small>${esc(l.area)}</small></button></li>`).join('');
  }

  update(player, game) {
    // compass
    const heading = player.heading;
    this.compass.style.transform = `translateX(${-(heading + 360) * 4 + this.compass.parentElement.clientWidth / 2}px)`;
    const w = this.compass.parentElement.clientWidth;
    for (const { l, s } of this.compassPips) {
      const b = (Math.atan2(l.x - player.mapX, l.y - player.mapY) * 180) / Math.PI;
      const d = ((b - heading + 540) % 360) - 180;
      s.style.display = Math.abs(d) < 88 ? 'block' : 'none';
      s.style.left = `${w / 2 + d * 4}px`;
    }
    this.drawMinimap(player);
    const now = performance.now();
    if (now - this.lastLoc > 400) {
      this.lastLoc = now;
      this.location.textContent = (this.interior || this.world).describe(player.mapX, player.mapY);
    }
    this.clock.textContent = game.clockText;
  }

  drawMinimap(player) {
    const c = this.mini, g = this.miniCtx;
    const size = c.width;
    const { canvas, x0, y1, scale } = this.base;
    g.save();
    g.clearRect(0, 0, size, size);
    g.beginPath(); g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); g.clip();
    g.fillStyle = this.interior ? '#2a2d33' : COLORS.bg; g.fillRect(0, 0, size, size);
    g.translate(size / 2, size / 2);
    g.rotate((-player.heading * Math.PI) / 180);
    const z = this.miniZoom;
    g.scale(z / scale, z / scale);
    g.drawImage(canvas, -(player.mapX - x0) * scale, -(y1 - player.mapY) * scale);
    g.restore();
    // landmarks
    g.save();
    g.translate(size / 2, size / 2);
    const rot = (-player.heading * Math.PI) / 180;
    for (const l of this.interior ? [] : this.data.landmarks) {
      const dx = (l.x - player.mapX) * z, dy = -(l.y - player.mapY) * z;
      const rx = dx * Math.cos(rot) - dy * Math.sin(rot), ry = dx * Math.sin(rot) + dy * Math.cos(rot);
      if (Math.hypot(rx, ry) > size / 2 - 6) continue;
      g.fillStyle = l.priority === 1 ? '#cc0000' : '#ffffff';
      g.strokeStyle = '#1b1b1b'; g.lineWidth = 1.5;
      g.beginPath(); g.arc(rx, ry, 4.5, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    for (const m of this.interior ? [] : this.dynamic) {
      const dx = (m.x - player.mapX) * z, dy = -(m.y - player.mapY) * z;
      const rx = dx * Math.cos(rot) - dy * Math.sin(rot), ry = dx * Math.sin(rot) + dy * Math.cos(rot);
      if (Math.hypot(rx, ry) > size / 2 - 6) continue;
      g.fillStyle = m.color; g.strokeStyle = '#1b1b1b'; g.lineWidth = 1.5;
      g.fillRect(rx - m.size, ry - m.size, m.size * 2, m.size * 2); g.strokeRect(rx - m.size, ry - m.size, m.size * 2, m.size * 2);
    }
    // player arrow (camera faces up; arrow shows the character's facing)
    const face = ((-player.facing * 180) / Math.PI) - player.heading;
    g.rotate((face * Math.PI) / 180);
    g.fillStyle = '#cc0000'; g.strokeStyle = '#fff'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -9); g.lineTo(6.5, 7); g.lineTo(0, 3.5); g.lineTo(-6.5, 7); g.closePath(); g.fill(); g.stroke();
    g.restore();
    // north marker on the rim (the map is rotated so the camera's view points up)
    const h = (player.heading * Math.PI) / 180, R = size / 2 - 12;
    g.fillStyle = '#cc0000'; g.font = 'bold 13px Barlow, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('N', size / 2 - Math.sin(h) * R, size / 2 - Math.cos(h) * R);
  }

  /** Inside a building: the minimap shows its floor plan and the label its rooms. */
  setInterior(interior) {
    this.interior = interior;
    if (interior) { this.worldBase = this.worldBase || this.base; this.base = interior.plan; this.miniZoomOut = this.miniZoom; this.miniZoom = 5; }
    else if (this.worldBase) { this.base = this.worldBase; this.miniZoom = this.miniZoomOut || 1.4; }
    this.lastLoc = 0;
  }

  /** Speedometer in mph; null hides it. */
  setSpeed(ms) {
    if (ms === null) { this.speedo.hidden = true; return; }
    this.speedo.hidden = false;
    this.speedo.firstChild.textContent = Math.round(Math.abs(ms) * 2.237);
  }

  setPrompt(text) {
    if (text) { this.prompt.textContent = text; this.prompt.hidden = false; } else this.prompt.hidden = true;
  }

  showPlaque(l) {
    this.plaque.innerHTML = `<h2>${esc(l.name)}</h2><p class="area">${esc(l.area)}</p><p>${esc(l.blurb)}</p><p class="hint">E or Esc to close</p>`;
    this.plaque.hidden = false;
  }
  hidePlaque() { this.plaque.hidden = true; }
  get plaqueOpen() { return !this.plaque.hidden; }

  toast(text, ms = 2600) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = text;
    this.toasts.appendChild(t);
    setTimeout(() => t.classList.add('out'), ms);
    setTimeout(() => t.remove(), ms + 400);
    while (this.toasts.children.length > 4) this.toasts.firstChild.remove();
  }

  // ---- full-screen map ---------------------------------------------------------------
  openMap(player) {
    this.mapScreen.hidden = false;
    this.mapView.cx = player.mapX; this.mapView.cy = player.mapY;
    this.mapPlayer = player;
    this.drawMap();
  }
  closeMap() { this.mapScreen.hidden = true; }
  get mapOpen() { return !this.mapScreen.hidden; }

  drawMap() {
    const c = this.mapCanvas;
    const r = c.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (c.width !== Math.round(r.width * dpr)) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
    const g = c.getContext('2d');
    const { canvas, x0, y1, scale } = this.base;
    const z = this.mapView.zoom * dpr;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = COLORS.bg; g.fillRect(0, 0, c.width, c.height);
    g.translate(c.width / 2, c.height / 2);
    g.scale(z / scale, z / scale);
    g.drawImage(canvas, -(this.mapView.cx - x0) * scale, -(y1 - this.mapView.cy) * scale);
    g.setTransform(1, 0, 0, 1, 0, 0);
    const S = (x, y) => [c.width / 2 + (x - this.mapView.cx) * z, c.height / 2 - (y - this.mapView.cy) * z];
    g.font = `600 ${13 * dpr}px Barlow, sans-serif`;
    g.textBaseline = 'middle';
    this.mapHits = [];
    for (const l of this.data.landmarks) {
      const [sx, sy] = S(l.x, l.y);
      g.fillStyle = l.priority === 1 ? '#cc0000' : '#ffffff';
      g.strokeStyle = '#1b1b1b'; g.lineWidth = 2 * dpr;
      g.beginPath(); g.arc(sx, sy, 7 * dpr, 0, Math.PI * 2); g.fill(); g.stroke();
      if (this.mapView.zoom > 0.35 || l.priority === 1) {
        g.lineWidth = 4 * dpr; g.strokeStyle = 'rgba(255,255,255,0.9)';
        g.strokeText(l.name, sx + 11 * dpr, sy);
        g.fillStyle = '#1b1b1b'; g.fillText(l.name, sx + 11 * dpr, sy);
      }
      this.mapHits.push({ l, x: sx / dpr, y: sy / dpr });
    }
    for (const m of this.dynamic) {
      const [sx, sy] = S(m.x, m.y);
      g.fillStyle = m.color; g.strokeStyle = '#1b1b1b'; g.lineWidth = 2 * dpr;
      const r = (m.size + 2) * dpr;
      g.fillRect(sx - r, sy - r, r * 2, r * 2); g.strokeRect(sx - r, sy - r, r * 2, r * 2);
    }
    const p = this.mapPlayer;
    if (p) {
      const [px, py] = S(p.mapX, p.mapY);
      g.save(); g.translate(px, py); g.rotate((-p.facing * 180 / Math.PI) * Math.PI / 180);
      g.fillStyle = '#1e88ff'; g.strokeStyle = '#fff'; g.lineWidth = 2 * dpr;
      g.beginPath(); g.moveTo(0, -11 * dpr); g.lineTo(8 * dpr, 9 * dpr); g.lineTo(0, 4 * dpr); g.lineTo(-8 * dpr, 9 * dpr); g.closePath(); g.fill(); g.stroke();
      g.restore();
    }
  }

  mapPick(clientX, clientY) {
    const r = this.mapCanvas.getBoundingClientRect();
    const x = clientX - r.left, y = clientY - r.top;
    let best = null, bd = 16;
    for (const h of this.mapHits || []) { const d = Math.hypot(h.x - x, h.y - y); if (d < bd) { bd = d; best = h.l; } }
    return best;
  }
}
