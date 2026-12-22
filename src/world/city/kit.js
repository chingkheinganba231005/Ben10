// Modelling kit for street furniture: bevelled boxes, turned shapes, tubes and panels that share the facade textures.
// Every part takes a material [layer, colour, tileScale?] like the buildings do.
import * as THREE from 'three';
import { Geo, T } from './facades.js';

const v3 = (x, y, z) => new THREE.Vector3(x, y, z), _p = v3(), _n = v3(), _m3 = new THREE.Matrix3();

export class Kit extends Geo {
  constructor() { super(1); this.M = new THREE.Matrix4(); this.stack = []; this.box3 = new THREE.Box3(); }
  push(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s = 1) { this.stack.push(this.M.clone()); this.M.multiply(new THREE.Matrix4().compose(v3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), v3(s, s, s))); return this; }
  pop() { this.M = this.stack.pop(); return this; }
  vtx(x, y, z, nx, ny, nz, u, v, m, k = 1) {
    _p.set(x, y, z).applyMatrix4(this.M); _n.set(nx, ny, nz).applyMatrix3(_m3.getNormalMatrix(this.M)).normalize(); this.box3.expandByPoint(_p);
    this.p.push(_p.x, _p.y, _p.z); this.n.push(_n.x * 127, _n.y * 127, _n.z * 127, 0); const t = T[m[0]] * (m[2] || 1); this.uv.push(u / t, v / t);
    this.x.push(Math.min(255, m[1][0] * k * 255), Math.min(255, m[1][1] * k * 255), Math.min(255, m[1][2] * k * 255), m[0]); return this.v++;
  }
  /** Flat quad, counter-clockwise from the front. */
  quad(a, b, c, d, m, k = 1) {
    const e1 = v3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), e2 = v3(d[0] - a[0], d[1] - a[1], d[2] - a[2]), n = v3().crossVectors(e1, e2).normalize(), L1 = e1.length(), L2 = e2.length();
    const i = this.vtx(...a, n.x, n.y, n.z, 0, 0, m, k); this.vtx(...b, n.x, n.y, n.z, L1, 0, m, k); this.vtx(...c, n.x, n.y, n.z, L1, L2, m, k); this.vtx(...d, n.x, n.y, n.z, 0, L2, m, k); this.i.push(i, i + 1, i + 2, i, i + 2, i + 3); return this;
  }
  both(a, b, c, d, m, k = 1) { return this.quad(a, b, c, d, m, k).quad(b, a, d, c, m, k * .8); }
  /** Box centred on x, z and standing on y, with chamfered vertical and top edges so they catch the light. */
  box(x, y, z, w, h, d, m, { b = Math.min(w, h, d) * .12, skip = '' } = {}) {
    const X = w / 2, Z = d / 2, f = (o) => [[X - o, Z], [-X + o, Z], [-X, Z - o], [-X, -Z + o], [-X + o, -Z], [X - o, -Z], [X, -Z + o], [X, Z - o]]; this.push(x, y, z);
    const lo = f(b), top = [[X - b, Z - b], [-X + b, Z - b], [-X + b, -Z + b], [X - b, -Z + b]], y1 = h - b; let u = 0;
    if (b < .004) { const A = [[-X, Z], [X, Z], [X, -Z], [-X, -Z]]; for (let i = 0; i < 4; i++) { const p = A[i], q = A[(i + 1) % 4]; this.quad([p[0], 0, p[1]], [q[0], 0, q[1]], [q[0], h, q[1]], [p[0], h, p[1]], m); } this.quad([-X, h, Z], [X, h, Z], [X, h, -Z], [-X, h, -Z], m, 1.03); if (!skip.includes('b')) this.quad([-X, 0, -Z], [X, 0, -Z], [X, 0, Z], [-X, 0, Z], m, .6); return this.pop(); }
    for (let i = 0; i < 8; i++) { const p = lo[(i + 1) % 8], q = lo[i], c = i % 2 === 1; const l = Math.hypot(p[0] - q[0], p[1] - q[1]); this.quad([p[0], 0, p[1]], [q[0], 0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], m, c ? 1.05 : 1); u += l; }
    const tp = [top[0], top[1], top[1], top[2], top[2], top[3], top[3], top[0]]; for (let i = 0; i < 8; i++) { const p = lo[(i + 1) % 8], q = lo[i], a = tp[(i + 1) % 8], c = tp[i]; if (a === c) this.tri([p[0], y1, p[1]], [q[0], y1, q[1]], [a[0], h, a[1]], m, 1.08); else this.quad([p[0], y1, p[1]], [q[0], y1, q[1]], [c[0], h, c[1]], [a[0], h, a[1]], m, 1.08); }
    this.quad([top[1][0], h, top[1][1]], [top[0][0], h, top[0][1]], [top[3][0], h, top[3][1]], [top[2][0], h, top[2][1]], m, 1.03);
    if (!skip.includes('b')) { this.quad([-X + b, 0, -Z], [X - b, 0, -Z], [X - b, 0, Z], [-X + b, 0, Z], m, .55); }
    return this.pop();
  }
  tri(a, b, c, m, k = 1) { const n = v3().crossVectors(v3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), v3(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize(); const i = this.vtx(...a, n.x, n.y, n.z, a[0], a[1], m, k); this.vtx(...b, n.x, n.y, n.z, b[0], b[1], m, k); this.vtx(...c, n.x, n.y, n.z, c[0], c[1], m, k); this.i.push(i, i + 1, i + 2); return this; }
  /** Turned shape around the vertical: profile [[radius, y]…] from bottom to top; hard = keep every edge sharp. */
  lathe(x, y, z, prof, m, { seg = 10, hard = false, a0 = 0, sweep = Math.PI * 2, k = 1 } = {}) {
    this.push(x, y, z); const N = prof.length, nr = []; let run = 0;
    const seg2 = (i) => { const [r0, y0] = prof[i], [r1, y1] = prof[i + 1], l = Math.hypot(r1 - r0, y1 - y0) || 1; return [(y1 - y0) / l, -(r1 - r0) / l, l]; };
    for (let i = 0; i < N - 1; i++) nr.push(seg2(i));
    for (let i = 0; i < N - 1; i++) {
      const [r0, y0] = prof[i], [r1, y1] = prof[i + 1], s = nr[i], a = !hard && i > 0 && nr[i - 1][0] * s[0] + nr[i - 1][1] * s[1] > .6 ? nr[i - 1] : s, b = !hard && i < N - 2 && nr[i + 1][0] * s[0] + nr[i + 1][1] * s[1] > .6 ? nr[i + 1] : s, na = [s[0] + a[0], s[1] + a[1]], nb = [s[0] + b[0], s[1] + b[1]], base = this.v, R = Math.max(r0, r1, .02);
      for (let j = 0; j <= seg; j++) { const t = a0 + sweep * j / seg, c = Math.cos(t), q = Math.sin(t); this.vtx(c * r0, y0, q * r0, c * na[0], na[1], q * na[0], j / seg * sweep * R, run, m, k); this.vtx(c * r1, y1, q * r1, c * nb[0], nb[1], q * nb[0], j / seg * sweep * R, run + s[2], m, k); }
      for (let j = 0; j < seg; j++) { const o = base + j * 2; if (r0 > 1e-4) this.i.push(o, o + 3, o + 2); if (r1 > 1e-4) this.i.push(o, o + 1, o + 3); if (r0 <= 1e-4) this.i.push(o, o + 1, o + 3); } run += s[2];
    }
    return this.pop();
  }
  cyl(x, y, z, r, h, m, { r1 = r, seg = 10, cap = true, bev = Math.min(r, h) * .15 } = {}) { return this.lathe(x, y, z, cap ? [[r, 0], [r1, h - bev], [r1 - bev, h], [0, h]] : [[r, 0], [r1, h]], m, { seg }); }
  ball(x, y, z, r, m, { seg = 10, rings = 6, sy = 1 } = {}) { const p = []; for (let i = 0; i <= rings; i++) { const a = -Math.PI / 2 + Math.PI * i / rings; p.push([Math.max(0, Math.cos(a) * r), Math.sin(a) * r * sy]); } return this.lathe(x, y, z, p, m, { seg }); }
  /** Round bar through points [[x,y,z]…]. */
  tube(pts, r, m, { seg = 6, closed = false } = {}) {
    const P = pts.map((p) => v3(...p)), n = P.length, up = v3(0, 1, 0); const F = [];
    for (let i = 0; i < n; i++) { const a = P[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = P[closed ? (i + 1) % n : Math.min(n - 1, i + 1)], t = v3().subVectors(b, a).normalize(), s = Math.abs(t.y) > .95 ? v3(1, 0, 0) : up, u = v3().crossVectors(s, t).normalize(), w = v3().crossVectors(t, u); F.push([u, w]); }
    let run = 0; const base = this.v, cnt = closed ? n + 1 : n; for (let q = 0; q < cnt; q++) { const i = q % n, [u, w] = F[i]; if (q) run += P[i].distanceTo(P[(i - 1 + n) % n]); for (let j = 0; j <= seg; j++) { const a = j / seg * 6.28318, c = Math.cos(a), s = Math.sin(a), nx = u.x * c + w.x * s, ny = u.y * c + w.y * s, nz = u.z * c + w.z * s; this.vtx(P[i].x + nx * r, P[i].y + ny * r, P[i].z + nz * r, nx, ny, nz, j / seg * 6.28 * r, run, m); } }
    for (let q = 0; q < cnt - 1; q++) for (let j = 0; j < seg; j++) { const a = base + q * (seg + 1) + j, b = a + seg + 1; this.i.push(a, a + 1, b, a + 1, b + 1, b); } return this;
  }
  arc(cx, cy, cz, r, a0, a1, n = 8, plane = 'xy') { const o = []; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n, c = Math.cos(a) * r, s = Math.sin(a) * r; o.push(plane === 'xy' ? [cx + c, cy + s, cz] : plane === 'zy' ? [cx, cy + s, cz + c] : [cx + c, cy, cz + s]); } return o; }
}
