// Acting: what a body does when it isn't going anywhere. While it speaks it uses its hands the way people do, one phrase
// at a time with rests in between; while it listens it nods and keeps its eyes on whoever is talking; while it waits it
// shifts its weight, looks about, stretches. All of it is captured movement (public/assets/anim/acting.*, cut by
// tools/anim/build_acting.py); this file only decides what fits, and when.
import { clamp, damp } from '../core/noise.js';

// How different people carry themselves. talk: which kinds of gesture, how likely; size: how big; pause: rest between
// two phrases (s); wait: how long they stand still before doing something (s); idles: what they then do;
// quiet: the small things they do while somebody else has the word.
export const STYLES = {
  restless: { talk: { calm: 1, lively: 1.5 }, size: 1, rate: 1.05, pause: [0.05, 0.6], wait: [4.5, 9],
    idles: ['swing', 'stretch1', { clip: 'lean1', weight: 0.8 }, 'hips1', 'lookC', 'yawn2', 'sway4', 'lookA', 'nails'], quiet: ['sway1', 'sway4', 'hips1'] },
  composed: { talk: { calm: 3, lively: 0.7 }, size: 0.9, rate: 1, pause: [0.35, 1.2], wait: [6, 12],
    idles: ['hip1', 'nails', { clip: 'sway2', weight: 0.65 }, 'lookD', 'yawn1', 'lookC', { clip: 'sway1', weight: 0.7 }, 'lookA'], quiet: [{ clip: 'sway2', weight: 0.6 }, { clip: 'sway1', weight: 0.6 }, 'hip1'] },
  weighty: { talk: { calm: 3, lively: 0.35 }, size: 0.88, rate: 0.88, pause: [0.5, 1.6], wait: [6, 12],
    idles: ['strong1', 'hips3', 'yawn3', 'lookB', 'strong2', 'hips2', 'lookD', { clip: 'sway2', weight: 0.7 }], quiet: ['strong1', 'hips3', 'strong2'] },
  heavy: { talk: { calm: 1.4, lively: 1 }, size: 1, rate: 0.82, pause: [0.4, 1.2], wait: [5, 10], idles: ['hips3', 'strong1', 'neck1', 'lookB', 'swing'], quiet: ['strong1', 'hips3'] },
};

const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

export class Acting {
  constructor(ch, style) {
    this.ch = ch; this.s = typeof style === 'string' ? STYLES[style] : style; this.recent = []; this.reset();
  }
  reset() { this.cur = null; this.old = null; this.next = 0.2; this.left = 0; this.first = null; this.nodT = -1; this.nodA = 0; this.nodAt = -1; this.heed = null; this.heedT = 0; this.tilt = 0; this.tiltTo = 0; this.beat = 0; }

  tagged(tag) { const lib = this.ch.rig.lib, k = (lib._tags ||= {}); return k[tag] ||= Object.values(lib.clips).filter((c) => c.tags && c.tags.split(' ').includes(tag)).map((c) => c.name); }

  /** A line begins. Its wording and the speaker's mood decide which gestures fit. */
  speak(text = '') {
    const e = this.ch.exprTarget || {}, t = text.trim(); this.heed = null; this.mood = (e.angry || 0) > 0.35 ? 'angry' : null; this.first = null;
    if (/\b(don't know|no idea|who knows|whatever|dunno|guess|beats me|sorry|how should i|what else)\b/i.test(t) || (/\?\s*$/.test(t) && t.length < 60 && Math.random() < 0.4)) this.first = 'shrug';
    this.left = t ? clamp(t.length / 13, 0.7, 9) : 3; this.short = !!t && t.length < 16; this.next = 0.08 + Math.random() * 0.3; this.loud = /!/.test(t);
  }
  /** Somebody else speaks: `who` is the speaker, `secs` how long the line lasts. */
  listen(who, secs = 2.5) { if (this.ch.talking) return; this.heed = who; this.heedT = secs + 1.6; this.nodAt = Math.random() < 0.45 ? secs * (0.55 + Math.random() * 0.6) : -1; this.tiltTo = Math.random() < 0.4 ? (Math.random() - 0.5) * 0.16 : 0; }
  nod(k = 1) { this.nodT = 0; this.nodA = (0.1 + Math.random() * 0.07) * k; this.nodF = 1.7 + Math.random() * 0.7; }

  _pick() {
    const s = this.s; let tag = this.first; this.first = null;
    if (!tag && this.mood && this.tagged(this.mood).length) tag = this.mood;
    if (!tag) { const T = { ...s.talk }; if (this.loud) T.lively = (T.lively || 0) * 1.8; let r = Math.random() * Object.values(T).reduce((a, b) => a + b, 0); for (const k in T) { r -= T[k]; if (r <= 0) { tag = k; break; } } }
    const seated = this.ch.sitting && tag !== 'shrug' ? 'seated' : null, all = this.tagged(seated || tag), pool = all.filter((n) => !this.recent.includes(n)), n = (pool.length ? pool : all)[Math.floor(Math.random() * (pool.length || all.length))];
    if (n) { this.recent.push(n); if (this.recent.length > 9) this.recent.shift(); } return n;
  }

  /** Advance; returns true while a gesture is showing. */
  update(dt) {
    const ch = this.ch, on = !!ch.talking && !ch.action, s = this.s; if (ch.talking) { this.left -= dt; this.beat += dt; }
    for (const g of [this.cur, this.old]) if (g) { g.t += dt * g.rate; g.w = damp(g.w, g.out || !on || g.t > g.dur - g.tail ? 0 : g.size, g.out || !on ? 5.5 : g.t > g.dur - g.tail ? 6 : 7.5, dt); }
    if (this.cur && (this.cur.t >= this.cur.dur || (this.cur.w < 0.02 && (this.cur.t > 0.4 || !on)))) { this.cur = null; this.next = s.pause[0] + Math.random() * (s.pause[1] - s.pause[0]); }
    if (this.old && (this.old.w < 0.02 || this.old.t >= this.old.dur)) this.old = null;
    if (on && !this.cur) { this.next -= dt; if (this.next <= 0 && !(this.short && this.beat > 1)) { const n = this._pick(), c = n && ch.rig.clip(n); if (c) this.cur = { clip: n, t: 0, dur: c.dur, tail: Math.min(0.5, c.dur * 0.25), w: 0, rate: s.rate * (0.94 + Math.random() * 0.12), size: s.size * (0.85 + Math.random() * 0.15) }; else this.next = 1; } }
    if (!ch.talking) this.beat = 0;
    if (this.heedT > 0) { this.heedT -= dt; if (this.nodAt > 0) { this.nodAt -= dt; if (this.nodAt <= 0) { this.nodAt = -1; this.nod(0.9); } } if (this.heedT <= 0) { this.heed = null; this.tiltTo = 0; } }
    this.tilt = damp(this.tilt, this.tiltTo, 2.2, dt); if (this.nodT >= 0) { this.nodT += dt; if (this.nodT > 1.5) this.nodT = -1; }
    return !!(this.cur || this.old);
  }
  /** Small head pitch of a nod (radians): down first, dying away. */
  get dip() { const t = this.nodT; return t < 0 ? 0 : this.nodA * Math.sin(Math.PI * 2 * this.nodF * t) * Math.exp(-t * 2.4) * smooth(t / 0.1); }
}
