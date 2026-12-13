import * as THREE from 'three';
import { clamp, damp } from '../core/noise.js';

/**
 * Animo's revived Tyrannosaurus: a creature skeleton (hips, spine, neck, head, jaw, tail chain, legs, tiny arms) with a
 * procedural heavy biped gait — body bobbing and rolling over the planted foot, the tail swinging against the hips,
 * the head held level — plus a roar (head up, jaw wide) and a snap.
 * Model space: +z forward, +y up, +x the creature's left.
 */
export class TRex {
  constructor(gltf, { length = 9, mutant = true } = {}) {
    this.root = new THREE.Group(); this.root.name = 'TRex';
    const m = gltf.scene;
    const box = new THREE.Box3().setFromObject(m, true);
    const k = length / Math.max(1e-3, box.max.z - box.min.z);
    m.scale.setScalar(k); m.position.y = -box.min.y * k;
    this.root.add(m); this.model = m; this.scale = k;
    m.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
      const mat = o.material = o.material.clone();
      if (mutant && /material|eye/i.test(mat.name)) { mat.color.setRGB(1, 0.15, 0.08); mat.emissive = new THREE.Color(1, 0.08, 0.04); mat.emissiveIntensity = 2.2; }
      else if (mutant) { mat.color.multiply(new THREE.Color(0.42, 0.66, 0.36)); } // Animo's sickly green
      if (!/material|eye/i.test(mat.name)) { // skin is matte: no metal, no clear-coat glare in the sun
        mat.metalness = 0; mat.metalnessMap = null; mat.roughness = 0.95; mat.roughnessMap = null; mat.envMapIntensity = 0.35;
        if ('clearcoat' in mat) { mat.clearcoat = 0; mat.sheen = 0; mat.specularIntensity = 0.25; }
      }
    });
    m.updateMatrixWorld(true);
    this.bone = {};
    m.traverse((o) => { if (o.isBone) { this.bone[o.name] = o; o.userData.rest = o.quaternion.clone(); } });
    const mq = m.getWorldQuaternion(new THREE.Quaternion()).invert();
    this._axis = {};
    for (const [n, b] of Object.entries(this.bone)) {
      const wq = mq.clone().multiply(b.getWorldQuaternion(new THREE.Quaternion())).invert();
      this._axis[n] = { pitch: new THREE.Vector3(1, 0, 0).applyQuaternion(wq), yaw: new THREE.Vector3(0, 1, 0).applyQuaternion(wq), roll: new THREE.Vector3(0, 0, 1).applyQuaternion(wq) };
    }
    this.hipsRest = this.bone.hips?.position.clone();
    this.speed = 0; this.phase = 0; this.t = 0; this.roarT = -1; this.snapT = -1; this.turnRate = 0;
    this.bones = { head: this.bone.head || this.root, hips: this.bone.hips || this.root };
    this.length = length;
  }
  get position() { return this.root.position; }
  roar() { this.roarT = 0; }
  snap() { this.snapT = 0; }
  /** Rocked by a blow from side s (+1 its left, -1 its right), strength k (1 = a punch, 2 = a haymaker). */
  flinch(s = 1, k = 1) { this.flinchV = (this.flinchV || 0) + 0.32 * k; this.flinchS = s; }
  /** 0..1: head pulled back, jaw opening (the tell before a bite); set by the fight. */
  set windup(v) { this._wind = v; }
  setExpression() {} clearExpression() {} say() {} lookAt() {} setPose() {} playAction(n) { if (n === 'roar') this.roar(); else this.snap(); }

  _r(name, ...rots) { // rots: [axis, angle] pairs applied in order on top of the rest pose
    const b = this.bone[name]; if (!b) return;
    b.quaternion.copy(b.userData.rest);
    for (let i = 0; i < rots.length; i += 2) if (rots[i + 1]) b.quaternion.multiply(_q.setFromAxisAngle(this._axis[name][rots[i]], rots[i + 1]));
  }

  update(dt) {
    this.t += dt; const t = this.t;
    const sp = (this.animSpeed = damp(this.animSpeed || 0, this.speed, 3, dt));
    const stride = this.length * 0.42;                         // metres per full step cycle
    this.phase += (sp / stride) * Math.PI * 2 * dt;
    const ph = this.phase, w = clamp(sp / 1.5, 0, 1);         // 0 idle -> 1 walking
    // roar / snap envelopes
    let roar = 0, snap = 0;
    if (this.roarT >= 0) { this.roarT += dt; const u = this.roarT / 2.6; roar = u < 0.25 ? u / 0.25 : u < 0.8 ? 1 : Math.max(0, 1 - (u - 0.8) / 0.2); if (u >= 1) this.roarT = -1; }
    if (this.snapT >= 0) { this.snapT += dt; const u = this.snapT / 0.7; snap = Math.sin(Math.PI * Math.min(1, u)); if (u >= 1) this.snapT = -1; }
    const breathe = Math.sin(t * 1.3) * 0.02;
    // a punch rocks the head and neck away, springing back
    this.flinchV = (this.flinchV || 0) * Math.exp(-dt * 6); const fl = this.flinchV * (this.flinchS || 1), wind = this._wind || 0;
    // legs: thigh swings, shin folds on the recovery, foot stays flat-ish
    for (const [s, off] of [['L', 0], ['R', Math.PI]]) {
      const c = Math.sin(ph + off), lift = Math.max(0, Math.cos(ph + off));
      this._r('thigh_' + s, 'pitch', w * (c * 0.42) - 0.05);
      this._r('shin_' + s, 'pitch', w * (-lift * 0.55) + 0.02);
      this._r('foot_' + s, 'pitch', w * (lift * 0.35 - c * 0.2));
      this._r('toe_' + s, 'pitch', w * (lift * 0.3));
    }
    // body: drops on each footfall, rolls over the planted leg, sways
    const bob = (Math.abs(Math.sin(ph)) - 0.5) * 0.06 * w;
    if (this.bone.hips) this.bone.hips.position.copy(this.hipsRest).addScaledVector(_up, bob / this.scale);
    this._r('hips', 'roll', Math.sin(ph) * 0.05 * w, 'yaw', Math.sin(ph) * 0.06 * w, 'pitch', -roar * 0.12);
    this._r('spine', 'pitch', breathe - roar * 0.15 + snap * 0.12 - wind * 0.08, 'yaw', -Math.sin(ph) * 0.04 * w + fl * 0.25, 'roll', fl * 0.12);
    // neck & head: counter the body so the head stays level, rear up for the roar, lunge for the snap
    this._r('neck', 'pitch', -roar * 0.35 + snap * 0.25 - wind * 0.45 + Math.sin(ph * 2) * 0.03 * w, 'yaw', Math.sin(t * 0.4) * 0.12 * (1 - w) * (1 - roar) + fl * 0.6, 'roll', fl * 0.3);
    this._r('head', 'pitch', -roar * 0.3 + snap * 0.15 - wind * 0.25 - Math.sin(ph * 2) * 0.03 * w, 'roll', Math.sin(t * 0.7) * 0.03 + roar * Math.sin(t * 22) * 0.04 + fl * 0.5, 'yaw', fl * 0.4);
    this._r('jaw', 'pitch', 0.05 + roar * 0.55 + snap * 0.4 + wind * 0.5 + Math.abs(fl) * 0.3 + Math.max(0, Math.sin(t * 0.5)) * 0.04);
    // tail: a slow S swinging against the hips, lifting a little at speed
    for (let i = 0; i < 4; i++) this._r('tail' + i, 'yaw', Math.sin(ph - i * 0.8) * 0.08 * w + Math.sin(t * 0.8 - i * 0.6) * 0.07 * (1 - w) + roar * Math.sin(t * 3 - i) * 0.05, 'pitch', -0.03 * w * i);
    // the tiny arms twitch
    for (const s of ['L', 'R']) { this._r('arm_' + s, 'pitch', Math.sin(t * 2.2 + (s === 'L' ? 0 : 1.3)) * 0.12 + roar * 0.4); this._r('hand_' + s, 'pitch', Math.sin(t * 3.1) * 0.15); }
  }
}
const _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);

export async function loadTRex(assets, opts) {
  const gl = await assets.gltf.loadAsync('./assets/characters/trex_rig.glb');
  return new TRex(gl, opts);
}
