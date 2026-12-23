import * as THREE from 'three';
import { clamp, damp, lerp } from '../core/noise.js';
import { AnimRig, Pose, blendPose, UPPER_BODY } from './anim.js';
import { Mover, Feet } from './motion.js';
import { BodyMap } from './bodymap.js';
import { Acting } from './acting.js';
import { rigDrive } from './rigdrive.js';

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
const FINGERS = ['Index', 'Middle', 'Ring', 'Little'], SIDES = ['left', 'right'];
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
    if (cfg.headLevel) {
      this.drive = rigDrive(this.vrm); if (this.drive) { // rest rotations of the raw upper arms: which way the arms pointed when the model was made
        const Q0 = vrm.scene.getWorldQuaternion(new THREE.Quaternion()).invert(); this._rawRest = {}; for (const sd of ['left', 'right']) this._rawRest[sd] = Q0.clone().multiply(vrm.humanoid.getRawBoneNode(sd + 'UpperArm').getWorldQuaternion(new THREE.Quaternion()));
      } else this._rigidHead();                                   // the head is a rigid skull: no jelly from neck weights
      if (cfg.neckBack && !this.drive) this._shiftNeck(cfg.neckBack);     // re-stack a forward-poking head over the chest
      vrm.scene.updateMatrixWorld(true);
      this.headCenter = this._measureHeadCenter();
    }
    if (cfg.bodyMap !== false) this.bodyMap = new BodyMap(this);
    if (cfg.armIK && !this.isVRM0) { this.waist = this._measureWaist(); this.armR = this._measureArmR(); }
    this.keepArmsMask = Character.lib.bones.map((b) => !/Shoulder|Arm|Hand|Thumb|Index|Middle|Ring|Little/.test(b));
    this.upperNoArmsMask = null; // (built with the animation state, below)
    vrm.springBoneManager?.setInitState?.();

    // ---- animation state ----
    this.rig = new AnimRig(Character.lib, (b) => !!this.bones[b], this.isVRM0);
    this.rig.fingerK = cfg.fingerCurl ?? 0.45;
    const nb = this.rig.nb;
    this.P = { base: new Pose(nb), a: new Pose(nb), b: new Pose(nb), c: new Pose(nb), t: new Pose(nb), live: new Pose(nb) };
    this.mover = null; this.feet = null; this.intent = null; // movement engine (useMotion)
    this.upperMask = Character.lib.bones.map(UPPER_BODY);
    this.upperNoArmsMask = this.upperMask.map((u, i) => u && this.keepArmsMask[i]);
    const names = Character.lib.bones; this.noLegMask = names.map((b) => !/Leg|Foot|Toes/.test(b)); this.torsoMask = names.map((b) => /^(spine|chest|upperChest|neck|head)$/.test(b)); this._hold = 0;
    this.freeMask = { left: names.map((b, i) => this.torsoMask[i] || /^left(Shoulder|UpperArm|LowerArm|Hand|Thumb|Index|Middle|Ring|Little)/.test(b)), right: names.map((b, i) => this.torsoMask[i] || /^right(Shoulder|UpperArm|LowerArm|Hand|Thumb|Index|Middle|Ring|Little)/.test(b)) };
    this.acting = cfg.style ? new Acting(this, cfg.style) : null; this.sitting = false;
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
  /** Start or stop speaking. The words, when given, choose gestures that fit them. */
  say(on, text) { this.talking = on ? 1 : 0; if (on) this.acting?.speak(text); }
  /** Somebody else is speaking for `secs` seconds: look at them, nod now and then. */
  listen(who, secs) { this.acting?.listen(who, secs); }
  /** A pose: a name from POSES, or any loaded clip name (e.g. a motion-capture bank clip: 'BN1_Bow_Proud'). */
  setPose(name) {
    if (name === this.pose) return;
    if (name && !this._poseDef(name)) console.warn('unknown pose', name);
    if (name && this.action === '__tail') { this._tail.fadeOut = 0.25; this.actionDur = Math.min(this.actionDur, this.actionT + 0.25); } // something else already: don't finish leaving the last one
    const was = this.pose && this._poseDef(this.pose), hold = was && this.rig.clip(was.clip)?.hold;
    if (!name && hold && this.poseT * (was.rate || 1) > hold[0] && this.poseW > 0.5) { const d = this.rig.clip(was.clip).dur; let ct = this.poseT * (was.rate || 1); if (ct > hold[1]) ct = hold[0] + (ct - hold[0]) % (hold[1] - hold[0]); this._tail = { ...was, start: hold[1], from: ct, rate: 1, fadeIn: 0, fadeOut: 0.45, proc: null }; this.action = '__tail'; this.actionT = 0; this.actionDur = d - hold[1]; this.poseW = 0; }
    this.prevPose = this.pose; this.prevPoseW = this.poseW; this.prevPoseT = this.poseT;
    this.pose = name; this.poseW = 0; this.poseT = 0;
    this.poseVar = null; this.poseVarW = 0; const g = this._poseDef(name)?.gap || [6, 12]; this.poseVarNext = g[0] + Math.random() * (g[1] - g[0]);
  }
  /** A one-shot: a name from ACTIONS, or any loaded clip name (dur defaults to the clip's length). */
  playAction(name, dur) {
    if (name === 'nod' && this.acting) { this.acting.nod(1.25); return; }
    this.action = name; this.actionT = 0;
    this.actionDur = dur ?? (ACTIONS[name] ? 0.5 : (this.rig.clip(name)?.dur || 0.5));
  }
  /** Move with the movement engine (motion.js): `set` is a loaded MoveSet. Standing, walking, running, turning and
   *  stopping then come from matched motion capture with planted feet, instead of the blended gait loops. */
  useMotion(set, cfg = {}) { this.mover = new Mover(this, set, cfg); this.feet = new Feet(this, cfg); this._g = null; return this; }

  /** How the body moves over the ground: measured from where it really is, so any code that moves the root is animated;
   *  a controller that knows more (where it is heading, the path ahead) puts it in `this.intent` every frame. */
  _travel(dt) {
    const p = this.root.position, yaw = this.root.rotation.y, wr = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const G = (this._g ||= { x: p.x, z: p.z, y0: yaw, vx: 0, vz: 0, w: 0, yaw, want: 0, dir: yaw, af: 0, sp: 0, path: [0, 1, 2].map(() => ({ x: 0, z: 0, yaw: 0 })) });
    const dx = p.x - G.x, dz = p.z - G.z, dy = wr(yaw - G.y0); G.x = p.x; G.z = p.z; G.y0 = yaw; G.yaw = yaw; G.jump = false;
    if (Math.hypot(dx, dz) > Math.max(1.1, 45 * dt) * Math.max(1, this.cfg.height / 1.36)) { G.vx = G.vz = G.w = G.af = 0; G.jump = true; this.feet.reset(); } // placed somewhere else
    else if (dt > 1e-4) { const k = 1 - Math.exp(-28 * dt); G.vx += (dx / dt - G.vx) * k; G.vz += (dz / dt - G.vz) * k; G.w += (dy / dt - G.w) * (1 - Math.exp(-16 * dt)); }
    const sp = Math.hypot(G.vx, G.vz), it = this.intent; if (dt > 1e-4) G.af += ((sp - G.sp) / dt - G.af) * (1 - Math.exp(-9 * dt)); G.sp = sp;
    if (it) { G.want = it.want; G.dir = it.dir; for (let i = 0; i < 3; i++) { const a = G.path[i], b = it.path[i]; a.x = b.x; a.z = b.z; a.yaw = b.yaw; } this.intent = null; } else {
      G.want = sp; G.dir = sp > 0.05 ? Math.atan2(G.vx, G.vz) : yaw; let x = 0, z = 0, a = 0, w = G.w, t = 0; const v = Math.max(0, sp), h = sp > 0.02 ? Math.atan2(G.vx, G.vz) : yaw;
      for (let i = 0; i < 3; i++) { const T = [0.27, 0.5, 0.77][i]; for (; t < T - 1e-6; t += T - t > 0.06 ? 0.05 : T - t) { const st = Math.min(0.05, T - t); a += w * st; w *= Math.exp(-2.5 * st); x += Math.sin(h + a) * v * st; z += Math.cos(h + a) * v * st; } const o = G.path[i]; o.x = x; o.z = z; o.yaw = yaw + a; }
    }
    return G;
  }

  _clipDef(name, action) {
    const c = name && this.rig.clip(name); if (!c) return null;
    const k = action ? '_actDefs' : '_clipDefs';
    return ((this[k] ||= {})[name] ||= action ? { clip: name, fadeIn: 0.15, fadeOut: 0.25, legs: this._legsMode(c) } : { clip: name, loop: c.loop ?? /_Loop$/.test(name), legs: this._legsMode(c) });
  }
  /** Does this pose bring its own legs (a crouch, a kick), or is it a gesture on top of the stance? */
  _legsOf(name) { const d = name === '__tail' ? this._tail : this._poseDef(name); return !!d && !d.sit && !!d.clip && d.clip !== 'Idle_Loop' && d.legs !== 'up' && d.legs !== 'plant'; }
  /** What a captured clip does with the legs: 'up' upper body only; 'plant' hips and upper body, feet stay where they are; 'own' its own. */
  _legsMode(c) { return c?.bank === 'gestures' ? 'up' : c?.tags && /\bidle\b/.test(c.tags) ? 'plant' : 'own'; }
  /** Blend a pose in by its legs mode. */
  _layer(base, src, w, legs) {
    if (legs === 'up') return blendPose(base, src, w, this.upperMask, false);
    if (legs !== 'plant' || !this.mover) return blendPose(base, src, w);
    const h = this.rig.index.get('hips') * 4, q0 = _pl0.set(base.q[h], base.q[h + 1], base.q[h + 2], base.q[h + 3]); blendPose(base, src, w, this.noLegMask, true); // hips and up; the legs keep their direction in the world
    const back = _pl1.set(base.q[h], base.q[h + 1], base.q[h + 2], base.q[h + 3]).invert().multiply(q0); this._hold = Math.max(this._hold, w);
    for (const b of ['leftUpperLeg', 'rightUpperLeg']) { const j = this.rig.index.get(b) * 4; _pl2.set(base.q[j], base.q[j + 1], base.q[j + 2], base.q[j + 3]).premultiply(back); base.q[j] = _pl2.x; base.q[j + 1] = _pl2.y; base.q[j + 2] = _pl2.z; base.q[j + 3] = _pl2.w; }
    return base;
  }
  _poseDef(name) { return POSES[name] || this._clipDef(name); }
  lookAt(target) { this.lookTarget = target; } // Vector3 | Object3D | null

  /** Sample a pose definition (clip + procedural overrides) into `out`. */
  _samplePose(name, t, out) {
    const def = this._poseDef(name); if (!def) return null;
    if (this.mover && (!def.clip || def.clip === 'Idle_Loop')) out.copy(this.P.live); // gestures on top of the living, breathing stance
    else {
      const c = this.rig.clip(def.clip || this.anim.idle); let ct = t * (def.rate || 1); if (c?.hold && ct > c.hold[1]) ct = c.hold[0] + (ct - c.hold[0]) % (c.hold[1] - c.hold[0]); // stay in the middle of it for as long as the scene needs
      this.rig.sample(def.clip || this.anim.idle, ct, out, c?.hold ? false : def.loop !== false); this._touch(name, c, ct, out);
    }
    if (def.proc) this._applyProc(def.proc(t), out, 1);
    const fix = this.cfg.poseFix?.[name]; // per-body corrections (e.g. thick cartoon arms need the folded arms pulled onto the chest)
    if (fix) for (const b in fix) { const v = fix[b]; this._rotBone(out, b, v[0], v[1], v[2], v[3] !== 0); }
    if (def.ik && this.cfg.armIK && !this.isVRM0) for (const side of ['left', 'right']) if (def.ik[side] && (!def.ik[side].held || this.heldProp)) { const sw = def.ik[side].w ?? def.ik.w; const w = typeof sw === 'function' ? sw(t) : 1; if (w > 0.001) this._armIK(out, side, this._ikSpec(name, side, def.ik[side]), w); }
    if (def.hands) for (const side of ['left', 'right']) if (def.hands[side]) { const h = HAND_SHAPES[def.hands[side]]; this._handShape(out, side, typeof h === 'function' ? h(t, side) : h); }
    if (def.palm) for (const side of SIDES) if (def.palm[side]) this._facePalm(out, side, def.palm[side], 1);
    return def;
  }

  /** A pose's arm-IK spec with this body's tweaks merged in (cfg.ikTweak[pose][side], e.g. shorter upper arms). */
  _ikSpec(name, side, spec) {
    const tw = this.cfg.ikTweak?.[name]?.[side]; if (!tw) return spec;
    const c = (this._ikCache ||= {}), k = name + side;
    return c[k] || (c[k] = { ...spec, ...tw, ...(tw.onArm ? { onArm: { ...spec.onArm, ...tw.onArm } } : {}) });
  }

  /** Damp the torso's twist (yaw) and side-roll in a gait sample: an athletic sprint swings the shoulders round hard,
   *  which on a heavy older body reads as lurching. `k` is how much of the twist is kept. */
  _calmTorso(out, k) {
    const R = this.rig;
    for (const b of ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head']) {
      const i = R.index.get(b); if (i === undefined || !R.present[i]) continue; const j = i * 4;
      this._q2.set(out.q[j], out.q[j + 1], out.q[j + 2], out.q[j + 3]);
      this._e.setFromQuaternion(this._q2, 'XYZ');
      this._e.set(this._e.x, this._e.y * k, this._e.z * k, 'XYZ'); this._q2.setFromEuler(this._e);
      out.q[j] = this._q2.x; out.q[j + 1] = this._q2.y; out.q[j + 2] = this._q2.z; out.q[j + 3] = this._q2.w;
    }
  }

  /** Set the finger bones to a hand shape (left-hand Euler XYZ per bone; mirrored for the right). */
  _handShape(out, side, shape, w = 1) {
    if (!shape) return; const sg = side === 'left' ? 1 : -1;
    for (const b in shape) {
      const i = this.rig.index.get(side + b); if (i === undefined || !this.rig.present[i]) continue;
      const v = shape[b]; this._e.set(v[0], v[1] * sg, v[2] * sg, 'XYZ'); this._q.setFromEuler(this._e);
      const j = i * 4; if (w < 1) { this._q2.set(out.q[j], out.q[j + 1], out.q[j + 2], out.q[j + 3]).slerp(this._q, w); this._q.copy(this._q2); }
      out.q[j] = this._q.x; out.q[j + 1] = this._q.y; out.q[j + 2] = this._q.z; out.q[j + 3] = this._q.w;
    }
  }

  /** Where the performer's hand rested on a hip, this body's hand rests on its own (clip.touch, found by build_acting.py). */
  _touch(name, c, ct, out) {
    if (!c?.touch || !this.cfg.armIK || this.isVRM0) return; const W = (this._tw ||= {});
    for (const side of SIDES) {
      const k = name + side, on = (c.touch[side] || []).some(([a, b]) => ct > a - 0.3 && ct < b + 0.02), w0 = (W[k] ||= { w: 0, t: -1 }); if (this.t - w0.t > 0.5) w0.w = 0;
      w0.w = damp(w0.w, on ? 1 : 0, on ? 7.5 : 7, clamp(this.t - w0.t, 0, 0.05)); w0.t = this.t; if (w0.w < 0.004) continue;
      const u = w0.w * w0.w * (3 - 2 * w0.w); this._armIK(out, side, this._ikSpec('hipTouch', side, HIP_TOUCH[side]), u); this._handShape(out, side, HAND_SHAPES.hip, u);
    }
  }

  /** Straighten a hand along its forearm and turn its palm towards `o.to` (hips frame): an open wave, a "stop". */
  _facePalm(out, side, o, w) {
    const R = this.rig, m0 = this.isVRM0 ? -1 : 1, sg = (side === 'left' ? 1 : -1) * m0, Q = _ik.Q.identity(), i = R.index.get(side + 'Hand'), j = i * 4; if (i === undefined || !this.bones[side + 'Hand']) return;
    for (const b of ['hips', 'spine', 'chest', 'upperChest', side + 'Shoulder', side + 'UpperArm', side + 'LowerArm']) { if (!this.bones[b]) continue; const n = R.index.get(b) * 4; Q.multiply(_ik.q.set(out.q[n], out.q[n + 1], out.q[n + 2], out.q[n + 3])); }
    const F = _ik.F.set(sg, 0, 0).applyQuaternion(Q), N = _ik.N.set(o.to[0] * sg, o.to[1], o.to[2] * m0).normalize(); if (o.f) F.lerp(_ik.t.set(o.f[0] * sg, o.f[1], o.f[2] * m0).normalize(), o.mix ?? 0.7).normalize(); const d = F.dot(N); // (o.f: where the fingers point instead)
    w *= clamp((1 - Math.abs(d)) * 4, 0, 1); if (w < 0.003) return;
    const X = _ik.x.copy(F).multiplyScalar(sg), Y = _ik.y.copy(N).addScaledVector(F, -d).normalize().negate(), Z = _ik.z.crossVectors(X, Y); _ik.m.makeBasis(X, Y, Z);
    const q = _ik.a.copy(Q).invert().multiply(_ik.h.setFromRotationMatrix(_ik.m)); _ik.c.set(out.q[j], out.q[j + 1], out.q[j + 2], out.q[j + 3]).slerp(q, w); out.q[j] = _ik.c.x; out.q[j + 1] = _ik.c.y; out.q[j + 2] = _ik.c.z; out.q[j + 3] = _ik.c.w;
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

  /** Skin everything above the jaw 100% to the head bone (auto-weights bleed neck/shoulder influence into the skull). */
  _rigidHead() {
    const h = this.vrm.humanoid, hb = h.getRawBoneNode('head'), nb = h.getRawBoneNode('neck'); if (!hb || !nb) return;
    const yH = hb.getWorldPosition(new THREE.Vector3()).y, yN = nb.getWorldPosition(new THREE.Vector3()).y, gap = Math.max(1e-3, yH - yN);
    const y0 = yN + gap * 0.45, y1 = yH + gap * 0.3, v = new THREE.Vector3(), wm = new Map();
    this.vrm.scene.traverse((m) => {
      if (!m.isSkinnedMesh) return; const hi = m.skeleton.bones.indexOf(hb); if (hi < 0) return;
      const g = m.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, n = g.attributes.position.count;
      for (let i = 0; i < n; i++) {
        m.getVertexPosition(i, v); m.localToWorld(v);
        if (v.y <= y0) continue;
        let t = Math.min(1, (v.y - y0) / (y1 - y0)); t = t * t * (3 - 2 * t);
        wm.clear();
        for (let c = 0; c < 4; c++) { const w = sw.getComponent(i, c); if (w > 0) { const b = si.getComponent(i, c); wm.set(b, (wm.get(b) || 0) + w * (1 - t)); } }
        wm.set(hi, (wm.get(hi) || 0) + t);
        const top = [...wm.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4); const sum = top.reduce((a, e) => a + e[1], 0) || 1;
        for (let c = 0; c < 4; c++) { si.setComponent(i, c, top[c] ? top[c][0] : 0); sw.setComponent(i, c, top[c] ? top[c][1] / sum : 0); }
      }
      si.needsUpdate = true; sw.needsUpdate = true;
    });
  }

  /** Move the neck (and so the head) back by d metres at rest; the skin of the neck shears to follow. */
  _shiftNeck(d) {
    const nb = this.vrm.humanoid.getRawBoneNode('neck'); if (!nb?.parent) return;
    const m0 = this.isVRM0 ? -1 : 1;
    const w = nb.getWorldPosition(new THREE.Vector3());
    const back = new THREE.Vector3(0, 0, -d * m0).applyQuaternion(this.vrm.scene.getWorldQuaternion(new THREE.Quaternion()));
    nb.position.copy(nb.parent.worldToLocal(w.add(back)));
    if (this.rest.neck) this.rest.neck.z -= d * m0 / this.scale;
  }

  /** The sides of the waist, where hands rest on the hips: belt height, side surface (model units, rest pose). */
  _measureWaist() {
    const h = this.vrm.humanoid, rest = this.rest;
    const ids0 = ['hips', 'spine'].map((b) => h.getRawBoneNode(b)).filter(Boolean);
    const ucP = rest.hips.clone().add(rest.spine || new THREE.Vector3()).add(rest.chest || new THREE.Vector3()).add(rest.upperChest || new THREE.Vector3());
    const torso = ucP.y - rest.hips.y, y = rest.hips.y + torso * (this.cfg.waistY ?? 0.24), band = torso * 0.05;
    const pts = [], v = new THREE.Vector3(), inv = new THREE.Matrix4().copy(this.vrm.scene.matrixWorld).invert();
    this.vrm.scene.traverse((m) => {
      if (!m.isSkinnedMesh) return; const ids = ids0.map((b) => m.skeleton.bones.indexOf(b)).filter((i) => i >= 0); if (!ids.length) return;
      const g = m.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, n = g.attributes.position.count;
      for (let i = 0; i < n; i++) {
        let w = 0; for (let c = 0; c < 4; c++) if (ids.includes(si.getComponent(i, c))) w += sw.getComponent(i, c);
        if (w < 0.6) continue;
        m.getVertexPosition(i, v); m.localToWorld(v); v.applyMatrix4(inv);
        if (Math.abs(v.y - y) < band) pts.push(v.x, v.z);
      }
    });
    if (pts.length < 40) return null;
    const xs = []; for (let i = 0; i < pts.length; i += 2) xs.push(Math.abs(pts[i]));
    xs.sort((a, b) => a - b); const rx = xs[Math.floor(xs.length * 0.97)];
    const zs = []; for (let i = 0; i < pts.length; i += 2) if (Math.abs(pts[i]) > rx * 0.88) zs.push(pts[i + 1]);
    zs.sort((a, b) => a - b);
    const all = []; for (let i = 1; i < pts.length; i += 2) all.push(pts[i]); all.sort((a, b) => a - b);
    return { y, rx, cz: zs[zs.length >> 1], zf: all[Math.floor(all.length * 0.97)], zb: all[Math.floor(all.length * 0.03)], torso };
  }

  /** Mean radius of the upper arm and forearm (model units): how far a hand wrapped round an arm sits from its bone. */
  _measureArmR() {
    const h = this.vrm.humanoid, out = {};
    this.vrm.scene.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(this.vrm.scene.matrixWorld).invert(), v = new THREE.Vector3();
    for (const [key, b0, b1] of [['upper', 'leftUpperArm', 'leftLowerArm'], ['lower', 'leftLowerArm', 'leftHand']]) {
      const n0 = h.getRawBoneNode(b0), n1 = h.getRawBoneNode(b1); if (!n0 || !n1) continue;
      const A = n0.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv), B = n1.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
      const ab = B.clone().sub(A), L2 = ab.lengthSq(), ds = [];
      this.vrm.scene.traverse((m) => {
        if (!m.isSkinnedMesh) return; const bi = m.skeleton.bones.indexOf(n0); if (bi < 0) return;
        const g = m.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
        for (let i = 0; i < g.attributes.position.count; i += 2) {
          let w = 0; for (let c = 0; c < 4; c++) if (si.getComponent(i, c) === bi) w += sw.getComponent(i, c);
          if (w < 0.7) continue;
          m.getVertexPosition(i, v); m.localToWorld(v); v.applyMatrix4(inv);
          const t = v.clone().sub(A).dot(ab) / L2; if (t < 0.2 || t > 0.8) continue;
          ds.push(v.sub(A).addScaledVector(ab, -t).length());
        }
      });
      ds.sort((a, b) => a - b); out[key] = ds.length ? ds[Math.floor(ds.length * 0.7)] : 0.04;
    }
    return out;
  }

  /** Straighten the knees by fraction k (mocap idles/runs crouch a lot on short cartoon legs). */
  _kneeEase(pose, k) {
    if (!k) return; const R = this.rig;
    for (const b of ['leftLowerLeg', 'rightLowerLeg']) {
      const i = R.index.get(b); if (i === undefined) continue; const j = i * 4;
      _ac.t4.set(pose.q[j], pose.q[j + 1], pose.q[j + 2], pose.q[j + 3]).slerp(_qI, k);
      pose.q[j] = _ac.t4.x; pose.q[j + 1] = _ac.t4.y; pose.q[j + 2] = _ac.t4.z; pose.q[j + 3] = _ac.t4.w;
    }
  }

  /** Pelvis height (model units) that puts the lowest foot/toe/knee exactly on the ground for this pose. */
  _groundHipsY(pose) {
    const R = this.rig, rest = this.rest;
    const q = (b) => { const i = R.index.get(b); if (i === undefined || !R.present[i]) return _ac.t4.identity(); const j = i * 4; return _ac.t4.set(pose.q[j], pose.q[j + 1], pose.q[j + 2], pose.q[j + 3]); };
    const Qh = _ac.Q.identity().multiply(q('hips'));
    let need = -Infinity;
    const kneeR = 0.045 * this.cfg.height / 1.36 / this.scale;
    for (const side of ['left', 'right']) {
      const ul = side + 'UpperLeg', ll = side + 'LowerLeg', ft = side + 'Foot', to = side + 'Toes';
      if (!rest[ul] || !rest[ll] || !rest[ft]) continue;
      const Q = _ac.PQ.copy(Qh), P = _ac.P.set(0, 0, 0);
      P.add(_ac.t.copy(rest[ul]).applyQuaternion(Q)); Q.multiply(q(ul));
      P.add(_ac.t.copy(rest[ll]).applyQuaternion(Q)); Q.multiply(q(ll));
      need = Math.max(need, kneeR - P.y);                                        // knee on the ground (kneeling)
      P.add(_ac.t.copy(rest[ft]).applyQuaternion(Q)); Q.multiply(q(ft));
      const footRest = rest.hips.y + rest[ul].y + rest[ll].y + rest[ft].y;        // ankle height standing
      need = Math.max(need, footRest - P.y);
      if (rest[to]) { P.add(_ac.t.copy(rest[to]).applyQuaternion(Q)); need = Math.max(need, footRest + rest[to].y - P.y); }
    }
    return need;
  }

  /** Arms swing beside the body, not out to the sides: what the performer lifts them outwards beyond a relaxed angle is halved. */
  _tuck(out, cfg) {
    const [lim, k] = cfg || [0.2, 0.5], R = this.rig, A = _ac, m0 = this.isVRM0 ? -1 : 1, q = out.q; if (k >= 1) return;
    for (let n = 0; n < 2; n++) {
      const s = n ? 'right' : 'left', x = (n ? -1 : 1) * m0, i = R.index.get(s + 'Shoulder') * 4, j = R.index.get(s + 'UpperArm') * 4, qs = A.Q.set(q[i], q[i + 1], q[i + 2], q[i + 3]), qa = A.PQ.set(q[j], q[j + 1], q[j + 2], q[j + 3]);
      if (!this.bones[s + 'Shoulder']) qs.identity(); const d = A.a.set(x, 0, 0).applyQuaternion(qa).applyQuaternion(qs), a = Math.atan2(d.x * x, -d.y); if (a <= lim) continue;
      const z = clamp((Math.abs(d.z) - 0.7) / 0.25, 0, 1), over = (a - lim) * (1 - k) * (1 - z * z * (3 - 2 * z)); A.Rw.setFromAxisAngle(A.b.set(0, 0, 1), -over * x); qa.premultiply(qs).premultiply(A.Rw).premultiply(A.nq.copy(qs).invert()); q[j] = qa.x; q[j + 1] = qa.y; q[j + 2] = qa.z; q[j + 3] = qa.w;
    }
  }

  /**
   * Shoulder rhythm of the anatomical rigs: in a real body the collarbone and shoulder blade do about a fifth of every
   * arm movement. An arm that comes down takes its shoulder down, one that reaches forward or up brings it along. The
   * arm itself keeps its direction; the shoulder moves under it. Measured from the pose the model was made in.
   */
  _shoulderRhythm(out, k = 0.2) {
    const R = this.rig, A = _ac, m0 = this.isVRM0 ? -1 : 1;
    const S = (this._shR ||= ['left', 'right'].map((s, i) => { // direction of the arm in the bind pose
      const rest = this._rawRest?.[s]; if (!rest || !this.bones[s + 'Shoulder']) return null; return { s, x: (i ? -1 : 1) * m0, d: new THREE.Vector3((i ? -1 : 1) * m0, 0, 0).applyQuaternion(rest.clone().invert()) };
    }));
    for (const e of S) {
      if (!e) continue; const i = R.index.get(e.s + 'Shoulder') * 4, j = R.index.get(e.s + 'UpperArm') * 4, q = out.q; const qs = A.Q.set(q[i], q[i + 1], q[i + 2], q[i + 3]), qa = A.PQ.set(q[j], q[j + 1], q[j + 2], q[j + 3]);
      const d = A.a.set(e.x, 0, 0).applyQuaternion(qa).applyQuaternion(qs), r = A.Rw.setFromUnitVectors(e.d, d); r.slerp(_qI, 1 - k); const n = A.nq.copy(r).multiply(qs); qa.premultiply(qs).premultiply(A.t4.copy(n).invert());
      q[i] = n.x; q[i + 1] = n.y; q[i + 2] = n.z; q[i + 3] = n.w; q[j] = qa.x; q[j + 1] = qa.y; q[j + 2] = qa.z; q[j + 3] = qa.w;
    }
  }

  /** Arms hang closer to (or, positive armOut, further from) the body: rotate the upper arms in the frontal plane. */
  _armHang(pose, a, moving = false) {
    const ar = this.cfg.armRoll, r = Array.isArray(ar) ? ar[moving ? 1 : 0] : ar; // turn the elbow's bend plane forwards (a rig's arm twist can differ from the mocap actor's)
    if (r) { this._rotBone(pose, 'leftUpperArm', r, 0, 0, false); this._rotBone(pose, 'rightUpperArm', r, 0, 0, false); }
    if (!a) return;
    this._rotBone(pose, 'leftUpperArm', 0, 0, -a); this._rotBone(pose, 'rightUpperArm', 0, 0, a);
  }

  /** Centre of the head mesh (vertices skinned to the head) relative to the head joint, in rest model units. */
  _measureHeadCenter() {
    const hb = this.vrm.humanoid.getRawBoneNode('head'); if (!hb) return null;
    const box = new THREE.Box3(), v = new THREE.Vector3();
    this.vrm.scene.traverse((m) => {
      if (!m.isSkinnedMesh) return; const hi = m.skeleton.bones.indexOf(hb); if (hi < 0) return;
      const g = m.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, n = g.attributes.position.count;
      for (let i = 0; i < n; i += 2) {
        let w = 0; for (let c = 0; c < 4; c++) if (si.getComponent(i, c) === hi) w += sw.getComponent(i, c);
        if (w > 0.9) { m.getVertexPosition(i, v); m.localToWorld(v); box.expandByPoint(v); }
      }
    });
    if (box.isEmpty()) return null;
    const c = box.getCenter(new THREE.Vector3()).sub(hb.getWorldPosition(v));
    c.applyQuaternion(this.vrm.scene.getWorldQuaternion(new THREE.Quaternion()).invert()).divideScalar(this.scale);
    return c;
  }

  /**
   * Posture leveling from real joint positions (root frame), not bone angles: rigs are often built with a curved spine,
   * so "zero rotation" can still mean leaning back with the head poking forward. A person stacks the upper chest over
   * the hips (a small lean into a walk, ~15° into a run) and carries the head's centre over the base of the neck,
   * with the eyes level.
   */
  _levelHead(out, cfgL, sp, sitW) {
    const R = this.rig, rest = this.rest, m0 = this.isVRM0 ? -1 : 1;
    const k = 1 - Math.min(1, sitW); if (k <= 0) return;
    const walk = Math.min(1, sp / 1.4), run = Math.min(1, Math.max(0, sp - 1.8) / 2.5);
    const q = (b) => { const i = R.index.get(b); if (i === undefined || !R.present[i]) return null; const j = i * 4; return _qL2.set(out.q[j], out.q[j + 1], out.q[j + 2], out.q[j + 3]); };
    // compose hips → neck joint; returns forward/up of the neck joint relative to the hips and leaves Q = parent of neck
    const Q = _qL1, P = _vL;
    const toNeck = () => {
      Q.identity(); P.set(0, 0, 0); const qh = q('hips'); if (qh) Q.multiply(qh);
      for (const b of ['spine', 'chest', 'upperChest']) { if (!rest[b]) continue; const qb = q(b); if (!qb) continue; P.add(_vL2.copy(rest[b]).applyQuaternion(Q)); Q.multiply(qb); }
      P.add(_vL2.copy(rest.neck).applyQuaternion(Q));
    };
    // 1) torso: geometric lean of hips → neck base
    toNeck();
    const torsoT = (cfgL.torso ?? 0.03) + walk * 0.05 + run * (cfgL.runTorso ?? 0.2);
    const tp = Math.atan2(P.z * m0, P.y);
    const dc = clamp(torsoT - tp, -0.7, 0.3) * k;
    this._rotBone(out, 'spine', dc * 0.4, 0, 0); this._rotBone(out, 'chest', dc * 0.35, 0, 0); this._rotBone(out, 'upperChest', dc * 0.25, 0, 0);
    // 2) head: neck angle places the head's centre, head angle keeps the eyes level
    toNeck(); const neckY = P.y, neckF = P.z * m0;
    const qn = q('neck'); if (!qn) return; Q.multiply(qn);
    const N = _vL3.copy(rest.head).applyQuaternion(Q); const qhd = q('head'); if (!qhd) return; Q.multiply(qhd);
    _vL2.set(0, 1, 0).applyQuaternion(Q); const hp = Math.atan2(_vL2.z * m0, _vL2.y);
    const headT = (cfgL.head ?? 0.05) + run * (cfgL.runHead ?? 0.1);
    const dhW = clamp(headT - hp, -0.6, 0.5); // wanted change of the head's world pitch
    // head-centre offset once the head is at its target pitch (rotation about x by dhW in the forward/up plane)
    const hc = this.headCenter || _vL2.set(0, 0.1 / this.scale, 0);
    _vL2.copy(hc).applyQuaternion(Q); const cy = _vL2.y, cf = _vL2.z * m0;
    const cyT = cy * Math.cos(dhW) - cf * Math.sin(dhW), cfT = cy * Math.sin(dhW) + cf * Math.cos(dhW);
    // where the head centre should sit: over the neck base, following the torso's lean line
    const rise = N.y + cyT;
    const fT = Math.tan(torsoT) * rise + (cfgL.headFwd ?? 0) * this.cfg.height / this.scale;
    const nf = N.z * m0, L = Math.hypot(N.y, nf) || 1e-4, p0 = Math.atan2(nf, N.y);
    const dn = clamp(Math.asin(clamp((fT - cfT) / L, -0.95, 0.95)) - p0, -0.7, 0.35) * k;
    const dh = clamp(dhW - dn, -0.7, 0.5) * k;
    this._levelDbg = [tp, torsoT, dc, dn, dh, (neckF + nf + cf) * this.scale, fT * this.scale];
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
    const Q = _ik.Q.identity(), P = _ik.P.copy(this.bones.hips.position); // (last frame's pelvis: only matters for world targets)
    Q.multiply(q('hips'));
    const hipsP = _ik.HP.copy(P), hipsQ = _ik.HQ.copy(Q);
    if (spec.shoulder !== undefined && this.bones[side + 'Shoulder']) { // relaxed, slightly dropped shoulder (no shrug)
      const i = R.index.get(side + 'Shoulder'), j = i * 4; this._e.set(0, 0, -sg * spec.shoulder, 'XYZ'); _ik.c.setFromEuler(this._e);
      _ik.h.set(out.q[j], out.q[j + 1], out.q[j + 2], out.q[j + 3]).slerp(_ik.c, w); out.q[j] = _ik.h.x; out.q[j + 1] = _ik.h.y; out.q[j + 2] = _ik.h.z; out.q[j + 3] = _ik.h.w;
    }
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
    let T;
    if (spec.world) { // a point in the world (e.g. a laptop keyboard), if the scene provided one
      const wt = this.ikTargets?.[spec.world]; if (!wt) return;
      T = this.vrm.scene.worldToLocal(_ik.T.copy(wt));
      if (spec.bob) T.y += Math.max(0, Math.sin(this.poseT * spec.bob[1] + spec.bob[2])) * spec.bob[0] / this.scale; // tapping keys
    } else if (spec.waist && this.waist) { // palm flat on the side of the waist, measured from the mesh
      const Wm = this.waist, rest = this.rest;
      const palm = this.rest[side + 'MiddleProximal'] ? this.rest[side + 'MiddleProximal'].length() : 0.05 * this.cfg.height / this.scale;
      const ht = palm * 0.32; // half the hand's thickness
      const o = spec.waist; // [forward along the side (× half depth), up (× torso)]
      _ik.cw.set(sg * Wm.rx, Wm.y - rest.hips.y + o[1] * Wm.torso, Wm.cz - rest.hips.z + o[0] * (Wm.zf - Wm.zb) * 0.5);
      _ik.F.set(spec.F[0] * sg, spec.F[1], spec.F[2]).normalize();
      _ik.N.set(-sg, 0, (spec.N || 0)).normalize(); // palm faces the body
      T = _ik.T.copy(_ik.cw).addScaledVector(_ik.F, -palm * (spec.reach ?? 0.55)).addScaledVector(_ik.N, -ht).applyQuaternion(hipsQ).add(hipsP);
      _ik.F.applyQuaternion(hipsQ); _ik.N.applyQuaternion(hipsQ);
    } else if (spec.onArm && this._armSol?.[spec.onArm.side]) { // hand wrapped round the other arm (upper arm, or forearm with seg: 'lower')
      const o = spec.onArm, A = this._armSol[o.side], lower = o.seg === 'lower';
      const palm = this.rest[side + 'MiddleProximal'] ? this.rest[side + 'MiddleProximal'].length() : 0.05 * this.cfg.height / this.scale;
      const a0 = lower ? A.E : A.S, a1 = lower ? A.W : A.E;
      const ax = _ik.cw.subVectors(a1, a0); const Lu = ax.length(); ax.normalize();
      const base = _ik.t.copy(a0).addScaledVector(ax, Lu * o.t);
      // which way the contact faces: forward and outward (chest frame), square to the arm
      const n = _ik.N.set(o.n[0] * (o.side === 'left' ? 1 : -1), o.n[1], o.n[2]).applyQuaternion(chestQ); n.addScaledVector(ax, -n.dot(ax)).normalize();
      const R0 = (lower ? (this.armR?.lower ?? 0.035) : (this.armR?.upper ?? 0.045)) * (o.r ?? 1);
      // fingers: round the arm (across it, towards its back), palm against it
      _ik.F.crossVectors(ax, n).multiplyScalar(o.side === 'left' ? -1 : 1); _ik.F.addScaledVector(n, -(o.wrap ?? 0.35)).normalize();
      T = _ik.T.copy(base).addScaledVector(n, R0 + palm * 0.32).addScaledVector(_ik.F, -palm * (o.reach ?? 0.6));
      if (o.lift) { const L = o.lift(this.poseT); if (L) T.addScaledVector(n, L / this.scale); } // hand raised off the arm (e.g. winding up a slap)
      n.negate(); // palm normal points into the arm
    } else if (spec.aim) { // towards the look target, at most `aim` of the arm's reach away
      const reach = rest[side + 'LowerArm'].length() + rest[side + 'Hand'].length(), D = _ik.cw; const eye = this.lookTarget; if (eye) { D.copy(eye.isObject3D ? eye.getWorldPosition(_v1) : eye); this.vrm.scene.worldToLocal(D).sub(S); } else D.set(0, 0, 1).applyQuaternion(hipsQ);
      const l = D.length() || 1; D.divideScalar(l); if (D.z < 0.15) { D.z = 0.15; D.normalize(); } T = _ik.T.copy(S).addScaledVector(D, Math.min(l, reach * spec.aim)); _ik.F.copy(D); _ik.N.set(0, -1, 0).addScaledVector(D, D.y).normalize(); _ik.Fm = 0;
    } else if (spec.onLeg && this.bodyMap?.legs?.[side]) { // palm resting on top of its own thigh or knee, wherever the leg is
      const o = spec.onLeg, S0 = this.bodyMap.legs[side], hip = this.bodyMap.rest0[side + 'UpperLeg'], Lt = -rest[side + 'LowerLeg'].y, a = sg * (o.out ?? 0.1), y0 = hip.y - Lt * o.t;
      const fy = (y0 - S0.y0) / S0.h, r = S0.radius(fy, a), i = clamp(Math.round(fy), 0, S0.cx.length - 1), palm = rest[side + 'MiddleProximal']?.length() || 0.05 * this.cfg.height / this.scale;
      const TQ = _ik.TQ.copy(hipsQ).multiply(q(side + 'UpperLeg')), TP = _ik.cw.copy(rest[side + 'UpperLeg']).applyQuaternion(hipsQ).add(hipsP);
      const th = o.over ?? 0, c = Math.cos(th), s = Math.sin(th); // 0: flat on the thigh … 1.5: on the front of the shin, round the kneecap in between
      _ik.N.set(Math.sin(a) * c, -s, Math.cos(a) * c); _ik.F.set(-sg * (o.turn ?? 0.12), -c, -s); T = _ik.T.set(S0.cx[i] - hip.x, y0 - hip.y, S0.cz[i] - hip.z).addScaledVector(_ik.N, r).applyQuaternion(TQ).add(TP);
      _ik.N.applyQuaternion(TQ); _ik.F.applyQuaternion(TQ); _ik.F.addScaledVector(_ik.N, -_ik.F.dot(_ik.N)).normalize(); T.addScaledVector(_ik.N, this.bodyMap.rHand).addScaledVector(_ik.F, -palm * (o.reach ?? 0.55)); _ik.N.negate(); _ik.Fm = 0;
    } else {
      const a = spec.at; T = _ik.T.set(a[0] * halfW, a[1] * torso, a[2] * depth).applyQuaternion(chestQ).add(chestP);
      if (spec.F) { _ik.F.set(spec.F[0] * sg, spec.F[1], spec.F[2]).applyQuaternion(chestQ).normalize(); _ik.N.set(spec.N[0] * sg, spec.N[1], spec.N[2]).applyQuaternion(chestQ).normalize(); }
      if (spec.F && spec.Fmix) _ik.Fm = spec.Fmix; else _ik.Fm = 0;
    }
    if (spec.world && spec.F) { _ik.F.set(spec.F[0] * sg, spec.F[1], spec.F[2]).applyQuaternion(hipsQ).normalize(); _ik.N.set(spec.N[0] * sg, spec.N[1], spec.N[2]).applyQuaternion(hipsQ).normalize(); _ik.Fm = 0; }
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
    if (spec.twist) { this._e.set(spec.twist * sg, 0, 0, 'XYZ'); qla.multiply(_ik.h.setFromEuler(this._e)); } // turn the forearm about its own axis (e.g. watch face up)
    put(ua, qua); put(la, qla);
    const sol = (this._armSol ||= { left: { S: new THREE.Vector3(), E: new THREE.Vector3(), W: new THREE.Vector3() }, right: { S: new THREE.Vector3(), E: new THREE.Vector3(), W: new THREE.Vector3() } })[side];
    sol.S.copy(S); sol.E.copy(E); sol.W.copy(Hd);
    if (spec.F || spec.onArm || spec.onLeg || spec.aim) { // hand orientation from a finger direction and a palm normal (T-pose: fingers ±X, palm -Y)
      if (_ik.Fm && !spec.waist && !spec.onArm && !spec.onLeg && !spec.aim) _ik.F.lerp(f, _ik.Fm).normalize(); // keep the wrist from kinking: fingers partly follow the forearm
      const X = _ik.x.copy(_ik.F).multiplyScalar(sg), Y = _ik.y.copy(_ik.N).negate(); Y.addScaledVector(_ik.F, -Y.dot(_ik.F)).normalize();
      const Z = _ik.z.crossVectors(X, Y); _ik.m.makeBasis(X, Y, Z);
      put(hd, _ik.a.copy(Rla).invert().multiply(_ik.h.setFromRotationMatrix(_ik.m)));
    } else if (spec.curl) { // bend the hand from the forearm line towards a body direction (e.g. wrapped round the opposite arm)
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
    const mv = this.mover, G = mv ? this._travel(dt) : null;
    const want = mv ? G.sp : Math.max(this.speed, Math.min(0.9 * k, Math.abs(this.turnRate) * 0.12 * k));
    this.animSpeed = damp(this.animSpeed, want, 9, dt);
    const sp = this.animSpeed;
    const ss = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
    const ja = this.cfg.jogAt ?? 2.2, wMove = ss(0.06 * k, 0.6 * k, sp), wJog = ss(ja * k, (ja + 0.8) * k, sp), wSprint = ss(4.3 * k, 5.4 * k, sp);
    this.airW = damp(this.airW, this.grounded ? 0 : 1, this.grounded ? 14 : 7, dt);
    const air = this.airW;
    const W = wMove * (1 - air);
    this.walkW = W; this.runW = wJog * W;
    const moving = [[A.walk, wMove * (1 - wJog), this.cfg.walkStride ?? 1.4], [A.jog, wMove * wJog * (1 - wSprint), 1.0], [A.sprint, wMove * wJog * wSprint, 1.0]];
    // shared phase so the feet stay in step while blending between gaits
    let cps = 0, wsum = 0;
    if (!mv) for (const [name, w, mult] of moving) {
      if (w <= 0) continue; const c = R.clip(name);
      cps += w * sp / Math.max(0.1, c.speed * this.legLen * c.dur * mult); wsum += w;
    }
    const prevPhase = this.phase;
    if (wsum > 0) this.phase = (this.phase + (cps / wsum) * dt) % 1;
    if (!mv && this.grounded && this.speed > 0.4 && wsum > 0) {
      const a0 = prevPhase, a1 = this.phase;
      const crossed = (x) => (a1 >= a0 ? a0 < x && a1 >= x : a0 < x || a1 >= x);
      if (crossed(0.02) || crossed(0.52)) this.onFootstep?.(this, this.speed);
    }

    // idle (+ talking / fidgets)
    const base = P.base;
    R.sample(A.idle, mv ? 0 : t, base);
    if (mv) { mv.update(dt, G); mv.write(base); this._tuck(base, this.cfg.tuck); P.live.copy(base); }
    else { this._armHang(base, this.cfg.armHang); this._kneeEase(base, this.cfg.kneeEase?.[0]); }
    if (!mv && this.cfg.idleLegs) { // stand square: the mocap idle has one foot forward (reads as a boxing stance)
      const R2 = this.rig;
      for (const b of ['leftUpperLeg', 'rightUpperLeg', 'leftLowerLeg', 'rightLowerLeg', 'leftFoot', 'rightFoot']) {
        const i = R2.index.get(b); if (i === undefined) continue; const j = i * 4;
        _ac.t4.set(base.q[j], base.q[j + 1], base.q[j + 2], base.q[j + 3]).slerp(_qI, this.cfg.idleLegs);
        base.q[j] = _ac.t4.x; base.q[j + 1] = _ac.t4.y; base.q[j + 2] = _ac.t4.z; base.q[j + 3] = _ac.t4.w;
      }
    }
    if (!mv && this.cfg.stance) { // feet about hip-width apart when standing
      this._rotBone(base, 'leftUpperLeg', 0, 0, -this.cfg.stance); this._rotBone(base, 'rightUpperLeg', 0, 0, this.cfg.stance);
      this._rotBone(base, 'leftFoot', 0, 0, this.cfg.stance); this._rotBone(base, 'rightFoot', 0, 0, -this.cfg.stance);
    }
    const ac = this.acting, quiet = ac && !this.fidgetsOn && !this.noLife; this._hold = 0; // (in a scene: only small things, and not straight after speaking)
    const canFidget = (this.fidgetsOn || quiet) && !this.pose && !this.action && (mv ? G.sp < 0.05 * k && Math.abs(G.w) < 0.2 : this.speed < 0.05) && this.grounded && !this.talking && (ac || A.fidgets.length);
    this.idleTime = canFidget ? this.idleTime + dt : 0;
    if (this.fidget) {
      this.fidget.t += dt;
      if (!canFidget || this.fidget.t > this.fidget.dur - 0.35) { this.fidget.out = true; }
      this.fidgetW = damp(this.fidgetW, this.fidget.out ? 0 : 1, this.fidget.out ? 5 : 4, dt);
      if (this.fidget.out && this.fidgetW < 0.02) { this.fidget = null; this.fidgetW = 0; this.idleTime = 0; const wt = ac?.s.wait || [7, 15]; this.nextFidget = wt[0] + Math.random() * (wt[1] - wt[0]); }
    } else if (canFidget && this.idleTime > this.nextFidget) {
      const all = ac ? (quiet ? ac.s.quiet : ac.s.idles.concat(A.fidgets)).map((f) => (typeof f === 'string' ? { clip: f } : f)).filter((f) => R.has(f.clip)) : A.fidgets, used = (this._used ||= []), open = all.filter((f) => !f.when || f.when(this)), list = open.filter((f) => !used.includes(f.name || f.clip + (f.proc ? 'p' : '')));
      const f = (list.length ? list : open)[Math.floor(Math.random() * (list.length || open.length))]; if (f) { used.push(f.name || f.clip + (f.proc ? 'p' : '')); if (used.length > Math.max(1, Math.floor(open.length * 0.6))) used.shift(); }
      if (f) this.fidget = { ...f, t: 0, out: false, dur: f.dur || (R.clip(f.clip).dur - (f.start || 0)) / (f.rate || 1) };
      else this.idleTime = 0;
    }
    if (this.fidget && this.fidgetW > 0.001) {
      const f = this.fidget;
      if (f.pose) this._samplePose(f.pose, f.t, P.a); else { R.sample(f.clip, f.t * (f.rate || 1) + (f.start || 0), P.a, f.loop ?? !ac); if (f.proc) this._applyProc(f.proc(f.t), P.a, 1); this._touch('f' + f.clip, R.clip(f.clip), f.t * (f.rate || 1) + (f.start || 0), P.a); }
      const u = this.fidgetW * (f.weight ?? 1); this._layer(base, P.a, u * u * (3 - 2 * u), f.pose ? 'up' : f.legs || this._legsMode(R.clip(f.clip)));
    }
    // talking: the talk clip is re-entered at a random point every few seconds (cross-faded), with varying energy
    // and the odd nod, so a long conversation never shows the same loop twice in a row
    if (ac) ac.update(dt); const talkOn = !ac && this.talking && !this.pose && A.talk;
    if (talkOn) {
      const ts = this.talkSeg || (this.talkSeg = { off: Math.random() * 20, prev: 0, t0: t, dur: 3, w: 0.8, fade: 1, clip: A.talk, prevClip: A.talk });
      if (t - ts.t0 > ts.dur) {
        // segments alternate between gesturing, a calm beat with the hands down, and the odd head-shake — picked at
        // random but never the same kind twice running, so a long scene doesn't read as one loop
        const pool = [A.talk, A.talk, A.idle, 'Idle_No_Loop'].filter((c) => c && c !== ts.clip);
        ts.prevClip = ts.clip; ts.clip = pool[Math.floor(Math.random() * pool.length)];
        ts.prev = ts.off; ts.off = Math.random() * 20; ts.t0 = t; ts.dur = 2.2 + Math.random() * 3.2; ts.w = ts.clip === A.talk ? 0.5 + Math.random() * 0.45 : 0.45 + Math.random() * 0.25; ts.fade = 0;
        if (Math.random() < 0.3 && !this.action) this.playAction('nod', 0.8);
      }
      ts.fade = Math.min(1, ts.fade + dt / 0.7);
    }
    this.talkW = damp(this.talkW, talkOn ? this.talkSeg.w : 0, 3, dt);
    if (this.talkW > 0.01) {
      const ts = this.talkSeg; R.sample(ts?.clip || A.talk, t + (ts ? ts.off : 0), P.a);
      // upper body only: the legs keep the relaxed standing stance
      if (ts && ts.fade < 1) { R.sample(ts.prevClip || A.talk, t + ts.prev, P.t); blendPose(P.t, P.a, ts.fade * ts.fade * (3 - 2 * ts.fade)); blendPose(base, P.t, this.talkW, this.upperMask, false); }
      else blendPose(base, P.a, this.talkW, this.upperMask, false);
    }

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
          const opts = def.vary.length > 1 ? def.vary.filter((v) => v !== this._lastVar) : def.vary; // (a pose with a single variation may repeat it)
          let r = Math.random() * opts.reduce((a, v) => a + (v.w || 1), 0), v = opts[0];
          for (const o of opts) { r -= o.w || 1; if (r <= 0) { v = o; break; } }
          this._lastVar = v; this.poseVar = { ...v, t: 0, dur: v.dur || R.clip(v.clip).dur };
        }
        if (this.poseVar) {
          const v = this.poseVar; v.t += dt;
          const out = v.t > v.dur; this.poseVarW = damp(this.poseVarW, out ? 0 : 1, 4, dt);
          R.sample(v.clip, v.t * (v.rate || 1) + (v.start || 0), P.b, v.loop !== false);
          if (v.proc) this._applyProc(v.proc(v.t), P.b, 1);
          blendPose(P.a, P.b, this.poseVarW, def.keepArms ? (v.upper ? this.upperNoArmsMask : this.keepArmsMask) : v.upper ? this.upperMask : null, !v.upper);
          if (out && this.poseVarW < 0.02) { const g = def.gap || [7, 16]; this.poseVar = null; this.poseVarW = 0; this.poseVarNext = g[0] + Math.random() * (g[1] - g[0]); }
        }
      }
      if (def.sit) sitW += w;
      this._layer(base, P.a, w, def.legs);
    };
    layerPose(this.prevPose, this.prevPoseT, this.prevPoseW * (1 - W));
    layerPose(this.pose, this.poseT, this.poseW * (1 - W * 0.9)); this.sitting = sitW > 0.5;
    if (ac) for (const g of [ac.old, ac.cur]) if (g && g.w > 0.003) { // hands that speak: over the stance, or with whatever the pose leaves free
      const pd = this.pose && this._poseDef(this.pose), free = !pd || this.poseW < 0.05 ? this.upperMask : pd.free ? this.freeMask[pd.free] || this.upperMask : this.torsoMask, u = g.w * (free === this.torsoMask ? 0.55 : 1) * (1 - 0.75 * W);
      R.sample(g.clip, g.t, P.t, false); blendPose(base, P.t, u, free, false);
    }

    // walk / jog / sprint
    if (W > 0.001 && !this.mover) {
      const mv = P.b; let first = true, acc = 0;
      for (const [name, w] of moving) {
        if (w <= 0.001) continue; const c = R.clip(name);
        R.sample(name, ((this.phase + c.lfoot) % 1) * c.dur, P.c);
        this._armHang(P.c, this.cfg.armHang, true); this._kneeEase(P.c, this.cfg.kneeEase?.[1]);
        if (this.cfg.runTwist !== undefined && name !== A.walk) this._calmTorso(P.c, this.cfg.runTwist);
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
      const def = this.action === '__tail' ? this._tail : ACTIONS[this.action] || this._clipDef(this.action, true), d = this.actionDur;
      if (!def || this.actionT > d) this.action = null;
      else {
        const env = (def.fadeIn === 0 ? 1 : Math.min(1, this.actionT / (def.fadeIn ?? 0.08))) * Math.min(1, (d - this.actionT) / (def.fadeOut ?? 0.18));
        const ct = (def.start || 0) + this.actionT * (def.rate || (R.clip(def.clip).dur - (def.start || 0)) / d);
        R.sample(def.clip, ct, P.a, false);
        if (def.from !== undefined && this.actionT < 0.35) { const u = this.actionT / 0.35; R.sample(def.clip, def.from + this.actionT * (1 - u * 0.5), P.t, false); blendPose(P.a, P.t, 1 - u * u * (3 - 2 * u)); } // out of the exact moment it was in
        if (this.action === '__tail' && this.actionT < 0.4) { const u = 1 - clamp(this.actionT / 0.4, 0, 1), v = u * u * (3 - 2 * u); for (const side of SIDES) { const h = def.hands?.[side]; if (h && typeof HAND_SHAPES[h] !== 'function') this._handShape(P.a, side, HAND_SHAPES[h], v); if (def.palm?.[side]) this._facePalm(P.a, side, def.palm[side], v); } }
        const upper = def.upper || W > 0.3 || def.legs === 'up', aw = env * env * (3 - 2 * env) * (def.weight ?? 1) * (def.legs === false && W > 0.3 ? 0 : 1);
        if (upper) blendPose(base, P.a, aw, this.upperMask, false); else this._layer(base, P.a, aw, def.legs);
      }
    }

    // ---------- additive procedural layer ----------
    // lean into turns and accelerate/brake with the upper body
    let shX = 0, shZ = 0;
    if (mv) { // the whole body tips about its feet: into a bend, into a start, back against a stop
      const lc = this.cfg.lean ?? 1; this.lean = damp(this.lean, clamp(Math.atan(G.w * G.sp / 9.8) * 0.42, -0.24, 0.24) * (1 - air) * lc, 7, dt); this.pitchLean = damp(this.pitchLean, clamp(Math.atan(G.af / 9.8) * (G.af > 0 ? 0.3 : 0.12), -0.06, 0.16) * (1 - air) * lc, 8, dt);
      this._rotBone(base, 'hips', this.pitchLean, 0, -this.lean); this._rotBone(base, 'spine', -this.pitchLean * 0.25, 0, this.lean * 0.3); shX = Math.sin(this.lean) * 0.85; shZ = Math.sin(this.pitchLean) * 0.85;
    } else {
      this.lean = damp(this.lean, clamp(this.turnRate * this.speed * 0.045, -0.32, 0.32) * (1 - air), 5, dt);
      this.pitchLean = damp(this.pitchLean, clamp(this.accel * 0.025, -0.15, 0.18) * W, 4, dt);
      this._rotBone(base, 'hips', this.pitchLean * 0.5, 0, -this.lean);
      this._rotBone(base, 'spine', this.pitchLean * 0.5, 0, this.lean * 0.35);
    }
    // talking head bob
    if (this.talking) { this.talkPhase += dt; const a = ac?.cur ? 0.5 : 1; this._rotBone(base, 'head', Math.sin(this.talkPhase * 5.3) * Math.sin(this.talkPhase * 1.3 + 1) * 0.045 * a, Math.sin(this.talkPhase * 2.1) * 0.04 * a, Math.sin(this.talkPhase * 1.17) * 0.025 * a, false); }
    if (this.cfg.upright && sitW < 0.99 && !mv) { // big-headed cartoon bodies: stand a little taller so the head mass sits over the hips
      const [ui, um] = Array.isArray(this.cfg.upright) ? this.cfg.upright : [this.cfg.upright, this.cfg.upright];
      const u = (ui + (um - ui) * Math.min(1, sp / 1.2)) * (1 - 0.4 * Math.min(1, Math.max(0, sp - 1.2) / 3)) * (1 - Math.min(1, sitW));
      this._rotBone(base, 'spine', -u * 0.45, 0, 0); this._rotBone(base, 'chest', -u * 0.35, 0, 0);
    }
    // keep the head carried over the shoulders the way a person does (no turtle neck): measure the chain's pitch and correct neck/head
    if (this.cfg.headLevel && !(mv && this.cfg.rawHead)) this._levelHead(base, this.cfg.headLevel, sp, sitW);
    // head look-at
    let yaw = 0, pitch = 0;
    const pl = this.pose && this.poseW > 0.3 && this._poseDef(this.pose).look, heed = ac?.heed, eye = pl ? this.vrm.humanoid.getRawBoneNode(pl) : this.lookTarget || (heed && heed !== this && heed.root?.visible ? heed.bones.head : null);
    if (eye) {
      const tp = eye.isObject3D ? eye.getWorldPosition(_v1) : _v1.copy(eye);
      this._lookObj.position.copy(tp);
      const hp = B.head.getWorldPosition(_v2);
      _v3.subVectors(tp, hp).applyQuaternion(_q1.copy(this.root.quaternion).invert());
      yaw = clamp(Math.atan2(_v3.x, _v3.z), -1.1, 1.1);
      pitch = clamp(-Math.atan2(_v3.y, Math.hypot(_v3.x, _v3.z)), -0.5, 0.6);
      if (Math.abs(Math.atan2(_v3.x, _v3.z)) > (this.lookTarget || pl ? 2.2 : 1.7)) { yaw = 0; pitch = 0; }
      if (pl) { pitch = clamp(pitch * 0.85, -0.4, 0.62); yaw *= 0.9; }
    } else {
      if (camera) { camera.getWorldPosition(_v1); this._lookObj.position.copy(_v1); }
      if (mv && G.sp > 0.3) yaw = clamp(Math.atan2(Math.sin(G.dir - G.yaw), Math.cos(G.dir - G.yaw)) * 0.6 + G.w * 0.09, -0.7, 0.7); // the eyes go first into a turn
    }
    this.headYaw = damp(this.headYaw, yaw, 5, dt); this.headPitch = damp(this.headPitch, pitch, 5, dt);
    const dip = ac ? ac.dip : 0, tilt = ac ? ac.tilt : 0;
    this._rotBone(base, 'neck', this.headPitch * 0.4 + dip * 0.4, this.headYaw * 0.4, tilt * 0.4);
    this._rotBone(base, 'head', this.headPitch * 0.6 + dip * 0.6, this.headYaw * 0.6, tilt * 0.6);

    const hr = this.rest.hips, H = this.hipsRestY;
    let hy = base.h[1];
    if (sitW > 0.001) { // seat the pelvis on the bench / log
      const target = (this.seatHeight + (this.cfg.seatOff ?? 0.075) * this.cfg.height) / this.legLen - 1;
      hy = lerp(hy, target, Math.min(1, sitW));
    }
    let hipsY = hr.y + hy * H;
    // feet planted: the pelvis height comes from the legs' own pose (lowest foot/toe/knee on the ground), not the
    // mocap actor's proportions, so short cartoon legs neither float, sink nor crouch
    const gw = (this.cfg.groundSnap && !mv ? 1 : 0) * (1 - air) * (1 - Math.min(1, sitW)) * (this.grounded ? 1 : 0);
    if (gw > 0.001) hipsY = lerp(hipsY, this._groundHipsY(base), gw);
    const m0 = this.isVRM0 ? -1 : 1; B.hips.position.set(hr.x + (base.h[0] + shX * m0) * H, hipsY, hr.z + (base.h[2] + shZ * m0) * H);
    if (mv) { // plant the feet
      const F = this.feet, act = this.action && this._legsOf(this.action === '__tail' ? '__tail' : null) || (this.action && this.action !== '__tail' && !(ACTIONS[this.action]?.upper) && !/up|plant/.test(this._actDefs?.[this.action]?.legs || '')), posed = (this.pose && this.poseW > 0.4 && this._legsOf(this.pose)) || (this.prevPose && this.prevPoseW > 0.6 && this._legsOf(this.prevPose)) || act;
      const g0 = Character.groundAt, r0 = this.root.position, on = g0 && this.root.parent?.isScene && Math.abs(g0(r0.x, r0.z, r0.y) - r0.y) < 0.12; const sp1 = Math.max(G.sp, 1e-3), ca = Math.cos(G.yaw), sa = Math.sin(G.yaw);
      const O = (this._fo ||= { dir: { x: 0, z: 1 }, contact: [1, 1], ground: null }); if (G.sp > 0.25) { O.dir.x = (ca * G.vx - sa * G.vz) / sp1; O.dir.z = (sa * G.vx + ca * G.vz) / sp1; } O.ground = on ? (this._gfn ||= (x, z) => Character.groundAt(x, z, this.root.position.y)) : null;
      O.contact[0] = posed ? 1 : mv.contact[0]; O.contact[1] = posed ? 1 : mv.contact[1]; O.byHeight = !!posed; O.hold = !posed && this._hold > 0.02; O.moving = G.sp > 0.12 * k; O.stride = mv.stride; O.until = posed ? null : mv.until; O.since = mv.since; O.bob = posed ? 0 : mv.bob; O.ahead = posed ? null : mv.ahead; O.lift = posed ? null : mv.lift; O.air = !this.grounded || air > 0.5; O.w = (1 - Math.min(1, sitW)) * (this.root.parent ? 1 : 0) * (this.noFeet ? 0 : 1);
      F.solve(base, B.hips.position, dt, O);
      for (const f of F.side) if (f.landed) { f.landed = false; if (this.grounded && G.sp > 0.35 * k) this.onFootstep?.(this, G.sp); }
    }
    // no arm through the body (or the table): measured trunk volumes push elbows/hands back out to the surface
    if (this.drive && this.cfg.shoulderRhythm !== 0) this._shoulderRhythm(base, this.cfg.shoulderRhythm);
    if (this.bodyMap?.ready) this.bodyMap.clear(base, B.hips.position, dt, this.handFloor != null ? (this.handFloor - this.root.position.y) / this.scale : null, this.cfg.thighClear ?? 1);

    // ---------- write bones ----------
    const q = base.q, names = Character.lib.bones;
    for (let i = 0; i < names.length; i++) {
      const n = B[names[i]]; if (!n) continue;
      n.quaternion.set(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]);
    }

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
    this.vrm.update(dt); this.drive?.();
    // a seat that belongs to this pose (e.g. Max's camp stool) is kept centred under the pelvis
    const sp2 = this.seatProp;
    if (sp2 && sitW > 0.5) {
      this.vrm.humanoid.getRawBoneNode('hips').getWorldPosition(_v1);
      const k = this._seatInit ? Math.min(1, dt * 3) : 1; this._seatInit = true;
      const sb = this.cfg.seatBack ?? 0.06, ry = this.root.rotation.y; _v1.x -= Math.sin(ry) * sb; _v1.z -= Math.cos(ry) * sb; // the backside is behind the hip joint
      sp2.position.x += (_v1.x - sp2.position.x) * k; sp2.position.z += (_v1.z - sp2.position.z) * k;
    }
    // a held prop (e.g. Max's roasting stick): sits in the hand and points at its target
    const hp = this.heldProp;
    if (hp) {
      hp.mesh.visible = this.root.visible && (!hp.when || hp.when(this));
      if (hp.mesh.visible && hp.grip) this._gripProp(hp);
      else if (hp.mesh.visible) {
        const hand = this.vrm.humanoid.getRawBoneNode(hp.bone || 'rightHand');
        hand.updateWorldMatrix(true, false);
        _v1.setFromMatrixPosition(hand.matrixWorld);
        hp.mesh.position.copy(_v1);
        hp.mesh.lookAt(hp.target);
        hp.fit?.(_v1.distanceTo(hp.target)); // e.g. a stick long enough to reach its target
      }
    }
  }

  /** A held stick/handle: the hand turns so the stick runs through its fist, the fingers close round it, and the
   *  stick sits in the palm (not at the wrist joint) pointing at its target. */
  _gripProp(hp) {
    const side = (hp.bone || 'rightHand').startsWith('left') ? 'left' : 'right', sg = side === 'left' ? 1 : -1;
    const hand = this.bones[side + 'Hand'], mp = this.bones[side + 'MiddleProximal'];
    if (!hand || !mp) return;
    hand.updateWorldMatrix(true, false);
    const Qw = hand.getWorldQuaternion(_gp.Q), H = hand.getWorldPosition(_gp.H);
    const D = _gp.D.subVectors(hp.target, H).normalize();
    // the fist's tunnel runs from the little finger out past the thumb: T-pose +Z for both hands (thumbs forward)
    const T = _gp.T.set(0, 0, 1).applyQuaternion(Qw);
    _gp.R.setFromUnitVectors(T, D);
    const ang = 2 * Math.acos(Math.min(1, Math.abs(_gp.R.w))), lim = hp.turn ?? 1.9;
    if (ang > lim) _gp.R.slerp(_qI, 1 - lim / ang); // the forearm can't twist without limit; keep the wrist believable
    const Qn = _gp.Qn.copy(_gp.R).multiply(Qw);
    hand.parent.getWorldQuaternion(_gp.P);
    hand.quaternion.copy(_gp.P.invert().multiply(Qn));
    // fingers wrapped round the shaft, thumb over them
    const shape = HAND_SHAPES.grip;
    for (const b in shape) { const bn = this.bones[side + b]; if (!bn) continue; const v = shape[b]; this._e.set(v[0], v[1] * sg, v[2] * sg, 'XYZ'); bn.quaternion.setFromEuler(this._e); }
    this.vrm.humanoid.update();
    hand.updateWorldMatrix(true, true);
    hand.getWorldPosition(H); hand.getWorldQuaternion(Qw);
    const pv = mp.getWorldPosition(_gp.M).sub(H), pl = pv.length();
    const N = _gp.N.set(0, -1, 0).applyQuaternion(Qw); // palm normal
    const G = _gp.G.copy(H).addScaledVector(pv, hp.along ?? 0.55).addScaledVector(N, pl * (hp.depth ?? 0.45));
    D.subVectors(hp.target, G).normalize();
    hp.mesh.position.copy(G).addScaledVector(D, -(hp.back ?? -0.05)); // a short butt end sticks out behind the fist
    hp.mesh.lookAt(hp.target);
    hp.fit?.(hp.mesh.position.distanceTo(hp.target));
  }

  /** World position of a humanoid bone (normalized rig). */
  boneWorld(name, out = new THREE.Vector3()) { return this.bones[name].getWorldPosition(out); }
}

