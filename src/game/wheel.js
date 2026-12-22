// The form wheel: a ring of forms to pick from, opened with the dial. Works with a mouse (locked or free), arrow keys and
// digits, either stick of a controller, and single taps on a touch screen (nothing ever has to be held down there).
const NS = 'http://www.w3.org/2000/svg';
const R0 = 124, R1 = 268, GAP = 0.03;

/** Line icons on a 24 x 24 grid, one per kind of ability. */
export const ICONS = {
  flame: '<path d="M12.4 2.8c.5 3.4 5.2 5.400 5.200 10.700a5.600 5.600 0 0 1-11.200.2c0-2.300 1.100-3.900 2.300-5.200.2 1.500.9 2.300 1.700 2.600-.3-3.200.3-6 2-8.300z"/><path d="M12 19.200a2.300 2.300 0 0 1-2.300-2.300c0-1.500 1.300-2.200 2.100-3.700 1.300 1.200 2.500 2.200 2.500 3.700a2.300 2.300 0 0 1-2.300 2.300z"/>',
  claws: '<g fill="currentColor" stroke="none"><path d="M9.4 3.200C8.500 8.800 6.600 14.600 3.600 19.800c4.400-4 6.900-10.200 5.800-16.600z"/><path d="M14.900 2.200C14 9 11.700 15.800 8.300 22c5.200-4.900 8-12.300 6.600-19.800z"/><path d="M20.400 3.200c-.9 5.600-2.800 11.400-5.800 16.600 4.400-4 6.900-10.200 5.800-16.600z"/></g>',
  crystal: '<path d="M12 2.600 17.800 9 12 21.400 6.200 9z"/><path d="M6.200 9h11.600M12 2.600 9.700 9 12 21.400 14.300 9z"/>',
  speed: '<path d="M3 7.500h7M2.500 12h9.500M3 16.500h7"/><path d="m12.500 5.500 7 6.500-7 6.500"/>',
  bulb: '<path d="M9.300 18h5.400M10.300 21h3.400"/><path d="M12 2.800a6.200 6.200 0 0 0-3.900 11c.8.700 1.200 1.400 1.200 2.300h5.400c0-.9.4-1.600 1.200-2.300a6.200 6.200 0 0 0-3.900-11z"/><path d="M10 10.500l2 2 2-2M12 12.500v3.400"/>',
  fist: '<rect x="4.200" y="7.200" width="3.700" height="6.600" rx="1.800"/><rect x="7.900" y="6" width="3.700" height="7.600" rx="1.800"/><rect x="11.600" y="6" width="3.700" height="7.600" rx="1.800"/><rect x="15.300" y="7.200" width="3.700" height="6.600" rx="1.800"/><path d="M4.200 12.500V15a5.500 5.500 0 0 0 5.500 5.500h3.800a5.500 5.500 0 0 0 5.500-5.500v-2.500"/><path d="M4.400 14.600h6.300a1.900 1.900 0 0 1 0 3.800H8.900"/>',
  wings: '<path d="M12 9.500C10 4.600 5.200 2.800 3.200 4.200 1.500 5.600 3.600 11.300 11 12"/><path d="M12 9.500c2-4.900 6.800-6.700 8.800-5.300 1.700 1.400-.4 7.100-7.800 7.800"/><path d="M11.200 12c-4 .5-6.300 3.600-5.400 5.700.9 1.900 4.700.8 5.700-4.200M12.800 12c4 .5 6.300 3.600 5.400 5.700-.9 1.900-4.700.8-5.700-4.200"/><path d="M12 8.500v11"/>',
  person: '<circle cx="12" cy="7.500" r="3.700"/><path d="M4.800 20.500a7.200 7.200 0 0 1 14.400 0"/>',
  lock: '<rect x="6" y="11" width="12" height="9" rx="2.200"/><path d="M8.500 11V8a3.500 3.500 0 0 1 7 0v3"/>',
};

const el = (n, a = {}, html) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (html) e.innerHTML = html; return e; };

