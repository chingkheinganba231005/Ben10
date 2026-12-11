import * as THREE from 'three';
import { fbm, smoothstep, lerp } from '../core/noise.js';
import { WORLD_SIZE, TERRAIN_RES, CAMP, CRASH, CRASH_RADIUS, TRAIL, ROAD, ROAD_EXT, distToPolyline, closestOnPolyline } from './layout.js';

const N = TERRAIN_RES + 1;
const HALF = WORLD_SIZE / 2;
const CELL = WORLD_SIZE / TERRAIN_RES;

function rawHeight(x, z, dExt) {
  let h = fbm(x * 0.0075 + 3.1, z * 0.0075 - 1.7, 5) * 16 + fbm(x * 0.035, z * 0.035, 3) * 1.6;
  // enclosing hills at the edges of the playable valley, with a pass cut for the road
  const r = Math.hypot(x, z + 40);
  h += smoothstep(110, 175, r) * 26 * (1 - 0.75 * (1 - smoothstep(6, 40, dExt)));
  return h;
}

function baseHeight(x, z) {
  const [cx, cz, dExt] = closestOnPolyline(x, z, ROAD_EXT);
  let h = rawHeight(x, z, dExt);
  // the outer road is graded flat across its width
  if (dExt < 6.5) h = lerp(rawHeight(cx, cz, 0), h, smoothstep(2.2, 6.5, dExt));
  // gentle flattening of the campsite clearing
  const dc = Math.hypot(x - CAMP.x, z - CAMP.y);
  const campH = fbm(3.1, -1.7, 5) * 16 * 0.6;
  h = lerp(campH, h, smoothstep(13, 34, dc));
  // trail: soften the micro detail
  const dt = Math.min(distToPolyline(x, z, TRAIL), distToPolyline(x, z, ROAD), distToPolyline(x, z, ROAD_EXT));
  h -= (1 - smoothstep(0, 3.5, dt)) * 0.15;
  // flatten crash site surroundings so the crater reads well
  const dk = Math.hypot(x - CRASH.x, z - CRASH.y);
  const crashH = fbm(CRASH.x * 0.0075 + 3.1, CRASH.y * 0.0075 - 1.7, 5) * 16;
  h = lerp(crashH, h, smoothstep(12, 30, dk));
  return h;
}

