import * as THREE from 'three';
import { DRIVE, RV } from '../world/layout.js';
import { SpaceScene } from './space.js';

// Prologue, GTA-style: a wordless-ish cold open in orbit (the Omnitrix pod escapes the warship and falls
// towards Earth), the title card, then the Rust Bucket's night drive to the campsite with opening credits.
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

export class Prologue {
  constructor(g) {
    this.g = g;
    this.space = new SpaceScene(g.pod);
    this.active = null; // 'space' | 'drive'
    this.accelPitch = 0; this.roll = 0;
  }

  build() { return this.space.build(new THREE.TextureLoader()); }

  /** Per frame, from the main loop. */
  update(dt) {
    if (this.active === 'space') this.space.update(dt, this.g.camera);
    else if (this.active === 'drive') this._driveUpdate(dt);
  }

  // dialogue that runs over the action instead of waiting for the player
  line(name, text, ms = 2600) {
    const { director: d, ui } = this.g;
    if (d.skipping) return;
    ui.say(name, text, { auto: ms });
  }

  credit(big, small = '', ms = 4200) {
    const el = document.getElementById('credit');
    if (this.g.director.skipping) return;
    el.innerHTML = `${small ? `<small>${small}</small>` : ''}${big}`;
    el.classList.remove('hidden'); el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    clearTimeout(this._credT); this._credT = setTimeout(() => el.classList.remove('show'), ms);
  }

  async run() {
    const g = this.g, d = g.director;
    d.begin();
    const only = new URLSearchParams(location.search).get('prologue'); // test hook: ?prologue=drive
    if (only !== 'drive') await this.spaceBattle();
    else { this.space.dispose(); this.active = null; }
    await this.titleCard();
    await this.drive();
    document.getElementById('credit').classList.remove('show');
    g.ui.hideDialog();
  }

  // ------------------------------------------------------------------ space
  enterSpace() {
    const g = this.g;
    g.setScene(this.space.scene, { near: 0.5, far: 200000 });
    g.rig.noFloor = true;
    this.active = 'space';
  }

  leaveSpace() {
    const g = this.g;
    g.setScene(null);
    g.rig.noFloor = false;
    g.audio.stopLoop('shipEngine', 0.3);
    this.space.onUpdate = null;
    this.active = null;
    this.space.dispose();
  }

