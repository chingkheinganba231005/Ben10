import * as THREE from 'three';
import { clamp, damp, lerp } from '../core/noise.js';
import { AnimRig, Pose, blendPose, UPPER_BODY } from './anim.js';

// ---------------------------------------------------------------------------------------------
// Appearance helpers
// ---------------------------------------------------------------------------------------------
const texCache = new Map();
/** Re-tint a texture: normalize its luminance into [lo, hi] then multiply by color. Keeps detail. */
function recolorTexture(tex, color, { lo = 0.35, hi = 1.0, keepSat = 0 } = {}) {
  if (!tex?.image) return tex;
  const key = tex.uuid + color.getHexString() + lo + hi + keepSat;
  if (texCache.has(key)) return texCache.get(key);
  const img = tex.image, w = img.width, h = img.height;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, w, h), p = d.data;
  let mn = 255, mx = 0;
  for (let i = 0; i < p.length; i += 16) { if (p[i + 3] < 10) continue; const l = p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11; mn = Math.min(mn, l); mx = Math.max(mx, l); }
  const span = Math.max(1, mx - mn);
  const cr = color.r * 255, cg = color.g * 255, cb = color.b * 255;
  for (let i = 0; i < p.length; i += 4) {
    const l = p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11;
    const t = lo + ((l - mn) / span) * (hi - lo);
    p[i] = lerp(cr * t, p[i], keepSat); p[i + 1] = lerp(cg * t, p[i + 1], keepSat); p[i + 2] = lerp(cb * t, p[i + 2], keepSat);
  }
  g.putImageData(d, 0, 0);
  const nt = new THREE.CanvasTexture(c);
  nt.flipY = tex.flipY; nt.colorSpace = tex.colorSpace; nt.wrapS = tex.wrapS; nt.wrapT = tex.wrapT;
  nt.magFilter = tex.magFilter; nt.minFilter = tex.minFilter; nt.anisotropy = 4;
  texCache.set(key, nt);
  return nt;
}

/** Inject a bind-pose-space pattern (stripe / hawaiian flowers) into an MToon material. */
function addPattern(mat, kind, opts = {}) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', 'varying vec3 vBindPos;\nvoid main() {\n  vBindPos = position;');
    let code = '';
    if (kind === 'stripe') {
      code = `{ float sx = abs(vBindPos.x); float on = (1.0 - smoothstep(${(opts.width ?? 0.05).toFixed(3)}, ${((opts.width ?? 0.05) + 0.006).toFixed(3)}, sx)) * step(${(opts.minY ?? 0.9).toFixed(3)}, vBindPos.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03), on); }`;
    } else if (kind === 'hawaiian') {
      code = `{ vec2 q = vec2(vBindPos.x + vBindPos.z * 0.7, vBindPos.y) * 9.0;
        vec2 cell = floor(q); vec2 f = fract(q) - 0.5;
        float rnd = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
        vec2 o = vec2(fract(rnd * 7.1), fract(rnd * 3.7)) - 0.5; f -= o * 0.4;
        float ang = atan(f.y, f.x); float r = length(f);
        float petal = 0.22 + 0.08 * cos(ang * 5.0 + rnd * 6.28);
        float flower = 1.0 - smoothstep(petal - 0.02, petal, r);
        float center = 1.0 - smoothstep(0.05, 0.07, r);
        float leaf = (1.0 - smoothstep(0.1, 0.12, abs(f.x + f.y) )) * step(0.3, r) * step(r, 0.48) * step(0.5, rnd);
        vec3 base = diffuseColor.rgb;
        diffuseColor.rgb = mix(base, base * vec3(0.25, 0.55, 0.25) * 2.2, leaf);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.96, 0.85) * length(base) * 0.9, flower * step(0.35, rnd));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.8, 0.2) * length(base) * 0.7, center * step(0.35, rnd)); }`;
    } else if (kind === 'ten') {
      code = '';
    }
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'varying vec3 vBindPos;\nvoid main() {')
      .replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\n' + code);
  };
  const k = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => (k ? k() : '') + 'pat_' + kind + JSON.stringify(opts);
  mat.needsUpdate = true;
}

function tintMToon(mat, color, opts) {
  const c = new THREE.Color(color);
  if (mat.map) {
    mat.map = recolorTexture(mat.map, c, opts);
    if (mat.uniforms?.map) mat.uniforms.map.value = mat.map;
    mat.color?.set?.(0xffffff);
  } else mat.color?.copy?.(c);
  if (mat.shadeMultiplyTexture) {
    mat.shadeMultiplyTexture = recolorTexture(mat.shadeMultiplyTexture, c, { lo: opts?.lo ?? 0.35, hi: opts?.hi ?? 1 });
  }
  if (mat.shadeColorFactor) mat.shadeColorFactor.copy(c).multiplyScalar(0.55).lerp(new THREE.Color(0.25, 0.2, 0.35), 0.25);
  mat.needsUpdate = true;
}

// ---------------------------------------------------------------------------------------------
// Character
// ---------------------------------------------------------------------------------------------
const BONES = ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head',
  'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand',
  'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes'];
const FINGERS = ['Index', 'Middle', 'Ring', 'Little'];
const FINGER_BONES = [];
for (const side of ['left', 'right']) {
  for (const f of FINGERS) for (const seg of ['Proximal', 'Intermediate', 'Distal']) FINGER_BONES.push(side + f + seg);
  for (const seg of ['Metacarpal', 'Proximal', 'Distal']) FINGER_BONES.push(side + 'Thumb' + seg);
}
BONES.push(...FINGER_BONES);

