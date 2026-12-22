// Windows with rooms behind them. Every pane knows the size of the room it belongs to; the shader follows the line of
// sight through the glass and finds the wall, floor or ceiling it hits, so rooms have real depth without any geometry.
import * as THREE from 'three';
import { cityLit } from './shade.js';

export const glassUniforms = { uLit: { value: 0.12 }, uRoomGain: { value: 1 }, uDayIn: { value: 1 } }; // share of rooms with the lamps on; brightness; daylight coming in

const ROOM = /* glsl */`
uniform float uLit, uRoomGain, uDayIn;
varying vec2 vRU; flat varying vec4 vRoom; varying vec3 vRay;
float gh(float n) { return fract(sin(n * 91.345) * 47453.5453); }
float gh2(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
vec3 pal(float k) { return 0.5 + 0.5 * cos(6.2832 * (k + vec3(0.0, 0.33, 0.67))); }
// stocked shelves on a wall: q in metres
vec3 shelves(vec2 q, float sd, float det) {
  float row = floor(q.y / 0.44), fy = fract(q.y / 0.44); float w = 0.13 + 0.16 * gh(row + sd), col = floor(q.x / w), fx = fract(q.x / w);
  float id = gh2(vec2(col + sd * 7.0, row)); float tall = 0.45 + 0.4 * gh2(vec2(col, row + sd));
  vec3 good = mix(vec3(0.50, 0.42, 0.33), pal(id), 0.24) * (0.35 + 0.65 * gh(id * 9.0)); float on = step(0.12, fx) * step(fx, 0.93) * step(0.1, fy) * step(fy, tall) * step(0.14, id);
  vec3 c = mix(vec3(0.17, 0.12, 0.08), good, on); c = mix(c, vec3(0.42, 0.33, 0.24), step(fy, 0.08));
  return mix(vec3(0.33, 0.27, 0.21), c, det);
}
vec3 interior(out float bright) {
  vec3 rd = normalize(vRay); rd.z = max(rd.z, 0.03); vec3 sz = vRoom.xyz, ro = vec3(vRU, 0.0);
  vec3 t3 = (step(vec3(0.0), rd) * sz - ro) / (rd + vec3(1e-5)); float t = min(t3.x, min(t3.y, t3.z)); vec3 p = clamp(ro + rd * t, vec3(0.0), sz);
  float kind = floor(vRoom.w / 100.0), sd = mod(vRoom.w, 100.0), h0 = gh(sd), h1 = gh(sd + 11.0), h2 = gh(sd + 23.0), h3 = gh(sd + 37.0);
  float px = max(length(dFdx(vRU)), length(dFdy(vRU))), det = 1.0 - smoothstep(0.02, 0.09, px);
  bool back = t == t3.z, flr = t == t3.y && rd.y < 0.0, ceil_ = t == t3.y && rd.y > 0.0; float depth = p.z / sz.z;
  bright = step(1.0 - uLit, h3); vec3 c, lamp = vec3(1.0, 0.80, 0.52);
  if (kind < 0.5) { // homes
    vec3 wall = mix(vec3(0.62, 0.58, 0.52), 0.55 + 0.25 * pal(h0), 0.35); c = wall;
    if (flr) c = vec3(0.30, 0.20, 0.13) * (0.85 + 0.25 * det * step(0.5, fract(p.x * 4.0)));
    else if (ceil_) c = vec3(0.72, 0.70, 0.66);
    else if (back) { vec2 q = p.xy - vec2(sz.x * (0.3 + 0.4 * h1), 1.65); float pic = step(abs(q.x), 0.42) * step(abs(q.y), 0.3); c = mix(c, 0.3 + 0.4 * pal(h2), pic); float dr = step(abs(p.x - sz.x * (0.85 - 0.7 * h2)), 0.42) * step(p.y, 2.05); c = mix(c, vec3(0.42, 0.33, 0.25), dr * step(0.4, h1)); float so = step(p.y, 0.8) * step(abs(p.x - sz.x * 0.45), 0.9); c = mix(c, 0.25 + 0.25 * pal(h0 + 0.4), so * step(h1, 0.6)); }
    else { float bk = step(p.y, 1.9) * step(abs(p.z - sz.z * 0.55), 0.75) * step(0.45, h2); c = mix(c, shelves(p.zy, sd, det) * 0.9, bk); }
  } else if (kind < 1.5) { // offices
    c = vec3(0.60, 0.61, 0.60); if (flr) c = mix(vec3(0.24, 0.26, 0.30), vec3(0.32, 0.27, 0.22), step(0.6, h0));
    else if (ceil_) { vec2 g = abs(fract(vec2(p.x / 2.4, p.z / 1.8)) - 0.5); float pn = step(g.x, 0.36) * step(g.y, 0.11); c = vec3(0.66) + pn * vec3(0.9, 0.95, 1.0) * (0.25 + 1.3 * bright); }
    else if (p.y < 1.15) { float dk = step(0.72, p.y) * step(p.y, 0.79); c = mix(vec3(0.33, 0.30, 0.27), vec3(0.62, 0.55, 0.45), dk); } else if (back) c = mix(c, 0.35 + 0.3 * pal(h1), step(abs(p.x - sz.x * 0.5), sz.x * 0.22) * step(p.y, 2.3));
    lamp = vec3(0.92, 0.97, 1.0);
  } else if (kind < 2.5) { // shops: always lit
    bright = 1.0; c = mix(vec3(0.70, 0.62, 0.50), 0.45 + 0.3 * pal(h0), 0.4);
    if (flr) { vec2 g = floor(p.xz / 0.5); c = mix(vec3(0.42, 0.38, 0.33), vec3(0.55, 0.51, 0.45), det * mod(g.x + g.y, 2.0)); }
    else if (ceil_) { vec2 g = abs(fract(vec2(p.x / 1.8, p.z / 1.6)) - 0.5); c = vec3(0.62, 0.59, 0.54) + smoothstep(0.16, 0.08, length(g)) * vec3(2.2, 1.9, 1.5); }
    else if (p.y < 2.35) c = shelves(back ? p.xy : p.zy, sd, det); else c = mix(c, 0.35 + 0.35 * pal(h2), 0.6);
    // a counter standing in the room
    float zc = sz.z * 0.42, tc = (zc - ro.z) / rd.z; vec3 q = ro + rd * tc; if (tc < t && q.y < 0.95 && q.x > sz.x * 0.2 && q.x < sz.x * 0.62) { c = mix(vec3(0.40, 0.28, 0.19), 0.35 + 0.3 * pal(h1 + 0.2), 0.3) * (q.y > 0.88 ? 1.5 : 1.0); depth = 0.42; }
    // things on show behind the glass
    float zd = 0.55, td = zd / rd.z; q = ro + rd * td; if (td < t) { float cell = floor(q.x / 0.62), fx = fract(q.x / 0.62) - 0.5, hh = 0.18 + 0.55 * gh2(vec2(cell, sd)), wd = 0.16 + 0.12 * gh2(vec2(cell, sd + 3.0)); if (abs(fx) * 0.62 < wd && q.y - 0.55 < hh && gh2(vec2(cell, sd + 9.0)) > 0.3) { c = mix(vec3(0.52, 0.46, 0.40), pal(gh2(vec2(cell, sd + 5.0))), 0.28) * (0.65 + 0.35 * smoothstep(-0.5, 0.5, fx)); depth = 0.05; } else if (q.y < 0.55) { c = vec3(0.45, 0.36, 0.28); depth = 0.05; } }
  } else { // lobbies
    bright = 1.0; c = vec3(0.62, 0.56, 0.47); if (flr) c = vec3(0.46, 0.43, 0.38) * (0.9 + 0.15 * det * step(0.5, fract(p.x * 0.8)) ); else if (ceil_) { vec2 g = abs(fract(p.xz / 2.2) - 0.5); c = vec3(0.6, 0.57, 0.5) + smoothstep(0.12, 0.05, length(g)) * vec3(2.0, 1.7, 1.2); }
    else if (back) { c = mix(vec3(0.34, 0.24, 0.17), vec3(0.42, 0.30, 0.21), step(0.5, fract(p.x * 1.4))); float el = step(abs(abs(p.x - sz.x * 0.5) - 1.1), 0.55) * step(p.y, 2.3); c = mix(c, vec3(0.55, 0.52, 0.46), el); }
  }
  float day = mix(kind < 1.5 ? 0.34 : 0.5, kind < 1.5 ? 0.05 : 0.14, sqrt(depth)); vec3 lit = vec3(day * uDayIn) * vec3(0.9, 0.97, 1.06) + lamp * bright * (kind > 1.5 ? 0.5 : 0.42); c *= lit;
  // curtains and blinds just behind the pane
  if (kind < 1.5) {
    float cx = clamp((vRU.x - 0.8) / max(0.4, sz.x - 1.6), 0.0, 1.0), cy = (vRU.y - 0.8) / max(0.5, sz.y - 1.1);
    vec3 drape = vec3(uDayIn) + lamp * bright * (1.0 - uDayIn) * 1.5;
    if (kind < 0.5) { float a = h2 > 0.88 ? 0.52 : 0.08 + 0.2 * h2; float dr = step(min(cx, 1.0 - cx), a) * step(0.22, h0); vec3 cc = mix(vec3(0.80, 0.77, 0.70), 0.5 + 0.3 * pal(h1), 0.35) * (0.74 + 0.26 * mix(1.0, sin(cx * 90.0 + h0 * 6.0), 0.5 * det)); c = mix(c, cc * 0.40 * drape, dr); }
    else { float dn = h1 > 0.55 ? 0.0 : h2 * 0.75; float bl = step(1.0 - dn, cy); c = mix(c, vec3(0.62, 0.63, 0.62) * (0.62 + 0.2 * mix(0.5, step(0.4, fract(vRU.y * 22.0)), det)) * 0.62 * drape, bl); }
  }
  return c * uRoomGain;
}`;

