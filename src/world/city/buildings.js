// Fills the city's blocks with buildings: the uploaded downtown set at the landmarks, generated ones (facades.js)
// along the rest of every street. All buildings sharing a material are one batched draw, culled one by one.
import * as THREE from 'three';
import { BLOCKS, block, rng, CURB } from './plan.js';
import { makeBuilding, makeWalls } from './facades.js';
import { arrayMaterial } from './ground.js';
import { glassMaterial } from './glass.js';
import { cityLit } from './shade.js';

const FILL = { // width, floors and depth ranges per generated type; gap between neighbours; setback from the pavement
  rowhouse: { w: [5.7, 6.9], f: [3, 4], d: [12, 13], back: 1.6 }, shop: { w: [7.2, 11.5], f: [3, 5], d: [14, 16] }, shoplow: { style: 'shop', w: [7, 10], f: [2, 3], d: [13, 15] },
  loft: { w: [17, 26], f: [4, 6], d: [20, 25] }, office: { w: [19, 27], f: [6, 11], d: [22, 27] }, apartment: { w: [19, 28], f: [5, 9], d: [17, 21] }, glass: { w: [25, 32], f: [13, 21], d: [26, 31] },
  shed: { w: [20, 32], f: [1, 1], d: [26, 31], gap: 2.5 }, house: { w: [9, 11], f: [2, 2], d: [8.5, 9.5], gap: 4.5, back: 5.5 }, gap: { w: [5, 5.4], f: [1, 1], d: [1, 1] },
};
// What stands on each block, listed along +z (w, e sides) or +x (s, n sides). 'type*' repeats to fill the row;
// names of the downtown set are placed as they are; { k, at } pins a building's start (the story's places).
const PLAN = {
  'alder-harbour': { w: ['shed*'], e: ['shed*'] }, 'linden-harbour': { w: ['shed*'], e: ['shed', 'loft', 'shed*'] }, 'dock-harbour': { w: ['loft', 'shed*'], e: ['shed*'] }, 'mercer-harbour': { w: ['loft*'], e: ['apartment*'] },
  'ridge-foundry': { w: ['house*'], e: ['house*'] }, 'alder-foundry': { w: ['shop', 'loft*'], e: ['loft*'], s: ['shoplow*', 'gap', 'shoplow*'], n: ['shop*'] }, 'linden-foundry': { w: ['loft*'], s: ['shoplow*'] },
  'dock-foundry': { w: ['shop*'], e: ['loft', 'shop*'], s: ['shoplow*', 'gap', 'shoplow*'], n: ['shop*', 'gap', 'shop*'] }, 'mercer-foundry': { w: ['shop', 'apartment*'], e: ['apartment*'], s: ['shop*', 'gap'], n: ['shop*', 'gap'] },
  'ridge-flatiron': { w: ['house*'], e: ['rowhouse*'], s: ['rowhouse*', 'gap', 'rowhouse*'], n: ['rowhouse*'] }, 'alder-flatiron': { w: ['rowhouse*'], e: ['shop*', 'gap', 'shop*'], s: ['rowhouse*'], n: ['rowhouse*', 'gap', 'rowhouse*'] },
  'linden-flatiron': { w: ['ClassicOffice_1', 'shop*'], e: ['office', 'shop', 'ModernOffice_1'], s: ['shop*', 'gap', 'office', 'gap', 'shop*'] }, 'mercer-flatiron': { w: ['shop', 'office*'], e: ['ModernOffice_5_B', 'apartment*'], s: ['shop*', 'gap'], n: ['gap', 'shop*'] },
  'ridge-south': { w: ['rowhouse*'], e: ['rowhouse*', 'gap', 'rowhouse*'], s: ['rowhouse*'], n: ['rowhouse*', 'gap', 'rowhouse*'] }, 'alder-south': { w: ['rowhouse*'], e: ['shop', 'BrownstoneOffice_1', 'shop*'], s: ['shop*', 'gap', 'shop*'], n: ['shop*', 'gap', 'shop*'] },
  'linden-south': { e: [{ k: 'ModernOffice_5_B', at: -165 }, { k: 'Mall_1', at: -126.3 }, { k: 'ArtDeco_1', at: -91.6 }], w: ['shop*', 'ModernOffice_1_B', 'shop*'] },
  'main-south': { w: [{ k: 'ModernOffice_4', at: -165 }, { k: 'BrownstoneOffice_2', at: -123.28 }, { k: 'Residential_2', at: -105.56 }], e: ['office', 'shop*', 'ModernOffice_1'] },
  'mercer-south': { w: ['shop', 'Residential_4', 'shop*', 'office'], e: ['glass', 'apartment*', 'glass'], s: ['gap', 'shop*'], n: ['shop*', 'gap'] },
  'ridge-maple': { w: ['rowhouse*'], e: ['rowhouse*', 'gap', 'rowhouse*'], s: ['rowhouse*'], n: ['rowhouse*'] }, 'alder-maple': {},
  'linden-maple': { e: ['PublicBuilding_1', 'Residential_3'], w: ['shop*'] }, 'main-maple': { w: ['ClassicOffice_1', 'ModernOffice_2', 'shop*'], e: ['shop', 'office*'] },
  'mercer-maple': { w: ['office', 'shop*', 'ArtDeco_1'], e: ['glass', 'apartment*'], s: ['shop*', 'gap'], n: ['shop*', 'gap'] },
  'ridge-union': { w: ['rowhouse*'], e: ['shoplow', 'rowhouse*', 'shoplow'], s: ['rowhouse*', 'gap', 'rowhouse*'], n: ['rowhouse*', 'gap', 'rowhouse*'] }, 'alder-union': { w: ['shop*'], e: ['shop*', 'gap', 'shop*'], s: ['shop*'], n: ['shop*', 'gap', 'shop*'] },
  'linden-union': { e: ['Brutal_1', 'ModernOffice_1', 'shop*'], w: ['shop', 'loft', 'shop*'] }, 'main-union': { w: ['ModernOffice_5', 'Residential_4', 'shop*'], e: ['office', 'shop*', 'office'] },
  'mercer-union': { w: ['shop', 'office', 'shop*'], e: ['glass', 'office', 'glass'], s: ['gap', 'shop*'], n: ['shop*', 'gap'] },
  'ridge-north': { w: ['house*'], e: ['house*'] }, 'alder-north': { e: ['shop', 'PublicBuilding_1', 'shop*'], w: ['rowhouse*'] }, 'linden-north': {}, 'mercer-north': { w: ['shop*'], e: ['apartment*', 'office'], s: ['shop*', 'gap'] },
};
const ROT = { w: -Math.PI / 2, e: Math.PI / 2, n: 0, s: Math.PI };

