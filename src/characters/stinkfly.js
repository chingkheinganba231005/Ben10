import * as THREE from 'three';
import { clamp, damp } from '../core/noise.js';

/**
 * Stinkfly: a flying insect alien on his own (non-humanoid) skeleton, so he is animated procedurally:
 * a blur of wing beats, dangling legs that trail with speed, a swinging tail, wobbling eye-stalks and a hover bob.
 * The model faces +X; the body is turned to face +Z like every other character.
 */
export class Stinkfly {
  constructor(gltf, { height = 1.6 } = {}) {
    this.cfg = { name: 'Stinkfly', height };
    this.root = new THREE.Group(); this.root.name = 'Stinkfly';
    this.body = new THREE.Group(); this.root.add(this.body); // tilts and bobs, under the yaw of root
    const m = gltf.scene;
    m.traverse((o) => {
      if (o.isMesh && !o.isSkinnedMesh && !o.parent?.isBone && /^(Cube|Icosphere)/.test(o.name)) o.visible = false; // helper shapes
      if (o.isMesh && o.material?.name === 'White_Body' && !o.material._done) { o.material._done = true; o.material.color.setScalar(0.66); o.material.roughness = 0.62; } // stays readable in full sun
      if (o.isMesh && /^(Mat\.2|omni_black)/.test(o.material?.name || '')) { o.material.roughness = Math.max(o.material.roughness, 0.55); o.material.metalness = Math.min(o.material.metalness, 0.3); } // no mirror glints
      if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; if (o.material?.name === 'Glass') { o.material.transparent = true; o.material.opacity = 0.45; o.material.depthWrite = false; } }
    });
    const box = new THREE.Box3().setFromObject(m, true);
    const k = height / Math.max(1e-3, box.max.y - box.min.y);
    m.scale.setScalar(k); m.rotation.y = -Math.PI / 2; m.position.y = -box.min.y * k;
    this.body.add(m); this.model = m;
    m.updateMatrixWorld(true);
    // bones by their short name ("bip_wing_L_43" -> "wing_L")
    this.bone = {};
    m.traverse((o) => { if (o.isBone) { const n = o.name.replace(/^bip_/, '').replace(/_\d+$/, ''); this.bone[n] = o; o.userData.rest = o.quaternion.clone(); } });
    // model-space axes (glTF: +x forward, +y up, -z = the creature's left)
    const mq = m.getWorldQuaternion(new THREE.Quaternion()).invert();
    this._axis = {};
    for (const [n, b] of Object.entries(this.bone)) {
      const wq = mq.clone().multiply(b.getWorldQuaternion(new THREE.Quaternion())).invert(); // model -> bone local
      this._axis[n] = { fwd: new THREE.Vector3(1, 0, 0).applyQuaternion(wq), up: new THREE.Vector3(0, 1, 0).applyQuaternion(wq), side: new THREE.Vector3(0, 0, 1).applyQuaternion(wq) };
    }
    this.speed = 0; this.grounded = true; this.vy = 0; this.turnRate = 0; this.accel = 0;
    this.t = Math.random() * 10; this.flyW = 1; this.tilt = 0; this.bank = 0; this.action = null; this.actionT = 0; this.actionDur = 0.4;
    this.bones = { head: this.bone.head || this.root, hips: this.bone.pelvis || this.root };
    this.isStinkfly = true;
  }
  get position() { return this.root.position; }
  // the shared character API used by cutscenes (no face rig: these are no-ops)
  setExpression() {} clearExpression() {} say() {} lookAt() {} setPose(name) { this.pose = name; }
  playAction(name, dur = 0.4) { this.action = name; this.actionT = 0; this.actionDur = dur; }

  _rot(name, axis, a, q = _q) {
    const b = this.bone[name]; if (!b) return;
    b.quaternion.copy(b.userData.rest).multiply(q.setFromAxisAngle(this._axis[name][axis], a));
  }
  _rot2(name, axisA, a, axisB, bAng) {
    const b = this.bone[name]; if (!b) return;
    b.quaternion.copy(b.userData.rest).multiply(_q.setFromAxisAngle(this._axis[name][axisA], a)).multiply(_q2.setFromAxisAngle(this._axis[name][axisB], bAng));
  }

  update(dt) {
    this.t += dt; const t = this.t;
    const sp = (this.animSpeed = damp(this.animSpeed || 0, this.speed, 5, dt));
    const fly = (this.flyW = damp(this.flyW, this.grounded && sp < 0.3 ? 0.25 : 1, 4, dt)); // folds down a little when landed
    const fast = clamp(sp / 10, 0, 1);
    if (this.action) { this.actionT += dt; if (this.actionT > this.actionDur) this.action = null; }
    const spit = this.action === 'spit' ? Math.sin(Math.PI * clamp(this.actionT / this.actionDur, 0, 1)) : 0;
    // body: nose dips with speed, banks into turns, bobs with each wing beat
    this.tilt = damp(this.tilt, 0.15 + fast * 0.55 - spit * 0.25 - clamp(this.vy * 0.04, -0.2, 0.2), 4, dt);
    this.bank = damp(this.bank, clamp(-this.turnRate * 0.12, -0.6, 0.6) * fly, 4, dt);
    this.body.rotation.set(this.tilt, 0, this.bank, 'YXZ');
    this.body.position.y = (Math.sin(t * 7) * 0.06 + Math.sin(t * 2.3) * 0.05) * fly + (this.grounded ? 0 : 0);
    // wings: a fast beat (a blur in the bloom) with a slower sweep
    // (a readable beat: at 46 rad/s it aliased into a frozen or jittering wing at tablet frame rates)
    const wph = (this.wph = (this.wph || 0) + dt * (15 + 6 * fast + spit * 4));
    const beat = (Math.sin(wph) * 0.85 + Math.sin(wph * 2) * 0.12) * (0.75 + 0.25 * fast) * fly + 0.3 * fly;
    const sweep = -0.25 * fast + Math.sin(t * 3) * 0.08;
    this._rot2('wing_L', 'fwd', beat, 'up', sweep);
    this._rot2('wing_R', 'fwd', -beat, 'up', -sweep);
    // legs dangle and trail behind with speed, each pair a little out of phase
    const legs = [['leg_L1', 0], ['leg_R1', 0.7], ['leg_L2', 1.4], ['leg_R2', 2.1]];
    for (const [n, ph] of legs) {
      const sw = Math.sin(t * 2.6 + ph) * 0.12 * fly;
      this._rot(n + '_0', 'side', -fast * 0.5 + sw);
      this._rot(n + '_1', 'side', fast * 0.25 + Math.sin(t * 2.6 + ph - 0.6) * 0.1 * fly);
      this._rot(n + '_2', 'side', fast * 0.2 + Math.sin(t * 2.6 + ph - 1.2) * 0.1 * fly);
    }
    // tail: a lazy S that stiffens when flying fast; curls up to spit
    for (let i = 0; i < 3; i++) this._rot('tail_' + i, 'side', Math.sin(t * 2.1 - i * 0.7) * 0.15 * (1 - fast * 0.6) - spit * 0.35);
    // eye-stalks wobble on their own
    for (const [n, ph] of [['eyetub_L1', 0], ['eyetub_L2', 1.3], ['eyetub_R1', 2.2], ['eyetub_R2', 3.1]])
      for (let i = 0; i < 3; i++) this._rot2(`${n}_${i}`, 'up', Math.sin(t * 3.1 + ph + i * 0.5) * 0.1, 'side', Math.sin(t * 2.3 + ph - i * 0.4) * 0.08);
    // arms hang forward, reaching a little when spitting
    for (const s of ['L', 'R']) {
      const sg = s === 'L' ? 1 : -1;
      this._rot2('upperArm_' + s, 'fwd', sg * (1.15 + Math.sin(t * 1.7) * 0.05), 'up', sg * (0.55 + spit * 0.3));
      this._rot('lowerArm_' + s, 'up', sg * (0.9 + Math.sin(t * 1.7 + 0.5) * 0.06));
    }
    this._rot('Jaw', 'side', spit * 0.35 + Math.max(0, Math.sin(t * 0.9)) * 0.03);
  }
}
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

export async function loadStinkfly(assets) {
  const gl = await assets.gltf.loadAsync('./assets/characters/stinkfly_rt.glb');
  return new Stinkfly(gl, { height: 1.6 });
}