const _ik = { TQ: new THREE.Quaternion(), HQ: new THREE.Quaternion(), q: new THREE.Quaternion(), Q: new THREE.Quaternion(), CQ: new THREE.Quaternion(), PQ: new THREE.Quaternion(), Rua: new THREE.Quaternion(), Rla: new THREE.Quaternion(), a: new THREE.Quaternion(), b: new THREE.Quaternion(), c: new THREE.Quaternion(), h: new THREE.Quaternion(), m: new THREE.Matrix4() };
for (const k of ['P', 'C', 't', 'S', 'T', 'pole', 'd', 'pp', 'E', 'u', 'Hd', 'f', 'x', 'y', 'z', 'HP', 'cw', 'F', 'N']) _ik[k] = new THREE.Vector3();
const _ac = {};
for (const k of ['Q', 'PQ', 'Rua', 'Rla', 'Rh', 'Rw', 'nq', 't4']) _ac[k] = new THREE.Quaternion();
for (const k of ['P', 't', 'S', 'E', 'H', 'Hc', 'F', 'l', 'u', 'to', 'a', 'b']) _ac[k] = new THREE.Vector3();
const _qL1 = new THREE.Quaternion(), _qL2 = new THREE.Quaternion(), _vL = new THREE.Vector3(), _vL2 = new THREE.Vector3(), _vL3 = new THREE.Vector3();
const _gp = { Q: new THREE.Quaternion(), R: new THREE.Quaternion(), Qn: new THREE.Quaternion(), P: new THREE.Quaternion(), H: new THREE.Vector3(), D: new THREE.Vector3(), T: new THREE.Vector3(), M: new THREE.Vector3(), N: new THREE.Vector3(), G: new THREE.Vector3() };
const _pl0 = new THREE.Quaternion(), _pl1 = new THREE.Quaternion(), _pl2 = new THREE.Quaternion();
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q1 = new THREE.Quaternion(), _qI = new THREE.Quaternion();

