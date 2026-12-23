// Spoken dialogue with the device's built-in text-to-speech voices (Web Speech API): no downloads, works offline
// on iPad/iPhone, Android and desktop browsers. Each character gets its own voice, pitch and pace.
// It is a stand-in until real voice acting exists; players can switch it off on the title screen.

const FEMALE = /samantha|karen|moira|tessa|victoria|zira|ava|allison|susan|serena|fiona|kate|nicky|female|aria|jenny|libby|sonia|natasha|google us english$/i;
const MALE = /daniel|alex|fred|tom|aaron|arthur|rishi|david|mark|oliver|george|ryan|guy|male|reed|eddy|rocko/i;

const PROFILES = {
  Ben: { want: 'f', pick: 0, pitch: 1.18, rate: 1.08 },        // boy heroes are usually voiced by women; a bright, quick read
  Gwen: { want: 'f', pick: 1, pitch: 1.32, rate: 1.04 },
  'Grandpa Max': { want: 'm', pick: 0, pitch: 0.72, rate: 0.9 },
  Vilgax: { want: 'm', pick: 1, pitch: 0.05, rate: 0.78 },
  Pilot: { want: 'm', pick: 2, pitch: 1.05, rate: 1.12 },
  Drone: { want: 'm', pick: 2, pitch: 1.75, rate: 1.18 },  // flat, high, quick: a machine
  Heatblast: { want: 'm', pick: 1, pitch: 0.8, rate: 1.05 },
  Diamondhead: { want: 'm', pick: 0, pitch: 0.55, rate: 0.92 }, // deep and resonant
  XLR8: { want: 'm', pick: 2, pitch: 1.3, rate: 1.4 },          // talks as fast as he runs
  // (Wildmutt can't talk: he gets the roar sound instead)
};

export class Voice {
  constructor(store) {
    this.store = store;
    this.synth = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
    this.enabled = !!this.synth && store.get('ben10.voices') !== '0';
    this.voices = { f: [], m: [], any: [] };
    if (this.synth) {
      const load = () => this._sortVoices(this.synth.getVoices());
      load(); this.synth.addEventListener?.('voiceschanged', load);
    }
  }

  _sortVoices(list) {
    const en = list.filter((v) => /^en[-_]/i.test(v.lang));
    // prefer the better-sounding "enhanced"/natural voices, then local ones
    const score = (v) => (/enhanced|premium|natural|neural/i.test(v.name) ? 2 : 0) + (v.localService ? 1 : 0) + (/en[-_]US/i.test(v.lang) ? 0.5 : 0);
    en.sort((a, b) => score(b) - score(a));
    this.voices = { f: en.filter((v) => FEMALE.test(v.name) && !/male/i.test(v.name.replace(/female/i, ''))), m: en.filter((v) => MALE.test(v.name) && !/female/i.test(v.name)), any: en };
  }

  _voiceFor(p) {
    const pool = this.voices[p.want].length ? this.voices[p.want] : this.voices.any;
    return pool.length ? pool[p.pick % pool.length] : null;
  }

  /** How fast a character speaks (1 = normal). */
  rateOf(name) { return PROFILES[name]?.rate || 1; }

  /** Call from a user gesture (the Start button): iOS only allows speech after one. */
  unlock() {
    if (!this.synth || !this.enabled) return;
    const u = new SpeechSynthesisUtterance(' '); u.volume = 0; this.synth.speak(u);
  }

  setEnabled(on) { this.enabled = on && !!this.synth; this.store.set('ben10.voices', on ? '1' : '0'); if (!on) this.stop(); }

  speak(name, text) {
    if (!this.enabled) return;
    const p = PROFILES[name]; if (!p) return;
    this.stop();
    const clean = text.replace(/<[^>]+>/g, '').replace(/\*[^*]*\*/g, ' ').replace(/\([^)]*\)/g, ' ').replace(/…/g, '... ').replace(/—/g, ', ').replace(/\b([A-Z]{2,})\b/g, (w) => w.charAt(0) + w.slice(1).toLowerCase());
    const u = new SpeechSynthesisUtterance(clean);
    const v = this._voiceFor(p); if (v) { u.voice = v; u.lang = v.lang; }
    u.pitch = p.pitch; u.rate = p.rate; u.volume = 0.95;
    this.synth.speak(u);
  }

  stop() { if (this.synth && (this.synth.speaking || this.synth.pending)) this.synth.cancel(); }
}
