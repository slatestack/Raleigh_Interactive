// All game sound is synthesised with the Web Audio API (no audio files):
// - ambience: gusty wind, rustling leaves, two kinds of birdsong by day, crickets at night,
//   a distant city hum, crowd murmur and traffic by what is near you, a room tone indoors;
// - a quiet generative soundtrack (soft pads and a sparse pentatonic melody; minor at night);
// - your car: a V8-style engine with gears, intake roar, turbo whistle, blow-off, exhaust
//   crackle on lift-off, tyre squeal, a starter motor when you get in; the bus: diesel,
//   air brakes and a door chime;
// - trains: diesel drone, rumble, wheel clatter and a five-chime horn; crossing bells;
// - footsteps, crashes, the horn, doors, and the Belltower striking the hour.

function noiseBuffer(ctx, seconds = 2, kind = 'white') {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, last = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    if (kind === 'pink') { b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0526; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2; }
    else if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
    else d[i] = w;
  }
  return buf;
}

function impulse(ctx, seconds = 2.6, decay = 2.4) {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay);
  }
  return buf;
}

const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
// gear tops in m/s for the player's car (it reaches 34 m/s with boost)
const GEARS = [9.5, 15.5, 21.5, 27.5, 34.5];

export class Sound {
  constructor() {
    this.ctx = null;
    this.volume = 0.8;
    this.musicOn = true;
    this.nextBird = 0;
    this.car = { rpm: 900, gear: 0, boost: 0, lastThrottle: 0, crackleUntil: 0, nextPop: 0, starting: 0, running: false };
    this.nextClack = 0;
    this.nextBell = 0;
    this.lastBusV = 0;
    this.music = { nextChord: 0, chord: 0, nextNote: 0, scale: null };
  }

  /** Must be called from a click (browsers only allow audio after a user gesture). */
  start() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { this.ctx = new AC(); } catch { return; }
    const c = this.ctx;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
    comp.connect(c.destination);
    this.master = c.createGain(); this.master.gain.value = this.volume; this.master.connect(comp);
    this.sfx = c.createGain(); this.sfx.connect(this.master);
    this.reverb = c.createConvolver(); this.reverb.buffer = impulse(c);
    this.reverbOut = c.createGain(); this.reverbOut.gain.value = 0.5;
    this.reverb.connect(this.reverbOut); this.reverbOut.connect(this.master);
    this.musicBus = c.createGain(); this.musicBus.gain.value = this.musicOn ? 1 : 0; this.musicBus.connect(this.master);
    this.musicSend = c.createGain(); this.musicSend.gain.value = 0.7; this.musicSend.connect(this.reverb);
    // music delay (echo) for the melody
    this.delay = c.createDelay(1.5); this.delay.delayTime.value = 0.46;
    const fb = c.createGain(); fb.gain.value = 0.38;
    const dl = c.createBiquadFilter(); dl.type = 'lowpass'; dl.frequency.value = 2200;
    this.delay.connect(dl); dl.connect(fb); fb.connect(this.delay); dl.connect(this.musicBus);

    this.white = noiseBuffer(c, 2, 'white'); this.pink = noiseBuffer(c, 3, 'pink'); this.brown = noiseBuffer(c, 3, 'brown');
    const loop = (buf, filterType, freq, q = 0.7, dest = this.sfx) => {
      const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = c.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q;
      const g = c.createGain(); g.gain.value = 0;
      src.connect(f); f.connect(g); g.connect(dest); src.start(0, Math.random() * 2);
      return { src, f, g };
    };
    this.wind = loop(this.pink, 'lowpass', 500);
    this.leaves = loop(this.white, 'highpass', 3800, 0.5);
    this.city = loop(this.brown, 'lowpass', 140);
    this.crowd = loop(this.pink, 'bandpass', 600, 0.8);
    this.traffic = loop(this.brown, 'lowpass', 220);
    this.room = loop(this.brown, 'lowpass', 160);
    this.hvac = loop(this.pink, 'bandpass', 240, 1.5);
    // crickets: a 4.6 kHz tone gated by a fast pulse
    const cr = c.createOscillator(); cr.frequency.value = 4600;
    const gate = c.createGain(); gate.gain.value = 0;
    const lfo = c.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 28;
    const lfoGain = c.createGain(); lfoGain.gain.value = 0.5;
    lfo.connect(lfoGain); lfoGain.connect(gate.gain);
    this.crickets = c.createGain(); this.crickets.gain.value = 0;
    cr.connect(gate); gate.connect(this.crickets); this.crickets.connect(this.sfx);
    cr.start(); lfo.start();

