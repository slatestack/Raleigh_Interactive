// All game sound is synthesised with the Web Audio API (no audio files): footsteps, wind,
// birds by day, crickets at night, crowd murmur, traffic hum, your car's engine, the bus,
// crashes, the horn, doors, and the Belltower striking the hour.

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

export class Sound {
  constructor() {
    this.ctx = null;
    this.volume = 0.8;
    this.nextBird = 0;
  }

  /** Must be called from a click (browsers only allow audio after a user gesture). */
  start() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { this.ctx = new AC(); } catch { return; }
    const c = this.ctx;
    this.master = c.createGain(); this.master.gain.value = this.volume; this.master.connect(c.destination);
    this.white = noiseBuffer(c, 2, 'white'); this.pink = noiseBuffer(c, 3, 'pink'); this.brown = noiseBuffer(c, 3, 'brown');
    const loop = (buf, filterType, freq, q = 0.7) => {
      const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = c.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q;
      const g = c.createGain(); g.gain.value = 0;
      src.connect(f); f.connect(g); g.connect(this.master); src.start();
      return { src, f, g };
    };
    this.wind = loop(this.pink, 'lowpass', 500);
    this.crowd = loop(this.pink, 'bandpass', 600, 0.8);
    this.traffic = loop(this.brown, 'lowpass', 220);
    this.room = loop(this.brown, 'lowpass', 160);
    // crickets: a 4.6 kHz tone gated by a fast pulse
    const cr = c.createOscillator(); cr.frequency.value = 4600;
    const gate = c.createGain(); gate.gain.value = 0;
    const lfo = c.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 28;
    const lfoGain = c.createGain(); lfoGain.gain.value = 0.5;
    lfo.connect(lfoGain); lfoGain.connect(gate.gain);
    this.crickets = c.createGain(); this.crickets.gain.value = 0;
    cr.connect(gate); gate.connect(this.crickets); this.crickets.connect(this.master);
    cr.start(); lfo.start();
    // engine: two detuned oscillators through a low-pass, used for your car and the bus
    this.engine = c.createGain(); this.engine.gain.value = 0;
    this.engineFilter = c.createBiquadFilter(); this.engineFilter.type = 'lowpass'; this.engineFilter.frequency.value = 400;
    this.eng1 = c.createOscillator(); this.eng1.type = 'sawtooth';
    this.eng2 = c.createOscillator(); this.eng2.type = 'square';
    this.eng1.connect(this.engineFilter); this.eng2.connect(this.engineFilter);
    this.engineFilter.connect(this.engine); this.engine.connect(this.master);
    this.eng1.start(); this.eng2.start();
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  ramp(param, value, tc = 0.3) { param.setTargetAtTime(value, this.ctx.currentTime, tc); }

