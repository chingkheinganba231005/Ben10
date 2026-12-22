// Everything painted in the city: a board over every shop, signs that hang over the pavement, office and warehouse names,
// billboards on the roofs and big pictures on bare brick walls. Two sheets, two draws (tools/city/signs paints them).
import * as THREE from 'three';
import { CURB, rng } from './plan.js';
import { cityLit } from './shade.js';

/** The trade behind a name, so that the room behind the window fits it (facades.js TRADES). */
const TRADE = [[4, /OYSTERS|CHOWDER|Coffee|NOODLE|Kettle|Bakery|Diner|HERON|Kitchen|BEAN|Grain|DELI|GRILL|SLICE|Saffron|STACK|Taco|Ladle|CAFE|Rye|Dip|Pine|Cheese|MEATS/i], [5, /TAILOR|OUTFITTERS|Thrift|Baby|Umbrellas|SOLE|SHOE|Velvet|Fabrics|Ribbon|Surf|Kids/i], [6, /LAUNDRY|Cleaners/i], [7, /CROWN|Nails|DENTAL/i], [10, /MOSS|Florist/i], [8, /Fruit|Grocery|Market/i], [9, /OPTICS|JEWELERS|GALLERY|CAMERAS|FRAMES|Antiques|GUITARS|CLOCK|Kites|Easel|CYCLES|BEDS|Travel|BANK|FITNESS/i]];
const tradeOf = (n) => (TRADE.find(([, r]) => r.test(n)) || [2])[0];
/** Collects boxes and quads in the city's coordinates; a side of a box takes the colour at the rim of its picture. */
class Sheet {
  constructor(w, h) { this.w = w; this.h = h; this.p = []; this.n = []; this.u = []; this.i = []; this.v = 0; }
  quad(a, b, c, d, n, [x, y, w, h]) { // counter-clockwise from the front: a bottom left … d top left
    const U = [[x, y + h], [x + w, y + h], [x + w, y], [x, y]]; [a, b, c, d].forEach((q, k) => { this.p.push(...q); this.n.push(...n); this.u.push(U[k][0] / this.w, 1 - U[k][1] / this.h); }); const v = this.v; this.i.push(v, v + 1, v + 2, v, v + 2, v + 3); this.v += 4;
  }
  /** Board on a wall: centre (x, y, z), the wall's direction u and outward normal n = (-uz, ux); w0 back … w1 front. */
  board(x, y, z, ux, uz, W, H, w0, w1, r, back) {
    const nx = -uz, nz = ux, P = (u, v, w) => [x + ux * u + nx * w, y + v, z + uz * u + nz * w], a = W / 2, b = H / 2, e = 3, rim = (k) => [k[0], k[1], .5, .5], s = rim([r[0] + r[2] / 2, r[1] + r[3] - e]), t = rim([r[0] + r[2] / 2, r[1] + e]), l = rim([r[0] + e, r[1] + r[3] / 2]), q = rim([r[0] + r[2] - e, r[1] + r[3] / 2]);
    this.quad(P(-a, -b, w1), P(a, -b, w1), P(a, b, w1), P(-a, b, w1), [nx, 0, nz], r); this.quad(P(a, -b, w1), P(a, -b, w0), P(a, b, w0), P(a, b, w1), [ux, 0, uz], q); this.quad(P(-a, -b, w0), P(-a, -b, w1), P(-a, b, w1), P(-a, b, w0), [-ux, 0, -uz], l);
    this.quad(P(-a, b, w1), P(a, b, w1), P(a, b, w0), P(-a, b, w0), [0, 1, 0], t); this.quad(P(-a, -b, w0), P(a, -b, w0), P(a, -b, w1), P(-a, -b, w1), [0, -1, 0], s); if (back) this.quad(P(a, -b, w0), P(-a, -b, w0), P(-a, b, w0), P(a, b, w0), [-nx, 0, -nz], back);
  }
  mesh(mat, name) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(this.n.flatMap((v, i) => (i % 3 === 2 ? [v * 127, 0] : [v * 127]))), 4, true)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setIndex(this.i); g.computeBoundingSphere(); const m = new THREE.Mesh(g, mat); m.name = name; m.receiveShadow = true; return m;
  }
}

