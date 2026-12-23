import * as THREE from 'three';
import { clamp, damp, dampAngle } from '../core/noise.js';

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
import { emitHeatblastFlames, lavaUniforms } from '../characters/heatblast.js';

// Per-form movement: walk/sprint speed (m/s), jump speed, acceleration, body radius, camera target height
export const FORMS = {
  ben: { walk: 2.5, sprint: 5.6, jump: 6.2, acc: 5.5, r: 0.32, cam: 1.36, turn: 9.5, foot: { up: 7, down: 6.5, grip: 12 } },
  heatblast: { walk: 5.6, sprint: 8.0, jump: 8.2, acc: 7, r: 0.32, cam: 1.75, turn: 13, aims: true },
  wildmutt: { walk: 5.6, sprint: 9.5, jump: 9.0, acc: 8, r: 0.55, cam: 1.5, turn: 12, lunge: 7, dist: 4.6, side: 0.7 },
  diamondhead: { walk: 3.4, sprint: 6.4, jump: 5.6, acc: 4.5, r: 0.48, cam: 2.2, turn: 9, aims: true, heavy: true, dist: 4.6, side: 0.8 },
  xlr8: { walk: 8.0, sprint: 30.0, jump: 7.0, acc: 9, r: 0.34, cam: 1.75, turn: 14, fast: true },
  greymatter: { walk: 1.6, sprint: 3.6, jump: 3.6, acc: 8, r: 0.12, cam: 0.42, turn: 14, dist: 1.7 },
  fourarms: { walk: 3.6, sprint: 7.0, jump: 7.5, acc: 5, r: 0.6, cam: 2.9, turn: 9, heavy: true, dist: 7.8, side: 1.55 },
  stinkfly: { walk: 6.0, sprint: 13.0, jump: 0, acc: 4, r: 0.5, cam: 1.0, turn: 7, fly: true, aims: true, dist: 5.0 },
};

/**
 * One tick of the on-foot movement model, with a runner's inertia: speed changes at a limited rate, the heading turns only
 * as fast as the grip allows at this speed, and a hard reversal brakes first and then pivots. The same function moves the
 * body and looks ahead (where will it be in half a second?), so the animation can prepare the next step.
 * s: { x, z, yaw, v, w, a }   S.foot: { up, down: m/s², grip: sideways m/s² }
 */
export function steer(s, want, dir, S, dt) {
  const F = S.foot, diff = want > 0.05 ? wrapAngle(dir - s.yaw) : 0, off = Math.abs(diff); let target = want;
  if (off > 1.95 && s.v > 0.4 * S.walk) target = 0;                                                  // plant and pivot
  else if (s.v < 0.35 * S.walk) target *= clamp(1.75 - off, 0.12, 1);                                // from standing: turn, then go
  else target *= 1 - clamp((off - 0.5) / 1.8, 0, 0.5);                                               // ease off through a sharp turn
  const dv = target - s.v, lim = dv > 0 ? F.up * (1 - 0.45 * clamp(s.v / S.sprint, 0, 1)) : F.down;
  s.a += (clamp(dv * 9, -lim, lim) - s.a) * (1 - Math.exp(-20 * dt)); s.v = Math.max(0, s.v + s.a * dt); if (want < 0.05 && s.v < 0.03) { s.v = 0; s.a = 0; }
  const wm = Math.min(S.turn, F.grip / Math.max(s.v, 0.5)); s.w += (clamp(diff * 8, -wm, wm) - s.w) * (1 - Math.exp(-13 * dt)); s.yaw += s.w * dt;
  s.x += Math.sin(s.yaw) * s.v * dt; s.z += Math.cos(s.yaw) * s.v * dt; return s;
}
const AHEAD = [0.27, 0.5, 0.77];

