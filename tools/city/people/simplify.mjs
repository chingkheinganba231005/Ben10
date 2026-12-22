// raw people -> three levels of detail, compact vertices. node simplify.mjs indir outdir
import fs from 'fs'; import { createRequire } from 'module';
const { MeshoptSimplifier: S } = await import('meshoptimizer'); await S.ready; S.useExperimentalFeatures = true;
const [, , IN, OUT] = process.argv, J = JSON.parse(fs.readFileSync(IN + '/raw.json')), B = fs.readFileSync(IN + '/raw.bin'), AB = B.buffer.slice(B.byteOffset, B.byteOffset + B.length);
const T = { hoodie: { 3: [1350, 340, 170], 4: [620, 190, 96], 5: [260, 70, 40], 0: [900, 200, 90] }, vest: { 3: [1200, 320, 180], 4: [620, 190, 110], 5: [260, 70, 40], 0: [1100, 240, 190] }, shorts: { 3: [1200, 320, 180], 4: [420, 120, 80], 5: [260, 70, 40], 0: [1350, 320, 260] }, skirt: { 3: [1200, 320, 150], 4: [460, 130, 80], 5: [260, 70, 40], 0: [1500, 340, 250] }, dress: { 3: [1500, 380, 190], 5: [300, 80, 40], 0: [1250, 300, 200] }, tie: { 3: [92, 24, 0] } };
const HT = { 1: [900, 260, 90], 2: [2500, 620, 200] };
function read(p) { let o = p.at; const f = (C, n) => { const a = new C(AB, o, n); o += n * 4; return a; }; return { part: p.part, P: f(Float32Array, p.verts * 3), N: f(Float32Array, p.verts * 3), U: f(Float32Array, p.verts * 2), W: f(Float32Array, p.verts * 4), J: f(Uint32Array, p.verts * 4), I: f(Uint32Array, p.tris * 3) }; }
// which triangles can be seen from outside at all: depth buffers from many directions
function visible(parts, dirs = 90, R = 300) {
  const tris = []; parts.forEach((q, k) => { for (let i = 0; i < q.I.length; i += 3) tris.push([k, i]); }); let lo = [9, 9, 9], hi = [-9, -9, -9]; for (const q of parts) for (let i = 0; i < q.P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], q.P[i]); hi[i % 3] = Math.max(hi[i % 3], q.P[i]); }
  const c = lo.map((v, i) => (v + hi[i]) / 2), rad = Math.hypot(...lo.map((v, i) => hi[i] - v)) / 2, seen = new Float64Array(tris.length), Z = new Float32Array(R * R), ID = new Int32Array(R * R);
  for (let d = 0; d < dirs; d++) {
    const y = 1 - 2 * (d + .5) / dirs; if (y < -.75) continue; const r = Math.sqrt(1 - y * y), a = d * 2.399963, D = [Math.cos(a) * r, y, Math.sin(a) * r], X0 = Math.abs(D[1]) > .95 ? [1, 0, 0] : [0, 1, 0], X = [X0[1] * D[2] - X0[2] * D[1], X0[2] * D[0] - X0[0] * D[2], X0[0] * D[1] - X0[1] * D[0]], xl = Math.hypot(...X); X.forEach((v, i) => { X[i] = v / xl; }); const Y = [D[1] * X[2] - D[2] * X[1], D[2] * X[0] - D[0] * X[2], D[0] * X[1] - D[1] * X[0]];
    Z.fill(-1e9); ID.fill(-1); const V = parts.map((q) => { const v = new Float32Array(q.P.length); for (let i = 0; i < q.P.length; i += 3) { const x = q.P[i] - c[0], yy = q.P[i + 1] - c[1], z = q.P[i + 2] - c[2]; v[i] = ((x * X[0] + yy * X[1] + z * X[2]) / rad * .5 + .5) * R; v[i + 1] = ((x * Y[0] + yy * Y[1] + z * Y[2]) / rad * .5 + .5) * R; v[i + 2] = x * D[0] + yy * D[1] + z * D[2]; } return v; });
    tris.forEach(([k, i], t) => { const v = V[k], I = parts[k].I, A = I[i] * 3, Bb = I[i + 1] * 3, C = I[i + 2] * 3, x0 = v[A], y0 = v[A + 1], x1 = v[Bb], y1 = v[Bb + 1], x2 = v[C], y2 = v[C + 1], det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0); if (Math.abs(det) < 1e-9) return;
      const ax = Math.max(0, Math.floor(Math.min(x0, x1, x2))), bx = Math.min(R - 1, Math.ceil(Math.max(x0, x1, x2))), ay = Math.max(0, Math.floor(Math.min(y0, y1, y2))), by = Math.min(R - 1, Math.ceil(Math.max(y0, y1, y2)));
      for (let py = ay; py <= by; py++) for (let px = ax; px <= bx; px++) { const qx = px + .5 - x0, qy = py + .5 - y0, u = (qx * (y2 - y0) - (x2 - x0) * qy) / det, w = ((x1 - x0) * qy - qx * (y1 - y0)) / det; if (u < -.001 || w < -.001 || u + w > 1.001) continue; const z = v[A + 2] + u * (v[Bb + 2] - v[A + 2]) + w * (v[C + 2] - v[A + 2]), o = py * R + px; if (z > Z[o]) { Z[o] = z; ID[o] = t; } } });
    for (let o = 0; o < ID.length; o++) if (ID[o] >= 0) seen[ID[o]]++;
  }
  const out = parts.map(() => []); tris.forEach(([k, i], t) => { if (seen[t] > (parts[k].part === 2 ? 2 : 0)) out[k].push(parts[k].I[i], parts[k].I[i + 1], parts[k].I[i + 2]); }); return out.map((a) => new Uint32Array(a));
}
function cluster(q, I, target, c) { // merge vertices by grid cell; the outermost one stands for its cell, so hair keeps its outline
  let lo = .002, hi = .14, best = null;
  for (let it = 0; it < 18; it++) {
    const s0 = (lo + hi) / 2, m = new Map(), rep = new Map(); for (const v of I) { if (rep.has(v)) continue; const x = q.P[v * 3], y = q.P[v * 3 + 1], z = q.P[v * 3 + 2], b = q.J[v * 4], hand = q.part !== 2 && (b === 9 || b === 17), s = s0 * (hand ? 2.4 : 1), key = `${Math.floor(x / s + .5)},${Math.floor(y / s)},${Math.floor(z / s + .5)},${q.part === 2 ? 0 : q.J[v * 4]},${x > 0 ? 1 : 0}`, d = Math.hypot(x - c[0], y - c[1], z - c[2]), e = m.get(key); if (!e) m.set(key, { v, d }); else if (d > e.d) { e.v = v; e.d = d; } rep.set(v, key); }
    const R = [], seen = new Set(); for (let i = 0; i < I.length; i += 3) { const a = m.get(rep.get(I[i])).v, b = m.get(rep.get(I[i + 1])).v, d = m.get(rep.get(I[i + 2])).v; if (a === b || b === d || a === d) continue; const key = [a, b, d].sort((x, y) => x - y).join(); if (seen.has(key)) continue; seen.add(key); R.push(a, b, d); }
    if (R.length / 3 > target) lo = s0; else { hi = s0; best = R; }
  }
  return new Uint32Array(best || []);
}
function lod(q, I, target, k, c) { // one part, one level
  if (!target) return new Uint32Array(0); const n = q.P.length / 3, A = new Float32Array(n * 5); for (let i = 0; i < n; i++) { A.set([q.N[i * 3], q.N[i * 3 + 1], q.N[i * 3 + 2], q.U[i * 2] * 8, q.U[i * 2 + 1] * 8], i * 5); }
  if (I.length / 3 <= target) return I; const w = [[.25, .25, .25, .5, .5], [.12, .12, .12, .25, .25], [.05, .05, .05, .08, .08]][k]; let R = I;
  if (q.part === 2 && I.length / 3 > target * 3) return cluster(q, S.simplifyWithAttributes(I, q.P, 3, A, 5, w, null, target * 6, .02, [])[0], target, c);
  for (const [flags, err] of [[[], .03], [[], .1], [['Prune'], .06], [[], 1]]) { const [r] = S.simplifyWithAttributes(R, q.P, 3, A, 5, w, null, target * 3, err, flags); if (r.length / 3 >= target * .55) R = r; if (R.length / 3 <= target * 1.15) return R; }
  const r = cluster(q, R, target, c); return r.length ? r : R;
}
const out = [], H = { bones: J.bones, white: J.white, scale: 1 / 16000, geo: [] }; let at = 0; const push = (a) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); out.push(b); const o = at; at += b.length; const pad = (4 - at % 4) % 4; if (pad) { out.push(Buffer.alloc(pad)); at += pad; } return o; };
for (const g of J.geo) {
  const parts = g.parts.map(read), head = g.kind === 'head'; const vis = g.name === 'tie' ? parts.map((q) => q.I) : visible(parts); const { parts: _, ...h } = g; h.lod = []; const log = [];
  for (let k = 0; k < 3; k++) {
    const V = [], Ix = []; let n = 0;
    parts.forEach((q, i) => { const kk = k === 2 && !head && q.part === 0 ? 1 : k, I = lod(q, vis[i], (head ? HT : T[g.name])[q.part][kk], kk, head ? [g.neckHead[0], g.neckHead[1] + .05, g.neckHead[2]] : [0, 1, 0]), m = new Map(); for (const v of I) { if (!m.has(v)) { m.set(v, n++); V.push([q, v]); } Ix.push(m.get(v)); } });
    const P = new Int16Array(n * 4), N = new Int8Array(n * 4), U = new Uint16Array(n * 2), SI = new Uint8Array(n * 4), SW = new Uint8Array(n * 4);
    V.forEach(([q, v], i) => { for (let a = 0; a < 3; a++) { P[i * 4 + a] = Math.round(q.P[v * 3 + a] * 16000); N[i * 4 + a] = Math.round(q.N[v * 3 + a] / (Math.hypot(q.N[v * 3], q.N[v * 3 + 1], q.N[v * 3 + 2]) || 1) * 127); } P[i * 4 + 3] = q.part + (head ? 8 : 0); U[i * 2] = Math.round(q.U[v * 2] * 65535); U[i * 2 + 1] = Math.round(q.U[v * 2 + 1] * 65535);
      let s = 0; for (let a = 0; a < 4; a++) { SI[i * 4 + a] = q.J[v * 4 + a]; SW[i * 4 + a] = Math.round(q.W[v * 4 + a] * 255); s += SW[i * 4 + a]; } SW[i * 4 + 3] = 0; s = SW[i * 4 + 1] + SW[i * 4 + 2]; SW[i * 4] = 255 - s; }); /* the shader reads three bones: they must add up to exactly 1 */
    if (k === 2 && head) { const W = new Map(), key = (i) => P[i * 4] + ',' + P[i * 4 + 1] + ',' + P[i * 4 + 2]; for (let t = 0; t < Ix.length; t += 3) { const [a, b, c] = [Ix[t], Ix[t + 1], Ix[t + 2]].map((i) => [P[i * 4], P[i * 4 + 1], P[i * 4 + 2]]), u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]), m = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; for (let e = 0; e < 3; e++) { const kk = key(Ix[t + e]), o = W.get(kk) || [0, 0, 0]; m.forEach((v, i) => { o[i] += v; }); W.set(kk, o); } } for (let i = 0; i < n; i++) { const o = W.get(key(i)) || [0, 1, 0], l = Math.hypot(...o) || 1; for (let a = 0; a < 3; a++) N[i * 4 + a] = Math.round(o[a] / l * 127); } }
    h.lod.push({ verts: n, tris: Ix.length / 3, p: push(P), n: push(N), u: push(U), si: push(SI), sw: push(SW), i: push(new Uint16Array(Ix)) }); log.push(`${n}v ${Ix.length / 3}t`);
  }
  H.geo.push(h); console.log(g.name.padEnd(9), 'visible', vis.map((a, i) => `${a.length / 3}/${parts[i].I.length / 3}`).join(' '), '->', log.join(' | '));
}
fs.writeFileSync(OUT + '/people.bin', Buffer.concat(out)); fs.writeFileSync(OUT + '/people.json', JSON.stringify(H)); console.log('people.bin', (at / 1024).toFixed(0), 'KB');
