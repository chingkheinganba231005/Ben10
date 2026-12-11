// WebAudio sound system: sampled SFX/ambience + a few synthesized sounds + a generative score.
const BASE = './assets/audio/';
const FILES = {
  campfire: 'campfire.mp3', crickets: 'crickets.mp3', explosion: 'explosion.mp3',
  fireball: 'fireball.mp3', flameBurst: 'flame_burst.mp3', flameRoar: 'flame_roar.mp3', flameLoop: 'flame_loop.mp3',
};

export class Audio {
  constructor() {
    this.ctx = null; this.buffers = {}; this.loops = {}; this.ready = false;
  }

  async init() {
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    const c = this.ctx;
    this.master = c.createGain(); this.master.gain.value = 0.9;
    this.comp = c.createDynamicsCompressor();
    this.master.connect(this.comp).connect(c.destination);
    this.sfx = c.createGain(); this.sfx.connect(this.master);
    this.amb = c.createGain(); this.amb.gain.value = 0.8; this.amb.connect(this.master);
    this.music = c.createGain(); this.music.gain.value = 0.0; this.music.connect(this.master);
    // a soft reverb for the forest
    this.verb = c.createConvolver(); this.verb.buffer = this._impulse(2.6, 2.4);
    this.verbSend = c.createGain(); this.verbSend.gain.value = 0.35;
    this.verbSend.connect(this.verb).connect(this.master);
    this._noise = this._noiseBuffer(2);
    await Promise.all(Object.entries(FILES).map(async ([k, f]) => {
      try {
        const r = await fetch(BASE + f); const ab = await r.arrayBuffer();
        this.buffers[k] = await new Promise((res, rej) => c.decodeAudioData(ab, res, rej));
      } catch (e) { console.warn('audio load failed', f, e); }
    }));
    this.ready = true;
  }

  unlock() { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume(); }

