// Every tree of the city and its hills. Near the player they are real trees; further out each is one picture on a
// quad that turns to the camera (all of them in a single draw call). The two dissolve into each other.
import * as THREE from 'three';
import { SUN } from './plan.js';
import { KINDS, SIZE, streetTree } from './treekinds.js';
import { makeTreeVariant } from '../vegetation.js';
import { shadeUniforms, SHADE_PARS, cityLit } from './shade.js';

export const light = { uSunDir: { value: new THREE.Vector3(...SUN).normalize() }, uSunCol: { value: new THREE.Color() }, uSkyCol: { value: new THREE.Color() }, uGndCol: { value: new THREE.Color() } };
light.uSunCol.value.setRGB(.96, .80, .58); light.uSkyCol.value.setRGB(.44, .54, .68); light.uGndCol.value.setRGB(.22, .22, .17);
const U = { uTime: { value: 0 }, uTF: { value: new THREE.Vector4(0, 0, 44, 52) } }; // focus x, z; dissolve from … to
const TINT = [[.45, .52, .40], [.47, .50, .36], [.92, .94, .90], [.92, .94, .90], [.70, .98, .72], [.92, .97, .92], [.92, .97, .92], [.9, .92, .88]]; // summer greens
const DITHER = 'float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }';

export class TreeField {
  constructor() { this.list = []; this.cells = new Map(); this.group = new THREE.Group(); this.group.name = 'trees'; }
  add(kind, x, y, z, s = 1, rot = 0, tint = 1) { const t = { k: kind, x, y, z, s, rot, tint, i: this.list.length }; this.list.push(t); return t; }

