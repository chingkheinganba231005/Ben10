// Fills the streets and the insides of the blocks: what the ground is made of, trees, and every piece of furniture.
// Order: zones() before the ground is built (it only needs the buildings), then place() to add trees and props.
import { BLOCKS, SEGS, NODES, block, rng, CURB, QUAY_X, QUAY_Z, NORTH_Z, SW_Z, YARD_X, WEST_X, FAIR_X, LADDERS } from './plan.js';
import { WHEEL, SWINGS } from './fair.js';
import { BANDSTAND, PARK_SEATS } from './land.js';
import { G, Surf } from './ground.js';
import { TRUNK } from './treekinds.js';
import { JETTY } from './boats.js';

const ASPH = [.66, .66, .68], CONC = [.80, .79, .77], LAWN = [.92, 1, .88], PAINT = [.93, .92, .88], YEL = [.86, .62, .16], STONE = [.95, .93, .90];
const HOUSES = new Set(['ridge-north', 'ridge-foundry']), YARDS = new Set(['ridge-south', 'ridge-maple', 'ridge-union', 'ridge-flatiron', 'alder-flatiron']);
export const FOUNTAIN = { x: -154, z: -17, r: 7.5 }; // middle of the square
/** Places that stay free of trees and furniture: the story's scenes. [x0, x1, z0, z1] */
const KEEP = [[-13, 13, -131, -87], [-17, 17, 144, 184]];
const kept = (x, z, m = 0) => KEEP.some(([a, b, c, d]) => x > a - m && x < b + m && z > c - m && z < d + m);

/** How deep two outlines reach into each other (separating axes; negative = apart). */
const depth = (a, b) => { let m = 1e9; for (const [ux, uz] of [[a.ux, a.uz], [-a.uz, a.ux], [b.ux, b.uz], [-b.uz, b.ux]]) { const r = (q) => Math.abs(ux * q.ux + uz * q.uz) * q.hx + Math.abs(-ux * q.uz + uz * q.ux) * q.hz; m = Math.min(m, r(a) + r(b) - Math.abs((a.x - b.x) * ux + (a.z - b.z) * uz)); if (m < 0) break; } return m; };
/** Who stays where two things would overlap, and what belongs together anyway. */
const RANK = { trailer: 10, forklift: 8, stall: 8, stallB: 8, stallC: 8, booth: 9, pots: 4, net: 4, signal: 10, shelter: 9, container: 9, pump: 9, lamp: 8, lampPark: 8, cart: 8, stop: 7, hydrant: 7, fenceIron: 6, fence: 6, fenceWood: 6, table: 5, bench: 5, rack: 4, cabinet: 4, mailbox: 4, meter: 3, news: 3, bin: 3, planter: 3, chair: 3, parasol: 4, bike: 2, aboard: 1, carton: 1, trash: 1, cone: 1 };
const PAIRS = new Set(['container+trailer', 'parasol+table', 'chair+parasol', 'chair+table', 'bike+rack', 'fence+mailbox', 'planter+lampPark']);

export class Dress {
  constructor(buildings) { this.b = buildings; this.R = rng(911); this.paint = new Surf(); this.bays = []; this.fp = {}; for (const f of buildings.footprints) (this.fp[f.it.block] ||= []).push(f); this.jobs = []; this.solids = []; }
  pick(a) { return a[Math.floor(this.R() * a.length)]; }
  r(a, b) { return a + (b - a) * this.R(); }

  /** Free rectangle inside a block's rows of buildings. */
  inner(b) {
    const o = { X0: b.x0 + b.wx0, X1: b.x1 - b.wx1, Z0: b.z0 + b.wz0, Z1: b.z1 - b.wz1 }; Object.assign(o, { x0: o.X0, x1: o.X1, z0: o.Z0, z1: o.Z1 });
    for (const f of this.fp[b.id] || []) { const s = f.it.side; if (f.it.set === 'Downtown_Flatiron_1') continue; if (s === 'w') o.x0 = Math.max(o.x0, f.x1); else if (s === 'e') o.x1 = Math.min(o.x1, f.x0); else if (s === 's') o.z0 = Math.max(o.z0, f.z1); else o.z1 = Math.min(o.z1, f.z0); } return o;
  }
  alleys(id) { return this.b.alleys.filter((a) => a.block === id); }