  async spaceBattle() {
    const g = this.g, d = g.director, S = this.space, { ui, audio, rig } = g;
    const cour = S.courier, war = S.warship, pod = S.pod;
    this.enterSpace();
    pod.visible = false; S.trailOn = false; S.heat = 0;
    audio.startMusic('mystery');
    audio.loop('shipEngine', 0.0, 'sfx');
    const face = (o, dir) => o.lookAt(_c.copy(o.position).add(dir));
    const FWD = V(0, 0, -1);

    // 1. Dawn over the planet; the courier ship tears past, pursued by fire
    d.cut(V(0, 6, 60), V(-35, -24, -40), 46);
    ui.fade(0, 2200);
    ui.caption('Earth orbit', 'Two hundred miles above North America', 3800);
    war.position.set(0, 60, 2000);
    let fireT = 0;
    S.onUpdate = (dt, t) => {
      const lt = t - this._t0;
      const k = lt - 3.4;
      cour.position.set(14 + Math.sin(lt * 1.3) * 3, -8 + Math.sin(lt) * 1.5, 150 - 95 * k);
      face(cour, FWD); cour.rotateZ(Math.sin(lt * 1.3) * 0.35);
      audio.setLoopVolume('shipEngine', Math.max(0, 0.7 - Math.abs(cour.position.z) / 260), 0.1);
      if (k > 0.4 && (fireT -= dt) < 0) {
        fireT = 0.22 + Math.random() * 0.25;
        _a.set((Math.random() - 0.5) * 80, 20 + Math.random() * 40, 420);
        _b.copy(cour.position).add(_c.set((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 16, -40)).sub(_a).normalize();
        S.fire(_a, _b); if (Math.random() < 0.5) audio.laser(0.06);
      }
    };
    this._t0 = S.t;
    await d.move(V(0, -2, 0), V(-20, -14, -100), 7, { fov: 42 });

    // 2. Chase camera behind the courier, bolts flashing past
    let base = -380; this._graze = false;
    this._t0 = S.t;
    S.onUpdate = (dt, t) => {
      const lt = t - this._t0;
      cour.position.set(Math.sin(lt * 1.1) * 9, -10 + Math.sin(lt * 0.8) * 4, base - 90 * lt);
      face(cour, FWD); cour.rotateZ(-Math.cos(lt * 1.1) * 0.55);
      rig.cine.pos.set(cour.position.x * 0.6 - 9, cour.position.y + 4.5, cour.position.z + 32);
      rig.cine.look.set(cour.position.x, cour.position.y + 1, cour.position.z - 30);
      audio.setLoopVolume('shipEngine', 0.55, 0.2);
      if ((fireT -= dt) < 0) {
        fireT = 0.18 + Math.random() * 0.2;
        _a.copy(cour.position).add(_c.set((Math.random() - 0.5) * 70, (Math.random() - 0.2) * 40, 360));
        _b.copy(cour.position).add(_c.set((Math.random() - 0.5) * 22, (Math.random() - 0.5) * 14, -30)).sub(_a).normalize();
        S.fire(_a, _b, 1000); if (Math.random() < 0.6) audio.laser(0.08);
      }
      if (lt > 2.4 && !this._graze) { this._graze = true; S.burst(_a.copy(cour.position).add(_c.set(5, 1, -4)), 70, 18); audio.play('explosion', { volume: 0.25, rate: 1.4 }); rig.shake(0.5); }
    };
    rig.cine.fov = 52; rig.camera.fov = 52;
    this.line('Pilot', "Shields are failing — he's right on top of us!", 2400);
    await d.wait(6);

    // 3. The warship slides overhead: you only grasp its size once it passes
    this._t0 = S.t;
    cour.position.set(30, -40, -2400);
    S.onUpdate = (dt, t) => {
      const lt = t - this._t0;
      war.position.set(12, 66, 260 - 75 * lt); face(war, FWD); // bow = z - 232: enters frame from behind after ~0.8 s
      audio.setLoopVolume('shipEngine', 0.9, 0.3);
      rig.shake(0.08);
      if ((fireT -= dt) < 0 && lt > 2) {
        fireT = 0.25;
        for (const s of [1, -1]) S.fire(_a.copy(war.position).add(_c.set(s * 44, -4, -250)), _b.set(s * -0.02, -0.03, -1).normalize(), 1100);
        audio.laser(0.05);
      }
    };
    const camW = V(-95, 8, -40);
    const s3 = S.onUpdate;
    S.onUpdate = (dt, t) => {
      s3(dt, t);
      rig.cine.pos.copy(camW);
      rig.cine.look.copy(war.position).add(_c.set(0, 10, -150));
    };
    war.position.set(12, 66, 260); face(war, FWD);
    d.cut(camW, _a.copy(war.position).add(V(0, 10, -150)), 50);
    await d.wait(1.6);
    this.line('Vilgax', 'There is nowhere left to run. The Omnitrix belongs to me.', 3000);
    await d.wait(5.9);

    // 4. Hit — and the pod is launched towards the planet
    this._t0 = S.t;
    let hit = false, launched = false;
    const c0 = V(0, -20, -600);
    S.onUpdate = (dt, t) => {
      const lt = t - this._t0;
      cour.position.set(c0.x, c0.y, c0.z - 70 * lt);
      face(cour, FWD); cour.rotateZ(hit ? Math.sin(lt * 9) * 0.12 * Math.exp(-(lt - 0.9)) + 0.18 : 0.05);
      rig.cine.pos.set(cour.position.x - 24, cour.position.y + 2.5, cour.position.z - 4);
      const lookPod = smooth(3.0, 4.5, lt);
      _a.copy(cour.position).add(_c.set(0, -0.5, -2));
      if (launched) _a.lerp(pod.position, lookPod * 0.6);
      rig.cine.look.copy(_a);
      if (!hit && lt > 0.9) {
        hit = true;
        S.boom(_a.copy(cour.position).add(_c.set(-2, 1.5, -7)), 4, 1.0);
        audio.play('explosion', { volume: 0.5, rate: 1.15 }); rig.shake(0.9);
      }
      if (!launched && lt > 3.1) {
        launched = true; pod.visible = true; S.trailOn = true;
        audio.play('whoosh', { volume: 0.6, rate: 1.3 }); audio.beep(1500, 0.1, 0.15);
      }
      if (launched) {
        const u = lt - 3.1;
        pod.position.set(cour.position.x, cour.position.y - 3 - 6 * u - 7 * u * u, cour.position.z + 2 - 10 * u);
        pod.rotation.x += dt * 2;
      }
    };
    d.cut(V(-24, -17.5, -604), V(0, -20.5, -602), 38);
    await d.wait(1.5);
    this.line('Pilot', "I won't let him have it. Launching the pod!", 2200);
    await d.wait(5.2);

    // 5. Wide: the warship's main cannon — the courier is gone; the pod streaks away below
    this._t0 = S.t;
    const A = V(0, 0, -1200);
    let beamed = false, blown = false;
    S.onUpdate = (dt, t) => {
      const lt = t - this._t0;
      cour.position.set(A.x, A.y, A.z - 70 * lt); face(cour, FWD);
      war.position.set(A.x + 20, A.y + 70, A.z + 520 - 70 * lt); face(war, FWD);
      pod.position.set(A.x - 10, A.y - 70 - 30 * lt, A.z - 40 - 70 * lt);
      if (lt > 1.0 && !beamed) { beamed = true; S.beam.visible = true; audio.laser(0.25); audio.play('laser', { volume: 0.6, rate: 0.55, reverb: 0.6 }); }
      if (beamed) {
        const from = _a.copy(war.userData.bow).applyMatrix4(war.matrixWorld), to = _b.copy(cour.position);
        S.beam.position.copy(from).add(to).multiplyScalar(0.5);
        S.beam.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, _c.copy(to).sub(from).normalize());
        const life = lt - 1.0, w = Math.max(0, Math.sin(Math.min(1, life / 0.7) * Math.PI));
        S.beam.scale.set(2.5 * w + 0.01, from.distanceTo(to), 2.5 * w + 0.01);
        S.beam.visible = w > 0.01;
      }
      if (lt > 1.35 && !blown) {
        blown = true; cour.visible = false;
        S.boom(cour.position, 110, 2.6); S.boom(_c.copy(cour.position).add(V(10, 6, 8)), 60, 1.8); S.burst(cour.position, 300, 90, [3, 1.4, 0.5], 2);
        audio.play('explosion', { volume: 1, rate: 0.75, reverb: 0.5 }); rig.shake(1.2); ui.flash(0.35, 700, '#ffe2b0');
      }
    };
    S.onUpdate0 = S.onUpdate;
    S.onUpdate = (dt, t) => {
      S.onUpdate0(dt, t);
      const lt = t - this._t0;
      rig.cine.pos.set(-900, -140, -900 - 74 * lt); rig.cine.look.set(0, 0, -900 - 70 * lt);
    };
    d.cut(V(-900, -140, -900), V(0, 0, -900), 42);
    await d.wait(3.2);
    this.line('Vilgax', 'Find that pod. Burn the planet to the ground if you must.', 2600);
    await d.wait(2.4);

    // 6. Riding the pod down through the atmosphere towards the lights of the night side
    this._t0 = S.t; cour.visible = false; war.visible = false;
    const P0 = V(20, -60, 0), P1 = V(20, -480, -250);
    S.plasma.visible = true; audio.stopLoop('shipEngine', 0.5);
    S.onUpdate = (dt, t) => {
      const lt = t - this._t0, k = Math.min(1, lt / 7.2);
      pod.position.lerpVectors(P0, P1, k * k * (1.6 - 0.6 * k));
      pod.rotation.x += dt * 3; pod.rotation.y += dt * 1.3;
      S.heat = smooth(1.2, 5.5, lt);
      const L = 1.5 + S.heat * 7, dir = _b.copy(P1).sub(P0).normalize();
      S.plasma.position.copy(pod.position).addScaledVector(dir, -L * 0.75); S.plasma.lookAt(_a.copy(S.plasma.position).add(dir));
      S.plasma.scale.set(1.5 + S.heat * 0.6, 1.5 + S.heat * 0.6, L);
      S.plasma.material.uniforms.uHeat.value = S.heat;
      S.podGlow.material.color.setRGB(0.3 + S.heat * 1.4, 1.5 + S.heat * 0.2, 0.25);
      rig.cine.pos.copy(pod.position).add(_c.set(4, 11, 16));
      rig.cine.look.copy(pod.position).add(_c.set(0, -12, -14));
      rig.shake(0.15 + S.heat * 0.9);
    };
    rig.cine.fov = 60; rig.camera.fov = 60;
    await d.wait(1.4);
    audio.whoosh(4, 0.9);
    await d.wait(4.6);
    ui.flash(1, 1400, '#ffffff');
    audio.play('explosion', { volume: 0.4, rate: 0.6, reverb: 0.8 });
    await d.wait(0.25);
    ui.fade(1, 200);
    await d.wait(0.6);
    ui.hideCaption(); ui.hideDialog();
    S.plasma.visible = false; S.trailOn = false;
    this.leaveSpace();
  }

