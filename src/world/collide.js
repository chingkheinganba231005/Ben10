import * as THREE from 'three';

// 2D (XZ) collision world: circles {x,z,r} and oriented boxes {x,z,ux,uz,hx,hz} (u = unit long axis, v = (-uz, ux)).
// Optional `top` (world Y) lets things be jumped over / let projectiles fly above them.

const _corners = Array.from({ length: 8 }, () => new THREE.Vector3());

/**
 * Oriented XZ footprint of a mesh's bounding box under `matrix` (mesh-local → world).
 * Returns null for flat things (< minH tall) or slivers.
 */
export function footprint(geometry, matrix, { shrink = 0.9, minH = 0.25, minR = 0.12 } = {}) {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const bb = geometry.boundingBox;
  let i = 0, ymin = Infinity, ymax = -Infinity, cx = 0, cz = 0;
  for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) {
    const p = _corners[i++].set(x, y, z).applyMatrix4(matrix);
    ymin = Math.min(ymin, p.y); ymax = Math.max(ymax, p.y); cx += p.x / 8; cz += p.z / 8;
  }
  if (ymax - ymin < minH) return null;
  // principal axis of the projected corners
  let sxx = 0, szz = 0, sxz = 0;
  for (const p of _corners) { const dx = p.x - cx, dz = p.z - cz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; }
  const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  const ux = Math.cos(ang), uz = Math.sin(ang);
  let hu = 0, hv = 0;
  for (const p of _corners) { const dx = p.x - cx, dz = p.z - cz; hu = Math.max(hu, Math.abs(dx * ux + dz * uz)); hv = Math.max(hv, Math.abs(-dx * uz + dz * ux)); }
  hu *= shrink; hv *= shrink;
  if (Math.max(hu, hv) < minR) return null;
  // near-square footprints are better as circles (rounder push-out around rocks)
  if (Math.max(hu, hv) / Math.max(1e-3, Math.min(hu, hv)) < 1.35) return { x: cx, z: cz, r: (hu + hv) * 0.5, top: ymax };
  return { x: cx, z: cz, ux, uz, hx: hu, hz: hv, top: ymax };
}

/** Add colliders for every mesh under `obj` (already placed in the world). */
export function objectColliders(obj, out, opts) {
  obj.updateMatrixWorld(true);
  obj.traverse((o) => { if (o.isMesh && o.visible) { const c = footprint(o.geometry, o.matrixWorld, opts); if (c) out.push(c); } });
  return out;
}

export class CollisionWorld {
  constructor(colliders, cell = 6) {
    this.list = colliders; this.cell = cell; this.n = -1; this.grid = new Map();
    this.stepUp = 0;       // ledges up to this height are walked onto instead of bumped into
    this.flatTops = false; // things with a flat top can be stood on (the city: cars, crates, roofs)
    this.gives = null;     // (collider) => true for light things that physics pushes out of the way
    this.moving = null;    // (x, z, r) => boxes of whatever moves (traffic), asked for on every test
  }