/** Decide every building: { set | style, x, z, rot, w, d, floors, left, right, block } in city coordinates. */
export function layBuildings(sizes) {
  const out = [], R = rng(20260); out.alleys = [];
  const pickIn = ([a, b]) => a + (b - a) * R();
  for (const b of BLOCKS) {
    const P = PLAN[b.id] || {}, X0 = b.x0 + b.wx0, X1 = b.x1 - b.wx1, Z0 = b.z0 + b.wz0, Z1 = b.z1 - b.wz1, depth = { w: [], e: [] };
    const run = (side, list, a0, a1) => {
      if (!list || a1 - a0 < 6) return;
      const items = []; let need = 0;
      for (const it of list) {
        const name = typeof it === 'string' ? it : it.k, star = name.endsWith('*'), t = star ? name.slice(0, -1) : name;
        if (FILL[t]) items.push({ t, star }); else { const s = sizes['Downtown_' + t]; items.push({ set: 'Downtown_' + t, w: s.x, d: s.z, at: typeof it === 'string' ? undefined : it.at }); }
      }
      // fixed widths first, then as many of the repeating types as fit, all scaled to close the row exactly
      const one = (t) => { const F = FILL[t]; return { t, w: pickIn(F.w), d: pickIn(F.d), f: Math.round(pickIn([F.f[0] - .45, F.f[1] + .45])), gap: F.gap || 0 }; };
      let row = []; const L = a1 - a0; const stars = items.filter((i) => i.star).length;
      const fixed = items.map((i) => (i.set ? i : i.star ? null : one(i.t))); need = fixed.reduce((q, i) => q + (i ? i.w + (i.set ? 1.2 : i.gap) : 0), 0);
      const each = stars ? Math.max(0, L - need) / stars : 0;
      items.forEach((i, k) => {
        if (fixed[k]) { row.push(fixed[k]); return; }
        let left = each; const grp = [], F = FILL[i.t]; let last = 0;
        while (left > F.w[0] * .72) { let o = one(i.t); if (F.f[1] - F.f[0] > 0 && o.f === last && R() < .6) o.f = Math.max(F.f[0], Math.min(F.f[1], o.f + (R() < .5 ? -1 : 1))); last = o.f; if (left - o.w - o.gap < F.w[0] * .72) o.w = Math.min(left - o.gap, F.w[1] * 1.12); grp.push(o); left -= o.w + o.gap; }
        const sum = grp.reduce((q, o) => q + o.w, 0), gaps = grp.reduce((q, o) => q + o.gap, 0); if (sum > 0) { const kk = (each - gaps) / sum; for (const o of grp) o.w *= Math.max(.86, Math.min(1.14, kk)); }
        row.push(...grp);
      });
      let p = a0; const total = row.reduce((q, o) => q + o.w + (o.set ? 1.2 : o.gap), 0); if (!row.some((o) => o.at !== undefined)) p += Math.max(0, (L - total) / 2);
      row.forEach((o, k) => {
        if (o.at !== undefined) p = o.at;
        if (o.t === 'gap') { out.alleys.push({ block: b.id, side, a: p, b: p + o.w }); p += o.w; return; } // a way into the yard
        const c = p + o.w / 2, F = FILL[o.t] || {}, back = o.set ? .6 : (F.back || .02), first = k === 0 && p - a0 < 4, end = k === row.length - 1 && a1 - p - o.w < 4;
        const it = { set: o.set, style: F.style || o.t, w: o.w, d: o.d, floors: o.f, rot: ROT[side], block: b.id, side, gap: o.gap };
        // right-hand neighbour: +z on the west side, -z on the east, +x on the north, -x on the south
        const flip = side === 'e' || side === 's'; it.left = flip ? end : first; it.right = flip ? first : end;
        if (side === 'w') { it.x = X0 + back; it.z = c; } else if (side === 'e') { it.x = X1 - back; it.z = c; } else if (side === 'n') { it.x = c; it.z = Z1 - back; } else { it.x = c; it.z = Z0 + back; }
        out.push(it); if (depth[side]) depth[side].push([p, p + o.w, o.d + back]); p += o.w + (o.set ? 1.2 : o.gap);
      });
    };
    run('w', P.w, Z0, Z1); run('e', P.e, Z0, Z1);
    const dep = (side, z) => Math.max(0, ...depth[side].filter(([a, c]) => z > a - 9 && z < c + 9).map((q) => q[2]));
    if (P.s) run('s', P.s, X0 + (dep('w', Z0) || 0), X1 - (dep('e', Z0) || 0)); if (P.n) run('n', P.n, X0 + (dep('w', Z1) || 0), X1 - (dep('e', Z1) || 0));
  }
  // the wedge-shaped landmark that closes the avenue's south end, with a small square in front, and its neighbours
  const F = sizes.Downtown_Flatiron_1; out.push({ set: 'Downtown_Flatiron_1', x: 0, z: -205, w: F.x, d: F.z, rot: 0, block: 'linden-flatiron', side: 'n' });
  const nb = block('linden-flatiron'), zn = nb.z1 - nb.wz1, M = sizes.Downtown_ModernOffice_1_B, A = sizes.Downtown_ArtDeco_1;
  out.push({ set: 'Downtown_ModernOffice_1_B', x: -46, z: zn - .6, w: M.x, d: M.z, rot: 0, block: nb.id, side: 'n' }, { set: 'Downtown_ArtDeco_1', x: 43, z: zn - .6, w: A.x, d: A.z, rot: 0, block: nb.id, side: 'n' });
  // transit sheds on the quay, their loading doors towards Harbour Street
  for (const [x, w, d] of [[-62, 34, 19], [-22, 34, 21], [17, 30, 19]]) out.push({ style: 'shed', x, z: -467.5, w, d, floors: 1, rot: 0, block: 'quay', side: 'n' });
  return out;
}

