// The open city: ground, buildings, edges and everything that lives in it, plus its lighting. World-space group is at
// z = CITY_Z; everything inside is in city coordinates (see plan.js).
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CITY_Z, CURB, QUAY_X, WATER_Y, SUN as SUNV, cityGround, inCity } from './plan.js';
import { ktxLoader, loadKTX, send, sendGeometry } from '../../core/ktx.js';
import { buildGround, G } from './ground.js';
import { CityBuildings } from './buildings.js';
import { CityShade } from './shade.js';
import { Land, LAKE, BRIDGE, TUNNEL, bridgeY } from './land.js';
import { TreeField, light as treeLight } from './trees.js';
import { TRUNK } from './treekinds.js';
import { CityPhysics } from './physics.js';
import { PropField } from './props.js';
import { Dress } from './dress.js';
import { Landmarks, MUSEUM } from './landmarks.js';
import { Fair, WHEEL } from './fair.js';
import { Lawn } from './lawn.js';
import { CarFleet } from './cars.js';
import { CityTraffic } from './traffic.js';
import { arrayMaterial } from './ground.js';
import { People } from './people.js';
import { Boats } from './boats.js';
import { Signs } from './signs.js';
import { Crowd } from './crowd.js';
import { Lamps } from './lamps.js';
import { glassUniforms } from './glass.js';
import { cityLit } from './shade.js';

const SPOTS = [[0, 0], [7, 0], [-7, 0], [0, 8], [0, -8], [5, 16], [-5, 16], [5, -16], [-5, -16]];
const SURF = { [G.grass]: 'grass', [G.lawn]: 'grass', [G.forest]: 'grass', [G.sand]: 'gravel', [G.gravel]: 'gravel', [G.deck]: 'wood' };
const SUN = new THREE.Vector3(...SUNV).normalize(), _f = new THREE.Vector3(), _c = new THREE.Vector3();
const rgb = (r, g, b) => new THREE.Color().setRGB(r, g, b);
/** The two times of day: late morning, and a low sun down the avenue from the harbour. Colours are linear. */
export const TIMES = {
  day: { sun: SUN, dusk: 0, sunCol: [1, .815, .578], sunI: 3, sky: [.62, .68, .76], ground: [.12, .10, .075], hemi: 1.3, env: 1.1, fog: rgb(.42, .58, .82), fogD: .00072, lamps: 0, tree: [[.96, .80, .58], [.44, .54, .68], [.22, .22, .17]] },
  dusk: { sun: new THREE.Vector3(-.30, .285, -.91).normalize(), dusk: 1, sunCol: [1, .50, .20], sunI: 3.3, sky: [.42, .40, .62], ground: [.10, .065, .05], hemi: 1.0, env: 1, fog: rgb(.30, .26, .34), fogD: .0009, lamps: 1, tree: [[1.05, .52, .24], [.36, .34, .50], [.20, .15, .13]] },
};

