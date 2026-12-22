// The city's street plan: one description that the ground, buildings, traffic, pedestrians and props all read from.
// Local coordinates (add CITY_Z to z for world space): +x is the bay side, +z the museum and the park. The story's
// avenue is x = 0 and keeps its original position; everything else is laid out around it.
export const CITY_Z = 3000;
/** Direction to the sun: high in the south-south-east, so it shines down the avenue, on the museum's front and the hills. */
export const SUN = [0.30, 0.74, -0.60];
export const CURB = 0.15;        // pavement height above the road
export const CORNER = 5;         // kerb radius at street corners

// kind 1 = four lanes, kind 2 = two lanes with parking. hw = half the road's width, sw = pavement width.
export const AVES = [
  { id: 'ridge', name: 'Ridge Road', x: -304, hw: 5.5, sw: 4, z0: -358, z1: 250, kind: 2 },
  { id: 'alder', name: 'Alder Avenue', x: -204, hw: 6.5, sw: 4, z0: -448, z1: 250, kind: 2 },
  { id: 'linden', name: 'Linden Avenue', x: -104, hw: 6.5, sw: 4, z0: -448, z1: 250, kind: 2 },
  { id: 'main', name: 'Museum Avenue', x: 0, hw: 8, sw: 4.5, z0: -178, z1: 139.5, kind: 1 },
  { id: 'dock', name: 'Dock Street', x: 0, hw: 6.5, sw: 4, z0: -448, z1: -268, kind: 2 },
  { id: 'mercer', name: 'Mercer Avenue', x: 104, hw: 6.5, sw: 4, z0: -448, z1: 250, kind: 2 },
  { id: 'bay', name: 'Bayside Drive', x: 204, hw: 7, sw: 4, z0: -448, z1: 250, kind: 1 },
];
export const STS = [
  { id: 'harbour', name: 'Harbour Road', z: -448, hw: 6.5, sw: 4, x0: -204, x1: 204, kind: 2 },
  { id: 'foundry', name: 'Foundry Street', z: -358, hw: 5.5, sw: 3.5, x0: -304, x1: 204, kind: 2 },
  { id: 'flatiron', name: 'Flatiron Street', z: -268, hw: 5.5, sw: 3.5, x0: -304, x1: 204, kind: 2 },
  { id: 'south', name: 'South Street', z: -178, hw: 6, sw: 4, x0: -304, x1: 204, kind: 2 },
  { id: 'maple', name: 'Maple Street', z: -62, hw: 5, sw: 3.5, x0: -304, x1: 204, kind: 2 },
  { id: 'union', name: 'Union Street', z: 28, hw: 5, sw: 3.5, x0: -304, x1: 204, kind: 2 },
  { id: 'north', name: 'North Street', z: 139.5, hw: 6, sw: 4, x0: -304, x1: 204, kind: 2 },
  { id: 'park', name: 'Park Street', z: 250, hw: 5.5, sw: 4, x0: -304, x1: 204, kind: 2 },
];
const byId = (list, id) => list.find((s) => s.id === id);
export const ave = (id) => byId(AVES, id), st = (id) => byId(STS, id);

// The built-up area: two rectangles. Outside of it is natural ground (hills, park, beach) and the bay.
export const QUAY_X = 234;       // east edge of the promenade (the sea wall)
export const QUAY_Z = -530;      // south edge of the harbour yard
export const WEST_X = -313.5, NORTH_Z = 259.5, SW_Z = -367.5, YARD_X = -214.5;
export const WATER_Y = -1.7;
export const FAIR_X = 138;       // east of here the quay is a fairground
export const inCity = (x, z) => (x > WEST_X && x < QUAY_X && z > SW_Z && z < NORTH_Z) || (x > YARD_X && x < QUAY_X && z >= QUAY_Z && z <= SW_Z);

/** Short roads leading out of the grid: into the western tunnel, and across the promenade onto the bridge. */
export const STUBS = [{ z: 28, hw: 5, x0: -357, x1: -309.5, kind: 2, along: 'x' }, { z: -62, hw: 7.2, x0: 211, x1: 234, kind: 1, along: 'x' }];

