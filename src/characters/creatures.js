// Dr. Animo's mutants for Chapter 3: the giant frog (a static model given a procedural hop, squash-and-stretch,
// throat pulse and a shooting tongue) and the giant bird (the uploaded rigged eagle playing its own wing-beat clip).
import * as THREE from 'three';
import { damp } from '../core/noise.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export class MutantFrog {
  constructor(gl, { length = 5 } = {}) {
    this.root = new THREE.Group(); this.root.name = 'MutantFrog';
    this.body = new THREE.Group(); this.root.add(this.body);
    const m = gl.scene;
    // the toy's wind-up parts go; the shell becomes slick mutant skin
    m.traverse((o) => {
      if (!o.isMesh) return;
      if (/Gear|Key/i.test(o.name)) { o.visible = false; return; }
      const src = o.material, c = (src.color || new THREE.Color(0.5, 0.5, 0.5)).clone();
      const hsl = {}; c.getHSL(hsl);
      let col;
      if (hsl.s < 0.18) col = new THREE.Color(0xc9c27a);        // grey/silver panels: pale yellow belly
      else if (hsl.h > 0.08 && hsl.h < 0.17) col = new THREE.Color(0x4a5a1e); // brass: dark olive warts
      else col = c.clone().offsetHSL(0, 0.15, -0.04);           // greens: richer
      o.material = new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.3, emissive: hsl.s < 0.18 ? 0x000000 : 0x0a1402 });
      o.castShadow = true; o.receiveShadow = true;
    });
    m.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(m), sz = box.getSize(V(0, 0, 0)), c = box.getCenter(V(0, 0, 0));
    const k = length / sz.z;
    m.scale.setScalar(k); m.rotation.y = Math.PI; // the model faces -Z
    m.position.set(c.x * k, -box.min.y * k, c.z * k);
    this.body.add(m); this.model = m;
    this.height = sz.y * k; this.length = length;
    this.seat = V(0, this.height * 0.98, -length * 0.08); // where a rider sits (local)
    // glowing red mutant eyes
    const eyeM = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.25, 0.15) });
    for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(length * 0.035, 12, 8), eyeM); e.position.set(s * length * 0.17, this.height * 0.86, length * 0.36); this.body.add(e); }
    // tongue: a tube re-shaped every frame between the mouth and its target
    this.tongueMat = new THREE.MeshStandardMaterial({ color: 0xc9506a, roughness: 0.35 });
    this.tongue = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 1, 8, 1, false), this.tongueMat);
    this.tongue.visible = false; this.root.add(this.tongue);
    this.mouth = V(0, this.height * 0.5, length * 0.47);
    this.t = 0; this.hop = null; this.lick = null; this.stun = 0; this.speed = 0;
    this.squash = 1;
  }
  get position() { return this.root.position; }
  setExpression() {} clearExpression() {} say() {} lookAt() {} setPose() {} playAction() {}

  /** Leap to `to` (world) over `dur` seconds, landing facing along the jump. Resolves on landing. */
  hopTo(to, dur = 1.0, h = 3) {
    const from = this.root.position.clone();
    this.root.rotation.y = Math.atan2(to.x - from.x, to.z - from.z);
    return new Promise((res) => { this.hop = { from, to: to.clone(), dur, h, t: -0.25, res }; });
  }
  /** Shoot the tongue at `target` (world Vector3 or a function returning one). */
  lickAt(target, dur = 0.7) { this.lick = { target, t: 0, dur }; }

  update(dt) {
    this.t += dt; const t = this.t;
    let sq = 1 + Math.sin(t * 2.2) * 0.015; // breathing
    if (this.hop) {
      const H = this.hop; H.t += dt;
      if (H.t < 0) sq = 1 - 0.18 * Math.sin(Math.PI * (H.t + 0.25) / 0.25); // crouch before the leap
      else {
        const k = Math.min(1, H.t / H.dur);
        this.root.position.lerpVectors(H.from, H.to, k);
        this.root.position.y = H.from.y + (H.to.y - H.from.y) * k + Math.sin(Math.PI * k) * H.h;
        this.body.rotation.x = -0.45 * Math.cos(Math.PI * k);          // nose up on take-off, down on landing
        sq = 1 + 0.2 * Math.sin(Math.PI * k);                            // stretched in the air
        if (k >= 1) { this.hop = null; this.body.rotation.x = 0; this.squash = 0.72; H.res(); }
      }
    }
    this.squash = damp(this.squash, 1, 6, dt);
    sq *= this.squash;
    this.body.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
    if (this.stun > 0) { this.stun -= dt; this.body.rotation.z = Math.sin(t * 9) * 0.06; } else this.body.rotation.z = damp(this.body.rotation.z, 0, 6, dt);
    // tongue
    if (this.lick) {
      const L = this.lick; L.t += dt;
      const k = Math.sin(Math.PI * Math.min(1, L.t / L.dur));
      const a = this.root.localToWorld(this.mouth.clone()), b = (typeof L.target === 'function' ? L.target() : L.target).clone();
      const tip = a.clone().lerp(b, k), len = a.distanceTo(tip);
      this.tongue.visible = len > 0.1;
      this.tongue.position.copy(this.root.worldToLocal(a.clone().lerp(tip, 0.5)));
      this.tongue.scale.set(1, Math.max(0.01, len), 1);
      const dir = this.root.worldToLocal(tip.clone()).sub(this.root.worldToLocal(a.clone())).normalize();
      this.tongue.quaternion.setFromUnitVectors(V(0, 1, 0), dir);
      if (L.t >= L.dur) { this.lick = null; this.tongue.visible = false; }
    }
  }
}