/** Footprint rectangle (axis-aligned; all rotations are quarter turns). */
export function footprintOf(it) {
  const a = Math.abs(Math.sin(it.rot)) > .5, sx = Math.sin(it.rot), cz = Math.cos(it.rot), cx = it.x - sx * it.d / 2, czz = it.z - cz * it.d / 2, hx = (a ? it.d : it.w) / 2, hz = (a ? it.w : it.d) / 2;
  return { x0: cx - hx, x1: cx + hx, z0: czz - hz, z1: czz + hz, cx, cz: czz, hx, hz };
}

const TINTS = [[1, 1, 1], [.95, .93, .90], [1.0, .96, .90], [.90, .92, .95], [.86, .85, .84], [1.05, 1.02, .97]];

export class CityBuildings {
  constructor() { this.group = new THREE.Group(); this.group.name = 'cityBuildings'; this.items = []; this.signs = []; this.batches = []; this.lodAt = 95; this.queue = []; }

  build(downtown, tex, { quality = 1 } = {}) {
    if (quality < 1) this.lodAt = 80;
    // ---- the uploaded set, grouped into buildings; each building's meshes merged per material, front at z = 0
    downtown.updateMatrixWorld(true);
    const sets = new Map(); downtown.traverse((m) => { if (!m.isMesh) return; const k = (m.name.match(/^Downtown_[A-Za-z]+_\d+(_B)?/) || [])[0]; if (!k) return; const e = sets.get(k) || sets.set(k, { meshes: [], box: new THREE.Box3() }).get(k); e.meshes.push(m); e.box.expandByObject(m, true); });
    for (const [k, e] of [...sets]) { if (!k.endsWith('_B')) continue; const base = sets.get(k.slice(0, -2)); if (base && base.box.intersectsBox(e.box)) { base.meshes.push(...e.meshes); base.box.union(e.box); sets.delete(k); } }
    const sizes = {}; for (const [k, e] of sets) sizes[k] = e.box.getSize(new THREE.Vector3());
    this.items = layBuildings(sizes); this.alleys = this.items.alleys; this._murals();
    const used = new Set(this.items.filter((i) => i.set).map((i) => i.set)), byMat = new Map(), M = new THREE.Matrix4();
    for (const k of used) {
      const e = sets.get(k), c = e.box.getCenter(new THREE.Vector3()), off = new THREE.Matrix4().makeTranslation(-c.x, -e.box.min.y, -e.box.max.z), mm = new Map();
      for (const m of e.meshes) (mm.get(m.material) || mm.set(m.material, []).get(m.material)).push([m.geometry, M.clone().multiplyMatrices(off, m.matrixWorld)]);
      for (const [mat, list] of mm) (byMat.get(mat) || byMat.set(mat, new Map()).get(mat)).set(k, mergeInto(list));
    }
    const T = new THREE.Matrix4(), col = new THREE.Color(), R = rng(5);
    for (const it of this.items) if (it.set) { it.h = sizes[it.set].y; it.tint = TINTS[Math.floor(R() * TINTS.length)]; if (/^(linden|main)-south$/.test(it.block)) it.tint = TINTS[0]; }
    for (const [mat, geos] of byMat) {
      const insts = this.items.filter((i) => geos.has(i.set)); let nv = 0, ni = 0; for (const g of geos.values()) { nv += g.attributes.position.count; ni += g.index.count; }
      const glassy = /glass|window/i.test(mat.name); mat.envMapIntensity = glassy ? 1 : .75; mat.metalnessMap = null;
      mat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_ROUGHNESSMAP\n material.specularColor *= texelRoughness.r;\n#endif'); }; mat.customProgramCacheKey = () => 'cityset'; // red = how strongly it shines
      const bm = new THREE.BatchedMesh(insts.length, nv, ni, cityLit(mat)); const ids = new Map(); for (const [k, g] of geos) ids.set(k, bm.addGeometry(g));
      for (const it of insts) { const id = bm.addInstance(ids.get(it.set)); bm.setMatrixAt(id, T.makeRotationY(it.rot).setPosition(it.x, CURB, it.z)); bm.setColorAt(id, col.setRGB(...it.tint)); }
      bm.castShadow = false; bm.receiveShadow = true; bm.frustumCulled = false; bm.name = 'set:' + mat.name; this.group.add(bm); this.batches.push(bm);
      for (const g of geos.values()) g.dispose();
    }
    // ---- generated buildings: one batch for walls, one for windows; near ones detailed, far ones light
    const gen = this.items.filter((i) => !i.set), made = gen.map((it, k) => { it.spec = [it.style, { w: it.w, d: it.d, floors: it.floors, left: it.left, right: it.right, mural: it.mural }, 1000 + k * 37]; return makeBuilding(...it.spec); });
    let tris = 0; const pack = (part, mat, name) => {
      let nv = 0, ni = 0, n = 0; for (const m of made) for (const l of ['hi', 'lo']) { const g = m[l][part]; if (g) { nv += g.attributes.position.count; ni += g.index.count; n++; } }
      const bm = new THREE.BatchedMesh(made.length, nv, ni, mat); bm.frustumCulled = false; bm.receiveShadow = true; bm.castShadow = false; bm.name = name;
      made.forEach((m, k) => { const it = gen[k], h = m.hi[part], l = m.lo[part]; if (!h) return; const gh = bm.addGeometry(h), gl = l ? bm.addGeometry(l) : gh, id = bm.addInstance(gl); bm.setMatrixAt(id, T.makeRotationY(it.rot).setPosition(it.x, CURB, it.z)); (it.lod ||= []).push([bm, id, gh, gl]); if (part === 'g') it.panes = [bm, gh]; it.h = m.h; m.hi[part] = m.lo[part] = null; });
      this.group.add(bm); this.batches.push(bm); return bm;
    };
    this.facadeMat = cityLit(arrayMaterial(tex.facade, { env: .45, macro: .3, grime: .3 })); this.glassMat = glassMaterial();
    this._walls(gen, made, T); pack('g', this.glassMat, 'glass');
    gen.forEach((it, k) => { const m = made[k], s = Math.sin(it.rot), c = Math.cos(it.rot); it.tris = m.tris; tris += m.tris[0]; const W = (x, z) => [it.x + x * c + z * s, it.z - x * s + z * c]; it.near = -1;
      for (const q of m.signs) { const [x, z] = W(q.x, q.z), ux = q.ux * c + q.uz * s, uz = -q.ux * s + q.uz * c; this.signs.push({ ...q, x, z, y: q.y + CURB, ux, uz, item: it }); }
      it.doors = (m.doors || []).filter((q) => q.nz > .5).map((q) => { const [x, z] = W(q.x, q.z); return { x, z, W: q.W, y: q.y }; });
      if (m.stoop) { const [x0, z0] = W(m.stoop.u0, 0), [x1, z1] = W(m.stoop.u1, m.stoop.out); it.stoop = { x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0: Math.min(z0, z1), z1: Math.max(z0, z1) }; } });
    this.genTris = tris; this.count = { set: this.items.length - gen.length, gen: gen.length };
    this.footprints = this.items.map((it) => Object.assign(footprintOf(it), { h: it.h, it, solid: !it.set })); // solid: the walls fill the footprint, so the ground below can be left out
    return this;
  }