function craterOffset(x, z) {
  const d = Math.hypot(x - CRASH.x, z - CRASH.y);
  const R = CRASH_RADIUS;
  let o = 0;
  if (d < R) { const t = d / R; o -= 2.6 * (1 - t * t) * (1 - t * t * 0.3); }
  o += 0.95 * Math.exp(-Math.pow((d - R) / 2.6, 2));
  // gouge: a furrow from the impact direction (meteor came from the north-east)
  const ang = Math.atan2(z - CRASH.y, x - CRASH.x);
  const dir = Math.atan2(1, 0.6);
  const da = Math.abs(((ang - dir + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
  o -= (1 - smoothstep(0.0, 0.35, da)) * (1 - smoothstep(R, R * 2.4, d)) * smoothstep(R * 0.6, R, d) * 0.9;
  return o;
}

export class Terrain {
  constructor(textures) {
    this.crater = false;
    this.heights = new Float32Array(N * N);
    this.splat = new Uint8Array(N * N * 4);
    this._build(textures);
  }

  _computeHeights() {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = -HALF + i * CELL, z = -HALF + j * CELL;
      let h = baseHeight(x, z);
      if (this.crater) h += craterOffset(x, z);
      this.heights[j * N + i] = h;
    }
  }

  _computeSplat() {
    const s = this.splat;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = -HALF + i * CELL, z = -HALF + j * CELL, k = (j * N + i) * 4;
      const dt = Math.min(distToPolyline(x, z, TRAIL), distToPolyline(x, z, ROAD) * 0.8, distToPolyline(x, z, ROAD_EXT) * 0.8);
      const dc = Math.hypot(x - CAMP.x, z - CAMP.y);
      const n1 = fbm(x * 0.15, z * 0.15, 3);
      let dirt = Math.max(1 - smoothstep(0.9 + n1 * 0.6, 2.4 + n1, dt), (1 - smoothstep(5 + n1 * 3, 11 + n1 * 3, dc)) * 0.92);
      dirt = Math.min(1, dirt);
      let leaves = smoothstep(-0.05, 0.25, fbm(x * 0.05 + 10, z * 0.05, 4)) * (1 - dirt);
      let burned = 0;
      if (this.crater) {
        const dk = Math.hypot(x - CRASH.x, z - CRASH.y);
        burned = 1 - smoothstep(CRASH_RADIUS * (0.9 + n1 * 0.4), CRASH_RADIUS * (2.0 + n1 * 0.6), dk);
      }
      let grass = (1 - dirt) * (1 - burned) * (0.55 + 0.45 * smoothstep(-0.3, 0.3, fbm(x * 0.03 - 7, z * 0.03, 3)));
      grass *= 1 - leaves * 0.5;
      s[k] = dirt * 255; s[k + 1] = leaves * 255; s[k + 2] = burned * 255; s[k + 3] = grass * 255;
    }
  }

  _build(tex) {
    this._computeHeights();
    this._computeSplat();

    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, TERRAIN_RES, TERRAIN_RES);
    geo.rotateX(-Math.PI / 2);
    this.geometry = geo;
    this._applyHeightsToGeometry();

    this.splatTex = new THREE.DataTexture(this.splat, N, N, THREE.RGBAFormat);
    this.splatTex.magFilter = THREE.LinearFilter; this.splatTex.minFilter = THREE.LinearFilter;
    this.splatTex.needsUpdate = true;

    const half = new Uint16Array(N * N);
    for (let i = 0; i < N * N; i++) half[i] = THREE.DataUtils.toHalfFloat(this.heights[i]);
    this.heightTex = new THREE.DataTexture(half, N, N, THREE.RedFormat, THREE.HalfFloatType);
    this.heightTex.magFilter = THREE.LinearFilter; this.heightTex.minFilter = THREE.LinearFilter;
    this.heightTex.needsUpdate = true;
    this._halfHeights = half;

    const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 0.35 });
    const uniforms = {
      tGroundD: { value: tex.ground.d }, tGroundN: { value: tex.ground.n },
      tLeavesD: { value: tex.leaves.d }, tLeavesN: { value: tex.leaves.n },
      tDirtD: { value: tex.dirt.d }, tDirtN: { value: tex.dirt.n },
      tBurnD: { value: tex.burn.d }, tBurnN: { value: tex.burn.n },
      tSplat: { value: this.splatTex },
      uWorld: { value: WORLD_SIZE },
      uEmber: { value: 0 }, uTime: { value: 0 },
    };
    this.uniforms = uniforms;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNormal;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;\nvWNormal = normalize(mat3(modelMatrix) * objectNormal);');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWPos; varying vec3 vWNormal;
          uniform sampler2D tGroundD, tGroundN, tLeavesD, tLeavesN, tDirtD, tDirtN, tBurnD, tBurnN, tSplat;
          uniform float uWorld, uEmber, uTime;
          float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
          float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
            return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
          vec4 gSplat; vec3 gNormalW; float gRough;
        `)
        .replace('#include <map_fragment>', `
          vec2 suv = (vWPos.xz + uWorld*0.5) / uWorld;
          gSplat = texture2D(tSplat, suv);
          float macro = vnoise(vWPos.xz * 0.045) * 0.6 + vnoise(vWPos.xz * 0.21) * 0.4;
          vec2 uvA = vWPos.xz / 3.2;
          vec2 uvB = vWPos.xz / 7.7 + vec2(0.37, 0.71);
          float blendAB = smoothstep(0.35, 0.65, macro);
          vec3 cG = mix(texture2D(tGroundD, uvA).rgb, texture2D(tGroundD, uvB).rgb, blendAB);
          vec3 cL = texture2D(tLeavesD, vWPos.xz / 2.6).rgb;
          vec3 cD = texture2D(tDirtD, vWPos.xz / 3.0).rgb;
          vec3 cB = texture2D(tBurnD, vWPos.xz / 3.5).rgb;
          vec3 nG = texture2D(tGroundN, uvA).xyz * 2. - 1.;
          vec3 nL = texture2D(tLeavesN, vWPos.xz / 2.6).xyz * 2. - 1.;
          vec3 nD = texture2D(tDirtN, vWPos.xz / 3.0).xyz * 2. - 1.;
          vec3 nB = texture2D(tBurnN, vWPos.xz / 3.5).xyz * 2. - 1.;
          // height-aware blending gives crisp, natural transitions
          float wL = smoothstep(0.0, 1.0, gSplat.g * 1.4 - (1.0 - dot(cL, vec3(.33))) * 0.6);
          float wD = smoothstep(0.05, 0.75, gSplat.r + (dot(cD, vec3(.33)) - 0.4) * 0.5);
          float wB = smoothstep(0.05, 0.8, gSplat.b);
          vec3 col = mix(cG, cL, wL); vec3 nrm = normalize(mix(nG, nL, wL));
          col = mix(col, cD, wD); nrm = normalize(mix(nrm, nD, wD));
          col = mix(col, cB * 0.55, wB); nrm = normalize(mix(nrm, nB, wB));
          // macro color variation: mossy green patches + darker damp areas
          col *= mix(vec3(0.82, 0.9, 0.78), vec3(1.08, 1.02, 0.94), macro);
          col = mix(col, col * vec3(0.75, 0.95, 0.6), gSplat.a * 0.35 * (1.0 - wD));
          // glowing embers in burned ground
          float crack = 1.0 - abs(vnoise(vWPos.xz * 3.6) * 2.0 - 1.0); // ridged noise -> thin glowing cracks
          float patchM = smoothstep(0.58, 0.85, vnoise(vWPos.xz * 0.32 + 4.7)); // only some patches still smoulder
          float ember = pow(crack, 42.0) * patchM * (0.5 + 0.5 * vnoise(vWPos.xz * 0.6 + uTime * 0.35)) * wB * wB * uEmber;
          diffuseColor.rgb *= col * vec3(0.62, 0.64, 0.6);
          gRough = mix(0.92, 0.78, wL) ;
          totalEmissiveRadiance += vec3(1.0, 0.3, 0.04) * ember * 1.8;
          vec3 N0 = normalize(vWNormal);
          vec3 T0 = normalize(vec3(1.0, 0.0, 0.0) - N0 * N0.x);
          vec3 B0 = cross(N0, T0);
          gNormalW = normalize(T0 * nrm.x * 1.3 - B0 * nrm.y * 1.3 + N0 * nrm.z);
        `)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gNormalW, 0.0)).xyz);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>');
      // emissive is declared before map_fragment, so move the ember line after it is initialised
      sh.fragmentShader = sh.fragmentShader.replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive;');
    };
    // ensure totalEmissiveRadiance exists before map_fragment: it is declared in the main() preamble in r15x+
    this.material = mat;
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.receiveShadow = true;
    this.mesh.name = 'terrain';
  }

  _applyHeightsToGeometry() {
    const pos = this.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, this.heights[i]);
    pos.needsUpdate = true;
    this.geometry.computeVertexNormals();
    this.geometry.computeBoundingSphere();
    this.geometry.computeBoundingBox();
  }

  enableCrater() {
    this.crater = true;
    this._computeHeights();
    this._computeSplat();
    this._applyHeightsToGeometry();
    for (let i = 0; i < N * N; i++) this._halfHeights[i] = THREE.DataUtils.toHalfFloat(this.heights[i]);
    this.heightTex.needsUpdate = true;
    this.splatTex.needsUpdate = true;
  }

  /** Paint scorch marks into the splat map (b channel) and remove grass (a channel). */
  scorch(x, z, radius, amount = 1) {
    const i0 = Math.floor((x - radius + HALF) / CELL), i1 = Math.ceil((x + radius + HALF) / CELL);
    const j0 = Math.floor((z - radius + HALF) / CELL), j1 = Math.ceil((z + radius + HALF) / CELL);
    for (let j = Math.max(0, j0); j <= Math.min(N - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(N - 1, i1); i++) {
      const wx = -HALF + i * CELL, wz = -HALF + j * CELL;
      const d = Math.hypot(wx - x, wz - z) / radius;
      if (d > 1) continue;
      const k = (j * N + i) * 4, f = (1 - d * d) * amount;
      this.splat[k + 2] = Math.min(255, this.splat[k + 2] + f * 255);
      this.splat[k + 3] = Math.max(0, this.splat[k + 3] - f * 255);
    }
    this.splatTex.needsUpdate = true;
  }

  heightAt(x, z) {
    const fx = (x + HALF) / CELL, fz = (z + HALF) / CELL;
    const i = Math.max(0, Math.min(N - 2, Math.floor(fx))), j = Math.max(0, Math.min(N - 2, Math.floor(fz)));
    const u = Math.min(1, Math.max(0, fx - i)), v = Math.min(1, Math.max(0, fz - j));
    const h = this.heights;
    // match the triangle split of PlaneGeometry (a=(i,j) b=(i,j+1) c=(i+1,j+1) d=(i+1,j); tris abd, bcd)
    const h00 = h[j * N + i], h10 = h[j * N + i + 1], h01 = h[(j + 1) * N + i], h11 = h[(j + 1) * N + i + 1];
    if (u + v <= 1) return h00 + (h10 - h00) * u + (h01 - h00) * v;
    return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
  }

  normalAt(x, z, out = new THREE.Vector3()) {
    const e = 0.5;
    return out.set(this.heightAt(x - e, z) - this.heightAt(x + e, z), 2 * e, this.heightAt(x, z - e) - this.heightAt(x, z + e)).normalize();
  }

  splatAt(x, z) {
    const i = Math.round((x + HALF) / CELL), j = Math.round((z + HALF) / CELL);
    const k = (Math.max(0, Math.min(N - 1, j)) * N + Math.max(0, Math.min(N - 1, i))) * 4;
    return { dirt: this.splat[k] / 255, leaves: this.splat[k + 1] / 255, burned: this.splat[k + 2] / 255, grass: this.splat[k + 3] / 255 };
  }
}
