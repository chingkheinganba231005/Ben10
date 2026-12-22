// The pause menu: resume, time of day (in the open city), graphics, voices, sound, back to the title. Works with mouse,
// keys, a controller and taps. Never opens over a cutscene.
export class PauseMenu {
  /** opts: { gfx: () => label, nextGfx(), store } */
  constructor(g, opts) {
    this.g = g; this.o = opts; this.isOpen = false; this.sel = 0;
    const r = this.root = document.createElement('div'); r.id = 'pauseMenu'; r.className = 'hidden'; r.innerHTML = '<div class="pm-box" role="dialog" aria-label="Paused"><h2>Paused</h2><div class="pm-list"></div></div>'; document.body.appendChild(r); this.list = r.querySelector('.pm-list');
    r.addEventListener('mousedown', (e) => { e.stopPropagation(); if (e.target === r) this.close(); }); r.addEventListener('touchstart', (e) => { e.stopPropagation(); if (e.target === r) { e.preventDefault(); this.close(); } }, { passive: false });
    const b = this.btn = document.getElementById('pauseBtn'), home = b?.parentNode; if (b) { const T = document.getElementById('touch'), place = () => { const to = document.body.classList.contains('touch') ? T : home; if (b.parentNode !== to) to.appendChild(b); }; place(); new MutationObserver(place).observe(document.body, { attributes: true, attributeFilter: ['class'] }); } // (on touch screens the drag areas lie above the HUD, so the button moves up to them)
    const tap = (e) => { e.preventDefault(); e.stopPropagation(); this.open(); }; b?.addEventListener('touchstart', tap, { passive: false }); b?.addEventListener('click', tap);
    // the browser takes Esc to free the mouse: treat that as a wish to pause
    document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && g.input.device === 'kb' && !document.hidden) setTimeout(() => { if (!document.pointerLockElement) this.open(); }, 60); });
    window.addEventListener('blur', () => { if (g.input.device !== 'touch') this.open(); });
    this.sound = opts.store.get('ben10.sound') !== '0'; if (!this.sound) this._volume();
  }
  get can() { const g = this.g; return g.started && !g.menu && !g.hold && !g.director.active && !g.titleCam && !this.isOpen; }
  _volume() { const m = this.g.audio.master; if (m) m.gain.value = this.sound ? 0.9 : 0; }
  _items() {
    const g = this.g, L = [['Resume', () => this.close()]], city = g.roam && g.city;
    if (city) L.push([`Time of day: ${city.time === 'dusk' ? 'Evening' : 'Day'}`, () => { city.setTime(city.time === 'dusk' ? 'day' : 'dusk'); this._draw(); }]);
    if (g.roam && g.minimap) { const on = this.o.store.get('ben10.map') !== '0'; L.push([`Map: ${on ? 'On' : 'Off'}`, () => { this.o.store.set('ben10.map', on ? '0' : '1'); g.minimap.show(!on); this._draw(); }]); }
    L.push([`Graphics: ${this.o.gfx()}`, () => { this.o.nextGfx(); this._draw(); }]);
    if (g.ui.voice?.synth) L.push([`Voices: ${g.ui.voice.enabled ? 'On' : 'Off'}`, () => { g.ui.voice.setEnabled(!g.ui.voice.enabled); this._draw(); }]);
    L.push([`Sound: ${this.sound ? 'On' : 'Off'}`, () => { this.sound = !this.sound; this.o.store.set('ben10.sound', this.sound ? '1' : '0'); this._volume(); this._draw(); }]);
    L.push(['Back to the title', () => location.reload()]); return L;
  }
  _draw() {
    this.items = this._items(); this.list.innerHTML = ''; this.items.forEach(([t, fn], i) => { const b = document.createElement('button'); b.className = 'btn small'; b.textContent = t; b.addEventListener('click', (e) => { e.stopPropagation(); this.sel = i; this.g.audio.beep?.(720, 0.04, 0.05, 'triangle'); fn(); }); b.addEventListener('mousemove', () => { if (this.sel !== i) this._mark(i); }); this.list.appendChild(b); }); this._mark(Math.min(this.sel, this.items.length - 1));
  }
  _mark(i) { this.sel = i; [...this.list.children].forEach((b, k) => b.classList.toggle('on', k === i)); }
  open() { if (!this.can) return; const g = this.g; this.isOpen = true; g.menu = true; g.timeScale = 0; this.sel = 0; this._draw(); this.root.classList.remove('hidden'); if (g.roam && g.minimap) { if (!this.map) { this.map = document.createElement('canvas'); this.map.className = 'pm-map'; this.map.setAttribute('aria-label', 'Map of the city'); this.root.appendChild(this.map); } g.minimap.big(this.map); } document.body.classList.add('paused'); document.pointerLockElement && document.exitPointerLock(); this._t = performance.now(); }
  close() { if (!this.isOpen) return; const g = this.g; this.isOpen = false; g.menu = false; g.timeScale = 1; g.inputBlock = 3; this.root.classList.add('hidden'); document.body.classList.remove('paused'); if (g.input.device === 'kb') g.input.canvas?.requestPointerLock?.()?.catch?.(() => {}); }
  /** Every frame. */
  update() {
    const I = this.g.input, D = I._frameDown; if (!this.isOpen) { if (D?.has('pause') || (D?.has('skip') && this.g.started && !this.g.director.active)) this.open(); return; }
    const n = this.items.length, y = I.device === 'pad' && I._padMove ? I._padMove.y : 0, s = (D?.has('down') ? 1 : 0) - (D?.has('up') ? 1 : 0) || (Math.abs(y) > 0.6 && !this._st ? (y > 0 ? -1 : 1) : 0); this._st = Math.abs(y) > 0.35; if (s) { this._mark((this.sel + s + n) % n); this.g.audio.beep?.(560, 0.03, 0.04, 'triangle'); }
    if (performance.now() - this._t < 160) return; if (D?.has('pause') || D?.has('skip') || D?.has('back')) this.close(); else if (D?.has('advance') || D?.has('jump')) this.items[this.sel][1]();
  }
}