export class CityMap {
  constructor({ scene, renderer, quality = 1, sky, manager = THREE.DefaultLoadingManager }) {
    this.scene = scene; this.renderer = renderer; this.quality = quality; this.sky = sky; this.manager = manager;
    this.group = new THREE.Group(); this.group.name = 'city'; this.group.position.z = CITY_Z;
    this.colliders = []; this.blockers = []; this.shadowR = 45; this.sunDir = SUN.clone(); this.fog = new THREE.FogExp2(0xffffff, 0.00072); this.fog.color.setRGB(.42, .58, .82);
  }
  async _tex() {
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy()), one = (n, a = aniso, repeat = true) => loadKTX(`./assets/city/tex/${n}.ktx2`, { aniso: a, repeat });
    const pair = async (n, a, b) => { const [d, m] = await Promise.all([one(n + '_d', a), one(n + '_n', b)]); return { d, n: m }; };
    const [road, walk, facade, ground, trees] = await Promise.all([pair('road'), pair('walk'), pair('facade', Math.min(4, aniso), 2), pair('ground', Math.min(4, aniso), 2), Promise.all([one('trees_d', 2, false), one('trees_n', 2, false)])]);
    return { road, walk, facade, ground, trees: { d: trees[0], n: trees[1] } };
  }
  async build(say = () => {}) {
    const step = async (m) => { say(m); await new Promise((r) => setTimeout(r, 30)); }; // (the pause lets the words appear, and the tablet tidy its memory)
    await step('Unpacking the city…'); const gl = new GLTFLoader(this.manager); gl.setKTX2Loader(ktxLoader(this.renderer, this.manager)); gl.setMeshoptDecoder(MeshoptDecoder);
    const lo = this.quality < 1, fleet = new CarFleet({ max: lo ? 150 : 230, dents: lo ? 5 : 8 }); if (lo) { fleet.near = 24; fleet.far = 300; }
    const [tex, downtown, street] = await Promise.all([this._tex(), gl.loadAsync('./assets/city/downtown.glb'), gl.loadAsync('./assets/city/street_trees.glb'), fleet.load('./assets/city/', this.manager), People.load('./assets/city/', lo ? 64 : 84, this.manager).then((p) => (this.people = p)), Boats.load('./assets/city/', this.manager).then((b) => (this.boats = b)), Signs.load('./assets/city/', this.manager, lo).then((s) => (this.signs = s))]); this.tex = tex; this.fleet = fleet;
    for (const g of [downtown, street]) g.scene.traverse((o) => { const m = o.material; if (m?.map) { m.map.anisotropy = 4; for (const t of [m.map, m.roughnessMap, m.normalMap]) if (t && t.mipmaps[0]?.data) send(t); } });
    await step('Raising the buildings…'); const t0 = performance.now();
    this.buildings = new CityBuildings().build(downtown.scene, tex, { quality: this.quality }); this.group.add(this.buildings.group); this.genMs = performance.now() - t0;
    const D = this.dress = new Dress(this.buildings); this.zones = D.zones(); this.ground = buildGround(tex, this.zones, this.buildings.footprints); this.group.add(this.ground);
    const pm = new THREE.Mesh(D.paint.build(), cityLit(arrayMaterial(tex.ground, { macro: 0.3, offset: true }))); pm.name = 'paint'; pm.receiveShadow = true; this.group.add(pm);
    await step('Growing the hills…'); this.land = new Land().build(tex.ground, { quality: this.quality }); this.group.add(this.land.group);
    await step('Planting the trees…'); this.trees = new TreeField(); this.land.plant((k, x, y, z, s, r, t) => this.trees.add(k, x, y, z, s, r, t), this.quality);
    this.props = new PropField(); D.land = (x, z) => this.land.heightAt(x, z); D.place(this.trees, this.props);
    await this.trees.build(street.scene, tex.trees, CITY_Z); this.group.add(this.trees.group);
    await step('Setting up the streets…'); this.props.build(this.buildings.facadeMat); this.group.add(this.props.mesh);
    this.marks = new Landmarks(this.buildings.facadeMat, { gas: D.gas0, site: D.site0 }).build(); this.group.add(this.marks.group); this.colliders.push(...this.marks.colliders); this.blockers.push(...this.marks.blockers);
    this.fair = new Fair(this.buildings.facadeMat, (x, z) => this.land.heightAt(x, z)).build(); this.group.add(this.fair.group); this.colliders.push(...this.fair.colliders); this.blockers.push(...this.fair.blockers);
    { const m = this.buildings.footprints.find((f) => f.it.set === 'Downtown_Mall_1' && f.it.block === 'linden-south'); this.signs.build(this.buildings, this.marks, { mart: m && { x: m.x1 + .12, y: 7.5, z: m.cz, ux: 0, uz: -1, W: 14 } }); this.group.add(this.signs.group); }
    await step('Launching the boats…'); this.boats.build(this.buildings.facadeMat); this.group.add(this.boats.group); this.colliders.push(...this.boats.colliders); this.blockers.push(...this.boats.blockers);
    this.group.add(fleet.group); this.traffic = new CityTraffic(fleet, { dress: D, footprints: this.buildings.footprints, moving: lo ? 30 : 56, parked: lo ? 80 : 160 }); this.group.add(this.traffic.lamps);
    for (const f of this.buildings.footprints) { const c = { x: f.cx, z: f.cz + CITY_Z, ux: 1, uz: 0, hx: f.hx, hz: f.hz, top: f.h + CURB }; this.colliders.push(c); this.blockers.push({ ...c, h: f.h + CURB }); }
    this.colliders.push(...this.props.colliders); this._solids();
    this.lawn = new Lawn(tex, this.land, this.zones, this.buildings.footprints, lo ? { count: 3600, patch: 19 } : { count: 11000, patch: 30 }); this.group.add(this.lawn.mesh);
    this.group.visible = false; this.scene.add(this.group); this.group.updateMatrixWorld(true);
    this.shade = new CityShade(this.renderer, { x0: -345, x1: 265, z0: CITY_Z - 545, z1: CITY_Z + 430 }, { size: 2048, sm: this.quality < 1 ? 2048 : 3072 });
    return this;
  }
  /** Load the rigid bodies (a separate download). collision: the world the player walks in. */
  async startPhysics(collision) { return (this._physP ||= new CityPhysics(this, collision).load().then((p) => (this.phys = p))); }
  /** The people of the city. collision: the world the player walks in, already holding the city's outlines. */
  startCrowd(collision, opts) { if (this.crowd || !this.people) return this.crowd; const c = this.crowd = new Crowd(this, this.people, collision, opts); if (this.phys) { this.phys.people = c; c.phys = this.phys; } return c; }
  get times() { return TIMES; }
  /** Show the map and light it for a time of day (the game's City does the scene's own lamps and fog). */
  enter(time = 'day') {
    this.group.visible = true; this.group.updateMatrixWorld(true); const T = TIMES[time], u = this.sky?.uniforms;
    if (u) { u.uSunDir.value.copy(T.sun); u.uClear.value = 1; u.uDusk.value = T.dusk; }
    this.scene.environment = this.dayEnv(time); this.scene.environmentIntensity = T.env; this.setLight(time);
  }
  /** Bake sun and shade for a time of day, and tell the far trees and the water about it. */
  setLight(time) {
    if (this._lit === time) return; this._lit = time; const T = TIMES[time]; this.sunDir.copy(T.sun); this.fog.color.copy(T.fog); this.fog.density = T.fogD;
    treeLight.uSunDir.value.copy(T.sun); treeLight.uSunCol.value.setRGB(...T.tree[0]); treeLight.uSkyCol.value.setRGB(...T.tree[1]); treeLight.uGndCol.value.setRGB(...T.tree[2]);
    this.land.setSun?.(T); this.marks.setSun?.(T); this.signs?.glow((T.dusk || 0) * .45); this.relight();
    glassUniforms.uLit.value = T.lamps ? .5 : .12; glassUniforms.uRoomGain.value = T.lamps ? 1.45 : 1; glassUniforms.uDayIn.value = T.lamps ? .3 : 1; this.fleet.dusk = T.lamps > 0; this.lamps?.set(T.lamps); this.fair.lights(T.lamps);
  }
  /** Sky light for the whole city, taken from the sky dome itself. */
  dayEnv(time = 'day') {
    this._envs ||= {}; if (this._envs[time]) return this._envs[time]; const s = this.sky, u = s.uniforms, T = TIMES[time], sc = new THREE.Scene(), dome = new THREE.Mesh(s.mesh.geometry, s.mesh.material), was = [u.uDay.value, u.uClear.value, u.uDusk.value], sd = u.uSunDir.value.clone(); dome.frustumCulled = false; dome.scale.setScalar(0.5); sc.add(dome);
    u.uDay.value = 1; u.uClear.value = 1; u.uGrey.value = .62; u.uDusk.value = T.dusk; u.uSunDir.value.copy(T.sun); const pm = new THREE.PMREMGenerator(this.renderer); this._envs[time] = pm.fromScene(sc, 0.02, 0.1, 1000).texture; pm.dispose(); [u.uDay.value, u.uClear.value, u.uDusk.value] = was; u.uGrey.value = 0; u.uSunDir.value.copy(sd); return this._envs[time];
  }
  relight() { this._casters ||= this.trees.casters(); this._casters.matrixWorld.identity(); this.shade.bake([...this.buildings.batches, ...this.marks.casters, ...this.fair.casters], [this._casters], this.sunDir); if (!this.lamps) { this.lamps = new Lamps(this.props, this.shade, this.boats.lamps); this.group.add(this.lamps.mesh); } this.lamps.bake(); }
  /** Tree trunks, and the front steps of the town houses: stairs to walk up with a railing on each side. */
  _solids() {
    for (const t of this.trees.list) { const r = TRUNK[t.k] * t.s; if (r < .05 || Math.abs(t.x) > 720 || t.z < -640 || t.z > 760) continue; t.col = { x: t.x, z: t.z + CITY_Z, r, top: t.y + (t.k < 2 ? 3 : 4), tree: t }; this.colliders.push(t.col); }
    this._stoops = new Map(); const key = (x, z) => Math.floor(x / 8) * 4096 + Math.floor(z / 8);
    for (const f of this.buildings.footprints) {
      const s = f.it.stoop; if (!s) continue; const alongX = s.x1 - s.x0 < 0 ? 0 : Math.abs((s.x0 + s.x1) / 2 - f.cx) > f.hx - .05, q = { ...s, ax: alongX ? 'x' : 'z' }; // the axis the steps go down
      q.in = alongX ? ((s.x0 + s.x1) / 2 > f.cx ? s.x0 : s.x1) : (s.z0 + s.z1) / 2 > f.cz ? s.z0 : s.z1; q.dep = alongX ? s.x1 - s.x0 : s.z1 - s.z0;
      for (let i = Math.floor(s.x0 / 8); i <= Math.floor(s.x1 / 8); i++) for (let j = Math.floor(s.z0 / 8); j <= Math.floor(s.z1 / 8); j++) { const k = i * 4096 + j; (this._stoops.get(k) || this._stoops.set(k, []).get(k)).push(q); }
      const cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2; for (const e of [-1, 1]) this.colliders.push(alongX ? { x: cx, z: cz + e * ((s.z1 - s.z0) / 2 - .06) + CITY_Z, ux: 1, uz: 0, hx: q.dep / 2, hz: .05, top: 2.0, rail: true } : { x: cx + e * ((s.x1 - s.x0) / 2 - .06), z: cz + CITY_Z, ux: 0, uz: 1, hx: q.dep / 2, hz: .05, top: 2.0, rail: true });
    }
  }
  /** How sunny the ground is around a point (0 = all in the buildings' shade, 1 = open sun). World coordinates. */
  sunny(x, z) {
    if (!this._hm) { const h = this._hm = new Float32Array(210 * 330); for (const f of this.buildings.footprints) for (let i = Math.floor((f.cx - f.hx + 345) / 3); i <= (f.cx + f.hx + 345) / 3; i++) for (let j = Math.floor((f.cz - f.hz + 545) / 3); j <= (f.cz + f.hz + 545) / 3; j++) if (i >= 0 && j >= 0 && i < 210 && j < 330) h[j * 210 + i] = Math.max(h[j * 210 + i], f.h); }
    const S = this.sunDir, k = Math.hypot(S.x, S.z), ux = S.x / k * 2.5, uz = S.z / k * 2.5, uy = S.y / k * 2.5; let lit = 0;
    for (const [ox, oz] of SPOTS) { let px = x + ox + 345, pz = z - CITY_Z + oz + 545, y = 0, on = 1; for (let n = 0; n < 48; n++) { px += ux; pz += uz; y += uy; const i = Math.floor(px / 3), j = Math.floor(pz / 3); if (i < 0 || j < 0 || i >= 210 || j >= 330 || y > 110) break; if (this._hm[j * 210 + i] > y) { on = 0; break; } } lit += on; }
    return lit / SPOTS.length;
  }
  stairs(x, z) {
    const L = this._stoops?.get(Math.floor(x / 8) * 4096 + Math.floor(z / 8)); if (!L) return 0;
    for (const s of L) if (x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1) { const d = Math.abs((s.ax === 'x' ? x : z) - s.in); return d < .75 ? 1.15 : Math.max(CURB, 1.15 - (d - .75) / Math.max(.3, s.dep - .75) * (1.15 - CURB)); }
    return 0;
  }
  /** What the ground is made of, for footsteps and tyre marks. World coordinates. */
  surfaceAt(x, z) {
    const q = z - CITY_Z; if (!inCity(x, q)) { if (Math.abs(q - BRIDGE.z) < BRIDGE.hw + 2 && x > BRIDGE.x0 - 1 && x < BRIDGE.x1 + 28) return 'stone'; return this.land.pathDist(x, q) < 0 ? 'gravel' : 'grass'; }
    for (const id in this.zones) { const Z = this.zones[id]; Z.bb ||= Z.rects.reduce((b, r) => [Math.min(b[0], r[0]), Math.min(b[1], r[1]), Math.max(b[2], r[2]), Math.max(b[3], r[3])], [1e9, 1e9, -1e9, -1e9]); if (x < Z.bb[0] || x > Z.bb[2] || q < Z.bb[1] || q > Z.bb[3]) continue; for (let i = Z.rects.length - 1; i >= 0; i--) { const r = Z.rects[i]; if (x >= r[0] && x <= r[2] && q >= r[1] && q <= r[3]) return SURF[r[4]] || 'stone'; } }
    return x > QUAY_X - 14 && q > -120 ? 'wood' : 'stone';
  }
  /** Boxes to bump into and stand on for every vehicle near a point (world coordinates). Reused each call. */
  carBoxes(x, z, r = 1) {
    const P = this._cb ||= [], O = this._cbo ||= []; O.length = 0; let n = 0; const q = z - CITY_Z, box = (c, dz, hz, top) => { const b = P[n] ||= { ux: 0, uz: 0 }, s = Math.sin(c.yaw), k = Math.cos(c.yaw); b.x = c.x + s * dz; b.z = c.z + k * dz + CITY_Z; b.ux = k; b.uz = -s; b.hx = c.T.hx * .95; b.hz = hz; b.base = c.y; b.top = c.y + top; b.car = c; O.push(b); n++; };
    for (const c of this.fleet.cars) { if (!c.on || c.quat) continue; const R = c.T.hz + r + 1.5; if (Math.abs(c.x - x) > R || Math.abs(c.z - q) > R) continue; if (c.type === 'bus' || c.type === 'van') box(c, 0, c.T.hz * .97, c.T.h); else { box(c, 0, c.T.hz * .97, c.T.h * .66); box(c, -c.T.hz * .1, c.T.hz * .42, c.T.h * .97); } }
    this.phys?.boxes(x, z, r, O); return O;
  }
  /** Ground under a point. y (if given) decides between the bridge's deck and what is below it. */
  heightAt(x, z, y) {
    const q = z - CITY_Z; if (inCity(x, q)) { if (Math.abs(x) < 17 && q > MUSEUM.z0 && q < MUSEUM.z1) return Math.min(MUSEUM.stepTop, Math.max(CURB, (q - MUSEUM.z0) / 4.4 * MUSEUM.stepTop)); return Math.max(cityGround(x, q), this.stairs(x, q)); }
    if (x > BRIDGE.x0 - 1 && x < BRIDGE.x1 + 28 && Math.abs(q - BRIDGE.z) < BRIDGE.hw + 2) { const b = bridgeY(x); if (y === undefined || y > b - 2.2) return b + (Math.abs(q - BRIDGE.z) > BRIDGE.hw ? .22 : 0); }
    const j = this.boats?.heightAt(x, q, y); if (j !== undefined) return j;
    if (x < TUNNEL.x + 22 && x > TUNNEL.x - 26 && Math.abs(q - TUNNEL.z) < 6.6 && (y === undefined || y < 6)) return 0;
    return this.land.heightAt(x, q);
  }
  /** Height of the water over a point (the bay, the harbour, the lake in the park), or null where it's dry. */
  waterAt(x, z) {
    const q = z - CITY_Z; if (inCity(x, q)) return null; const y = Math.hypot((x - LAKE.x) / LAKE.rx, (q - LAKE.z) / LAKE.rz) < 1.7 ? LAKE.y : WATER_Y; return this.land.heightAt(x, q) < y ? y : null;
  }
  update(dt, t, camera, focus) {
    this.buildings.update(camera.position.x, camera.position.z - CITY_Z);
    this.trees.update(t, focus.x, focus.z - CITY_Z, camera, this.sunDir, this.shadowR); this.props.update(focus.x, focus.z - CITY_Z); this.land.update(t); this.marks.update(t); this.boats.update(dt, t, camera.position.x, camera.position.z - CITY_Z);
    _f.set(focus.x, 0, focus.z - CITY_Z); _c.set(camera.position.x, camera.position.y, camera.position.z - CITY_Z); this.traffic.update(dt, _f, _c); this.fleet.update(_c.x, _c.z, t);
    this.lawn.update(dt, t, focus.x, focus.y, focus.z - CITY_Z); this.fair.update(t, Math.hypot(_c.x - WHEEL.x, _c.z - WHEEL.z) < 620, this.renderer.domElement.height); this.shade.focus(focus, this.shadowR * .75, this.shadowR * 1.02); this.lamps?.update();
  }
}
