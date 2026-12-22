// Windows with rooms behind them. Every pane knows the size of the room it belongs to; the shader follows the line of
// sight through the glass and finds the wall, floor or ceiling it hits, so rooms have real depth without any geometry.
import * as THREE from 'three';
import { cityLit } from './shade.js';

export const glassUniforms = { uLit: { value: 0.12 }, uRoomGain: { value: 1 }, uDayIn: { value: 1 }, uHoleN: { value: 0 }, uHole: { value: Array.from({ length: 10 }, () => new THREE.Vector4(0, -99, 0, 1)) } }; // share of rooms with the lamps on; brightness; daylight coming in

const ROOM = /* glsl */`
uniform float uLit, uRoomGain, uDayIn;
varying vec2 vRU; flat varying vec4 vRoom; varying vec3 vRay;
float gh(float n) { return fract(sin(n * 91.345) * 47453.5453); }
float gh2(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
vec3 pal(float k) { return 0.5 + 0.5 * cos(6.2832 * (k + vec3(0.0, 0.33, 0.67))); }
vec3 mut(float k) { float i = floor(fract(k) * 8.0); return i < 1.0 ? vec3(0.30, 0.065, 0.05) : i < 2.0 ? vec3(0.07, 0.17, 0.11) : i < 3.0 ? vec3(0.055, 0.09, 0.20) : i < 4.0 ? vec3(0.52, 0.34, 0.09) : i < 5.0 ? vec3(0.07, 0.22, 0.24) : i < 6.0 ? vec3(0.46, 0.19, 0.09) : i < 7.0 ? vec3(0.62, 0.55, 0.43) : vec3(0.20, 0.17, 0.16); } // a few colours that go together
// stocked shelves on a wall: q in metres
vec3 shelves(vec2 q, float sd, float det) {
  float row = floor(q.y / 0.44), fy = fract(q.y / 0.44); float w = 0.13 + 0.16 * gh(row + sd), col = floor(q.x / w), fx = fract(q.x / w);
  float id = gh2(vec2(col + sd * 7.0, row)); float tall = 0.45 + 0.4 * gh2(vec2(col, row + sd));
  vec3 good = mix(vec3(0.46, 0.39, 0.31), mut(id * 6.0) * 1.35, 0.62) * (0.45 + 0.75 * gh(id * 9.0)); float on = step(0.12, fx) * step(fx, 0.93) * step(0.1, fy) * step(fy, tall) * step(0.14, id);
  vec3 c = mix(vec3(0.17, 0.12, 0.08), good, on); c = mix(c, vec3(0.42, 0.33, 0.24), step(fy, 0.08));
  return mix(vec3(0.33, 0.27, 0.21), c, det);
}
float gPx; // size of a pixel on the pane, in metres
float bx(vec2 p, vec2 b) { vec2 d = abs(p) - b; return (1.0 - smoothstep(-gPx, gPx, d.x)) * (1.0 - smoothstep(-gPx, gPx, d.y)); }
float ci(vec2 p, float r) { return 1.0 - smoothstep(r - gPx, r + gPx, length(p)); }
float planks(float x, float w, float det) { return 1.0 - 0.22 * det * step(fract(x / w), 0.07) + 0.12 * det * (gh(floor(x / w)) - 0.5); }
// one upright plane inside the room at depth z: where the line of sight meets it, and whether it is in front of the wall
float rayBox(vec3 o, vec3 d, vec3 b, out vec3 n) { vec3 m = 1.0 / d, k = abs(m) * b, a = -m * o - k, z = -m * o + k; float t0 = max(max(a.x, a.y), a.z), t1 = min(min(z.x, z.y), z.z); n = -sign(d) * step(a.yzx, a.xyz) * step(a.zxy, a.xyz); return t0 > t1 || t1 < 0.0 ? 1e9 : t0; }
#define BOX(at, half_, id_) q = rayBox(o - at, rd, half_, n); if (q < best) { best = q; nb = n; m = id_; }
bool upright(vec3 ro, vec3 rd, float z, float t, vec3 sz, out vec3 q) { float k = z / rd.z; q = ro + rd * k; return k < t && q.x > 0.15 && q.x < sz.x - 0.15; }
void pendants(vec3 ro, vec3 rd, float t, vec3 sz, float z, float w, vec3 shade, inout vec3 c, inout vec3 glow, inout float depth) {
  vec3 q; if (!upright(ro, rd, z, t, sz, q) || q.y < 1.9) return; float f = (fract(q.x / w) - 0.5) * w;
  float cord = bx(vec2(f, q.y - 3.0), vec2(0.007, 0.62)), wd = 0.055 + (2.42 - q.y) * 0.62, sh = bx(vec2(f, q.y - 2.32), vec2(wd, 0.10)); c = mix(c, vec3(0.05), cord); c = mix(c, shade, sh); glow *= 1.0 - max(cord, sh);
  glow += vec3(1.5, 1.05, 0.55) * bx(vec2(f, q.y - 2.205), vec2(0.105, 0.018)) + vec3(0.55, 0.36, 0.17) * exp(-24.0 * dot(vec2(f, q.y - 2.16), vec2(f, q.y - 2.16)));
}
// what a shop sells decides how it is fitted out. k: 4 food and drink, 5 clothes, 6 laundry, 7 salon, 8 greengrocer, 9 showroom, 10 florist
vec3 fitted(float k, vec3 ro, vec3 rd, vec3 sz, vec3 p, float t, bool back, bool flr, bool ce, float sd, vec4 h, float det, inout float depth, inout vec3 glow) {
  vec2 q = back ? p.xy : p.zy; vec3 u, c, tone = 0.5 + 0.5 * cos(6.2832 * (h.x + vec3(0.0, 0.33, 0.67))); float L = back ? sz.x : sz.z;
  vec2 tile = floor(p.xz / 0.42); float chk = mod(tile.x + tile.y, 2.0);
  if (k < 4.5) {
    vec3 wood = mix(vec3(0.27, 0.155, 0.085), vec3(0.47, 0.32, 0.20), h.y); c = mix(vec3(0.68, 0.53, 0.39), 0.35 + 0.45 * tone, 0.4);
    if (flr) c = h.z > 0.45 ? mix(vec3(0.38, 0.35, 0.31), mix(vec3(0.13), vec3(0.60, 0.56, 0.49), chk), det) : wood * planks(p.x, 0.16, det);
    else if (ce) c = vec3(0.24, 0.20, 0.17);
    else {
      if (q.y < 1.0) c = wood * planks(q.x, 0.14, det) * 1.05; else if (q.y < 1.05) c = wood * 1.5;
      if (back) {
        float on = bx(vec2(q.x - sz.x * 0.5, q.y - 1.52), vec2(sz.x * 0.36, 0.38)), row = floor((q.y - 1.14) / 0.255), fy = fract((q.y - 1.14) / 0.255), cl = floor(q.x / 0.115), fx = fract(q.x / 0.115), id = gh2(vec2(cl + sd, row));
        vec3 g = mix(wood * 0.55, mix(mut(id * 5.0), 0.25 + 0.5 * pal(id), 0.3), step(0.17, fx) * step(fx, 0.86) * step(0.12, fy) * step(fy, 0.5 + 0.38 * gh(id * 7.0)) * step(0.18, id)); g = mix(g, wood * 1.5, step(fy, 0.1)); c = mix(c, mix(wood * 0.9, g, det), on);
        float w = 1.12, f = (fract((q.x - sz.x * 0.5) / w) - 0.5) * w, bd = bx(vec2(f, q.y - 2.38), vec2(0.50, 0.30)) * step(abs(q.x - sz.x * 0.5), w * floor(sz.x * 0.4 / w)); float ln = floor(q.y * 13.0); vec3 chalk = vec3(0.05, 0.065, 0.06) + 0.5 * det * step(0.45, fract(q.y * 13.0)) * step(abs(f + 0.12), 0.24 * (0.5 + 0.5 * gh(ln + sd))) + 0.35 * det * step(0.45, fract(q.y * 13.0)) * bx(vec2(f - 0.36, 0.0), vec2(0.05, 1.0)); c = mix(c, chalk, bd);
      } else { float w = 1.7, f = (fract(q.x / w) - 0.5) * w, id = gh2(vec2(floor(q.x / w), sd + 2.0)); float fr = bx(vec2(f, q.y - 1.72), vec2(0.30, 0.38)), im = bx(vec2(f, q.y - 1.72), vec2(0.25, 0.33)); c = mix(c, wood * 0.6, fr); c = mix(c, mix(vec3(0.66, 0.60, 0.50), mut(id * 3.0), smoothstep(-0.2, 0.25, sin(q.y * 9.0 + id * 20.0 + f * 5.0))), im); }
    }
    if (upright(ro, rd, sz.z - 1.6, t, sz, u) && u.x > 0.8 && u.x < sz.x - 0.5 && u.y < 1.12) { // counter with a lit cake case
      c = wood * planks(u.x, 0.5, det) * 0.95; if (u.y > 1.04) c = vec3(0.74, 0.69, 0.62); depth = 0.6; float cs = bx(vec2(u.x - sz.x * 0.42, u.y - 0.68), vec2(sz.x * 0.17, 0.27)); vec2 g = vec2(u.x / 0.15, (u.y - 0.41) / 0.18), gi = floor(g), gf = fract(g) - vec2(0.5, 0.32); vec3 cake = mix(vec3(0.62, 0.55, 0.46), mix(vec3(0.62, 0.36, 0.16), 0.5 + 0.45 * pal(gh2(gi)), 0.35), step(length(gf * vec2(1.0, 1.3)), 0.36) * det); c = mix(c, cake, cs); glow += cake * cs * vec3(0.42, 0.33, 0.20); }
    pendants(ro, rd, t, sz, sz.z - 1.9, 1.25, mut(h.x) * 0.8, c, glow, depth);
    if (upright(ro, rd, 1.25, t, sz, u) && u.y < 1.35) { // tables for two along the window, solid ones
      float w = 2.1, id = floor(u.x / w + h.w); vec3 o = ro - vec3((id + 0.5 - h.w) * w, 0.0, 1.25), n, nb = vec3(0.0, 0.0, 1.0); float best = t, m = 0.0, q;
      if ((id + 0.5 - h.w) * w > 0.8 && (id + 0.5 - h.w) * w < sz.x - 0.8) {
        BOX(vec3(0.0, 0.75, 0.0), vec3(0.36, 0.018, 0.36), 1.0) BOX(vec3(0.0, 0.37, 0.0), vec3(0.03, 0.36, 0.03), 2.0) BOX(vec3(0.0, 0.02, 0.0), vec3(0.2, 0.02, 0.2), 2.0) BOX(vec3(-0.13, 0.80, 0.08), vec3(0.035, 0.04, 0.035), 3.0) BOX(vec3(0.12, 0.80, -0.1), vec3(0.035, 0.04, 0.035), 3.0)
        for (float e = -1.0; e < 2.0; e += 2.0) { BOX(vec3(e * 0.66, 0.45, 0.0), vec3(0.19, 0.022, 0.19), 4.0) BOX(vec3(e * 0.855, 0.76, 0.0), vec3(0.016, 0.12, 0.18), 4.0) for (float g = -0.17; g < 0.2; g += 0.34) { BOX(vec3(e * 0.855, 0.44, g), vec3(0.016, 0.44, 0.014), 5.0) BOX(vec3(e * 0.49, 0.22, g), vec3(0.014, 0.22, 0.014), 5.0) } }
        if (m > 0.5) { vec3 k1 = m < 1.5 ? wood * 1.25 : m < 2.5 ? vec3(0.10, 0.09, 0.085) : m < 3.5 ? vec3(0.80, 0.77, 0.71) : m < 4.5 ? mut(h.x + 0.13) * 0.9 : mut(h.x + 0.13) * 0.55; c = k1 * (nb.y > 0.5 ? 1.12 : abs(nb.x) > 0.5 ? 0.72 : 0.88); glow *= 0.0; depth = 0.14; } } }
    pendants(ro, rd, t, sz, 1.6, 2.1, mut(h.x) * 0.8, c, glow, depth);
  } else if (k < 5.5) {
    vec3 wall = mix(vec3(0.80, 0.76, 0.70), 0.45 + 0.4 * tone, 0.3); c = wall; if (flr) c = vec3(0.50, 0.38, 0.27) * planks(p.x, 0.18, det);
    else if (ce) { vec2 g = abs(fract(p.xz / vec2(1.3, 1.7)) - 0.5) * vec2(1.3, 1.7); c = vec3(0.60, 0.58, 0.55); glow += vec3(1.5, 1.35, 1.1) * ci(g, 0.07); }
    else {
      float cl = floor(q.x / 0.125), fx = fract(q.x / 0.125), id = gh2(vec2(cl, sd)), grp = gh2(vec2(floor(q.x / 1.0), sd + 4.0)); vec3 g = mix(mut(grp * 2.0 + 0.25 * step(0.6, id)), vec3(0.40, 0.38, 0.36), 0.35 * id) * (0.75 + 0.5 * id) * (0.62 + 0.38 * sin(3.1416 * fx));
      float hang = step(q.y, 1.72) * step(0.72 + 0.34 * gh(id * 5.0) * step(0.4, grp), q.y); c = mix(c, vec3(0.20, 0.17, 0.15), step(q.y, 1.72) * step(0.12, q.y) * 0.55); c = mix(c, mix(vec3(0.36, 0.32, 0.30), g, det), hang); c = mix(c, vec3(0.62, 0.60, 0.56), bx(vec2(0.0, q.y - 1.75), vec2(9.0, 0.014)));
      float ry = floor((q.y - 1.95) / 0.3), fy = fract((q.y - 1.95) / 0.3), c2 = floor(q.x / 0.42), f2 = fract(q.x / 0.42), i2 = gh2(vec2(c2 + 3.0, ry + sd)); vec3 st = mix(mut(i2 * 3.0 + 0.13 * floor(fy * 6.0)), vec3(0.5, 0.47, 0.43), 0.4) * (0.8 + 0.25 * step(0.3, fract(fy * 6.0))); if (q.y > 1.95 && q.y < 2.55) { c = mix(wall * 0.55, mix(wall * 0.6, st, step(0.12, f2) * step(f2, 0.88) * step(0.1, fy) * step(fy, 0.45 + 0.35 * i2) * step(0.2, i2)), det); c = mix(c, vec3(0.70, 0.62, 0.52), step(fy, 0.09)); }
      if (back) { float mr = bx(vec2(q.x - sz.x * (0.35 + 0.3 * h.y), q.y - 1.15), vec2(0.42, 0.98)); c = mix(c, vec3(0.50, 0.36, 0.22), bx(vec2(q.x - sz.x * (0.35 + 0.3 * h.y), q.y - 1.15), vec2(0.47, 1.03))); c = mix(c, mix(vec3(0.42, 0.47, 0.50), vec3(0.70, 0.72, 0.70), q.y / 2.2), mr); }
    }
    if (upright(ro, rd, 0.8, t, sz, u)) { // dressed figures in the window
      float w = 1.2, id = gh2(vec2(floor(u.x / w), sd + 1.0)), f = (fract(u.x / w) - 0.5) * w + (id - 0.5) * 0.2, y = u.y, a = abs(f); if (id > 0.22) {
        float sk = step(0.6, id), tw = 0.105 + 0.075 * smoothstep(1.10, 1.44, y) + 0.05 * smoothstep(1.12, 0.92, y), tor = (1.0 - smoothstep(tw - gPx, tw + gPx, a)) * step(0.93, y) * smoothstep(1.52, 1.44, y + a * 0.35), arm = bx(vec2(a - 0.215 - (1.42 - y) * 0.06, y - 1.14), vec2(0.036, 0.30)), lw = mix(0.135, 0.13 + (0.97 - y) * 0.42, sk), leg = (1.0 - smoothstep(lw - gPx, lw + gPx, a)) * step(y, 0.95) * step(mix(0.2, 0.52, sk), y) * mix(step(0.012, a), 1.0, sk);
        float bare = max(max(ci(vec2(f, (y - 1.68) * 0.78), 0.088), bx(vec2(f, y - 1.54), vec2(0.036, 0.07))), sk * bx(vec2(a - 0.07, y - 0.36), vec2(0.032, 0.18))); vec3 t1 = mut(id * 3.7) * 1.1 + 0.03, t2 = mix(t1, mut(id * 5.3) * 0.8, step(id, 0.8)); float rnd = 0.62 + 0.38 * sqrt(max(0.0, 1.0 - pow(a / 0.24, 2.0)));
        float all = max(max(tor, arm), max(leg, bare)); c = mix(c, vec3(0.74, 0.69, 0.63) * rnd, bare); c = mix(c, t2 * rnd, leg); c = mix(c, t1 * rnd, tor); c = mix(c, t1 * 0.78 * step(0.95, y) + vec3(0.70, 0.65, 0.59) * step(y, 0.95), arm); glow *= 1.0 - all; depth = mix(depth, 0.06, all); }
      float pl = bx(vec2(f, y - 0.1), vec2(0.36, 0.1)); c = mix(c, vec3(0.70, 0.67, 0.62), pl); depth = mix(depth, 0.06, pl); }
  } else if (k < 6.5) {
    c = mix(vec3(0.70, 0.76, 0.78), 0.45 + 0.4 * tone, 0.35); if (flr) c = mix(vec3(0.56, 0.60, 0.60), mix(vec3(0.70, 0.71, 0.69), 0.25 + 0.35 * tone, chk), det);
    else if (ce) { vec2 g = abs(fract(p.xz / vec2(2.0, 2.2)) - 0.5) * vec2(2.0, 2.2); c = vec3(0.72); glow += vec3(1.15, 1.25, 1.3) * bx(g, vec2(0.62, 0.11)); }
    else if (q.y < 1.86) { float w = 0.72, y = mod(q.y, 0.93), f = (fract(q.x / w) - 0.5) * w, id = gh2(vec2(floor(q.x / w), floor(q.y / 0.93) + sd)); vec2 d = vec2(f, y - 0.43); float body = bx(vec2(f, y - 0.465), vec2(0.345, 0.455)); c = mix(vec3(0.26, 0.29, 0.31), vec3(0.80, 0.82, 0.82), body); c = mix(c, vec3(0.42, 0.45, 0.47), ci(d, 0.245)); c = mix(c, mix(vec3(0.05, 0.07, 0.085), mut(id * 4.0) * 1.2, step(0.45, id) * smoothstep(0.02, -0.06, d.y + 0.05 * sin(f * 30.0 + id * 9.0))), ci(d, 0.185)); c = mix(c, vec3(0.14, 0.17, 0.20), bx(vec2(f - 0.12, y - 0.83), vec2(0.15, 0.04))); glow += vec3(0.1, 0.55, 0.35) * bx(vec2(f + 0.22, y - 0.83), vec2(0.012, 0.012)) * det; }
    else c = mix(c, 0.35 + 0.5 * tone, bx(vec2(0.0, q.y - 2.22), vec2(99.0, 0.16)));
    if (upright(ro, rd, 2.4, t, sz, u)) { float a = abs(u.x - sz.x * 0.5), m = max(bx(vec2(u.x - sz.x * 0.5, u.y - 0.80), vec2(sz.x * 0.26, 0.035)), max(bx(vec2(a - sz.x * 0.22, u.y - 0.4), vec2(0.03, 0.4)), bx(vec2(u.x - sz.x * 0.55, u.y - 0.93), vec2(0.24, 0.1)))); c = mix(c, u.y > 0.84 ? vec3(0.66, 0.57, 0.42) : vec3(0.55, 0.57, 0.58), m); depth = mix(depth, 0.3, m); }
  } else if (k < 7.5) {
    c = mix(vec3(0.72, 0.68, 0.62), 0.40 + 0.45 * tone, 0.45); if (flr) c = mix(vec3(0.42), mix(vec3(0.10), vec3(0.70, 0.68, 0.64), chk), det); else if (ce) { vec2 g = abs(fract(p.xz / vec2(1.6, 1.6)) - 0.5) * 1.6; c = vec3(0.66, 0.64, 0.60); glow += vec3(1.6, 1.4, 1.1) * ci(g, 0.09); }
    else { float w = 1.55, f = (fract(q.x / w) - 0.5) * w; c = mix(c, vec3(0.30, 0.20, 0.13), bx(vec2(f, q.y - 0.86), vec2(0.62, 0.07))); c = mix(c, vec3(0.28, 0.19, 0.12), bx(vec2(f, q.y - 1.56), vec2(0.49, 0.58))); c = mix(c, mix(vec3(0.40, 0.46, 0.50), vec3(0.72, 0.74, 0.72), smoothstep(0.9, 2.1, q.y + f * 0.5)), bx(vec2(f, q.y - 1.56), vec2(0.44, 0.53))); glow += vec3(1.0, 0.85, 0.6) * bx(vec2(f, q.y - 2.22), vec2(0.36, 0.035));
      float bt = fract(q.x / 0.09), bi = gh2(vec2(floor(q.x / 0.09), sd)); c = mix(c, 0.3 + 0.5 * pal(bi), step(0.2, bt) * step(bt, 0.8) * step(0.93, q.y) * step(q.y, 0.99 + 0.12 * bi) * step(0.35, bi) * step(abs(f), 0.6) * det); }
    if (upright(ro, rd, 2.1, t, sz, u)) { float w = 1.75, f = (fract(u.x / w + h.w) - 0.5) * w, y = u.y, m = max(max(bx(vec2(f, y - 0.55), vec2(0.29, 0.075)), bx(vec2(f, y - 0.90), vec2(0.235, 0.27))), max(bx(vec2(f, y - 1.26), vec2(0.11, 0.065)), bx(vec2(abs(f) - 0.31, y - 0.70), vec2(0.035, 0.10)))), s = max(bx(vec2(f, y - 0.26), vec2(0.05, 0.24)), bx(vec2(f, y - 0.03), vec2(0.27, 0.03))); c = mix(c, vec3(0.62), s); c = mix(c, mix(vec3(0.05), mut(h.x) * 0.9, step(0.45, h.y)) * (0.75 + 0.45 * smoothstep(0.3, 0.0, abs(f))), m); glow *= 1.0 - max(m, s); depth = mix(depth, 0.24, max(m, s)); }
  } else if (k < 8.5 || k > 9.5) {
    c = mix(vec3(0.62, 0.60, 0.50), vec3(0.42, 0.55, 0.38), h.x * 0.7); if (flr) c = vec3(0.45, 0.42, 0.37) * (1.0 - 0.12 * chk * det); else if (ce) c = vec3(0.40, 0.36, 0.30); else if (q.y < 2.3) c = mix(shelves(q, sd, det), vec3(0.35, 0.45, 0.24), 0.18);
    bool fl = k > 9.5; pendants(ro, rd, t, sz, 2.6, 1.5, vec3(0.10, 0.22, 0.14), c, glow, depth);
    for (float i = 1.0; i >= 0.0; i -= 1.0) if (upright(ro, rd, 0.55 + i * 1.5, t, sz, u)) { float y = u.y - 0.12 * i, w = fl ? 0.36 : 0.62, cl = floor(u.x / w), f = (fract(u.x / w) - 0.5) * w, id = gh2(vec2(cl, sd + i * 5.0)), m = 0.0; vec3 g = vec3(0.0);
      if (fl) { float top = 0.92 + 0.38 * gh(id * 11.0), bk = step(y, 0.74) * step(abs(f), 0.10 + 0.035 * (y - 0.4) / 0.34); vec2 s = vec2(f, y) / 0.075, si = floor(s), sf = fract(s) - 0.5 + 0.32 * (vec2(gh2(si + cl), gh2(si + cl + 7.0)) - 0.5); float dome = step(length(vec2(f / 0.185, (y - 0.80) / max(0.1, top - 0.80))), 1.0) * step(0.70, y), blo = step(length(sf), 0.36) * step(0.35, gh2(si + cl * 3.0)); float kd = fract(id * 7.0); vec3 bl = kd < 0.2 ? vec3(0.80, 0.10, 0.10) : kd < 0.4 ? vec3(0.88, 0.62, 0.08) : kd < 0.6 ? vec3(0.80, 0.34, 0.46) : kd < 0.8 ? vec3(0.82, 0.78, 0.72) : vec3(0.38, 0.20, 0.52); g = mix(vec3(0.13, 0.27, 0.09) * (0.6 + 0.8 * gh2(si)), bl * (0.75 + 0.4 * gh2(si + 2.0)), blo * det + 0.45 * (1.0 - det)); g = mix(g, vec3(0.50, 0.54, 0.55) * (0.65 + 0.5 * smoothstep(-0.1, 0.06, f)), bk); m = max(dome, bk); }
      else { float hill = 0.86 + 0.10 * cos(f / w * 3.1416) + 0.05 * id; m = step(y, hill); vec2 s = vec2(f, y) / 0.088; s.x += 0.5 * mod(floor(s.y), 2.0); vec2 sf = fract(s) - 0.5; float r = length(sf); vec3 fr = id < 0.2 ? vec3(0.62, 0.05, 0.03) : id < 0.4 ? vec3(0.86, 0.36, 0.03) : id < 0.6 ? vec3(0.32, 0.50, 0.08) : id < 0.8 ? vec3(0.86, 0.66, 0.10) : vec3(0.26, 0.07, 0.24); g = mix(fr * 0.62, mix(fr * 0.3, fr * (1.15 - 0.9 * r) + 0.25 * step(length(sf - vec2(-0.12, 0.16)), 0.09), step(r, 0.47)), det); float cr = step(y, 0.70); g = mix(g, vec3(0.50, 0.36, 0.21) * (0.72 + 0.28 * step(0.18, fract(y / 0.11))) * (abs(f) > w * 0.47 ? 0.6 : 1.0), cr); }
      if (m > 0.5) { c = g; glow = vec3(0.0); depth = 0.06 + 0.2 * i; } }
  } else {
    c = mix(vec3(0.82, 0.80, 0.76), 0.5 + 0.35 * tone, 0.16); if (flr) c = vec3(0.55, 0.44, 0.33) * planks(p.x, 0.2, det); else if (ce) { vec2 g = abs(fract(p.xz / vec2(1.4, sz.z * 0.5)) - 0.5) * vec2(1.4, sz.z * 0.5); c = vec3(0.30, 0.29, 0.28); glow += vec3(1.7, 1.5, 1.2) * ci(g, 0.06); }
    else { float w = 1.4, f = (fract(q.x / w) - 0.5) * w, id = gh2(vec2(floor(q.x / w), sd)); vec2 s = vec2(0.26 + 0.26 * gh(id * 3.0), 0.26 + 0.30 * gh(id * 8.0)), d = vec2(f, q.y - 1.62); float pool = exp(-3.0 * dot(d, d)); c *= 0.62 + 0.75 * pool; float fr = bx(d, s + 0.045), im = bx(d, s); vec3 a1 = mut(id * 7.0) * 1.15, a2 = mut(id * 7.0 + 0.41) * 1.1, a3 = mix(vec3(0.72, 0.63, 0.48), mut(id * 13.0), 0.35); float v = sin(d.x * (4.0 + 9.0 * id) + id * 30.0) * 0.16; vec3 im3 = mix(a1, a2, step(v, d.y)); im3 = mix(im3, a3, ci(d - vec2(0.1 - 0.2 * id, 0.12), 0.09 + 0.08 * id)); c = mix(c, vec3(0.10, 0.08, 0.06) + 0.35 * step(0.5, id) * vec3(1.0, 0.75, 0.4), fr); c = mix(c, im3 * (0.75 + 0.5 * pool), im); }
    if (upright(ro, rd, 1.15, t, sz, u)) { float w = 1.5, id = gh2(vec2(floor(u.x / w + h.w), sd + 6.0)), f = (fract(u.x / w + h.w) - 0.5) * w, y = u.y; if (id > 0.3) { float pl = bx(vec2(f, y - 0.45), vec2(0.19, 0.45)), r = 0.06 + 0.075 * (0.5 + 0.5 * sin((y - 0.92) * (9.0 + 8.0 * id) + id * 6.0)), vs = (1.0 - smoothstep(r - gPx, r + gPx, abs(f))) * step(0.9, y) * step(y, 1.22 + 0.25 * id); c = mix(c, vec3(0.80, 0.78, 0.74) * (0.75 + 0.25 * smoothstep(0.2, -0.2, f)), pl); c = mix(c, (mut(id * 6.0) * 1.2) * (0.55 + 0.6 * sqrt(max(0.0, 1.0 - pow(f / max(r, 0.01), 2.0)))), vs); glow *= 1.0 - max(pl, vs); depth = mix(depth, 0.12, max(pl, vs)); } }
  }
  return c;
}
uniform int uHoleN; uniform vec4 uHole[10]; varying vec3 vGW;
// Broken panes. Round every hit the glass is gone in a jagged star, with splinters still standing at its edge and cracks
// running on from there. Returns how much glass is left at this point (1 or 0); line: the bright edges of cracks.
float shattered(vec3 n, out float line) {
  float left = 1.0; line = 0.0; float px = max(length(dFdx(vGW)), length(dFdy(vGW)));
  for (int i = 0; i < 10; i++) {
    if (i >= uHoleN) break; vec3 d = vGW - uHole[i].xyz; float R = uHole[i].w; if (abs(dot(d, n)) > 0.5 || dot(d, d) > R * R * 7.0) continue;
    vec2 q = vec2(dot(d, vec3(n.z, 0.0, -n.x)), d.y); float r = length(q) + 1e-4, sd = fract(uHole[i].x * 3.7 + uHole[i].z * 5.3) * 40.0, N = 17.0;
    float a = (atan(q.y, q.x) / 6.28319 + 0.5) * N; a += 0.32 * sin(a * 2.1 + sd); float k = floor(a), f = a - k, k1 = mod(k + 1.0, N); k = mod(k, N);
    float r0 = R * (mod(k, 2.0) < 0.5 ? 0.78 + 0.42 * gh(k + sd) : 0.42 + 0.30 * gh(k + sd)), r1 = R * (mod(k1, 2.0) < 0.5 ? 0.78 + 0.42 * gh(k1 + sd) : 0.42 + 0.30 * gh(k1 + sd)), D = 6.28319 / N, rim = r0 * r1 * sin(D) / (r0 * sin(f * D) + r1 * sin((1.0 - f) * D)); // (a straight edge from one point of the star to the next)
    left *= step(rim, r); float w = 0.0035 + px * 0.7, side = min(f, 1.0 - f) * r * 6.28319 / N, on = step(rim, r);
    float len = R * (1.15 + 1.3 * gh((f < 0.5 ? k : k1) + sd + 9.0)), crack = (1.0 - smoothstep(w * 0.4, w, side)) * step(r, len);
    float ring = R * (1.22 + 0.55 * gh(k + sd + 21.0)), web = (1.0 - smoothstep(w * 0.4, w, abs(r * cos((f - 0.5) * D) - ring * (1.0 + (f - 0.5) * 0.12)))) * step(0.35, gh(k + sd + 33.0));
    line = max(line, on * max(max(crack, web) * 0.55, 1.0 - smoothstep(w, w * 2.6, r - rim)));
  }
  return left;
}
vec3 interior(out float bright) {
  vec3 rd = normalize(vRay); rd.z = max(rd.z, 0.03); vec3 sz = vRoom.xyz, ro = vec3(vRU, 0.0);
  vec3 t3 = (step(vec3(0.0), rd) * sz - ro) / (rd + vec3(1e-5)); float t = min(t3.x, min(t3.y, t3.z)); vec3 p = clamp(ro + rd * t, vec3(0.0), sz);
  float kind = floor(vRoom.w / 100.0), sd = mod(vRoom.w, 100.0), h0 = gh(sd), h1 = gh(sd + 11.0), h2 = gh(sd + 23.0), h3 = gh(sd + 37.0);
  float px = max(length(dFdx(vRU)), length(dFdy(vRU))), det = 1.0 - smoothstep(0.02, 0.09, px);
  bool back = t == t3.z, flr = t == t3.y && rd.y < 0.0, ceil_ = t == t3.y && rd.y > 0.0; float depth = p.z / sz.z;
  bright = step(1.0 - uLit, h3); vec3 c, lamp = vec3(1.0, 0.80, 0.52), glow = vec3(0.0); gPx = max(px * 0.6, 0.0015);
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
    bright = 1.0; c = mix(vec3(0.66, 0.58, 0.47), 0.42 + 0.3 * pal(h0), 0.22);
    if (flr) { vec2 g = floor(p.xz / 0.5); c = mix(vec3(0.42, 0.38, 0.33), vec3(0.55, 0.51, 0.45), det * mod(g.x + g.y, 2.0)); }
    else if (ceil_) { vec2 g = abs(fract(vec2(p.x / 1.8, p.z / 1.6)) - 0.5); c = vec3(0.62, 0.59, 0.54) + smoothstep(0.16, 0.08, length(g)) * vec3(2.2, 1.9, 1.5); }
    else if (p.y < 2.35) c = shelves(back ? p.xy : p.zy, sd, det); else c = mix(c, 0.35 + 0.35 * pal(h2), 0.6);
    // a counter standing in the room
    float zc = sz.z * 0.42, tc = (zc - ro.z) / rd.z; vec3 q = ro + rd * tc; if (tc < t && q.y < 0.95 && q.x > sz.x * 0.2 && q.x < sz.x * 0.62) { c = mix(vec3(0.40, 0.28, 0.19), 0.35 + 0.3 * pal(h1 + 0.2), 0.3) * (q.y > 0.88 ? 1.5 : 1.0); depth = 0.42; }
    // things on show behind the glass
    float zd = 0.55, td = zd / rd.z; q = ro + rd * td; if (td < t) { float cell = floor(q.x / 0.62), fx = fract(q.x / 0.62) - 0.5, hh = 0.18 + 0.55 * gh2(vec2(cell, sd)), wd = 0.16 + 0.12 * gh2(vec2(cell, sd + 3.0)); if (abs(fx) * 0.62 < wd && q.y - 0.55 < hh && gh2(vec2(cell, sd + 9.0)) > 0.3) { c = mix(vec3(0.34, 0.29, 0.24), mut(gh2(vec2(cell, sd + 5.0)) * 5.0) * 1.3, 0.7) * (0.65 + 0.35 * smoothstep(-0.5, 0.5, fx)); depth = 0.05; } else if (q.y < 0.55) { c = vec3(0.45, 0.36, 0.28); depth = 0.05; } }
  } else if (kind > 3.5) { bright = 1.0; c = fitted(kind, ro, rd, sz, p, t, back, flr, ceil_, sd, vec4(h0, h1, h2, h3), det, depth, glow); if (kind > 5.5 && kind < 6.5) lamp = vec3(0.86, 0.96, 1.0); else if (kind > 4.5) lamp = vec3(1.0, 0.89, 0.72);
  } else { // lobbies
    bright = 1.0; c = vec3(0.62, 0.56, 0.47); if (flr) c = vec3(0.46, 0.43, 0.38) * (0.9 + 0.15 * det * step(0.5, fract(p.x * 0.8)) ); else if (ceil_) { vec2 g = abs(fract(p.xz / 2.2) - 0.5); c = vec3(0.6, 0.57, 0.5) + smoothstep(0.12, 0.05, length(g)) * vec3(2.0, 1.7, 1.2); }
    else if (back) { c = mix(vec3(0.34, 0.24, 0.17), vec3(0.42, 0.30, 0.21), step(0.5, fract(p.x * 1.4))); float el = step(abs(abs(p.x - sz.x * 0.5) - 1.1), 0.55) * step(p.y, 2.3); c = mix(c, vec3(0.55, 0.52, 0.46), el); }
    else { float w = 1.25, f = (fract(p.z / w) - 0.5) * w; vec3 wd = mix(vec3(0.30, 0.20, 0.13), mut(h1) * 1.3, 0.35 * step(0.5, h0)); float lo = step(p.y, 1.15); c = mix(vec3(0.50, 0.44, 0.35), wd, lo); vec2 b = vec2(0.47, lo > 0.5 ? 0.38 : 0.72), d = vec2(f, p.y - (lo > 0.5 ? 0.62 : 2.05)); float a = bx(d, b) - bx(d, b - 0.035); c *= 1.0 - 0.32 * a * det; c = mix(c, wd * 1.5, bx(vec2(0.0, p.y - 1.17), vec2(9.0, 0.03))); c = mix(c, wd * 0.7, step(p.y, 0.14)); c *= 0.72 + 0.5 * exp(-2.2 * dot(d - vec2(0.0, 0.1), d - vec2(0.0, 0.1))); }
  }
  bool fit = kind > 3.5; float day = mix(kind < 1.5 ? 0.34 : fit ? 0.36 : 0.5, kind < 1.5 ? 0.05 : 0.14, sqrt(depth)); vec3 lit = vec3(day * uDayIn) * vec3(0.9, 0.97, 1.06) + lamp * bright * (fit ? 0.33 : kind > 1.5 ? 0.5 : 0.42); c = c * lit + glow;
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
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 room; varying vec2 vRU; flat varying vec4 vRoom; varying vec3 vRay, vGW;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 gw = vec4(transformed, 1.0); vec3 gn = objectNormal;
        #ifdef USE_BATCHING
          gw = batchingMatrix * gw; gn = mat3(batchingMatrix) * gn;
        #endif
        gw = modelMatrix * gw; gn = normalize(mat3(modelMatrix) * gn); vec3 gu = vec3(gn.z, 0.0, -gn.x), gv = gw.xyz - cameraPosition; vRay = vec3(dot(gv, gu), gv.y, -dot(gv, gn)); vRU = uv; vRoom = room; vGW = gw.xyz; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${ROOM}`)
      .replace('#include <emissivemap_fragment>', 'float lampOn, crackE = 0.0, glassOn = 1.0; vec3 inside = interior(lampOn); if (uHoleN > 0) glassOn = shattered(normalize(cross(dFdx(vGW), dFdy(vGW)) * (gl_FrontFacing ? 1.0 : -1.0)), crackE);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor = vec3(0.12, 0.13, 0.135) * glassOn;')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n{ float fr = 0.10 + 0.90 * pow(1.0 - saturate(dot(normal, geometryViewDir)), 5.0); totalEmissiveRadiance += glassOn > 0.5 ? inside * (1.0 - fr) * vec3(0.86, 0.95, 0.93) * 0.8 : inside * 0.86; if (glassOn < 0.5) { reflectedLight.directSpecular *= 0.0; reflectedLight.indirectSpecular *= 0.0; } totalEmissiveRadiance += crackE * vec3(0.52, 0.60, 0.62) * (0.18 + 0.72 * uDayIn); }');
  };
  m.customProgramCacheKey = () => 'cityGlass';
  return cityLit(m);
}
