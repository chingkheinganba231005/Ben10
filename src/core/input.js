// Unified input: keyboard + mouse, Xbox / standard gamepad, and touch.
// Gameplay code only reads `input.move`, `input.look`, `input.held(action)` and `input.pressed(action)`.

const KEYMAP = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'jump', ShiftLeft: 'sprint', ShiftRight: 'sprint',
  KeyE: 'interact', KeyF: 'omni', KeyQ: 'attack',
  Enter: 'advance', Escape: 'skip', KeyP: 'pause',
};

// Fallbacks for keyboards/browsers that report an empty or unexpected `code` (some iPad keyboards, IMEs)
const KEYMAP_KEY = {
  w: 'up', arrowup: 'up', s: 'down', arrowdown: 'down', a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right',
  ' ': 'jump', spacebar: 'jump', shift: 'sprint', e: 'interact', f: 'omni', q: 'attack', enter: 'advance', escape: 'skip', esc: 'skip', p: 'pause',
};
const KEYMAP_CODE = { 87: 'up', 38: 'up', 83: 'down', 40: 'down', 65: 'left', 37: 'left', 68: 'right', 39: 'right', 32: 'jump', 16: 'sprint', 69: 'interact', 70: 'omni', 81: 'attack', 13: 'advance', 27: 'skip', 80: 'pause' };
const keyAction = (e) => KEYMAP[e.code] || KEYMAP_KEY[(e.key || '').toLowerCase()] || KEYMAP_CODE[e.keyCode];
const keyId = (e) => e.code || ('k' + (e.keyCode || (e.key || '').toLowerCase()));

// Standard gamepad mapping (Xbox layout)
const PADMAP = { 0: 'jump', 1: 'back', 2: 'interact', 3: 'omni', 5: 'attack', 7: 'attack', 10: 'sprint', 9: 'skip', 8: 'skip' };