export class Character {
  /**
   * @param vrm loaded VRM
   * @param cfg { name, height, headScale, look: [{match, color, hide, pattern, opts}], color }
   */
  constructor(vrm, cfg) {
    this.vrm = vrm; this.cfg = cfg; this.name = cfg.name;
    this.isVRM0 = vrm.meta?.metaVersion === '0';
    this.root = new THREE.Group(); this.root.name = cfg.name;
    this.root.add(vrm.scene);
    this.bones = {}; this.rest = {};
    for (const b of BONES) {
      const n = vrm.humanoid.getNormalizedBoneNode(b);
      if (n) { this.bones[b] = n; this.rest[b] = n.position.clone(); }
    }
    // measure and scale to target height
    vrm.scene.updateMatrixWorld(true);
    const headY = new THREE.Vector3(); this.bones.head.getWorldPosition(headY);
    // cartoon models with big heads/hair: measure the real top of the model instead of guessing from the head bone
    const natural = cfg.fullHeight ? new THREE.Box3().setFromObject(vrm.scene).max.y : headY.y + 0.12;
    const s = cfg.height / natural;
    this.scale = s;
    vrm.scene.scale.setScalar(s);
    const sbm = vrm.springBoneManager;
    if (sbm) {
      for (const j of sbm.joints) { j.settings.stiffness *= s; j.settings.hitRadius *= s; }
      for (const c of sbm.colliders) { const sh = c.shape; if (sh.radius !== undefined) sh.radius *= s; if (sh.tail) sh.tail.multiplyScalar(s); }
    }
    if (cfg.headScale) {
      const raw = vrm.humanoid.getRawBoneNode('head'); raw.scale.setScalar(cfg.headScale);
    }
    if (cfg.bodyScale) { // stockier torso (grandpa)
      const sp = vrm.humanoid.getRawBoneNode('spine'); const [x, y, z] = cfg.bodyScale; sp.scale.set(x, y, z);
      for (const b of ['neck', 'leftShoulder', 'rightShoulder']) vrm.humanoid.getRawBoneNode(b)?.scale.set(1 / x, 1 / y, 1 / z);
    }
    if (cfg.belly) this._addBelly(cfg.belly);
    this.hipsRestY = this.rest.hips.y;
    this.legLen = (this.rest.hips.y) * s;
    this._applyLook(cfg.look || []);
    vrm.scene.updateMatrixWorld(true);
    vrm.springBoneManager?.setInitState?.();

    // ---- animation state ----
    this.rig = new AnimRig(Character.lib, (b) => !!this.bones[b], this.isVRM0);
    const nb = this.rig.nb;
    this.P = { base: new Pose(nb), a: new Pose(nb), b: new Pose(nb), c: new Pose(nb) };
    this.upperMask = Character.lib.bones.map(UPPER_BODY);
    this.anim = Object.assign({ idle: 'Idle_Loop', walk: 'Walk_Loop', jog: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop', talk: 'Idle_Talking_Loop', fidgets: [] }, cfg.anim || {});
    this.t = Math.random() * 10;
    this.speed = 0; this.animSpeed = 0; this.phase = Math.random(); this.grounded = true; this.vy = 0; this.accel = 0;
    this.walkW = 0; this.runW = 0; this.airW = 0; this.turnRate = 0; this.lean = 0; this.pitchLean = 0; this.talkW = 0;
    this.pose = null; this.poseW = 0; this.prevPose = null; this.prevPoseW = 0; this.poseT = 0; this.prevPoseT = 0;
    this.poseVar = null; this.poseVarW = 0; this.poseVarNext = 6 + Math.random() * 6;
    this.action = null; this.actionT = 0;
    this.fidgetsOn = false; this.fidget = null; this.fidgetW = 0; this.idleTime = 0; this.nextFidget = 6 + Math.random() * 5;
    this.seatHeight = 0.45; // world metres above the ground for sitting poses
    this.expr = {}; this.exprTarget = {};
    this.blinkT = 2; this.talking = 0; this.talkPhase = 0;
    this.lookTarget = null; this.headYaw = 0; this.headPitch = 0;
    this._e = new THREE.Euler(); this._q = new THREE.Quaternion(); this._q2 = new THREE.Quaternion();
    this._lookObj = new THREE.Object3D();
    if (vrm.lookAt) { vrm.lookAt.target = this._lookObj; vrm.lookAt.autoUpdate = true; }
    this.onFootstep = null;
  }

  _applyLook(rules) {
    const done = new Set();
    this.vrm.scene.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        const name = m.name || '';
        if (done.has(m)) { if (rules.some((r) => r.hide && name.includes(r.match))) o.visible = false; continue; }
        done.add(m);
        for (const r of rules) {
          if (!name.includes(r.match)) continue;
          if (r.hide) { o.visible = false; continue; }
          if (r.color !== undefined) tintMToon(m, r.color, r.opts);
          if (r.pattern) addPattern(m, r.pattern, r.patternOpts);
          if (r.emissive) { m.emissive?.set?.(r.emissive); if (m.uniforms?.emissiveIntensity) m.uniforms.emissiveIntensity.value = r.emissiveIntensity ?? 1; }
        }
      }
    });
  }

  /** Pot belly + broad chest, displaced in bind space before skinning (works with any outfit mesh). */
  _addBelly(amount) {
    const vrm = this.vrm, sc = vrm.scene;
    sc.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(sc.matrixWorld).invert();
    const at = (b) => vrm.humanoid.getRawBoneNode(b).getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
    const hips = at('hips'), chest = at('upperChest') || at('chest'), neck = at('neck');
    const front = this.isVRM0 ? -1 : 1; // VRM0 meshes face -Z in their own space
    const uni = { uBellyY: { value: hips.y + (chest.y - hips.y) * 0.5 }, uBellySpan: { value: (neck.y - hips.y) * 0.56 },
      uBellyAmt: { value: amount }, uBellyFront: { value: front }, uBellyC: { value: new THREE.Vector2(hips.x, hips.z) } };
    sc.traverse((o) => {
      if (!o.isMesh || /Hair|Face|Eye|Brow|Lash|Mouth|Tooth|Teeth/i.test(o.name + (o.material?.name || ''))) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m.userData.belly) continue; // materials are shared between meshes
        m.userData.belly = true;
        const prev = m.onBeforeCompile;
        m.onBeforeCompile = (sh, r) => {
          prev?.call(m, sh, r);
          Object.assign(sh.uniforms, uni);
          sh.vertexShader = sh.vertexShader.replace('void main() {', 'uniform float uBellyY, uBellySpan, uBellyAmt, uBellyFront; uniform vec2 uBellyC;\nvoid main() {')
            .replace('#include <begin_vertex>', `#include <begin_vertex>
            {
              vec2 d = transformed.xz - uBellyC; float r = length(d);
              float torso = 1.0 - smoothstep(0.17, 0.26, r);            // only the trunk, not arms held out in T-pose
              float yb = (transformed.y - uBellyY) / uBellySpan;
              float belly = exp(-yb * yb * 1.25) * torso;
              float fz = d.y * uBellyFront / max(r, 1e-3);                  // 1 at the front, -1 at the back
              float frontW = 0.35 + 0.65 * smoothstep(-0.2, 0.9, fz);
              transformed.xz += (d / max(r, 1e-3)) * belly * uBellyAmt * frontW;
              transformed.z += uBellyFront * belly * uBellyAmt * 0.65 * smoothstep(0.0, 0.9, fz);
            }`);
        };
        const k = m.customProgramCacheKey?.bind(m);
        m.customProgramCacheKey = () => (k ? k() : '') + 'belly';
        m.needsUpdate = true;
      }
    });
  }

  /** Replace every material (e.g. Heatblast lava skin). */
  replaceMaterials(fn) {
    this.vrm.scene.traverse((o) => {
      if (!o.isMesh) return;
      if (Array.isArray(o.material)) o.material = o.material.map((m) => fn(m, o));
      else o.material = fn(o.material, o);
    });
  }

  get position() { return this.root.position; }

  setExpression(name, w = 1) { this.exprTarget = { [name]: w }; }
  clearExpression() { this.exprTarget = {}; }
  say(on) { this.talking = on ? 1 : 0; }
  setPose(name) {
    if (name === this.pose) return;
    if (name && !POSES[name]) console.warn('unknown pose', name);
    this.prevPose = this.pose; this.prevPoseW = this.poseW; this.prevPoseT = this.poseT;
    this.pose = name; this.poseW = 0; this.poseT = 0;
    this.poseVar = null; this.poseVarW = 0; const g = POSES[name]?.gap || [6, 12]; this.poseVarNext = g[0] + Math.random() * (g[1] - g[0]);
  }
  playAction(name, dur = 0.5) { this.action = name; this.actionT = 0; this.actionDur = dur; }
  lookAt(target) { this.lookTarget = target; } // Vector3 | Object3D | null

  /** Sample a pose definition (clip + procedural overrides) into `out`. */
  _samplePose(name, t, out) {
    const def = POSES[name]; if (!def) return null;
    this.rig.sample(def.clip || this.anim.idle, t * (def.rate || 1), out, def.loop !== false);
    if (def.proc) this._applyProc(def.proc(t), out, 1);
    const fix = this.cfg.poseFix?.[name]; // per-body corrections (e.g. thick cartoon arms need the folded arms pulled onto the chest)
    if (fix) for (const b in fix) { const v = fix[b]; this._rotBone(out, b, v[0], v[1], v[2], v[3] !== 0); }
    if (def.ik && this.cfg.armIK && !this.isVRM0) for (const side of ['left', 'right']) if (def.ik[side]) this._armIK(out, side, def.ik[side], typeof def.ik.w === 'function' ? def.ik.w(t) : 1);
    return def;
  }

  /** Procedural bone rotations (Euler, VRM1 frame). Arms/legs/hands replace the sample, other bones add to it. */
  _applyProc(pv, out, w) {
    const m0 = this.isVRM0 ? -1 : 1, q = this._q, cur = this._q2;
    for (const b in pv) {
      const i = this.rig.index.get(b); if (i === undefined) continue;
      const v = pv[b];
      this._e.set(v[0] * m0, v[1], v[2] * m0, 'XYZ'); q.setFromEuler(this._e);
      const j = i * 4; cur.set(out.q[j], out.q[j + 1], out.q[j + 2], out.q[j + 3]);
      if (/Arm|Leg|Hand/.test(b)) cur.slerp(q, w);
      else { q.slerp(_qI, 1 - w); cur.premultiply(q); }
      out.q[j] = cur.x; out.q[j + 1] = cur.y; out.q[j + 2] = cur.z; out.q[j + 3] = cur.w;
    }
  }

  _rotBone(out, b, x, y, z, pre = true) {
    const i = this.rig.index.get(b); if (i === undefined || (x === 0 && y === 0 && z === 0)) return;
    const m0 = this.isVRM0 ? -1 : 1;
    this._e.set(x * m0, y, z * m0, 'XYZ'); this._q.setFromEuler(this._e);
    const j = i * 4; this._q2.set(out.q[j], out.q[j + 1], out.q[j + 2], out.q[j + 3]);
    if (pre) this._q2.premultiply(this._q); else this._q2.multiply(this._q);
    out.q[j] = this._q2.x; out.q[j + 1] = this._q2.y; out.q[j + 2] = this._q2.z; out.q[j + 3] = this._q2.w;
  }

  /** Clamp how far the neck leans and how far the head tips forward (root frame), from the composed pose. */
  _levelHead(out, cfgL, sp, sitW) {
    const R = this.rig, m0 = this.isVRM0 ? -1 : 1, Q = _qL1.identity();
    const pitchOf = () => { _vL.set(0, 1, 0).applyQuaternion(Q); return Math.atan2(_vL.z * m0, _vL.y); };
    const mul = (b) => { const i = R.index.get(b); if (i === undefined || !R.present[i]) return; const j = i * 4; Q.multiply(_qL2.set(out.q[j], out.q[j + 1], out.q[j + 2], out.q[j + 3])); };
    for (const b of ['hips', 'spine', 'chest', 'upperChest']) mul(b);
    const chestP = pitchOf(); mul('neck'); const neckP = pitchOf(); mul('head'); const headP = pitchOf();
    const walk = Math.min(1, sp / 1.4), run = Math.min(1, Math.max(0, sp - 1.8) / 2.5), k = 1 - Math.min(1, sitW);
    // torso: a person stands nearly upright, leans a little into a walk and ~15° into a run
    const torsoT = (cfgL.torso ?? 0.03) + walk * 0.05 + run * (cfgL.runTorso ?? 0.2);
    const dc = Math.min(0, torsoT - chestP) * k;
    // neck: at most a little ahead of the torso line; head: eyes level (slightly down when idle, a touch more forward running)
    const chest2 = chestP + dc, neckMax = Math.max(chest2, 0) + (cfgL.neck ?? 0.1);
    const dn = Math.min(0, neckMax - (neckP + dc)) * k;
    const headT = (cfgL.head ?? 0.05) + run * (cfgL.runHead ?? 0.1);
    const dh = clamp(headT - (headP + dc + dn), -0.5, 0.25) * k;
    this._levelDbg = [chestP, neckP, headP, dc, dn, dh];
    this._rotBone(out, 'spine', dc * 0.4, 0, 0); this._rotBone(out, 'chest', dc * 0.35, 0, 0); this._rotBone(out, 'upperChest', dc * 0.25, 0, 0);
    this._rotBone(out, 'neck', dn, 0, 0);
    this._rotBone(out, 'head', dh, 0, 0);
  }

  /**
   * Two-bone arm IK in the character's root frame (normalized VRM1 rig: arms rest along ±X, forearms flex toward +Z).
   * spec.at = hand target in body units relative to the upper chest: [x * half shoulder width, y * torso length, z * chest depth]
   * spec.pole = elbow hint direction in the chest frame. Lets folded arms / hands-on-hips fit any body shape.
   */
  _armIK(out, side, spec, w) {
    const R = this.rig, rest = this.rest, sg = side === 'left' ? 1 : -1;
    const q = (b) => { const i = R.index.get(b), j = i * 4; return _ik.q.set(out.q[j], out.q[j + 1], out.q[j + 2], out.q[j + 3]); };
    const Q = _ik.Q.identity(), P = _ik.P.copy(rest.hips);
    Q.multiply(q('hips'));
    let chestQ = null; const chestP = _ik.C;
    for (const b of ['spine', 'chest', 'upperChest']) {
      if (!this.bones[b]) continue;
      P.add(_ik.t.copy(rest[b]).applyQuaternion(Q)); Q.multiply(q(b));
    }
    chestP.copy(P); chestQ = _ik.CQ.copy(Q);
    const sh = side + 'Shoulder', ua = side + 'UpperArm', la = side + 'LowerArm', hd = side + 'Hand';
    if (this.bones[sh]) { P.add(_ik.t.copy(rest[sh]).applyQuaternion(Q)); Q.multiply(q(sh)); }
    P.add(_ik.t.copy(rest[ua]).applyQuaternion(Q));
    const parentQ = _ik.PQ.copy(Q), S = _ik.S.copy(P);
    const L1 = rest[la].length(), L2 = rest[hd].length();
    // body measures
    const halfW = Math.abs(rest[ua].x + (rest[sh]?.x || 0)) || 0.15;
    const torso = chestP.y - rest.hips.y;
    const depth = (this.cfg.chestDepth ?? 0.11 * this.cfg.height / 1.36) / this.scale;
    const a = spec.at, T = _ik.T.set(a[0] * halfW, a[1] * torso, a[2] * depth).applyQuaternion(chestQ).add(chestP);
    const pole = _ik.pole;
    if (spec.elbow) { const e = spec.elbow; pole.set(e[0] * halfW, e[1] * torso, e[2] * depth).applyQuaternion(chestQ).add(chestP).sub(S).normalize(); }
    else pole.set(spec.pole[0], spec.pole[1], spec.pole[2]).applyQuaternion(chestQ).normalize();
    // solve the triangle
    const d = _ik.d.subVectors(T, S); let D = d.length();
    D = Math.min(D, (L1 + L2) * 0.999); d.normalize();
    const along = (L1 * L1 - L2 * L2 + D * D) / (2 * D), hgt = Math.sqrt(Math.max(0, L1 * L1 - along * along));
    const pp = _ik.pp.copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
    const E = _ik.E.copy(S).addScaledVector(d, along).addScaledVector(pp, hgt);
    const u = _ik.u.subVectors(E, S).normalize();
    const Hd = _ik.Hd.copy(S).addScaledVector(d, D);
    const f = _ik.f.subVectors(Hd, E).normalize();
    // upper arm frame: X -> ±u, Z -> towards the forearm side
    const z = _ik.z.copy(f).addScaledVector(u, -f.dot(u)); if (z.lengthSq() < 1e-6) z.copy(pp); z.normalize();
    const x = _ik.x.copy(u).multiplyScalar(sg), y = _ik.y.crossVectors(z, x);
    _ik.m.makeBasis(x, y, z);
    const Rua = _ik.Rua.setFromRotationMatrix(_ik.m);
    const Rla = _ik.Rla.setFromUnitVectors(u, f).multiply(Rua);
    const qua = _ik.a.copy(parentQ).invert().multiply(Rua);
    const qla = _ik.b.copy(Rua).invert().multiply(Rla);
    const put = (b, qq) => { const i = R.index.get(b), j = i * 4; _ik.c.set(out.q[j], out.q[j + 1], out.q[j + 2], out.q[j + 3]).slerp(qq, w); out.q[j] = _ik.c.x; out.q[j + 1] = _ik.c.y; out.q[j + 2] = _ik.c.z; out.q[j + 3] = _ik.c.w; };
    put(ua, qua); put(la, qla);
    if (spec.curl) { // bend the hand from the forearm line towards a body direction (e.g. wrapped round the opposite arm)
      const to = _ik.x.set(spec.curl[0] * sg, spec.curl[1], spec.curl[2]).applyQuaternion(chestQ).normalize();
      const ax = _ik.y.crossVectors(f, to); if (ax.lengthSq() > 1e-6) {
        ax.normalize(); const Hw = _ik.h.setFromAxisAngle(ax, spec.curl[3]).multiply(Rla);
        put(hd, _ik.a.copy(Rla).invert().multiply(Hw));
      }
    } else if (spec.hand) { this._e.set(spec.hand[0], spec.hand[1] * sg, spec.hand[2] * sg, 'XYZ'); put(hd, _ik.h.setFromEuler(this._e)); }
  }

  update(dt, camera) {
    const B = this.bones, R = this.rig, P = this.P, A = this.anim; this.t += dt;
    const t = this.t, k = this.cfg.height / 1.36; // speed thresholds scale with body size
    this.poseT += dt; this.prevPoseT += dt;

    // ---------- locomotion ----------
    // turning on the spot still shuffles the feet a little
    const want = Math.max(this.speed, Math.min(0.9 * k, Math.abs(this.turnRate) * 0.12 * k));
    this.animSpeed = damp(this.animSpeed, want, 9, dt);
    const sp = this.animSpeed;
    const ss = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
    const wMove = ss(0.06 * k, 0.6 * k, sp), wJog = ss(1.7 * k, 2.7 * k, sp), wSprint = ss(4.3 * k, 5.4 * k, sp);
    this.airW = damp(this.airW, this.grounded ? 0 : 1, this.grounded ? 14 : 7, dt);
    const air = this.airW;
    const W = wMove * (1 - air);
    this.walkW = W; this.runW = wJog * W;
    const moving = [[A.walk, wMove * (1 - wJog), 1.4], [A.jog, wMove * wJog * (1 - wSprint), 1.0], [A.sprint, wMove * wJog * wSprint, 1.0]];
    // shared phase so the feet stay in step while blending between gaits
    let cps = 0, wsum = 0;
    for (const [name, w, mult] of moving) {
      if (w <= 0) continue; const c = R.clip(name);
      cps += w * sp / Math.max(0.1, c.speed * this.legLen * c.dur * mult); wsum += w;
    }
    const prevPhase = this.phase;
    if (wsum > 0) this.phase = (this.phase + (cps / wsum) * dt) % 1;
    if (this.grounded && this.speed > 0.4 && wsum > 0) {
      const a0 = prevPhase, a1 = this.phase;
      const crossed = (x) => (a1 >= a0 ? a0 < x && a1 >= x : a0 < x || a1 >= x);
      if (crossed(0.02) || crossed(0.52)) this.onFootstep?.(this, this.speed);
    }

    // idle (+ talking / fidgets)
    const base = P.base;
    R.sample(A.idle, t, base);
    const canFidget = this.fidgetsOn && !this.pose && this.speed < 0.05 && this.grounded && !this.talking && A.fidgets.length;
    this.idleTime = canFidget ? this.idleTime + dt : 0;
    if (this.fidget) {
      this.fidget.t += dt;
      if (!canFidget || this.fidget.t > this.fidget.dur) { this.fidget.out = true; }
      this.fidgetW = damp(this.fidgetW, this.fidget.out ? 0 : 1, this.fidget.out ? 5 : 4, dt);
      if (this.fidget.out && this.fidgetW < 0.02) { this.fidget = null; this.fidgetW = 0; this.idleTime = 0; this.nextFidget = 7 + Math.random() * 8; }
    } else if (canFidget && this.idleTime > this.nextFidget) {
      const list = A.fidgets.filter((f) => !f.when || f.when(this));
      const f = list[Math.floor(Math.random() * list.length)];
      if (f) this.fidget = { ...f, t: 0, out: false, dur: f.dur || R.clip(f.clip).dur };
      else this.idleTime = 0;
    }
    if (this.fidget && this.fidgetW > 0.001) {
      const f = this.fidget;
      R.sample(f.clip, f.t * (f.rate || 1) + (f.start || 0), P.a, f.loop !== false);
      if (f.proc) this._applyProc(f.proc(f.t), P.a, 1);
      blendPose(base, P.a, this.fidgetW);
    }
    this.talkW = damp(this.talkW, this.talking && !this.pose && A.talk ? 0.85 : 0, 3, dt);
    if (this.talkW > 0.01) blendPose(base, R.sample(A.talk, t, P.a), this.talkW);

    // pose layers (cutscene stances, sitting, cooking …)
    this.poseW = damp(this.poseW, this.pose ? 1 : 0, 5, dt);
    this.prevPoseW = damp(this.prevPoseW, 0, 5, dt);
    let sitW = 0;
    const layerPose = (name, pt, w) => {
      if (!name || w < 0.001) return;
      const def = this._samplePose(name, pt, P.a); if (!def) return;
      if (name === this.pose && def.vary) { // occasional variations so long holds don't loop visibly
        this.poseVarNext -= dt;
        if (!this.poseVar && this.poseVarNext < 0) {
          const opts = def.vary.filter((v) => v !== this._lastVar);
          let r = Math.random() * opts.reduce((a, v) => a + (v.w || 1), 0), v = opts[0];
          for (const o of opts) { r -= o.w || 1; if (r <= 0) { v = o; break; } }
          this._lastVar = v; this.poseVar = { ...v, t: 0, dur: v.dur || R.clip(v.clip).dur };
        }
        if (this.poseVar) {
          const v = this.poseVar; v.t += dt;
          const out = v.t > v.dur; this.poseVarW = damp(this.poseVarW, out ? 0 : 1, 4, dt);
          R.sample(v.clip, v.t * (v.rate || 1) + (v.start || 0), P.b, v.loop !== false);
          if (v.proc) this._applyProc(v.proc(v.t), P.b, 1);
          blendPose(P.a, P.b, this.poseVarW, v.upper ? this.upperMask : null, !v.upper);
          if (out && this.poseVarW < 0.02) { const g = def.gap || [7, 16]; this.poseVar = null; this.poseVarW = 0; this.poseVarNext = g[0] + Math.random() * (g[1] - g[0]); }
        }
      }
      if (def.sit) sitW += w;
      blendPose(base, P.a, w);
    };
    layerPose(this.prevPose, this.prevPoseT, this.prevPoseW * (1 - W));
    layerPose(this.pose, this.poseT, this.poseW * (1 - W * 0.9));

    // walk / jog / sprint
    if (W > 0.001) {
      const mv = P.b; let first = true, acc = 0;
      for (const [name, w] of moving) {
        if (w <= 0.001) continue; const c = R.clip(name);
        R.sample(name, ((this.phase + c.lfoot) % 1) * c.dur, P.c);
        acc += w;
        if (first) { mv.copy(P.c); first = false; } else blendPose(mv, P.c, w / acc);
      }
      blendPose(base, mv, W);
    }
    // airborne
    if (air > 0.01) blendPose(base, R.sample('Jump_Loop', t, P.a), air);

    // one-shot actions
    if (this.action) {
      this.actionT += dt;
      const def = ACTIONS[this.action], d = this.actionDur;
      if (!def || this.actionT > d) this.action = null;
      else {
        const env = Math.min(1, this.actionT / (def.fadeIn ?? 0.08)) * Math.min(1, (d - this.actionT) / (def.fadeOut ?? 0.18));
        const ct = (def.start || 0) + this.actionT * (def.rate || (R.clip(def.clip).dur - (def.start || 0)) / d);
        R.sample(def.clip, ct, P.a, false);
        const upper = def.upper || W > 0.3;
        blendPose(base, P.a, env * (def.weight ?? 1) * (def.legs === false && W > 0.3 ? 0 : 1), upper ? this.upperMask : null, !upper);
      }
    }

    // ---------- additive procedural layer ----------
    // lean into turns and accelerate/brake with the upper body
    this.lean = damp(this.lean, clamp(this.turnRate * this.speed * 0.045, -0.32, 0.32) * (1 - air), 5, dt);
    this.pitchLean = damp(this.pitchLean, clamp(this.accel * 0.025, -0.15, 0.18) * W, 4, dt);
    this._rotBone(base, 'hips', this.pitchLean * 0.5, 0, -this.lean);
    this._rotBone(base, 'spine', this.pitchLean * 0.5, 0, this.lean * 0.35);
    // talking head bob
    if (this.talking) { this.talkPhase += dt; this._rotBone(base, 'head', Math.sin(this.talkPhase * 5.3) * 0.03, Math.sin(this.talkPhase * 2.1) * 0.04, 0, false); }
    if (this.cfg.upright && sitW < 0.99) { // big-headed cartoon bodies: stand a little taller so the head mass sits over the hips
      const [ui, um] = Array.isArray(this.cfg.upright) ? this.cfg.upright : [this.cfg.upright, this.cfg.upright];
      const u = (ui + (um - ui) * Math.min(1, sp / 1.2)) * (1 - 0.4 * Math.min(1, Math.max(0, sp - 1.2) / 3)) * (1 - Math.min(1, sitW));
      this._rotBone(base, 'spine', -u * 0.45, 0, 0); this._rotBone(base, 'chest', -u * 0.35, 0, 0);
    }
    // keep the head carried over the shoulders the way a person does (no turtle neck): measure the chain's pitch and correct neck/head
    if (this.cfg.headLevel) this._levelHead(base, this.cfg.headLevel, sp, sitW);
    // head look-at
    let yaw = 0, pitch = 0;
    if (this.lookTarget) {
      const tp = this.lookTarget.isObject3D ? this.lookTarget.getWorldPosition(_v1) : _v1.copy(this.lookTarget);
      this._lookObj.position.copy(tp);
      const hp = B.head.getWorldPosition(_v2);
      _v3.subVectors(tp, hp).applyQuaternion(_q1.copy(this.root.quaternion).invert());
      yaw = clamp(Math.atan2(_v3.x, _v3.z), -1.1, 1.1);
      pitch = clamp(-Math.atan2(_v3.y, Math.hypot(_v3.x, _v3.z)), -0.5, 0.6);
      if (Math.abs(Math.atan2(_v3.x, _v3.z)) > 2.2) { yaw = 0; pitch = 0; }
    } else if (camera) { camera.getWorldPosition(_v1); this._lookObj.position.copy(_v1); }
    this.headYaw = damp(this.headYaw, yaw, 5, dt); this.headPitch = damp(this.headPitch, pitch, 5, dt);
    this._rotBone(base, 'neck', this.headPitch * 0.4, this.headYaw * 0.4, 0);
    this._rotBone(base, 'head', this.headPitch * 0.6, this.headYaw * 0.6, 0);

    // heavier builds: keep the arms clear of the belly
    if (this.cfg.armOut) { this._rotBone(base, 'leftUpperArm', 0, 0, this.cfg.armOut); this._rotBone(base, 'rightUpperArm', 0, 0, -this.cfg.armOut); }

    // ---------- write bones ----------
    const q = base.q, names = Character.lib.bones;
    for (let i = 0; i < names.length; i++) {
      const n = B[names[i]]; if (!n) continue;
      n.quaternion.set(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]);
    }
    const hr = this.rest.hips, H = this.hipsRestY;
    let hy = base.h[1];
    if (sitW > 0.001) { // seat the pelvis on the bench / log
      const target = (this.seatHeight + (this.cfg.seatOff ?? 0.075) * this.cfg.height) / this.legLen - 1;
      hy = lerp(hy, target, Math.min(1, sitW));
    }
    B.hips.position.set(hr.x + base.h[0] * H, hr.y + hy * H, hr.z + base.h[2] * H);

    // ---------- face ----------
    const em = this.vrm.expressionManager;
    if (em) {
      this.blinkT -= dt;
      let blink = 0;
      if (this.blinkT < 0.12) blink = Math.sin(clamp(this.blinkT / 0.12, 0, 1) * Math.PI);
      if (this.blinkT < 0) this.blinkT = 1.8 + Math.random() * 3.5;
      for (const kx of ['happy', 'angry', 'sad', 'relaxed', 'surprised']) {
        const cur = this.expr[kx] || 0, tgt = this.exprTarget[kx] || 0;
        this.expr[kx] = damp(cur, tgt, 6, dt);
        if (em.getExpression(kx)) em.setValue(kx, this.expr[kx]);
      }
      const eyesBusy = (this.expr.happy || 0) > 0.5;
      em.setValue('blink', eyesBusy ? 0 : blink);
      let mouth = 0;
      if (this.talking) mouth = clamp(0.5 + 0.5 * Math.sin(this.talkPhase * 17) * Math.sin(this.talkPhase * 6.3 + 1), 0, 1) * 0.8;
      this._mouth = damp(this._mouth || 0, mouth, 20, dt);
      em.setValue('aa', this._mouth);
      em.setValue('oh', this.talking ? this._mouth * 0.4 * (0.5 + 0.5 * Math.sin(this.talkPhase * 4)) : 0);
    }
    this.vrm.update(dt);
    // a held prop (e.g. Max's roasting stick): sits in the hand and points at its target
    const hp = this.heldProp;
    if (hp) {
      hp.mesh.visible = this.root.visible && (!hp.when || hp.when(this));
      if (hp.mesh.visible) {
        const hand = this.vrm.humanoid.getRawBoneNode(hp.bone || 'rightHand');
        hand.updateWorldMatrix(true, false);
        _v1.setFromMatrixPosition(hand.matrixWorld);
        hp.mesh.position.copy(_v1);
        hp.mesh.lookAt(hp.target);
        hp.fit?.(_v1.distanceTo(hp.target)); // e.g. a stick long enough to reach its target
      }
    }
  }

  /** World position of a humanoid bone (normalized rig). */
  boneWorld(name, out = new THREE.Vector3()) { return this.bones[name].getWorldPosition(out); }
}

