// Streets and blocks: asphalt with painted markings, raised blocks with rounded kerbs, pavements, and whatever each
// block's inside is made of (paving, lawn, yard). Three meshes for the whole city.
import * as THREE from 'three';
import { CURB, CORNER, NODES, SEGS, BLOCKS, AVES, STS, STUBS, QUAY_X, QUAY_Z, WEST_X, NORTH_Z, SW_Z, YARD_X, WATER_Y, FAIR_X } from './plan.js';
import { PERTURB } from './texarray.js';
import { cityLit } from './shade.js';

/** Layers of the ground texture array (tools/city/pack_textures.py) and how many metres one tile covers. */
export const G = { grass: 0, lawn: 1, forest: 2, rock: 3, sand: 4, gravel: 5, paving: 6, granite: 7, brick: 8, asphalt: 9, concrete: 10, deck: 11 };
export const GT = [4, 3.5, 4, 7, 5, 4, 2.6, 3, 2.2, 5, 5, 2.4];

/** Growable mesh of flat-shaded quads and triangles with a texture layer and tint per vertex. */
export class Surf {
  constructor() { this.p = []; this.n = []; this.uv = []; this.t = []; this.i = []; this.v = 0; }
  vert(x, y, z, nx, ny, nz, u, v, l, c) { this.p.push(x, y, z); this.n.push(nx * 127, ny * 127, nz * 127, 0); this.uv.push(u, v); this.t.push(c[0] * 255, c[1] * 255, c[2] * 255, l); return this.v++; }
  tri(a, b, c) { this.i.push(a, b, c); }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  /** Horizontal polygon (convex, any winding) facing up. */
  floor(pts, y, l, c) {
    const T = GT[l], ids = pts.map(([x, z]) => this.vert(x, y, z, 0, 1, 0, x / T, z / T, l, c));
    let a = 0; for (let k = 0; k < pts.length; k++) { const q = pts[(k + 1) % pts.length]; a += pts[k][0] * q[1] - q[0] * pts[k][1]; }
    for (let k = 1; k < ids.length - 1; k++) a > 0 ? this.tri(ids[0], ids[k + 1], ids[k]) : this.tri(ids[0], ids[k], ids[k + 1]);
  }
  rect(x0, z0, x1, z1, y, l, c) { this.floor([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], y, l, c); }
  /** Vertical wall from a to b (x,z), seen from its right-hand side when walking a → b … normal = (dz, -dx). */
  wall(ax, az, bx, bz, y0, y1, l, c) {
    const L = Math.hypot(bx - ax, bz - az), nx = (bz - az) / L, nz = -(bx - ax) / L, T = GT[l], s = (Math.abs(nx) > 0.5 ? az : ax) / T;
    this.quad(this.vert(ax, y0, az, nx, 0, nz, s, y0 / T, l, c), this.vert(ax, y1, az, nx, 0, nz, s, y1 / T, l, c), this.vert(bx, y1, bz, nx, 0, nz, s + L / T, y1 / T, l, c), this.vert(bx, y0, bz, nx, 0, nz, s + L / T, y0 / T, l, c));
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(this.n), 4, true));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('tint', new THREE.BufferAttribute(new Uint8Array(this.t.map((v) => Math.max(0, Math.min(255, v)))), 4));
    g.setIndex(this.v > 65535 ? new THREE.BufferAttribute(new Uint32Array(this.i), 1) : new THREE.BufferAttribute(new Uint16Array(this.i), 1));
    g.computeBoundingSphere(); g.computeBoundingBox(); return g;
  }
}

