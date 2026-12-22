// Sun and sky light for the city, baked once from its own buildings (and again whenever the sun moves).
// Buildings never move, so instead of redrawing them into the shadow map every frame they are drawn once into a big
// static one. From it comes a ground map: soft sun shadows (red), how much sky each spot sees (green: streets are
// darker by the walls and in the alleys) and the trees' shade for the distance (blue).
// The realtime shadow map is then only for what moves or stands near the player.
import * as THREE from 'three';

const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true;
const U = {
  uShG: { value: white }, uShD: { value: white }, uShRect: { value: new THREE.Vector4(0, 0, 0, 0) },
  uShM: { value: new THREE.Matrix4() }, uShOn: { value: 0 }, uShRange: { value: 900 }, uShFocus: { value: new THREE.Vector4(0, 0, 30, 42) }, uShLamp: { value: new THREE.Vector3(0, 0, 0) },
};
export const shadeUniforms = U;

const PARS = /* glsl */`
uniform sampler2D uShG, uShD; uniform vec4 uShRect, uShFocus; uniform mat4 uShM; uniform float uShOn, uShRange; uniform vec3 uShLamp;
float gCityAO = 1.0; vec3 gCityLamp = vec3(0.0); // light of the street lamps here
// sun visibility at a world position (1 = sunlit); also sets gCityAO, the share of open sky
float cityShade(vec3 wp, vec3 wn) {
  if (uShOn < 0.5) return 1.0;
  vec2 uv = (wp.xz + wn.xz * 1.3 - uShRect.xy) * uShRect.zw;
  vec4 g = texture2D(uShG, uv);
  gCityLamp = uShLamp * (g.a * (1.0 - smoothstep(3.0, 7.5, wp.y)) * (0.62 + 0.38 * wn.y));
  float up = clamp(wp.y / 26.0, 0.0, 1.0);
  gCityAO = mix(g.g, 1.0, up * up * (3.0 - 2.0 * up));
  float far = smoothstep(uShFocus.z, uShFocus.w, distance(wp.xz, uShFocus.xy));
  float s = g.r;
  if (wp.y > 0.5) {
    // above the ground: compare with the static shadow map (4 texels, blended)
    vec4 p = uShM * vec4(wp + wn * 0.45 + vec3(0.0, 0.1, 0.0), 1.0);
    vec2 sz = vec2(textureSize(uShD, 0)), q = p.xy * sz - 0.5, i = floor(q), f = q - i;
    ivec2 a = ivec2(i), m = ivec2(sz) - 1;
    vec4 d = vec4(texelFetch(uShD, clamp(a, ivec2(0), m), 0).r, texelFetch(uShD, clamp(a + ivec2(1, 0), ivec2(0), m), 0).r,
                  texelFetch(uShD, clamp(a + ivec2(0, 1), ivec2(0), m), 0).r, texelFetch(uShD, clamp(a + ivec2(1, 1), ivec2(0), m), 0).r);
    vec4 c = smoothstep(vec4(-0.75), vec4(-0.2), (d - p.z) * uShRange); // in metres
    float h = mix(mix(c.x, c.y, f.x), mix(c.z, c.w, f.x), f.y);
    s = mix(s, h, smoothstep(0.5, 1.2, wp.y));
  }
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) { s = 1.0; gCityAO = 1.0; g.b = 1.0; gCityLamp = vec3(0.0); }
  return s * mix(1.0, g.b, far * (1.0 - smoothstep(0.5, 3.0, wp.y)));
}
`;
/** For custom shaders: cityShade(worldPos, worldNormal) and gCityAO. */
export const SHADE_PARS = PARS;
const WORLD = 'vec3 cityWP = cameraPosition - vViewPosition * mat3(viewMatrix);';
const LIGHTS = () => THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= citySun;');