// ---------------------------------------------------------------------------------------------
// Pose library. `clip` is the motion-capture base (legs, weight shifts, breathing); `proc` overrides a few bones with
// hand-authored rotations (VRM1 frame, Euler XYZ) for story-specific gestures. Arms/legs/hands in `proc` replace the
// clip's rotation; spine/neck/head values are added on top of it. `vary` lists occasional variations during long holds.
// ---------------------------------------------------------------------------------------------
// hand shapes: curl is a negative Z turn for the left hand's fingers (they rest along +X, palm down);
// the thumb opens away from the index with a negative Y turn and closes across the palm with a positive one
const fingers = (p, i, d, spread = [0.06, 0, -0.06, -0.12], extra = [0, 0, 0.05, 0.12]) => {
  const o = {};
  ['Index', 'Middle', 'Ring', 'Little'].forEach((f, k) => {
    o[f + 'Proximal'] = [0, spread[k], -(p + extra[k])]; o[f + 'Intermediate'] = [0, 0, -(i + extra[k])]; o[f + 'Distal'] = [0, 0, -(d + extra[k] * 0.5)];
  });
  return o;
};
const KEYS = { ...fingers(0.36, 0.62, 0.32, [0.06, 0.02, -0.03, -0.08], [0, 0, 0, 0]), ThumbMetacarpal: [0.2, -0.1, 0], ThumbProximal: [0, 0, -0.15], ThumbDistal: [0, 0, -0.2] };
const HAND_SHAPES = {
  // on the hip: fingers together, wrapped round the back of the waist; thumb opened a little, resting forward
  hip: { ...fingers(0.3, 0.32, 0.18, [0.04, 0, -0.04, -0.08], [0, 0.03, 0.07, 0.12]), ThumbMetacarpal: [0, -0.45, 0], ThumbProximal: [0, 0, -0.08], ThumbDistal: [0, 0, -0.1] },
  // wrapped round the other arm
  wrap: { ...fingers(0.55, 0.7, 0.45, [0.02, 0, -0.03, -0.06], [0, 0.04, 0.08, 0.12]), ThumbMetacarpal: [0.35, 0.1, -0.15], ThumbProximal: [0, 0, -0.3], ThumbDistal: [0, 0, -0.3] },
  // flat-ish, tucked against the ribs under the other arm
  tuck: { ...fingers(0.3, 0.35, 0.2), ThumbMetacarpal: [0.25, -0.2, 0], ThumbProximal: [0, 0, -0.15], ThumbDistal: [0, 0, -0.15] },
  // closed round a stick or handle, thumb wrapped over the fingers
  grip: { ...fingers(1.1, 1.2, 0.8, [0.03, 0, -0.03, -0.06], [0, 0.04, 0.08, 0.12]), ThumbMetacarpal: [0.45, 0.3, -0.15], ThumbProximal: [0, 0, -0.32], ThumbDistal: [0, 0, -0.22] },
  // relaxed on a knee, the fingers following its curve
  drape: { ...fingers(0.32, 0.38, 0.22, [0.05, 0.01, -0.03, -0.07], [0, 0.02, 0.05, 0.09]), ThumbMetacarpal: [0.12, -0.22, 0], ThumbProximal: [0, 0, -0.1], ThumbDistal: [0, 0, -0.12] },
  // on a keyboard: curved fingers, each dropping onto its key in its own time
  keys: (t, side) => { const s = side === 'left' ? 0 : 7, o = KEYS; ['Index', 'Middle', 'Ring', 'Little'].forEach((f, i) => { const w = 7.3 + i * 1.37 + s * 0.21, k = Math.max(0, Math.sin(t * w + i * 2.1 + s) * Math.sin(t * 0.9 + i + s)) ** 3, lift = 0.1 * Math.sin(t * 1.7 + i + s); o[f + 'Proximal'][2] = -(0.36 + 0.26 * k - lift); o[f + 'Intermediate'][2] = -(0.62 - 0.12 * k); o[f + 'Distal'][2] = -0.32; }); return o; },
  // a loose fist
  fist: { ...fingers(1.05, 1.25, 0.8, [0.02, 0, -0.02, -0.04], [0, 0.03, 0.06, 0.1]), ThumbMetacarpal: [0.42, 0.28, -0.1], ThumbProximal: [0, 0, -0.4], ThumbDistal: [0, 0, -0.35] },
  // index finger out, the others folded in, thumb resting on them
  point: { ...fingers(1.05, 1.2, 0.75, [0, 0, -0.02, -0.05], [0, 0, 0.05, 0.1]), IndexProximal: [0, 0.02, -0.06], IndexIntermediate: [0, 0, -0.08], IndexDistal: [0, 0, -0.05], ThumbMetacarpal: [0.4, 0.22, -0.1], ThumbProximal: [0, 0, -0.35], ThumbDistal: [0, 0, -0.3] },
  // open, fingers apart (a wave, holding something off)
  spread: { ...fingers(0.05, 0.12, 0.08, [0.16, 0.04, -0.09, -0.22], [0, 0, 0.02, 0.04]), ThumbMetacarpal: [0.05, -0.42, 0], ThumbProximal: [0, 0, -0.05], ThumbDistal: [0, 0, -0.05] },
  // open, flat palm (a slap)
  flat: { ...fingers(0.08, 0.1, 0.05), ThumbMetacarpal: [0.15, -0.25, 0], ThumbProximal: [0, 0, -0.05], ThumbDistal: [0, 0, -0.05] },
  // fingers crossed behind the back: middle finger over the back of the index, ring and little curled, thumb on them
  crossed: { ...fingers(1.25, 1.35, 0.8, [0, 0, 0.05, 0.1], [0, 0, 0, 0]), IndexProximal: [0, 0.26, -0.25], IndexIntermediate: [0, 0, -0.1], IndexDistal: [0, 0, -0.05], MiddleProximal: [-0.4, -0.6, 0.14], MiddleIntermediate: [0, 0, -0.1], MiddleDistal: [0, 0, -0.06], ThumbMetacarpal: [0.55, 0.45, -0.2], ThumbProximal: [0, 0, -0.45], ThumbDistal: [0, 0, -0.35] },
};