  /**
   * Per-frame mix. s: { day, night, indoors, crowd (0..1), trafficNear (0..1),
   * engine: null | { speed, throttle, bus } }
   */
  update(dt, s) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const out = s.indoors ? 0.15 : 1;
    this.ramp(this.wind.g.gain, 0.05 * out);
    this.wind.f.frequency.setTargetAtTime(380 + 180 * Math.sin(this.ctx.currentTime * 0.13), this.ctx.currentTime, 1);
    this.ramp(this.crowd.g.gain, (s.indoors ? 0.05 + 0.1 * s.crowd : 0.12 * s.crowd));
    this.ramp(this.traffic.g.gain, 0.18 * s.trafficNear * out);
    this.ramp(this.room.g.gain, s.indoors ? 0.08 : 0, 0.5);
    this.ramp(this.crickets.gain, 0.012 * s.night * out, 1);
    if (s.engine) {
      const e = s.engine;
      const f = e.bus ? 32 + e.speed * 2.2 : 42 + e.speed * 4.2 + e.throttle * 18;
      this.eng1.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.08);
      this.eng2.frequency.setTargetAtTime(f * 0.501, this.ctx.currentTime, 0.08);
      this.engineFilter.frequency.setTargetAtTime(e.bus ? 260 : 300 + e.throttle * 500 + e.speed * 12, this.ctx.currentTime, 0.1);
      this.ramp(this.engine.gain, e.bus ? 0.07 : 0.05 + 0.05 * e.throttle, 0.1);
    } else this.ramp(this.engine.gain, 0, 0.15);
    // birds: random chirps in daylight outdoors
    const t = this.ctx.currentTime;
    if (!s.indoors && s.day > 0.3 && t > this.nextBird) {
      this.chirp();
      this.nextBird = t + 0.6 + Math.random() * (5 - 3 * s.day);
    }
  }

  chirp() {
    const c = this.ctx, t = c.currentTime;
    const notes = 2 + Math.floor(Math.random() * 4), base = 2400 + Math.random() * 2200;
    const pan = c.createStereoPanner ? c.createStereoPanner() : null;
    if (pan) { pan.pan.value = Math.random() * 1.6 - 0.8; pan.connect(this.master); }
    for (let i = 0; i < notes; i++) {
      const o = c.createOscillator(), g = c.createGain();
      const t0 = t + i * (0.09 + Math.random() * 0.05);
      o.frequency.setValueAtTime(base * (0.9 + Math.random() * 0.25), t0);
      o.frequency.exponentialRampToValueAtTime(base * (1.15 + Math.random() * 0.3), t0 + 0.07);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.025, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.08);
      o.connect(g); g.connect(pan || this.master); o.start(t0); o.stop(t0 + 0.1);
    }
  }

  /** A footstep: 'hard' (brick, floors) or 'soft' (grass). */
  step(surface = 'hard', loud = 1) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const c = this.ctx, t = c.currentTime;
    const src = c.createBufferSource(); src.buffer = this.white;
    const f = c.createBiquadFilter();
    f.type = surface === 'soft' ? 'lowpass' : 'bandpass';
    f.frequency.value = surface === 'soft' ? 700 : 1700 + Math.random() * 600;
    f.Q.value = surface === 'soft' ? 0.6 : 1.2;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime((surface === 'soft' ? 0.12 : 0.09) * loud, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (surface === 'soft' ? 0.12 : 0.07));
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random() * 1.5, 0.15);
  }

  thud(strength = 1) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.25);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35 * strength, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.4);
    this.step('hard', 2.5 * strength);
  }

  horn() {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    for (const f of [392, 494]) {
      const o = c.createOscillator(), g = c.createGain(), lp = c.createBiquadFilter();
      o.type = 'sawtooth'; o.frequency.value = f; lp.type = 'lowpass'; lp.frequency.value = 1400;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 0.02);
      g.gain.setValueAtTime(0.06, t + 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      o.connect(lp); lp.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.5);
    }
  }

  door() {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    this.step('hard', 1.6);
    const src = c.createBufferSource(); src.buffer = this.pink;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(1400, t + 0.4);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.08, t + 0.1); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t, 0, 0.6);
  }

  /** The Belltower strikes `count` times; quieter the further away you are. */
  chime(count, distance) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const level = Math.min(0.5, 120 / Math.max(60, distance)) * 0.5;
    if (level < 0.02) return;
    const f0 = 196; // a low G bell
    const partials = [[0.5, 0.6], [1, 1], [1.19, 0.5], [1.5, 0.35], [2, 0.45], [2.52, 0.25], [3, 0.15], [4.07, 0.1]];
    for (let k = 0; k < count; k++) {
      const tk = t + 0.4 + k * 2.2;
      for (const [ratio, amp] of partials) {
        const o = c.createOscillator(), g = c.createGain();
        o.frequency.value = f0 * ratio;
        const dur = 4.5 / Math.sqrt(ratio);
        g.gain.setValueAtTime(0.0001, tk); g.gain.exponentialRampToValueAtTime(level * amp * 0.3, tk + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, tk + dur);
        o.connect(g); g.connect(this.master); o.start(tk); o.stop(tk + dur + 0.05);
      }
    }
  }
}