  async build(streetGlb, atlas, offsetZ, { near = 48, cap = 40 } = {}) {
    this.dz = offsetZ; const n = this.list.length, R = near;
    U.uTF.value.z = R - 4; U.uTF.value.w = R; this.R = R;
    for (const t of this.list) { const key = (Math.floor(t.x / 40) + 500) * 2048 + Math.floor(t.z / 40) + 500; (this.cells.get(key) || this.cells.set(key, []).get(key)).push(t); }
    // ---- pictures
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-.5, 0, 0, .5, 0, 0, .5, 1, 0, -.5, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const P = new Float32Array(n * 4), K = new Float32Array(n * 4);
    for (const t of this.list) { const i = t.i * 4; P[i] = t.x; P[i + 1] = t.y; P[i + 2] = t.z; P[i + 3] = SIZE[t.k] * t.s; K[i] = t.k; K[i + 1] = t.rot > 3.14 ? -1 : 1; K[i + 2] = t.tint; K[i + 3] = 0; }
    g.setAttribute('iP', this.iP = new THREE.InstancedBufferAttribute(P, 4)); g.setAttribute('iK', new THREE.InstancedBufferAttribute(K, 4)); g.instanceCount = n;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...shadeUniforms, ...light, ...U, tD: { value: atlas.d }, tN: { value: atlas.n }, uTint: { value: TINT.map((c) => new THREE.Vector3(...c)) } }, fog: true, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        #include <common>
        #include <fog_pars_vertex>
        attribute vec4 iP, iK; uniform float uTime; uniform vec4 uTF; uniform vec3 uTint[8]; varying vec2 vUv, vT; varying vec3 vR, vU, vF, vTint, vV; varying float vFade; varying vec2 vLit; ${SHADE_PARS}
        void main() {
          vec3 b = (modelMatrix * vec4(iP.xyz, 1.0)).xyz, c = cameraPosition - b; float d = length(c); vec3 f = c / d; vec2 h = normalize(c.xz + vec2(1e-4, 0.0));
          vR = vec3(h.y, 0.0, -h.x); vU = normalize(vec3(0.0, 1.0, 0.0) - f * f.y * 0.55); vF = normalize(vec3(h.x, 0.0, h.y) + vec3(0.0, f.y * 0.55, 0.0));
          float s = iP.w, y = position.y - 0.015; vec3 w = b + vR * position.x * s + vU * y * s;
          w.xz += vec2(sin(uTime * 0.9 + b.x * 0.11 + b.z * 0.07), cos(uTime * 0.7 + b.x * 0.09)) * position.y * position.y * s * 0.008;
          vR *= iK.y; vT = vec2(mod(iK.x, 4.0), 1.0 - floor(iK.x / 4.0)); vUv = vec2(position.x * iK.y + 0.5, position.y); vTint = uTint[int(iK.x + 0.5)] * iK.z;
          float r = distance(b.xz, uTF.xy); vFade = smoothstep(uTF.z, uTF.w, r); vV = f;
          vLit.x = cityShade(b + vec3(0.0, s * 0.6, 0.0), vec3(0.0)); vLit.y = gCityAO;
          if (r < uTF.z - 0.5) w = vec3(0.0, -1e4, 0.0);
          vec4 mvPosition = viewMatrix * vec4(w, 1.0); gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        #include <common>
        #include <fog_pars_fragment>
        uniform sampler2D tD, tN; uniform vec3 uSunDir, uSunCol, uSkyCol, uGndCol; varying vec2 vUv, vT; varying vec3 vR, vU, vF, vTint, vV; varying float vFade; varying vec2 vLit; ${DITHER}
        void main() {
          vec2 uv = (clamp(vUv, 0.01, 0.99) + vT) * vec2(0.25, 0.5); vec4 c = texture2D(tD, uv); float a = (c.a - 0.42) / max(fwidth(c.a), 1e-3) + 0.5;
          if (a < 0.5 || vFade < ign(gl_FragCoord.xy)) discard;
          vec3 n = texture2D(tN, uv).xyz * 2.0 - 1.0, N = normalize(vR * n.x + vU * n.y + vF * n.z); vec3 alb = c.rgb * vTint;
          float d = dot(N, uSunDir), sun = max(0.0, (d + 0.28) / 1.28), back = pow(max(dot(-vV, uSunDir), 0.0), 3.0) * 0.55;
          vec3 col = alb * (uSunCol * vLit.x * (sun + back) + mix(uGndCol, uSkyCol, N.y * 0.5 + 0.5) * vLit.y);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.far = new THREE.Mesh(g, this.mat); this.far.frustumCulled = false; this.far.name = 'treePictures'; this.group.add(this.far);
    // ---- real trees, a few dozen of each kind at most, moved to wherever the player is
    const used = [...new Set(this.list.filter((t) => t.y > -50).map((t) => t.k))]; this.pools = [];
    for (const k of used) {
      const D = KINDS[k], parts = [];
      if (D.glb) streetTree(streetGlb, D.glb, D.h).traverse((m) => { if (m.isMesh) parts.push([m.geometry.clone().applyMatrix4(m.matrixWorld), m.material, /leaves/.test(m.material.name)]); });
      else { const v = makeTreeVariant(D.ez, 'low'); parts.push([v.bg, v.bark, false], [v.lg, v.leaves, true]); await new Promise((r) => setTimeout(r)); }
      const ms = parts.map(([geo, mat, leaf]) => {
        const m = new THREE.InstancedMesh(geo, leaf ? leafMaterial(mat, k) : barkMaterial(mat), cap); m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; m.count = 0; m.name = 'tree:' + D.name; this.group.add(m); return m;
      });
      this.pools[k] = { ms, cap };
    }
    return this;
  }
  /** Shade pictures for the baked light: crossed cards, one draw. */
  casters() {
    const g = new THREE.SphereGeometry(1, 7, 5), list = this.list.filter((t) => t.k !== 7 && Math.abs(t.x) < 360 && t.z > -560 && t.z < 440), m = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial(), list.length), M = new THREE.Matrix4(); m.name = 'treeShade';
    const D = [[4.2, .62, 2.1], [5.4, .60, 2.8], [10.5, .60, 4.6], [10, .58, 4.4], [6, .7, 2.6], [8, .45, 3.2], [6.4, .45, 2.6]];
    list.forEach((t, i) => { const [w, , r] = D[t.k], S = SIZE[t.k] * t.s, rr = r * t.s * (w / (w)); M.makeScale(rr, S * .36, rr).setPosition(t.x, t.y + S * .62, t.z + this.dz); m.setMatrixAt(i, M); }); m.matrixAutoUpdate = false; return m;
  }
  update(t, x, z, force) {
    U.uTime.value = t; U.uTF.value.x = x; U.uTF.value.y = z + this.dz;
    if (!force && this._x !== undefined && Math.hypot(x - this._x, z - this._z) < 2.5) return; this._x = x; this._z = z;
    const count = this.pools.map(() => 0), M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3(), R = this.R + 3; const found = [];
    for (let i = Math.floor((x - R) / 40); i <= Math.floor((x + R) / 40); i++) for (let j = Math.floor((z - R) / 40); j <= Math.floor((z + R) / 40); j++) for (const e of this.cells.get((i + 500) * 2048 + j + 500) || []) { const d = Math.hypot(e.x - x, e.z - z); if (d < R && !e.gone) found.push([d, e]); }
    found.sort((a, b) => a[0] - b[0]);
    for (const [, e] of found) { const P = this.pools[e.k]; if (!P || count[e.k] >= P.cap) continue; const i = count[e.k]++; M.compose(p.set(e.x, e.y - .05, e.z), q.setFromAxisAngle(up, e.rot), s.setScalar(e.s)); for (const m of P.ms) m.setMatrixAt(i, M); }
    this.pools.forEach((P, k) => { for (const m of P.ms) { m.count = count[k]; m.visible = count[k] > 0; m.instanceMatrix.needsUpdate = true; } });
  }
  /** Take one tree away (knocked down). */
  remove(t) { t.gone = true; this.iP.array[t.i * 4 + 1] = -1e4; this.iP.needsUpdate = true; this._x = undefined; }
}

