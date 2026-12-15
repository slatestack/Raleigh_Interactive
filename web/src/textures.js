// One 4x4 texture atlas holds every facade, roof and door tile, so all buildings can share
// a single material (one draw call per map chunk). A twin atlas holds the night window glow.
// Tile UVs: u = metres along the wall / tile width, v = metres up / floor height.
import * as THREE from 'three';

export const TILE = {
  brickUpper: 0, brickGround: 1, sidingUpper: 2, sidingGround: 3,
  stuccoUpper: 4, shopGround: 5, deck: 6, trim: 7,
  gravel: 8, shingle: 9, door: 10, glassUpper: 11,
  glassGround: 12, panelUpper: 13, panelGround: 14, brickPlain: 15,
  historicUpper: 16, historicGround: 17, slate: 18, slitBrick: 19,
};
export const TILE_W = { brick: 3.2, siding: 3.0, stucco: 3.4, shop: 6.0, deck: 6.0, glass: 3.0, panel: 4.0, historic: 2.8, slit: 2.4 };
export const N = 5; // atlas is N x N tiles
const S = 256;

/** Atlas origin (u, v) of a tile, in 0..1 texture space (v from the bottom). */
export function tileOrigin(t) { return [(t % N) / N, 1 - (Math.floor(t / N) + 1) / N]; }