  // ------------------------------------------------------------------ title
  async titleCard() {
    const g = this.g, d = g.director, el = document.getElementById('titleCard');
    g.ui.fade(1, 0);
    // set the camp up for the drive while the screen is black (adding the headlight recompiles shaders)
    this._prepDrive();
    g.renderer.compile(g.scene, g.camera);
    if (!d.skipping) {
      g.audio.setMusicMood('calm');
      el.classList.remove('hidden'); void el.offsetWidth; el.classList.add('show');
      await d.wait(5.2);
      el.classList.remove('show');
      await d.wait(1.1);
    }
    el.classList.add('hidden'); el.classList.remove('show');
  }

  // ------------------------------------------------------------------ the drive
  _buildDrive() {
    const g = this.g, w = g.world, H = (x, z) => w.terrain.heightAt(x, z);
    this.curve = new THREE.CatmullRomCurve3(DRIVE.map(([x, z]) => V(x, H(x, z), z)), false, 'centripetal');
    this.len = this.curve.getLength();
    // headlights: one soft spot for both lamps, plus faint beams in the night air
    const rv = w.rv;
    this.spot = new THREE.SpotLight(0xffeccc, 260, 60, 0.52, 0.65, 1.4);
    this.spot.position.set(4.3, 1.1, 0); rv.add(this.spot);
    this.spot.target.position.set(16, -1.5, 0); rv.add(this.spot.target);
    const beamMat = new THREE.ShaderMaterial({
      vertexShader: 'varying float vH; varying vec3 vN; varying vec3 vV; void main(){ vH = uv.y; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying float vH; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(abs(dot(vN, vV)), 2.0); float a = pow(vH, 2.2) * f * 0.11; gl_FragColor = vec4(vec3(1.0, 0.9, 0.7) * a, 1.0); }',
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    this.beams = [];
    for (const z of [0.88, -0.88]) {
      const geo = new THREE.ConeGeometry(2.6, 14, 24, 1, true); geo.translate(0, -7, 0); geo.rotateZ(Math.PI / 2); // apex at the lamp, opening forwards (+x)
      const m = new THREE.Mesh(geo, beamMat); m.position.set(4.3, 1.1, z); m.rotation.z = -0.07; rv.add(m); this.beams.push(m);
    }
    this.lensBoost = rv.userData.headMat.emissiveIntensity;
    rv.userData.headMat.emissiveIntensity = 6;
    rv.userData.tailMat.emissiveIntensity = 2.2;
  }

  _placeRV(s) {
    const w = this.g.world, rv = w.rv, H = (x, z) => w.terrain.heightAt(x, z);
    const u = Math.min(1, Math.max(0, s / this.len));
    this.curve.getPointAt(u, _a); this.curve.getTangentAt(u, _b);
    const yaw = Math.atan2(-_b.z, _b.x);
    const fx = Math.cos(yaw), fz = -Math.sin(yaw);
    const hf = H(_a.x + fx * 3, _a.z + fz * 3), hb = H(_a.x - fx * 3, _a.z - fz * 3);
    const hl = H(_a.x - fz * 1.1, _a.z + fx * 1.1), hr = H(_a.x + fz * 1.1, _a.z - fx * 1.1);
    rv.position.set(_a.x, (hf + hb) / 2 - 0.05 + Math.sin(s * 1.7) * 0.012, _a.z);
    rv.rotation.set(0, 0, 0);
    rv.rotation.order = 'YZX';
    rv.rotation.y = yaw;
    rv.rotation.z = Math.atan2(hf - hb, 6) + this.accelPitch;
    rv.rotation.x = -Math.atan2(hl - hr, 2.2) * 0.5 + this.roll;
    const dsp = s - (this._lastS ?? s); this._lastS = s;
    for (const wh of rv.userData.wheels) wh.rotation.z -= dsp / 0.52;
    this.fwd = _c.set(fx, 0, fz).clone();
    rv.updateMatrixWorld(true);
  }

  _driveUpdate(dt) {
    const g = this.g;
    this.driveT = (this.driveT || 0) + dt;
    const prevV = this.v;
    this.v = Math.max(0, this.v + (this.vTarget - this.v) * Math.min(1, dt * this.vRate));
    if (this.stopAt != null) { const left = this.stopAt - this.s; this.v = Math.min(this.v, Math.sqrt(Math.max(0, 2 * 2.0 * left))); }
    this.s += this.v * dt;
    const acc = (this.v - prevV) / Math.max(dt, 1e-3);
    this.accelPitch += ((-acc * 0.006) - this.accelPitch) * Math.min(1, dt * 4);
    // body roll into the curves
    const u = Math.min(1, this.s / this.len);
    this.curve.getTangentAt(Math.min(1, u + 0.01), _a); this.curve.getTangentAt(u, _b);
    const turn = Math.atan2(_a.z * _b.x - _a.x * _b.z, _a.dot(_b)) / Math.max(0.01, this.len * 0.01);
    this.roll += (turn * this.v * 0.25 - this.roll) * Math.min(1, dt * 3);
    this.roll = Math.max(-0.05, Math.min(0.05, this.roll));
    this._placeRV(this.s);
    g.focusOverride = g.world.rv.position;
    this.shotFn?.(dt);
    const dCam = g.camera.position.distanceTo(g.world.rv.position);
    g.audio.setLoopVolume('rvEngine', (this.v > 0.1 || this.idle ? 1 : 0) * 0.75 * Math.max(0.08, 1 - dCam / 70), 0.15);
    g.audio.setLoopRate('rvEngine', 0.62 + this.v * 0.035);
  }

  _prepDrive() {
    const g = this.g, { world } = g, rv = world.rv;
    this.parked = { p: rv.position.clone(), r: rv.rotation.clone() };
    for (const c of [g.ben, g.gwen, g.max]) c.root.visible = false;
    world.laptop.visible = false;
    this.fire = world.fires[0]; this.fireI = this.fire.intensity; this.fire.intensity = 0;
    this._buildDrive();
    this._placeRV(0);
  }

  async drive() {
    const g = this.g, d = g.director, { ui, audio, world, rig } = g;
    const rv = world.rv, parked = this.parked, fire = this.fire, fireI = this.fireI;
    this.s = 0; this.v = 7; this.vTarget = 7; this.vRate = 1; this.stopAt = null; this.accelPitch = 0; this.roll = 0; this.idle = true; this._lastS = 0;
    this._lastS = 0; this.active = 'drive';
    this._placeRV(0);
    audio.loop('rvEngine', 0, 'sfx');
    const rvPos = rv.position, at = (s) => this.curve.getPointAt(Math.min(1, s / this.len));

    // D1. Establishing: headlights coming down the road out of the dark
    {
      const p = at(48), tn = this.curve.getTangentAt(48 / this.len);
      const side = V(-tn.z, 0, tn.x);
      const cam = p.clone().addScaledVector(side, 9).add(V(0, 2.0, 0));
      this.shotFn = () => { rig.cine.pos.copy(cam); rig.cine.look.copy(rvPos).add(V(0, 1.4, 0)); };
      d.cut(cam, rvPos, 40);
      ui.fade(0, 1800);
      this.credit('A fan-made retelling of <b>Ben 10</b>', 'Based on the animated series created by Man of Action', 4600);
    }
    await d.wait(1.6);
    this.line('Grandpa Max', 'Three whole months on the open road, kids. Just us, the Rust Bucket and the great outdoors!', 3200);
    await d.wait(5.6);

    // D2. Leading the motorhome at a three-quarter angle as it rolls into the trees
    this.shotFn = () => {
      const f = this.fwd, r = V(-f.z, 0, f.x);
      rig.cine.pos.copy(rvPos).addScaledVector(r, 2.9).addScaledVector(f, 10.5).add(V(0, 2.5, 0));
      rig.cine.look.copy(rvPos).addScaledVector(f, -0.5).add(V(0, 1.4, 0));
    };
    this.shotFn(); d.cut(rig.cine.pos, rig.cine.look, 45);
    this.line('Ben', 'Three months… stuck in a motorhome with HER.', 2200);
    this.credit('Ben Tennyson &nbsp;·&nbsp; Gwen Tennyson &nbsp;·&nbsp; Grandpa Max', 'Starring', 4200);
    await d.wait(3.4);
    this.line('Gwen', "Believe me, doofus, this wasn't my first choice either.", 2200);
    await d.wait(3.6);

    // D3. Low at the roadside as it rumbles past, then watching it go
    {
      const s3 = Math.min(this.len - 40, this.s + 24), p = at(s3), tn = this.curve.getTangentAt(s3 / this.len);
      const cam = p.clone().add(V(tn.z * 2.8, 1.5, -tn.x * 2.8));
      this.shotFn = () => { rig.cine.pos.copy(cam); rig.cine.look.copy(rvPos).add(V(0, 1.6, 0)); };
      this.shotFn(); d.cut(cam, rig.cine.look, 54);
    }
    this.line('Grandpa Max', "Ha! Give it a week. By the end of the summer, you two'll be inseparable.", 3000);
    await d.wait(4.2);
    this.line('Ben', "Yeah, right. And I'm gonna be a superhero.", 2400);
    await d.wait(3.2);

    // D4. Pulling into the clearing — the camp spur, seen from where the fire will be
    ui.hideDialog();
    this.s = Math.max(this.s, this.len - 34);
    this.stopAt = this.len - 0.2; this.vTarget = 7;
    {
      const cam = V(4.5, world.terrain.heightAt(4.5, -1) + 1.2, -1);
      this.shotFn = () => { rig.cine.pos.copy(cam); rig.cine.look.lerp(_b.copy(rvPos).add(V(0, 1.3, 0)), 0.2); };
      this.shotFn(); d.cut(cam, _b.copy(rvPos).add(V(0, 1.3, 0)), 42);
      rig.cine.look.copy(_b);
    }
    await d.wait(4.6);
    audio.play('rvBrake', { volume: 0.7 });
    await d.wait(1.6);
    audio.play('rvOff', { volume: 0.8 });
    this.idle = false; audio.stopLoop('rvEngine', 0.8);
    await d.wait(0.6);
    this.line('Grandpa Max', 'Here we are — the perfect campsite!', 1800);
    await d.wait(1.5);
    ui.fade(1, 900);
    await d.wait(1.1);
    audio.play('rvDoor', { volume: 0.5 });

    // restore the camp for the next scene
    this.active = null; this.shotFn = null; g.focusOverride = null;
    audio.stopLoop('rvEngine', 0.2);
    for (const b of this.beams) { b.parent.remove(b); b.geometry.dispose(); }
    this.beams[0].material.dispose();
    rv.remove(this.spot, this.spot.target); this.spot.dispose();
    rv.userData.headMat.emissiveIntensity = this.lensBoost; rv.userData.tailMat.emissiveIntensity = 0.6;
    rv.rotation.order = 'XYZ'; rv.position.copy(parked.p); rv.rotation.copy(parked.r);
    for (const wh of rv.userData.wheels) wh.rotation.z = 0;
    rv.updateMatrixWorld(true);
    for (const c of [g.ben, g.gwen, g.max]) c.root.visible = true;
    world.laptop.visible = true;
    fire.intensity = fireI;
    g.renderer.compile(g.scene, g.camera);
    ui.hideDialog();
  }
}

export { RV };