/** Make a standard material use the baked sun and sky light. Call before its first render. */
export function cityLit(mat) {
  if (!mat || mat.userData.cityLit) return mat;
  mat.userData.cityLit = true;
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey?.bind(mat);
  const pk = key ? key() : '';
  if (mat.isMToonMaterial || mat.isShaderMaterial) {
    mat.onBeforeCompile = function (sh, r) {
      prev?.call(this, sh, r); Object.assign(sh.uniforms, U);
      // characters: the baked shadow joins the realtime one, so walking into a building's shade shades them
      sh.fragmentShader = sh.fragmentShader.replace('void main() {', `${PARS}\nvoid main() {`)
        .replace(/(shadow = all\( bvec2\( directLight\.visible, receiveShadow \) \) \? getShadow\( directionalShadowMap[^;]*;)/g, `$1`)
        .replace(/getDirectionalLightInfo\( directionalLight, directLight \);/g, `getDirectionalLightInfo( directionalLight, directLight ); { ${WORLD} directLight.color *= mix(0.42, 1.0, cityShade(cityWP, vec3(0.0))); directLight.color += gCityLamp * 0.55; }`);
    };
  } else {
    mat.onBeforeCompile = function (sh, r) {
      prev?.call(this, sh, r); Object.assign(sh.uniforms, U);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${PARS}`)
        .replace('#include <lights_fragment_begin>', `${WORLD} float citySun = cityShade(cityWP, nonPerturbedNormal * mat3(viewMatrix));\n${LIGHTS()}`)
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n{ float rgh = smoothstep(0.55, 0.9, roughnessFactor); material.specularF90 = mix(1.0, 0.08, rgh); material.specularColor *= mix(1.0, 0.25, rgh); }') // rough surfaces don't turn into mirrors at a flat angle
        .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.directDiffuse += gCityLamp * BRDF_Lambert(material.diffuseColor); reflectedLight.indirectDiffuse *= gCityAO * vec3(1.30, 1.24, 1.14); reflectedLight.indirectSpecular *= mix(gCityAO, 1.0, 0.25);');
    };
  }
  mat.customProgramCacheKey = () => pk + '|cityLit';
  mat.needsUpdate = true;
  return mat;
}
/** Patch every lit material under an object. */
export function cityLitAll(root) {
  root.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) if (m.isMeshStandardMaterial || m.isMToonMaterial) cityLit(m); });
}

// ------------------------------------------------------------------ baking
const casterVS = /* glsl */`
#include <common>
#include <batching_pars_vertex>
void main() {
  #include <batching_vertex>
  vec4 w = vec4(position, 1.0);
  #ifdef USE_BATCHING
    w = batchingMatrix * w;
  #endif
  #ifdef USE_INSTANCING
    w = instanceMatrix * w;
  #endif
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * w;
}`;
const quadVS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const depthTarget = (n) => new THREE.WebGLRenderTarget(n, n, {
  type: THREE.UnsignedByteType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false,
  depthTexture: new THREE.DepthTexture(n, n, THREE.UnsignedIntType), // sampled directly: no float-target support needed
});

export class CityShade {
  /** rect: { x0, z0, x1, z1 } in world space; size: resolution of the ground map; sm: of the static shadow map. */
  constructor(renderer, rect, { size = 2048, sm = 2048 } = {}) {
    this.r = renderer; this.rect = rect;
    this.depthRT = depthTarget(sm);
    this.groundRT = new THREE.WebGLRenderTarget(size, size, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false });
    this.groundRT.texture.anisotropy = 4;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false;
    this.qs = new THREE.Scene(); this.qs.add(this.quad); this.qc = new THREE.Camera();
    this.mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader: casterVS, fragmentShader: 'void main(){ gl_FragColor = vec4(1.0); }' });
  }

  _draw(objs, cam, rt) {
    const r = this.r, sc = new THREE.Scene(); sc.overrideMaterial = this.mat; sc.matrixWorldAutoUpdate = false;
    const homes = objs.map((o) => [o, o.parent, o.visible]);
    const pc = r.getClearColor(new THREE.Color()).clone(), pa = r.getClearAlpha(), prt = r.getRenderTarget(), sma = r.shadowMap.autoUpdate, smn = r.shadowMap.needsUpdate, tm = r.toneMapping;
    r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = false; r.toneMapping = THREE.NoToneMapping;
    sc.children = objs; for (const o of objs) o.visible = true; // borrowed, not re-parented
    r.setRenderTarget(rt); r.setClearColor(0, 1); r.clear(); r.render(sc, cam);
    r.setRenderTarget(prt); r.setClearColor(pc, pa); r.shadowMap.autoUpdate = sma; r.shadowMap.needsUpdate = smn; r.toneMapping = tm;
    sc.children = []; for (const [o, , v] of homes) o.visible = v;
  }
  _pass(frag, uniforms, rt) {
    const r = this.r, m = new THREE.ShaderMaterial({ vertexShader: quadVS, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
    this.quad.material = m; const prt = r.getRenderTarget(), tm = r.toneMapping; r.toneMapping = THREE.NoToneMapping;
    r.setRenderTarget(rt); r.render(this.qs, this.qc); r.setRenderTarget(prt); r.toneMapping = tm; m.dispose();
  }

  /** solids: buildings, bridges…; trees: canopies (soft, dappled shade); sun: direction towards the sun. */
  bake(solids, trees, sun) {
    const { x0, z0, x1, z1 } = this.rect, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, W = x1 - x0, D = z1 - z0, H = 130;
    // light camera fitted to the city's box
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); cam.position.set(cx, 0, cz).addScaledVector(sun, 900);
    cam.up.set(0, 0, 1); cam.lookAt(cx, 0, cz); cam.updateMatrixWorld(true);
    const inv = cam.matrixWorld.clone().invert(), b = new THREE.Box3(), v = new THREE.Vector3();
    for (const x of [x0, x1]) for (const y of [-4, H]) for (const z of [z0, z1]) b.expandByPoint(v.set(x, y, z).applyMatrix4(inv));
    cam.left = b.min.x; cam.right = b.max.x; cam.bottom = b.min.y; cam.top = b.max.y; cam.near = -b.max.z - 1; cam.far = -b.min.z + 1; cam.updateProjectionMatrix();
    const M = new THREE.Matrix4().set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    this._draw(solids, cam, this.depthRT);
    const treeRT = trees?.length ? depthTarget(1024) : null;
    if (treeRT) this._draw(trees, cam, treeRT);
    // height of what stands on each spot, from above (for how much sky the ground sees)
    const top = new THREE.OrthographicCamera(-W / 2, W / 2, D / 2, -D / 2, 1, 600); top.position.set(cx, 300, cz); top.up.set(0, 0, -1); top.lookAt(cx, 0, cz); top.updateMatrixWorld(true);
    const hRT = depthTarget(1024); this._draw(solids.filter((o) => !o.userData.airy), top, hRT); // (light reaches the floor of an open pavilion from the sides)
    const skyRT = new THREE.WebGLRenderTarget(512, 512, { type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false });
    const pr = /* glsl */`varying vec2 vUv; uniform vec4 rect; vec3 ground(){ return vec3(rect.x + vUv.x * rect.z, 0.12, rect.y + vUv.y * rect.w); }`;
    const rect = { value: new THREE.Vector4(x0, z0, W, D) };
    this._pass(/* glsl */`${pr} uniform sampler2D tH;
      float h(vec2 p){ vec2 u = (p - rect.xy) / rect.zw; float d = texture2D(tH, vec2(u.x, 1.0 - u.y)).r; return max(0.0, 300.0 - (1.0 + d * 599.0)); }
      void main(){ vec2 p = ground().xz; float open = 0.0; const int N = 14;
        for (int a = 0; a < N; a++) { float an = (float(a) + 0.5) / float(N) * 6.2831853; vec2 d = vec2(cos(an), sin(an)); float mx = 0.0, r = 1.4;
          for (int k = 0; k < 9; k++) { mx = max(mx, h(p + d * r) / r); r *= 1.62; }
          float s = mx / sqrt(1.0 + mx * mx); open += 1.0 - s * s; } // cosine-weighted sky left above the roofline in this direction
        gl_FragColor = vec4(vec3(open / float(N)), 1.0); }`, { tH: { value: hRT.depthTexture }, rect }, skyRT);
    // the ground map: soft shadow whose blur grows with the distance to what casts it
    this._pass(/* glsl */`${pr} uniform sampler2D tD, tT, tS; uniform mat4 M; uniform float range, hasTrees; uniform vec2 texel;
      float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      void main(){
        vec4 p = M * vec4(ground(), 1.0); float z = p.z - 0.6 / range, a0 = ign(gl_FragCoord.xy) * 6.2831853;
        float blk = 0.0, nb = 0.0;
        for (int i = 0; i < 16; i++) { float r = sqrt((float(i) + 0.5) / 16.0) * 3.2, a = a0 + float(i) * 2.399963; float d = texture2D(tD, p.xy + vec2(cos(a), sin(a)) * r * texel).r; if (d < z) { blk += (z - d) * range; nb += 1.0; } }
        float w = nb > 0.0 ? clamp(blk / nb * 0.0065, 0.28, 1.3) : 0.28, lit = 0.0;
        for (int i = 0; i < 32; i++) { float r = sqrt((float(i) + 0.5) / 32.0) * w, a = a0 + float(i) * 2.399963; lit += step(z, texture2D(tD, p.xy + vec2(cos(a), sin(a)) * r * texel).r); }
        float tr = 0.0;
        if (hasTrees > 0.5) for (int i = 0; i < 24; i++) { float r = sqrt((float(i) + 0.5) / 24.0) * 1.1, a = a0 + float(i) * 2.399963; tr += 1.0 - step(z, texture2D(tT, p.xy + vec2(cos(a), sin(a)) * r * texel).r); }
        gl_FragColor = vec4(lit / 32.0, texture2D(tS, vUv).r, 1.0 - 0.72 * tr / 24.0, 0.0); }`,
    { tD: { value: this.depthRT.depthTexture }, tT: { value: treeRT?.depthTexture || white }, tS: { value: skyRT.texture }, M: { value: M }, rect, range: { value: cam.far - cam.near }, hasTrees: { value: treeRT ? 1 : 0 },
      texel: { value: new THREE.Vector2(1 / (cam.right - cam.left), 1 / (cam.top - cam.bottom)) } }, this.groundRT); // texel: one metre in the light map
    for (const t of [hRT, treeRT]) if (t) { t.depthTexture.dispose(); t.dispose(); }
    skyRT.dispose();
    U.uShG.value = this.groundRT.texture; U.uShD.value = this.depthRT.depthTexture; U.uShRange.value = cam.far - cam.near; U.uShM.value.copy(M);
    U.uShRect.value.set(x0, z0, 1 / W, 1 / D); U.uShOn.value = 1;
    this.sun = sun.clone();
  }
  /** Add (sign 1) or take away (−1) the pools of light under street lamps [{ x, z (city), h, r, k }] in the map's alpha. */
  lamps(list, sign = 1) {
    if (!list.length) return; const { x0, z0, x1, z1 } = this.rect, W = x1 - x0, D = z1 - z0, n = list.length, P = new Float32Array(n * 12), Q = new Float32Array(n * 16), I = []; const C = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    list.forEach((l, i) => { C.forEach(([a, b], j) => { P.set([((l.x + a * l.r - x0) / W) * 2 - 1, ((l.z + 3000 + b * l.r - z0) / D) * 2 - 1, 0], (i * 4 + j) * 3); Q.set([a * l.r, b * l.r, l.h, l.k], (i * 4 + j) * 4); }); I.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3); });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('q', new THREE.BufferAttribute(Q, 4)); g.setIndex(I);
    this.lampMat ||= new THREE.ShaderMaterial({
      vertexShader: 'attribute vec4 q; varying vec4 vQ; void main() { vQ = q; gl_Position = vec4(position.xy, 0.0, 1.0); }', depthTest: false, depthWrite: false, side: THREE.DoubleSide, transparent: true,
      fragmentShader: 'varying vec4 vQ; uniform float R; void main() { float d2 = dot(vQ.xy, vQ.xy), h2 = vQ.z * vQ.z, c = h2 / (h2 + d2), r = sqrt(d2) / (vQ.z * 1.45); gl_FragColor = vec4(0.0, 0.0, 0.0, vQ.w * 0.8 * c * sqrt(c) * (1.0 - smoothstep(0.55, 1.0, r))); }', uniforms: { R: { value: 1 } },
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.lampMat.blendEquationAlpha = sign > 0 ? THREE.AddEquation : THREE.ReverseSubtractEquation; const m = new THREE.Mesh(g, this.lampMat), s = new THREE.Scene(), r = this.r, ac = r.autoClear, prt = r.getRenderTarget(); m.frustumCulled = false; s.add(m);
    r.autoClear = false; r.setRenderTarget(this.groundRT); r.render(s, this.qc); r.setRenderTarget(prt); r.autoClear = ac; g.dispose();
  }
  /** k: how bright the street lamps are (0 = off). */
  lampLight(k) { U.uShLamp.value.set(1.0, .60, .27).multiplyScalar(k * 5.2); }
  focus(p, r0, r1) { U.uShFocus.value.set(p.x, p.z, r0, r1); }
  enable(on) { U.uShOn.value = on ? 1 : 0; }
}
