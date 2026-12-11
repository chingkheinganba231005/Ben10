import * as THREE from 'three';
import { clamp, damp, lerp } from '../core/noise.js';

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
    const natural = headY.y + 0.12; // approx top of head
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
    this.hipsRestY = this.rest.hips.y;
    this.legLen = (this.rest.hips.y) * s;
    this._applyLook(cfg.look || []);
    vrm.scene.updateMatrixWorld(true);
    vrm.springBoneManager?.setInitState?.();

    // ---- animation state ----
    this.t = Math.random() * 10;
    this.speed = 0; this.phase = 0; this.grounded = true; this.vy = 0;
    this.walkW = 0; this.runW = 0; this.airW = 0; this.turnRate = 0; this.lean = 0;
    this.pose = null; this.poseW = 0; this.prevPose = null; this.prevPoseW = 0;
    this.action = null; this.actionT = 0;
    this.expr = {}; this.exprTarget = {};
    this.blinkT = 2; this.talking = 0; this.talkPhase = 0;
    this.lookTarget = null; this.headYaw = 0; this.headPitch = 0;
    this._e = new THREE.Euler(); this._q = new THREE.Quaternion();
    this._lookObj = new THREE.Object3D();
    if (vrm.lookAt) { vrm.lookAt.target = this._lookObj; vrm.lookAt.autoUpdate = true; }
    this.onFootstep = null;
    this._lastStep = 0;
  }

  _applyLook(rules) {
    this.vrm.scene.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        const name = m.name || '';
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
    this.prevPose = this.pose; this.prevPoseW = this.poseW;
    this.pose = name; this.poseW = 0;
  }
  playAction(name, dur = 0.5) { this.action = name; this.actionT = 0; this.actionDur = dur; }
  lookAt(target) { this.lookTarget = target; } // Vector3 | Object3D | null

  // ---------------- pose library ----------------
  _poseValues(name, t) {
    // returns partial map bone -> [x, y, z] euler additions (or absolute for arms)
    switch (name) {
      case 'crossArms': return {
        leftUpperArm: [-0.35, -0.78, -1.3], leftLowerArm: [0, -1.75, 0], rightUpperArm: [-0.22, 0.78, 1.3], rightLowerArm: [0, 1.75, 0],
        leftHand: [0, 0, 0.1], rightHand: [0, 0, -0.1], spine: [-0.05, 0, 0], head: [0.05, 0, 0.06] };
      case 'handsHips': return {
        leftUpperArm: [0.1, 0.25, -1.0], leftLowerArm: [0, -1.6, 0], rightUpperArm: [0.1, -0.25, 1.0], rightLowerArm: [0, 1.6, 0],
        leftHand: [0, 0, -0.6], rightHand: [0, 0, 0.6] };
      case 'watch': return { // looking at the left wrist
        leftUpperArm: [-0.55, -0.45, -1.0], leftLowerArm: [0.6, -2.0, 0], leftHand: [0, 0, 0.3],
        rightUpperArm: [-0.05, 0, 1.38], rightLowerArm: [0, 0.32, 0], head: [0.35, -0.15, 0], neck: [0.15, -0.1, 0], spine: [0.1, 0, 0] };
      case 'pullWatch': return {
        leftUpperArm: [-0.9, -0.2, -0.8], leftLowerArm: [0.3, -1.2, 0],
        rightUpperArm: [-0.8, 0.55, 0.95], rightLowerArm: [0, 1.6, 0], spine: [0.25 + Math.sin(t * 14) * 0.05, Math.sin(t * 9) * 0.1, 0],
        head: [0.3, 0, 0], hips: [0.1, 0, 0] };
      case 'slam': return { // about to slam the dial
        leftUpperArm: [-0.6, -0.5, -0.95], leftLowerArm: [0.6, -1.8, 0],
        rightUpperArm: [-1.1, 0.1, 0.45], rightLowerArm: [0, 1.0, 0], spine: [0.15, 0, 0], head: [0.25, 0, 0] };
      case 'shock': return {
        leftUpperArm: [-0.7, -0.2, -1.05], leftLowerArm: [0, -2.0, 0], rightUpperArm: [-0.7, 0.2, 1.05], rightLowerArm: [0, 2.0, 0],
        spine: [-0.15, 0, 0], head: [-0.12, 0, 0], leftHand: [0, 0, -0.4], rightHand: [0, 0, 0.4], _curl: 0.08 };
      case 'point': return {
        rightUpperArm: [-0.15, 1.35, 0.1], rightLowerArm: [0, 0.05, 0], rightHand: [0, 0, 0],
        leftUpperArm: [-0.07, 0, -1.4], leftLowerArm: [0, -0.32, 0] };
      case 'wave': return {
        rightUpperArm: [0, 0.2, -0.35 + Math.sin(t * 9) * 0.25], rightLowerArm: [0, 0.4, 0], rightHand: [0, 0, 0],
        leftUpperArm: [-0.07, 0, -1.4], leftLowerArm: [0, -0.32, 0], _curl: 0.05 };
      case 'sit': return {
        leftUpperLeg: [-1.45, 0.08, 0], rightUpperLeg: [-1.45, -0.08, 0], leftLowerLeg: [1.4, 0, 0], rightLowerLeg: [1.4, 0, 0],
        leftFoot: [0.05, 0, 0], rightFoot: [0.05, 0, 0],
        leftUpperArm: [-0.35, -0.2, -1.15], leftLowerArm: [0, -0.9, 0], rightUpperArm: [-0.35, 0.2, 1.15], rightLowerArm: [0, 0.9, 0], spine: [0.1, 0, 0], _hipsY: -0.21 };
      case 'type': return {
        leftUpperLeg: [-1.45, 0.08, 0], rightUpperLeg: [-1.45, -0.08, 0], leftLowerLeg: [1.4, 0, 0], rightLowerLeg: [1.4, 0, 0],
        leftUpperArm: [-0.55, -0.3, -1.1], leftLowerArm: [0.2, -1.5, 0], rightUpperArm: [-0.55, 0.3, 1.1], rightLowerArm: [-0.2, 1.5, 0],
        leftHand: [0, 0, Math.sin(t * 13) * 0.12], rightHand: [0, 0, Math.sin(t * 11 + 1) * 0.12], spine: [0.18, 0, 0], head: [0.28, 0, 0], _hipsY: -0.21 };
      case 'cook': return {
        rightUpperArm: [-0.75, 0.35, 0.9], rightLowerArm: [Math.sin(t * 2.2) * 0.3, 1.2 + Math.sin(t * 2.2) * 0.25, 0],
        leftUpperArm: [-0.15, 0, -1.38], leftLowerArm: [0, -0.45, 0], spine: [0.12, 0, 0], head: [0.25, 0, 0] };
      case 'hero': return { // Heatblast power stance
        leftUpperArm: [-0.3, 0.2, -0.75], leftLowerArm: [0, -1.4, 0], rightUpperArm: [-0.3, -0.2, 0.75], rightLowerArm: [0, 1.4, 0],
        leftUpperLeg: [-0.25, 0, -0.2], rightUpperLeg: [0.1, 0, 0.22], leftLowerLeg: [0.45, 0, 0], rightLowerLeg: [0.2, 0, 0], spine: [0.12, 0, 0], _hipsY: -0.08 };
      case 'kneel': return {
        leftUpperLeg: [-1.3, 0, 0], leftLowerLeg: [2.2, 0, 0], leftFoot: [-0.8, 0, 0], rightUpperLeg: [0.2, 0, 0], rightLowerLeg: [2.0, 0, 0], rightFoot: [0.5, 0, 0],
        spine: [0.35, 0, 0], head: [0.3, 0, 0], rightUpperArm: [-0.6, 0.6, 1.0], rightLowerArm: [0, 0.6, 0], leftUpperArm: [-0.2, 0, -1.0], _hipsY: -0.5 };
      case 'bored': return {
        leftUpperArm: [0.1, 0, -1.42], rightUpperArm: [0.1, 0, 1.42], leftLowerArm: [0, -0.25, 0], rightLowerArm: [0, 0.25, 0], spine: [-0.05, 0, 0.04], head: [0.12, 0.25, 0.1], hips: [0, 0, 0.05] };
      default: return null;
    }
  }

  update(dt, camera) {
    const B = this.bones; this.t += dt;
    const t = this.t;
    // ---------- locomotion weights ----------
    const sp = this.speed;
    this.walkW = damp(this.walkW, clamp(sp / 1.6, 0, 1), 10, dt);
    this.runW = damp(this.runW, clamp((sp - 2.6) / 2.8, 0, 1), 8, dt);
    this.airW = damp(this.airW, this.grounded ? 0 : 1, 12, dt);
    const stride = (0.9 + this.runW * 0.6) * this.cfg.height / 1.35;
    const prevPhase = this.phase;
    this.phase += (sp * dt / stride) * Math.PI;
    // footstep events at phase crossings
    if (this.grounded && sp > 0.4 && Math.floor(this.phase / Math.PI) !== Math.floor(prevPhase / Math.PI)) this.onFootstep?.(this, sp);
    this.poseW = damp(this.poseW, this.pose ? 1 : 0, 6, dt);
    this.prevPoseW = damp(this.prevPoseW, 0, 6, dt);
    if (this.action) { this.actionT += dt; if (this.actionT > this.actionDur) this.action = null; }

    const ph = this.phase, sn = Math.sin(ph), cs = Math.cos(ph);
    const W = this.walkW * (1 - this.airW), R = this.runW * (1 - this.airW), A = this.airW;
    const breathe = Math.sin(t * 1.7);

    const pose = {};
    const set = (b, x, y, z) => { pose[b] = [x, y, z]; };
    const add = (b, x, y, z) => { const p = pose[b] || (pose[b] = [0, 0, 0]); p[0] += x; p[1] += y; p[2] += z; };

    // ---- base idle ----
    // Arms hang close to the body (≈10° off vertical) with a relaxed elbow; running pulls them in with ~90° elbows.
    const armDown = lerp(1.4, 1.3, R);
    const armIn = 0.32 * R;                 // forearms angle toward the body's centre line when running
    set('leftUpperArm', -0.07 + breathe * 0.01, -armIn, -armDown + breathe * 0.008);
    set('rightUpperArm', -0.07 + breathe * 0.01, armIn, armDown - breathe * 0.008);
    set('leftLowerArm', 0, -0.32, 0); set('rightLowerArm', 0, 0.32, 0);
    set('leftHand', 0, 0, 0.1); set('rightHand', 0, 0, -0.1);
    set('spine', 0.02 + breathe * 0.012, 0, 0); set('chest', breathe * 0.015, 0, 0);
    set('neck', 0, 0, 0); set('head', Math.sin(t * 0.7) * 0.02, Math.sin(t * 0.43) * 0.04, Math.sin(t * 0.37) * 0.015);
    set('hips', 0, 0, 0);
    for (const b of ['leftUpperLeg', 'rightUpperLeg', 'leftLowerLeg', 'rightLowerLeg', 'leftFoot', 'rightFoot']) set(b, 0, 0, 0);
    // natural stance: feet about hip-width apart, toes turned slightly out, feet flat
    const stance = 0.075 * (1 - W * 0.8), toeOut = 0.09 * (1 - W * 0.7);
    add('leftUpperLeg', 0, toeOut, stance); add('rightUpperLeg', 0, -toeOut, -stance);
    add('leftFoot', 0, 0, -stance); add('rightFoot', 0, 0, stance);
    // slow weight shift (contrapposto): one leg relaxes, hips tilt, shoulders counter
    const idleW = 1 - W, shift = Math.sin(t * 0.21 + this.cfg.height * 7) * idleW;
    add('hips', 0, shift * 0.05, -shift * 0.035);
    add('spine', 0, -shift * 0.03, shift * 0.03);
    const relaxL = Math.max(0, shift), relaxR = Math.max(0, -shift);
    add('leftUpperLeg', -0.05 * relaxL, 0, 0.02 * relaxL); add('leftLowerLeg', 0.13 * relaxL, 0, 0); add('leftFoot', -0.07 * relaxL, 0, 0);
    add('rightUpperLeg', -0.05 * relaxR, 0, -0.02 * relaxR); add('rightLowerLeg', 0.13 * relaxR, 0, 0); add('rightFoot', -0.07 * relaxR, 0, 0);
    let hipsY = -0.006 * Math.abs(shift);
    let curl = lerp(0.32, 1.0, R); // finger curl: relaxed at rest, loose fists when running

    // ---- walk / run cycle ----
    if (W > 0.001) {
      const legA = lerp(0.42, 0.8, R), kneeA = lerp(0.65, 1.45, R);
      add('leftUpperLeg', -sn * legA * W, 0, 0); add('rightUpperLeg', sn * legA * W, 0, 0);
      add('leftLowerLeg', (Math.max(0, cs) * kneeA + 0.08) * W, 0, 0);
      add('rightLowerLeg', (Math.max(0, -cs) * kneeA + 0.08) * W, 0, 0);
      add('leftFoot', (sn * 0.25 - Math.max(0, cs) * 0.3) * W, 0, 0);
      add('rightFoot', (-sn * 0.25 - Math.max(0, -cs) * 0.3) * W, 0, 0);
      // arms swing opposite the legs, mostly from the shoulder; the forearm bends more on the forward swing
      const armA = lerp(0.36, 0.85, R);
      add('leftUpperArm', sn * armA * W, 0, 0); add('rightUpperArm', -sn * armA * W, 0, 0);
      add('leftLowerArm', 0, -(0.12 + R * 1.15 + Math.max(0, -sn) * lerp(0.35, 0.3, R)) * W, 0);
      add('rightLowerArm', 0, (0.12 + R * 1.15 + Math.max(0, sn) * lerp(0.35, 0.3, R)) * W, 0);
      add('leftHand', 0, 0, -sn * 0.08 * W); add('rightHand', 0, 0, -sn * 0.08 * W);
      add('hips', 0, sn * 0.12 * W, cs * 0.04 * W);
      add('spine', (0.05 + R * 0.22) * W, -sn * 0.16 * W, 0);
      add('chest', 0, -sn * 0.08 * W, 0);
      add('head', -(0.04 + R * 0.12) * W, sn * 0.06 * W, 0);
      hipsY += (-Math.abs(cs) * 0.045 - R * 0.04) * W + Math.abs(sn) * 0.015 * W;
    }
    // turn lean
    this.lean = damp(this.lean, clamp(this.turnRate * sp * 0.05, -0.25, 0.25), 6, dt);
    add('hips', 0, 0, -this.lean); add('spine', 0, 0, this.lean * 0.5);

    // ---- airborne ----
    if (A > 0.001) {
      const up = this.vy > 0 ? 1 : 0.6;
      add('leftUpperLeg', -0.75 * A * up, 0, 0); add('leftLowerLeg', 1.1 * A * up, 0, 0);
      add('rightUpperLeg', -0.25 * A, 0, 0); add('rightLowerLeg', 0.6 * A, 0, 0);
      add('leftUpperArm', -0.3 * A, 0, 0.55 * A); add('rightUpperArm', -0.3 * A, 0, -0.55 * A);
      add('leftLowerArm', 0, -0.5 * A, 0); add('rightLowerArm', 0, 0.5 * A, 0);
      add('spine', 0.12 * A, 0, 0);
    }

    // ---- pose overlay ----
    const applyPose = (name, w) => {
      if (!name || w < 0.001) return;
      const pv = this._poseValues(name, t); if (!pv) return;
      for (const [b, v] of Object.entries(pv)) {
        if (b === '_hipsY') { hipsY += v * w * (this.cfg.height / 1.35); continue; }
        if (b === '_curl') { curl = lerp(curl, v, w); continue; }
        const cur = pose[b] || [0, 0, 0];
        const absolute = b.includes('Arm') || b.includes('Leg');
        pose[b] = absolute ? [lerp(cur[0], v[0], w), lerp(cur[1], v[1], w), lerp(cur[2], v[2], w)] : [cur[0] + v[0] * w, cur[1] + v[1] * w, cur[2] + v[2] * w];
      }
    };
    applyPose(this.prevPose, this.prevPoseW * (1 - W));
    applyPose(this.pose, this.poseW * (1 - W * 0.85));

    // ---- one-shot actions ----
    if (this.action === 'throw') {
      const k = this.actionT / this.actionDur;
      const wind = k < 0.35 ? k / 0.35 : 1 - (k - 0.35) / 0.65;
      const fwd = k < 0.35 ? 0 : Math.sin(Math.min(1, (k - 0.35) / 0.3) * Math.PI / 2);
      pose.rightUpperArm = [lerp(-1.2, -1.5, fwd) * (wind + fwd * 0.6), lerp(-0.6, 1.4, fwd), lerp(0.4, 0.1, fwd)];
      pose.rightLowerArm = [0, lerp(1.6, 0.1, fwd), 0];
      add('spine', 0.1, lerp(-0.4, 0.35, fwd) * wind, 0);
    } else if (this.action === 'flinch') {
      const k = Math.sin((this.actionT / this.actionDur) * Math.PI);
      add('spine', -0.25 * k, 0, 0); add('head', -0.3 * k, 0, 0);
      pose.leftUpperArm = [-0.9 * k, -0.4 * k, -1.2 + 0.6 * k]; pose.rightUpperArm = [-0.9 * k, 0.4 * k, 1.2 - 0.6 * k];
    } else if (this.action === 'land') {
      const k = Math.sin((this.actionT / this.actionDur) * Math.PI);
      hipsY -= 0.08 * k; add('leftUpperLeg', -0.3 * k, 0, 0); add('rightUpperLeg', -0.3 * k, 0, 0);
      add('leftLowerLeg', 0.6 * k, 0, 0); add('rightLowerLeg', 0.6 * k, 0, 0); add('spine', 0.2 * k, 0, 0);
    } else if (this.action === 'nod') {
      add('head', Math.sin((this.actionT / this.actionDur) * Math.PI * 2) * 0.18, 0, 0);
    }

    // ---- talking gestures ----
    if (this.talking) {
      this.talkPhase += dt;
      add('head', Math.sin(this.talkPhase * 5.3) * 0.035, Math.sin(this.talkPhase * 2.1) * 0.05, 0);
    }

    // ---- fingers ----
    // VRM1 frame: fingers run along ±X with the palm facing -Y in T-pose, so curling is a Z rotation.
    for (const side of ['left', 'right']) {
      const sg = side === 'left' ? -1 : 1;
      for (let i = 0; i < FINGERS.length; i++) {
        const c = curl * (1 + i * 0.08); // outer fingers curl a little more
        set(side + FINGERS[i] + 'Proximal', 0, 0, sg * c * 0.9);
        set(side + FINGERS[i] + 'Intermediate', 0, 0, sg * c * 1.1);
        set(side + FINGERS[i] + 'Distal', 0, 0, sg * c * 0.7);
      }
      set(side + 'ThumbProximal', 0, -sg * curl * 0.25, sg * curl * 0.25);
      set(side + 'ThumbDistal', 0, 0, sg * curl * 0.35);
    }

    // ---- head look-at ----
    let yaw = 0, pitch = 0;
    if (this.lookTarget) {
      const tp = this.lookTarget.isObject3D ? this.lookTarget.getWorldPosition(_v1) : _v1.copy(this.lookTarget);
      this._lookObj.position.copy(tp);
      const hp = B.head.getWorldPosition(_v2);
      _v3.subVectors(tp, hp);
      const inv = _q1.copy(this.root.quaternion).invert();
      _v3.applyQuaternion(inv);
      yaw = clamp(Math.atan2(_v3.x, _v3.z), -1.1, 1.1);
      pitch = clamp(-Math.atan2(_v3.y, Math.hypot(_v3.x, _v3.z)), -0.5, 0.6);
      if (Math.abs(Math.atan2(_v3.x, _v3.z)) > 2.2) { yaw = 0; pitch = 0; }
    } else if (camera) {
      camera.getWorldPosition(_v1); this._lookObj.position.copy(_v1);
    }
    this.headYaw = damp(this.headYaw, yaw, 5, dt); this.headPitch = damp(this.headPitch, pitch, 5, dt);
    add('neck', this.headPitch * 0.4, this.headYaw * 0.4, 0); add('head', this.headPitch * 0.6, this.headYaw * 0.6, 0);

    // ---- write bones ----
    const m0 = this.isVRM0 ? -1 : 1; // VRM0 rigs are rotated 180° about Y: flip X/Z rotations
    for (const [b, v] of Object.entries(pose)) {
      const n = B[b]; if (!n) continue;
      this._e.set(v[0] * m0, v[1], v[2] * m0, 'XYZ');
      n.quaternion.setFromEuler(this._e);
    }
    B.hips.position.y = this.hipsRestY + hipsY / this.scale;

    // ---- face ----
    const em = this.vrm.expressionManager;
    if (em) {
      this.blinkT -= dt;
      let blink = 0;
      if (this.blinkT < 0.12) blink = Math.sin(clamp(this.blinkT / 0.12, 0, 1) * Math.PI);
      if (this.blinkT < 0) this.blinkT = 1.8 + Math.random() * 3.5;
      for (const k of ['happy', 'angry', 'sad', 'relaxed', 'surprised']) {
        const cur = this.expr[k] || 0, tgt = this.exprTarget[k] || 0;
        this.expr[k] = damp(cur, tgt, 6, dt);
        if (em.getExpression(k)) em.setValue(k, this.expr[k]);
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
  }

  /** World position of a humanoid bone (normalized rig). */
  boneWorld(name, out = new THREE.Vector3()) { return this.bones[name].getWorldPosition(out); }
}

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q1 = new THREE.Quaternion();