export const ACTION_GLYPHS = {
  kb: { interact: 'E', omni: 'F', attack: 'Click', jump: 'Space', advance: 'Enter', skip: 'Esc' },
  pad: { interact: 'X', omni: 'Y', attack: 'RT', jump: 'A', advance: 'A', skip: 'Start' },
  touch: { interact: 'Tap', omni: 'Dial', attack: 'Tap', jump: 'Swipe up', advance: 'Tap', skip: 'Hold' },
};

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.move = { x: 0, y: 0 };      // x right, y forward (-1..1)
    this.look = { x: 0, y: 0 };      // radians-ish delta this frame
    // iPadOS reports itself as a Mac, and with a keyboard/trackpad attached it reports a fine pointer,
    // so treat any multi-touch device as touch-first; the first key press or mouse click switches over.
    const ua = navigator.userAgent;
    const touchFirst = matchMedia('(pointer: coarse)').matches || /iPad|iPhone|Android/i.test(ua) || (navigator.maxTouchPoints > 1 && /Mac/.test(ua));
    this.device = touchFirst ? 'touch' : 'kb';
    this._held = new Set();
    this._down = new Set();          // pressed this frame (edge)
    this._keys = new Set();
    this._pad = new Set();
    this._touchHeld = new Set();
    this._mouse = { dx: 0, dy: 0 };
    this._touchLook = { dx: 0, dy: 0 };
    this._stick = { x: 0, y: 0, id: null, ox: 0, oy: 0 };
    this._padMove = { x: 0, y: 0 };
    this._padLook = { x: 0, y: 0 };
    this.sensitivity = 1;
    this.enabled = true;
    this.pointerLocked = false;
    this.onDeviceChange = null;
    this._bindKeyboard();
    this._bindMouse();
    this._bindTouch();
    this._applyDevice(); // show the touch controls straight away on touch-first devices
    window.addEventListener('gamepadconnected', () => this._setDevice('pad'));
  }

  _setDevice(d) {
    if (this.device !== d) {
      this.device = d;
      this._applyDevice();
      this.onDeviceChange?.(d);
    }
  }

  _applyDevice() {
    const d = this.device;
    document.body.classList.toggle('touch', d === 'touch');
    document.getElementById('touch').classList.toggle('hidden', d !== 'touch');
  }

  /** Show/hide optional touch buttons as abilities unlock (e.g. the Omnitrix dial). */
  setTouchButton(name, on) { document.getElementById({ omni: 'tOmni' }[name])?.classList.toggle('hidden', !on); }

  glyph(action) { return ACTION_GLYPHS[this.device]?.[action] ?? action; }

  _press(action, set) {
    if (!set.has(action)) { set.add(action); this._down.add(action); }
  }

  _bindKeyboard() {
    // remember which action each physical key started, so a key-up always releases it even if the
    // reported key changes in between (Caps Lock, Shift, layout switches)
    const down = new Map();
    const release = (id) => {
      const a = down.get(id); if (!a) return;
      down.delete(id);
      if (![...down.values()].includes(a)) { this._keys.delete(a); if (a === 'jump') this._keys.delete('advance'); }
    };
    window.addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return; // browser/system shortcuts
      const a = keyAction(e);
      if (!a) return;
      if (a === 'jump' || ['up', 'down', 'left', 'right'].includes(a)) e.preventDefault();
      this._setDevice('kb');
      const id = keyId(e);
      if (!down.has(id) || !this._keys.has(a)) this._press(a, this._keys);
      down.set(id, a);
      if (a === 'jump' && !e.repeat) this._press('advance', this._keys);
    });
    window.addEventListener('keyup', (e) => {
      const id = keyId(e);
      if (down.has(id)) release(id);
      else { const a = keyAction(e); if (a) { for (const [k, v] of down) if (v === a) down.delete(k); this._keys.delete(a); } }
      // macOS/iPadOS swallow key-ups while Cmd is held: drop everything when Cmd is released
      if (e.key === 'Meta') { down.clear(); this._keys.clear(); }
    });
    const clear = () => { down.clear(); this._keys.clear(); };
    window.addEventListener('blur', clear);
    document.addEventListener('visibilitychange', clear);
  }

  _bindMouse() {
    const c = this.canvas;
    // any finger on the screen means touch controls; a real mouse/trackpad click means keyboard+mouse
    window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' || e.pointerType === 'pen') this._setDevice('touch'); }, { capture: true, passive: true });
    c.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse') return; // taps are handled by the touch zones (and Safari's synthesized mouse events are ignored)
      this._setDevice('kb');
      if (!this.pointerLocked && this.wantPointerLock) { c.requestPointerLock?.(); }
      if (e.button === 0) { this._press('attack', this._keys); this._press('advance', this._keys); }
    });
    window.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse' && e.button === 0) { this._keys.delete('attack'); this._keys.delete('advance'); } });
    document.addEventListener('pointerlockchange', () => { this.pointerLocked = document.pointerLockElement === c; });
    window.addEventListener('mousemove', (e) => {
      if (!this.pointerLocked) return;
      this._mouse.dx += e.movementX; this._mouse.dy += e.movementY;
    });
  }

  _bindTouch() {
    const zone = document.getElementById('stickZone');
    const base = document.getElementById('stickBase');
    const knob = document.getElementById('stickKnob');
    const look = document.getElementById('lookZone');
    const R = 55;
    const placeBase = (x, y) => { const r = zone.getBoundingClientRect(); base.style.left = (x - r.left) + 'px'; base.style.top = (y - r.top) + 'px'; };

    zone.addEventListener('touchstart', (e) => {
      e.preventDefault(); this._setDevice('touch');
      const t = e.changedTouches[0];
      if (this._stick.id !== null) return;
      this._stick.id = t.identifier; this._stick.ox = t.clientX; this._stick.oy = t.clientY;
      placeBase(t.clientX, t.clientY); base.classList.add('active');
    }, { passive: false });
    const moveStick = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier !== this._stick.id) continue;
        let dx = t.clientX - this._stick.ox, dy = t.clientY - this._stick.oy;
        const d = Math.hypot(dx, dy);
        if (d > R) { dx *= R / d; dy *= R / d; }
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
        this._stick.x = dx / R; this._stick.y = -dy / R;
      }
    };
    const endStick = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier !== this._stick.id) continue;
        this._stick.id = null; this._stick.x = 0; this._stick.y = 0;
        knob.style.transform = ''; base.classList.remove('active');
        base.style.left = ''; base.style.top = '';
      }
    };
    zone.addEventListener('touchmove', (e) => { e.preventDefault(); moveStick(e); }, { passive: false });
    zone.addEventListener('touchend', endStick); zone.addEventListener('touchcancel', endStick);

    const lookTouches = new Map();
    look.addEventListener('touchstart', (e) => {
      e.preventDefault(); this._setDevice('touch');
      for (const t of e.changedTouches) lookTouches.set(t.identifier, { x: t.clientX, y: t.clientY, t0: performance.now(), sx: t.clientX, sy: t.clientY });
    }, { passive: false });
    look.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        const p = lookTouches.get(t.identifier); if (!p) continue;
        this._touchLook.dx += t.clientX - p.x; this._touchLook.dy += t.clientY - p.y;
        p.x = t.clientX; p.y = t.clientY;
      }
    }, { passive: false });
    const endLook = (e) => {
      for (const t of e.changedTouches) {
        const p = lookTouches.get(t.identifier);
        if (p) {
          const dt = performance.now() - p.t0, dx = t.clientX - p.sx, dy = t.clientY - p.sy;
          // tap: interact / attack / advance dialog.  quick upward flick: jump.
          if (dt < 280 && Math.hypot(dx, dy) < 14) { this._down.add('advance'); this._down.add('interact'); this._down.add('attack'); this.lastTap = { x: t.clientX, y: t.clientY }; }
          else if (dt < 350 && dy < -60 && Math.abs(dy) > Math.abs(dx) * 1.5) { this._down.add('jump'); this._swipeJumpT = performance.now(); }
        }
        lookTouches.delete(t.identifier);
      }
    };
    look.addEventListener('touchend', endLook); look.addEventListener('touchcancel', endLook);

    const bindBtn = (id, action, toggle = false) => {
      const el = document.getElementById(id);
      el.addEventListener('touchstart', (e) => {
        e.preventDefault(); e.stopPropagation(); this._setDevice('touch');
        el.classList.add('pressed');
        if (toggle) { if (this._touchHeld.has(action)) this._touchHeld.delete(action); else this._press(action, this._touchHeld); }
        else this._press(action, this._touchHeld);
      }, { passive: false });
      const up = (e) => { e.preventDefault(); if (!toggle) { this._touchHeld.delete(action); el.classList.remove('pressed'); } else el.classList.toggle('pressed', this._touchHeld.has(action)); };
      el.addEventListener('touchend', up); el.addEventListener('touchcancel', up);
    };
    bindBtn('tOmni', 'omni'); bindBtn('tSprint', 'sprint', true);

    // tapping anywhere during cinematics advances dialog
    window.addEventListener('touchstart', (e) => {
      if (document.body.classList.contains('cinematic')) { this._setDevice('touch'); this._down.add('advance'); this._touchHeld.add('skip'); }
    }, { passive: true });
    window.addEventListener('touchend', () => { this._touchHeld.delete('skip'); }, { passive: true });
  }

  _pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let gp = null;
    for (const p of pads) if (p && p.connected) { gp = p; break; }
    this._padMove.x = this._padMove.y = this._padLook.x = this._padLook.y = 0;
    if (!gp) { this._pad.clear(); return; }
    const dz = (v, d = 0.18) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d));
    const lx = dz(gp.axes[0] || 0), ly = dz(gp.axes[1] || 0), rx = dz(gp.axes[2] || 0), ry = dz(gp.axes[3] || 0);
    this._padMove.x = lx; this._padMove.y = -ly; this._padLook.x = rx; this._padLook.y = ry;
    let any = Math.abs(lx) + Math.abs(ly) + Math.abs(rx) + Math.abs(ry) > 0;
    const now = new Set();
    gp.buttons.forEach((b, i) => {
      const pressed = typeof b === 'object' ? b.pressed || b.value > 0.5 : b > 0.5;
      if (!pressed) return;
      any = true;
      const a = PADMAP[i]; if (a) now.add(a);
      if (i === 0) now.add('advance');
      if (i === 12) now.add('dup'); if (i === 13) now.add('ddown');
    });
    if (any) this._setDevice('pad');
    for (const a of now) if (!this._pad.has(a)) this._down.add(a);
    this._pad = now;
  }

  /** Call once at the start of every frame. */
  update(dt) {
    this._pollGamepad();
    this._held = new Set([...this._keys, ...this._pad, ...this._touchHeld]);
    let mx = 0, my = 0;
    if (this._held.has('left')) mx -= 1; if (this._held.has('right')) mx += 1;
    if (this._held.has('up')) my += 1; if (this._held.has('down')) my -= 1;
    mx += this._stick.x + this._padMove.x; my += this._stick.y + this._padMove.y;
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    this.move.x = this.enabled ? mx : 0; this.move.y = this.enabled ? my : 0;

    const s = this.sensitivity;
    this.look.x = (this._mouse.dx * 0.0024 + this._touchLook.dx * 0.0055 + this._padLook.x * 2.6 * dt) * s;
    this.look.y = (this._mouse.dy * 0.0024 + this._touchLook.dy * 0.0045 + this._padLook.y * 1.8 * dt) * s;
    this._mouse.dx = this._mouse.dy = this._touchLook.dx = this._touchLook.dy = 0;
    this._frameDown = this._down; this._down = new Set();
  }

  held(a) { return this.enabled && this._held.has(a); }
  pressed(a) { return this._frameDown?.has(a) && (this.enabled || a === 'advance' || a === 'skip'); }
  rawHeld(a) { return this._held.has(a); }

  rumble(strength = 0.5, ms = 200) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) p?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strength, weakMagnitude: strength * 0.6 }).catch(() => {});
    if (this.device === 'touch') navigator.vibrate?.(Math.min(ms, 120));
  }
}