  /** The walls: everybody's light version in one batch; next to it a pool in which the detailed walls of the buildings near the
   *  camera are built when they're needed (all of the city's at once would take 70 MB). */
  _walls(gen, made, T) {
    let nv = 0, ni = 0, top = 0; for (const m of made) { nv += m.lo.f.attributes.position.count; ni += m.lo.f.index.count; }
    const batch = (n, v, i, name) => { const bm = new THREE.BatchedMesh(n, v, i, this.facadeMat); bm.frustumCulled = false; bm.receiveShadow = true; bm.castShadow = false; bm.name = name; this.group.add(bm); this.batches.push(bm); return bm; };
    // how much room: enough for the busiest spot in the city, and some for the gaps
    const F = gen.map(footprintOf), r = this.lodAt + 10; for (let x = -340; x < 280; x += 12) for (let z = -550; z < 430; z += 12) { let v = 0; for (let i = 0; i < F.length; i++) { const f = F[i], a = Math.max(0, Math.abs(x - f.cx) - f.hx), b = Math.max(0, Math.abs(z - f.cz) - f.hz); if (a * a + b * b < r * r) v += made[i].nv; } top = Math.max(top, v); }
    const room = Math.ceil(top * 1.16 / 4) * 4, far = batch(gen.length, nv, ni, 'facades'), near = batch(gen.length, room, room * 1.5, 'facadesNear'), G = near._geometryInfo;
    near._initializeGeometry(made[0].lo.f); this.pool = { far, near, free: [[0, room]], room };
    gen.forEach((it, k) => {
      const g = made[k].lo.f, id = far.addInstance(far.addGeometry(g)); far.setMatrixAt(id, T.makeRotationY(it.rot).setPosition(it.x, CURB, it.z)); it.h = made[k].h;
      // an entry in the pool for each building, which gets its place there when it's built
      const e = G.length, b = g.boundingBox, nv = made[k].nv; G.push({ vertexStart: 0, vertexCount: 0, reservedVertexCount: 0, indexStart: 0, indexCount: 0, reservedIndexCount: 0, start: 0, count: 0, boundingBox: b.clone(), boundingSphere: g.boundingSphere.clone(), active: true }); near._geometryCount = G.length;
      const n = near.addInstance(e); near.setMatrixAt(n, T); near.setVisibleAt(n, false); it.wall = { id, n, e, nv, at: -1 }; made[k].lo.f = null;
    });
  }
  /** Build a building's detailed walls. False: no room just now. */
  _raise(it) {
    const { far, near, free } = this.pool, w = it.wall, n = w.nv; let q = -1; for (let i = 0; i < free.length; i++) if (free[i][1] >= n && (q < 0 || free[i][1] < free[q][1])) q = i; if (q < 0) return false;
    const f = free[q], g = near._geometryInfo[w.e]; w.at = f[0]; f[0] += n; f[1] -= n; if (!f[1]) free.splice(q, 1);
    g.vertexStart = w.at; g.indexStart = w.at * 1.5; g.reservedVertexCount = n; g.reservedIndexCount = n * 1.5; near.setGeometryAt(w.e, makeWalls(...it.spec, n));
    near.setVisibleAt(w.n, true); far.setVisibleAt(w.id, false); return true;
  }
  /** Back to the light walls; the room is free for others. */
  _fold(it) {
    const { far, near } = this.pool, w = it.wall; near.setVisibleAt(w.n, false); far.setVisibleAt(w.id, true); const L = this.pool.free; L.push([w.at, w.nv]); w.at = -1; L.sort((a, b) => a[0] - b[0]);
    const o = []; for (const f of L) { const p = o[o.length - 1]; if (p && p[0] + p[1] === f[0]) p[1] += f[1]; else o.push(f); } this.pool.free = o;
  }