/** Every crossing of an avenue and a street. */
export const NODES = [];
for (const a of AVES) for (const s of STS) {
  if (s.z < a.z0 - 0.1 || s.z > a.z1 + 0.1 || a.x < s.x0 - 0.1 || a.x > s.x1 + 0.1) continue;
  const n = { a, s, x: a.x, z: s.z, hx: a.hw, hz: s.hw, i: NODES.length };
  n.n = s.z < a.z1 - 0.1; n.so = s.z > a.z0 + 0.1; n.e = a.x < s.x1 - 0.1; n.w = a.x > s.x0 + 0.1; // which arms exist
  if (a.id === 'ridge' && s.id === 'union') n.w = n.tunnel = true; if (a.id === 'bay' && s.id === 'maple') n.e = n.bridge = true;
  NODES.push(n);
}
/** Road segments between neighbouring crossings: { road, along: 'x'|'z', from, to, c, a0, a1, hw, kind }. */
export const SEGS = [];
for (const a of AVES) {
  const ns = NODES.filter((n) => n.a === a).sort((p, q) => p.z - q.z);
  for (let i = 1; i < ns.length; i++) SEGS.push({ road: a, along: 'z', from: ns[i - 1], to: ns[i], c: a.x, a0: ns[i - 1].z + ns[i - 1].hz, a1: ns[i].z - ns[i].hz, hw: a.hw, sw: a.sw, kind: a.kind });
}
for (const s of STS) {
  const ns = NODES.filter((n) => n.s === s).sort((p, q) => p.x - q.x);
  for (let i = 1; i < ns.length; i++) SEGS.push({ road: s, along: 'x', from: ns[i - 1], to: ns[i], c: s.z, a0: ns[i - 1].x + ns[i - 1].hx, a1: ns[i].x - ns[i].hx, hw: s.hw, sw: s.sw, kind: s.kind });
}

/** City blocks: rectangles between kerbs, with the pavement width on each side. */
export const BLOCKS = [];
for (let j = 1; j < STS.length; j++) {
  const s0 = STS[j - 1], s1 = STS[j];
  const as = AVES.filter((a) => a.z0 <= s0.z + 0.1 && a.z1 >= s1.z - 0.1).sort((p, q) => p.x - q.x);
  for (let i = 1; i < as.length; i++) {
    const a0 = as[i - 1], a1 = as[i];
    if (a0.x < s0.x0 - 0.1 || a1.x > s0.x1 + 0.1) continue;
    BLOCKS.push({ id: `${a0.id}-${s0.id}`, a0, a1, s0, s1, row: j - 1, x0: a0.x + a0.hw, x1: a1.x - a1.hw, z0: s0.z + s0.hw, z1: s1.z - s1.hw, wx0: a0.sw, wx1: a1.sw, wz0: s0.sw, wz1: s1.sw });
  }
}
export const block = (id) => BLOCKS.find((b) => b.id === id);

/** Distance in from the nearest kerb: > 0 on the pavement or a block, < 0 on a road. City-local coordinates. */
export function kerbDist(x, z) {
  let d = gridDist(x, z); for (const s of STUBS) if (x > s.x0 && x < s.x1) d = Math.min(d, Math.abs(z - s.z) - s.hw); return d;
}
function gridDist(x, z) {
  let dx = 1e9, dz = 1e9;
  for (const a of AVES) {
    if (z < a.z0 - 8 || z > a.z1 + 8) continue;
    const s0 = a._s0 ??= STS.find((s) => Math.abs(s.z - a.z0) < 0.1), s1 = a._s1 ??= STS.find((s) => Math.abs(s.z - a.z1) < 0.1);
    if (z < a.z0 - s0.hw || z > a.z1 + s1.hw) continue;
    const d = Math.abs(x - a.x) - a.hw; if (d < dx) dx = d;
  }
  for (const s of STS) {
    if (x < s.x0 - 8 || x > s.x1 + 8) continue;
    const a0 = AVES.find((a) => Math.abs(a.x - s.x0) < 0.1), a1 = AVES.find((a) => Math.abs(a.x - s.x1) < 0.1);
    if (x < s.x0 - a0.hw || x > s.x1 + a1.hw) continue;
    const d = Math.abs(z - s.z) - s.hw; if (d < dz) dz = d;
  }
  if (dx < 0 || dz < 0) return Math.min(dx, dz);
  if (dx < CORNER && dz < CORNER) return CORNER - Math.hypot(CORNER - dx, CORNER - dz);
  return Math.min(dx, dz);
}

/** Flat city ground (road 0, pavement CURB) with a short ramp at the kerb so steps don't pop. */
export function cityGround(x, z) {
  const d = kerbDist(x, z);
  if (d <= 0) return 0;
  if (d >= 0.22) return CURB;
  const k = d / 0.22; return CURB * k * k * (3 - 2 * k);
}

export function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** Ladders down the quay walls: where they are and which way the water is. */
export const LADDERS = (() => { const o = []; for (let z = QUAY_Z + 22; z < NORTH_Z; z += 44) if (Math.abs(z + 62) > 12) /* (not under the bridge) */ o.push({ x: QUAY_X, z, nx: 1, nz: 0 }); for (let x = YARD_X + 20; x < QUAY_X - 8; x += 42) o.push({ x, z: QUAY_Z, nx: 0, nz: -1 }); return o; })();