export class MutantBird {
  constructor(gl, { span = 8 } = {}) {
    this.root = new THREE.Group(); this.root.name = 'MutantBird';
    const m = gl.scene; m.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(m), sz = box.getSize(V(0, 0, 0));
    const k = span / Math.max(sz.x, sz.z);
    m.scale.setScalar(k);
    m.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false; o.castShadow = true;
      const mat = o.material.clone(); mat.color = new THREE.Color(0.62, 0.48, 0.55); // mutated: a sickly violet cast
      mat.emissive = new THREE.Color(0.05, 0.0, 0.02); o.material = mat;
    });
    this.root.add(m); this.model = m;
    this.mixer = new THREE.AnimationMixer(m);
    this.clip = gl.animations[0];
    if (this.clip) { this.act = this.mixer.clipAction(this.clip); this.act.play(); }
    this.span = span; this.speed = 0; this.t = 0;
    this.feet = null;
    m.traverse((o) => { if (o.isBone && /Foot|Toe|Leg/i.test(o.name) && !this.feet) this.feet = o; });
    // which way does the model face? measure from the head bone vs the pelvis
    let head = null, pelvis = null;
    m.traverse((o) => { if (o.isBone && /Head/i.test(o.name) && !head) head = o; if (o.isBone && /Pelvis|Spine/i.test(o.name) && !pelvis) pelvis = o; });
    if (head && pelvis) {
      const d = head.getWorldPosition(V(0, 0, 0)).sub(pelvis.getWorldPosition(V(0, 0, 0)));
      m.rotation.y = -Math.atan2(d.x, d.z); // turn the head to +Z
    }
    this.flap = 1;
  }
  get position() { return this.root.position; }
  setExpression() {} clearExpression() {} say() {} lookAt() {} setPose() {} playAction() {}
  /** World position of the talons (where Gwen hangs). */
  talons(out = V(0, 0, 0)) {
    if (this.feet) return this.feet.getWorldPosition(out);
    return out.copy(this.root.position).add(V(0, -1, 0));
  }
  update(dt) {
    this.t += dt;
    if (this.act) this.act.timeScale = this.flap;
    this.mixer.update(dt);
  }
}

export async function loadFrog(assets) { return new MutantFrog(await assets.gltf.loadAsync('./assets/characters/frog.glb'), { length: 5.2 }); }
export async function loadBird(assets) { return new MutantBird(await assets.gltf.loadAsync('./assets/characters/animated_eagle.glb'), { span: 8 }); }