  /** Bare side walls that look out over open ground get a big painted picture. */
  _murals() {
    const F = this.items.map(footprintOf), cand = [];
    this.items.forEach((it, k) => {
      if (it.set || !/^(tenement|mixed|walkup|loft|corner|apartment)/.test(it.style) && !(it.floors >= 3 && !/rowhouse|shed|glass|tower/.test(it.style))) return;
      const c = Math.cos(it.rot), s = Math.sin(it.rot), d = it.d; for (const [side, e] of [['right', 1], ['left', -1]]) { if (it[side] || d < 10) continue; const nx = e * c, nz = -e * s, x = it.x + nx * it.w / 2 - s * d / 2, z = it.z + nz * it.w / 2 - c * d / 2; let open = 0; for (let t = 1; t <= 40; t += 1.5) { const px = x + nx * t, pz = z + nz * t; if (F.some((f, j) => j !== k && px > f.x0 - 1 && px < f.x1 + 1 && pz > f.z0 - 1 && pz < f.z1 + 1)) break; open = t; } if (open > 2.6) cand.push({ it, side, x, z, q: Math.min(open, 16) * 2 + Math.min(d, 18) + Math.min(it.floors, 6) * 3 }); }
    });
    cand.sort((a, b) => b.q - a.q); const got = []; for (const c of cand) { if (got.length >= 10) break; if (c.it.mural || got.some((g) => Math.hypot(g.x - c.x, g.z - c.z) < 60)) continue; c.it.mural = c.side; got.push(c); } this.murals = got.map(({ x, z, side, it }) => [Math.round(x), Math.round(z), side, it.style, it.floors]);
  }