// folded arms: forearms stacked across the chest, hands wrapped round the opposite upper arms
// The left (lower) forearm lies across the waist with its hand tucked flat against the ribs under the right arm; the
// right forearm rests on top of it and its hand wraps round the left biceps.
const CROSS_IK = {
  left: { at: [-0.5, -0.5, 0.95], elbow: [1.15, -0.62, 0.75], F: [-1, -0.05, -0.25], N: [0, 0.15, -1], shoulder: 0.05 },
  right: { onArm: { side: 'left', t: 0.5, n: [0.35, 0, 1], wrap: 0.3, reach: 0.55 }, elbow: [-1.15, -0.58, 1.05], shoulder: 0.05 },
};
// seated, holding a roasting stick out over the fire: fist in front of the knee, elbow out and resting low
const STICK_IK = { held: true, at: [-1.25, -0.72, 2.6], elbow: [-1.7, -0.8, -0.1], shoulder: 0.06 };
// seated, the free hand resting on top of the knee: palm down, fingers draped forward over the kneecap
const KNEE_IK = { at: [1.05, -0.86, 2.35], onLeg: { t: 0.93, out: 0.05, over: 0.62, turn: 0.1, reach: 0.5 }, elbow: [1.8, -0.75, -0.1], F: [0.1, -0.55, 1], N: [0, -1, 0.35], shoulder: 0.03 };
const HIPS_IK = {
  left: { waist: [0.3, 0.03], F: [-0.15, -0.68, -0.62], reach: 0.45, pole: [1, -0.1, -0.35], shoulder: 0.08 },
  right: { waist: [0.3, 0.03], F: [-0.15, -0.68, -0.62], reach: 0.45, pole: [-1, -0.1, -0.35], shoulder: 0.08 } };
