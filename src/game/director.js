import * as THREE from 'three';

const ease = {
  linear: (t) => t,
  inOut: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  out: (t) => 1 - Math.pow(1 - t, 3),
  in: (t) => t * t * t,
};

// Frame-driven cutscene helper. All waits advance with game time and collapse instantly while skipping.
const _up = new THREE.Vector3();
export class Director {
  constructor(rig, ui, input) {
    this.rig = rig; this.ui = ui; this.input = input;
    this.time = 0; this.waits = []; this.tweens = [];
    this.active = false; this.skipping = false; this.skipHold = 0; this.skippable = true;
  }

  begin({ skippable = true } = {}) {
    this.active = true; this.skipping = false; this.skippable = skippable; document.body.classList.toggle('noskip', !skippable);
    this.rig.mode = 'cinematic';
    this.ui.cinematic(true);
    this.input.enabled = false;
  }
  end() {
    this.active = false; this.skipping = false;
    this.rig.mode = 'follow';
    this.ui.cinematic(false); this.ui.hideDialog();
    this.input.enabled = true;
    for (const tw of this.tweens.splice(0)) tw.resolve(); // never leave a waiting scene hanging
  }

  update(dt) {
    this.time += dt; this.lastDt = dt;
    if (this.active && this.skippable) {
      const now = performance.now();
      if (this.input.pressed('skip') && this.input.device === 'touch' && !this.skipping) this.skip(); // touch: one tap on the Skip button
      if (this.input.rawHeld('skip')) { if (!this.skipStart) this.skipStart = now; } else this.skipStart = 0;
      if (this.skipStart && now - this.skipStart > 600 && !this.skipping) { this.skipStart = 0; this.skip(); }
    }
    for (const tw of this.tweens.slice()) { // (a tween may start a cut that cancels camera moves)
      if (!this.tweens.includes(tw)) continue;
      tw.t = Math.min(1, tw.t + dt / tw.dur);
      tw.fn(tw.ease(tw.t));
      if (tw.t >= 1) { const i = this.tweens.indexOf(tw); if (i >= 0) this.tweens.splice(i, 1); tw.resolve(); }
    }
    for (let i = this.waits.length - 1; i >= 0; i--) {
      if (this.time >= this.waits[i].until) { const w = this.waits[i]; this.waits.splice(i, 1); w.resolve(); }
    }
  }

  skip() {
    this.skipping = true;
    for (const tw of this.tweens) { tw.fn(1); tw.resolve(); }
    this.tweens.length = 0;
    for (const w of this.waits) w.resolve();
    this.waits.length = 0;
    this.ui._typing?.finish();
    this.ui.voice?.stop();
  }

  wait(sec) {
    if (this.skipping) return Promise.resolve();
    return new Promise((resolve) => this.waits.push({ until: this.time + sec, resolve }));
  }

  tween(dur, fn, e = 'inOut', cam = false) {
    if (this.skipping || dur <= 0) { fn(1); return Promise.resolve(); }
    return new Promise((resolve) => this.tweens.push({ t: 0, dur, fn, ease: ease[e] || ease.inOut, resolve, cam }));
  }

  /** A new shot replaces any camera move still running (so a late orbit can't drag the camera off the cut). */
  _stopCamera() { this.tweens = this.tweens.filter((tw) => { if (tw.cam) { tw.resolve(); return false; } return true; }); }

  /**
   * Close-up that keeps the Omnitrix dial in frame while the arm moves (until the next cut): the camera sits off the
   * dial's face, a little towards the viewer side `fwd`, and follows the wrist smoothly.
   */
  watchShot(omnitrix, fwd, { dist = 0.6, fov = 34, lift = 0.05 } = {}) {
    this._stopCamera();
    const W = new THREE.Vector3(), n = new THREE.Vector3(), P = new THREE.Vector3(), q = new THREE.Quaternion();
    const aim = () => {
      omnitrix.body.getWorldPosition(W); omnitrix.body.getWorldQuaternion(q);
      n.set(0, 1, 0).applyQuaternion(q);                        // dial face normal
      P.copy(n).multiplyScalar(0.7).addScaledVector(fwd, 0.55).add(_up.set(0, 0.25, 0)).normalize();
      return P.multiplyScalar(dist).add(W);
    };
    this.rig.cine.pos.copy(aim()); this.rig.cine.look.copy(W).y += lift; this.rig.cine.fov = fov;
    this.rig.camera.fov = fov; this.rig.camera.updateProjectionMatrix();
    this.tweens.push({ t: 0, dur: 60, cam: true, ease: ease.linear || ((k) => k), resolve: () => {}, fn: () => {
      const dt = Math.min(0.1, this.lastDt || 1 / 60), k = 1 - Math.exp(-dt * 7);
      this.rig.cine.pos.lerp(aim(), k); this.rig.cine.look.lerp(_up.copy(W).setY(W.y + lift), k);
    } });
  }

  /** Instant camera cut. clear: metres of leaves and branches to take out of the way around the line of sight. */
  cut(pos, look, fov = 50, { clear = 0 } = {}) {
    this.rig.cine.clear = clear;
    this.rig.cuts = (this.rig.cuts || 0) + 1; // lets the light meter jump instead of drifting
    this._stopCamera();
    this.rig.cine.pos.copy(pos); this.rig.cine.look.copy(look); this.rig.cine.fov = fov;
    this.rig.camera.fov = fov; this.rig.camera.updateProjectionMatrix();
  }

  /** Smooth camera move (optionally along a curve through `via`). */
  move(pos, look, dur, { fov, via, e = 'inOut' } = {}) {
    this._stopCamera();
    const p0 = this.rig.cine.pos.clone(), l0 = this.rig.cine.look.clone(), f0 = this.rig.cine.fov;
    const curve = via ? new THREE.CatmullRomCurve3([p0, ...via, pos.clone()]) : null;
    return this.tween(dur, (k) => {
      if (curve) curve.getPoint(k, this.rig.cine.pos); else this.rig.cine.pos.lerpVectors(p0, pos, k);
      this.rig.cine.look.lerpVectors(l0, look, k);
      if (fov) this.rig.cine.fov = f0 + (fov - f0) * k;
    }, e, true);
  }

  /** Orbit around a point. */
  orbit(center, radius, height, a0, a1, dur, lookOffset = new THREE.Vector3()) {
    this._stopCamera();
    return this.tween(dur, (k) => {
      const a = a0 + (a1 - a0) * k;
      this.rig.cine.pos.set(center.x + Math.sin(a) * radius, center.y + height, center.z + Math.cos(a) * radius);
      this.rig.cine.look.copy(center).add(lookOffset);
    }, 'linear', true);
  }

  async say(name, text, speaker, { auto = 0 } = {}) {
    if (this.skipping) return;
    await this.ui.say(name, text, { speaker, auto });
    if (!this.skipping) await this.wait(0.12);
  }
}