export class FormWheel {
  /** items: [{ id, name, icon, color, text, stats: [speed, power, armour] (0–5), locked }] */
  constructor(input, audio, items) {
    this.input = input; this.audio = audio; this.items = items; this.isOpen = false; this.sel = -1; this.v = { x: 0, y: 0 };
    const root = this.root = document.createElement('div'); root.id = 'wheel'; root.className = 'hidden';
    root.innerHTML = '<div class="w-box"><svg viewBox="-310 -310 620 620"></svg><div class="w-mid"><div class="w-name"></div><div class="w-text"></div><div class="w-stats"></div></div></div><div class="w-hint"></div>';
    document.body.appendChild(root);
    this.svg = root.querySelector('svg'); this.mid = { name: root.querySelector('.w-name'), text: root.querySelector('.w-text'), stats: root.querySelector('.w-stats') }; this.hint = root.querySelector('.w-hint');
    this._draw();
    // a free mouse (or a finger) points at the wheel directly
    root.addEventListener('mousemove', (e) => { if (this.isOpen && !this.input.pointerLocked) { const b = this.svg.getBoundingClientRect(); this.v.x = (e.clientX - b.left - b.width / 2) / (b.width / 2) * 1.15; this.v.y = (e.clientY - b.top - b.height / 2) / (b.height / 2) * 1.15; this._aim(); } });
    const down = (e) => {
      if (!this.isOpen) return; e.preventDefault(); e.stopPropagation(); if (e.type === 'touchstart') this.input._setDevice('touch');
      const t = e.changedTouches ? e.changedTouches[0] : e, b = this.svg.getBoundingClientRect(), x = (t.clientX - b.left - b.width / 2) / (b.width / 2) * 310, y = (t.clientY - b.top - b.height / 2) / (b.height / 2) * 310, r = Math.hypot(x, y);
      const i = r > R0 - 14 && r < R1 + 26 ? this._at(x, y) : -1; if (i >= 0) { this._select(i); this._go = !this.items[i].locked; if (!this._go) this.audio?.beep(160, 0.12, 0.12, 'square'); } else this._cancel = true;
    };
    root.addEventListener('touchstart', down, { passive: false }); root.addEventListener('mousedown', down);
    window.addEventListener('keydown', (e) => { if (!this.isOpen) return; const m = /^(?:Digit|Numpad)(\d)$/.exec(e.code); if (m) { const i = (+m[1] + 9) % 10; if (this.items[i] && !this.items[i].locked) { this._select(i); this._go = true; } } });
  }

  _draw() {
    const n = this.items.length, step = Math.PI * 2 / n; this.slots = [];
    const P = (r, a) => `${(Math.sin(a) * r).toFixed(1)} ${(-Math.cos(a) * r).toFixed(1)}`;
    this.svg.append(el('circle', { r: 292, class: 'w-rim' }), el('circle', { r: 108, class: 'w-hub' }));
    this.items.forEach((it, i) => {
      const a = i * step, a0 = a - step / 2 + GAP, a1 = a + step / 2 - GAP, k = R0 / R1, b0 = a - step / 2 + GAP / k * .92, b1 = a + step / 2 - GAP / k * .92;
      const g = el('g', { class: 'w-slot' + (it.locked ? ' locked' : '') }); g.style.setProperty('--c', it.color); g.style.setProperty('--dx', (Math.sin(a) * 9).toFixed(1) + 'px'); g.style.setProperty('--dy', (-Math.cos(a) * 9).toFixed(1) + 'px'); g.style.setProperty('--d', (i * 14) + 'ms');
      g.append(el('path', { d: `M${P(R0, b0)}A${R0} ${R0} 0 0 1 ${P(R0, b1)}L${P(R1, a1)}A${R1} ${R1} 0 0 0 ${P(R1, a0)}Z`, class: 'w-seg' }));
      const m = 199, s = it.locked ? 1.7 : 2.7, ic = el('g', { transform: `translate(${P(m, a).replace(' ', ',')}) scale(${s}) translate(-12,-12)`, class: 'w-icon' }, ICONS[it.locked ? 'lock' : it.icon]);
      g.append(ic); this.svg.append(g); this.slots.push(g);
    });
    this.tick = el('path', { d: 'M0 -119L-8 -106L8 -106Z', class: 'w-tick' }); this.svg.append(this.tick);
  }