/** Standard material reading colour/normal/roughness from the two texture arrays; tint.a = layer. */
export function arrayMaterial(tex, { env = 0.6, bump = 1, side = THREE.FrontSide, macro = 0.35, grime = 0, offset = false, veg = false } = {}) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: env, side }); if (offset) Object.assign(m, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tArD = { value: tex.d }; sh.uniforms.tArN = { value: tex.n };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 tint; varying vec2 vArUv; varying vec3 vTint; flat varying float vLay; varying vec3 vArW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvArUv = uv; vTint = tint.rgb / 255.0; vTint *= vTint; vLay = tint.a;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 aw = vec4(transformed, 1.0);
        #ifdef USE_BATCHING
          aw = batchingMatrix * aw;
        #endif
        #ifdef USE_INSTANCING
          aw = instanceMatrix * aw;
        #endif
        vArW = (modelMatrix * aw).xyz; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        precision highp sampler2DArray; uniform sampler2DArray tArD, tArN; varying vec2 vArUv; varying vec3 vTint; flat varying float vLay; varying vec3 vArW; vec3 arN;\n${PERTURB}`)
      .replace('#include <map_fragment>', `
        vec3 arD = texture(tArD, vec3(vArUv, vLay)).rgb; arN = texture(tArN, vec3(vArUv, vLay)).rgb;
        ${macro ? `{ vec2 mu = abs(vArW.y) > 0.4 ? vec2(vArW.x + vArW.z, vArW.y) : vArW.xz; float mm = texture(tArD, vec3(mu * 0.031, 7.0)).g + texture(tArD, vec3(mu * 0.0083 + 0.37, 7.0)).g; arD *= mix(1.0, mm * ${grime ? '0.92' : '3.0'}, ${macro.toFixed(2)}); }` : ''}
        ${grime ? `{ float base = smoothstep(2.2, 0.0, vArW.y) * step(0.0, vArW.y); arD *= 1.0 - ${grime.toFixed(2)} * base * base; }` : ''}
        diffuseColor.rgb *= arD * vTint;`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness * arN.z;${veg ? ' if (vLay < 2.5) roughnessFactor = max(roughnessFactor, 0.94);' : ''}`) // (grass is never shiny)
      .replace('#include <normal_fragment_maps>', `normal = cityBump(normal, -vViewPosition, vArUv, arN.xy, ${bump.toFixed(2)});`);
  };
  m.customProgramCacheKey = () => `arr${bump}${macro}${grime}${veg ? 'v' : ''}`;
  return m;
}