const HIP_TOUCH = { left: { ...HIPS_IK.left, shoulder: undefined }, right: { ...HIPS_IK.right, shoulder: undefined } };
const POSES = {
  crossArms: { clip: 'Idle_FoldArms_Loop', ik: CROSS_IK, hands: { left: 'tuck', right: 'wrap' } },
  bored: { clip: 'Idle_FoldArms_Loop', ik: CROSS_IK, hands: { left: 'tuck', right: 'wrap' }, proc: () => ({ head: [0.1, 0.2, 0.08] }) },
  // hands on hips: palms on the sides of the waist (measured per body), fingers wrapping back and down, thumbs resting
  // forward, shoulders relaxed and elbows out to the side, so the upper arm stays well under 90 degrees from the body
  handsHips: { clip: 'Idle_Loop', hands: { left: 'hip', right: 'hip' }, ik: HIPS_IK },
  // one hand hidden behind the back (lower back, palm against it, fingers down) with its fingers crossed
  crossFingers: { clip: 'Idle_Loop', hands: { right: 'crossed' }, ik: { right: { at: [-0.25, -0.82, -1.6], elbow: [-1.35, -0.45, -0.9], F: [-0.1, -1, -0.15], N: [0, 0, 1], Fmix: 0.5, shoulder: 0.05 } }, proc: () => ({ head: [-0.05, 0.12, 0.05] }) },
  watch: { clip: 'Idle_Loop', look: 'leftHand', proc: () => ({ // looking at the left wrist
    leftUpperArm: [-0.55, -0.45, -1.0], leftLowerArm: [0.6, -2.0, 0], leftHand: [0, 0, 0.12], spine: [0.05, 0, 0], chest: [0.04, 0, 0] }) },
  // trying to tear the watch off: left arm held out in front, right hand gripping the watch on the left wrist, yanking
  pullWatch: { clip: 'Idle_Loop', look: 'leftHand', hands: { right: 'wrap', left: 'fist' },
    ik: { left: { at: [0.15, -0.3, 2.4], elbow: [1.4, -0.9, 0.5], hand: [0, 0, 0] },
      right: { onArm: { side: 'left', seg: 'lower', t: 0.88, n: [0, 1, 0.2], wrap: 0.35, reach: 0.5 }, elbow: [-1.4, -0.8, 0.4] } },
    proc: (t) => { const y = Math.max(0, Math.sin(t * 11)) * 0.08; return {
      spine: [0.12 + y, Math.sin(t * 7) * 0.08, 0], chest: [y * 0.5, 0, 0], head: [y, Math.sin(t * 5) * 0.05, 0] }; } },
  // the movie move: left arm out with the watch face up, right hand wound up high, then slapped down onto the dial
  // (lands at t ≈ 0.42 s and stays pressed)
  slapWatch: { clip: 'Idle_Loop', look: 'leftHand', hands: { right: 'flat', left: 'fist' },
    ik: { left: { at: [0.2, -0.32, 2.3], elbow: [1.4, -0.9, 0.4], hand: [0, 0, 0], twist: 1.5 },
      right: { onArm: { side: 'left', seg: 'lower', t: 0.8, r: 2.0, n: [0, 1, 0.15], wrap: -0.2, reach: 0.3,
        lift: (t) => (t < 0.3 ? 0.21 * Math.min(1, t / 0.22) : 0.21 * Math.max(0, 1 - (t - 0.3) / 0.12) ** 2) },
        elbow: [-1.5, -0.4, 0.4], w: (t) => Math.min(1, t / 0.15) } },
    proc: (t) => ({ spine: [0.1 + (t > 0.42 ? 0.06 : 0), 0, 0] }) },
  slam: { clip: 'Idle_Loop', proc: () => ({
    leftUpperArm: [-0.6, -0.5, -0.95], leftLowerArm: [0.6, -1.8, 0], rightUpperArm: [-1.1, 0.1, 0.45], rightLowerArm: [0, 1.0, 0], spine: [0.12, 0, 0], head: [0.22, 0, 0] }) },
  // shrinking back, knees giving, hands out in front to fend it off
  shock: { clip: 'cower', legs: 'own', hands: { left: 'spread', right: 'spread' } },
  // down low with the arms over the face while something flies past
  duck: { clip: 'duck2', legs: 'own' },
  // shrinking back from something frightening, hands up in front of the chest
  scared: { clip: 'scared1', legs: 'plant' },
  // "I'm in so much trouble": head-shake, all motion capture
  dismay: { clip: 'sad1', legs: 'plant' },
  // pointing at whatever the eyes are on (straight ahead if nothing): arm out from the shoulder, elbow soft, index finger out
  point: { clip: 'Idle_Loop', hands: { right: 'point' }, ik: { right: { aim: 0.93, pole: [-0.5, -1, -0.25], shoulder: -0.05, w: (t) => { const u = Math.min(1, t / 0.32); return u * u * (3 - 2 * u); } } }, proc: () => ({ spine: [0, 0.06, 0], chest: [0, 0.08, 0] }) },
  wave: { clip: 'wave1', legs: 'up', hands: { right: 'spread' }, palm: { right: { to: [0.1, 0.05, 1] } } },
  sit: { free: 'both', clip: 'Sitting_Idle_Loop', sit: true, vary: [{ clip: 'Sitting_Talking_Loop', dur: 5 }] },
  // squaring up to somebody: guard up, weight low
  fightReady: { clip: 'ready', legs: 'own', hands: { left: 'fist', right: 'fist' } },
  // typing: hands on the laptop keys (world targets set by the scene), head and shoulders still move
  type: { clip: 'Sitting_Idle_Loop', sit: true, keepArms: true, hands: { left: 'keys', right: 'keys' },
    ik: { left: { world: 'left', pole: [0.75, -1, -0.6], F: [-0.22, -0.16, 1], N: [0.08, -1, -0.1], shoulder: 0.02 }, right: { world: 'right', pole: [-0.75, -1, -0.6], F: [-0.22, -0.16, 1], N: [0.08, -1, -0.1], shoulder: 0.02 } },
    proc: (t) => ({ spine: [0.1, 0, 0], head: [0.2, Math.sin(t * 0.6) * 0.08, 0] }),
    vary: [{ clip: 'Sitting_Idle_Loop', dur: 4 }, { clip: 'Sitting_Talking_Loop', dur: 4.5 }] },
  // Grandpa Max at the campfire: sitting on a camp stool roasting sausages on a stick, all motion capture.
  cook: { free: 'left', clip: 'Sitting_Idle_Loop', sit: true, keepArms: true, gap: [3, 7], hands: { left: 'drape' }, ik: { right: STICK_IK, left: KNEE_IK }, vary: [
    { clip: 'Sitting_Talking_Loop', dur: 5.5, w: 2 },                                     // chats / hums to himself
    { clip: 'Sitting_Idle_Loop', dur: 5, w: 2, proc: (t) => { const k = Math.sin(Math.min(1, t / 5) * Math.PI); // leans in to check the sausages
      return { spine: [0.22 * k, 0, 0], chest: [0.1 * k, 0, 0], head: [0.18 * k, 0, 0] }; } },
    { clip: 'Yes', upper: true, start: 0.3, dur: 2.2, w: 1 },                              // satisfied nod
    { clip: 'Sitting_Idle_Loop', dur: 4, w: 1.2, proc: (t) => ({ neck: [0, Math.sin(t * 1.1) * 0.3, 0], head: [-0.05, Math.sin(t * 1.1) * 0.35, 0] }) }, // looks around the camp
  ] },
  // seated, mid-conversation
  campTalk: { free: 'left', clip: 'Sitting_Talking_Loop', sit: true, keepArms: true, hands: { left: 'drape' }, ik: { right: STICK_IK, left: KNEE_IK }, gap: [2, 5], vary: [{ clip: 'Sitting_Idle_Loop', dur: 2.5 }, { clip: 'Sitting_Talking_Loop', start: 3.1, dur: 3.5 }] },
  hero: { clip: 'Spell_Simple_Idle_Loop' },
  // drawing fire in: both arms out towards the flames, palms open, leaning back against the pull, trembling
  absorb: { clip: 'Idle_Loop', hands: { left: 'spread', right: 'spread' }, palm: { left: { to: [-0.12, -0.12, 1], f: [0.12, 1, 0.3] }, right: { to: [-0.12, -0.12, 1], f: [0.12, 1, 0.3] } }, proc: (t) => { const q = Math.sin(t * 31) * 0.025 + Math.sin(t * 17) * 0.02; return {
    spine: [-0.1 + q, 0, 0], chest: [-0.06, 0, 0], head: [0.12, 0, 0],
    rightUpperArm: [-0.1 + q, 1.2, 0.3], rightLowerArm: [0, 0.25, 0], rightHand: [0, 0, -0.95],
    leftUpperArm: [-0.1 - q, -1.2, -0.3], leftLowerArm: [0, -0.25, 0], leftHand: [0, 0, 0.95],
    leftUpperLeg: [-0.15, 0, 0.05], rightUpperLeg: [0.1, 0, -0.05], rightLowerLeg: [0.2, 0, 0] }; } },
  kneel: { clip: 'Fixing_Kneeling', rate: 0.6 },
  // riding a mutant's back: crouched low for balance, one arm out
  ride: { clip: 'Crouch_Idle_Loop', proc: (t) => ({ spine: [0.15, Math.sin(t * 0.8) * 0.1, 0], head: [-0.25, 0, 0] }) },
};