  _at(x, y) { const n = this.items.length, a = Math.atan2(x, -y); return ((Math.round(a / (Math.PI * 2 / n)) % n) + n) % n; }
  _aim() { const l = Math.hypot(this.v.x, this.v.y); if (l > 0.28) this._select(this._at(this.v.x, this.v.y)); }
  _select(i) {
    if (i === this.sel) return; this.sel = i; this.slots.forEach((s, k) => s.classList.toggle('on', k === i)); const it = this.items[i];
    this.tick.style.display = i < 0 ? 'none' : ''; if (i >= 0) this.tick.setAttribute('transform', `rotate(${i * 360 / this.items.length})`);
    this._info(it); if (i >= 0) this.audio?.beep(it.locked ? 190 : 620 + i * 34, 0.035, 0.05, 'triangle');
  }
  _info(it) {
    const M = this.mid; if (!it) { M.name.textContent = 'Choose a form'; M.name.style.color = '#e9f2e6'; M.name.classList.add('idle'); M.text.textContent = ''; M.stats.innerHTML = ''; return; }
    M.name.classList.remove('idle'); M.name.textContent = it.locked ? 'Locked' : it.name; M.name.style.color = it.locked ? '#8d979c' : it.color; M.text.textContent = it.locked ? 'Not found yet' : it.text;
    M.stats.innerHTML = it.locked || !it.stats ? '' : ['Speed', 'Power', 'Armour'].map((n, k) => `<span>${n}</span><i>${[1, 2, 3, 4, 5].map((v) => `<b class="${v <= it.stats[k] ? 'f' : ''}" style="--c:${it.color}"></b>`).join('')}</i>`).join('');
  }

  open(current) {
    if (this.isOpen) return; this.isOpen = true; this._go = this._cancel = false; this.v.x = this.v.y = 0; this.t0 = performance.now(); this.wasHeld = true; this.sel = -2; this._select(-1);
    this.slots.forEach((s, k) => s.classList.toggle('now', this.items[k].id === current));
    const d = this.input.device; this.hint.textContent = d === 'touch' ? 'Tap a form to transform  ·  tap outside to close' : d === 'pad' ? 'Stick: choose  ·  A: transform  ·  B: close' : 'Mouse or arrow keys: choose  ·  Click: transform  ·  Esc: close';
    this.root.classList.remove('hidden'); void this.root.offsetWidth; this.root.classList.add('show'); this.audio?.play?.('whoosh', { volume: 0.25, rate: 1.7 });
  }
  close() { if (!this.isOpen) return; this.isOpen = false; this.root.classList.remove('show'); clearTimeout(this._ht); this._ht = setTimeout(() => { if (!this.isOpen) this.root.classList.add('hidden'); }, 170); }

  /** Call every frame while open. Returns { pick: id }, { close: true } or null. */
  update() {
    if (!this.isOpen) return null; const I = this.input, n = this.items.length, age = performance.now() - this.t0;
    if (I._padMove || I._padLook) { const a = Math.hypot(I._padLook.x, I._padLook.y) > Math.hypot(I._padMove.x, I._padMove.y) ? I._padLook : { x: I._padMove.x, y: -I._padMove.y }; if (Math.hypot(a.x, a.y) > 0.5) this._select(this._at(a.x, a.y)); }
    if (I.pointerLocked && (I.look.x || I.look.y)) { const k = 1 / 0.0024 / 150; this.v.x += I.look.x * k; this.v.y += I.look.y * k; const l = Math.hypot(this.v.x, this.v.y); if (l > 1) { this.v.x /= l; this.v.y /= l; } this._aim(); }
    if (I.device === 'kb') { const step = (I._frameDown?.has('right') || I._frameDown?.has('down') ? 1 : 0) - (I._frameDown?.has('left') || I._frameDown?.has('up') ? 1 : 0); if (step) { let i = this.sel < 0 ? (step > 0 ? 0 : n - 1) : (this.sel + step + n) % n; for (let k = 0; k < n && this.items[i].locked; k++) i = (i + step + n) % n; this._select(i); } }
    const held = I.rawHeld('omni'), down = I._frameDown, sure = age > 140; // (the press that opened it doesn't count)
    if (this.wasHeld && !held) { this.wasHeld = false; if (I.device !== 'touch' && age > 300 && this.sel >= 0) this._go = true; } // held, chosen, let go
    if (sure && (down?.has('attack') || down?.has('advance') || down?.has('omni'))) { if (this.sel >= 0) this._go = true; else this._cancel = true; }
    if (down?.has('skip') || down?.has('back')) this._cancel = true;
    if (this._go) { const it = this.items[this.sel]; this._go = false; if (it && !it.locked) { this.close(); return { pick: it.id }; } this.audio?.beep(160, 0.12, 0.12, 'square'); }
    if (this._cancel) { this._cancel = false; this.close(); return { close: true }; }
    return null;
  }
}