function rand(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

export function makeAtlas() {
  const base = document.createElement('canvas'), glow = document.createElement('canvas');
  base.width = base.height = glow.width = glow.height = N * S;
  const b = base.getContext('2d'), g = glow.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, N * S, N * S);
  const cell = (t) => [(t % N) * S, Math.floor(t / N) * S];
  const R = rand(7);

  const bricks = (x0, y0, x1, y1, base = [158, 62, 42]) => {
    b.fillStyle = '#cfc4b6'; b.fillRect(x0, y0, x1 - x0, y1 - y0);
    const ch = 9, bw = 28;
    for (let y = y0, row = 0; y < y1; y += ch, row++) {
      for (let x = x0 - (row % 2) * (bw / 2); x < x1; x += bw) {
        const k = 0.82 + R() * 0.3;
        b.fillStyle = `rgb(${base[0] * k | 0},${base[1] * k | 0},${base[2] * k | 0})`;
        b.fillRect(Math.max(x, x0), y, Math.min(bw - 2, x1 - Math.max(x, x0)), Math.min(ch - 2, y1 - y));
      }
    }
  };
  const windowAt = (x, y, w, h, t, { frame = '#f1ece2', mullion = true, sill = '#e2dacb', lintel = '#e2dacb' } = {}) => {
    const [cx, cy] = cell(t);
    x += cx; y += cy;
    if (lintel) { b.fillStyle = lintel; b.fillRect(x - 6, y - 10, w + 12, 9); }
    if (sill) { b.fillStyle = sill; b.fillRect(x - 6, y + h, w + 12, 8); b.fillStyle = 'rgba(0,0,0,0.25)'; b.fillRect(x - 6, y + h + 8, w + 12, 3); }
    b.fillStyle = frame; b.fillRect(x, y, w, h);
    const gx = x + 5, gy = y + 5, gw = w - 10, gh = h - 10;
    const grad = b.createLinearGradient(gx, gy, gx + gw, gy + gh);
    grad.addColorStop(0, '#5c7f99'); grad.addColorStop(0.45, '#2c4256'); grad.addColorStop(1, '#1d2c3a');
    b.fillStyle = grad; b.fillRect(gx, gy, gw, gh);
    b.fillStyle = 'rgba(255,255,255,0.16)';
    b.beginPath(); b.moveTo(gx, gy); b.lineTo(gx + gw * 0.55, gy); b.lineTo(gx, gy + gh * 0.6); b.fill();
    if (mullion) { b.fillStyle = frame; b.fillRect(x + w / 2 - 2, y, 4, h); b.fillRect(x, y + h * 0.42, w, 4); }
    // night glow: warm, slightly uneven
    const lg = g.createLinearGradient(gx, gy, gx, gy + gh);
    lg.addColorStop(0, '#ffe2a8'); lg.addColorStop(1, '#f7c56d');
    g.fillStyle = lg; g.fillRect(gx, gy, gw, gh);
    if (mullion) { g.fillStyle = '#000'; g.fillRect(x + w / 2 - 2, y, 4, h); g.fillRect(x, y + h * 0.42, w, 4); }
  };

  // brick: upper floor, ground floor (stone base), plain
  for (const t of [TILE.brickUpper, TILE.brickGround, TILE.brickPlain]) { const [x, y] = cell(t); bricks(x, y, x + S, y + S); }
  windowAt(76, 52, 104, 128, TILE.brickUpper);
  { const [x, y] = cell(TILE.brickGround); b.fillStyle = '#d8d0c2'; b.fillRect(x, y + S - 30, S, 30); b.fillStyle = 'rgba(0,0,0,0.12)'; for (let i = 0; i < S; i += 32) b.fillRect(x + i, y + S - 30, 2, 30); }
  windowAt(68, 40, 120, 160, TILE.brickGround);

  // lap siding (houses)
  for (const t of [TILE.sidingUpper, TILE.sidingGround]) {
    const [x, y] = cell(t);
    b.fillStyle = '#efe9dd'; b.fillRect(x, y, S, S);
    for (let yy = 0; yy < S; yy += 14) { b.fillStyle = 'rgba(0,0,0,0.10)'; b.fillRect(x, y + yy + 11, S, 3); }
  }
  for (const [t, top] of [[TILE.sidingUpper, 60], [TILE.sidingGround, 70]]) {
    windowAt(86, top, 84, 110, t, { frame: '#ffffff', lintel: null });
    const [x, y] = cell(t);
    b.fillStyle = '#2f4a3a'; b.fillRect(x + 58, y + top, 22, 110); b.fillRect(x + 176, y + top, 22, 110);
  }

  // stucco / shop
  { const [x, y] = cell(TILE.stuccoUpper); b.fillStyle = '#e4d6bd'; b.fillRect(x, y, S, S); for (let i = 0; i < 900; i++) { b.fillStyle = `rgba(0,0,0,${R() * 0.05})`; b.fillRect(x + R() * S, y + R() * S, 3, 3); } }
  windowAt(70, 56, 116, 120, TILE.stuccoUpper, { frame: '#5a4a3a', sill: '#cbbba0', lintel: null });
  {
    const [x, y] = cell(TILE.shopGround);
    b.fillStyle = '#d9cdb5'; b.fillRect(x, y, S, S);
    b.fillStyle = '#9a2a22'; b.fillRect(x, y + 18, S, 34);                         // awning / sign band
    b.fillStyle = 'rgba(255,255,255,0.35)'; for (let i = 0; i < S; i += 24) b.fillRect(x + i, y + 18, 12, 34);
    b.fillStyle = '#2b2b2e'; b.fillRect(x + 10, y + 62, S - 20, S - 82);
    const gr = b.createLinearGradient(x, y + 66, x, y + S - 26);
    gr.addColorStop(0, '#6f8ea6'); gr.addColorStop(1, '#25384a');
    b.fillStyle = gr; b.fillRect(x + 16, y + 68, S - 32, S - 104);
    b.fillStyle = '#2b2b2e'; b.fillRect(x + S / 2 - 3, y + 68, 6, S - 104);
    b.fillStyle = '#8c8478'; b.fillRect(x + 10, y + S - 36, S - 20, 16);
    g.fillStyle = '#ffe9b8'; g.fillRect(x + 16, y + 68, S - 32, S - 104);
    g.fillStyle = '#000'; g.fillRect(x + S / 2 - 3, y + 68, 6, S - 104);
  }
  // parking deck: slab band + open level
  {
    const [x, y] = cell(TILE.deck);
    b.fillStyle = '#b9b7b1'; b.fillRect(x, y, S, S);
    b.fillStyle = '#2d2f33'; b.fillRect(x, y + 70, S, 150);
    b.fillStyle = '#b9b7b1'; b.fillRect(x, y + 70, 18, 150); b.fillRect(x + S - 18, y + 70, 18, 150);
    b.fillStyle = '#9c9a94'; b.fillRect(x, y + 190, S, 30);
    g.fillStyle = '#4a4436'; g.fillRect(x + 18, y + 70, S - 36, 120);
  }
  // trim / cornice stone
  { const [x, y] = cell(TILE.trim); b.fillStyle = '#e7dfd0'; b.fillRect(x, y, S, S); b.fillStyle = 'rgba(0,0,0,0.10)'; for (let i = 0; i < S; i += 64) b.fillRect(x, y + i, S, 3); }
  // flat roof gravel
  { const [x, y] = cell(TILE.gravel); b.fillStyle = '#8f8c86'; b.fillRect(x, y, S, S); for (let i = 0; i < 2600; i++) { const k = 110 + R() * 70 | 0; b.fillStyle = `rgb(${k},${k - 3},${k - 8})`; b.fillRect(x + R() * S, y + R() * S, 2, 2); } }
  // shingles
  { const [x, y] = cell(TILE.shingle); b.fillStyle = '#4a4542'; b.fillRect(x, y, S, S); for (let yy = 0, r = 0; yy < S; yy += 16, r++) for (let xx = -(r % 2) * 16; xx < S; xx += 32) { const k = 60 + R() * 25 | 0; b.fillStyle = `rgb(${k},${k - 4},${k - 6})`; b.fillRect(x + xx + 1, y + yy, 30, 14); } }
  // entrance: stone surround, double glass doors, transom
  {
    const [x, y] = cell(TILE.door);
    b.fillStyle = '#e7dfd0'; b.fillRect(x, y, S, S);
    b.fillStyle = '#3a3a3d'; b.fillRect(x + 24, y + 22, S - 48, S - 22);
    const gr = b.createLinearGradient(x, y, x, y + S);
    gr.addColorStop(0, '#7d9db3'); gr.addColorStop(1, '#2a3e4f');
    b.fillStyle = gr; b.fillRect(x + 32, y + 30, S - 64, 46);                       // transom
    b.fillRect(x + 32, y + 86, (S - 72) / 2, S - 92); b.fillRect(x + S / 2 + 4, y + 86, (S - 72) / 2, S - 92);
    b.fillStyle = '#c9c2b4'; b.fillRect(x + S / 2 - 14, y + 150, 6, 40); b.fillRect(x + S / 2 + 8, y + 150, 6, 40);
    g.fillStyle = '#ffe2a8'; g.fillRect(x + 32, y + 30, S - 64, 46);
    g.fillRect(x + 32, y + 86, (S - 72) / 2, S - 92); g.fillRect(x + S / 2 + 4, y + 86, (S - 72) / 2, S - 92);
  }
  // modern glass curtain wall
  for (const t of [TILE.glassUpper, TILE.glassGround]) {
    const [x, y] = cell(t);
    const gr = b.createLinearGradient(x, y, x + S, y + S);
    gr.addColorStop(0, '#8fb3c4'); gr.addColorStop(0.5, '#4d7486'); gr.addColorStop(1, '#2e4b5a');
    b.fillStyle = gr; b.fillRect(x, y, S, S);
    b.fillStyle = '#cfd6d8';
    for (let i = 0; i <= S; i += 64) b.fillRect(x + i - 3, y, 6, S);
    b.fillRect(x, y, S, 8); b.fillRect(x, y + (t === TILE.glassUpper ? 190 : 210), S, t === TILE.glassUpper ? 40 : 8);
    g.fillStyle = '#e8d8b0';
    for (let i = 0; i < S; i += 64) g.fillRect(x + i + 4, y + 10, 56, t === TILE.glassUpper ? 176 : 196);
  }
  // precast panels with ribbon windows
  for (const t of [TILE.panelUpper, TILE.panelGround]) {
    const [x, y] = cell(t);
    b.fillStyle = '#d6d1c6'; b.fillRect(x, y, S, S);
    b.fillStyle = 'rgba(0,0,0,0.12)'; b.fillRect(x + S / 2, y, 2, S);
    const top = t === TILE.panelUpper ? 70 : 60, h = t === TILE.panelUpper ? 96 : 140;
    b.fillStyle = '#5d6a73'; b.fillRect(x, y + top, S, h);
    const gr = b.createLinearGradient(x, y + top, x, y + top + h);
    gr.addColorStop(0, '#6b8aa0'); gr.addColorStop(1, '#22313d');
    b.fillStyle = gr;
    for (let i = 0; i < S; i += 64) b.fillRect(x + i + 4, y + top + 4, 56, h - 8);
    g.fillStyle = '#f2d69a';
    for (let i = 0; i < S; i += 64) g.fillRect(x + i + 4, y + top + 4, 56, h - 8);
  }

  // historic North Campus: tall white 6-over-6 sash windows under stone keystone lintels
  const sash = (t, x, y, w, h, arched) => {
    const [cx, cy] = cell(t);
    x += cx; y += cy;
    b.fillStyle = '#e6dccb';                                          // stone surround
    if (arched) { b.beginPath(); b.arc(x + w / 2, y + w / 2, w / 2 + 9, Math.PI, 0); b.lineTo(x + w + 9, y + h + 4); b.lineTo(x - 9, y + h + 4); b.closePath(); b.fill(); }
    else { b.fillRect(x - 10, y - 16, w + 20, 14); b.fillStyle = '#d9cdb8'; b.fillRect(x + w / 2 - 8, y - 18, 16, 18); }
    b.fillStyle = '#e6dccb'; b.fillRect(x - 8, y + h, w + 16, 9);   // sill
    b.fillStyle = 'rgba(0,0,0,0.3)'; b.fillRect(x - 8, y + h + 9, w + 16, 3);
    b.fillStyle = '#fbf8f2';
    if (arched) { b.beginPath(); b.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); b.lineTo(x + w, y + h); b.lineTo(x, y + h); b.closePath(); b.fill(); }
    else b.fillRect(x, y, w, h);
    const gx = x + 5, gy = y + 5, gw = w - 10, gh = h - 10;
    const grad = b.createLinearGradient(gx, gy, gx + gw, gy + gh);
    grad.addColorStop(0, '#6b8ca3'); grad.addColorStop(0.5, '#2f4558'); grad.addColorStop(1, '#1e2c39');
    b.fillStyle = grad;
    if (arched) { b.beginPath(); b.arc(x + w / 2, y + w / 2, w / 2 - 5, Math.PI, 0); b.lineTo(gx + gw, gy + gh); b.lineTo(gx, gy + gh); b.closePath(); b.fill(); }
    else b.fillRect(gx, gy, gw, gh);
    b.fillStyle = '#fbf8f2';                                          // muntins: 3 x 2 panes per sash
    b.fillRect(x, y + h / 2 - 3, w, 6);
    for (const f of [1 / 3, 2 / 3]) b.fillRect(x + w * f - 2, y + (arched ? w / 2 : 0), 4, h - (arched ? w / 2 : 0));
    for (const f of [1 / 4, 3 / 4]) b.fillRect(x, y + h * f - 2, w, 4);
    g.fillStyle = '#ffd9a0';
    if (arched) { g.beginPath(); g.arc(x + w / 2, y + w / 2, w / 2 - 5, Math.PI, 0); g.lineTo(gx + gw, gy + gh); g.lineTo(gx, gy + gh); g.closePath(); g.fill(); }
    else g.fillRect(gx, gy, gw, gh);
    g.fillStyle = '#000'; g.fillRect(x, y + h / 2 - 3, w, 6);
  };
  for (const t of [TILE.historicUpper, TILE.historicGround, TILE.slitBrick]) { const [x, y] = cell(t); bricks(x, y, x + S, y + S, [150, 58, 40]); }
  sash(TILE.historicUpper, 84, 40, 88, 170, false);
  { const [x, y] = cell(TILE.historicGround); b.fillStyle = '#d8d0c2'; b.fillRect(x, y + S - 34, S, 34); }
  sash(TILE.historicGround, 80, 34, 96, 176, true);
  // slate roof: overlapping blue-grey courses
  { const [x, y] = cell(TILE.slate); b.fillStyle = '#3d4450'; b.fillRect(x, y, S, S); for (let yy = 0, r = 0; yy < S; yy += 14, r++) for (let xx = -(r % 2) * 13; xx < S; xx += 26) { const k = 0.85 + R() * 0.25; b.fillStyle = `rgb(${70 * k | 0},${78 * k | 0},${90 * k | 0})`; b.fillRect(x + xx + 1, y + yy, 24, 13); } }
  // brick with narrow slit windows (library bookstack tower)
  for (const sx of [64, 160]) {
    const [x, y] = cell(TILE.slitBrick);
    b.fillStyle = '#e2dacb'; b.fillRect(x + sx - 4, y + 24, 30, 6); b.fillRect(x + sx - 4, y + 222, 30, 6);
    b.fillStyle = '#26323d'; b.fillRect(x + sx, y + 30, 22, 192);
    g.fillStyle = '#f5d39a'; g.fillRect(x + sx, y + 30, 22, 192);
  }

  const tex = (c) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    return t;
  };
  return { map: tex(base), emissiveMap: tex(glow) };
}

/**
 * Patch a Lambert material so `map`/`emissiveMap` are sampled from an atlas tile given by
 * the per-vertex `tile` attribute, repeating within the tile (fract) without mip seams.
 */
export function useAtlas(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 tile;\nvarying vec2 vTile;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvTile = tile;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vTile;\nvec2 atlasUv(vec2 uv){ return vTile + (fract(uv) * 0.94 + 0.03) * ${(1 / N).toFixed(6)}; }`)
      .replace('#include <map_fragment>', `
        vec2 aUv = atlasUv(vMapUv);
        vec2 gx = dFdx(vMapUv) * ${(0.94 / N).toFixed(6)}, gy = dFdy(vMapUv) * ${(0.94 / N).toFixed(6)};
        diffuseColor *= textureGrad(map, aUv, gx, gy);`)
      .replace('#include <emissivemap_fragment>', `
        totalEmissiveRadiance *= textureGrad(emissiveMap, aUv, gx, gy).rgb;`);
  };
  material.customProgramCacheKey = () => 'wolf-atlas';
  return material;
}