const FADE = (frag) => frag.replace('#include <common>', `#include <common>\nuniform vec4 uTF; varying vec3 vTW; ${DITHER}`).replace('#include <map_fragment>', '#include <map_fragment>\n{ float td = distance(vTW.xz, uTF.xy); if (td > uTF.z - 2.0 && smoothstep(uTF.z, uTF.w, td) >= ign(gl_FragCoord.xy)) discard; }');
const TREEPOS = '#include <project_vertex>\nvTW = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;';
function barkMaterial(src) {
  const m = new THREE.MeshStandardMaterial({ map: src.map, normalMap: src.normalMap || null, color: 0xb8aca0, roughness: 1, envMapIntensity: .5 });
  m.onBeforeCompile = (sh) => { sh.uniforms.uTF = U.uTF; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTW;').replace('#include <project_vertex>', TREEPOS); sh.fragmentShader = FADE(sh.fragmentShader); };
  m.customProgramCacheKey = () => 'cityBark'; return cityLit(m);
}
function leafMaterial(src, k) {
  const c = TINT[k], m = new THREE.MeshStandardMaterial({ map: src.map, alphaTest: .42, side: THREE.DoubleSide, roughness: .82, envMapIntensity: .5 }); m.color.setRGB(c[0], c[1], c[2]).multiply(src.color);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTF = U.uTF; sh.uniforms.uTime = U.uTime; sh.uniforms.uSunDir = light.uSunDir;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTW; varying float vCr; uniform float uTime;').replace('#include <project_vertex>', TREEPOS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n{ vec3 ip = instanceMatrix[3].xyz; float ph = ip.x * 0.11 + ip.z * 0.07, h = max(0.0, position.y); transformed.x += sin(uTime * 0.9 + ph) * h * h * 0.0011; transformed += normal * sin(uTime * 3.1 + position.x * 2.0 + position.z * 3.0 + ph) * 0.03; vCr = h; }');
    // leaves seen against the sun glow; the canopy's inside is darker
    sh.fragmentShader = FADE(sh.fragmentShader).replace('#include <common>', '#include <common>\nuniform vec3 uSunDir;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n{ vec3 L = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz); float bk = pow(max(dot(-geometryViewDir, L), 0.0), 3.0) * 0.45 + 0.12; reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * vec3(0.36, 0.42, 0.26) * bk * citySun; }');
  };
  m.customProgramCacheKey = () => 'cityLeaf'; return cityLit(m);
}
