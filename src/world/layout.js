// World layout for Episode 1 — "And Then There Were 10": a forest campsite at dusk.
import * as THREE from 'three';

export const WORLD_SIZE = 360;          // meters, square terrain
export const TERRAIN_RES = 320;         // segments per side

export const CAMP = new THREE.Vector2(0, 0);
export const FIRE = new THREE.Vector3(0, 0, 3.2);
export const RV = { x: 7.5, z: -2.5, rot: -0.35 };
export const TABLE = { x: -4.2, z: -1.5, rot: 0.25 };
export const CRASH = new THREE.Vector2(-58, -92);
export const CRASH_RADIUS = 9;

// Dirt trail from the campsite, winding to the crash site (and a spur towards the road).
export const TRAIL = [
  [12, 30], [8, 18], [3, 8], [-2, -4], [-8, -16], [-15, -28], [-20, -40],
  [-28, -52], [-38, -62], [-46, -74], [-52, -84],
];
export const ROAD = [[70, 60], [40, 45], [22, 35], [12, 30]];
// The forest road beyond the clearing, used by the Rust Bucket's arrival in the prologue.
// Kept separate from ROAD so the original tree/rock scatter is unchanged; trees on it are hidden afterwards.
export const ROAD_EXT = [[152, 110], [128, 95], [104, 80], [92, 71], [80, 64], [70, 60]];
// The Rust Bucket's drive: in along the road, then down the camp spur into the clearing.
export const DRIVE = [[152, 110], [128, 95], [104, 80], [92, 71], [80, 64], [70, 60], [55, 52], [40, 45], [30, 39.5], [22, 35], [15.5, 31], [11.6, 25], [9.6, 18], [8.7, 11.5], [8.4, 6.5]];

// Firewood pickup spots (first objective)
export const FIREWOOD = [
  new THREE.Vector2(-13, 8), new THREE.Vector2(14, 11), new THREE.Vector2(-9, -12),
];

// Where the meteor event triggers (walking down the trail)
export const METEOR_TRIGGER = new THREE.Vector2(-15, -28);

// Heatblast targets: dead trees/logs around the crater
export const BURN_TARGETS = [
  new THREE.Vector2(-44, -96), new THREE.Vector2(-66, -80), new THREE.Vector2(-70, -102), new THREE.Vector2(-50, -108),
];

/** Closest point on a polyline: [x, z, distance]. */
export function closestOnPolyline(x, z, pts) {
  let best = Infinity, bx = 0, bz = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [cx, cz] = pts[i + 1];
    const dx = cx - ax, dz = cz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const px = ax + dx * t, pz = az + dz * t, d = (px - x) ** 2 + (pz - z) ** 2;
    if (d < best) { best = d; bx = px; bz = pz; }
  }
  return [bx, bz, Math.sqrt(best)];
}

export function distToPolyline(x, z, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const px = ax + dx * t - x, pz = az + dz * t - z;
    best = Math.min(best, px * px + pz * pz);
  }
  return Math.sqrt(best);
}