  /** Panes of glass within r of a point (city coordinates), nearest first: { d, x, y, z (nearest point on the glass), w, h, cx, cy, cz, nx, nz }. */
  glassNear(x, y, z, r, out = []) {
    out.length = 0; for (const f of this.footprints) {
      if (Math.abs(x - f.cx) > f.hx + r || Math.abs(z - f.cz) > f.hz + r || y > f.h + r || !f.it.panes) continue; const it = f.it, [bm, g] = it.panes, G = bm.getGeometryRangeAt(g), P = bm.geometry.attributes.position, s = Math.sin(it.rot), c = Math.cos(it.rot);
      const dx = x - it.x, dz = z - it.z, lx = dx * c - dz * s, ly = y - CURB, lz = dx * s + dz * c; // the point as the building sees it
      for (let i = G.vertexStart, e = G.vertexStart + G.vertexCount; i < e; i += 4) {
        const y0 = P.getY(i), y1 = P.getY(i + 2); if (ly < y0 - r || ly > y1 + r) continue; const ax = P.getX(i), az = P.getZ(i), bx = P.getX(i + 1), bz = P.getZ(i + 1); let ux = bx - ax, uz = bz - az; const L = Math.hypot(ux, uz); if (L < .25 || y1 - y0 < .3) continue; ux /= L; uz /= L;
        const t = Math.max(0, Math.min(L, (lx - ax) * ux + (lz - az) * uz)), px = ax + ux * t, pz = az + uz * t, py = Math.max(y0, Math.min(y1, ly)), d = Math.hypot(lx - px, ly - py, lz - pz); if (d > r) continue;
        const W = (a, b) => [it.x + a * c + b * s, it.z - a * s + b * c], [wx, wz] = W(px, pz), [cx, cz] = W((ax + bx) / 2, (az + bz) / 2), nx = -uz, nz = ux; out.push({ d, x: wx, y: py + CURB, z: wz, w: L, h: y1 - y0, cx, cy: (y0 + y1) / 2 + CURB, cz, nx: nx * c + nz * s, nz: -nx * s + nz * c });
      }
    }
    return out.sort((a, b) => a.d - b.d);
  }