export class Signs {
  static async load(base, manager, small) {
    const L = new THREE.TextureLoader(manager), tex = async (n) => { const t = await L.loadAsync(base + n); if (small) { const c = document.createElement('canvas'); c.width = t.image.width / 2; c.height = t.image.height / 2; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(t.image, 0, 0, c.width, c.height); t.image = c; } t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = small ? 2 : 8; return t; };
    const s = new Signs(); [s.info, s.map, s.wall] = await Promise.all([fetch(base + 'signs.json').then((r) => r.json()), tex('signs.webp'), tex('murals.webp')]); return s;
  }

  build(buildings, marks, places = {}) {
    this.group = new THREE.Group(); this.group.name = 'signs'; const R = rng(904), C = this.info.cells, of = (k) => C.filter((c) => c.k === k), A = new Sheet(...this.info.size), W = new Sheet(2048, 1024), shops = of('shop'), offices = of('office'), sheds = of('shed'), blades = of('blade'), iron = C.find((c) => c.k === 'iron'), IR = [iron.r[0] + 8, iron.r[1] + 8, 6, 6], used = new Map(); this.count = { shops: 0, blades: 0, murals: 0, boards: 0 };
    // the same name never twice in one neighbourhood, and as rarely as possible in the whole city
    const pick = (list, s, fit) => { let best = null, top = -1e9; for (const c of list) { const L0 = used.get(c) || used.set(c, []).get(c); let d = 400; for (const [x, z] of L0) d = Math.min(d, Math.hypot(x - s.x, z - s.z)); const asp = c.r[2] / c.r[3], w = Math.min(fit.H * asp, fit.W), k = d + Math.min(w * 14, 60) - L0.length * 25 + R() * 24 - (fit.W < asp * fit.H * .62 ? 160 : 0); if (k > top) { top = k; best = c; } } used.get(best).push([s.x, s.z]); return best; };
    for (const s of buildings.signs) {
      if (s.id === 'mural') continue; const list = s.id === 'office' ? offices : s.id === 'shed' ? sheds : shops, c = pick(s.trade && list === shops ? shops.filter((q) => tradeOf(q.n) === s.trade) : list, s, s), asp = c.r[2] / c.r[3], w = Math.min(s.W, s.H * asp), h = w / asp; A.board(s.x, s.y, s.z, s.ux, s.uz, w, h, -.02, .035, c.r); this.count.shops++;
      if (list !== shops || !s.span || s.span < 3.6 || R() > .42) continue; // a sign hanging out over the pavement, at one end of the shop
      const b = blades.filter((q) => q.of.includes(c.n))[0] || blades.find((q) => q.n === c.pic); if (!b) continue; const e = R() < .5 ? -1 : 1, u = e * (s.span / 2 - .2), nx = -s.uz, nz = s.ux, S = .8, y = s.y + .525 + .3 + S / 2, o = .16 + S / 2, bx = s.x + s.ux * u + nx * o, bz = s.z + s.uz * u + nz * o;
      A.board(bx, y, bz, nx, nz, S, S, -.03, .03, b.r, b.r); const at = (w0, v) => [s.x + s.ux * u + nx * w0, y + v, s.z + s.uz * u + nz * w0]; for (const [w0, w1, v, t] of [[-.1, 1.05, S / 2 + .07, .035], [-.1, -.06, S / 2 - .2, .3]]) { const p = at((w0 + w1) / 2, v); A.board(p[0], p[1], p[2], nx, nz, w1 - w0, t, -.02, .02, IR, IR); } for (const w0 of [o - .27, o + .27]) { const p = at(w0, S / 2 + .03); A.board(p[0], p[1], p[2], nx, nz, .02, .08, -.01, .01, IR, IR); } this.count.blades++;
    }
    const gas = C.find((c) => c.n === 'gas'); if (marks.gasPole) for (const s of [-1, 1]) { const g = marks.gasPole; A.board(g.x + s * .15, g.y, g.z, 0, -s, 1.9, 2.4, 0, .03, gas.r); }
    // ---- pictures: murals, the two story buildings' fronts and the roofs
    const P = this.info.pics, M = this.info.murals; let n = 0; for (const s of buildings.signs) if (s.id === 'mural') { const k = n++ % M.length; W.quad(...this._rect(s, s.W, s.H, .025), [-s.uz, 0, s.ux], [k * 512 + 1, 1, 510, 638]); this.count.murals++; }
    if (places.mart) { const m = places.mart; W.board(m.x, m.y, m.z, m.ux, m.uz, m.W, m.W * 122 / 660, 0, .22, P.mart); }
    W.board(0, 17.98, 175.8, -1, 0, 24, 1.2, 0, .04, P.front); /* the frieze over the museum's columns */ if (marks.gasSign) { const g = marks.gasSign; A.board(g.x, g.y, g.z, -1, 0, 1.9, .74, 0, .05, [gas.r[0], gas.r[1], 158, 61]); }
    const names = ['museum', 'ferry', 'grocery', 'surf'], I = P.iron; this.roofs(buildings).forEach(({ x, z, y, ux, uz }, i) => { const L0 = 9.2, H = L0 / 2, r = P[names[i % 4]], nx = -uz, nz = ux, at = (u, w) => [x + ux * u + nx * w, z + uz * u + nz * w]; W.board(x, y + 1.5 + H / 2, z, ux, uz, L0, H, -.12, 0, r, I); for (const u of [-3.8, -1.3, 1.3, 3.8]) { let p = at(u, -.25); W.board(p[0], y + (1.5 + H) / 2, p[1], ux, uz, .16, 1.5 + H, -.08, .08, I, I); p = at(u, -1.6); W.board(p[0], y + 1.6, p[1], ux, uz, .12, 3.2, -.06, .06, I, I); p = at(u, -.92); W.board(p[0], y + 3.1, p[1], nx, nz, 1.35, .1, -.05, .05, I, I); W.board(p[0], y + .2, p[1], nx, nz, 1.35, .1, -.05, .05, I, I); } const c = at(0, .5); W.board(c[0], y + 1.42, c[1], ux, uz, L0, .06, -.42, .42, I, I); /* catwalk */ this.count.boards++; });
    this.mat = cityLit(new THREE.MeshStandardMaterial({ map: this.map, roughness: .62, metalness: 0, envMapIntensity: .7 })); this.matW = cityLit(new THREE.MeshStandardMaterial({ map: this.wall, roughness: .85, metalness: 0, envMapIntensity: .6, transparent: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    this.group.add(A.mesh(this.mat, 'signs'), W.mesh(this.matW, 'murals')); return this;
  }
  _rect(s, W, H, w) { const nx = -s.uz, nz = s.ux, P = (u, v) => [s.x + s.ux * u + nx * w, s.y + v, s.z + s.uz * u + nz * w], a = W / 2, b = H / 2; return [P(-a, -b), P(a, -b), P(a, b), P(-a, b)]; }

  /** Roofs that carry a billboard: medium-high corner houses facing the wide streets, well apart from each other. */
  roofs(buildings) {
    const out = [], cand = []; for (const f of buildings.footprints) { const it = f.it; if (it.set || !it.style || /rowhouse|shed|tower|glass/.test(it.style) || !(f.h > 9 && f.h < 21) || Math.min(it.w, it.d) < 10) continue; const s = Math.sin(it.rot), c = Math.cos(it.rot); cand.push({ x: it.x - s * 3.0, z: it.z - c * 3.0, y: f.h + CURB - .7, ux: c, uz: -s, h: f.h, k: (it.left || it.right ? 40 : 0) - Math.hypot(f.cx, f.cz + 60) * .12 }); }
    cand.sort((a, b) => b.k - a.k); for (const c of cand) { if (out.length >= 8) break; if (out.every((o) => Math.hypot(o.x - c.x, o.z - c.z) > 85)) out.push(c); } return (this.spots = out);
  }
  /** How strongly the boards glow by themselves: lit signs at dusk. */
  glow(k) { for (const m of [this.mat, this.matW]) { if (!m) continue; m.emissiveMap = m.map; m.emissive.setScalar(k); } }
}
