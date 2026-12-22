// The round map in the corner while roaming the city. The sheet is drawn once from the city itself (ground surfaces, houses,
// trees, shoreline), one pixel a metre; after that it only gets turned under a round window, up being where the camera looks.
import { CITY_Z, AVES, STS, WATER_Y, inCity } from '../world/city/plan.js';
import { BRIDGE, PATHS, LAKE } from '../world/city/land.js';
import { JETTY } from '../world/city/boats.js';
import { G } from '../world/city/ground.js';

const X0 = -440, Z0 = -660, W = 860, H = 1160;
/** What the big map shows, city metres: x0, x1, z0, z1. */
const VIEW = [-372, 322, -566, 424];
const INK = { land: '#33503a', wood: '#28442f', water: '#1d5468', shore: '#7fb8b0', road: '#c9cfbe', walk: '#5d6f63', house: '#87958a', roof: '#9aa79b', path: '#9c9a7c', rim: 'rgba(6,14,11,.9)' };
const FLOOR = { [G.grass]: '#3f6c40', [G.lawn]: '#47773f', [G.forest]: INK.wood, [G.sand]: '#a79a72', [G.gravel]: INK.path, [G.paving]: '#6d7c70', [G.granite]: '#76857a', [G.brick]: '#6f7266', [G.asphalt]: '#a4ac9d', [G.concrete]: '#6a776c', [G.deck]: '#7d7760' };

export class MiniMap {
  constructor(g, map) {
    this.g = g; this.map = map; this.t = 0; this.r = 95; this.pins = [];
    const c = this.el = document.createElement('canvas'); c.id = 'minimap'; c.setAttribute('aria-hidden', 'true'); this.px = 0; this.x = c.getContext('2d'); document.getElementById('hud').appendChild(c); this.sheet = this._draw();
  }

