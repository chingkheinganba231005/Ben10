import * as THREE from 'three';

const $ = (id) => document.getElementById(id);
const COLORS = { Ben: '#7dff4a', Gwen: '#ff8a4a', 'Grandpa Max': '#ffd25a', Heatblast: '#ff9a3a', '???': '#9fd3ff', Vilgax: '#9be37a', Pilot: '#8fd8ff' };

export class UI {
  constructor(input) {
    this.input = input;
    this.el = {
      hud: $('hud'), obj: $('objective'), objText: $('objText'), prompt: $('prompt'), marker: $('marker'), markerDist: $('markerDist'),
      toast: $('toast'), dialog: $('dialog'), dlgName: $('dlgName'), dlgText: $('dlgText'), caption: $('caption'),
      fade: $('fade'), flash: $('flash'), skip: $('skipHint'), skipKey: $('skipKey'), omniHud: $('omniHud'), omniFill: $('omniFill'), omniLabel: $('omniLabel'),
    };
    this.markerTarget = null;
    this._typing = null;
  }

  showHUD(v) { this.el.hud.classList.toggle('hidden', !v); }
  cinematic(on) { document.body.classList.toggle('cinematic', on); this.el.skip.classList.toggle('hidden', !on); this.el.skipKey.textContent = this.input.device === 'touch' ? 'tap & hold' : this.input.glyph('skip'); }

  objective(text) {
    if (!text) { this.el.obj.style.opacity = 0; return; }
    this.el.obj.style.opacity = 1;
    this.el.objText.textContent = text;
    this.el.obj.classList.remove('flash'); void this.el.obj.offsetWidth; this.el.obj.classList.add('flash');
  }

  prompt(action, text) {
    if (!action) { this.el.prompt.classList.add('hidden'); return; }
    this.el.prompt.classList.remove('hidden');
    this.el.prompt.innerHTML = `<kbd>${this.input.glyph(action)}</kbd>${text}`;
  }

  toast(text) {
    const t = this.el.toast; t.textContent = text; t.classList.remove('hidden');
    t.style.animation = 'none'; void t.offsetWidth; t.style.animation = '';
    clearTimeout(this._toastT); this._toastT = setTimeout(() => t.classList.add('hidden'), 2600);
  }

  caption(title, sub = '', ms = 3500) {
    const c = this.el.caption; c.innerHTML = `${title}${sub ? `<small>${sub}</small>` : ''}`;
    c.classList.remove('hidden'); c.style.animation = 'none'; void c.offsetWidth; c.style.animation = '';
    clearTimeout(this._capT); if (ms) this._capT = setTimeout(() => c.classList.add('hidden'), ms);
  }
  hideCaption() { this.el.caption.classList.add('hidden'); }

  fade(to, ms = 1000) {
    this.el.fade.style.transition = `opacity ${ms}ms`;
    this.el.fade.style.opacity = to;
    return new Promise((r) => setTimeout(r, ms));
  }
  flash(strength = 1, ms = 600, color = '#b8ff9a') {
    const f = this.el.flash; f.style.background = color;
    f.style.transition = 'none'; f.style.opacity = strength; void f.offsetWidth;
    f.style.transition = `opacity ${ms}ms ease-out`; f.style.opacity = 0;
  }

  /** Typewriter dialog line. Resolves when the player advances (or auto after `auto` ms). */
  say(name, text, { auto = 0, speaker } = {}) {
    const d = this.el;
    this._typing?.cancel(); // a new line replaces one still typing (e.g. a bark when a cutscene starts)
    d.dialog.classList.remove('hidden');
    d.dlgName.textContent = name; d.dlgName.style.color = COLORS[name] || '#fff';
    d.dlgText.textContent = '';
    // whoever speaks goes on speaking for as long as the words take aloud, not only while the letters appear; the others listen
    const secs = Math.min(14, Math.max(0.7, text.length / (13.5 * (this.voice?.rateOf?.(name) || 1)))); let hush = 0;
    if (speaker) { speaker.say(true, text); hush = setTimeout(() => speaker.say(false), secs * 1000); }
    for (const c of this.cast?.() || []) if (speaker && c !== speaker && c.root?.visible && c.root.position.distanceToSquared(speaker.root.position) < 150) c.listen?.(speaker, secs);
    this.voice?.speak(name, text);
    return new Promise((resolve) => {
      let i = 0, done = false, timer;
      let autoT = 0;
      const finish = () => {
        if (done) return; done = true;
        clearInterval(timer); clearTimeout(autoT); clearTimeout(hush); speaker?.say(false);
        resolve();
      };
      timer = setInterval(() => {
        i += 1;
        d.dlgText.textContent = text.slice(0, i);
        if (i >= text.length) { clearInterval(timer); if (auto) autoT = setTimeout(finish, auto); }
      }, 26);
      this._typing = {
        advance: () => {
          if (i < text.length) { i = text.length; d.dlgText.textContent = text; clearInterval(timer); if (auto) autoT = setTimeout(finish, auto); }
          else finish();
        },
        finish,
        cancel: finish,
      };
    });
  }
  hideDialog() { this.el.dialog.classList.add('hidden'); this._typing = null; this.voice?.stop(); }

  setMarker(v3) { this.markerTarget = v3; if (!v3) this.el.marker.classList.add('hidden'); }

  /** Boss health bar at the top of the screen (frac 0..1); boss(null) hides it. A pale "chip" trails the damage. */
  boss(name, frac = 1, sub = '') {
    let b = this._boss;
    if (!b) {
      b = this._boss = document.createElement('div'); b.id = 'bossBar';
      b.innerHTML = '<div class="bname"></div><div class="btrack"><div class="bchip"></div><div class="bfill"></div></div><div class="bsub"></div>';
      this.el.hud.appendChild(b);
    }
    document.body.classList.toggle('boss', !!name);
    if (!name) { b.classList.add('hidden'); return; }
    b.classList.remove('hidden');
    b.querySelector('.bname').textContent = name;
    b.querySelector('.bsub').textContent = sub;
    const f = Math.max(0, Math.min(1, frac)) * 100;
    if (this._bossF !== undefined && f < this._bossF) { b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); }
    this._bossF = f;
    b.querySelector('.bfill').style.width = f + '%';
    clearTimeout(this._chipT); this._chipT = setTimeout(() => { b.querySelector('.bchip').style.width = f + '%'; }, 450);
  }

  omni(visible, frac = 1, label = 'HEATBLAST') {
    this.el.omniHud.classList.toggle('hidden', !visible);
    if (!visible) return;
    this.el.omniFill.style.height = `${Math.max(0, frac) * 100}%`;
    this.el.omniHud.querySelector('.omni-ring').classList.toggle('low', frac < 0.25);
    this.el.omniLabel.textContent = label;
  }

  update(camera, playerPos) {
    if (this._typing && this.input.pressed('advance')) this._typing.advance();
    if (this.markerTarget) {
      const p = _v.copy(this.markerTarget).project(camera);
      const m = this.el.marker;
      const behind = p.z > 1;
      let x = (p.x * 0.5 + 0.5) * innerWidth, y = (-p.y * 0.5 + 0.5) * innerHeight;
      if (behind) { x = innerWidth - x; y = innerHeight - 40; }
      x = Math.max(40, Math.min(innerWidth - 40, x)); y = Math.max(60, Math.min(innerHeight - 40, y));
      m.style.left = x + 'px'; m.style.top = y + 'px';
      m.classList.remove('hidden');
      this.el.markerDist.textContent = `${Math.round(playerPos.distanceTo(this.markerTarget))} m`;
    }
  }
}
const _v = new THREE.Vector3();