  /** Swap generated buildings between their detailed and light versions by distance (with a little slack). Detailed walls are
   *  built nearest first, a few milliseconds' worth per frame; after a jump (a cut to another place) most of them at once. */
  update(x, z, force) {
    const step = this._x === undefined ? 1e9 : Math.hypot(x - this._x, z - this._z), Q = this.queue;
    if (force || step >= 6) {
      this._x = x; this._z = z; Q.length = 0;
      this.items.forEach((it, i) => {
        if (!it.wall) return; const f = this.footprints[i], d = Math.hypot(Math.max(0, Math.abs(x - f.cx) - f.hx), Math.max(0, Math.abs(z - f.cz) - f.hz));
        if (it.near === 1) { if (d > this.lodAt + 10) { this._fold(it); this._show(it, 0); } } else if (d < this.lodAt) { it.away = d; Q.push(it); }
      });
      Q.sort((a, b) => b.away - a.away);
    }
    if (!Q.length) return; const t = performance.now(), ms = force ? 1e3 : step > 30 ? 60 : 2; do { const it = Q.pop(); if (this._raise(it)) this._show(it, 1); } while (Q.length && performance.now() - t < ms);
  }
  _show(it, near) { it.near = near; for (const [bm, id, hi, lo] of it.lod || []) bm.setGeometryIdAt(id, near ? hi : lo); }
}

/** Merge [geometry, matrix] pairs into one indexed position/normal/uv geometry. */
function mergeInto(list) {
  let nv = 0, ni = 0; for (const [g] of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), I = new Uint32Array(ni), v = new THREE.Vector3(), nm = new THREE.Matrix3(); let a = 0, b = 0;
  for (const [g, m] of list) {
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, flip = m.determinant() < 0; nm.getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m).toArray(P, (a + i) * 3); v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize().toArray(N, (a + i) * 3); if (u) { U[(a + i) * 2] = u.getX(i); U[(a + i) * 2 + 1] = u.getY(i); } }
    const c = g.index ? g.index.count : p.count; for (let i = 0; i < c; i += 3) { const q = [0, 1, 2].map((k) => (g.index ? g.index.getX(i + k) : i + k) + a); if (flip) q.reverse(); I.set(q, b); b += 3; } a += p.count;
  }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(P, 3)); out.setAttribute('normal', new THREE.BufferAttribute(N, 3)); out.setAttribute('uv', new THREE.BufferAttribute(U, 2)); out.setIndex(new THREE.BufferAttribute(I, 1)); return out;
}