/** World-mapped material for the big flat surfaces (road, pavement) with one full-size texture pair. */
function flatMaterial(tex, tile, { road = false, env = 0.5 } = {}) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: env });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tFD = { value: tex.d }; sh.uniforms.tFN = { value: tex.n };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vFW; ${road ? 'attribute vec4 seg; attribute vec2 mk; varying vec4 vSeg; flat varying vec2 vMk;' : 'attribute float shade; varying float vShade;'}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\nvFW = (modelMatrix * vec4(transformed, 1.0)).xyz; ${road ? 'vSeg = seg; vMk = mk;' : 'vShade = shade;'}`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        uniform sampler2D tFD, tFN; varying vec3 vFW; vec3 fN; float paint = 0.0; ${road ? 'varying vec4 vSeg; flat varying vec2 vMk;' : 'varying float vShade;'}
        float box1(float x, float c, float hw) { float w = max(fwidth(x), 1e-4) * 0.75; return smoothstep(hw + w, hw - w, abs(x - c)) * min(1.0, hw / w); }
        ${PERTURB}`)
      .replace('#include <map_fragment>', `
        vec2 fu = vFW.xz / ${tile.toFixed(2)};
        vec3 fD = texture2D(tFD, fu).rgb; fN = texture2D(tFN, fu).rgb;
        float mA = texture2D(tFD, vFW.xz * 0.021 + 0.31).g, mB = texture2D(tFD, vFW.zx * 0.0057).g;
        ${road ? /* glsl */`
        fD = mix(vec3(dot(fD, vec3(0.3, 0.6, 0.1))), fD, 0.35) * vec3(1.30, 1.27, 1.22);
        fD *= 0.62 + 2.1 * mA + 1.4 * (mB - 0.11);
        float u = vSeg.x, s = vSeg.y, L = vSeg.z, hw = vSeg.w; vec3 pc = vec3(0.70, 0.69, 0.65);
        if (vMk.x > 0.5) {
          float e = min(s, L - s);
          // tyre tracks: a little darker and smoother down each lane; oil drips along the lane middles
          float lane = vMk.x < 1.5 ? abs(abs(u) - 4.0) - 1.9 : abs(u) - (hw - 2.2) * 0.5;
          float tr = smoothstep(0.42, 0.0, abs(abs(lane) - 0.82)); fD *= 1.0 - 0.13 * tr; fN.z *= 1.0 - 0.10 * tr;
          float inC0 = step(0.5, mod(vMk.y, 2.0)), inC1 = step(1.5, vMk.y);       // zebra crossing at this end?
          float d0 = inC0 > 0.5 ? 6.2 : 0.8, d1 = inC1 > 0.5 ? 6.2 : 0.8;
          float mid = step(d0, s) * step(s, L - d1);
          float yel = 0.0;
          if (vMk.x < 1.5) {
            yel = max(box1(u, -0.14, 0.055), box1(u, 0.14, 0.055)) * mid;
            float ds = abs(fract(s / 9.0) - 0.5) * 9.0; paint = box1(abs(u), 4.0, 0.06) * smoothstep(1.55, 1.45, ds) * mid;
            paint = max(paint, box1(abs(u), 4.0, 0.06) * mid * step(e, 18.0));
          } else {
            yel = max(box1(u, -0.12, 0.05), box1(u, 0.12, 0.05)) * mid * step(e, 26.0);
            float dy = abs(fract(s / 9.0) - 0.5) * 9.0; yel = max(yel, box1(u, 0.0, 0.055) * smoothstep(1.55, 1.45, dy) * mid * step(26.0, e));
            // kerb-side parking: a line and ticks, none near the corners
            if (hw > 5.2 && e > 14.0) { float pk = hw - 2.25; float tk = abs(fract((s - 14.0) / 6.2) - 0.0); tk = min(tk, 1.0 - tk) * 6.2; paint = max(box1(abs(u), pk, 0.05) * step(tk, 0.55), smoothstep(0.075, 0.045, tk) * step(pk - 0.05, abs(u))); }
          }
          // zebra bars and the stop line behind them (right-hand traffic)
          float z0 = inC0 * step(1.1, s) * step(s, 4.1), z1 = inC1 * step(1.1, L - s) * step(L - s, 4.1);
          float bars = 1.0 - smoothstep(0.0, max(fwidth(u) / 1.2, 0.02), abs(fract(u / 1.2 + 0.5) - 0.5) - 0.25);
          bars = mix(bars, 0.5, smoothstep(0.35, 0.8, fwidth(u))) * step(abs(u), hw - 0.35);
          paint = max(paint, max(z0, z1) * bars);
          paint = max(paint, inC0 * box1(s, 5.35, 0.2) * step(0.2, u) * step(u, hw - 0.3)); paint = max(paint, inC1 * box1(L - s, 5.35, 0.2) * step(u, -0.2) * step(-hw + 0.3, u));
          paint = max(paint, yel); pc = mix(pc, vec3(0.62, 0.40, 0.055), step(0.01, yel));
        }
        float wear = smoothstep(0.03, 0.17, texture2D(tFD, vFW.xz * 0.19 + 0.13).g * 0.7 + mA * 0.55); paint *= mix(0.42, 1.0, wear);
        fD = mix(fD, pc * (0.7 + 2.2 * fD.g), paint);
        // damp gutter along the kerb
        if (vMk.x > 0.5) { float gt = smoothstep(0.55, 0.05, hw - abs(u)); fD *= 1.0 - 0.28 * gt; }`
    : /* glsl */`
        fD *= 0.72 + 0.75 * mA + 0.45 * (mB - 0.2);
        float gum = texture2D(tFD, vFW.xz * 0.53 + 0.7).r; fD *= mix(1.0, 0.86, smoothstep(0.22, 0.15, gum));
        fD *= vShade;`}
        diffuseColor.rgb *= fD;`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = clamp(roughness * fN.z * ${road ? '0.98' : '1.0'} - paint * 0.2, 0.3, 1.0);`)
      .replace('#include <normal_fragment_maps>', 'normal = cityBump(normal, -vViewPosition, fu, fN.xy, 1.0 - 0.6 * paint);');
  };
  m.customProgramCacheKey = () => (road ? 'cityRoad' : 'cityWalk');
  return cityLit(m);
}

/** Outline of a rectangle with rounded corners, inset per side: list of [x, z], the same count for any inset. */
export function roundRect(b, ix0, ix1, iz0, iz1, r, n = 6) {
  const x0 = b.x0 + ix0, x1 = b.x1 - ix1, z0 = b.z0 + iz0, z1 = b.z1 - iz1, out = [];
  for (const [cx, cz, a0] of [[x1 - r, z1 - r, 0], [x0 + r, z1 - r, 90], [x0 + r, z0 + r, 180], [x1 - r, z0 + r, 270]])
    for (let k = 0; k <= n; k++) { const a = (a0 + 90 * k / n) * Math.PI / 180; out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); }
  return out;
}

const KERB = [0.86, 0.85, 0.83], KERBSIDE = [0.80, 0.79, 0.77];

/**
 * Build the streets and blocks. zones: { [blockId]: { base: [layer, tint], rects: [[x0, z0, x1, z1, layer, tint], …] } }
 * footprints: [{x0,z0,x1,z1}] building bases (ground fully under one is left out).
 */
export function buildGround(tex, zones = {}, footprints = []) {
  const group = new THREE.Group(); group.name = 'cityGround';
  // ---- asphalt
  const P = [], S = [], M = [], I = []; let v = 0;
  const rq = (pts, seg, mk) => { for (let k = 0; k < 4; k++) { P.push(pts[k][0], 0, pts[k][1]); S.push(...seg[k]); M.push(...mk); } I.push(v, v + 2, v + 1, v, v + 3, v + 2); v += 4; };
  for (const g of SEGS) {
    // zebra crossings where another road actually crosses (not at a dead straight pass)
    const cz = (g.from.w || g.from.e || g.from.n || g.from.so ? 1 : 0) + 2, mk = [g.kind, cz], L = g.a1 - g.a0, h = g.hw;
    if (g.along === 'z') rq([[g.c - h, g.a0], [g.c + h, g.a0], [g.c + h, g.a1], [g.c - h, g.a1]], [[-h, 0, L, h], [h, 0, L, h], [h, L, L, h], [-h, L, L, h]], mk);
    else rq([[g.a0, g.c - h], [g.a1, g.c - h], [g.a1, g.c + h], [g.a0, g.c + h]], [[h, 0, L, h], [h, L, L, h], [-h, L, L, h], [-h, 0, L, h]], mk);
  }
  for (const g of STUBS) { const L = g.x1 - g.x0, h = g.hw, a = [g.x0, g.x1], mk = [g.kind, g.x0 > 0 ? 1 : 2]; rq([[a[0], g.z - h], [a[1], g.z - h], [a[1], g.z + h], [a[0], g.z + h]], [[h, 0, L, h], [h, L, L, h], [-h, L, L, h], [-h, 0, L, h]], mk); }
  const Z4 = [[0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1], [0, 0, 1, 1]], plain = (x0, z0, x1, z1) => rq([[x0, z0], [x1, z0], [x1, z1], [x0, z1]], Z4, [0, 0]);
  for (const n of NODES) {
    plain(n.x - n.hx, n.z - n.hz, n.x + n.hx, n.z + n.hz);
    // the wedge between the crossing's corner and the rounded kerb
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const a = n.x + sx * n.hx, b = n.z + sz * n.hz, r = CORNER + .02, N = 6, p = []; for (let k = 0; k <= N; k++) { const t = k / N * Math.PI / 2; p.push([a + sx * (r - Math.sin(t) * r), b + sz * (r - Math.cos(t) * r)]); }
      const b0 = v; for (const [x, z] of [[a, b], ...p]) { P.push(x, 0, z); S.push(0, 0, 1, 1); M.push(0, 0); v++; }
      for (let k = 1; k <= N; k++) { const q = p[k - 1], w = p[k], up = (q[0] - a) * (w[1] - b) - (q[1] - b) * (w[0] - a) < 0; I.push(b0, b0 + k + (up ? 0 : 1), b0 + k + (up ? 1 : 0)); }
    }
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); rg.setAttribute('seg', new THREE.Float32BufferAttribute(S, 4)); rg.setAttribute('mk', new THREE.Float32BufferAttribute(M, 2));
  rg.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); rg.setIndex(I);
  const road = new THREE.Mesh(rg, flatMaterial(tex.road, 4.2, { road: true })); road.name = 'road'; road.receiveShadow = true; group.add(road);

  // ---- blocks: kerb, pavement ring, inside
  const arr = new Surf(), WP = [], WS = [], WI = []; let wv = 0;
  const ring = (A, B, sa, sb) => { // pavement strip between two outlines (A outside)
    const n = A.length, b = wv;
    for (let k = 0; k < n; k++) { WP.push(A[k][0], CURB, A[k][1], B[k][0], CURB, B[k][1]); WS.push(sa, sb); wv += 2; }
    for (let k = 0; k < n; k++) { const i = b + 2 * k, j = b + 2 * ((k + 1) % n); WI.push(i, i + 1, j, j, i + 1, j + 1); }
  };
  const strip = (A, B, y0, y1, l, c0, c1, up) => { // kerb faces and tops
    const n = A.length, T = GT[l];
    for (let k = 0; k < n; k++) {
      const a = A[k], b = A[(k + 1) % n], c = B[(k + 1) % n], d = B[k]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-4) continue;
      const dx = b[0] - a[0], dz = b[1] - a[1], q = Math.hypot(dx, dz), nx = up ? 0 : dz / q, nz = up ? 0 : -dx / q, ny = up ? 1 : 0, s = (a[0] + a[1]) / T;
      arr.quad(arr.vert(a[0], y0, a[1], nx, ny, nz, s, 0, l, c0), arr.vert(d[0], y1, d[1], nx, ny, nz, s, .12, l, c1), arr.vert(c[0], y1, c[1], nx, ny, nz, s + q / T, .12, l, c1), arr.vert(b[0], y0, b[1], nx, ny, nz, s + q / T, 0, l, c0));
    }
  };
  for (const b of BLOCKS) {
    const o = roundRect(b, 0, 0, 0, 0, CORNER), k1 = roundRect(b, .2, .2, .2, .2, CORNER - .2), ri = 0.6;
    const inn = roundRect(b, b.wx0, b.wx1, b.wz0, b.wz1, ri);
    strip(o, o, -0.03, CURB, G.concrete, KERBSIDE, KERB, false); strip(o, k1, CURB, CURB, G.concrete, KERB, KERB, true); ring(k1, inn, 1.0, 0.9);
    // the inside, cut along the zone edges so nothing overlaps
    const z = zones[b.id] || {}, [bl, bc] = z.base || [G.concrete, [.80, .79, .77]], R = z.rects || [];
    const X0 = b.x0 + b.wx0, X1 = b.x1 - b.wx1, Z0 = b.z0 + b.wz0, Z1 = b.z1 - b.wz1;
    const cut = (lo, hi, vals) => [...new Set([lo, hi, ...vals.filter((q) => q > lo + .01 && q < hi - .01)])].sort((p, q) => p - q);
    const fp = footprints.filter((f) => f.solid !== false && f.x1 > X0 && f.x0 < X1 && f.z1 > Z0 && f.z0 < Z1);
    const xs = cut(X0, X1, [...R.flatMap((r) => [r[0], r[2]]), ...fp.flatMap((f) => [f.x0 + .3, f.x1 - .3])]), zs = cut(Z0, Z1, [...R.flatMap((r) => [r[1], r[3]]), ...fp.flatMap((f) => [f.z0 + .3, f.z1 - .3])]);
    for (let i = 1; i < xs.length; i++) for (let j = 1; j < zs.length; j++) {
      const cx = (xs[i - 1] + xs[i]) / 2, cz = (zs[j - 1] + zs[j]) / 2;
      if (fp.some((f) => cx > f.x0 + .3 && cx < f.x1 - .3 && cz > f.z0 + .3 && cz < f.z1 - .3)) continue;
      let l = bl, c = bc; for (const r of R) if (cx > r[0] && cx < r[2] && cz > r[1] && cz < r[3]) { l = r[4]; c = r[5] || [1, 1, 1]; }
      if (l < 0) continue;
      arr.rect(xs[i - 1], zs[j - 1], xs[i], zs[j], CURB, l, c);
    }
  }
  // ---- the strips between the outermost roads and the edge of town: promenade (east), quay (south), verges (west, north)
  const edge = (x0, z0, x1, z1, kerb, sw, l, c) => { // kerb: which side touches the road
    const b = { x0, x1, z0, z1 }, i = { w: 0, e: 0, n: 0, s: 0 }; i[kerb] = 1;
    const seg = { w: [x0, z1, x0, z0], e: [x1, z0, x1, z1], n: [x1, z1, x0, z1], s: [x0, z0, x1, z0] }[kerb];
    const dir = { w: [1, 0], e: [-1, 0], n: [0, -1], s: [0, 1] }[kerb], T = GT[G.concrete];
    const [ax, az, bx, bz] = seg; arr.wall(ax, az, bx, bz, -0.03, CURB, G.concrete, KERBSIDE);
    const kx = ax + dir[0] * .2, kz = az + dir[1] * .2, ex = bx + dir[0] * .2, ez = bz + dir[1] * .2;
    arr.floor([[ax, az], [bx, bz], [ex, ez], [kx, kz]], CURB, G.concrete, KERB);
    const px = ax + dir[0] * sw, pz = az + dir[1] * sw, qx = bx + dir[0] * sw, qz = bz + dir[1] * sw;
    for (const [x, z] of [[kx, kz], [ex, ez], [qx, qz], [px, pz]]) { WP.push(x, CURB, z); WS.push(1); }
    // winding: make it face up whichever side it is
    const up = (ex - kx) * (pz - kz) - (ez - kz) * (px - kx) < 0; WI.push(...(up ? [wv, wv + 1, wv + 2, wv, wv + 2, wv + 3] : [wv, wv + 2, wv + 1, wv, wv + 3, wv + 2])); wv += 4;
    if (l >= 0) { const X0 = kerb === 'w' ? x0 + sw : x0, X1 = kerb === 'e' ? x1 - sw : x1, Z0 = kerb === 's' ? z0 + sw : z0, Z1 = kerb === 'n' ? z1 - sw : z1; if (X1 - X0 > .05 && Z1 - Z0 > .05) arr.rect(X0, Z0, X1, Z1, CURB, l, c); }
  };
  const bay = AVES.find((a) => a.id === 'bay'), ridge = AVES.find((a) => a.id === 'ridge'), alder = AVES.find((a) => a.id === 'alder'), har = STS.find((s) => s.id === 'harbour'), fou = STS.find((s) => s.id === 'foundry'), park = STS.find((s) => s.id === 'park');
  const bx = bay.x + bay.hw, nz = park.z + park.hw, sz = har.z - har.hw, wx = ridge.x - ridge.hw;
  const [tun, br] = STUBS, side = (x0, x1, z, up) => (up ? arr.wall(x1, z, x0, z, -0.03, CURB, G.concrete, KERBSIDE) : arr.wall(x0, z, x1, z, -0.03, CURB, G.concrete, KERBSIDE)); // kerbs along a stub
  edge(bx, sz, QUAY_X, br.z - br.hw, 'w', 4, G.paving, [.98, .97, .95]); edge(bx, br.z + br.hw, QUAY_X, nz, 'w', 4, G.paving, [.98, .97, .95]); side(bx, QUAY_X, br.z - br.hw, true); side(bx, QUAY_X, br.z + br.hw, false); // promenade
  edge(YARD_X, QUAY_Z, FAIR_X, sz, 'n', 4, G.concrete, [.70, .70, .69]);  // harbour yard
  edge(FAIR_X, QUAY_Z, QUAY_X, sz, 'n', 4, -1); for (let x = FAIR_X; x < QUAY_X - .1; x += 8) { const e = Math.min(QUAY_X, x + 8); arr.rect(x, QUAY_Z, x + .5, sz - 4, CURB, G.granite, [.82, .81, .78]); for (let z = QUAY_Z; z < sz - 4.1; z += 8) { const f = Math.min(sz - 4, z + 8); arr.rect(x + .5, z, e, z + .5, CURB, G.granite, [.82, .81, .78]); arr.rect(x + .5, z + .5, e, f, CURB, G.brick, [.96, .90, .85]); } } // the fairground at the point
  edge(wx - 4, fou.z - fou.hw, wx, tun.z - tun.hw, 'e', 4, -1); edge(wx - 4, tun.z + tun.hw, wx, nz, 'e', 4, -1); side(wx - 4, wx, tun.z - tun.hw, true); side(wx - 4, wx, tun.z + tun.hw, false); // west verge
  edge(wx - 4, nz, QUAY_X, nz + 4, 's', 4, -1);                           // north verge (the park begins behind it)
  edge(wx, fou.z - fou.hw - 4, alder.x - alder.hw, fou.z - fou.hw, 'n', 4, -1); // foundry street's south side
  edge(alder.x - alder.hw - 4, sz, alder.x - alder.hw, fou.z - fou.hw - 4, 'e', 4, -1);
  // sea walls: stone face down to the water, a broad coping stone on top
  const stone = [.74, .73, .71];
  arr.wall(QUAY_X, nz + 4, QUAY_X, br.z + br.hw, WATER_Y - 3, CURB, G.granite, stone); arr.wall(QUAY_X, br.z + br.hw, QUAY_X, br.z - br.hw, WATER_Y - 3, 0, G.granite, stone); arr.wall(QUAY_X, br.z - br.hw, QUAY_X, QUAY_Z, WATER_Y - 3, CURB, G.granite, stone); arr.wall(QUAY_X, QUAY_Z, YARD_X, QUAY_Z, WATER_Y - 3, CURB, G.granite, stone);
  const walk = new THREE.BufferGeometry();
  walk.setAttribute('position', new THREE.Float32BufferAttribute(WP, 3)); walk.setAttribute('shade', new THREE.Float32BufferAttribute(WS, 1));
  walk.setAttribute('normal', new THREE.Float32BufferAttribute(WP.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); walk.setIndex(WI);
  const wm = new THREE.Mesh(walk, flatMaterial(tex.walk, 3.4)); wm.name = 'pavement'; wm.receiveShadow = true; group.add(wm);
  const am = new THREE.Mesh(arr.build(), cityLit(arrayMaterial(tex.ground, { macro: 0.3, veg: true }))); am.name = 'blocks'; am.receiveShadow = true; group.add(am);
  return group;
}