  _span(c, f) {
    const cs = this.cell, r = (c.r ?? Math.hypot(c.hx, c.hz)) + 0.7; // margin covers the mover's own radius
    const x0 = Math.floor((c.x - r) / cs), x1 = Math.floor((c.x + r) / cs), z0 = Math.floor((c.z - r) / cs), z1 = Math.floor((c.z + r) / cs);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) f(x * 73856 + z);
  }
  _put(c) { this._span(c, (k) => { const a = this.grid.get(k); if (a) a.push(c); else this.grid.set(k, [c]); }); }
  _rebuild() { this.grid.clear(); for (const c of this.list) this._put(c); this.n = this.list.length; }
  /** Add or take away single colliders without rebuilding everything. */
  add(c) { if (this.n !== this.list.length) this._rebuild(); this.list.push(c); this.n++; this._put(c); return c; }
  remove(c) {
    const i = this.list.indexOf(c); if (i < 0) return; if (this.n !== this.list.length) this._rebuild();
    this.list[i] = this.list[this.list.length - 1]; this.list.pop(); this.n--;
    this._span(c, (k) => { const a = this.grid.get(k), j = a ? a.indexOf(c) : -1; if (j >= 0) a.splice(j, 1); });
  }

  near(x, z) {
    if (this.n !== this.list.length) this._rebuild();
    return this.grid.get(Math.floor(x / this.cell) * 73856 + Math.floor(z / this.cell)) || EMPTY;
  }

  /** Push a circle of `radius` at pos out of every collider (two passes for corners between overlapping shapes). */
  resolve(pos, radius) {
    const near = this.near(pos.x, pos.z), mov = this.moving ? this.moving(pos.x, pos.z, radius) : EMPTY; this.touched = null;
    for (let pass = 0; pass < 2; pass++) {
      let moved = false;
      for (let i = 0; i < near.length + mov.length; i++) {
        const c = i < near.length ? near[i] : mov[i - near.length];
        if (c.step || (c.prop && this.gives?.(c))) continue; // low enough to step over (see groundAt), or light enough to shove aside
        if (c.top !== undefined && pos.y > c.top - (c.rail ? 0.05 : Math.max(0.05, this.stepUp))) continue; // standing on / jumping over it
        if (c.base !== undefined && pos.y + 1.5 < c.base) continue; // well above us (a car up on the bridge)
        if (c.r !== undefined) {
          const dx = pos.x - c.x, dz = pos.z - c.z, rr = c.r + radius, d2 = dx * dx + dz * dz;
          if (d2 >= rr * rr) continue;
          if (d2 < 1e-8) { pos.x += rr; moved = true; continue; }
          const d = Math.sqrt(d2), k = (rr - d) / d; pos.x += dx * k; pos.z += dz * k; moved = true; this.touched = c;
        } else {
          const dx = pos.x - c.x, dz = pos.z - c.z;
          let lu = dx * c.ux + dz * c.uz, lv = -dx * c.uz + dz * c.ux;
          const cu = Math.max(-c.hx, Math.min(c.hx, lu)), cv = Math.max(-c.hz, Math.min(c.hz, lv));
          const du = lu - cu, dv = lv - cv, d2 = du * du + dv * dv;
          if (d2 >= radius * radius) continue;
          if (d2 > 1e-8) { const d = Math.sqrt(d2), k = (radius - d) / d; lu += du * k; lv += dv * k; }
          else if (c.hx - Math.abs(lu) < c.hz - Math.abs(lv)) lu = Math.sign(lu || 1) * (c.hx + radius);
          else lv = Math.sign(lv || 1) * (c.hz + radius);
          pos.x = c.x + lu * c.ux - lv * c.uz; pos.z = c.z + lu * c.uz + lv * c.ux; moved = true; this.touched = c;
        }
      }
      if (!moved) break;
    }
  }

  /** Height of what can be stood on at (x, z): low obstacles to step over (domed over their footprint) and, for a
   *  body whose feet are at height y, the flat tops just below it. -Infinity if there is nothing. */
  groundAt(x, z, y) {
    let g = -Infinity; const tops = this.flatTops && y !== undefined, near = this.near(x, z);
    for (const c of near) {
      if (!c.step) { if (tops && c.top > g && y > c.top - this.stepUp - 0.02 && (c.r ?? 1) > 0.17 && !c.rail && inside(c, x, z, 0.04)) g = c.top; continue; }
      let q;
      if (c.r !== undefined) q = Math.hypot(x - c.x, z - c.z) / c.r;
      else { const dx = x - c.x, dz = z - c.z; q = Math.hypot((dx * c.ux + dz * c.uz) / c.hx, (-dx * c.uz + dz * c.ux) / c.hz); }
      if (q >= 1) continue;
      const k = 1 - q * q; // dome
      g = Math.max(g, c.base + (c.top - c.base) * 0.85 * Math.sqrt(k));
    }
    if (tops && this.moving) for (const c of this.moving(x, z, 0.1)) if (c.top > g && y > c.top - this.stepUp - 0.02 && inside(c, x, z, 0.04)) { g = c.top; }
    return g;
  }

  /** Is the point inside any collider footprint (below its top)? */
  hit(p, groundY = 0, defaultTop = 6) {
    for (const c of this.near(p.x, p.z)) if (p.y <= (c.top ?? groundY + defaultTop) && inside(c, p.x, p.z)) return c;
    if (this.moving) for (const c of this.moving(p.x, p.z, 0.1)) if (p.y <= c.top && p.y > c.base && inside(c, p.x, p.z)) return c;
    return null;
  }
}
const EMPTY = [];
/** Is (x, z) within a footprint, widened by m? */
export function inside(c, x, z, m = 0) {
  const dx = x - c.x, dz = z - c.z; if (c.r !== undefined) return dx * dx + dz * dz < (c.r + m) * (c.r + m);
  return Math.abs(dx * c.ux + dz * c.uz) < c.hx + m && Math.abs(-dx * c.uz + dz * c.ux) < c.hz + m;
}
