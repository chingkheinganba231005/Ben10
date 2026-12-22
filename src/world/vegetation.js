import * as THREE from 'three';
import { footprint } from './collide.js';
import { simplify } from './lod.js';
import { seeBlocks, seeCopy } from './seethrough.js';
import { Tree } from '@dgreenheck/ez-tree';
import { mulberry32, fbm } from '../core/noise.js';
import { treeTex } from './treetex.js';
import { CAMP, CRASH, CRASH_RADIUS, TRAIL, ROAD, ROAD_EXT, DRIVE, RV, distToPolyline, BURN_TARGETS } from './layout.js';

// ---------- shared wind injection that works with InstancedMesh ----------
export const windUniforms = { uTime: { value: 0 }, uWind: { value: 1 } };

function addWind(material, { leaves = false, strength = 1 } = {}) {
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = windUniforms.uTime; sh.uniforms.uWind = windUniforms.uWind;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec3 ip = vec3(0.0);
          #ifdef USE_INSTANCING
            ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          #endif
          float ph = ip.x * 0.07 + ip.z * 0.05;
          float hgt = max(position.y, 0.0);
          float bend = hgt * hgt * 0.00055 * ${strength.toFixed(3)} * uWind;
          transformed.x += sin(uTime * 0.8 + ph) * bend + sin(uTime * 1.9 + ph * 3.0) * bend * 0.3;
          transformed.z += cos(uTime * 0.6 + ph) * bend * 0.6;
          ${leaves ? 'transformed += normal * sin(uTime * 4.0 + position.x * 2.0 + position.z * 3.0 + ph) * 0.06 * uWind;' : ''}
        }`);
  };
  material.customProgramCacheKey = () => (leaves ? 'windLeaves' : 'windBark') + strength;
}

// ---------- tree variants ----------
const VARIANTS = [
  { preset: 'Pine Large', seed: 1201, scale: 0.36, weight: 4 },
  { preset: 'Pine Medium', seed: 77, scale: 0.42, weight: 4 },
  { preset: 'Oak Large', seed: 913, scale: 0.42, weight: 2, leafTint: 0x8aa86a },
  { preset: 'Aspen Medium', seed: 5, scale: 0.6, weight: 1.5 },
];

export function makeTreeVariant(v, lod) {
  const t = new Tree();
  t.loadPreset(v.preset);
  t.options.seed = v.seed;
  if (lod === 'low') {
    const b = t.options.branch;
    for (const k of Object.keys(b.sections)) b.sections[k] = Math.max(3, Math.round(b.sections[k] * 0.45));
    for (const k of Object.keys(b.segments)) b.segments[k] = Math.max(3, Math.round(b.segments[k] * 0.6));
    t.options.leaves.count = Math.max(2, Math.round(t.options.leaves.count * 0.45));
    t.options.leaves.size *= 1.4;
    t.options.leaves.billboard = 'single';
  }
  if (v.leafTint) t.options.leaves.tint = v.leafTint;
  t.generate();
  const bm = t.branchesMesh.material, lm = t.leavesMesh.material, bt = 'bark_' + t.options.bark.type, lt = 'leaf_' + t.options.leaves.type;
  const bark = new THREE.MeshStandardMaterial({
    map: treeTex(bt + '_d', bm.map), normalMap: treeTex(bt + '_n', bm.normalMap), aoMap: treeTex(bt + '_a', bm.aoMap), roughness: 0.95, color: 0x9a8f86,
    normalScale: new THREE.Vector2(1.4, 1.4),
  });
  const leaves = new THREE.MeshStandardMaterial({
    map: treeTex(lt, lm.map), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85,
    color: new THREE.Color(v.leafTint ?? 0xffffff).multiply(new THREE.Color(0.78, 0.86, 0.74)),
  });
  // fake subsurface: brighten back-lit leaves a touch
  addWind(bark, { strength: 0.4 });
  addWind(leaves, { leaves: true, strength: 0.9 });
  // see-through copies, used only for the few trees between the camera and Ben (discard is costly on mobile GPUs)
  const barkSee = seeCopy(bark, (m) => addWind(m, { strength: 0.4 })), leavesSee = seeCopy(leaves, (m) => addWind(m, { leaves: true, strength: 0.9 }));
  const s = v.scale;
  const bg = t.branchesMesh.geometry.clone(); bg.scale(s, s, s);
  const lg = t.leavesMesh.geometry.clone(); lg.scale(s, s, s);
  if (!bg.attributes.uv1 && bg.attributes.uv) bg.setAttribute('uv1', bg.attributes.uv);
  // trunk radius at chest height, measured from the actual geometry (for collisions)
  let trunkR = 0.2;
  const pa = bg.attributes.position;
  for (let i = 0; i < pa.count; i++) {
    const y = pa.getY(i);
    if (y > 0.4 && y < 1.4) trunkR = Math.max(trunkR, Math.hypot(pa.getX(i), pa.getZ(i)));
  }
  // crown extent (for keeping cutscene cameras out of the leaves)
  lg.computeBoundingBox();
  const lb = lg.boundingBox, crownR = Math.max(-lb.min.x, lb.max.x, -lb.min.z, lb.max.z) * 0.8;
  return { leafType: t.options.leaves.type, bark, leaves, barkSee, leavesSee, bg, lg, crownR, crownY0: lb.min.y, crownY1: lb.max.y, trunkR: Math.min(trunkR, 1.6), tris: (bg.index.count + lg.index.count) / 3 };
}

/** Distant-tree LOD: a quarter of the bark triangles and every other leaf card, enlarged to keep the canopy full. */
function makeFarVariant(low) {
  const bg = simplify(low.bg, 0.25, 0.04);
  const src = low.lg, idx = src.index.array, pa = src.attributes.position;
  const lg = src.clone(); const pos = lg.attributes.position;
  const keep = [];
  for (let q = 0; q + 6 <= idx.length; q += 6) {
    if ((q / 6) % 2) continue;
    const vs = [...new Set(Array.from(idx.slice(q, q + 6)))];
    let cx = 0, cy = 0, cz = 0;
    for (const v of vs) { cx += pa.getX(v) / vs.length; cy += pa.getY(v) / vs.length; cz += pa.getZ(v) / vs.length; }
    for (const v of vs) pos.setXYZ(v, cx + (pa.getX(v) - cx) * 1.4, cy + (pa.getY(v) - cy) * 1.4, cz + (pa.getZ(v) - cz) * 1.4);
    for (let k = 0; k < 6; k++) keep.push(idx[q + k]);
  }
  lg.setIndex(keep);
  return { ...low, bg, lg };
}

export class Forest {
  constructor(scene, terrain, quality = 1) {
    this.scene = scene; this.terrain = terrain;
    this.colliders = [];
    this.trees = [];
    const rng = mulberry32(1337);
    // --- variants ---
    this.variants = VARIANTS.map((v) => { const low = makeTreeVariant(v, 'low'); return { ...v, high: makeTreeVariant(v, 'high'), low, far: makeFarVariant(low) }; });
    const wsum = VARIANTS.reduce((a, v) => a + v.weight, 0);
    const pick = () => { let r = rng() * wsum; for (let i = 0; i < VARIANTS.length; i++) { r -= VARIANTS[i].weight; if (r <= 0) return i; } return 0; };

    // --- scatter (jittered grid, rejecting clearings) ---
    const spacing = 7.2 / Math.sqrt(quality);
    const R = 150;
    for (let x = -R; x <= R; x += spacing) for (let z = -R - 40; z <= R - 40; z += spacing) {
      const px = x + (rng() - 0.5) * spacing * 0.9, pz = z + (rng() - 0.5) * spacing * 0.9;
      if (Math.hypot(px, pz + 40) > R) continue;
      const dCamp = Math.hypot(px - CAMP.x, pz - CAMP.y);
      const dTrail = Math.min(distToPolyline(px, pz, TRAIL), distToPolyline(px, pz, ROAD));
      const dCrash = Math.hypot(px - CRASH.x, pz - CRASH.y);
      const dRv = Math.hypot(px - RV.x, pz - RV.z);
      const density = fbm(px * 0.02, pz * 0.02, 3);
      if (dCamp < 18 + Math.max(0, density) * 5 || dTrail < 3.2 || dCrash < CRASH_RADIUS * 1.8 || dRv < 9) continue;
      if (density < -0.32 && rng() < 0.6) continue; // little meadows
      if (BURN_TARGETS.some((b) => Math.hypot(px - b.x, pz - b.y) < 4)) continue;
      const vi = pick();
      const sc = 0.75 + rng() * 0.5;
      this.trees.push({ x: px, z: pz, y: terrain.heightAt(px, pz) - 0.15, rot: rng() * Math.PI * 2, s: sc, v: vi, burnt: false });
      this.colliders.push({ x: px, z: pz, r: this.variants[vi].high.trunkR * sc + 0.08 });
    }
    // clear the outer road (filtered afterwards so the rest of the forest keeps its layout)
    const keep = this.trees.map((t) => distToPolyline(t.x, t.z, DRIVE) >= 3.6); // the whole route the Rust Bucket drives
    this.trees = this.trees.filter((_, i) => keep[i]); this.colliders = this.colliders.filter((_, i) => keep[i]);

    // --- instanced meshes (near = high detail, far = low) ---
    this.meshes = this.variants.map((v, i) => {
      const n = this.trees.filter((t) => t.v === i).length;
      const mk = (geo, mat, cast) => {
        const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n));
        m.castShadow = cast; m.receiveShadow = true; m.count = 0; m.frustumCulled = false;
        scene.add(m); return m;
      };
      return {
        hiB: mk(v.high.bg, v.high.bark, true), hiL: mk(v.high.lg, v.high.leaves, true),
        loB: mk(v.low.bg, v.low.bark, false), loL: mk(v.low.lg, v.low.leaves, false),
        faB: mk(v.far.bg, v.low.bark, false), faL: mk(v.far.lg, v.low.leaves, false),
        seB: mk(v.high.bg, v.high.barkSee, true), seL: mk(v.high.lg, v.high.leavesSee, true),
      };
    });
    this.nearDist = 42 * Math.sqrt(quality); this.midDist = 68; this.farDist = 135;
    this.hiList = this.meshes.map(() => []); this._seeSig = -1;
    this._last = new THREE.Vector3(1e9, 0, 0);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(); this._p = new THREE.Vector3();
  }

  /** Re-bucket trees into the near/far LOD sets when the viewer moved enough. */
  update(viewPos, force = false) {
    if (!force && viewPos.distanceToSquared(this._last) < 36 && this._sig === viewCone.sig) return;
    this._last.copy(viewPos); this._sig = viewCone.sig;
    const counts = this.meshes.map(() => ({ hi: 0, lo: 0, fa: 0 }));
    for (const l of this.hiList) l.length = 0;
    const nd2 = this.nearDist * this.nearDist, md2 = this.midDist ** 2, fd2 = this.farDist ** 2;
    for (const t of this.trees) {
      if (t.hidden) continue;
      const d2 = (t.x - viewPos.x) ** 2 + (t.z - viewPos.z) ** 2;
      if (d2 > fd2) continue; // lost in the night fog anyway
      if (d2 > SHADOW_KEEP2 && !inCone(t.x, t.z, d2)) continue; // behind the camera
      const m = this.meshes[t.v], c = counts[t.v];
      if (!t.mat) { // matrices are static: compose once
        this._q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, t.rot);
        this._s.setScalar(t.s); this._p.set(t.x, t.y, t.z);
        t.mat = new Float32Array(this._m.compose(this._p, this._q, this._s).elements);
      }
      if (d2 < nd2) { this.hiList[t.v].push(t); c.hi++; }
      else if (d2 < md2) { m.loB.instanceMatrix.array.set(t.mat, c.lo * 16); m.loL.instanceMatrix.array.set(t.mat, c.lo * 16); c.lo++; }
      else { m.faB.instanceMatrix.array.set(t.mat, c.fa * 16); m.faL.instanceMatrix.array.set(t.mat, c.fa * 16); c.fa++; }
    }
    this.meshes.forEach((m, i) => {
      const n = { loB: counts[i].lo, loL: counts[i].lo, faB: counts[i].fa, faL: counts[i].fa };
      for (const k in n) uploadCount(m[k], n[k]);
    });
    this._seeSig = -1; this.updateSee();
  }

  /** Every frame: near trees that block the view use the dissolving material; the rest stay fully opaque. */
  updateSee() {
    let sig = 0;
    for (const l of this.hiList) for (const t of l) {
      const v = this.variants[t.v].high;
      t.see = seeBlocks(t.x, t.z, Math.max(v.trunkR * t.s + 0.4, v.crownR * t.s * 0.6), t.y, t.y + v.crownY1 * t.s);
      if (t.see) sig = (sig * 31 + t.x * 7 + t.z * 13) % 1e9;
    }
    if (sig === this._seeSig) return;
    this._seeSig = sig;
    this.meshes.forEach((m, i) => {
      let h = 0, e = 0; const cap = m.seB.instanceMatrix.count;
      for (const t of this.hiList[i]) {
        if (t.see && e < cap) { m.seB.instanceMatrix.array.set(t.mat, e * 16); m.seL.instanceMatrix.array.set(t.mat, e * 16); e++; }
        else { m.hiB.instanceMatrix.array.set(t.mat, h * 16); m.hiL.instanceMatrix.array.set(t.mat, h * 16); h++; }
      }
      uploadCount(m.hiB, h); uploadCount(m.hiL, h); uploadCount(m.seB, e); uploadCount(m.seL, e);
    });
  }

  setTint(burnColor) { for (const v of this.variants) { v.high.leaves.color.lerp(burnColor, 0.0); } }
}

// ---------- view cone: instances well outside the camera's horizontal view are not drawn ----------
// (lo/far detail sets don't cast shadows, so what's behind the camera can simply be skipped; shadow casters are
// kept when they're close enough to throw a shadow into view)
const _fd = new THREE.Vector3();
export const viewCone = { x: 0, z: 0, fx: 0, fz: 1, cos: -2, sig: 0 };
export function setViewCone(cam) {
  cam.getWorldDirection(_fd);
  const h = Math.hypot(_fd.x, _fd.z);
  viewCone.x = cam.position.x; viewCone.z = cam.position.z;
  if (h < 0.25) { viewCone.cos = -2; return; } // looking (almost) straight up or down: draw everything
  const fx = _fd.x / h, fz = _fd.z / h;
  const hf = Math.atan(Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) * cam.aspect);
  viewCone.cos = Math.cos(Math.min(Math.PI, hf + 0.5));
  // re-bucket when the view turned more than ~0.12 rad since the last bucketing
  if (fx * viewCone.fx + fz * viewCone.fz < 0.993) { viewCone.fx = fx; viewCone.fz = fz; viewCone.sig++; }
}
const inCone = (x, z, d2) => {
  if (viewCone.cos < -1) return true;
  const dx = x - viewCone.x, dz = z - viewCone.z, d = Math.sqrt(d2) || 1;
  return (dx * viewCone.fx + dz * viewCone.fz) / d >= viewCone.cos;
};
const SHADOW_KEEP2 = 32 * 32; // shadow casters this close are kept even behind the camera

// upload only the used part of an instance buffer
function uploadCount(im, n) {
  im.count = n; const a = im.instanceMatrix;
  a.clearUpdateRanges(); if (n > 0) { a.addUpdateRange(0, n * 16); a.needsUpdate = true; }
}

// ---------- grass: GPU-placed blades that wrap around the viewer ----------
export class Grass {
  constructor(scene, terrain, count = 60000, patch = 56) {
    this.patch = patch;
    // a tuft: 7 thin curved blades fanned around the instance origin
    const blade = new THREE.BufferGeometry();
    const segs = 3, verts = [], uvs = [], idx = [], nrm = [];
    const brng = mulberry32(5);
    const BLADES = 7;
    for (let b = 0; b < BLADES; b++) {
      const ang = (b / BLADES) * Math.PI * 2 + brng() * 0.6;
      const lean = 0.12 + brng() * 0.28, h = 0.55 + brng() * 0.6, wBase = 0.009 + brng() * 0.006;
      const ox = Math.cos(ang) * 0.03 * brng(), oz = Math.sin(ang) * 0.03 * brng();
      const dx = Math.cos(ang), dz = Math.sin(ang), px = -dz, pz = dx; // lean dir & blade width dir
      const base = verts.length / 3;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs, w = wBase * (1 - t * 0.92);
        const off = lean * t * t;
        const cx = ox + dx * off, cz = oz + dz * off, cy = t * h;
        verts.push(cx - px * w, cy, cz - pz * w, cx + px * w, cy, cz + pz * w);
        uvs.push(0, t, 1, t);
        nrm.push(dx * 0.3, 1, dz * 0.3, dx * 0.3, 1, dz * 0.3);
        if (i < segs) { const a = base + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
    }
    blade.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    blade.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    blade.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    blade.setIndex(idx);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = blade.index; geo.attributes = blade.attributes;
    geo.instanceCount = count;
    const rng = mulberry32(99);
    const off = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      off[i * 4] = (rng() - 0.5) * patch; off[i * 4 + 1] = (rng() - 0.5) * patch;
      off[i * 4 + 2] = rng() * Math.PI * 2; off[i * 4 + 3] = rng();
    }
    geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(off, 4));
    this.uniforms = {
      uCenter: { value: new THREE.Vector2() }, uPatch: { value: patch },
      tHeight: { value: terrain.heightTex }, tSplat: { value: terrain.splatTex }, uWorld: { value: 360 },
      uPush: { value: new THREE.Vector3(0, -100, 0) }, uBurn: { value: 0 },
    };
    const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.75, color: 0xffffff });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.uniforms.uTime = windUniforms.uTime; sh.uniforms.uWind = windUniforms.uWind;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec4 aOffset; uniform vec2 uCenter; uniform float uPatch, uWorld, uTime, uWind;
          uniform sampler2D tHeight, tSplat; uniform vec3 uPush;
          varying float vT; varying vec3 vTint; varying float vBurn;`)
        .replace('#include <beginnormal_vertex>', `
          vec2 wp = aOffset.xy + uPatch * floor((uCenter - aOffset.xy) / uPatch + 0.5);
          vec2 suv = (wp + uWorld * 0.5) / uWorld;
          vec4 sp = texture2D(tSplat, suv);
          float dens = sp.a;
          float keep = step(aOffset.w, dens * 1.15);
          float edge = 1.0 - smoothstep(uPatch * 0.32, uPatch * 0.5, length(wp - uCenter));
          float hgt = (0.28 + fract(aOffset.w * 7.31) * 0.42) * (0.6 + dens * 0.6) * keep * edge;
          vBurn = sp.b;
          vec3 objectNormal = normalize(vec3(normal.x, 1.4, normal.z));`)
        .replace('#include <begin_vertex>', `
          vT = uv.y;
          float c = cos(aOffset.z), s = sin(aOffset.z);
          vec3 p = position;
          p *= vec3(0.8 + hgt * 0.5, hgt, 0.8 + hgt * 0.5);
          // curve + wind
          float wind = sin(uTime * 1.6 + wp.x * 0.35 + wp.y * 0.2) * 0.5 + sin(uTime * 3.7 + wp.x * 1.3) * 0.2;
          float bendAmt = (0.15 + wind * 0.25 * uWind) * uv.y * uv.y;
          vec3 bdir = vec3(0.8, 0.0, 0.4);
          vec3 transformed = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
          transformed.xz += bdir.xz * bendAmt * hgt + vec2(s, -c) * 0.12 * uv.y * uv.y * hgt;
          // trample around the player
          vec2 toP = wp - uPush.xz; float dp = length(toP);
          float push = (1.0 - smoothstep(0.0, 0.9, dp)) * step(abs(uPush.y - 0.0), 1e4);
          transformed.xz += normalize(toP + 1e-4) * push * 0.35 * uv.y;
          transformed.y *= 1.0 - push * 0.5;
          float h = texture2D(tHeight, suv).r;
          transformed += vec3(wp.x, h - 0.02, wp.y);
          vTint = mix(vec3(0.36, 0.5, 0.2), vec3(0.3, 0.45, 0.17), fract(aOffset.w * 13.7));
          vTint = mix(vTint, vec3(0.62, 0.52, 0.3), smoothstep(0.55, 0.95, fract(aOffset.w * 3.3)) * 0.6);`)
        .replace('#include <project_vertex>', `vec4 mvPosition = viewMatrix * vec4(transformed, 1.0); gl_Position = projectionMatrix * mvPosition;`)
        .replace('#include <worldpos_vertex>', 'vec4 worldPosition = vec4(transformed, 1.0);');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vT; varying vec3 vTint; varying float vBurn;')
        .replace('#include <map_fragment>', `
          vec3 gc = mix(vTint * 0.25, vTint, smoothstep(0.0, 0.9, vT));
          gc = mix(gc, vec3(0.06, 0.05, 0.04), smoothstep(0.2, 0.8, vBurn));
          diffuseColor.rgb *= gc;`);
    };
    mat.customProgramCacheKey = () => 'grass';
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.name = 'grass';
    scene.add(this.mesh);
    this.maxCount = count;
  }
  /** 0..1: draw only part of the (randomly distributed) tufts — used by the graphics presets. */
  setDensity(f) { this.mesh.geometry.instanceCount = Math.max(1, Math.floor(this.maxCount * Math.min(1, Math.max(0.05, f)))); }

  update(center, pusher) {
    this.uniforms.uCenter.value.set(center.x, center.z);
    if (pusher) this.uniforms.uPush.value.copy(pusher);
  }
}