export class Player {
  constructor(forms, world, particles, audio) {
    this.forms = forms; // { ben: Character, heatblast: Character }
    this.world = world; this.particles = particles; this.audio = audio;
    this.formName = 'ben';
    this.char = forms.ben;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3();
    this.yaw = 0; this.grounded = true; this.vy = 0;
    this.controls = true;
    this.projectiles = [];
    this.onFireballHit = null;
    this.attackCooldown = 0;
    this.sprintToggle = false;
    this.curSpeed = 0; this.yawRate = 0; this._st = { x: 0, z: 0, yaw: 0, v: 0, w: 0, a: 0 }; this._fut = {}; this._intent = { want: 0, dir: 0, path: [0, 1, 2].map(() => ({ x: 0, z: 0, yaw: 0 })) };
    const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.4, 0.9) });
    this._coreGeo = new THREE.SphereGeometry(0.16, 12, 8); this._coreMat = coreMat;
    for (const c of Object.values(forms)) c.onFootstep = (ch, sp) => {
      const wy = world.city?.waterAt?.(ch.position.x, ch.position.z); if (wy != null && ch.position.y < wy - 0.04) { world.city.fx?.wade(_t.copy(ch.position).setY(wy), 0.35); return; } // wading
      const s = world.terrain.splatAt(ch.position.x, ch.position.z);
      audio.footstep(clamp(sp / 4, 0.4, 1.2) * (ch.isHeatblast ? 1.4 : 1), s.surface || (s.dirt > 0.5 ? 'dirt' : 'leaves'));
      if (ch.isHeatblast) particles.burst(ch.position, 4, [3, 1.2, 0.3], 1.5, 0.4, 0.05, 4);
    };
  }

  placeAt(x, z, yaw = 0) {
    this.pos.set(x, this.world.terrain.heightAt(x, z), z);
    this.yaw = yaw; this.vy = 0; this.grounded = true; this.swim = false; this.climb = null; this.curSpeed = 0; this.yawRate = 0; this.vel.set(0, 0, 0); this.scriptSpeed = null;
    this._sync();
  }

  setForm(name) {
    const prev = this.char; if (this.formName === 'heatblast' && name !== 'heatblast') this.world.fxLight.intensity = 0; // his glow goes with him
    this.formName = name; this.char = this.forms[name];
    for (const [k, c] of Object.entries(this.forms)) c.root.visible = k === name;
    this.char.speed = 0; this.char.pose = null; this.char.poseW = 0;
    this._sync();
    return prev;
  }

  _sync() {
    this.char.root.position.copy(this.pos);
    this.char.root.rotation.y = this.yaw;
  }

  /** Cutscene helper: walk (with a proper walk cycle) to a point at `speed` m/s, easing in and out. */
  async walkTo(director, target, speed = 1.2) {
    const from = this.pos.clone(), dist = Math.hypot(target.x - from.x, target.z - from.z);
    if (dist < 0.05) return;
    this.yaw = Math.atan2(target.x - from.x, target.z - from.z); this._sync();
    const dur = dist / speed + 0.4;
    let prevK = 0;
    await director.tween(dur, (k) => {
      // smoothstep-ish ease so the walk cycle accelerates and settles instead of popping
      const e = k * k * (3 - 2 * k);
      this.pos.x = from.x + (target.x - from.x) * e; this.pos.z = from.z + (target.z - from.z) * e;
      this.pos.y = this.world.terrain.heightAt(this.pos.x, this.pos.z);
      const de = Math.max(0, e - prevK); prevK = e;
      this.scriptSpeed = Math.min(speed * 1.6, (de * dist) / Math.max(director.lastDt || 1 / 60, 1e-3));
      this._sync();
    }, 'linear');
    this.scriptSpeed = null;
  }

  get isHeatblast() { return this.formName === 'heatblast'; }
  get spec() { return FORMS[this.formName] || FORMS.ben; }
  get isAlien() { return this.formName !== 'ben'; }

  /** Register another Omnitrix form (loaded on demand). */
  addForm(name, ch) {
    this.forms[name] = ch; ch.root.visible = this.formName === name;
    ch.onFootstep = this.forms.ben.onFootstep;
  }

  update(dt, input, rig, t) {
    this.rig = rig;
    const c = this.char, hb = this.isHeatblast;
    if (this.climb) { this._climbing(dt); return; }
    const wy = this.world.city?.waterAt?.(this.pos.x, this.pos.z) ?? null, wade = wy !== null && !this.swim && this.pos.y < wy - 0.12 && !this.spec.fly;
    let speed = 0;
    if (this.controls && input) {
      const f = rig.forward(_f), r = rig.right(_r);
      const mv = _m.set(0, 0, 0).addScaledVector(f, input.move.y).addScaledVector(r, input.move.x);
      const mag = Math.min(1, mv.length());
      if (input.pressed('sprint') && input.device === 'pad') this.sprintToggle = !this.sprintToggle;
      if (mag < 0.1) this.sprintToggle = false;
      const sprint = input.held('sprint') || this.sprintToggle;
      const S = this.spec;
      const maxSp = sprint ? S.sprint : S.walk; // GTA-style: a natural walk by default, hold sprint to run
      let target = mag < 0.05 ? 0 : mag * (this.swim ? (sprint ? Math.max(2.7, S.sprint * 0.42) : Math.max(1.5, S.walk * 0.5)) : wade ? maxSp * 0.7 : maxSp);
      const foot = !!S.foot && this.grounded && !this.swim;
      if (foot) { // on foot: the runner's model, plus a look at the path ahead for the animation
        const st = this._st, dir = mag > 0.05 ? Math.atan2(mv.x, mv.z) : this.yaw; st.x = st.z = 0; st.yaw = this.yaw; st.v = this.curSpeed; st.w = this.yawRate;
        const v0 = st.v; steer(st, target, dir, S, dt); this.yaw = wrapAngle(st.yaw); this.curSpeed = st.v; this.yawRate = st.w; c.turnRate = st.w; c.accel = damp(c.accel || 0, (st.v - v0) / Math.max(dt, 1e-3), 6, dt);
        const f = this._fut; Object.assign(f, st); f.x = f.z = 0; let tt = 0, k = 0; const it = this._intent; it.want = target; it.dir = dir;
        while (k < 3) { const d = Math.min(1 / 30, AHEAD[k] - tt); steer(f, target, dir, S, d); tt += d; if (tt > AHEAD[k] - 1e-4) { const o = it.path[k++]; o.x = f.x; o.z = f.z; o.yaw = f.yaw; } } c.intent = it;
      } else { this._st.a = 0; if (mag > 0.05) {
        const targetYaw = Math.atan2(mv.x, mv.z);
        const diff = wrapAngle(targetYaw - this.yaw);
        const maxRate = S.turn - clamp((this.curSpeed - 1.5) / 4, 0, 1) * 6.5 * (S.fast ? 0.6 : 1);
        this.yawRate = damp(this.yawRate, clamp(diff * 9, -maxRate, maxRate), 14, dt);
        if (Math.abs(diff) > 2.0 && this.curSpeed > 2.2 && !S.fast) target *= 0.25;      // plant and pivot
        else target *= 1 - clamp((Math.abs(diff) - 0.6) / 2, 0, 0.45);       // ease off through sharp turns
      } else this.yawRate = damp(this.yawRate, 0, 12, dt);
      this.yaw = wrapAngle(this.yaw + this.yawRate * dt);
      c.turnRate = this.yawRate;
      const prevSp = this.curSpeed;
      const acc = this.swim ? 2.4 : !this.grounded ? 1.5 : target > this.curSpeed ? S.acc : 7.5;
      this.curSpeed = damp(this.curSpeed, target, acc, dt);
      c.accel = damp(c.accel || 0, (this.curSpeed - prevSp) / Math.max(dt, 1e-3), 6, dt); }
      speed = this.curSpeed;
      const tv = _t.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(this.curSpeed);
      const grip = this.swim ? 3.5 : foot ? 40 : this.grounded ? 14 : 2.5;
      this.vel.x = damp(this.vel.x, tv.x, grip, dt); this.vel.z = damp(this.vel.z, tv.z, grip, dt);
      if (input.pressed('jump') && this.grounded && !S.fly) {
        this.vy = S.jump; this.grounded = false;
        if (S.lunge) { // Wildmutt pounces forward
          this.vel.x += Math.sin(this.yaw) * S.lunge; this.vel.z += Math.cos(this.yaw) * S.lunge;
          c.playAction('pounce', 0.5); this.audio.play('whoosh', { volume: 0.4, rate: 0.8 });
        }
        if (hb) { this.particles.burst(this.pos, 30, [3, 1.3, 0.3], 4, 0.6, 0.08, 3); this.audio.play('fireball', { volume: 0.3, rate: 1.4 }); }
      }
      // attack (Heatblast fireball)
      this.attackCooldown -= dt;
      if (input.pressed('attack') && this.attackCooldown <= 0 && !this.swim) {
        const tap = input.device === 'touch' ? input.lastTap : null;
        if (hb) this.fireball(rig, tap);
        else this.onAttack?.(this.formName, rig, tap); // (each chapter's handler looks at the form)
      }
    } else {
      this.vel.x = damp(this.vel.x, 0, 10, dt); this.vel.z = damp(this.vel.z, 0, 10, dt);
      this.curSpeed = damp(this.curSpeed, 0, 10, dt); this.yawRate = 0; c.turnRate = 0; c.accel = 0; this._st.a = 0;
    }
    c.fidgetsOn = this.controls && !!input;
    // gravity & ground (fliers: climb with jump held, and follow the camera's pitch while moving forward)
    if (this.spec.fly) {
      let tvy = 0;
      if (this.controls && input) {
        if (input.device === 'touch' && input.pressed('jump')) this.climbT = 0.9;   // touch: each tap of Jump = a wingbeat climb
        this.climbT = Math.max(0, (this.climbT || 0) - dt);
        tvy = (input.held('jump') || this.climbT > 0 ? 6.5 : 0) + clamp(-Math.sin(rig.pitch) * 1.6, -1, 1) * Math.max(0, input.move.y) * this.curSpeed;
        if (input.held('interact')) tvy -= 6;
      }
      if (this.pos.y > (this.world.city ? 95 : this.world.terrain.heightAt(this.pos.x, this.pos.z) + 70)) tvy = Math.min(tvy, 0);
      this.vy = damp(this.vy, tvy, 3, dt);
    } else if (this.swim) { // held up by the water, with the swell
      this.vy += ((wy ?? this.pos.y) - this.sink + Math.sin(t * 1.8) * 0.03 - this.pos.y) * 26 * dt; this.vy *= Math.exp(-7 * dt);
    } else this.vy -= 20 * dt;
    if (input?.device === 'touch' && hb && !this.grounded && input.pressed('jump')) this.hoverOn = true; // touch: tap Jump in the air to hover
    if (this.grounded) this.hoverOn = false;
    if (hb && !this.grounded && (input?.held('jump') || this.hoverOn) && this.vy < 0) { // flame hover
      this.vy = Math.max(this.vy, -2.2);
      this.particles.flame(_t.copy(this.pos).setY(this.pos.y - 0.1), 0.8, 0.2);
    }
    const R = this.spec.r, steps = Math.max(1, Math.ceil(Math.hypot(this.vel.x, this.vel.z) * dt / 0.25));
    for (let i = 0; i < steps; i++) {
      const ox = this.pos.x, oz = this.pos.z; this.pos.x += this.vel.x * dt / steps; this.pos.z += this.vel.z * dt / steps;
      if (wy !== null && this.pos.y < wy - 0.3) this._quay(ox, oz, wy, R);
      const bx = this.pos.x, bz = this.pos.z;
      this.world.resolveCollision(this.pos, R);
      if (this.spec.fast && (Math.abs(bx - this.pos.x) + Math.abs(bz - this.pos.z)) > 0.02 && this.curSpeed > 10) { // glance off at speed
        this.curSpeed *= 0.6; this.onBump?.();
      }
    }
    if (this.climb) { this._sync(); return; }
    this.pos.y += this.vy * dt;
    let gh = Math.max(this.world.terrain.heightAt(this.pos.x, this.pos.z, this.pos.y), this.world.collision.groundAt(this.pos.x, this.pos.z, this.pos.y));
    if (wy !== null) gh = this._water(dt, t, input, wy, gh); else if (this.swim) { this.swim = false; this.wall = 0; }
    if (this.pos.y <= gh) {
      if (!this.grounded && this.vy < -6) {
        c.playAction('land', 0.35); if (hb) this.particles.burst(this.pos, 20, [3, 1.2, 0.3], 3, 0.5, 0.07, 5);
        this.onLand?.(this.formName, -this.vy);
      }
      this.pos.y = gh; this.vy = 0; this.grounded = true;
    } else if (this.pos.y > gh + 0.25) this.grounded = false;
    if (this.grounded && this.pos.y > gh && !this.spec.fly) this.pos.y = gh; // snap down slopes
    c.speed = this.scriptSpeed ?? Math.hypot(this.vel.x, this.vel.z); c.grounded = this.grounded && !this.swim; c.vy = this.vy;
    this._sync();
    if (hb) {
      if (!this.swim) emitHeatblastFlames(c, this.particles, dt, 1); // (the water puts him out for the moment)
      lavaUniforms.uTime.value = t;
      const L = this.world.fxLight; L.position.copy(this.pos).setY(this.pos.y + 2.4); // above the flame crown: lights the ground around him without blowing out his own body
      L.intensity = (2.2 + Math.sin(t * 17) * 0.35 + Math.sin(t * 7) * 0.35) * (this.swim ? 0.15 : 1); L.distance = 10;
      if (this.grounded && c.speed > 0.5 && Math.random() < dt * 6) this.world.terrain.scorch(this.pos.x, this.pos.z, 0.9, 0.25);
    }
    this._updateProjectiles(dt);
  }

  /** How deep the feet hang while floating: the head and shoulders stay out. */
  get sink() { return this.spec.cam * 0.67; }
  /** In or over water: float where it's deep, wade where it isn't, run across it when fast enough. Returns the ground. */
  _water(dt, t, input, wy, gh) {
    const S = this.spec, fx = this.world.city.fx, deep = gh < wy - this.sink - 0.03, top = _t.copy(this.pos).setY(wy);
    if (S.fly) return Math.max(gh, wy + 0.35);
    if (S.fast && this.curSpeed > 11 && this.pos.y > wy - this.sink - 0.4 && deep) { // too fast to sink
      if (this.swim) { this.swim = false; this.pos.y = wy; } if ((this._wake = (this._wake || 0) - dt) <= 0) { this._wake = 0.07; fx?.wade(top, 0.8); } return Math.max(gh, wy - 0.03);
    }
    if (!this.swim) {
      if (deep && this.pos.y < wy - this.sink * 0.55) { const k = clamp(-this.vy / 9, 0.15, 1); this.swim = true; this.grounded = false; this.wall = 0; fx?.splash(top, k); this.rig?.shake?.(k * 0.25); this.vy *= 0.55; this.curSpeed *= 0.5; if (this.isHeatblast) { fx?.steam(top, 1); this.audio.play('fireball', { volume: 0.4, rate: 0.6 }); } }
      return gh;
    }
    if (!deep) { this.swim = false; return gh; }
    // strokes: rings and a soft splash; steam while something hot is in the water
    if ((this._stroke = (this._stroke || 0) - dt * (0.5 + this.curSpeed * 0.45)) <= 0) { this._stroke = 1; fx?.wade(_t.copy(this.pos).setY(wy).addScaledVector(_d.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)), S.r), clamp(this.curSpeed / 4, 0.12, 0.6)); }
    if (this.isHeatblast && Math.random() < dt * 14) fx?.steam(_t.copy(this.pos).setY(wy + 0.1), 0.25);
    return Math.min(gh, this.pos.y - 1); // nothing to stand on
  }
  /** The quay's walls, seen from the water: slide along them; keep swimming at one (or press jump) to climb out. */
  _quay(ox, oz, wy, R) {
    const T = this.world.terrain, p = this.pos, r = R + 0.1, wall = (x, z) => T.heightAt(x, z, p.y) > wy + 0.5; let nx = 0, nz = 0;
    if (wall(p.x + Math.sign(this.vel.x) * r, oz)) { nx = Math.sign(this.vel.x); p.x = ox; } if (wall(p.x, p.z + Math.sign(this.vel.z) * r)) { nz = Math.sign(this.vel.z); p.z = oz; }
    if (!nx && !nz) { this.wall = Math.max(0, (this.wall || 0) - 0.01); return; }
    const push = nx * Math.sin(this.yaw) + nz * Math.cos(this.yaw); if (nx) this.vel.x = 0; if (nz) this.vel.z = 0;
    if (this.swim && push > 0.55 && this.curSpeed > 0.3) { this.wall = (this.wall || 0) + 0.03; if (this.wall > 0.5) { const l = Math.hypot(nx, nz); this.climbOut(nx / l, nz / l, wy); } }
  }
  /** Up and over the edge. */
  climbOut(nx, nz, wy) {
    const a = this.pos.clone(), b = a.clone(); b.x += nx * (this.spec.r * 2 + 1.35); b.z += nz * (this.spec.r * 2 + 1.35); const h = this.world.terrain.heightAt(b.x, b.z, wy + 6); if (h < wy + 0.3) return; b.y = h;
    this.climb = { t: 0, T: 0.95, a, b }; this.swim = false; this.wall = 0; this.yaw = Math.atan2(nx, nz); this.vel.set(0, 0, 0); this.curSpeed = 0; this.vy = 0; this.world.city.fx?.wade(_t.copy(a).setY(wy), 0.9);
  }
  _climbing(dt) {
    const m = this.climb, c = this.char; m.t += dt; const k = Math.min(1, m.t / m.T), up = Math.min(1, k / 0.62), on = clamp((k - 0.42) / 0.58, 0, 1), e = (u) => u * u * (3 - 2 * u), rail = 1.12;
    this.pos.lerpVectors(m.a, m.b, e(on)); this.pos.y = m.a.y + (m.b.y + rail - m.a.y) * e(up) - rail * e(clamp((k - 0.66) / 0.34, 0, 1)); c.speed = 0; c.grounded = false; c.vy = 0; this.grounded = false; this._sync();
    if (k >= 1) { this.climb = null; this.grounded = true; this.vy = 0; c.grounded = true; c.playAction('land', 0.35); this.drip = 3; this.world.resolveCollision(this.pos, this.spec.r); this.world.city.fx?.wade(_t.copy(this.pos), 0.3); }
  }

  /**
   * Where the player is aiming: a ray from the camera through the screen centre (or through the tapped point on
   * touch screens) to the first thing it meets — terrain, a collider or a burn target, with a little aim assist.
   */
  aimPoint(rig, screen = null, out = new THREE.Vector3()) {
    const cam = rig.camera;
    _ray.origin.setFromMatrixPosition(cam.matrixWorld);
    if (screen) { _ndc.set((screen.x / innerWidth) * 2 - 1, -(screen.y / innerHeight) * 2 + 1); _rc.setFromCamera(_ndc, cam); }
    else cam.getWorldDirection(_ray.direction);
    const o = _ray.origin, d = _ray.direction, T = this.world.terrain;
    this.aimTarget = null;
    // aim assist: snap onto a burn target close to the line of sight
    const targets = this.aimTargets || this.world.burnTargets || [];
    let best = this.aimTargets ? 0.55 : 0.12; // moving targets (drones) get a wider lock-on cone
    for (const b of targets) {
      if (b.burning || b.alive === false) continue;
      _t.copy(b.pos).setY(b.pos.y + (b.aimH || 0)).sub(o); const along = _t.dot(d); if (along < 2 || along > 60) continue;
      const off = Math.sqrt(Math.max(0, _t.lengthSq() - along * along)) / along;
      if (off < best) { best = off; this.aimTarget = b; }
    }
    if (this.aimTarget) return out.copy(this.aimTarget.pos).setY(this.aimTarget.pos.y + (this.aimTarget.aimH || 0));
    const start = Math.max(1, o.distanceTo(this.pos) * 0.9); // skip the stretch between the camera and Heatblast
    for (let s = start; s < 70; s += 0.5) {
      out.copy(o).addScaledVector(d, s);
      const g = T.heightAt(out.x, out.z, out.y);
      if (out.y < g || this.world.collision.hit(out, g, 6)) return out;
    }
    return out.copy(o).addScaledVector(d, 70);
  }

  fireball(rig, screen = null) {
    this.attackCooldown = 0.38;
    const c = this.char;
    const aim = this.aimPoint(rig, screen, new THREE.Vector3());
    // turn to face the target, then throw
    this.yaw = Math.atan2(aim.x - this.pos.x, aim.z - this.pos.z); this._sync();
    c.playAction('throw', 0.42);
    const lock = this.aimTarget && this.aimTarget.alive !== undefined ? this.aimTarget : null; // a locked-on moving target (a drone)
    setTimeout(() => {
      const hand = c.boneWorld('rightHand', new THREE.Vector3());
      const mesh = new THREE.Mesh(this._coreGeo, this._coreMat);
      mesh.position.copy(hand);
      this.world.scene.add(mesh);
      // straight at the aim point, lifted a touch to make up for the fireball's slight drop
      const speed = 26, dist = hand.distanceTo(aim), tf = dist / speed;
      const dir = _d.copy(aim).sub(hand); dir.y += 0.5 * 4 * tf * tf; dir.normalize();
      this.projectiles.push({ mesh, pos: mesh.position, vel: dir.clone().multiplyScalar(speed), life: 2.6, lock: lock && lock.alive !== false ? lock : null });
      this.audio.play('fireball', { volume: 0.7, rate: 0.9 + Math.random() * 0.2 });
    }, 140);
  }

  _updateProjectiles(dt) {
    const T = this.world.terrain;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt; p.vel.y -= 4 * dt;
      if (p.lock && p.lock.alive !== false) { // home in on the locked target (turns, keeps its speed)
        const sp = p.vel.length(); _t.copy(p.lock.pos).setY(p.lock.pos.y + (p.lock.aimH || 0)).sub(p.pos).normalize();
        p.vel.normalize().lerp(_t, Math.min(1, dt * 6)).normalize().multiplyScalar(sp);
      }
      _pp.copy(p.pos); p.pos.addScaledVector(p.vel, dt);
      this.particles.fireball(p.pos, p.vel);
      const wy = this.world.city?.waterAt?.(p.pos.x, p.pos.z); if (wy != null && p.pos.y < wy) { this.world.scene.remove(p.mesh); this.projectiles.splice(i, 1); const f = this.world.city.fx, at = _t.copy(p.pos).setY(wy); f?.splash(at, 0.35); f?.steam(at, 0.9); continue; } // hiss
      const gy = T.heightAt(p.pos.x, p.pos.z, p.pos.y); let hit = p.life <= 0 || p.pos.y < gy + 0.1;
      let target = null;
      if (!hit && this.world.collision.hit(p.pos, gy, 6)) hit = true;
      for (const b of this.world.burnTargets || []) { // swept: a fast fireball can't skip past a target between frames
        if (b.alive === false) continue;
        _seg.set(_pp, p.pos); _seg.closestPointToPoint(b.pos, true, _cp);
        if (b.pos.distanceTo(_cp) < (b.r ? b.r + 0.6 : 2.4)) { hit = true; target = b; p.pos.copy(_cp); }
      }
      if (hit) {
        this.world.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
        this.explode(p.pos, target);
      }
    }
    const L = this.world.fxLight2;
    if (this._flash > 0) { // impact flash: a bright orange pop that fades over a quarter second
      this._flash = Math.max(0, this._flash - dt);
      L.color.setHex(0xff7a2a); L.position.copy(this._flashPos); L.distance = 22; L.intensity = 45 * (this._flash / 0.25) ** 1.5;
    } else if (this.projectiles.length) {
      L.color.setHex(0xff7a2a); L.position.copy(this.projectiles[this.projectiles.length - 1].pos); L.intensity = 10;
    } else if (L.color.getHex() === 0xff7a2a) L.intensity = 0;
  }

  explode(pos, target) {
    this.particles.burst(pos, 50, [3, 1.4, 0.35], 7, 0.9, 0.1, 6);
    this.particles.burst(pos, 24, [3, 2.6, 1.5], 12, 0.45, 0.045, 10); // white-hot sparks
    this._flash = 0.25; (this._flashPos ||= new THREE.Vector3()).copy(pos).setY(pos.y + 0.8);
    const cam = this.rig?.camera; if (cam) { const dd = cam.position.distanceTo(pos); this.rig.shake?.(Math.min(0.35, 2.5 / Math.max(5, dd))); }
    for (let k = 0; k < 14; k++) this.particles.flame(pos, 1.6, 0.6);
    for (let k = 0; k < 4; k++) this.particles.smokePuff(pos, 1.3, 0.1);
    this.audio.play('flameBurst', { volume: 0.55, rate: 1.1 + Math.random() * 0.2 });
    this.world.terrain.scorch(pos.x, pos.z, 2.2, 0.8);
    this.onFireballHit?.(pos, target);
  }
}
const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _m = new THREE.Vector3(), _t = new THREE.Vector3(), _d = new THREE.Vector3();
const _pp = new THREE.Vector3(), _cp = new THREE.Vector3(), _seg = new THREE.Line3();
const _rc = new THREE.Raycaster(), _ray = _rc.ray, _ndc = new THREE.Vector2();
