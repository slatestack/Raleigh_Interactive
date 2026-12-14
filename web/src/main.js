import * as THREE from 'three';
import { World } from './world.js';
import { Player, TUNING } from './player.js';
import { Sky } from './sky.js';
import { Crowd } from './npc.js';
import { HUD } from './hud.js';
import { formatClock, raleighNow, raleighToUTC, sunPosition } from './solar.js';

const ORIGIN = { lat: 35.78629, lon: -78.66378 };
const QUALITY = {
  low: { shadows: 0, ratio: 0.75, treeShadows: false, far: 1300, crowd: 30 },
  medium: { shadows: 1024, ratio: 1.0, treeShadows: false, far: 1900, crowd: 60 },
  high: { shadows: 2048, ratio: 1.5, treeShadows: true, far: 2600, crowd: 90 },
};
const store = {
  get(k, d) { try { const v = localStorage.getItem(`wolfpack:${k}`); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`wolfpack:${k}`, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};

const $ = (id) => document.getElementById(id);
const loadBar = $('load-bar'), loadText = $('load-text');

async function fetchWithProgress(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const total = Number(res.headers.get('Content-Length')) || 700000;
  const reader = res.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    loadBar.style.width = `${Math.min(95, (got / total) * 80)}%`;
    loadText.textContent = `Downloading campus map… ${(got / 1e6).toFixed(2)} MB`;
  }
  const buf = new Uint8Array(got);
  let o = 0;
  for (const p of parts) { buf.set(p, o); o += p.length; }
  return JSON.parse(new TextDecoder().decode(buf));
}

function webglOK() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}

