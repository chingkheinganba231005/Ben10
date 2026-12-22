// WebAudio sound system: recorded SFX/ambience (CC0, see CREDITS.md) and streamed music with mood crossfades.
const BASE = './assets/audio/';
const FILES = {
  campfire: 'campfire.mp3', crickets: 'crickets.mp3', birds: 'birds.mp3', explosion: 'explosion.mp3',
  fireball: 'fireball.mp3', flameBurst: 'flame_burst.mp3', flameRoar: 'flame_roar.mp3', flameLoop: 'flame_loop.mp3',
  stepLeaves1: 'step_leaves1.mp3', stepLeaves2: 'step_leaves2.mp3', stepDirt1: 'step_dirt1.mp3', stepDirt2: 'step_dirt2.mp3',
  omniTransform: 'omni_transform.mp3', omniBeep1: 'omni_beep1.mp3', omniBeep2: 'omni_beep2.mp3', omniBeep3: 'omni_beep3.mp3',
  rumble: 'meteor_rumble.mp3', whoosh: 'whoosh.mp3',
  roar: 'roar.mp3', woodBreak: 'wood_break.mp3', rockBreak: 'rock_break.mp3', crystalBreak: 'crystal_break.mp3', crystalShot: 'crystal_shot.mp3',
  plasma1: 'plasma_shot1.mp3', plasma2: 'plasma_shot2.mp3', plasma3: 'plasma_shot3.mp3', plasmaHeavy: 'plasma_heavy.mp3',
  rvEngine: 'rv_engine.wav', rvOff: 'rv_engine_off.mp3', rvBrake: 'rv_brake.mp3', rvDoor: 'rv_door.mp3', shipEngine: 'ship_engine.wav',
};
/** Only needed in the city, loaded with it (addCity). */
const CITY = ['hit_metal1', 'hit_metal2', 'hit_metal3', 'fall_metal1', 'fall_metal2', 'hit_wood1', 'hit_wood2', 'break_wood1', 'break_wood2', 'fall_wood1', 'glass1', 'glass2', 'glass3', 'hit_stone1', 'fall_stone1', 'thud1', 'thud2', 'crash1', 'crash2', 'city_boom', 'splash', 'horn1', 'horn2', 'horn3',
  'step_stone1', 'step_stone2', 'step_wood1', 'step_wood2', 'step_gravel1', 'step_grass1', 'step_grass2', 'amb_city', 'amb_water'];
