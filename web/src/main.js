import * as THREE from 'three';
import { World } from './world.js';
import { Player, TUNING } from './player.js';
import { Sky } from './sky.js';
import { Campus } from './people.js';
import { Network } from './network.js';
import { PlayerCar, Traffic, yawOf } from './traffic.js';
import { Interior, kindOfBuilding } from './interior.js';
import { HUD } from './hud.js';
import { Sound } from './audio.js';
import { Trains } from './trains.js';
import { poseSeated } from './figure.js';
import { formatClock, raleighNow, raleighToUTC, sunPosition } from './solar.js';

const ORIGIN = { lat: 35.78629, lon: -78.66378 };
const QUALITY = {
  low: { shadows: 0, range: 70, ratio: 0.75, treeShadows: false, far: 1300, people: 70, cars: 25, trees: 5000 },
  medium: { shadows: 2048, range: 85, ratio: 1.0, treeShadows: false, far: 1900, people: 130, cars: 45, trees: 10000 },
  high: { shadows: 2048, range: 110, ratio: 1.5, treeShadows: true, far: 2600, people: 200, cars: 70, trees: 16000 },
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
  renderer.toneMapping = THREE.NeutralToneMapping; // faithful colours, soft highlights
  renderer.toneMappingExposure = 1.05;
  $('game').appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  // near/far kept tight (fog hides the rest) so distant ground layers do not flicker
  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.5, Q.far + 300);
  const sky = new Sky(scene, renderer);
  sky.setShadows(Q.shadows, Q.range);
  const world = new World(data, scene, { treeShadows: Q.treeShadows, treeLimit: Q.trees });
  const player = new Player(world, scene, camera);
  // Footpaths (and streets, less preferred) for students; streets for traffic; main streets for buses.
  const walkNet = new Network(data.roads.filter((r) => r.k === 'path' || r.k === 'steps' || r.k === 'road'),
    (r) => (r.k === 'road' ? (['primary', 'secondary'].includes(r.c) ? 2.5 : 1.5) : 1));
  const driveNet = new Network(data.roads.filter((r) => r.k === 'road' && !['service', 'track', 'unknown', 'living_street'].includes(r.c)));
  const busNet = new Network(data.roads.filter((r) => r.k === 'road' && ['primary', 'secondary', 'tertiary', 'residential', 'unclassified'].includes(r.c)));
  // Population and traffic are fixed at load; a quality change applies to them on the next visit.
  const campus = new Campus(world, scene, walkNet, Q.people);
  const traffic = new Traffic(world, scene, driveNet, busNet, Q.cars, 4);
  const trains = new Trains(world, scene, data.roads);
  const car = new PlayerCar(world, scene);
  let mode = 'foot'; // foot | drive | bus
  let inside = null; // the Interior you are in, or null
  let bus = null;
  let lastLook = 0;
  const hud = new HUD(document.body, data, world);
  const sound = new Sound();
  let volume = Number(store.get('volume', 0.8));
  if (!Number.isFinite(volume)) volume = 0.8;
  sound.volume = volume;
  sound.musicOn = store.get('music', true);
  scene.fog.far = Q.far;

  // ---- start position: last saved spot, else the Belltower -------------------------
  const belltower = data.landmarks.find((l) => l.id === 'belltower') || data.landmarks[0];
  const saved = store.get('position', null);
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) player.teleport(saved.x, saved.y, saved.heading || 0);
  else { player.teleport(belltower.sx, belltower.sy, belltower.heading); player.pitch = 0.22; }
  car.summon(player.mapX, player.mapY, player.heading); // your car waits beside you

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
    const first = !sound.ctx;
    sound.start(); // browsers allow audio only after a click
    if (first) setTimeout(() => sound.intro(), 60);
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
    if (document.pointerLockElement === canvas) { player.look(e.movementX, e.movementY); lastLook = performance.now(); }
    else if (dragging) { player.look(e.clientX - lastX, e.clientY - lastY); lastX = e.clientX; lastY = e.clientY; lastLook = performance.now(); }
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
    leaveVehicle(false);
    if (inside) exitBuilding(false);
    player.teleport(l.sx, l.sy, l.heading);
    if (world.heightAt(l.x, l.y) > 15) player.pitch = 0.22; // look up at tall landmarks
    hud.closeMap();
    hud.toast(`Travelled to ${l.name}`);
    if (playing && !dragLook) lockPointer();
  }
  // ---- vehicle cameras: C cycles; the choice is remembered per vehicle -----------------------------
  const CAMS = {
    drive: [['chase', 'Chase camera'], ['driver', "Driver's seat"], ['back', 'Back seat'], ['hood', 'Hood camera']],
    bus: [['chase', 'Outside the bus'], ['seat', 'Your seat'], ['aisle', 'Down the aisle'], ['front', 'Front, by the driver']],
  };
  const camPref = { drive: store.get('camDrive', 0), bus: store.get('camBus', 0) };
  let vehYaw = 0;
  function camName() { const list = CAMS[mode]; return list ? list[(camPref[mode] || 0) % list.length][0] : 'chase'; }
  function cycleCam() {
    const list = CAMS[mode];
    camPref[mode] = ((camPref[mode] || 0) + 1) % list.length;
    store.set(mode === 'drive' ? 'camDrive' : 'camBus', camPref[mode]);
    if (camName() !== 'chase') { player.yaw = vehYaw; player.pitch = -0.08; }
    hud.toast(`Camera: ${list[camPref[mode]][1]}  (C to change)`);
  }
  /** Sit the player's figure in a vehicle seat (it rides along as a child of the model). */
  function seat(model, pos, scale, armsForward) {
    model.add(player.model);
    player.model.position.copy(pos);
    player.model.position.y -= 0.85 * scale; // pos is the hip point; the figure's origin is its feet
    player.model.rotation.set(0, 0, 0);
    player.model.scale.setScalar(scale);
    poseSeated(player.parts, armsForward);
  }
  function enterCar() {
    mode = 'drive';
    const L = car.model.userData.layout;
    seat(car.model, L.driver, L.scale, true);
    vehYaw = player.yaw = yawOf(car.dx, car.dy);
    if (camName() !== 'chase') player.pitch = -0.08;
    sound.carStart();
    hud.toast('Driving: W gas, S brake/reverse, A/D steer, Shift boost, Space handbrake, Q horn. C changes camera. E to get out.', 4600);
  }
  function boardBus(b) {
    mode = 'bus'; bus = b;
    const L = b.model.userData.layout;
    seat(b.model, L.seat, L.scale, false);
    vehYaw = player.yaw = yawOf(b.dx, b.dy);
    if (camName() !== 'chase') player.pitch = -0.08;
    sound.busChime();
    hud.toast(`On Wolfline ${b.n}. C changes camera (try "Your seat"). E to get off anywhere.`, 4600);
  }
  /** Step out of the car or bus beside it. */
  function leaveVehicle(announce = true) {
    if (mode === 'foot') return;
    const v = mode === 'drive' ? car : bus;
    const side = mode === 'drive' ? 2.4 : 2.6;
    const rx = v.dy, ry = -v.dx; // right of travel
    for (const sgn of [-1, 1]) {
      const x = v.x - rx * side * sgn, y = v.y - ry * side * sgn;
      if (!world.isBlocked(x, y, 0.6)) { player.teleport(x, y, player.heading); break; }
    }
    if (mode === 'drive') car.v = 0;
    mode = 'foot'; bus = null;
    scene.add(player.model);
    player.model.scale.setScalar(1);
    player.model.rotation.set(0, player.facing, 0);
    player.model.position.copy(player.pos);
    setNear(0.5);
    if (announce) hud.toast('On foot');
  }
  function occupantsOf(b) {
    return b.n ? campus.people.filter((p) => p.state === 'inside' && p.place && p.place.name === b.n)
      .map((p) => ({ line: campus.line(p, game.hours), shirt: null })) : [];
  }
  /** Take the stairs: rebuild the interior for the next floor up or down. */
  function changeFloor(dir) {
    const b = inside.building, kind = inside.kind, level = inside.level + dir;
    inside.dispose();
    inside = new Interior(b, kind, occupantsOf(b), Math.floor(game.hours * 7) + level * 31, level);
    player.world = inside;
    inside.scene.add(player.model);
    const a = inside.arrival(dir);
    player.teleport(a.x, a.y, 180);
    player.pitch = -0.55;
    hud.setInterior(inside);
    sound.stairs();
    hud.toast(`${b.n || 'Building'}: floor ${level + 1} of ${inside.floors}`);
  }
  function enterBuilding(b) {
    const kind = kindOfBuilding(b);
    inside = new Interior(b, kind, occupantsOf(b), Math.floor(game.hours * 7));
    player.world = inside;
    inside.scene.add(player.model);
    player.fly = false;
    player.teleport(inside.spawn.x, inside.spawn.y, 0);
    player.pitch = -0.55; player.camDist = Math.max(player.camDist, 8);
    camera.fov = 52; camera.updateProjectionMatrix(); // less lean on the walls when looking down
    hud.setInterior(inside);
    sound.door();
    hud.toast(`${b.n || 'Building'}: E on the red mat to leave${inside.floors > 1 ? ` · ${inside.floors} floors, stairs at the back of the lobby` : ''}`, 4200);
  }
  function exitBuilding(announce = true) {
    if (!inside) return;
    const b = inside.building;
    inside.dispose();
    inside = null;
    player.world = world;
    scene.add(player.model);
    hud.setInterior(null);
    sound.door();
    const d = b.door;
    const heading = (Math.atan2(d.nx, d.ny) * 180) / Math.PI; // facing away from the building
    player.teleport(d.x + d.nx * 0.8, d.y + d.ny * 0.8, (heading + 360) % 360);
    player.pitch = -0.18;
    camera.fov = 60; camera.updateProjectionMatrix();
    if (announce) hud.toast('Back outside');
  }
  function interact() {
    if (hud.plaqueOpen) { hud.hidePlaque(); return; }
    if (inside) {
      if (Math.hypot(inside.exit.x - player.mapX, inside.exit.y - player.mapY) < 2.4) { exitBuilding(); return; }
      const st = inside.stairNear(player.mapX, player.mapY);
      if (st) { changeFloor(st.dir); return; }
      const who = inside.nearestPerson(player.mapX, player.mapY);
      if (who && who.line) hud.toast(who.line, 4500);
      return;
    }
    if (mode !== 'foot') { leaveVehicle(); return; }
    if (car.placed && Math.hypot(car.x - player.mapX, car.y - player.mapY) < 4.5) { enterCar(); return; }
    const b = traffic.nearestBus(player.mapX, player.mapY, 8);
    if (b) { if (b.v < 1.5) boardBus(b); else hud.toast('Wait for the bus to stop'); return; }
    const door = world.doorNear(player.mapX, player.mapY);
    if (door) { enterBuilding(door); return; }
    const l = nearestLandmark();
    if (l) { hud.showPlaque(l); return; }
    const s = campus.nearest(player.mapX, player.mapY, 3.5);
    if (s) hud.toast(campus.line(s, game.hours), 4500);
  }
  function promptText() {
    if (hud.plaqueOpen) return '';
    if (inside) {
      if (Math.hypot(inside.exit.x - player.mapX, inside.exit.y - player.mapY) < 2.4) return 'E  ·  Go outside';
      const st = inside.stairNear(player.mapX, player.mapY);
      if (st) return `E  ·  ${st.dir > 0 ? 'Upstairs' : 'Downstairs'} to floor ${inside.level + 1 + st.dir}`;
      const who = inside.nearestPerson(player.mapX, player.mapY);
      return who && who.line ? `E  ·  Talk to ${who.line.split(':')[0]}` : '';
    }
    if (mode === 'drive') return '';
    if (mode === 'bus') return 'E  ·  Get off the bus';
    if (car.placed && Math.hypot(car.x - player.mapX, car.y - player.mapY) < 4.5) return 'E  ·  Drive your car';
    const b = traffic.nearestBus(player.mapX, player.mapY, 8);
    if (b) return b.v < 1.5 ? `E  ·  Board Wolfline ${b.n}` : `Wolfline ${b.n} is pulling in…`;
    const l = nearestLandmark();
    const door = world.doorNear(player.mapX, player.mapY);
    if (door) return `E  ·  Go into ${door.n || 'the building'}${l ? `   ·   R  ·  Read about ${l.name}` : ''}`;
    if (l) return `E  ·  Read about ${l.name}`;
    const s = campus.nearest(player.mapX, player.mapY, 3.5);
    if (s) return `E  ·  Talk to ${s.name}`;
    return '';
  }

  function toggleMap() {
    if (inside && !hud.mapOpen) { hud.toast('Step outside to use the campus map'); return; }
    if (hud.mapOpen) { hud.closeMap(); if (!dragLook) lockPointer(); return; }
    hud.openMap(player);
    if (document.pointerLockElement) document.exitPointerLock();
  }

  window.addEventListener('keydown', (e) => {
    if (e.code in keymap) { input[keymap[e.code]] = true; if (playing) e.preventDefault(); }
    if (!playing || e.repeat) return;
    switch (e.code) {
      case 'KeyE': interact(); break;
      case 'KeyR': { if (inside) break; const l = nearestLandmark(); if (l) hud.showPlaque(l); break; }
      case 'KeyV':
        if (mode !== 'foot' || inside) break;
        hud.toast(car.summon(player.mapX, player.mapY, player.heading) ? 'Your car is here. E to drive.' : 'No room for the car here');
        break;
      case 'Escape': if (hud.plaqueOpen) hud.hidePlaque(); if (hud.mapOpen) hud.closeMap(); break;
      case 'KeyM': toggleMap(); break;
      case 'KeyF': if (mode !== 'foot' || inside) break; hud.toast(player.toggleFly() ? 'Fly mode: Space up, C down, Shift fast. F to land.' : 'Walking'); break;
      case 'AltLeft': case 'KeyX': player.walkToggle = !player.walkToggle; hud.toast(player.walkToggle ? 'Walk' : 'Jog'); e.preventDefault(); break;
      case 'KeyQ': if (mode === 'drive') sound.horn(); break;
      case 'KeyK': setMusic(!sound.musicOn); hud.toast(sound.musicOn ? 'Music on' : 'Music off'); break;
      case 'KeyN': setVolume(volume > 0 ? 0 : (store.get('volumeOn', 0.8) || 0.8)); hud.toast(volume > 0 ? 'Sound on' : 'Sound off'); break;
      case 'KeyC': if (mode !== 'foot') cycleCam(); break;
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
    sky.setShadows(Q.shadows, Q.range);
    camera.far = Q.far + 300; camera.updateProjectionMatrix();
    world.setTreeShadows(Q.treeShadows);
    scene.fog.far = Q.far;
    hud.toast(`Graphics: ${qualityName}`);
  });
  tSel.addEventListener('change', () => { game.timeScale = Number(tSel.value); store.set('timeScale', game.timeScale); });
  const vSel = $('volume');
  function setVolume(v) {
    volume = v; store.set('volume', v); if (v > 0) store.set('volumeOn', v);
    sound.setVolume(v);
    vSel.value = String(v);
    if (vSel.value !== String(v)) vSel.value = '0.8';
  }
  const mSel = $('music');
  function setMusic(on) { store.set('music', on); sound.musicOn = on; if (sound.ctx) sound.setMusic(on); mSel.value = on ? 'on' : 'off'; }
  mSel.value = sound.musicOn ? 'on' : 'off';
  mSel.addEventListener('change', () => setMusic(mSel.value === 'on'));
  vSel.value = String(volume); if (vSel.value !== String(volume)) vSel.value = '0.8';
  vSel.addEventListener('change', () => { setVolume(Number(vSel.value)); if (playing) sound.start(); });
  $('reset-pos').addEventListener('click', () => { travel(belltower); });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    if (hud.mapOpen) hud.drawMap();
  });

  // ---- loop ------------------------------------------------------------------------------------------------
  const clock = new THREE.Clock();
  let sunTimer = 0, saveTimer = 0, fpsAcc = 0, fpsN = 0, soundTimer = 0, thudUntil = 0, lastStep = 0, lastHour = null;
  const mix = { day: 1, night: 0, indoors: false, crowd: 0, trafficNear: 0, car: null, bus: null, train: null, trees: 0.6, room: null };
  const focus = new THREE.Vector3();
  function frame() {
    const rawDt = clock.getDelta();
    const dt = Math.min(rawDt, 0.1);
    const t = clock.elapsedTime;
    const active = playing && !hud.mapOpen && !hud.plaqueOpen;
    let speed = 0;
    if (mode === 'drive') {
      const before = Math.abs(car.v);
      const others = trains.collisionPoints(car.x, car.y, 60, traffic.cars.concat(traffic.buses));
      if (car.update(dt, active ? input : {}, others) && before > 3 && t > thudUntil) {
        sound.thud(Math.min(1, before / 15)); thudUntil = t + 0.6;
      }
      followVehicle(car, car.model, dt, 9, 0);
      speed = Math.abs(car.v);
    } else if (mode === 'bus') {
      followVehicle(bus, bus.model, dt, 16, 1.4);
      speed = bus.v;
    } else {
      player.update(dt, active ? input : {});
      if (!inside) { // a passing train shoves you off the track
        const out = trains.pushOut(player.mapX, player.mapY);
        if (out) { player.pos.x = out[0]; player.pos.z = -out[1]; }
      }
      // a footstep each time a foot lands (twice per stride cycle)
      const stepN = Math.floor(player.phase / Math.PI);
      if (stepN !== lastStep && player.onGround && !player.fly && (player.speed || 0) > 0.6) {
        sound.step(inside || world.nearRoad(player.mapX, player.mapY, 0.3) ? 'hard' : 'soft', Math.min(1, player.speed / 5), !!inside);
      }
      lastStep = stepN;
    }
    hud.setSpeed(mode === 'foot' ? null : speed);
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
    const dtGame = (dt * game.timeScale) / 3600;
    campus.update(dt, dtGame, game.hours, player.mapX, player.mapY, t);
    const obstacles = campus.walkers();
    if (mode === 'foot' && !inside) obstacles.push({ x: player.mapX, y: player.mapY, r: 0.5 });
    if (car.placed) obstacles.push({ x: car.x, y: car.y, r: 2.4 });
    const trainInfo = trains.update(dt, player.mapX, player.mapY);
    trains.crossingObstacles(obstacles);
    traffic.update(dt, obstacles, sky.night);
    // ---- sound mix
    soundTimer -= dt;
    if (soundTimer <= 0) {
      soundTimer = 0.2;
      let near = 0, crowd = 0;
      if (!inside) {
        for (const v of traffic.cars.concat(traffic.buses)) {
          const d = Math.hypot(v.x - player.mapX, v.y - player.mapY);
          if (d < 80) near += (1 - d / 80) ** 2;
        }
        for (const w of campus.walkers()) if (Math.hypot(w.x - player.mapX, w.y - player.mapY) < 40) crowd++;
      } else crowd = inside.people?.length ?? 0;
      mix.trafficNear = Math.min(1, near);
      mix.room = inside ? (inside.describe(player.mapX, player.mapY).includes('Lecture') ? 'lecture' : 'room') : null;
      mix.crowd = Math.min(1, crowd / 10);
    }
    mix.day = 1 - sky.night; mix.night = sky.night; mix.indoors = !!inside;
    const inp = active ? input : {};
    mix.car = mode === 'drive' ? { speed: car.v, throttle: (inp.forward && car.v > -0.5) || (inp.back && car.v < 0.5), brake: inp.back && car.v > 0.5,
      reverse: car.v < -0.3, steer: (inp.right ? 1 : 0) - (inp.left ? 1 : 0), handbrake: !!inp.jump, boost: !!inp.sprint } : null;
    mix.bus = mode === 'bus' ? { speed: bus.v } : null;
    mix.train = trainInfo;
    mix.trees = 0.6;
    sound.update(dt, mix);
    const hourNow = Math.floor(game.hours);
    if (hourNow !== lastHour) {
      if (lastHour !== null && game.timeScale > 0) sound.chime(hourNow % 12 || 12, inside ? 400 : Math.hypot(belltower.x - player.mapX, belltower.y - player.mapY));
      lastHour = hourNow;
    }
    car.model.userData.lights.visible = sky.night > 0.3;
    hud.dynamic = traffic.buses.map((b) => ({ x: b.x, y: b.y, color: '#ffb000', size: 5 }));
    for (const v of trains.vehicles) hud.dynamic.push({ x: v.x, y: v.y, color: '#3a3a3a', size: 4 });
    if (car.placed) hud.dynamic.push({ x: car.x, y: car.y, color: '#ffffff', size: 4 });
    hud.update(player, game);
    hud.setPrompt(playing ? promptText() : '');
    renderer.render(inside ? inside.scene : scene, camera);
    fpsAcc += rawDt; fpsN++;
    if (fpsAcc > 1) { $('fps').textContent = `${Math.round(fpsN / fpsAcc)} fps`; fpsAcc = 0; fpsN = 0; }
    saveTimer -= dt;
    if (saveTimer <= 0) {
      saveTimer = 5;
      if (inside) store.set('position', { x: inside.building.door.x, y: inside.building.door.y, heading: player.heading });
      else store.set('position', { x: player.mapX, y: player.mapY, heading: player.heading });
      store.set('hours', game.hours);
    }
    requestAnimationFrame(frame);
  }
  function setNear(n) { if (camera.near !== n) { camera.near = n; camera.updateProjectionMatrix(); } }
  /** Camera follows a vehicle: chase camera behind it, or a seat inside it (mouse looks around). */
  const eye = new THREE.Vector3(), lookAt = new THREE.Vector3();
  function followVehicle(v, model, dt, dist, lift) {
    player.pos.set(v.x, world.ground(v.x, v.y) + lift, -v.y);
    const yv = yawOf(v.dx, v.dy);
    const turn = ((yv - vehYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    vehYaw = yv;
    const cam = camName();
    if (cam === 'chase') {
      setNear(0.5);
      if (performance.now() - lastLook > 1500) {
        const d = ((yv - player.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        player.yaw += d * (1 - Math.exp(-3 * dt));
        player.pitch += (-0.2 - player.pitch) * (1 - Math.exp(-2 * dt));
      }
      const keep = player.camDist;
      player.camDist = Math.max(keep, dist);
      player.updateCamera(dt);
      player.camDist = keep;
      return;
    }
    // inside: the view turns with the vehicle; the mouse looks around; it eases back to the
    // road ahead from the driver's seat and the hood
    setNear(0.05);
    player.yaw += turn;
    if ((cam === 'driver' || cam === 'hood' || cam === 'front') && performance.now() - lastLook > 2000) {
      const d = ((yv - player.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      player.yaw += d * (1 - Math.exp(-2.5 * dt));
      player.pitch += (-0.08 - player.pitch) * (1 - Math.exp(-2 * dt));
    }
    model.updateMatrixWorld(true);
    eye.copy(model.userData.layout.cams[cam]).applyMatrix4(model.matrixWorld);
    const p = player.pitch + model.rotation.x, cp = Math.cos(p);
    lookAt.set(eye.x - Math.sin(player.yaw) * cp, eye.y + Math.sin(p), eye.z - Math.cos(player.yaw) * cp);
    camera.position.copy(eye);
    camera.lookAt(lookAt);
    player.camReady = false; // the chase camera starts fresh when you switch back
  }

  game.sun = sunPosition(game.utc, ORIGIN.lat, ORIGIN.lon);
  loadBar.style.width = '100%';
  $('loading').hidden = true;
  startScreen.hidden = false;
  $('stats').textContent = `${data.buildings.length.toLocaleString()} buildings · ${data.roads.length.toLocaleString()} streets and paths · ${world.treeCount.toLocaleString()} trees`;
  window.__wolf = { player, world, game, hud, renderer, scene, camera, THREE, travel, play, TUNING, campus, traffic, car, walkNet, driveNet, busNet,
    get mode() { return mode; }, get inside() { return inside; }, changeFloor, get cam() { return camName(); }, cycleCam, trains, sound, interact, enterBuilding, exitBuilding }; // handy for debugging in the console
  frame();
}

start().catch((e) => {
  console.error(e);
  loadText.textContent = `Could not start: ${e.message}`;
});