const _ik = { q: new THREE.Quaternion(), Q: new THREE.Quaternion(), CQ: new THREE.Quaternion(), PQ: new THREE.Quaternion(), Rua: new THREE.Quaternion(), Rla: new THREE.Quaternion(), a: new THREE.Quaternion(), b: new THREE.Quaternion(), c: new THREE.Quaternion(), h: new THREE.Quaternion(), m: new THREE.Matrix4() };
for (const k of ['P', 'C', 't', 'S', 'T', 'pole', 'd', 'pp', 'E', 'u', 'Hd', 'f', 'x', 'y', 'z']) _ik[k] = new THREE.Vector3();
const _qL1 = new THREE.Quaternion(), _qL2 = new THREE.Quaternion(), _vL = new THREE.Vector3();
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q1 = new THREE.Quaternion(), _qI = new THREE.Quaternion();

// ---------------------------------------------------------------------------------------------
// Pose library. `clip` is the motion-capture base (legs, weight shifts, breathing); `proc` overrides a few bones with
// hand-authored rotations (VRM1 frame, Euler XYZ) for story-specific gestures. Arms/legs/hands in `proc` replace the
// clip's rotation; spine/neck/head values are added on top of it. `vary` lists occasional variations during long holds.
// ---------------------------------------------------------------------------------------------
// folded arms: forearms stacked across the chest, hands wrapped round the opposite upper arms
const CROSS_IK = { left: { at: [-0.3, -0.25, 1.15], elbow: [1.1, -0.45, 0.9], curl: [0, 0, -1, 0.7] }, right: { at: [0.35, -0.33, 1.45], elbow: [-1.1, -0.5, 1.0], curl: [0, 0, -1, 0.7] } };
const POSES = {
  crossArms: { clip: 'Idle_FoldArms_Loop', ik: CROSS_IK },
  bored: { clip: 'Idle_FoldArms_Loop', ik: CROSS_IK, proc: () => ({ head: [0.1, 0.2, 0.08] }) },
  handsHips: { clip: 'Idle_Loop', ik: { left: { at: [1.2, -0.6, 0.15], pole: [1, 0.1, -1], hand: [0, 0, -0.5] }, right: { at: [-1.2, -0.6, 0.15], pole: [-1, 0.1, -1], hand: [0, 0, -0.5] } }, proc: () => ({
    leftUpperArm: [0.1, 0.25, -1.0], leftLowerArm: [0, -1.6, 0], rightUpperArm: [0.1, -0.25, 1.0], rightLowerArm: [0, 1.6, 0], leftHand: [0, 0, -0.6], rightHand: [0, 0, 0.6] }) },
  watch: { clip: 'Idle_Loop', proc: () => ({ // looking at the left wrist
    leftUpperArm: [-0.55, -0.45, -1.0], leftLowerArm: [0.6, -2.0, 0], leftHand: [0, 0, 0.3], head: [0.35, -0.15, 0], neck: [0.15, -0.1, 0], spine: [0.08, 0, 0] }) },
  pullWatch: { clip: 'Push_Loop', rate: 1.6, proc: (t) => ({
    leftUpperArm: [-0.9, -0.2, -0.8], leftLowerArm: [0.3, -1.2, 0], rightUpperArm: [-0.8, 0.55, 0.95], rightLowerArm: [0, 1.6, 0],
    spine: [0.1 + Math.sin(t * 14) * 0.05, Math.sin(t * 9) * 0.1, 0], head: [0.25, 0, 0] }) },
  slam: { clip: 'Idle_Loop', proc: () => ({
    leftUpperArm: [-0.6, -0.5, -0.95], leftLowerArm: [0.6, -1.8, 0], rightUpperArm: [-1.1, 0.1, 0.45], rightLowerArm: [0, 1.0, 0], spine: [0.12, 0, 0], head: [0.22, 0, 0] }) },
  // ducking after a near miss: motion-captured crouch, head up toward the sky
  shock: { clip: 'Crouch_Idle_Loop', proc: () => ({ head: [-0.25, 0, 0], neck: [-0.1, 0, 0] }) },
  // "I'm in so much trouble": head-shake, all motion capture
  dismay: { clip: 'Idle_No_Loop' },
  point: { clip: 'Idle_Loop', proc: () => ({ rightUpperArm: [-0.15, 1.35, 0.1], rightLowerArm: [0, 0.05, 0], rightHand: [0, 0, 0] }) },
  wave: { clip: 'Idle_Loop', proc: (t) => ({ rightUpperArm: [0, 0.2, -0.35 + Math.sin(t * 9) * 0.25], rightLowerArm: [0, 0.4, 0], rightHand: [0, 0, 0] }) },
  sit: { clip: 'Sitting_Idle_Loop', sit: true, vary: [{ clip: 'Sitting_Talking_Loop', dur: 5 }] },
  type: { clip: 'Sitting_Idle_Loop', sit: true, proc: (t) => ({
    leftUpperArm: [-0.62, -0.32, -1.05], leftLowerArm: [0.2, -1.55, 0], rightUpperArm: [-0.62, 0.32, 1.05], rightLowerArm: [-0.2, 1.55, 0],
    leftHand: [0, 0, Math.max(0, Math.sin(t * 13)) * 0.14], rightHand: [0, 0, -Math.max(0, Math.sin(t * 11 + 1)) * 0.14], spine: [0.12, 0, 0], head: [0.22, Math.sin(t * 0.6) * 0.08, 0] }),
    vary: [{ clip: 'Sitting_Idle_Loop', dur: 4 }, { clip: 'Sitting_Talking_Loop', dur: 4.5 }] },
  // Grandpa Max at the campfire: sitting on a camp stool roasting sausages on a stick, all motion capture.
  cook: { clip: 'Sitting_Idle_Loop', sit: true, gap: [3, 7], vary: [
    { clip: 'Sitting_Talking_Loop', dur: 5.5, w: 2 },                                     // chats / hums to himself
    { clip: 'Sitting_Idle_Loop', dur: 5, w: 2, proc: (t) => { const k = Math.sin(Math.min(1, t / 5) * Math.PI); // leans in to check the sausages
      return { spine: [0.22 * k, 0, 0], chest: [0.1 * k, 0, 0], head: [0.18 * k, 0, 0] }; } },
    { clip: 'Yes', upper: true, start: 0.3, dur: 2.2, w: 1 },                              // satisfied nod
    { clip: 'Sitting_Idle_Loop', dur: 4, w: 1.2, proc: (t) => ({ neck: [0, Math.sin(t * 1.1) * 0.3, 0], head: [-0.05, Math.sin(t * 1.1) * 0.35, 0] }) }, // looks around the camp
  ] },
  // seated, mid-conversation
  campTalk: { clip: 'Sitting_Talking_Loop', sit: true },
  hero: { clip: 'Spell_Simple_Idle_Loop' },
  kneel: { clip: 'Fixing_Kneeling', rate: 0.6 },
};

