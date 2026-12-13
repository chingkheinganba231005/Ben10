// Moving traffic for Chapter 3's avenue: sedans, taxis, a bus and the odd police cruiser drive the lanes, turn
// in and out of the cross streets at both ends, keep their distance, stop at red lights and brake for people.
// Each car type is one InstancedMesh per part, so a dozen cars cost a handful of draw calls.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const TYPES = {   // model, length (m), cruise speed (m/s)
  sedan: { len: 5.5, v: 11 }, taxi: { len: 5.3, v: 12 }, police: { len: 5.3, v: 12 }, bus: { len: 12, v: 8.5 },
};
const NORTH = 138.5, SOUTH = -180, FAR = 165; // cross-street centrelines, how far out of sight cars spawn

/** Load a car, scale it to `len` along its long axis, sit it on the ground, centre it, nose toward +z. */
function normalise(scene, len) {
  // drop studio ground/shadow planes some models ship with (they'd skew the size and draw a square under the car)
  const junk = []; scene.traverse((o) => { if (o.isMesh && /ground|dome|shadow|plane/i.test(o.name)) junk.push(o); });
  for (const o of junk) o.parent.remove(o);
  scene.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(scene, true), s = b.getSize(new THREE.Vector3());
  const k = len / Math.max(s.x, s.z);
  const root = new THREE.Group(), inner = new THREE.Group(); root.add(inner); inner.add(scene);
  if (s.x > s.z) inner.rotation.y = Math.PI / 2;
  scene.scale.multiplyScalar(k);
  const c = b.getCenter(new THREE.Vector3());
  scene.position.set(-c.x * k, -b.min.y * k, -c.z * k);
  root.updateMatrixWorld(true);
  return root;
}

export class Traffic {
  constructor(city) { this.city = city; this.cars = []; this.mode = 'off'; this.flip = ['sedan', 'bus']; // these models are built nose to -z
    this.group = new THREE.Group(); city.group.add(this.group); }