async function start() {
  if (!webglOK()) { loadText.textContent = 'This browser cannot run 3D graphics (WebGL is off). Try Chrome or Edge.'; return; }
  const data = await fetchWithProgress('./data/campus.json');
  loadText.textContent = 'Building campus…';
  loadBar.style.width = '85%';
  await new Promise((r) => setTimeout(r, 30));

  let qualityName = store.get('quality', 'medium');
  if (!QUALITY[qualityName]) qualityName = 'medium';
  let Q = QUALITY[qualityName];

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.ratio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  $('game').appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.3, Q.far + 1500);
  const sky = new Sky(scene, renderer);
  sky.setShadows(Q.shadows);
  const world = new World(data, scene, { treeShadows: Q.treeShadows });
  const player = new Player(world, scene, camera);
  const crowd = new Crowd(world, scene, Q.crowd);
  const hud = new HUD(document.body, data, world);
  scene.fog.far = Q.far;

  // ---- start position: last saved spot, else the Belltower -------------------------
  const belltower = data.landmarks.find((l) => l.id === 'belltower') || data.landmarks[0];
  const saved = store.get('position', null);
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) player.teleport(saved.x, saved.y, saved.heading || 0);
  else { player.teleport(belltower.sx, belltower.sy, belltower.heading); player.pitch = 0.22; }

  // ---- game clock (Raleigh time) ---------------------------------------------------------
  const today = raleighNow();
  const game = {
    date: today, hours: store.get('hours', 13), timeScale: store.get('timeScale', 30), clockText: '',
    get utc() { return raleighToUTC(this.date.year, this.date.month, this.date.day, this.hours); },
  };

  // ---- input -----------------------------------------------------------------------------------
  const input = { forward: false, back: false, left: false, right: false, sprint: false, jump: false, down: false };
  const keymap = { KeyW: 'forward', ArrowUp: 'forward', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', ShiftLeft: 'sprint', ShiftRight: 'sprint', Space: 'jump', KeyC: 'down', ControlLeft: 'down' };
  let playing = false;
  const startScreen = $('start'), pauseHint = $('pause-hint');
  const canvas = renderer.domElement;
  let dragLook = false, dragging = false, lastX = 0, lastY = 0;

  function lockPointer() {
    try {
      const p = canvas.requestPointerLock?.();
      if (p && p.catch) p.catch(() => { dragLook = true; });
    } catch { dragLook = true; }
  }
  function play() {
    playing = true;
    startScreen.hidden = true;
    pauseHint.hidden = true;
    lockPointer();
  }
  $('play').addEventListener('click', play);
  canvas.addEventListener('click', () => { if (playing && !document.pointerLockElement && !dragLook && !hud.mapOpen) lockPointer(); });
  document.addEventListener('pointerlockchange', () => {
    if (!document.pointerLockElement && playing && !hud.mapOpen && !dragLook) pauseHint.hidden = false;
    else pauseHint.hidden = true;
  });
  document.addEventListener('pointerlockerror', () => { dragLook = true; pauseHint.hidden = true; });
  document.addEventListener('mousemove', (e) => {
    if (!playing || hud.mapOpen) return;
    if (document.pointerLockElement === canvas) player.look(e.movementX, e.movementY);
    else if (dragging) { player.look(e.clientX - lastX, e.clientY - lastY); lastX = e.clientX; lastY = e.clientY; }
  });
  canvas.addEventListener('mousedown', (e) => { dragging = true; lastX = e.clientX; lastY = e.clientY; });
  window.addEventListener('mouseup', () => { dragging = false; });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); player.zoom(e.deltaY); }, { passive: false });

  function nearestLandmark() {
    let best = null, bd = Infinity;
    for (const l of data.landmarks) {
      const d = Math.min(Math.hypot(l.x - player.mapX, l.y - player.mapY) - 18, Math.hypot(l.sx - player.mapX, l.sy - player.mapY) - 6);
      if (d < bd) { bd = d; best = l; }
    }
    return bd < 12 ? best : null;
  }
  function travel(l) {
    player.teleport(l.sx, l.sy, l.heading);
    if (world.heightAt(l.x, l.y) > 15) player.pitch = 0.22; // look up at tall landmarks
    hud.closeMap();
    hud.toast(`Travelled to ${l.name}`);
    if (playing && !dragLook) lockPointer();
  }
  function toggleMap() {
    if (hud.mapOpen) { hud.closeMap(); if (!dragLook) lockPointer(); return; }
    hud.openMap(player);
    if (document.pointerLockElement) document.exitPointerLock();
  }

  window.addEventListener('keydown', (e) => {
    if (e.code in keymap) { input[keymap[e.code]] = true; if (playing) e.preventDefault(); }
    if (!playing || e.repeat) return;
    switch (e.code) {
      case 'KeyE': {
        if (hud.plaqueOpen) { hud.hidePlaque(); break; }
        const l = nearestLandmark();
        if (l) hud.showPlaque(l);
        break;
      }
      case 'Escape': if (hud.plaqueOpen) hud.hidePlaque(); if (hud.mapOpen) hud.closeMap(); break;
      case 'KeyM': toggleMap(); break;
      case 'KeyF': hud.toast(player.toggleFly() ? 'Fly mode: Space up, C down, Shift fast. F to land.' : 'Walking'); break;
      case 'AltLeft': case 'KeyX': player.walkToggle = !player.walkToggle; hud.toast(player.walkToggle ? 'Walk' : 'Jog'); e.preventDefault(); break;
      case 'KeyT': game.hours = (game.hours + 1) % 24; hud.toast(`Time: ${formatClock(game.hours)}`); break;
      case 'KeyH': $('help').hidden = !$('help').hidden; break;
      case 'KeyB': beams = !beams; world.setBeamsVisible(beams); hud.toast(beams ? 'Landmark beams on' : 'Landmark beams off'); break;
      case 'Equal': case 'NumpadAdd': hud.miniZoom = Math.min(4, hud.miniZoom * 1.25); break;
      case 'Minus': case 'NumpadSubtract': hud.miniZoom = Math.max(0.4, hud.miniZoom / 1.25); break;
      default: break;
    }
  });
  window.addEventListener('keyup', (e) => { if (e.code in keymap) input[keymap[e.code]] = false; });
  window.addEventListener('blur', () => { for (const k in input) input[k] = false; });
  let beams = true;

  // ---- map screen interactions -------------------------------------------------------------------
  const mapCanvas = $('map-canvas');
  let panning = null;
  mapCanvas.addEventListener('mousedown', (e) => { panning = { x: e.clientX, y: e.clientY, cx: hud.mapView.cx, cy: hud.mapView.cy, moved: false }; });
  window.addEventListener('mousemove', (e) => {
    if (!panning) return;
    const dx = e.clientX - panning.x, dy = e.clientY - panning.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) panning.moved = true;
    hud.mapView.cx = panning.cx - dx / hud.mapView.zoom;
    hud.mapView.cy = panning.cy + dy / hud.mapView.zoom;
    hud.drawMap();
  });
  window.addEventListener('mouseup', (e) => {
    if (panning && !panning.moved && e.target === mapCanvas) { const l = hud.mapPick(e.clientX, e.clientY); if (l) travel(l); }
    panning = null;
  });
  mapCanvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    hud.mapView.zoom = THREE.MathUtils.clamp(hud.mapView.zoom * (e.deltaY > 0 ? 0.85 : 1.18), 0.12, 4);
    hud.drawMap();
  }, { passive: false });
  $('map-list').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-id]');
    if (b) travel(data.landmarks.find((l) => l.id === b.dataset.id));
  });
  $('map-close').addEventListener('click', toggleMap);
  $('map-button').addEventListener('click', () => { if (playing) toggleMap(); });

  // ---- settings -------------------------------------------------------------------------------------
  const qSel = $('quality'), tSel = $('timescale');
  qSel.value = qualityName;
  tSel.value = String(game.timeScale);
  qSel.addEventListener('change', () => {
    qualityName = qSel.value; Q = QUALITY[qualityName]; store.set('quality', qualityName);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.ratio));
    sky.setShadows(Q.shadows);
    world.setTreeShadows(Q.treeShadows);
    scene.fog.far = Q.far;
    hud.toast(`Graphics: ${qualityName}`);
  });
  tSel.addEventListener('change', () => { game.timeScale = Number(tSel.value); store.set('timeScale', game.timeScale); });
  $('reset-pos').addEventListener('click', () => { travel(belltower); });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    if (hud.mapOpen) hud.drawMap();
  });

  // ---- loop ------------------------------------------------------------------------------------------------
  const clock = new THREE.Clock();
  let sunTimer = 0, saveTimer = 0, fpsAcc = 0, fpsN = 0;
  const focus = new THREE.Vector3();
  function frame() {
    const rawDt = clock.getDelta();
    const dt = Math.min(rawDt, 0.1);
    const t = clock.elapsedTime;
    if (playing && !hud.mapOpen && !hud.plaqueOpen) player.update(dt, input);
    else player.update(dt, {});
    game.hours += (dt * game.timeScale) / 3600;
    if (game.hours >= 24) game.hours -= 24;
    game.clockText = formatClock(game.hours);
    sunTimer -= dt;
    focus.set(player.pos.x, 0, player.pos.z);
    if (sunTimer <= 0) {
      sunTimer = 0.25;
      const sp = sunPosition(game.utc, ORIGIN.lat, ORIGIN.lon);
      game.sun = sp;
    }
    sky.update(game.sun.azimuth, game.sun.elevation, focus, camera);
    world.update(t, sky.night, player.mapX, player.mapY);
    crowd.update(dt, player.mapX, player.mapY);
    hud.update(player, game);
    const l = playing && !hud.plaqueOpen ? nearestLandmark() : null;
    hud.setPrompt(l ? `E  ·  Read about ${l.name}` : '');
    renderer.render(scene, camera);
    fpsAcc += rawDt; fpsN++;
    if (fpsAcc > 1) { $('fps').textContent = `${Math.round(fpsN / fpsAcc)} fps`; fpsAcc = 0; fpsN = 0; }
    saveTimer -= dt;
    if (saveTimer <= 0) {
      saveTimer = 5;
      store.set('position', { x: player.mapX, y: player.mapY, heading: player.heading });
      store.set('hours', game.hours);
    }
    requestAnimationFrame(frame);
  }
  game.sun = sunPosition(game.utc, ORIGIN.lat, ORIGIN.lon);
  loadBar.style.width = '100%';
  $('loading').hidden = true;
  startScreen.hidden = false;
  $('stats').textContent = `${data.buildings.length.toLocaleString()} buildings · ${data.roads.length.toLocaleString()} streets and paths · ${world.treeCount.toLocaleString()} trees`;
  window.__wolf = { player, world, game, hud, renderer, travel, play, TUNING }; // handy for debugging in the console
  frame();
}

start().catch((e) => {
  console.error(e);
  loadText.textContent = `Could not start: ${e.message}`;
});