// One-shot actions (duration is given by playAction).
const ACTIONS = {
  throw: { clip: 'Spell_Simple_Shoot', upper: true, fadeIn: 0.05, fadeOut: 0.15 },
  flinch: { clip: 'Hit_Chest', fadeIn: 0.04 },
  land: { clip: 'Jump_Land', start: 0.15, legs: false, weight: 0.85 },
  nod: { clip: 'Yes', start: 0.4, upper: true },
};

// GTA-style idle fidgets for Ben when the player leaves him standing still.
export const BEN_FIDGETS = [
  { clip: 'Idle_FoldArms_Loop', dur: 5 },
  { clip: 'Dance_Loop', dur: 3 },
  { clip: 'Idle_No_Loop' },
  { clip: 'Yes' },
  { clip: 'Fixing_Kneeling', dur: 4.2, rate: 0.8 }, // crouches to poke at something on the ground
  { clip: 'Idle_Loop', dur: 3.4, proc: (t) => ({ neck: [0, Math.sin(t * 1.4) * 0.35, 0], head: [-0.05, Math.sin(t * 1.4) * 0.5, 0] }) }, // look around
  { clip: 'Idle_Loop', dur: 2.8, when: (c) => c.hasWatch, proc: POSES.watch.proc }, // check the Omnitrix
];