/** Seamless loops carry a little of the loop again at both ends (mp3 files start and stop with silence). */
const LOOPS = { amb_city: [0.6, 38.6], amb_water: [0.6, 14.6] };
const STEPS = { stone: ['step_stone1', 'step_stone2'], wood: ['step_wood1', 'step_wood2'], gravel: ['step_gravel1'], grass: ['step_grass1', 'step_grass2'] };
const MUSIC = { calm: 'music_calm.mp3', mystery: 'music_mystery.mp3', action: 'music_action.mp3' };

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
    await this._load(Object.entries(FILES));
    this.ready = true;
  }
  _load(list) {
    return Promise.all(list.map(async ([k, f]) => {
      try {
        const r = await fetch(BASE + f); const ab = await r.arrayBuffer();
        this.buffers[k] = await new Promise((res, rej) => this.ctx.decodeAudioData(ab, res, rej));
      } catch (e) { console.warn('audio load failed', f, e); }
    }));
  }
  /** The sounds of the city: crashes, glass, horns, pavement underfoot, the hum of the streets. */
  addCity() { return (this._cityP ||= this.ctx ? this._load(CITY.map((k) => [k, `city/${k}.mp3`])) : Promise.resolve()); }

  /** On a tablet, let go of what only plays at the camp and in space (30 MB unpacked) once the city takes over. */
  leaveForest() { for (const k of ['campfire', 'crickets', 'rumble', 'rvEngine', 'rvOff', 'rvBrake', 'shipEngine', 'plasmaHeavy']) { if (this.loops[k]) this.stopLoop(k, 0.1); delete this.buffers[k]; } }

  /** Call from a user gesture (Start button): resumes WebAudio and primes the music elements for iOS. */
  unlock() {
    if (this.ctx && this.ctx.state !== 'running') this.ctx.resume();
    if (!this.ctx || this.tracks) return;
    this.tracks = {};
    for (const [k, f] of Object.entries(MUSIC)) {
      const el = new window.Audio(BASE + f); el.loop = true; el.preload = 'auto'; el.crossOrigin = 'anonymous';
      const src = this.ctx.createMediaElementSource(el), g = this.ctx.createGain(); g.gain.value = 0;
      src.connect(g).connect(this.music);
      el.play().then(() => { if (this.musicMood !== k || !this._musicOn) el.pause(); }).catch(() => {});
      this.tracks[k] = { el, g };
    }
  }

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

  play(name, { volume = 1, rate = 1, reverb = 0.2, bus = 'sfx', offset = 0, pan = 0, delay = 0 } = {}) {
    if (!this.ready || !this.buffers[name]) return null;
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain();
    s.buffer = this.buffers[name]; s.playbackRate.value = rate; g.gain.value = volume;
    s.connect(g); let out = g; if (pan && c.createStereoPanner) { out = c.createStereoPanner(); out.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(out); } out.connect(bus === 'amb' ? this.amb : this.sfx);
    if (reverb > 0) { const r = c.createGain(); r.gain.value = reverb; g.connect(r).connect(this.verbSend); }
    s.start(delay ? c.currentTime + delay : 0, offset);
    return { source: s, gain: g };
  }

  /** Start a loop; `as` names it when the same recording is wanted twice. */
  loop(name, volume = 1, bus = 'amb', as = name) {
    if (!this.ready || !this.buffers[name]) return null;
    if (this.loops[as]) return this.loops[as];
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain();
    s.buffer = this.buffers[name]; s.loop = true; if (LOOPS[name]) [s.loopStart, s.loopEnd] = LOOPS[name]; g.gain.value = 0;
    s.connect(g).connect(bus === 'sfx' ? this.sfx : this.amb);
    const r = c.createGain(); r.gain.value = 0.15; g.connect(r).connect(this.verbSend);
    s.start(0, LOOPS[name]?.[0] || 0);
    const l = { source: s, gain: g, target: volume };
    g.gain.setTargetAtTime(volume, c.currentTime, 0.8);
    this.loops[as] = l;
    return l;
  }
  setLoopVolume(name, v, tc = 0.3) {
    const l = this.loops[name]; if (!l) return;
    l.gain.gain.setTargetAtTime(v, this.ctx.currentTime, tc);
  }
  setLoopRate(name, r, tc = 0.3) {
    const l = this.loops[name]; if (!l) return;
    l.source.playbackRate.setTargetAtTime(r, this.ctx.currentTime, tc);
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
    const S = STEPS[surface]; if (S && this.buffers[S[0]]) { this.play(S[Math.floor(Math.random() * S.length)], { volume: 0.34 * intensity, rate: 0.88 + Math.random() * 0.24, reverb: 0.04 }); return; }
    const k = surface === 'dirt' ? (Math.random() < 0.5 ? 'stepDirt1' : 'stepDirt2') : (Math.random() < 0.5 ? 'stepLeaves1' : 'stepLeaves2');
    this.play(k, { volume: 0.32 * intensity, rate: 0.9 + Math.random() * 0.22, reverb: 0.05 });
  }

  /** Omnitrix/UI chirp. High frequencies pick the bright chirp, low ones the error buzz. */
  beep(freq = 1200, dur = 0.08, vol = 0.15) {
    if (!this.ready) return;
    const k = freq >= 1400 ? 'omniBeep3' : freq >= 600 ? 'omniBeep1' : 'omniBeep2';
    this.play(k, { volume: Math.min(1, vol * 4), rate: freq >= 600 ? Math.min(1.6, Math.max(0.8, freq / 1200)) : 0.85, reverb: 0.1 });
  }

  omnitrixTransform() {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;
    this.play('omniTransform', { volume: 0.9, reverb: 0.35 });
    setTimeout(() => this.play('flameBurst', { volume: 0.35, rate: 0.7, reverb: 0.4 }), 950);
    // sub-bass slam under the flash
    const sub = c.createOscillator(), sg = c.createGain(); sub.frequency.setValueAtTime(90, t + 1.0); sub.frequency.exponentialRampToValueAtTime(35, t + 1.8);
    sg.gain.setValueAtTime(0, t); sg.gain.setValueAtTime(0.45, t + 1.0); sg.gain.exponentialRampToValueAtTime(0.001, t + 2.0);
    sub.connect(sg).connect(this.sfx); sub.start(t + 1.0); sub.stop(t + 2.1);
  }

  whoosh(dur = 3, vol = 0.5) { // meteor streaking overhead
    if (!this.ready) return;
    this.play('whoosh', { volume: vol * 1.4, rate: Math.min(1.4, Math.max(0.7, 5.2 / (dur * 1.6))), reverb: 0.4 });
    this.play('rumble', { volume: vol * 1.2, reverb: 0.2 });
  }

  /** An energy-weapon shot (JC Sounds, CC-BY 4.0): three recorded variations, slightly detuned so volleys don't repeat. */
  laser(vol = 0.12) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    if (now - (this._lastLaser || 0) < 0.07) return; // don't stack shots into a buzz
    this._lastLaser = now;
    this.play('plasma' + (1 + Math.floor(Math.random() * 3)), { volume: Math.min(1, vol * 5), rate: 0.85 + Math.random() * 0.2, reverb: 0.35 });
  }
  /** The big ship's main cannon. */
  heavyShot(vol = 0.8) { if (this.ready) this.play('plasmaHeavy', { volume: vol, rate: 0.9, reverb: 0.5 }); }

  hiss(dur = 2, vol = 0.25) {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(); s.buffer = this._noise; s.loop = true;
    const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 3000;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(this.sfx); s.start(t); s.stop(t + dur);
  }

  // ---------- music (streamed, crossfaded by mood) ----------
  startMusic(mood = 'calm') {
    if (!this.ready) return;
    this._musicOn = true;
    this.music.gain.setTargetAtTime(0.42, this.ctx.currentTime, 1.5);
    this.setMusicMood(mood, true);
  }
  setMusicMood(m, force = false) {
    if (!this.tracks || (m === this.musicMood && !force)) { this.musicMood = m; return; }
    this.musicMood = m;
    const now = this.ctx.currentTime;
    for (const [k, tr] of Object.entries(this.tracks)) {
      const on = k === m && this._musicOn;
      clearTimeout(tr.pauseT);
      if (on) { if (tr.el.paused) { if (tr.g.gain.value < 0.01) tr.el.currentTime = 0; tr.el.play().catch(() => {}); } tr.g.gain.setTargetAtTime(1, now, 1.0); }
      else { tr.g.gain.setTargetAtTime(0, now, 0.8); tr.pauseT = setTimeout(() => tr.el.pause(), 5000); }
    }
  }
  stopMusic() {
    this._musicOn = false;
    if (!this.ctx) return;
    this.music.gain.setTargetAtTime(0, this.ctx.currentTime, 1);
    for (const tr of Object.values(this.tracks || {})) { clearTimeout(tr.pauseT); tr.pauseT = setTimeout(() => tr.el.pause(), 5000); }
  }
}