  async load() {
    const loader = new GLTFLoader(this.city.g.assets.manager);
    const models = {};
    await Promise.all(Object.keys(TYPES).map(async (k) => {
      const gl = await loader.loadAsync(`./assets/city/cars/${k}.glb`);
      gl.scene.traverse((o) => { if (o.isMesh) { const m = o.material; m.envMapIntensity = 0.35; if (!/glass|window|light/i.test(m.name)) { m.roughness = Math.max(m.roughness ?? 0.5, 0.45); m.metalness = Math.min(m.metalness ?? 0, 0.3); if (m.clearcoat) m.clearcoat *= 0.3; } } });
      models[k] = normalise(gl.scene, TYPES[k].len);
    }));
    if (this.flip) for (const k of this.flip) { models[k].children[0].rotation.y += Math.PI; models[k].updateMatrixWorld(true); }
    // the taxi's yellow paint is very saturated: tone it down so it doesn't blaze in the sun
    models.taxi.traverse((o) => { if (o.isMesh && !/glass|light/i.test(o.material.name)) o.material.color.multiplyScalar(0.82); });
    // the fleet: per lane, cars spaced along the route
    const lanes = [
      { id: 'nb', x: -2.2, dir: 1, fleet: ['sedan', 'taxi', 'sedan', 'police', 'taxi', 'sedan'] },
      { id: 'sb1', x: 2.2, dir: -1, fleet: ['taxi', 'sedan', 'taxi', 'sedan', 'sedan'] },
      { id: 'sb2', x: 5.8, dir: -1, fleet: ['bus', 'sedan', 'taxi', 'sedan'] },
    ];
    const count = {}; for (const l of lanes) for (const t of l.fleet) count[t] = (count[t] || 0) + 1;
    // one InstancedMesh per mesh of each model
    this.parts = {};
    for (const [k, root] of Object.entries(models)) {
      const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), list = [];
      root.traverse((m) => {
        if (!m.isMesh) return;
        const im = new THREE.InstancedMesh(m.geometry, m.material, count[k] || 1);
        im.count = count[k] || 0; im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        list.push({ im, local: new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld) });
        this.group.add(im);
      });
      this.parts[k] = { list, n: 0 };
    }
    for (const l of lanes) {
      l.curve = this._route(l);
      l.L = l.curve.getLength();
      const n = l.fleet.length;
      l.fleet.forEach((t, i) => {
        const p = this.parts[t];
        this.cars.push({ lane: l, type: t, slot: p.n++, s: l.L * (0.1 + 0.85 * i / n), v: TYPES[t].v * 0.8, len: TYPES[t].len, w: t === 'bus' ? 2.6 : 2.0 });
      });
    }
    this.lanes = lanes;
    // the two cross streets the routes use (asphalt laid over the avenue's sidewalks where they cross)
    const road = this.city.roadMat;
    const street = (x0, x1, z0, z1) => {
      const m = road.clone(); m.map = road.map.clone(); m.normalMap = road.normalMap.clone(); m.roughnessMap = road.roughnessMap.clone();
      for (const t of [m.map, m.normalMap, m.roughnessMap]) { t.repeat.set((x1 - x0) / 4, (z1 - z0) / 4); t.needsUpdate = true; }
      const b = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.16, z1 - z0), m); b.position.set((x0 + x1) / 2, 0.08, (z0 + z1) / 2); b.receiveShadow = true; this.city.group.add(b);
      const ln = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, 0.12), new THREE.MeshBasicMaterial({ color: 0xd8b23a, transparent: true, opacity: 0.8, depthWrite: false }));
      ln.rotation.x = -Math.PI / 2; ln.position.set((x0 + x1) / 2, 0.165, (z0 + z1) / 2); this.city.group.add(ln);
    };
    street(8, 200, NORTH - 5, NORTH + 7);
    street(-200, -8, SOUTH - 4, SOUTH + 7.5); street(8, 200, SOUTH - 4, SOUTH + 7.5);
    { const a = new THREE.Mesh(new THREE.PlaneGeometry(16, 14), road); a.rotation.x = -Math.PI / 2; a.position.set(0, 0.003, SOUTH + 3); a.receiveShadow = true; this.city.group.add(a); }
    this.group.visible = false;
    return this;
  }

  /** Lane route: in from a cross street, along the avenue, out the other cross street (right-hand traffic). */
  _route(l) {
    // straight lines joined by quarter-turn arcs (a spline would bulge sideways into the next lane)
    const P = (x, z) => new THREE.Vector3(x, 0, z), r = 7, path = new THREE.CurvePath();
    const line = (a, b) => path.add(new THREE.LineCurve3(a, b)), arc = (a, c, b) => path.add(new THREE.QuadraticBezierCurve3(a, c, b));
    if (l.dir > 0) { // northbound: in from the west on the south street, out east on the north street
      const zs = SOUTH + 1.7, zn = NORTH + 4.5;
      line(P(-FAR, zs), P(l.x - r, zs)); arc(P(l.x - r, zs), P(l.x, zs), P(l.x, zs + r));
      line(P(l.x, zs + r), P(l.x, zn - r)); arc(P(l.x, zn - r), P(l.x, zn), P(l.x + r, zn)); line(P(l.x + r, zn), P(FAR, zn));
    } else {        // southbound: in from the east on the north street, out east on the south street
      // each southbound lane has its own cross-street lane at both ends, so they never merge
      const outer = l.x > 4, zn = NORTH + (outer ? -2.7 : 0.8), zs = SOUTH + (outer ? 5.2 : 1.7);
      line(P(FAR, zn), P(l.x + r, zn)); arc(P(l.x + r, zn), P(l.x, zn), P(l.x, zn - r));
      line(P(l.x, zn - r), P(l.x, zs + r)); arc(P(l.x, zs + r), P(l.x, zs), P(l.x + r, zs)); line(P(l.x + r, zs), P(FAR, zs));
    }
    return path;
  }

  /** 'flow' = traffic drives; 'halt' = everyone pulls up where they are (an emergency); 'off' = no cars. */
  setMode(m) { this.mode = m; this.group.visible = m !== 'off'; }

  update(dt) {
    if (this.mode === 'off' || !this.cars.length) return;
    dt = Math.min(dt, 0.1);
    const city = this.city, g = city.g, CZ = city.group.position.z;
    const red = city.signalState !== 'g';
    const pl = g.player?.pos, plx = pl?.x, plz = pl ? pl.z - CZ : 0;
    const byLane = new Map();
    for (const c of this.cars) { (byLane.get(c.lane) || byLane.set(c.lane, []).get(c.lane)).push(c); }
    const p = new THREE.Vector3(), tng = new THREE.Vector3(), M = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    for (const [l, cars] of byLane) {
      cars.sort((a, b) => b.s - a.s);
      cars.forEach((c, i) => {
        const vmax = TYPES[c.type].v;
        let limit = Infinity;
        // the car ahead (with wrap-around)
        const ahead = i > 0 ? cars[i - 1] : cars[cars.length - 1];
        let gap = (ahead.s - c.s + l.L) % l.L; if (cars.length === 1) gap = Infinity;
        limit = Math.min(limit, gap - (ahead.len + c.len) / 2 - 3);
        // the crossing's stop line when the light isn't green
        const pos = l.curve.getPointAt(c.s / l.L, p);
        if (red && city.signals) for (const S of city.signals) {
          if (S.dir !== l.dir) continue;
          const toStop = (S.stopZ - pos.z) * l.dir - c.len / 2;
          if (toStop > -0.5 && toStop < 40 && Math.abs(pos.x - l.x) < 1) limit = Math.min(limit, toStop);
        }
        // a person standing in the lane ahead
        if (pl && pl.y < 3) {
          const dz = (plz - pos.z) * l.dir, dx = Math.abs(plx - pos.x);
          if (dx < c.w / 2 + 1.0 && dz > 0 && dz < 22) limit = Math.min(limit, dz - c.len / 2 - 2);
        }
        // speed: slow for corners (the ends of the route), brake to stop within `limit`
        const u = c.s / l.L, corner = u < 0.08 || u > 0.92 ? 0.55 : 1;
        const want = this.mode === 'halt' ? 0 : Math.max(0, Math.min(vmax * corner, Math.sqrt(Math.max(0, 2 * 4.5 * limit))));
        c.v += Math.max(-9 * dt, Math.min(2.6 * dt, want - c.v));
        c.s += c.v * dt;
        if (c.s >= l.L) c.s -= l.L;
        // pose along the route
        l.curve.getPointAt(c.s / l.L, p); l.curve.getTangentAt(c.s / l.L, tng);
        q.setFromAxisAngle(up, Math.atan2(tng.x, tng.z));
        M.compose(p.setY(Math.abs(p.x) > 8.2 ? 0.17 : 0.02), q, one);
        c.yaw = Math.atan2(tng.x, tng.z); c.x = p.x; c.z = p.z;
        for (const { im, local } of this.parts[c.type].list) { im.setMatrixAt(c.slot, M.clone().multiply(local)); im.instanceMatrix.needsUpdate = true; }
        // keep people out of the bodywork
        if (pl && pl.y < 2.2) {
          const dx = plx - p.x, dz = plz - p.z, fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
          const lu = dx * fx + dz * fz, lv = -dx * fz + dz * fx, hl = c.len / 2 + 0.35, hw = c.w / 2 + 0.35;
          if (Math.abs(lu) < hl && Math.abs(lv) < hw) {
            if (hl - Math.abs(lu) < hw - Math.abs(lv)) { const d = Math.sign(lu || 1) * hl - lu; pl.x += fx * d; pl.z += fz * d; }
            else { const d = Math.sign(lv || 1) * hw - lv; pl.x += -fz * d; pl.z += fx * d; }
          }
        }
      });
    }
  }
}