// ---------- scattered GLTF plants / rocks via instancing ----------
/**
 * Instanced scatter of a (multi-mesh) model with two LODs and distance culling. Only instances within `far`
 * of the viewer are drawn; those within `near` use the full mesh (and cast shadows), the rest a simplified one.
 * Call update(viewPos) every frame (it only re-buckets after the viewer moves a few metres).
 */
const _sc = new THREE.Vector3();
export function scatterInstanced(scene, terrain, sourceRoot, { count, seed, area, minScale = 0.8, maxScale = 1.3, avoid, sink = 0, colliders, colliderR = 0, colliderShrink = 0.9, castShadow = false, tilt = 0.15, near = 22, far = 80, hiRatio = 1, loRatio = 0.15, clear }) {
  const rng = mulberry32(seed);
  const meshes = [];
  sourceRoot.updateMatrixWorld(true);
  sourceRoot.traverse((o) => { if (o.isMesh) meshes.push(o); });
  const xforms = [];
  const subCentres = [new THREE.Vector3()].concat(meshes.map((m) => { m.geometry.computeBoundingBox(); return m.geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(m.matrixWorld); }));
  let tries = 0;
  while (xforms.length < count && tries++ < count * 20) {
    const x = area.x + (rng() - 0.5) * area.w, z = area.z + (rng() - 0.5) * area.d;
    if (avoid && avoid(x, z)) continue;
    const s = minScale + rng() * (maxScale - minScale);
    const y = terrain.heightAt(x, z) - sink * s;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((rng() - 0.5) * tilt, rng() * Math.PI * 2, (rng() - 0.5) * tilt));
    const xf = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s));
    // checked after the random draws so other instances keep their places; every piece of a set (e.g. each rock) is tested
    if (clear && subCentres.some((c) => { _sc.copy(c).applyMatrix4(xf); return clear(_sc.x, _sc.z); })) continue;
    xforms.push(xf);
  }
  if (colliders && colliderR) {
    // one footprint per sub-mesh (e.g. each rock of a rock set); pebbles are stepped over
    const mw = new THREE.Matrix4();
    for (const xf of xforms) for (const m of meshes) {
      const c = footprint(m.geometry, mw.multiplyMatrices(xf, m.matrixWorld), { shrink: colliderShrink, minH: 0.25, minR: 0.2 });
      if (!c) continue;
      // low rocks (knee height or less above the ground) are walked over: they become a little mound underfoot
      const g = terrain.heightAt(c.x, c.z), h = c.top - g;
      if (h < 0.12) continue;
      if (h < 0.55) { c.step = true; c.base = g; }
      colliders.push(c);
    }
  }
  const parts = meshes.map((m) => {
    const mk = (geo, cast, mat = m.material) => {
      const im = new THREE.InstancedMesh(geo, mat, Math.max(1, xforms.length));
      im.castShadow = cast; im.receiveShadow = true; im.frustumCulled = false; im.count = 0;
      scene.add(im); return im;
    };
    const hiGeo = hiRatio < 1 ? simplify(m.geometry, hiRatio, 0.01) : m.geometry;
    const seeMat = Array.isArray(m.material) ? m.material.map((x) => seeCopy(x)) : seeCopy(m.material);
    return { local: m.matrixWorld.clone(), hi: mk(hiGeo, castShadow), lo: mk(simplify(m.geometry, loRatio, 0.05), false), se: mk(hiGeo, castShadow, seeMat) };
  });
  // rough footprint radius / height of each instance (for the line-of-sight test)
  const box = new THREE.Box3();
  for (const m of meshes) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld)); }
  const ext = box.getSize(new THREE.Vector3());
  const sc = xforms.map((x) => new THREE.Vector3().setFromMatrixScale(x).x);
  const hiIdx = []; const see = new Uint8Array(xforms.length); let seeSig = -1;
  const pos = xforms.map((x) => new THREE.Vector3().setFromMatrixPosition(x));
  const world = xforms.map((x) => parts.map((p) => x.clone().multiply(p.local)));
  const last = new THREE.Vector3(1e9, 0, 0); let sig = -1;
  const n2 = near * near, f2 = far * far;
  return {
    parts, xforms,
    update(view, force = false) {
      if (!force && view.distanceToSquared(last) < 16 && sig === viewCone.sig) return;
      last.copy(view); sig = viewCone.sig;
      let lo = 0; hiIdx.length = 0;
      for (let i = 0; i < pos.length; i++) {
        const d2 = (pos[i].x - view.x) ** 2 + (pos[i].z - view.z) ** 2;
        if (d2 > f2) continue;
        if (d2 > SHADOW_KEEP2 && !inCone(pos[i].x, pos[i].z, d2)) continue;
        if (d2 < n2) { hiIdx.push(i); continue; }
        for (let k = 0; k < parts.length; k++) parts[k].lo.instanceMatrix.array.set(world[i][k].elements, lo * 16);
        lo++;
      }
      for (const p of parts) uploadCount(p.lo, lo);
      seeSig = -1; this.updateSee();
    },
    updateSee() {
      let sig = 0;
      for (const i of hiIdx) {
        const s = sc[i], tall = ext.y * s > 0.6;
        see[i] = tall && seeBlocks(pos[i].x, pos[i].z, Math.max(ext.x, ext.z) * 0.5 * s, pos[i].y, pos[i].y + ext.y * s) ? 1 : 0;
        if (see[i]) sig = (sig * 31 + i + 1) % 1e9;
      }
      if (sig === seeSig) return;
      seeSig = sig;
      let h = 0, e = 0;
      for (const i of hiIdx) {
        const tgt = see[i] ? 'se' : 'hi', n = see[i] ? e++ : h++;
        for (let k = 0; k < parts.length; k++) parts[k][tgt].instanceMatrix.array.set(world[i][k].elements, n * 16);
      }
      for (const p of parts) { uploadCount(p.hi, h); uploadCount(p.se, e); }
    },
  };
}