export function glassMaterial({ env = 1.0 } = {}) {
  const m = new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.06, metalness: 0, envMapIntensity: env });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, glassUniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 room; varying vec2 vRU; flat varying vec4 vRoom; varying vec3 vRay;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 gw = vec4(transformed, 1.0); vec3 gn = objectNormal;
        #ifdef USE_BATCHING
          gw = batchingMatrix * gw; gn = mat3(batchingMatrix) * gn;
        #endif
        gw = modelMatrix * gw; gn = normalize(mat3(modelMatrix) * gn); vec3 gu = vec3(gn.z, 0.0, -gn.x), gv = gw.xyz - cameraPosition; vRay = vec3(dot(gv, gu), gv.y, -dot(gv, gn)); vRU = uv; vRoom = room; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${ROOM}`)
      .replace('#include <emissivemap_fragment>', 'float lampOn; vec3 inside = interior(lampOn);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor = vec3(0.12, 0.13, 0.135);')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n{ float fr = 0.10 + 0.90 * pow(1.0 - saturate(dot(normal, geometryViewDir)), 5.0); totalEmissiveRadiance += inside * (1.0 - fr) * vec3(0.86, 0.95, 0.93) * 0.8; }');
  };
  m.customProgramCacheKey = () => 'cityGlass';
  return cityLit(m);
}