  _impulse(sec, decay) {
    const c = this.ctx, len = Math.floor(c.sampleRate * sec), b = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay); }
    return b;
  }
  _noiseBuffer(sec) {
    const c = this.ctx, len = Math.floor(c.sampleRate * sec), b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  play(name, { volume = 1, rate = 1, reverb = 0.2, bus = 'sfx', offset = 0 } = {}) {
    if (!this.ready || !this.buffers[name]) return null;
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain();
    s.buffer = this.buffers[name]; s.playbackRate.value = rate; g.gain.value = volume;
    s.connect(g); g.connect(bus === 'amb' ? this.amb : this.sfx);
    if (reverb > 0) { const r = c.createGain(); r.gain.value = reverb; g.connect(r).connect(this.verbSend); }
    s.start(0, offset);
    return { source: s, gain: g };
  }

  loop(name, volume = 1, bus = 'amb') {
    if (!this.ready || !this.buffers[name]) return null;
    if (this.loops[name]) return this.loops[name];
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain();
    s.buffer = this.buffers[name]; s.loop = true; g.gain.value = 0;
    s.connect(g).connect(bus === 'sfx' ? this.sfx : this.amb);
    const r = c.createGain(); r.gain.value = 0.15; g.connect(r).connect(this.verbSend);
    s.start();
    const l = { source: s, gain: g, target: volume };
    g.gain.setTargetAtTime(volume, c.currentTime, 0.8);
    this.loops[name] = l;
    return l;
  }
  setLoopVolume(name, v, tc = 0.3) {
    const l = this.loops[name]; if (!l) return;
    l.gain.gain.setTargetAtTime(v, this.ctx.currentTime, tc);
  }
  stopLoop(name, fade = 0.5) {
    const l = this.loops[name]; if (!l) return;
    l.gain.gain.setTargetAtTime(0, this.ctx.currentTime, fade / 3);
    l.source.stop(this.ctx.currentTime + fade * 2);
    delete this.loops[name];
  }

  // ---------- synthesized ----------
  footstep(intensity = 1, surface = 'leaves') {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;
    const s = c.createBufferSource(); s.buffer = this._noise; s.playbackRate.value = 0.7 + Math.random() * 0.5;
    const f = c.createBiquadFilter(); f.type = 'bandpass';
    f.frequency.value = (surface === 'leaves' ? 2200 : 900) * (0.8 + Math.random() * 0.4); f.Q.value = 0.8;
    const f2 = c.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = 5000;
    const g = c.createGain();
    const v = 0.22 * intensity;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.012);
    g.gain.exponentialRampToValueAtTime(v * 0.25, t + 0.07); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    s.connect(f).connect(f2).connect(g).connect(this.sfx);
    s.start(t, Math.random() * 1.5, 0.25);
    // low thump
    const o = c.createOscillator(), og = c.createGain(); o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(50, t + 0.08);
    og.gain.setValueAtTime(0.12 * intensity, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    o.connect(og).connect(this.sfx); o.start(t); o.stop(t + 0.12);
  }

  beep(freq = 1200, dur = 0.08, vol = 0.15, type = 'square') {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
    o.type = type; o.frequency.value = freq; f.type = 'lowpass'; f.frequency.value = 3500;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(f).connect(g).connect(this.sfx); o.start(t); o.stop(t + dur + 0.02);
  }

  omnitrixTransform() {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;
    // rising sci-fi sweep
    const o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
    o.type = 'sawtooth'; o2.type = 'square';
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(1800, t + 1.1);
    o2.frequency.setValueAtTime(181, t); o2.frequency.exponentialRampToValueAtTime(2400, t + 1.1);
    f.type = 'bandpass'; f.Q.value = 4; f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(5000, t + 1.1);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.9); g.gain.exponentialRampToValueAtTime(0.001, t + 1.5);
    o.connect(f); o2.connect(f); f.connect(g).connect(this.sfx); g.connect(this.verbSend);
    o.start(t); o2.start(t); o.stop(t + 1.6); o2.stop(t + 1.6);
    // slam
    const s = c.createBufferSource(); s.buffer = this._noise;
    const nf = c.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.setValueAtTime(8000, t + 1.1); nf.frequency.exponentialRampToValueAtTime(200, t + 2.2);
    const ng = c.createGain(); ng.gain.setValueAtTime(0, t); ng.gain.setValueAtTime(0.6, t + 1.1); ng.gain.exponentialRampToValueAtTime(0.001, t + 2.4);
    s.connect(nf).connect(ng).connect(this.sfx); ng.connect(this.verbSend); s.start(t, 0, 2.5);
    const sub = c.createOscillator(), sg = c.createGain(); sub.frequency.setValueAtTime(90, t + 1.1); sub.frequency.exponentialRampToValueAtTime(35, t + 1.9);
    sg.gain.setValueAtTime(0, t); sg.gain.setValueAtTime(0.5, t + 1.1); sg.gain.exponentialRampToValueAtTime(0.001, t + 2.1);
    sub.connect(sg).connect(this.sfx); sub.start(t + 1.1); sub.stop(t + 2.2);
  }

  whoosh(dur = 3, vol = 0.5) {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(); s.buffer = this._noise; s.loop = true;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(3000, t); f.frequency.exponentialRampToValueAtTime(250, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    const p = c.createStereoPanner ? c.createStereoPanner() : null;
    if (p) { p.pan.setValueAtTime(-0.8, t); p.pan.linearRampToValueAtTime(0.6, t + dur); s.connect(f).connect(g).connect(p).connect(this.sfx); }
    else s.connect(f).connect(g).connect(this.sfx);
    g.connect(this.verbSend); s.start(t); s.stop(t + dur + 0.1);
  }

  laser(vol = 0.12) {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(1800, t); o.frequency.exponentialRampToValueAtTime(200, t + 0.35);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
    o.connect(g).connect(this.sfx); g.connect(this.verbSend); o.start(t); o.stop(t + 0.45);
  }

  hiss(dur = 2, vol = 0.25) {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(); s.buffer = this._noise; s.loop = true;
    const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 3000;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(this.sfx); s.start(t); s.stop(t + dur);
  }

  // ---------- generative score ----------
  // Soft, mysterious pad + celesta-like arpeggio (A minor / F major color).
  startMusic(mood = 'calm') {
    if (!this.ready) return;
    this.musicMood = mood;
    if (this._musicTimer) return;
    const c = this.ctx;
    this.music.gain.setTargetAtTime(0.32, c.currentTime, 2);
    const chords = {
      calm: [[57, 60, 64, 71], [53, 57, 60, 67], [48, 55, 60, 64], [55, 59, 62, 69]],
      mystery: [[57, 60, 63, 70], [56, 59, 63, 68], [53, 56, 60, 67], [52, 56, 59, 63]],
      action: [[45, 52, 57, 60], [46, 53, 58, 62], [43, 50, 55, 58], [44, 51, 56, 60]],
    };
    let step = 0;
    const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
    const playChord = () => {
      const t = c.currentTime + 0.05;
      const ch = chords[this.musicMood][step % 4];
      const dur = this.musicMood === 'action' ? 2.4 : 4.8;
      ch.forEach((n, i) => {
        const o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
        o.type = 'sawtooth'; o2.type = 'triangle'; o.frequency.value = midi(n); o2.frequency.value = midi(n) * 1.003;
        f.type = 'lowpass'; f.frequency.value = this.musicMood === 'action' ? 1400 : 900; f.Q.value = 0.5;
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.035, t + dur * 0.35); g.gain.linearRampToValueAtTime(0, t + dur * 1.05);
        o.connect(f); o2.connect(f); f.connect(g).connect(this.music); g.connect(this.verbSend);
        o.start(t); o2.start(t); o.stop(t + dur * 1.1); o2.stop(t + dur * 1.1);
      });
      // arpeggio sparkle
      const arpN = this.musicMood === 'action' ? 8 : 6;
      for (let k = 0; k < arpN; k++) {
        if (Math.random() < 0.3) continue;
        const n = ch[(k * 3 + step) % 4] + 12 + (k % 3 === 2 ? 12 : 0);
        const tt = t + k * (dur / arpN);
        const o = c.createOscillator(), g = c.createGain();
        o.type = 'sine'; o.frequency.value = midi(n);
        g.gain.setValueAtTime(0, tt); g.gain.linearRampToValueAtTime(0.045, tt + 0.01); g.gain.exponentialRampToValueAtTime(0.0008, tt + 1.4);
        o.connect(g).connect(this.music); g.connect(this.verbSend); o.start(tt); o.stop(tt + 1.5);
      }
      if (this.musicMood === 'action') {
        for (let k = 0; k < 4; k++) { // low pulse drum
          const tt = t + k * (dur / 4); const o = c.createOscillator(), g = c.createGain();
          o.frequency.setValueAtTime(120, tt); o.frequency.exponentialRampToValueAtTime(40, tt + 0.2);
          g.gain.setValueAtTime(0.25, tt); g.gain.exponentialRampToValueAtTime(0.001, tt + 0.3);
          o.connect(g).connect(this.music); o.start(tt); o.stop(tt + 0.32);
        }
      }
      step++;
      this._musicTimer = setTimeout(playChord, dur * 1000);
    };
    playChord();
  }
  setMusicMood(m) { this.musicMood = m; }
  stopMusic() {
    clearTimeout(this._musicTimer); this._musicTimer = null;
    if (this.ctx) this.music.gain.setTargetAtTime(0, this.ctx.currentTime, 1);
  }
}