  zones() {
    const out = {};
    for (const b of BLOCKS) {
      const I = this.inner(b), z = out[b.id] = { base: [G.concrete, CONC], rects: [] }, add = (x0, z0, x1, z1, l, t) => { if (x1 - x0 > .05 && z1 - z0 > .05) z.rects.push([x0, z0, x1, z1, l, t]); };
      for (const a of this.alleys(b.id)) { if (a.side === 's') add(a.a, I.Z0, a.b, I.z0, G.asphalt, ASPH); else if (a.side === 'n') add(a.a, I.z1, a.b, I.Z1, G.asphalt, ASPH); else if (a.side === 'w') add(I.X0, a.a, I.x0, a.b, G.asphalt, ASPH); else add(I.x1, a.a, I.X1, a.b, G.asphalt, ASPH); }
      const kind = HOUSES.has(b.id) ? 'houses' : YARDS.has(b.id) ? 'yards' : { 'alder-maple': 'square', 'linden-north': 'plaza', 'alder-north': 'school', 'linden-foundry': 'site', 'linden-maple': 'gas', 'linden-flatiron': 'wedge' }[b.id] || (b.row === 0 ? 'works' : 'lot');
      this[kind](b, I, z, add); z.kind = kind;
    }
    return this.zones0 = out;
  }
  // ---- block kinds: each sets its ground and queues the furniture
  line(x0, z0, x1, z1, w = .1, c = PAINT) { const y = CURB + .006; if (Math.abs(x1 - x0) > Math.abs(z1 - z0)) this.paint.rect(x0, z0 - w / 2, x1, z0 + w / 2, y, G.plaster ?? G.concrete, c); else this.paint.rect(x0 - w / 2, z0, x0 + w / 2, z1, y, G.concrete, c); }
  /** Car park: rows of bays along the long sides (and a double row in the middle when there is room). */
  parking(x0, z0, x1, z1, { full = .62, trees = true, add } = {}) {
    const alongZ = z1 - z0 > x1 - x0, W = alongZ ? x1 - x0 : z1 - z0, L = alongZ ? z1 - z0 : x1 - x0, D = 5, BW = 2.65; if (W < 11 || L < 9) return;
    const at = (u, v) => (alongZ ? [x0 + u, z0 + v] : [x0 + v, z0 + u]), rows = [[0, D, 1]]; if (W >= 16.5) rows.push([W - D, W, -1]); if (W >= 34) { const m = W / 2; rows.push([m - D, m, -1], [m, m + D, 1]); }
    for (const [u0, u1, dir] of rows) {
      const n = Math.floor((L - 2.4) / BW), v0 = (L - n * BW) / 2; for (let i = 0; i <= n; i++) { const [ax, az] = at(u0 + (dir > 0 ? .3 : 0), v0 + i * BW), [bx, bz] = at(u1 - (dir > 0 ? 0 : .3), v0 + i * BW); this.line(ax, az, bx, bz); }
      for (let i = 0; i < n; i++) {
        const [cx, cz] = at((u0 + u1) / 2, v0 + (i + .5) * BW);
        if (trees && i % 8 === 4) { const [ax, az] = at(u0 + .2, v0 + i * BW + .25), [bx, bz] = at(u1 - .2, v0 + (i + 1) * BW - .25); add(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), G.lawn, LAWN); this.jobs.push((o) => { o.tree(o.pick([1, 1, 0]), cx, cz, o.r(.75, .95)); o.tree(7, cx + (alongZ ? dir * 1.4 : .4), cz + (alongZ ? .4 : dir * 1.4), o.r(.3, .42)); }); continue; }
        this.bays.push({ x: cx, z: cz, rot: alongZ ? (dir > 0 ? -Math.PI / 2 : Math.PI / 2) : dir > 0 ? Math.PI : 0, full });
      }
    }
    const nl = Math.max(1, Math.round(L / 26)); this.jobs.push((o) => { for (let i = 0; i < nl; i++) { const [lx, lz] = at(D + .7, (i + .5) * L / nl); o.p('lamp', lx, lz, alongZ ? Math.PI / 2 : 0); } });
  }
  lot(b, I, z, add) {
    add(I.x0, I.z0, I.x1, I.z1, G.asphalt, ASPH); this.parking(I.x0 + 1.6, I.z0 + 1.6, I.x1 - 1.6, I.z1 - 1.6, { add }); this.service(I);
  }
  /** Bins, crates and machines along the backs of the shops. */
  service(I, n = 1) {
    this.jobs.push((o) => {
      for (const s of [0, 1]) for (let v = I.z0 + 3; v < I.z1 - 3; v += o.r(5, 11)) { const x = s ? I.x1 - .85 : I.x0 + .85, rot = s ? -Math.PI / 2 : Math.PI / 2, q = o.R() / n; if (q < .16) o.p('dumpster', x + (s ? -.1 : .1), v, rot); else if (q < .28) o.p('ac', x, v, rot); else if (q < .36) { o.p('load', x + (s ? .1 : -.1), v, rot + o.r(-.1, .1)); } else if (q < .46) { o.p('pallet', x, v, o.r(0, 3)); o.p('pallet', x + .06, v + .05, o.r(0, .4), { y: CURB + .15 }); if (o.R() < .5) o.p('pallet', x - .05, v, o.r(0, .5), { y: CURB + .3 }); } else if (q < .56) { o.p('trash', x, v, o.r(0, 6)); o.p('carton', x + (s ? .15 : -.15), v + .85, o.r(-.4, .4)); } else if (q < .63) { o.p('carton', x, v, .2); o.p('carton', x, v + .02, .5, { y: CURB + .36, s: .85 }); o.p('carton', x + (s ? -.6 : .6), v + .1, 1.1, { s: .9 }); } else if (q < .69) o.p('barrel', x, v, 0); else if (q < .74) o.p('tyres', x, v, 0); }
    });
  }
  /** Back gardens behind terraced houses around a shared green. */
  yards(b, I, z, add) {
    add(I.x0, I.z0, I.x1, I.z1, G.lawn, LAWN); const W = I.x1 - I.x0, L = I.z1 - I.z0, D = Math.min(10.5, W * .23), Dz = Math.min(9, L * .16);
    const cx0 = I.x0 + D + 1, cx1 = I.x1 - D - 1, cz0 = I.z0 + Dz + 1, cz1 = I.z1 - Dz - 1, al = this.alleys(b.id);
    add(cx0, cz0, cx1, cz0 + 1.6, G.gravel, [1, .97, .92]); add(cx0, cz1 - 1.6, cx1, cz1, G.gravel, [1, .97, .92]); add(cx0, cz0, cx0 + 1.6, cz1, G.gravel, [1, .97, .92]); add(cx1 - 1.6, cz0, cx1, cz1, G.gravel, [1, .97, .92]);
    for (const a of al) { if (a.side === 's') add(a.a, I.z0, a.b, cz0, G.gravel, [1, .97, .92]); if (a.side === 'n') add(a.a, cz1, a.b, I.z1, G.gravel, [1, .97, .92]); if (a.side === 'e') add(cx1, a.a, I.x1, a.b, G.gravel, [1, .97, .92]); if (a.side === 'w') add(I.x0, a.a, cx0, a.b, G.gravel, [1, .97, .92]); }
    const mx = (cx0 + cx1) / 2, mz = (cz0 + cz1) / 2, feat = { 'ridge-maple': 'court', 'ridge-south': 'play', 'ridge-union': 'plots', 'ridge-flatiron': 'play', 'alder-flatiron': 'court' }[b.id];
    if (feat === 'court') { add(mx - 7.5, mz - 9, mx + 7.5, mz + 9, G.asphalt, [.62, .74, .70]); this.court(mx, mz, 7, 8.5); }
    if (feat === 'play') { add(mx - 6.5, mz - 7, mx + 6.5, mz + 7, G.sand, [1, .95, .86]); this.jobs.push((o) => { o.p('swing', mx - 1.5, mz + 3.5, 0); o.p('slide', mx + 2.5, mz - 3, .6); o.p('bench', mx - 5.4, mz - 2, Math.PI / 2); }); }
    if (feat === 'plots') this.jobs.push((o) => { for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) { const x = mx - 4 + i * 4, q = mz - 5 + j * 3; o.p('planterBox', x, q, 0, { s: 1.2 }); o.tree(7, x - .4, q, .16); o.tree(7, x + .4, q, .13); } o.p('shed', mx - 7.5, mz + 6, .3); o.p('barrel', mx - 5.8, mz + 7, 0); });
    this.jobs.push((o) => {
      const yard = (x0, z0, x1, z1, dx, dz) => { // one garden; (dx, dz) points away from the house
        const w = dz ? x1 - x0 : z1 - z0, d = dz ? z1 - z0 : x1 - x0, hx = dx > 0 ? x0 : x1, hz = dz > 0 ? z0 : z1, P = (u, v) => (dz ? [x0 + u, hz + dz * v] : [hx + dx * v, z0 + u]); const f = (o.k = (o.k || 0) + 1) % 5 === 0 ? 'fence' : 'fenceWood';
        const [a, b1] = P(0, .1), [c, d1] = P(0, d), [e, f1] = P(w, d); o.fence(f, a, b1, c, d1); const gx = c + (e - c) * .5, gz = d1 + (f1 - d1) * .5, k = 1.2 / w; o.fence(f, c, d1, gx - (e - c) * k, gz - (f1 - d1) * k); o.fence(f, gx + (e - c) * k, gz + (f1 - d1) * k, e, f1);
        const q = o.R(); if (q < .4) { const [x, y] = P(w * o.r(.3, .7), d * o.r(.5, .72)); o.tree(o.pick([1, 1, 0, 2]), x, y, o.r(.55, .8)); } if (o.R() < .3) { const [x, y] = P(1.6, d - 1.6); o.p('shed', x, y, dz ? (dz > 0 ? Math.PI : 0) : dx > 0 ? -Math.PI / 2 : Math.PI / 2, { s: .8 }); }
        for (let i = 0; i < 2; i++) if (o.R() < .7) { const [x, y] = P(i ? w - .8 : .8, d * o.r(.3, .8)); o.tree(7, x, y, o.r(.28, .46)); } const [tx, ty] = P(w * .5, 2.4); if (q > .55 && q < .72) o.p('picnic', tx, ty, dz ? 0 : Math.PI / 2); else if (q > .72 && q < .9) { o.p('table', tx, ty, 0); o.p('chair', tx + .8, ty, -Math.PI / 2); o.p('chair', tx - .8, ty, Math.PI / 2); if (o.R() < .5) o.p('parasol', tx + .1, ty + .62, 0, { s: .9 }); } const [bx, by] = P(.55, .7); if (o.R() < .5) o.p('binRound', bx, by, 0);
      };
      const cut = (s, p0, p1) => al.some((a) => a.side === s && a.a < p1 - .3 && a.b > p0 + .3);
      for (const f of this.fp[b.id]) { const s = f.it.side; if (s === 'w' && f.z1 > I.z0 + 2 && f.z0 < I.z1 - 2) yard(I.x0, Math.max(f.z0, I.z0), I.x0 + D, Math.min(f.z1, I.z1), 1, 0); else if (s === 'e' && f.z1 > I.z0 + 2 && f.z0 < I.z1 - 2) yard(I.x1 - D, Math.max(f.z0, I.z0), I.x1, Math.min(f.z1, I.z1), -1, 0); else if ((s === 's' || s === 'n') && f.x0 > I.x0 + D - 2 && f.x1 < I.x1 - D + 2) { if (s === 's') yard(f.x0, I.z0, f.x1, I.z0 + Dz, 0, 1); else yard(f.x0, I.z1 - Dz, f.x1, I.z1, 0, -1); } }
      for (let i = 0; i < 16; i++) { const x = o.r(cx0 + 3, cx1 - 3), q = o.r(cz0 + 3, cz1 - 3); if (Math.abs(x - mx) < 9 && Math.abs(q - mz) < 11) continue; o.tree(o.pick([2, 3, 0, 1, 1]), x, q, o.r(.6, .85), 5); }
      for (const [x, q, r] of [[cx0 + 2.2, mz - 8, Math.PI / 2], [cx1 - 2.2, mz + 8, -Math.PI / 2], [mx + 6, cz0 + 2.2, 0], [mx - 6, cz1 - 2.2, Math.PI]]) o.p('bench', x, q, r); for (const [x, q] of [[cx0 - .5, cz0 - .4], [cx1 + .5, cz1 + .4], [cx0 - .5, cz1 + .4], [cx1 + .5, cz0 - .4]]) o.p('lampPark', x, q, 0);
    });
  }
  court(x, z, hx, hz) { // ball court: outline, centre circle, two hoops
    this.line(x - hx, z - hz, x + hx, z - hz); this.line(x - hx, z + hz, x + hx, z + hz); this.line(x - hx, z - hz, x - hx, z + hz); this.line(x + hx, z - hz, x + hx, z + hz); this.line(x - hx, z, x + hx, z);
    for (const s of [-1, 1]) { this.line(x - 1.8, z + s * hz - (s > 0 ? 4.6 : 0), x - 1.8, z + s * hz + (s > 0 ? 0 : 4.6)); this.line(x + 1.8, z + s * hz - (s > 0 ? 4.6 : 0), x + 1.8, z + s * hz + (s > 0 ? 0 : 4.6)); this.line(x - 1.8, z + s * (hz - 4.6), x + 1.8, z + s * (hz - 4.6)); }
    this.ring(x, z, 1.8, .1); this.jobs.push((o) => { o.p('hoop', x, z - hz - .2, 0); o.p('hoop', x, z + hz + .2, Math.PI); });
  }
  ring(x, z, r, w, c = PAINT, n = 32) { for (let i = 0; i < n; i++) { const a = i / n * 6.2832, b = (i + 1) / n * 6.2832; this.paint.floor([[x + Math.cos(a) * r, z + Math.sin(a) * r], [x + Math.cos(b) * r, z + Math.sin(b) * r], [x + Math.cos(b) * (r + w), z + Math.sin(b) * (r + w)], [x + Math.cos(a) * (r + w), z + Math.sin(a) * (r + w)]], CURB + .006, G.concrete, c); } }
  /** Detached houses: lawns, drives, hedges and big trees. */
  houses(b, I, z, add) {
    z.base = [G.lawn, LAWN]; const mid = (I.X0 + I.X1) / 2, fs = this.fp[b.id] || [];
    for (const f of fs) { const w = f.it.side === 'w', px = w ? I.X0 : I.X1, near = w ? f.x0 : f.x1, dz = f.z1 + 2.3; add(Math.min(px, near + (w ? 6 : -6)), dz - 1.35, Math.max(px, near + (w ? 6 : -6)), dz + 1.35, G.concrete, [.86, .85, .83]); add(Math.min(px, near), f.cz - .6, Math.max(px, near), f.cz + .6, G.paving, STONE); this.bays.push({ x: (px + near) / 2 + (w ? 2.6 : -2.6), z: dz, rot: w ? Math.PI / 2 : -Math.PI / 2, full: .75 }); }
    this.jobs.push((o) => {
      for (const f of fs) {
        const w = f.it.side === 'w', s = w ? 1 : -1, px = w ? I.X0 : I.X1, hx = w ? f.x1 : f.x0, z0 = f.z0 - 2, z1 = f.z1 + 4;
        if (o.R() < .6) { o.fence('fence', px + s * .3, z0, px + s * .3, f.cz - .9); o.fence('fence', px + s * .3, f.cz + .9, px + s * .3, f.z1 + .8); } else for (let q = z0; q < f.z1; q += 1.5) if (Math.abs(q - f.cz) > 1.3) o.tree(7, px + s * .8, q, o.r(.26, .32));
        o.tree(o.pick([1, 1, 0]), px + s * 2.6, f.z0 + 1.2, o.r(.7, .95)); o.tree(7, (w ? f.x0 : f.x1) - s * .7, f.cz + 2.6, .3); o.tree(7, (w ? f.x0 : f.x1) - s * .7, f.cz - 2.6, .34); if (o.R() < .5) o.p('mailbox', px + s * .5, f.z1 + .4, w ? -Math.PI / 2 : Math.PI / 2, { s: .85 });
        o.fence('fenceWood', hx, z1 - .4, mid - s * 1.5, z1 - .4); const bx = hx + s * 7; o.tree(o.pick([2, 3, 2, 0]), hx + s * o.r(11, 16), f.cz + o.r(-3, 3), o.r(.7, .95)); if (o.R() < .55) o.p('shed', mid - s * 4, f.z0 + 1.2, w ? -Math.PI / 2 : Math.PI / 2); if (o.R() < .6) o.p('picnic', bx, f.cz, o.r(0, 3)); else { o.p('table', bx, f.cz, 0); o.p('parasol', bx + .05, f.cz + .62, 0); for (const a of [0, 1.6, 3.2]) o.p('chair', bx + Math.cos(a) * .85, f.cz + Math.sin(a) * .85, Math.atan2(-Math.cos(a), -Math.sin(a))); }
        for (let i = 0; i < 4; i++) o.tree(7, hx + s * o.r(3, 16), z1 - 1.3 - o.R(), o.r(.28, .5));
      }
      o.fence('fenceWood', mid, I.Z0 + 2, mid, I.Z1 - 2);
    });
  }
  /** Behind the harbour sheds: a hard yard full of goods. */
  works(b, I, z, add) {
    z.base = [G.concrete, [.70, .70, .69]]; add(I.x0, I.Z0, I.x1, I.Z1, G.asphalt, ASPH); const mx = (I.x0 + I.x1) / 2; for (let q = I.Z0 + 4; q < I.Z1 - 4; q += 8) this.line(mx, q, mx, q + 4, .12, YEL);
    this.jobs.push((o) => {
      for (const s of [0, 1]) for (let q = I.Z0 + 5; q < I.Z1 - 6; q += o.r(6, 9)) { const x = s ? I.x1 - 2.2 : I.x0 + 2.2, k = o.R(); if (k < .3) { o.p('container', x, q + 1, Math.PI / 2 + (s ? Math.PI : 0)); if (o.R() < .4) o.p('container', x, q + 1, Math.PI / 2 + (s ? Math.PI : 0), { y: CURB + 2.59 }); q += 3; } else if (k < .5) { o.p('load', x, q, o.r(-.1, .1)); o.p('load', x, q + 1.5, o.r(-.1, .1)); if (o.R() < .5) o.p('load', x, q + .7, .05, { y: CURB + 1.15 }); } else if (k < .62) for (let i = 0; i < 5; i++) o.p('barrel', x + (i % 2) * .65 - .3, q + Math.floor(i / 2) * .66, 0); else if (k < .72) o.p('spool', x, q, o.r(0, 3)); else if (k < .82) o.p('tyres', x, q, 0); else if (k < .9) o.p('dumpster', x, q, s ? -Math.PI / 2 : Math.PI / 2); }
      for (let i = 0; i < 2; i++) o.p('lamp', mx, I.Z0 + (i + .5) * (I.Z1 - I.Z0) / 2, 0); for (let i = 0; i < 3; i++) o.p('cone', mx + o.r(-3, 3), o.r(I.Z0 + 8, I.Z1 - 8), 0);
    });
  }
  /** Square with a fountain, lawns, and paths on the diagonals. */
  square(b, I, z, add) {
    const { x, z: cz } = FOUNTAIN, hx = Math.min(x - I.X0, I.X1 - x), hz = Math.min(cz - I.Z0, I.Z1 - cz); z.base = [G.paving, STONE]; const p = 2.4, e = 3.4;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const x0 = x + sx * p, z0 = cz + sz * p, x1 = x + sx * (hx - e), z1 = cz + sz * (hz - e); // four lawns, notched for the round middle
      const q = 12.5, R = (a, b1, c, d) => add(Math.min(a, c), Math.min(b1, d), Math.max(a, c), Math.max(b1, d), G.lawn, LAWN); R(x + sx * q, z0, x1, z1); R(x0, cz + sz * q, x + sx * q, z1); R(x + sx * (q * .72), cz + sz * (q * .72), x + sx * q, cz + sz * q); }
    for (const [w, l, t] of [[12.4, G.brick, [.95, .9, .86]], [9.6, G.granite, [.9, .9, .9]]]) add(x - w * .70, cz - w * .70, x + w * .70, cz + w * .70, l, t);
    this.jobs.push((o) => {
      for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283 + .39; o.p('bench', x + Math.cos(a) * 11.2, cz + Math.sin(a) * 11.2, Math.atan2(-Math.cos(a), -Math.sin(a))); } for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; o.p('lampPark', x + Math.cos(a) * 12.4, cz + Math.sin(a) * 12.4, 0); }
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { for (let i = 0; i < 4; i++) o.tree(i % 2 ? 0 : 2, x + sx * (15 + i * 6.4), cz + sz * (hz - 6.5), o.r(.85, 1), 3); for (let i = 0; i < 3; i++) o.tree(i % 2 ? 1 : 0, x + sx * (hx - 6), cz + sz * (6 + i * 7), o.r(.85, 1), 3); o.tree(3, x + sx * 21, cz + sz * 15, o.r(.85, 1), 3); for (let i = 0; i < 5; i++) o.tree(7, x + sx * (14 + i * 1.5), cz + sz * 3.4, .24); o.p('planter', x + sx * 8.2, cz + sz * 8.2, 0); o.tree(7, x + sx * 8.2, cz + sz * 8.2, .26, 0, CURB + .5); }
      for (const s of [-1, 1]) { for (let i = 0; i < 3; i++) { o.p('lampPark', x + s * (17 + i * 9), cz + 2.9, 0); o.p('bench', x + s * (20 + i * 9), cz - 2.5, 0); o.p('bin', x + s * (22 + i * 9), cz - 2.6, 0); } o.p('lampPark', x + 2.9, cz + s * 20, 0); }
      o.p('cart', x + 30, cz + hz - 1.9, Math.PI); o.p('cart', x - 20, cz - hz + 1.9, 0); o.p('flag', x - 4.2, cz + hz - 2, 0); o.p('flag', x + 4.2, cz + hz - 2, 0); for (const [tx, tz] of [[x - 33, cz + hz - 2], [x - 28, cz + hz - 1.8]]) o.cafe(tx, tz);
    });
  }
  /** Museum plaza: the museum stands in the middle (museum.js), lawns and tree rows either side. */
  plaza(b, I, z, add) {
    z.base = [G.paving, STONE]; add(-15, I.Z0, 15, 184, G.granite, [.96, .95, .93]); for (let q = I.Z0 + 4; q < 172; q += 8) add(-15, q, 15, q + .5, G.brick, [.85, .80, .76]); for (const s of [-1, 1]) add(s > 0 ? 14.4 : -15, I.Z0, s > 0 ? 15 : -14.4, 184, G.brick, [.85, .80, .76]);
    for (const s of [-1, 1]) { const x0 = s > 0 ? 20 : -40, x1 = s > 0 ? 40 : -20; add(x0, 150, x1, 176, G.lawn, LAWN); add(s > 0 ? 44 : I.X0 + 4, 150, s > 0 ? I.X1 - 4 : -44, 194, G.lawn, LAWN); add(s > 0 ? 46 : I.X0, 198, s > 0 ? I.X1 : -46, 240, G.asphalt, ASPH); this.parking(s > 0 ? 48 : I.X0 + 1, 199.5, s > 0 ? I.X1 - 1 : -48, 239, { add, full: .5 }); }
    add(-44, 226, 44, I.Z1, G.lawn, LAWN);
    this.jobs.push((o) => {
      for (const s of [-1, 1]) {
        for (let i = 0; i < 4; i++) { o.tree(0, s * 23, 153.5 + i * 7, .95, 1); o.tree(0, s * 37, 153.5 + i * 7, .92, 1); } for (let i = 0; i < 3; i++) { o.p('bench', s * 17.2, 152 + i * 9, s > 0 ? -Math.PI / 2 : Math.PI / 2); o.p('lampPark', s * 18.2, 156.5 + i * 9, 0); } o.p('flag', s * 13, 150, 0); o.p('flag', s * 13, 146.5, 0); for (let i = 0; i < 6; i++) o.tree(7, s * (20.6), 151.5 + i * 4.5, .24); o.p('bin', s * 17.4, 158, 0);
        for (let i = 0; i < 9; i++) o.tree(o.pick([2, 3, 0, 1]), s * o.r(50, 88), o.r(154, 190), o.r(.75, .95), 6); for (let i = 0; i < 2; i++) o.p('picnic', s * (58 + i * 16), 170 + i * 8, o.r(0, 3)); o.p('planter', s * 19, 182, 0, { s: 1.2 }); o.tree(7, s * 19, 182, .32, 0, CURB + .6);
        for (let i = 0; i < 5; i++) o.tree(o.pick([1, 0]), s * (12 + i * 7), 234 + o.r(-3, 3), o.r(.7, .9), 3); for (let i = 0; i < 5; i++) o.p('bollard', s * (3 + i * 2.6), 146.2, 0);
      }
      o.p('shelter', -28, 146.6, Math.PI); o.p('cart', 27, 147.4, Math.PI);
    });
  }
  /** School yard: ball court, playground, trees. */
  school(b, I, z, add) {
    add(I.x0, I.z0, I.x1, I.z1, G.lawn, LAWN); const x = (I.x0 + I.x1) / 2, z0 = I.z0 + 8; add(I.x0 + 2, z0, I.x1 - 2, z0 + 24, G.asphalt, [.74, .66, .60]); this.court(x - 7, z0 + 12, 6, 10); this.court(x + 8, z0 + 12, 6, 10); add(x - 9, z0 + 30, x + 9, z0 + 44, G.sand, [1, .95, .86]); add(I.x0 + 2, z0 + 24, I.x1 - 2, z0 + 28, G.paving, STONE);
    this.jobs.push((o) => { o.p('swing', x - 4.5, z0 + 34, 0); o.p('swing', x + 4.5, z0 + 34, 0); o.p('slide', x - 4, z0 + 40, 1.2); o.p('slide', x + 5, z0 + 40, -.8); for (let i = 0; i < 4; i++) o.p('bench', x - 9 + i * 6, z0 + 25.2, 0); o.p('rack', x + 12, z0 + 26, 0); o.p('bike', x + 12.4, z0 + 26, .1); o.p('rack', x + 13.5, z0 + 26, 0); for (let i = 0; i < 9; i++) o.tree(o.pick([2, 3, 1]), o.r(I.x0 + 4, I.x1 - 4), i < 5 ? o.r(z0 + 46, I.z1 - 4) : o.r(I.z0 + 1, z0 - 1), o.r(.7, .95), 5); o.fence('fenceIron', I.x0 + 8, I.Z0 + .4, I.x1 - 2, I.Z0 + .4); o.fence('fenceIron', I.x0 + 4, I.Z1 - .4, I.X1 - .4, I.Z1 - .4); });
  }
  /** Building site: a concrete frame going up behind a fence. */
  site(b, I, z, add) {
    add(I.x0, I.z0, I.X1, I.Z1, G.gravel, [.86, .80, .72]); this.site0 = { x0: I.x0 + 12, x1: I.X1 - 8, z0: I.z0 + 12, z1: I.Z1 - 10 };
    this.jobs.push((o) => { const S = this.site0; o.fence('fenceWood', I.X1 - .4, I.z0 + 1, I.X1 - .4, S.z1 - 5); o.fence('fenceWood', I.X1 - .4, S.z1 + 1, I.X1 - .4, I.Z1 - .4); o.fence('fenceWood', I.x0 + 1, I.Z1 - .4, I.X1 - .4, I.Z1 - .4); for (const s of [0, 1]) o.p('barrierA', I.X1 - 1.6, S.z1 - 4 + s * 3, Math.PI / 2); o.p('container', I.x0 + 5, I.z0 + 7, Math.PI / 2, { tint: [.80, .56, .22] }); o.p('container', I.x0 + 5, I.z0 + 14.5, Math.PI / 2); for (let i = 0; i < 6; i++) o.p('drum', S.x1 + 2.5, S.z0 + i * 4, 0); for (let i = 0; i < 5; i++) o.p('load', S.x0 - 3.2, S.z0 + 6 + i * 1.6, o.r(-.1, .1)); for (let i = 0; i < 3; i++) o.p('spool', S.x0 - 6, S.z1 - 10 + i * 1.6, 0); for (let i = 0; i < 7; i++) o.p('barrel', S.x1 + 4 + (i % 2) * .7, S.z1 - 14 + Math.floor(i / 2) * .7, 0); for (let i = 0; i < 9; i++) o.p('cone', o.r(S.x0 - 4, S.x1 + 5), S.z1 + o.r(2, 6), 0); for (let i = 0; i < 4; i++) o.p('pallet', S.x0 - 5, S.z0 + 16 + i * .1, i * .2, { y: CURB + i * .15 }); o.p('dumpster', S.x1 + 4, S.z0 + 2, -Math.PI / 2, { tint: [.80, .52, .18] }); });
  }
  /** Filling station on Maple Street, car park behind it. */
  gas(b, I, z, add) {
    const x = (I.x0 + I.x1) / 2, z0 = I.Z0; add(I.x0, z0, I.x1, z0 + 26, G.concrete, [.88, .87, .85]); this.gas0 = { x, z: z0 + 9.5, w: Math.min(17, I.x1 - I.x0 - 8), d: 9 }; add(I.x0, z0 + 34, I.x1, I.Z1, G.asphalt, ASPH); this.parking(I.x0 + 1.5, z0 + 36, I.x1 - 1.5, I.Z1 - 2, { add });
    this.jobs.push((o) => { const S = this.gas0; for (const s of [-1, 1]) { for (const q of [-2.2, 2.2]) o.p('pump', x + s * 4.2, S.z + q, Math.PI / 2); o.p('bollard', x + s * 4.2, S.z - 4, 0); o.p('bollard', x + s * 4.2, S.z + 4, 0); } o.p('bin', x + 4.2, S.z, 0, { s: .9 }); o.p('tyres', x - 7, z0 + 25, 0); o.p('tyres', x - 8, z0 + 25.2, 0); o.p('news', x + 5, z0 + 25.3, Math.PI); o.p('dumpster', I.x0 + 2, z0 + 30, Math.PI / 2); for (const s of [-1, 1]) o.tree(1, x + s * (S.w / 2 + 2.4), z0 + 1.6, .8); });
  }
  /** Behind the wedge-shaped tower: paved courts with parking on both sides. */
  wedge(b, I, z, add) {
    z.base = [G.paving, STONE]; for (const s of [-1, 1]) { const x0 = s > 0 ? 30 : -76, x1 = s > 0 ? 64 : -34; add(x0, I.z0 + 1, x1, -217, G.asphalt, ASPH); this.parking(x0 + 1, I.z0 + 2, x1 - 1, -218, { add }); }
    this.jobs.push((o) => { for (const s of [-1, 1]) { for (let i = 0; i < 3; i++) o.p('planter', s * (6 + i * 6), -186.6, 0); for (let i = 0; i < 3; i++) o.tree(7, s * (6 + i * 6), -186.6, .27, 0, CURB + .5); o.p('bench', s * 9, -185.6, 0); o.p('bench', s * 15, -185.6, 0); } o.p('news', 3, -185.4, 0); });
  }

  // ------------------------------------------------------------------ streets
  /** Add trees and furniture; T: TreeField, P: PropField. */
  place(T, P) {
    const o = this, taken = new Map(), key = (x, z) => Math.floor(x / 4) * 7919 + Math.floor(z / 4); this.P = P; this.T = T; this.trees = [];
    const near = (x, z, r) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [a, b, c] of taken.get(key(x + i * 4, z + j * 4)) || []) if (Math.hypot(a - x, b - z) < r + c) return true; return false; };
    const mark = (x, z, r) => { const k = key(x, z); (taken.get(k) || taken.set(k, []).get(k)).push([x, z, r]); }; this.near = near; this.mark = mark;
    this.p = (t, x, z, rot = 0, opt) => { if (kept(x, z) && t !== 'flag' && t !== 'cover' && t !== 'drain') return null; const q = P.add(t, x, z, rot, { y: CURB, ...opt }); if (!q.D.flat && !(opt?.y > CURB + .1)) mark(x, z, Array.isArray(q.D.r) ? Math.max(...q.D.r) * .8 : q.D.r); return q; };
    this.tree = (k, x, z, s = 1, gap = 0, y = CURB) => { if (kept(x, z, 1) || (gap && near(x, z, gap))) return null; const t = T.add(k, x, y, z, s, this.R() * 6.28, this.r(.9, 1.1)); mark(x, z, k === 7 ? .5 * s * 1.6 : gap || .4); if (k !== 7) this.trees.push(t); return t; };
    this.fence = (type, ax, az, bx, bz) => { const L = Math.hypot(bx - ax, bz - az), m = type === 'fenceIron' ? 2.4 : 2, n = Math.max(1, Math.round(L / m)); if (L < .8) return; const rot = Math.atan2(-(bz - az), bx - ax); for (let i = 0; i < n; i++) { const t = (i + .5) / n; P.add(type, ax + (bx - ax) * t, az + (bz - az) * t, rot, { y: CURB, s: L / n / m }); } };
    this.cafe = (x, z) => { const a = this.r(0, 1); this.p('table', x, z, 0); this.p('chair', x + .75, z + .05, -Math.PI / 2 + a * .3); this.p('chair', x - .75, z - .05, Math.PI / 2 + a * .3); };
    for (const j of this.jobs) j(this);
    this.streets(); this.shops(); this.promenade(); this.harbour(); this.edges(); this.courts(); this._untangle();
    return this;
  }
  /** Bare paving between the buildings (forecourts, courts behind the towers) becomes a place to sit: trees, benches, planters, a food cart. */
  courts() {
    const HARD = new Set([G.concrete, G.paving, G.granite, G.brick]); this.courtSpots = [];
    for (const b of BLOCKS) {
      const z = this.zones0?.[b.id]; if (!z || /^(site|works|gas|plaza)$/.test(z.kind)) continue; const I = this.inner(b), W = Math.floor(I.X1 - I.X0), H = Math.floor(I.Z1 - I.Z0), D = new Int16Array(W * H).fill(99), Q = [], fs = this.fp[b.id] || [];
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = I.X0 + i + .5, y = I.Z0 + j + .5; let l = z.base[0]; for (const r of z.rects) if (x > r[0] && x < r[2] && y > r[1] && y < r[3]) l = r[4]; const free = HARD.has(l) && !fs.some((f) => x > f.x0 - .3 && x < f.x1 + .3 && y > f.z0 - .3 && y < f.z1 + .3) && !this.near(x, y, .4); if (!free || !i || !j || i === W - 1 || j === H - 1) { D[j * W + i] = 0; Q.push(j * W + i); } }
      for (let q = 0; q < Q.length; q++) { const k = Q[q], i = k % W, j = (k - i) / W, d = D[k] + 1; for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + u, c = j + v; if (a < 0 || c < 0 || a >= W || c >= H || D[c * W + a] <= d) continue; D[c * W + a] = d; Q.push(c * W + a); } }
      const spots = []; for (let k = 0; k < D.length; k++) if (D[k] >= 5) spots.push([D[k], k]); spots.sort((p, q) => q[0] - p[0] || (p[1] * 7919) % 104729 - (q[1] * 7919) % 104729); const put = [];
      for (const [d, k] of spots) { const x = I.X0 + k % W + .5, y = I.Z0 + Math.floor(k / W) + .5; if (put.some((p) => Math.hypot(p[0] - x, p[1] - y) < 8.5)) continue; put.push([x, y, d]); }
      put.forEach(([x, y, d], n) => { this.courtSpots.push([x, y, d, b.id]); const t = (n * 7 + b.id.length) % 6, a = n % 2 ? 0 : Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
        if (t === 0 && d >= 6) { this.p('cart', x, y, a); for (const e of [-1, 1]) { const tx = x + s * 3.1 + c * e * 1.5, tz = y + c * 3.1 - s * e * 1.5; this.cafe(tx, tz); this.p('parasol', tx + .06, tz + .62); } }
        else if (t === 1) { this.p('planterBox', x, y, a); for (const e of [-1, 1]) this.p('bench', x + s * e * 1.5, y + c * e * 1.5, e > 0 ? a : a + Math.PI); }
        else if (t === 4) { this.p('rack', x, y, a); if (this.R() < .7) this.p('bike', x + c * .35, y - s * .35, a + .05); this.p('planter', x + c * 2.6, y - s * 2.6); this.p('planter', x - c * 2.6, y + s * 2.6); }
        else { if (this.tree(this.pick([0, 1, 1, 4]), x, y, this.r(.72, .92), 1.1)) this.p('grate', x, y); for (const e of [-1, 1]) if (t !== 2 || e > 0) this.p('bench', x + s * e * 1.7, y + c * e * 1.7, e > 0 ? a : a + Math.PI); if (t === 5) this.p('bin', x + c * 1.9, y - s * 1.9, a); if (t === 3) this.p('lampPark', x + c * 2.8, y - s * 2.8); } });
    }
  }
  /** Outline of a prop (or a car: hx, hz) on the ground. */
  _box(o) { const r = o.D ? o.D.r : [o.hx, o.hz], s = o.s ?? 1, a = Array.isArray(r); return { x: o.x, z: o.z, ux: Math.cos(o.rot), uz: -Math.sin(o.rot), hx: (a ? r[0] : r) * s, hz: (a ? r[1] : r) * s }; }
  /** The last look round: nothing stands inside something else. The less important of the two goes. */
  _untangle() {
    const L = this.P.list, F = this.b.footprints, cell = new Map(), key = (i, j) => i * 4096 + j, gone = new Set(), noTree = new Set(), box = new Map(); const B = (o) => box.get(o) || (box.set(o, this._box(o)), box.get(o));
    for (const o of L) { if (o.D.flat) continue; const k = key(Math.floor(o.x / 7), Math.floor(o.z / 7)); (cell.get(k) || cell.set(k, []).get(k)).push(o); } const around = (x, z, f) => { const i = Math.floor(x / 7), j = Math.floor(z / 7); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const o of cell.get(key(i + a, j + b)) || []) if (!gone.has(o)) f(o); };
    this.blocked = (x, z, hx, hz, rot) => { const q = this._box({ x, z, hx, hz, rot }); let hit = false; around(x, z, (o) => { if (!hit && depth(B(o), q) > .05) hit = true; }); return hit; };
    const rank = (t) => RANK[t] ?? 5, friends = (a, b) => a === b && /pallet|carton|spool|load|container|crate|barrel|pots/.test(a) || /^fence/.test(a) && /^fence/.test(b) || PAIRS.has(a + '+' + b) || PAIRS.has(b + '+' + a);
    for (const o of L) { if (o.D.flat || gone.has(o)) continue; if (o.y < 1) for (const f of F) if (Math.min(f.hx - Math.abs(o.x - f.cx), f.hz - Math.abs(o.z - f.cz)) > .12) { gone.add(o); break; } if (gone.has(o)) continue; around(o.x, o.z, (p) => { if (p === o || gone.has(o) || Math.abs(p.y - o.y) > .5 || friends(o.type, p.type) || depth(B(o), B(p)) < .08) return; gone.add(rank(o.type) < rank(p.type) ? o : p); }); }
    for (const t of this.T.list) { if (!TRUNK[t.k] || t.z > 262 || t.x < WEST_X) continue; const r = TRUNK[t.k] * t.s, q = { x: t.x, z: t.z, ux: 1, uz: 0, hx: r, hz: r }; around(t.x, t.z, (o) => { if (depth(B(o), q) < .04) return; if (o.type === 'shelter') noTree.add(t); else gone.add(o); }); }
    if (noTree.size) { for (const t of noTree) for (const o of L) if (o.type === 'grate' && Math.hypot(o.x - t.x, o.z - t.z) < .3) gone.add(o); const K = this.T.list.filter((t) => !noTree.has(t)); this.T.list.length = 0; for (const t of K) { t.i = this.T.list.length; this.T.list.push(t); } this.trees = this.trees.filter((t) => !noTree.has(t)); }
    if (gone.size) { const K = L.filter((o) => !gone.has(o)); L.length = 0; for (const o of K) { o.i = L.length; L.push(o); } this.signals = this.signals.filter((s) => !gone.has(s.prop)); } this.untangled = [gone.size, noTree.size];
  }
  streets() {
    const R = this.R;
    for (const g of SEGS) for (const side of [-1, 1]) {
      const L = g.a1 - g.a0, wide = g.sw > 3.8, id = g.road.id, res = ['ridge', 'alder'].includes(id) || ['maple', 'union'].includes(id), out = this.outer(g, side), P = (s, d) => (g.along === 'z' ? [g.c + side * (g.hw + d), g.a0 + s] : [g.a0 + s, g.c + side * (g.hw + d)]);
      const face = g.along === 'z' ? (side > 0 ? -Math.PI / 2 : Math.PI / 2) : side > 0 ? Math.PI : 0, put = (t, s, d = .62, rot = face, r = .5) => { const [x, z] = P(s, d); if (kept(x, z, .5) || this.near(x, z, r)) return null; return this.p(t, x, z, rot); };
      const p = 25 + (L % 7) * .4, s0 = side > 0 ? 11 : 11 + p / 2; // lamps every ~26 m, staggered; two trees between
      for (let s = s0; s < L - 9; s += p) put('lamp', s, .55);
      if (!(id === 'harbour' || id === 'dock')) for (let s = s0 - p; s < L - 9; s += p) for (const k of [1 / 3, 2 / 3]) { const q = s + p * k; if (q < 9 || q > L - 9 || R() < .08) continue; const [x, z] = P(q, 1.0); if (kept(x, z, 2.5) || this.near(x, z, 1.2)) continue; const kind = wide ? (g.road.id.length % 2 ? 0 : 1) : 1; this.tree(kind, x, z, this.r(.82, 1.02)); this.p('grate', x, z, face); }
      if (out === 'water') continue; const shopAt = (s) => { const [x, z] = P(s, g.sw + 1); return this.b.items.find((it) => { const f = this.b.footprints[it.fi ??= this.b.items.indexOf(it)]; return x > f.x0 - .5 && x < f.x1 + .5 && z > f.z0 - .5 && z < f.z1 + .5; }); };
      // the corner cluster, then things in the middle of the block
      for (const e of [0, 1]) { const at = (q) => (e ? L - q : q); if (R() < .75) put('bin', at(7.6), .6); if (R() < .4) put('mailbox', at(9.2), .6); if (R() < .55 && !res) { const n = 1 + Math.floor(R() * 3); for (let i = 0; i < n; i++) put('news', at(10.6 + i * .56), .55, face, .15); } if (R() < .35) put('cabinet', at(13.2), .6); }
      put('hydrant', L * this.r(.42, .58), .5); if (g.kind === 2 && !res && !kept(...P(L / 2, 0))) for (let s = 15; s < L - 14; s += 6.2) if (R() < .7) put('meter', s + 1, .38, face, .3);
      if (g.kind === 1 && L > 60 && ((side > 0) === (Math.round(g.a0) % 2 === 0))) { const s = L * .72; const [x, z] = P(s, 1.25); if (!kept(x, z, 4)) { this.p('shelter', x, z, face); this.p('sign', ...P(s - 2.6, .5), face); this.p('bin', ...P(s + 2.5, .9), face); } }
      for (let s = 14; s < L - 12; s += this.r(7, 13)) { const it = shopAt(s), q = R(), st = it?.style; if (res || st === 'rowhouse') { if (q < .16) { put('binRound', s, .7); put('binRound', s + .7, .72, face, .2); if (R() < .6) put('trash', s + 1.5, .75, R() * 6, .3); } else if (q < .22) put('trash', s, .8, R() * 6); else if (q < .28) { put('carton', s, .8, R() * 3); put('trash', s + .8, .8, R() * 6, .2); } else if (q < .36) { put('rack', s, .75, face + Math.PI / 2); put('bike', s + .1, .8, face + Math.PI / 2 + .06, 0); } } else if (q < .16) { for (let i = 0; i < 3; i++) { put('rack', s + i * .9, .8, face + Math.PI / 2, .1); if (R() < .6) put('bike', s + i * .9 + .12, .82, face + Math.PI / 2 + this.r(-.06, .06), 0); } } else if (q < .3) put('bench', s, 1.0, face + Math.PI); else if (q < .37) put('sign', s, .4); else if (q < .44) put('cabinet', s, .6); }
      // covers and drains on the road itself
      for (let s = 12; s < L - 8; s += 31) { const [x, z] = P(s, -g.hw * .5); this.P.add('cover', x, z, R() * 6, { y: .002 }); } for (const s of [7.2, L - 7.2]) { const [x, z] = P(s, -.26); this.P.add('drain', x, z, face, { y: .001 }); }
    }
    // crossings: signals where the big roads meet, stop signs elsewhere
    this.signals = []; for (const n of NODES) {
      const big = (n.a.kind === 1 && n.a.id === 'main') || n.a.id === 'bay' || ((n.s.id === 'south' || n.s.id === 'north' || n.s.id === 'union') && ['mercer', 'linden', 'alder'].includes(n.a.id)); n.sig = big;
      // [arm exists, driving direction]; the post stands past the crossing on the drivers' right, the arm hangs over their lanes
      for (const [ex, dx, dz] of [[n.so, 0, 1], [n.n, 0, -1], [n.w, 1, 0], [n.e, -1, 0]]) { if (!ex) continue; const rx = -dz, rz = dx; // right-hand side of the direction of travel
        if (big) { const x = n.x + dx * (n.hx + 1.1) + rx * (n.hx + .75), z = n.z + dz * (n.hz + 1.1) + rz * (n.hz + .75); if (!this.solidAt(x, z)) continue; const q = this.p('signal', x, z, Math.atan2(-rx, -rz)); if (q) this.signals.push({ node: n, axis: dz ? 'z' : 'x', x, z, dx, dz, prop: q }); }
        else { const x = n.x - dx * (n.hx + 5.6) + rx * (n.hx + .5), z = n.z - dz * (n.hz + 5.6) + rz * (n.hz + .5); this.p('stop', x, z, Math.atan2(-dx, -dz)); } }
    }
  }
  /** Is there pavement at this point (posts must not stand on a road)? */
  solidAt(x, z) { return x > WEST_X && x < QUAY_X && z < NORTH_Z && z > QUAY_Z; }
  outer(g, side) { return (g.road.id === 'bay' && side > 0) || (g.road.id === 'harbour' && side < 0) ? 'water' : (g.road.id === 'ridge' && side < 0) || (g.road.id === 'park' && side > 0) ? 'edge' : 'block'; }
  shops() {
    for (const it of this.b.items) {
      if (it.set || it.style !== 'shop' && it.style !== 'loft' && it.style !== 'apartment') continue; const s = Math.sin(it.rot), c = Math.cos(it.rot), W = (x, z) => [it.x + x * c + z * s, it.z - x * s + z * c], hw = it.w / 2, doors = (it.doors || []).map((d) => (d.x - it.x) * c - (d.z - it.z) * s), clear = (u, r) => doors.every((d) => Math.abs(d - u) > r + .75) && Math.abs(u) < hw - r;
      const put = (t, u, w, rot = it.rot, r = .5) => { if (!clear(u, r)) return false; const [x, z] = W(u, w); if (kept(x, z, .5) || this.near(x, z, r * .6)) return false; return this.p(t, x, z, rot); };
      if (it.style !== 'shop') { for (const d of doors) for (const k of [-1, 1]) { const [x, z] = W(d + k * 1.5, .55); if (this.R() < .6 && !kept(x, z, .5) && !this.near(x, z, .5)) { this.p('planter', x, z, 0, { s: .8 }); this.tree(7, x, z, .2, 0, CURB + .42); } } continue; }
      const q = this.R(); if (q < .3 && hw > 3.6) { let n = 0; for (const u of [-hw * .6, -hw * .1, hw * .55]) if (n < 2 && put('table', u, .95, 0, .9)) { n++; put('chair', u + .72, .95, it.rot - Math.PI / 2, .1) || this.chair(W, it, u + .72); this.chair(W, it, u - .72, 1); if (this.R() < .55) { const [x, z] = W(u, 1.5); this.p('parasol', x, z, it.rot, { s: .92 }); } } }
      else if (q < .42) { const u = [-hw * .45, hw * .45].find((v) => clear(v, 1.25)); if (u !== undefined && put('fruit', u, .62, it.rot, 1.25)) for (let i = 0; i < 3; i++) put('crate', u + 1.6 + (i % 2) * .1, .5 + i * .02, it.rot + .1 * i, .3); }
      else if (q < .6) for (const u of [-hw + .95, hw - .95]) { const b = put('planterBox', u, .34, it.rot, .8); if (b) for (const k of [-.45, 0, .45]) { const [x, z] = W(u + k, .34); this.tree(7, x, z, .13, 0, CURB + .36); } }
      else if (q < .68) put('bench', this.r(-hw * .5, hw * .5), .5, it.rot, 1);
      if (this.R() < .34) put('aboard', this.R() < .5 ? -hw + .7 : hw - .7, 1.35, it.rot + this.r(-.3, .3), .35);
    }
  }
  chair(W, it, u, flip) { const [x, z] = W(u, .95); this.p('chair', x, z, it.rot + (flip ? Math.PI / 2 : -Math.PI / 2)); }
  /** Sea front: two rows of trees, benches looking at the water, lamps, stalls, railing along the wall. */
  promenade() {
    const z0 = -455, z1 = NORTH_Z + 3, gap = (z) => z > -73 && z < -51; // the bridge crosses here
    const X = QUAY_X - .35, rail = (a, b) => { for (const l of LADDERS) if (l.nx && l.z > a + 1.6 && l.z < b - 1.6) { this.fence('fenceIron', X, a, X, l.z - .62); a = l.z + .62; } this.fence('fenceIron', X, a, X, b); }; rail(QUAY_Z + .4, -73); rail(-51, JETTY.z - JETTY.gate); rail(JETTY.z + JETTY.gate, z1); /* (open at the ladders and the gangway) */
    for (let z = z0 + 4, i = 0; z < z1 - 3; z += 9, i++) { if (gap(z)) continue; if (i % 2 === 0) { this.tree(0, 217.5, z, this.r(.9, 1.02)); this.p('grate', 217.5, z, 0); } if (i % 2) { this.tree(1, 224.5, z, this.r(.85, 1)); this.p('grate', 224.5, z, 0); } if (i % 2 === 0) this.p('lampPark', 231.6, z + 2, 0, { s: 1.1 }); this.p('bench', 230.6, z + (i % 2 ? 0 : 5.5), Math.PI / 2); if (i % 4 === 1) this.p('bin', 230.8, z + 2, 0); if (i % 5 === 2) { this.p('planter', 221, z + 2, 0, { s: 1.15 }); this.tree(7, 221, z + 2, .3, 0, CURB + .58); } }
    for (const [z, n] of [[-392, 3], [-226, 4], [-130, 3], [8, 4], [86, 3], [190, 4]]) for (let i = 0; i < n; i++) { const x = 221 + (i % 2) * 3.4, q = z + i * 2.6; this.p('table', x, q, 0); this.p('chair', x + .8, q, -Math.PI / 2); this.p('chair', x - .8, q, Math.PI / 2); this.p('parasol', x + .06, q + .6, 0, { s: .95 }); }
    for (const [z, t] of [[-398, 0], [-232, 1], [-136, 0], [2, 1], [80, 0], [184, 1]]) this.p('cart', 227, z, -Math.PI / 2 + t * .1); for (const z of [-300, -180, 40, 140, 230]) { this.p('rack', 213.6, z, 0); this.p('bike', 213.8, z, .05); this.p('rack', 213.6, z + 1, 0); this.p('rack', 213.6, z + 2, 0); this.p('bike', 213.8, z + 2, -.04); }
    for (let i = 0; i < 6; i++) this.p('flag', 220 + (i % 2) * 6, 52 + Math.floor(i / 2) * 5, 0);
  }
  /** The quay from west to east: container terminal, transit sheds and fishing gear, a second yard, the fairground. */
  harbour() {
    const R = this.R, stack = (x0, z0, cols, rows, most = 3) => { for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) { const n = 1 + Math.floor(R() * (most - .15)); for (let h = 0; h < n; h++) this.p('container', x0 + c * 6.5 + this.r(-.1, .1), z0 + r * 3.0, R() < .5 ? 0 : Math.PI, { y: CURB + h * 2.59 }); } };
    for (let x = YARD_X + 6; x < QUAY_X - 4; x += 14) this.p('mooring', x, QUAY_Z + .9, 0); for (let x = YARD_X + 14; x < 134; x += 38) { this.p('lamp', x, -457.6, Math.PI); this.p('lamp', x + 19, QUAY_Z + 8, 0, { s: 1.25 }); } this.fence('fenceIron', YARD_X + .5, QUAY_Z + 1, YARD_X + .5, -455.5);
    // ---- container terminal
    stack(-205, -499, 4, 3, 4); stack(-172, -499, 3, 3); stack(-108, -499, 3, 3, 4); stack(-205, -480, 3, 2); stack(-178, -480, 4, 2, 4); stack(-143, -480, 3, 2); stack(-116, -480, 4, 2, 4);
    for (const [x, z] of [[-203, -466.5], [-196.4, -466.5], [-150, -466.5], [-128, -466.5]]) this.p('trailer', x, z, Math.PI / 2); for (const x of [-203, -128]) for (const e of [-3.05, 3.05]) this.p('container', x, -466.5 + e, Math.PI / 2, { y: CURB + 1.24 }); this.p('forklift', -163, -490, .7); this.p('forklift', -113, -469, -.5); this.p('forklift', -184, -488.5, 1.9);
    // ---- goods in front of the sheds, fishing gear behind them
    for (const [x, n] of [[-74, 4], [-53, 6], [-33, 4], [-14, 5], [6, 4], [26, 5]]) for (let i = 0; i < n; i++) this.p(i === 3 ? 'spool' : 'load', x + (i % 3) * 1.45, -464.2 + Math.floor(i / 3) * 1.4, this.r(-.09, .09)); this.p('forklift', -62, -463, Math.PI - .3); this.p('forklift', -4, -463.4, Math.PI / 2 + .2); this.p('trailer', -42, -461.2, 0);
    for (let i = 0; i < 17; i++) { const x = -80 + i * 6.6 + this.r(-1, 1), z = this.r(-498, -491), q = R(); if (q < .34) { this.p('pots', x, z, this.r(-.3, .3)); this.p('pots', x + 2.1, z + .2, this.r(-.2, .2)); } else if (q < .62) this.p('net', x, z, R() * 6); else if (q < .8) for (let k = 0; k < 4; k++) this.p('crate', x + (k % 2) * .7, z + Math.floor(k / 2) * .6, this.r(-.1, .1)); else for (let k = 0; k < 4; k++) this.p('barrel', x + (k % 2) * .7, z + Math.floor(k / 2) * .68, 0); }
    // ---- fish market, second yard under the yellow crane
    for (const [i, t] of ['stallB', 'stall', 'stallB', 'stallC'].entries()) { this.p(t, 39.5 + i * 3.7, -464.4, 0); this.p('crate', 41.4 + i * 3.7, -463.9, .1); } this.p('parasol', 57, -462, 0); this.p('table', 57, -462.7, 0); this.p('chair', 57.8, -462.7, -Math.PI / 2); this.p('chair', 56.2, -462.7, Math.PI / 2);
    stack(38, -499, 2, 2, 2); stack(74, -499, 4, 3, 4); stack(108, -499, 4, 3); stack(64, -481, 4, 2); stack(100, -481, 4, 2, 4); this.p('trailer', 82, -464, 0); for (const e of [-3.05, 3.05]) this.p('container', 82 + e, -464, 0, { y: CURB + 1.24 }); this.p('trailer', 118, -468, 0); this.p('forklift', 98, -470, .4); this.p('forklift', 70, -489, -1.2);
    for (const [x, z] of [[-90, -487], [36, -478], [58, -474], [134, -488]]) { for (let i = 0; i < 6; i++) this.p('barrel', x + (i % 3) * .68, z + Math.floor(i / 3) * .68, 0); this.p('tyres', x - 1.4, z, 0); } for (let i = 0; i < 12; i++) this.p('cone', this.r(-200, 130), this.r(-474, -462), 0); for (const x of [-170, 34, 130]) { this.p('barrierA', x, -460.4, 0); this.p('barrierA', x + 2, -460.4, 0); }
    this.fairground();
  }
  /** Round the Ferris wheel and the swings (fair.js): stalls, booths, trees, lamps, tables and benches with a view. */
  fairground() {
    const W = WHEEL, S = SWINGS, x0 = FAIR_X, x1 = QUAY_X; { let a = x0; for (const l of LADDERS) if (l.nz && l.x > x0 + 1.6 && l.x < x1 - 2) { this.fence('fenceIron', a, QUAY_Z + .4, l.x - .62, QUAY_Z + .4); a = l.x + .62; } this.fence('fenceIron', a, QUAY_Z + .4, x1 - .4, QUAY_Z + .4); }
    for (let x = x0 + 5, i = 0; x < 206; x += 9, i++) { this.tree(i % 2, x, -461.6, this.r(.86, 1)); this.p('grate', x, -461.6, 0); if (i % 2) this.p('lampPark', x + 4.5, -461.4, 0, { s: 1.1 }); } this.p('flag', 209, -462, 0); this.p('flag', 215, -462, 0); this.p('bin', 206.5, -462, 0);
    for (const [i, x] of [146, 150, 154, 158, 166, 170, 174, 178].entries()) { this.p(['stall', 'stallC', 'stallB'][i % 3], x, -466, Math.PI); if (i % 3 === 1) this.p('bin', x + 2.0, -466.4, 0); } this.p('booth', W.x + 8.5, W.z + 11, 0); this.p('booth', S.x + 13, S.z + 8, 0); this.p('cart', 200, -471, Math.PI + .3); this.p('cart', 183, -474, Math.PI - .2);
    for (let i = 0; i < 16; i++) { if (i === 3 || i === 4) continue; const A = i / 16 * 6.2832, B = (i + 1) / 16 * 6.2832, r = 9.6; this.fence('fenceIron', S.x + Math.cos(A) * r, S.z + Math.sin(A) * r, S.x + Math.cos(B) * r, S.z + Math.sin(B) * r); }
    for (const [x, z] of [[149, -473], [153.4, -475], [170, -473.6], [174.4, -475.4], [206, -478], [210, -481]]) { this.p('table', x, z, 0); this.p('chair', x + .8, z, -Math.PI / 2); this.p('chair', x - .8, z, Math.PI / 2); this.p('parasol', x + .06, z + .62, 0, { s: .95 }); }
    for (let x = x0 + 6, i = 0; x < 214; x += 8.5, i++) { this.p('bench', x, QUAY_Z + 3.2, Math.PI); if (i % 2) this.p('lampPark', x + 4.2, QUAY_Z + 2.6, 0, { s: 1.1 }); else this.p('bin', x + 2.4, QUAY_Z + 2.6, 0); }
    for (const [x, z] of [[176, -487], [201, -489], [203, -510], [173, -512], [146, -510], [216, -497], [216, -508]]) { this.p('planter', x, z, 0, { s: 1.2 }); this.tree(7, x, z, .32, 0, CURB + .6); } for (const [x, z] of [[180, -484], [196, -484], [172, -500], [204, -500], [142, -482], [142, -500], [214, -486]]) this.p('lampPark', x, z, 0, { s: 1.1 });
    for (const [x, z, r] of [[182, -487.5, Math.PI], [194, -487.5, Math.PI], [171, -494, Math.PI / 2], [214, -514, -Math.PI / 2]]) this.p('bench', x, z, r);
    this.fence('fenceIron', W.x - 12.4, W.z - 7, W.x + 12.4, W.z - 7); this.fence('fenceIron', W.x - 12.4, W.z - 7, W.x - 12.4, W.z + 6); this.fence('fenceIron', W.x + 12.4, W.z - 7, W.x + 12.4, W.z + 6); this.fence('fenceIron', W.x - 12.4, W.z + 6, W.x - 2.6, W.z + 6); this.fence('fenceIron', W.x + 2.6, W.z + 6, W.x + 12.4, W.z + 6);
  }
  /** The last pavements before the hills and the park. */
  edges() {
    for (let x = WEST_X + 8; x < QUAY_X - 24; x += 24) { if ([-104, 0, 104, 206, -204].some((v) => Math.abs(x - v) < 5)) continue; this.p('bench', x, NORTH_Z - .8, Math.PI); this.p('bin', x + 2, NORTH_Z - .6, 0); }
    for (let x = WEST_X + 5; x < QUAY_X - 20; x += 2.6) if (![-104, 0, 104, 206, -204, -296].some((v) => Math.abs(x - v) < 4.6)) this.T.add(7, x, CURB, NORTH_Z + 1.2, this.r(.3, .4), this.R() * 6, this.r(.9, 1.1));
    for (const [x, z] of PARK_SEATS) if (this.land) { const y = this.land(x, z); this.P.add('lampPark', x + 2.9, z, 0, { y: y - .02 }); const a = Math.atan2(-60 - x, 352 - z), bx = x + Math.sin(a) * 3.2, bz = z + Math.cos(a) * 3.2; this.P.add('bench', bx, bz, a, { y: this.land(bx, bz) }); }
    if (this.land) for (const [x, z] of [[40, 300], [54, 292], [66, 304], [130, 300], [146, 312], [160, 298], [-190, 300], [-176, 314]]) this.P.add('picnic', x, z, this.R() * 3, { y: this.land(x, z) - .02 });
    if (this.land) this.parkland();
  }
  /** Flower beds, the playground, chairs before the bandstand and a tea garden by the lake. */
  parkland() {
    const at = (t, x, z, rot = 0, o = {}) => this.P.add(t, x, z, rot, { y: this.land(x, z) - .02, ...o }), B = BANDSTAND, beds = ['bedA', 'bedB', 'bedC']; let n = 0;
    for (const [x, z, r] of [[-7, 266, 0], [7, 266, 0], [-7, 271, 0], [-111.5, 264, 0], [-97, 264, 0], [97.5, 264, 0], [110, 264, 0], [199.5, 266, 0], [213, 266, 0], [-197, 265, 0], [-210.5, 265, 0], [-24, 291.5, 1.2], [-44, 287.5, 1.4], [-80, 289, 1.7], [-100, 292, 2], [6, 300, .7], [28, 341, .2], [-141.5, 341, 0], [-126, 380, -.6], [92, 292, .7], [70, 305, .9]]) for (const e of [-1.35, 1.35]) at(beds[n++ % 3], x + Math.cos(r) * e, z - Math.sin(r) * e, r);
    for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283 + .39; if (Math.abs(a - 4.71) < .5) continue; at(beds[i % 3], B.x + Math.cos(a) * 7.4, B.z + Math.sin(a) * 7.4, -a + Math.PI / 2); }
    for (let r = 0; r < 3; r++) for (let i = 0; i < 9; i++) { if (i === 4) continue; const x = B.x - 3.6 + i * .9, z = B.z - 9.6 - r * 1.1; if (this.R() < .92) at('chair', x, z, this.r(-.06, .06), { tint: [.90, .90, .88] }); }
    for (const [x, z, r] of [[52, 283, .3], [61, 279, .3]]) at('swing', x, z, r); at('slide', 56.5, 291, -.5); at('slide', 66, 288, 2.2, { s: .8 }); for (const [x, z, r] of [[47.5, 288, 1.9], [60, 296, Math.PI], [70.5, 281, -1.3]]) at('bench', x, z, r); at('bin', 49, 292.5); at('rack', 44, 281, 1.2); at('bike', 44.2, 281.1, 1.25);
    for (const [x, z] of [[31, 354], [35.5, 358], [32, 362], [37, 366], [30.5, 369]]) { at('table', x, z); at('chair', x + .8, z, -Math.PI / 2); at('chair', x - .8, z, Math.PI / 2); at('parasol', x + .06, z + .62, 0, { s: .95 }); } at('cart', 34.5, 349, Math.PI - .2); at('stallC', 41, 360, -Math.PI / 2); at('cart', -58, 278, Math.PI); at('cart', 128, 336, .4);
  }
}