    // ---- car engine: three harmonics -> drive -> low-pass; intake noise; turbo whistle
    const E = this.eng = {};
    E.out = c.createGain(); E.out.gain.value = 0; E.out.connect(this.sfx);
    E.lp = c.createBiquadFilter(); E.lp.type = 'lowpass'; E.lp.Q.value = 1.4; E.lp.connect(E.out);
    E.shaper = c.createWaveShaper(); E.shaper.curve = this.driveCurve(3); E.shaper.oversample = '2x'; E.shaper.connect(E.lp);
    E.pre = c.createGain(); E.pre.gain.value = 0.5; E.pre.connect(E.shaper);
    E.o1 = c.createOscillator(); E.o1.type = 'sawtooth';
    E.o2 = c.createOscillator(); E.o2.type = 'square';
    E.o3 = c.createOscillator(); E.o3.type = 'sawtooth';
    const g2 = c.createGain(); g2.gain.value = 0.55;
    const g3 = c.createGain(); g3.gain.value = 0.3;
    E.o1.connect(E.pre); E.o2.connect(g2); g2.connect(E.pre); E.o3.connect(g3); g3.connect(E.pre);
    // cross-plane "burble": amplitude wobble at a quarter of the firing rate
    E.lope = c.createOscillator(); E.lope.type = 'sine';
    E.lopeDepth = c.createGain(); E.lopeDepth.gain.value = 0.25;
    E.lope.connect(E.lopeDepth); E.lopeDepth.connect(E.pre.gain);
    for (const o of [E.o1, E.o2, E.o3, E.lope]) o.start();
    E.intake = loop(this.white, 'bandpass', 900, 1.2);
    E.turbo = c.createOscillator(); E.turbo.type = 'sine'; E.turbo.frequency.value = 2500;
    E.turboG = c.createGain(); E.turboG.gain.value = 0;
    E.turbo.connect(E.turboG); E.turboG.connect(this.sfx); E.turbo.start();
    E.screech = loop(this.white, 'bandpass', 1150, 5);
    // ---- bus diesel
    this.bus = c.createGain(); this.bus.gain.value = 0; this.bus.connect(this.sfx);
    this.busLP = c.createBiquadFilter(); this.busLP.type = 'lowpass'; this.busLP.frequency.value = 260; this.busLP.connect(this.bus);
    this.bus1 = c.createOscillator(); this.bus1.type = 'square'; this.bus2 = c.createOscillator(); this.bus2.type = 'sawtooth';
    this.bus1.connect(this.busLP); this.bus2.connect(this.busLP); this.bus1.start(); this.bus2.start();
    // ---- trains: rumble + diesel drone
    this.trainRumble = loop(this.brown, 'lowpass', 170, 0.8);
    this.trainDrone = c.createGain(); this.trainDrone.gain.value = 0; this.trainDrone.connect(this.sfx);
    const tl = c.createBiquadFilter(); tl.type = 'lowpass'; tl.frequency.value = 320; tl.connect(this.trainDrone);
    for (const [f, type] of [[52, 'sawtooth'], [78, 'square'], [104.5, 'sawtooth']]) {
      const o = c.createOscillator(); o.type = type; o.frequency.value = f;
      const g = c.createGain(); g.gain.value = 0.3; o.connect(g); g.connect(tl); o.start();
    }
  }

  driveCurve(k) {
    const n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(k * x) / Math.tanh(k); }
    return curve;
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }
  setMusic(on) {
    this.musicOn = on;
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.8);
  }
  get ok() { return !!this.ctx && this.ctx.state === 'running'; }
  ramp(param, value, tc = 0.3) { param.setTargetAtTime(value, this.ctx.currentTime, tc); }

  /** A short noise burst through a filter: the building block of many effects. */
  burst(t, dur, freq, type = 'bandpass', q = 1, level = 0.1, buf = this.white, dest = this.sfx) {
    const c = this.ctx;
    const src = c.createBufferSource(); src.buffer = buf;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), t + Math.min(0.01, dur / 4)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(t, Math.random() * 1.5, dur + 0.05);
    return { f, g };
  }
  tone(t, freq, dur, level, type = 'sine', dest = this.sfx, attack = 0.005) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
    return { o, g };
  }

  /**
   * Per-frame mix. s: { day, night, indoors, room, crowd, trafficNear, trees,
   *   car: null | { speed, throttle, brake, steer, handbrake, boost, reverse },
   *   bus: null | { speed }, train: null | { running, nearest, headDist, speed, bell, events } }
   */
  update(dt, s) {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime;
    const out = s.indoors ? 0.12 : 1;
    // wind gusts: a slow wander in level and brightness
    const gust = 0.5 + 0.5 * Math.sin(t * 0.21) * Math.sin(t * 0.077 + 1.3);
    this.ramp(this.wind.g.gain, (0.03 + 0.05 * gust) * out, 0.8);
    this.wind.f.frequency.setTargetAtTime(300 + 420 * gust, t, 1);
    this.ramp(this.leaves.g.gain, (0.004 + 0.016 * gust) * (s.trees ?? 0.5) * (s.indoors ? 0 : 1) * (0.4 + 0.6 * s.day), 0.6);
    this.ramp(this.city.g.gain, 0.05 * out, 1);
    this.ramp(this.crowd.g.gain, s.indoors ? (s.room === 'lecture' ? 0.05 : 0.04) + 0.1 * s.crowd : 0.12 * s.crowd);
    this.ramp(this.traffic.g.gain, 0.16 * s.trafficNear * out);
    this.ramp(this.room.g.gain, s.indoors ? 0.07 : 0, 0.5);
    this.ramp(this.hvac.g.gain, s.indoors ? 0.012 : 0, 0.5);
    this.ramp(this.crickets.gain, 0.012 * s.night * out, 1);
    if (!s.indoors && s.day > 0.3 && t > this.nextBird) {
      if (Math.random() < 0.65) this.chirp(); else this.whistle();
      this.nextBird = t + 0.5 + Math.random() * (5 - 3 * s.day);
    }
    this.updateCar(dt, s.car);
    // bus diesel
    if (s.bus) {
      const f = 30 + s.bus.speed * 2.6;
      this.bus1.frequency.setTargetAtTime(f, t, 0.15); this.bus2.frequency.setTargetAtTime(f * 1.5, t, 0.15);
      this.ramp(this.bus.gain, 0.06 + s.bus.speed * 0.003, 0.2);
      if (this.lastBusV > 2 && s.bus.speed < 0.3) this.airBrake();
      this.lastBusV = s.bus.speed;
    } else { this.ramp(this.bus.gain, 0, 0.3); this.lastBusV = 0; }
    this.updateTrain(s.train, s.indoors);
    this.updateMusic(s);
  }

  // ---- your car ------------------------------------------------------------------------
  updateCar(dt, car) {
    const E = this.eng, C = this.car, t = this.ctx.currentTime;
    if (!car) {
      this.ramp(E.out.gain, 0, 0.2); this.ramp(E.intake.g.gain, 0, 0.2); this.ramp(E.turboG.gain, 0, 0.2); this.ramp(E.screech.g.gain, 0, 0.1);
      C.running = false;
      return;
    }
    const speed = Math.abs(car.speed);
    const thr = car.throttle ? 1 : 0;
    // gear selection and rpm
    let rpm;
    if (car.reverse) { C.gear = 0; rpm = 900 + (speed / 7) * 3200; }
    else {
      while (C.gear < GEARS.length - 1 && speed > GEARS[C.gear] * 0.93 && (thr || speed > GEARS[C.gear])) { C.gear++; this.shift(C.boost); }
      while (C.gear > 0 && speed < GEARS[C.gear - 1] * 0.62) C.gear--;
      const lo = C.gear ? GEARS[C.gear - 1] * 0.55 : 0, top = GEARS[C.gear];
      rpm = 900 + Math.max(0, (speed - lo) / (top - lo)) * 5900;
      if (C.gear === 0 && thr && speed < 3) rpm = Math.max(rpm, 2600); // launch revs
    }
    if (car.handbrake && thr) rpm = Math.max(rpm, 5200);
    rpm = Math.min(rpm, 7000);
    // starter: silent while cranking, then an idle flare after the engine catches
    if (C.starting) {
      const k = t - C.starting;
      if (k < 0.75) { this.ramp(E.out.gain, 0, 0.02); return; }
      rpm = Math.max(rpm, 900 + 2400 * Math.exp(-(k - 0.75) * 2.2));
      if (k > 3) C.starting = 0;
    }
    C.running = true;
    C.rpm += (rpm - C.rpm) * Math.min(1, dt * (rpm > C.rpm ? 9 : 5));
    if (C.rpm > 6850 && thr) C.rpm -= 450 * Math.random(); // rev limiter bounce
    const f = (C.rpm / 60) * 4 * 0.5; // firing frequency of a V8, an octave down for weight
    E.o1.frequency.setTargetAtTime(f, t, 0.03);
    E.o2.frequency.setTargetAtTime(f * 0.5, t, 0.03);
    E.o3.frequency.setTargetAtTime(f * 2.01, t, 0.03);
    E.lope.frequency.setTargetAtTime(f * 0.25, t, 0.05);
    const load = thr ? 1 : car.brake ? 0.15 : 0.3;
    E.lp.frequency.setTargetAtTime(240 + C.rpm * 0.22 + load * 1400, t, 0.05);
    this.ramp(E.out.gain, 0.07 + 0.08 * load + C.rpm / 140000, 0.06);
    E.intake.f.frequency.setTargetAtTime(500 + C.rpm * 0.35, t, 0.05);
    this.ramp(E.intake.g.gain, thr * (0.01 + C.rpm / 90000), 0.08);
    // turbo builds with throttle and rpm (more with boost held)
    C.boost += ((thr ? Math.min(1, C.rpm / 5200) * (car.boost ? 1 : 0.7) : 0) - C.boost) * Math.min(1, dt * (thr ? 1.6 : 5));
    E.turbo.frequency.setTargetAtTime(1800 + C.boost * 3200, t, 0.1);
    this.ramp(E.turboG.gain, C.boost * 0.012, 0.1);
    // lift-off: blow-off valve and exhaust crackle
    if (C.lastThrottle && !thr) {
      if (C.boost > 0.45) this.blowOff(C.boost);
      if (C.rpm > 3400) C.crackleUntil = t + 0.5 + Math.random() * 0.6;
    }
    C.lastThrottle = thr;
    if (t < C.crackleUntil && t > C.nextPop) { this.pop(0.5 + Math.random() * 0.5); C.nextPop = t + 0.035 + Math.random() * 0.11; }
    // tyre squeal: handbrake slides, hard cornering, wheelspin from a standstill
    const slip = (car.handbrake && speed > 5 ? 1 : 0) + Math.max(0, Math.abs(car.steer) * speed - 17) / 12 + (thr && car.boost && speed < 6 && speed > 0.5 ? 0.7 : 0);
    E.screech.f.frequency.setTargetAtTime(1000 + 250 * Math.sin(t * 23), t, 0.02);
    this.ramp(E.screech.g.gain, Math.min(1, slip) * 0.09, 0.06);
  }
  /** Gear change: a quick torque cut with a small exhaust "bwap". */
  shift(boost) {
    if (!this.ok) return;
    const t = this.ctx.currentTime, E = this.eng;
    E.out.gain.cancelScheduledValues(t);
    E.out.gain.setTargetAtTime(0.03, t, 0.015);
    E.out.gain.setTargetAtTime(0.15, t + 0.09, 0.05);
    this.car.rpm *= 0.66;
    this.pop(0.9);
    if (boost > 0.5) this.blowOff(boost * 0.7);
  }
  pop(level = 1) {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    this.burst(t, 0.05, 300 + Math.random() * 500, 'lowpass', 0.8, 0.22 * level);
    this.burst(t, 0.03, 2400, 'bandpass', 1.2, 0.05 * level);
  }
  blowOff(level = 1) {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    const b = this.burst(t, 0.45, 2600, 'bandpass', 1.5, 0.07 * level);
    b.f.frequency.setValueAtTime(3400, t); b.f.frequency.exponentialRampToValueAtTime(1200, t + 0.4);
  }
  /** Getting in: door, starter motor cranking, then the engine catches with a rev. */
  carStart() {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime;
    this.door();
    const o = c.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(110, t + 0.25); o.frequency.linearRampToValueAtTime(170, t + 0.95);
    const chop = c.createOscillator(); chop.type = 'square'; chop.frequency.value = 11;
    const cg = c.createGain(); cg.gain.value = 0.5;
    const g = c.createGain(); g.gain.value = 0;
    chop.connect(cg); cg.connect(g.gain);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    o.connect(lp); lp.connect(g); g.connect(this.sfx);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.3); g.gain.setValueAtTime(0.05, t + 0.85); g.gain.linearRampToValueAtTime(0, t + 1.0);
    o.start(t + 0.25); chop.start(t + 0.25); o.stop(t + 1.05); chop.stop(t + 1.05);
    this.car.starting = t + 0.25; this.car.rpm = 900; this.car.gear = 0;
    setTimeout(() => this.pop(1), 1000);
  }
  airBrake() {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    const b = this.burst(t, 0.9, 3000, 'highpass', 0.7, 0.06);
    b.f.frequency.setValueAtTime(4500, t); b.f.frequency.exponentialRampToValueAtTime(1800, t + 0.8);
  }
  busChime() {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    this.tone(t, 988, 0.5, 0.05, 'sine'); this.tone(t + 0.22, 784, 0.7, 0.05, 'sine');
    this.airBrake();
  }

  // ---- trains --------------------------------------------------------------------------
  updateTrain(tr, indoors) {
    const t = this.ctx.currentTime;
    if (!tr || !tr.running) {
      this.ramp(this.trainRumble.g.gain, 0, 1); this.ramp(this.trainDrone.gain, 0, 1);
    } else {
      const muffle = indoors ? 0.25 : 1;
      const near = 1 / (1 + (tr.nearest / 40) ** 2), head = 1 / (1 + (tr.headDist / 90) ** 2);
      this.ramp(this.trainRumble.g.gain, Math.min(0.5, 0.55 * near + 0.04 * head) * muffle, 0.3);
      this.trainRumble.f.frequency.setTargetAtTime(140 + 260 * near, t, 0.3);
      this.ramp(this.trainDrone.gain, 0.16 * head * muffle, 0.3);
      // click-clack: a pair of clicks each time a car's trucks cross a rail joint
      if (tr.nearest < 160 && t > this.nextClack) {
        const lvl = 0.25 * near * muffle;
        if (lvl > 0.004) {
          this.burst(t, 0.04, 1800, 'bandpass', 2, lvl, this.white);
          this.burst(t + 0.11, 0.04, 1500, 'bandpass', 2, lvl * 0.8, this.white);
          this.burst(t, 0.07, 120, 'lowpass', 1, lvl * 1.6, this.brown);
        }
        this.nextClack = t + (13 / Math.max(5, tr.speed)) * (0.85 + Math.random() * 0.3);
      }
      for (const e of tr.events) if (e === 'horn') this.trainHorn(tr.headDist, muffle);
    }
    // crossing bell
    if (tr && tr.bell < 260 && t > this.nextBell) {
      const lvl = Math.min(0.09, 9 / Math.max(30, tr.bell)) * (indoors ? 0.3 : 1);
      for (const [f, a] of [[1480, 1], [2960, 0.4], [3950, 0.25]]) this.tone(t, f, 0.35, lvl * a, 'sine');
      this.nextBell = t + 0.5;
    }
  }
  /** A five-chime diesel horn in the grade-crossing pattern: long, long, short, long. */
  trainHorn(dist, muffle = 1) {
    if (!this.ok) return;
    const c = this.ctx, t0 = c.currentTime;
    const lvl = Math.min(0.24, 30 / Math.max(25, dist)) * muffle;
    if (lvl < 0.005) return;
    const notes = [311.1, 370, 415.3, 493.9, 622.3];
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500 + 1500 * Math.min(1, 200 / dist);
    const g = c.createGain(); g.gain.value = 0; lp.connect(g); g.connect(this.sfx);
    const send = c.createGain(); send.gain.value = 0.35; g.connect(send); send.connect(this.reverb);
    const pattern = [[0, 1.5], [1.9, 1.5], [3.8, 0.55], [4.6, 2.2]];
    g.gain.setValueAtTime(0.0001, t0);
    for (const [s, d] of pattern) {
      g.gain.setValueAtTime(0.0001, t0 + s); g.gain.exponentialRampToValueAtTime(lvl, t0 + s + 0.08);
      g.gain.setValueAtTime(lvl, t0 + s + d - 0.1); g.gain.exponentialRampToValueAtTime(0.0001, t0 + s + d);
    }
    for (const f of notes) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f * (1 + (Math.random() - 0.5) * 0.004);
      const og = c.createGain(); og.gain.value = 0.18;
      o.connect(og); og.connect(lp); o.start(t0); o.stop(t0 + 7);
    }
  }

  // ---- music ---------------------------------------------------------------------------
  updateMusic(s) {
    if (!this.musicOn) return;
    const c = this.ctx, t = c.currentTime, M = this.music;
    const night = s.night > 0.5;
    const level = s.indoors ? 0.7 : s.car ? 0.55 : 1;
    this.ramp(this.musicBus.gain, level, 2);
    // chords: D major by day (Dmaj9, Bm7, Gmaj7, A6), B minor at night (Bm, Gmaj7, Em9, F#m7)
    const DAY = [[50, 57, 64, 66, 69], [47, 54, 62, 66, 69], [43, 50, 59, 62, 66], [45, 52, 59, 62, 64]];
    const NIGHT = [[47, 54, 61, 62, 66], [43, 50, 57, 59, 62], [40, 47, 54, 57, 62], [42, 49, 57, 61, 64]];
    const prog = night ? NIGHT : DAY;
    const len = night ? 10 : 8;
    if (t + 0.2 > M.nextChord) {
      const at = Math.max(t + 0.05, M.nextChord);
      const chord = prog[M.chord % prog.length];
      M.chord++;
      for (const n of chord) this.pad(at, midi(n), len + 2.5, n < 52 ? 0.018 : 0.011);
      M.nextChord = at + len;
      M.scale = night ? [59, 61, 62, 64, 66, 69, 71, 73, 74] : [62, 64, 66, 69, 71, 74, 76, 78, 81];
    }
    if (t > M.nextNote && M.scale) {
      if (Math.random() < (night ? 0.45 : 0.6)) {
        const n = M.scale[Math.floor(Math.random() * M.scale.length)];
        this.pluck(t + 0.02, midi(n), night ? 0.016 : 0.02);
      }
      M.nextNote = t + (night ? 0.9 : 0.6) * (1 + Math.floor(Math.random() * 3));
    }
  }
  pad(t, f, dur, level) {
    const c = this.ctx;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.3;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(level, t + 2.8);
    g.gain.setValueAtTime(level, t + dur - 3); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    lp.connect(g); g.connect(this.musicBus); g.connect(this.musicSend);
    for (const d of [-4, 4]) {
      const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = f; o.detune.value = d;
      o.connect(lp); o.start(t); o.stop(t + dur + 0.1);
    }
  }
  pluck(t, f, level, dest = this.musicBus) {
    const c = this.ctx, o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain();
    o.type = 'sine'; o.frequency.value = f; o2.type = 'triangle'; o2.frequency.value = f * 2;
    const g2 = c.createGain(); g2.gain.value = 0.25;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(level, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
    o.connect(g); o2.connect(g2); g2.connect(g);
    g.connect(dest); g.connect(this.musicSend); g.connect(this.delay);
    o.start(t); o2.start(t); o.stop(t + 2.3); o2.stop(t + 2.3);
  }
  /** Start-of-game cue: a soft rising arpeggio (plays even with the music off). */
  intro() {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    [62, 66, 69, 74, 78].forEach((n, i) => this.pluck(t + 0.15 + i * 0.16, midi(n), 0.05, this.sfx));
    this.music.nextChord = t + 3.5;
  }

  // ---- one-shots -----------------------------------------------------------------------
  chirp() {
    const c = this.ctx, t = c.currentTime;
    const notes = 2 + Math.floor(Math.random() * 4), base = 2400 + Math.random() * 2200;
    const pan = c.createStereoPanner ? c.createStereoPanner() : null;
    if (pan) { pan.pan.value = Math.random() * 1.6 - 0.8; pan.connect(this.sfx); }
    for (let i = 0; i < notes; i++) {
      const o = c.createOscillator(), g = c.createGain();
      const t0 = t + i * (0.09 + Math.random() * 0.05);
      o.frequency.setValueAtTime(base * (0.9 + Math.random() * 0.25), t0);
      o.frequency.exponentialRampToValueAtTime(base * (1.15 + Math.random() * 0.3), t0 + 0.07);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.022, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.08);
      o.connect(g); g.connect(pan || this.sfx); o.start(t0); o.stop(t0 + 0.1);
    }
  }
  /** A slower two-note whistle (a different bird). */
  whistle() {
    const c = this.ctx, t = c.currentTime;
    const pan = c.createStereoPanner ? c.createStereoPanner() : null;
    if (pan) { pan.pan.value = Math.random() * 1.6 - 0.8; pan.connect(this.sfx); }
    const f = 1700 + Math.random() * 900;
    for (const [d, a, b] of [[0, f, f * 1.12], [0.32, f * 1.2, f * 0.95]]) {
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.setValueAtTime(a, t + d); o.frequency.exponentialRampToValueAtTime(b, t + d + 0.22);
      g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.016, t + d + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.25);
      o.connect(g); g.connect(pan || this.sfx); o.start(t + d); o.stop(t + d + 0.3);
    }
  }

  /** A footstep: 'hard' (brick, floors) or 'soft' (grass). Indoors it echoes a little. */
  step(surface = 'hard', loud = 1, indoors = false) {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    const soft = surface === 'soft';
    const b = this.burst(t, soft ? 0.12 : 0.07, soft ? 700 : 1700 + Math.random() * 600, soft ? 'lowpass' : 'bandpass', soft ? 0.6 : 1.2, (soft ? 0.12 : 0.09) * loud);
    if (indoors) { const s = this.ctx.createGain(); s.gain.value = 0.5; b.g.connect(s); s.connect(this.reverb); }
  }

  thud(strength = 1) {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    const o = this.tone(t, 110, 0.35, 0.35 * strength);
    o.o.frequency.exponentialRampToValueAtTime(40, t + 0.25);
    this.burst(t, 0.25, 900, 'bandpass', 0.8, 0.12 * strength);
    this.burst(t + 0.02, 0.4, 4000, 'highpass', 0.5, 0.04 * strength); // glass and trim rattle
  }

  horn() {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime;
    for (const f of [392, 494]) {
      const o = c.createOscillator(), g = c.createGain(), lp = c.createBiquadFilter();
      o.type = 'sawtooth'; o.frequency.value = f; lp.type = 'lowpass'; lp.frequency.value = 1400;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 0.02);
      g.gain.setValueAtTime(0.06, t + 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      o.connect(lp); lp.connect(g); g.connect(this.sfx); o.start(t); o.stop(t + 0.5);
    }
  }

  door() {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    this.step('hard', 1.6);
    const b = this.burst(t, 0.55, 400, 'bandpass', 1, 0.08, this.pink);
    b.f.frequency.setValueAtTime(400, t); b.f.frequency.exponentialRampToValueAtTime(1400, t + 0.4);
  }
  /** Stairs: a quick run of steps. */
  stairs() {
    if (!this.ok) return;
    for (let i = 0; i < 6; i++) setTimeout(() => this.step('hard', 0.8, true), i * 140);
  }

  /** The Belltower strikes `count` times; quieter the further away you are. */
  chime(count, distance) {
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    const level = Math.min(0.5, 120 / Math.max(60, distance)) * 0.5;
    if (level < 0.02) return;
    const f0 = 196; // a low G bell
    const partials = [[0.5, 0.6], [1, 1], [1.19, 0.5], [1.5, 0.35], [2, 0.45], [2.52, 0.25], [3, 0.15], [4.07, 0.1]];
    for (let k = 0; k < count; k++) {
      const tk = t + 0.4 + k * 2.2;
      for (const [ratio, amp] of partials) this.tone(tk, f0 * ratio, 4.5 / Math.sqrt(ratio), level * amp * 0.3, 'sine', this.sfx, 0.006);
    }
  }
}