  _draw() {
    const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), M = this.map; x.translate(-X0, -Z0);
    // land and water: sampled every eight metres, the edge softened by the scaling
    const n = 8, w = Math.ceil(W / n), h = Math.ceil(H / n), lo = document.createElement('canvas'); lo.width = w; lo.height = h; const lx = lo.getContext('2d'), im = lx.createImageData(w, h), rgb = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)), A = rgb(INK.water), B = rgb(INK.land), C = rgb(INK.wood);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const wx = X0 + (i + .5) * n, wz = Z0 + (j + .5) * n, k = (j * w + i) * 4; let wet = 0, up = 0; if (!inCity(wx, wz)) { up = M.land.heightAt(wx, wz); const lv = Math.hypot((wx - LAKE.x) / LAKE.rx, (wz - LAKE.z) / LAKE.rz) < 1.7 ? LAKE.y : WATER_Y; wet = Math.max(0, Math.min(1, .5 + (lv - up) / 1.5)); }
      const q = up > 9 ? C : B; for (let e = 0; e < 3; e++) im.data[k + e] = q[e] + (A[e] - q[e]) * wet; im.data[k + 3] = 255;
    }
    lx.putImageData(im, 0, 0); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(lo, X0, Z0, W, H);
    // the ground, surface by surface
    const ink = (col, p) => { x.fillStyle = x.strokeStyle = col; x.lineWidth = .6; x.fill(p); x.stroke(p); };
    const tris = (mesh, colour) => {
      const P = mesh.geometry.attributes.position, T = mesh.geometry.attributes.tint, I = mesh.geometry.index, by = new Map();
      for (let i = 0; i < I.count; i += 3) { const a = I.getX(i), b = I.getX(i + 1), d = I.getX(i + 2), ax = P.getX(a), az = P.getZ(a), bx = P.getX(b), bz = P.getZ(b), dx = P.getX(d), dz = P.getZ(d), s = (bx - ax) * (dz - az) - (bz - az) * (dx - ax); if (Math.abs(s) < .05) continue; /* (upright: a kerb) */ const col = colour || FLOOR[T.getW(a)]; if (!col) continue; let L = by.get(col); if (!L) by.set(col, L = { n: 0, p: null }); if (L.n++ % 60 === 0) { if (L.p) ink(col, L.p); L.p = new Path2D(); } /* (in small batches: one huge path takes seconds) */ const p = L.p; p.moveTo(ax, az); if (s > 0) { p.lineTo(bx, bz); p.lineTo(dx, dz); } else { p.lineTo(dx, dz); p.lineTo(bx, bz); } p.closePath(); }
      for (const [col, L] of by) ink(col, L.p);
    };
    const part = (name) => { let m = null; M.ground.traverse((o) => { if (o.name === name) m = o; }); return m; };
    for (const [n_, col] of [['blocks', null], ['pavement', INK.walk]]) { const m = part(n_); if (m) tris(m, col); }
    x.lineCap = x.lineJoin = 'round'; x.strokeStyle = INK.path; for (const [hw, pts] of PATHS) { x.lineWidth = hw * 2; x.beginPath(); pts.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.stroke(); }
    tris(part('road'), INK.road);
    x.fillStyle = '#8f8468'; x.fillRect(JETTY.x0, JETTY.z - 2, JETTY.x2 - JETTY.x0, 4); for (const f of JETTY.fingers) x.fillRect(f - .8, JETTY.z - 13, 1.6, 26);
    x.fillStyle = INK.road; x.fillRect(BRIDGE.x0, BRIDGE.z - BRIDGE.hw, X0 + W - BRIDGE.x0, BRIDGE.hw * 2);
    // trees, houses
    x.fillStyle = 'rgba(28,58,34,.75)'; const tp = new Path2D(); for (const t of M.trees.list) if (t.x > X0 && t.x < X0 + W && t.z > Z0 && t.z < Z0 + H) { const r = 1.5 + (t.s || 1) * 1.1; tp.moveTo(t.x + r, t.z); tp.arc(t.x, t.z, r, 0, 6.3); } x.fill(tp);
    for (const f of M.buildings.footprints) { x.fillStyle = 'rgba(8,18,14,.35)'; x.fillRect(f.cx - f.hx + 1.2, f.cz - f.hz - 1.2, f.hx * 2, f.hz * 2); x.fillStyle = f.h > 34 ? INK.roof : INK.house; x.fillRect(f.cx - f.hx, f.cz - f.hz, f.hx * 2, f.hz * 2); }
    return c;
  }

  /** pins: [{ x, z (city coordinates), kind: 'van' }] */
  update(dt) {
    this.t += dt; if (this.t < .034) return; const step = this.t; this.t = 0; const g = this.g, P = g.player, el = this.el, css = el.clientWidth; if (!css) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), n = Math.round(css * dpr); if (this.px !== n) { this.px = n; el.width = el.height = n; } const x = this.x, c = n / 2, R = c - 3 * dpr;
    const fast = Math.min(1, Math.max(0, (P.curSpeed || 0) - 9) / 22 + Math.max(0, P.pos.y - 14) / 60), want = 92 + fast * 88; this.r += (want - this.r) * Math.min(1, step * 1.6); const k = R / this.r, h = g.rig.yaw + Math.PI, s = Math.sin(h), q = Math.cos(h), px = P.pos.x, pz = P.pos.z - CITY_Z;
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, n, n); x.save(); x.beginPath(); x.arc(c, c, R, 0, 6.3); x.clip(); x.fillStyle = INK.water; x.fillRect(0, 0, n, n);
    // east is on the left when north is up: the sheet is looked at from above, so it is turned, never mirrored
    x.setTransform(-q * k, -s * k, s * k, -q * k, c, c); x.drawImage(this.sheet, X0 - px, Z0 - pz); x.restore();
    const at = (wx, wz) => { const dx = wx - px, dz = wz - pz; return [c + (-q * dx + s * dz) * k, c - (s * dx + q * dz) * k]; };
    x.setTransform(1, 0, 0, 1, 0, 0); for (const p of this.pins) { let [a, b] = at(p.x, p.z), dx = a - c, dy = b - c; const d = Math.hypot(dx, dy), m = R - 9 * dpr; if (d > m) { a = c + dx / d * m; b = c + dy / d * m; } this._pin(x, a, b, dpr); }
    { const m = R - 7.5 * dpr, nx = c + s * m, ny = c - q * m + .5 * dpr; x.font = `800 ${9.5 * dpr}px Nunito, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; x.lineWidth = 3 * dpr; x.strokeStyle = INK.rim; x.strokeText('N', nx, ny); x.fillStyle = '#f2f5e6'; x.fillText('N', nx, ny); }
    // the player: an arrowhead turned the way he faces
    this._arrow(x, c, c, h - P.yaw, dpr);
    x.setTransform(1, 0, 0, 1, 0, 0); x.beginPath(); x.arc(c, c, R, 0, 6.3); x.lineWidth = 3 * dpr; x.strokeStyle = INK.rim; x.stroke(); x.beginPath(); x.arc(c, c, R - 1.6 * dpr, 0, 6.3); x.lineWidth = 1.1 * dpr; x.strokeStyle = 'rgba(201,214,190,.55)'; x.stroke();
  }
  _arrow(x, a, b, turn, d) { x.save(); x.translate(a, b); x.rotate(turn); x.beginPath(); x.moveTo(0, -8 * d); x.lineTo(5.6 * d, 6.2 * d); x.lineTo(0, 3.1 * d); x.lineTo(-5.6 * d, 6.2 * d); x.closePath(); x.lineWidth = 2.6 * d; x.lineJoin = 'round'; x.strokeStyle = INK.rim; x.stroke(); x.fillStyle = '#a8ff6b'; x.fill(); x.restore(); }
  /** A little camper van on a dark disc: home. */
  _pin(x, a, b, d) { x.save(); x.translate(a, b); x.beginPath(); x.arc(0, 0, 7.6 * d, 0, 6.3); x.fillStyle = INK.rim; x.fill(); x.lineWidth = 1.1 * d; x.strokeStyle = '#e7c98c'; x.stroke(); x.fillStyle = '#f3e3bd'; x.beginPath(); x.moveTo(-4.6 * d, 2 * d); x.lineTo(-4.6 * d, -3 * d); x.lineTo(2.6 * d, -3 * d); x.lineTo(4.6 * d, -.4 * d); x.lineTo(4.6 * d, 2 * d); x.closePath(); x.fill(); x.fillStyle = INK.rim; x.fillRect(-3.4 * d, -1.8 * d, 2.2 * d, 1.5 * d); x.fillRect(-.5 * d, -1.8 * d, 1.9 * d, 1.5 * d); for (const w of [-2.4, 2.5]) { x.beginPath(); x.arc(w * d, 2.2 * d, 1.35 * d, 0, 6.3); x.fillStyle = '#e7c98c'; x.fill(); } x.restore(); }
  /** The whole sheet, north up, with street names: for the pause menu. */
  big(cv) {
    const [x0, x1, z0, z1] = VIEW, dpr = Math.min(2, window.devicePixelRatio || 1), cw = cv.clientWidth; if (!cw) return; const k = cw * dpr / (x1 - x0); cv.width = Math.round(cw * dpr); cv.height = Math.round((z1 - z0) * k); const x = cv.getContext('2d'), at = (wx, wz) => [(x1 - wx) * k, (z1 - wz) * k];
    x.setTransform(-k, 0, 0, -k, x1 * k, z1 * k); x.imageSmoothingQuality = 'high'; x.drawImage(this.sheet, X0, Z0); x.setTransform(1, 0, 0, 1, 0, 0);
    const text = (t, wx, wz, px, { turn = 0, ink = '#eef3e2', halo = 'rgba(8,18,14,.8)', w = 3 } = {}) => { const [a, b] = at(wx, wz); x.save(); x.translate(a, b); x.rotate(turn); x.font = `800 ${px}px Nunito, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; if (halo) { x.lineWidth = w * dpr; x.strokeStyle = halo; x.strokeText(t, 0, .5 * dpr); } x.fillStyle = ink; x.fillText(t, 0, .5 * dpr); x.restore(); };
    const f = Math.max(6.5 * dpr, 9.5 * k); if (k / dpr > .42) { for (const a of AVES) text(a.name, a.x, a.id === 'main' ? -20 : a.id === 'dock' ? -404 : (a.z0 + a.z1) / 2 + 3, f, { turn: -Math.PI / 2, ink: '#26342b', halo: null }); for (const t of STS) text(t.name, t.id === 'north' ? -154 : 52, t.z, f, { ink: '#26342b', halo: null }); }
    for (const [t, wx, wz] of [['Museum', 0, 196], ['Park', -60, 300], ['Harbour', -40, -492], ['Fairground', 186, -496], ['Marina', 268, 176], ['Fountain Square', -154, -17], ['The bay', 268, -200], ['Hills', -336, -170]]) text(t, wx, wz, Math.max(9 * dpr, 13 * k));
    for (const p of this.pins) { const [a, b] = at(p.x, p.z); this._pin(x, a, b, dpr * 1.15); }
    const P = this.g.player; let [a, b] = at(P.pos.x, P.pos.z - CITY_Z); a = Math.max(8 * dpr, Math.min(cv.width - 8 * dpr, a)); b = Math.max(8 * dpr, Math.min(cv.height - 8 * dpr, b)); this._arrow(x, a, b, -P.yaw, dpr * 1.15);
  }
  show(on) { this.el.classList.toggle('off', !on); }
  dispose() { this.el.remove(); }
}
