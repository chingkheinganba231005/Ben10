// Traffic going past, made in code from noise and a low note (no recordings): tyre hiss and an engine for the few loudest
// moving cars. A voice stays with its car until the car is gone, sits left or right of the listener, brightens close by and
// bends a little in pitch as the car passes.
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export class CarSound {
  constructor(audio, n = 3) {
    const c = this.c = audio.ctx; this.out = c.createGain(); this.out.gain.value = .65; this.out.connect(audio.sfx); this.t = 0; this.voices = [];
    const node = (type, freq, q = .5) => { const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; return f; }, gain = () => { const g = c.createGain(); g.gain.value = 0; return g; };
    for (let i = 0; i < n; i++) {
      const s = c.createBufferSource(), hp = node('highpass', 110), lp = node('lowpass', 500, .4), tyre = gain(), o = c.createOscillator(), ol = node('lowpass', 150, .8), eng = gain(), pan = c.createStereoPanner ? c.createStereoPanner() : c.createGain();
      s.buffer = audio._noise; s.loop = true; s.connect(hp).connect(lp).connect(tyre).connect(pan); o.type = 'sawtooth'; o.frequency.value = 45; o.connect(ol).connect(eng).connect(pan); pan.connect(this.out); s.start(0, i * .57); o.start();
      this.voices.push({ s, lp, tyre, o, eng, pan, car: null, d: 0, g: 0 });
    }
  }
  /** cars: { x, z, v, yaw, type } in city coordinates; ear: position and right-hand direction; k: how loud (0 indoors or paused); slow: time runs slowly. */
  update(dt, cars, ear, k = 1, slow = false) {
    if ((this.t -= dt) > 0) return; this.t = .06; const now = this.c.currentTime, L = this.near ||= []; L.length = 0;
    if (k > 0) for (const c of cars) { if (!(c.v > .6)) continue; const d = Math.hypot(c.x - ear.x, c.z - ear.z, ear.y - (c.y || 0) - .5); if (d < 46) { c._ld = d; c._lv = Math.pow(c.v / 10, 1.1) / (1 + (d / 5) ** 2); L.push(c); } }
    L.sort((a, b) => b._lv - a._lv); if (L.length > this.voices.length + 1) L.length = this.voices.length + 1;
    for (const v of this.voices) if (v.car && !L.includes(v.car)) v.car = null;
    let free = 0; for (const v of this.voices) if (!v.car && v.g < .02) free++;
    for (const c of L) { if (!free) break; if (this.voices.some((v) => v.car === c)) continue; const v = this.voices.find((w) => !w.car && w.g < .02); if (!v) break; v.car = c; v.d = c._ld; v.fresh = true; free--; }
    for (const v of this.voices) {
      const c = v.car, set = (p, x, tc = .09) => p.setTargetAtTime(x, now, v.fresh ? .004 : tc); if (!c) { v.g *= .6; v.tyre.gain.setTargetAtTime(0, now, .12); v.eng.gain.setTargetAtTime(0, now, .12); continue; }
      const d = Math.max(1, c._ld), vr = ((c.x - ear.x) * Math.sin(c.yaw) + (c.z - ear.z) * Math.cos(c.yaw)) / d * c.v, bend = clamp(1 / (1 + vr / 130), .85, 1.18) * (slow ? .6 : 1), big = c.type === 'bus' || c.type === 'truck' || c.type === 'van' ? 1 : 0;
      set(v.s.playbackRate, bend); set(v.lp.frequency, (300 + 1500 / (1 + d / 6)) * (.6 + .4 * Math.min(1, c.v / 10)) * (big ? .8 : 1)); set(v.pan.pan || v.pan.gain, v.pan.pan ? clamp(((c.x - ear.x) * ear.rx + (c.z - ear.z) * ear.rz) / d * Math.min(1, d / 4), -1, 1) * .8 : 1, .06);
      set(v.o.frequency, (big ? 30 : 42) * (1 + c.v * .055) * bend); const g = c._lv * k; v.fresh = false; v.g = g;
      v.tyre.gain.setTargetAtTime(g * .62, now, .09); v.eng.gain.setTargetAtTime((k * .16 * (big ? 1.7 : 1)) / (1 + (d / 4.5) ** 2), now, .12);
    }
  }
  stop() { const t = this.c.currentTime; this.out.gain.setTargetAtTime(0, t, .15); for (const v of this.voices) { v.s.stop(t + 1); v.o.stop(t + 1); } this.voices = []; setTimeout(() => this.out.disconnect(), 1300); }
}