// One-shot actions (duration is given by playAction).
const ACTIONS = {
  throw: { clip: 'Spell_Simple_Shoot', upper: true, fadeIn: 0.05, fadeOut: 0.15 },
  flinch: { clip: 'Hit_Chest', fadeIn: 0.04 },
  land: { clip: 'Jump_Land', start: 0.15, legs: false, weight: 0.85 },
  nod: { clip: 'Yes', start: 0.4, upper: true },
  jab: { clip: 'Punch_Jab', upper: true, fadeIn: 0.03, fadeOut: 0.12 },
  cross: { clip: 'Punch_Cross', upper: true, fadeIn: 0.03, fadeOut: 0.14 },
  haymaker: { clip: 'Punch_Cross', fadeIn: 0.04, fadeOut: 0.2, legs: false },
  knockback: { clip: 'Hit_Knockback', fadeIn: 0.04, fadeOut: 0.25 },
  zap: { clip: 'Spell_Simple_Shoot', upper: true, fadeIn: 0.04, fadeOut: 0.12 },
};

// Extra idle habits on top of those of the character's style (acting.js).
export const BEN_FIDGETS = [
  { name: 'watch', clip: 'Idle_Loop', pose: 'watch', dur: 3.2, when: (c) => c.hasWatch }, // checks what is on the wrist
  { clip: 'Fixing_Kneeling', dur: 4.2, rate: 0.8, legs: 'own', loop: true },              // crouches to poke at something on the ground
];
Character.POSES = POSES; // (inspection/tuning from the console)
