// The open city: ground, buildings, edges and everything that lives in it, plus its lighting. World-space group is at
// z = CITY_Z; everything inside is in city coordinates (see plan.js).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CITY_Z, CURB, SUN as SUNV, cityGround, inCity } from './plan.js';
import { loadArray } from './texarray.js';
import { buildGround, G } from './ground.js';
import { CityBuildings } from './buildings.js';
import { CityShade } from './shade.js';
import { Land, BRIDGE, TUNNEL, bridgeY } from './land.js';
import { TreeField } from './trees.js';
import { PropField } from './props.js';
import { Dress } from './dress.js';
import { Landmarks, MUSEUM } from './landmarks.js';
import { CarFleet } from './cars.js';
import { CityTraffic } from './traffic.js';
import { arrayMaterial } from './ground.js';
import { cityLit } from './shade.js';

const SUN = new THREE.Vector3(...SUNV).normalize(), _f = new THREE.Vector3(), _c = new THREE.Vector3();

export class CityMap {
  constructor({ scene, renderer, quality = 1, sky, manager = THREE.DefaultLoadingManager }) {
    this.scene = scene; this.renderer = renderer; this.quality = quality; this.sky = sky; this.manager = manager;
    this.group = new THREE.Group(); this.group.name = 'city'; this.group.position.z = CITY_Z;
    this.colliders = []; this.blockers = []; this.sunDir = SUN.clone(); this.fog = new THREE.FogExp2(0xffffff, 0.00072); this.fog.color.setRGB(.42, .58, .82);
  }
  async _tex() {
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy()), L = new THREE.TextureLoader(this.manager), U = './assets/city/tex/';
    const one = async (n, srgb) => { const t = await L.loadAsync(`${U}${n}.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
    const pair = async (n) => { const [d, m] = await Promise.all([one(n + '_d', true), one(n + '_n')]); return { d, n: m }; };
    const arr = async (n) => { const [d, m] = await Promise.all([loadArray(`${U}${n}_d.jpg`, { srgb: true, aniso: Math.min(4, aniso), manager: this.manager }), loadArray(`${U}${n}_n.jpg`, { aniso: 2, manager: this.manager })]); return { d, n: m }; };
    const [road, walk, facade, ground, td, tn] = await Promise.all([pair('road'), pair('walk'), arr('facade'), arr('ground'), L.loadAsync(U + 'trees_d.webp'), L.loadAsync(U + 'trees_n.jpg')]);
    td.colorSpace = THREE.SRGBColorSpace; for (const t of [td, tn]) { t.generateMipmaps = true; t.anisotropy = 2; } return { road, walk, facade, ground, trees: { d: td, n: tn } };
  }
  async build(say = () => {}) {
    say('Unpacking the city…'); const gl = new GLTFLoader(this.manager);
    const lo = this.quality < 1, fleet = new CarFleet({ max: lo ? 150 : 230, dents: lo ? 5 : 8 }); if (lo) { fleet.near = 24; fleet.far = 300; }
    const [tex, downtown, street] = await Promise.all([this._tex(), gl.loadAsync('./assets/city/downtown.glb'), gl.loadAsync('./assets/city/street_trees.glb'), fleet.load('./assets/city/', this.manager)]); this.tex = tex; this.fleet = fleet;
    say('Raising the buildings…'); const t0 = performance.now();
    this.buildings = new CityBuildings().build(downtown.scene, tex, { quality: this.quality }); this.group.add(this.buildings.group); this.genMs = performance.now() - t0;
    const D = this.dress = new Dress(this.buildings); this.zones = D.zones(); this.ground = buildGround(tex, this.zones, this.buildings.footprints); this.group.add(this.ground);
    const pm = new THREE.Mesh(D.paint.build(), cityLit(arrayMaterial(tex.ground, { macro: 0.3, offset: true }))); pm.name = 'paint'; pm.receiveShadow = true; this.group.add(pm);
    say('Growing the hills…'); this.land = new Land().build(tex.ground, { quality: this.quality }); this.group.add(this.land.group);
    this.trees = new TreeField(); this.land.plant((k, x, y, z, s, r, t) => this.trees.add(k, x, y, z, s, r, t), this.quality);
    this.props = new PropField(); D.land = (x, z) => this.land.heightAt(x, z); D.place(this.trees, this.props);
    await this.trees.build(street.scene, tex.trees, CITY_Z); this.group.add(this.trees.group);
    this.props.build(this.buildings.facadeMat); this.group.add(this.props.mesh);
    this.marks = new Landmarks(this.buildings.facadeMat, { gas: D.gas0, site: D.site0 }).build(); this.group.add(this.marks.group); this.colliders.push(...this.marks.colliders); this.blockers.push(...this.marks.blockers);
    this.group.add(fleet.group); this.traffic = new CityTraffic(fleet, { dress: D, footprints: this.buildings.footprints, moving: lo ? 30 : 56, parked: lo ? 80 : 160 }); this.group.add(this.traffic.lamps);
    for (const f of this.buildings.footprints) { const c = { x: f.cx, z: f.cz + CITY_Z, ux: 1, uz: 0, hx: f.hx, hz: f.hz, top: f.h + CURB }; this.colliders.push(c); this.blockers.push({ ...c, h: f.h + CURB }); }
    this.group.visible = false; this.scene.add(this.group); this.group.updateMatrixWorld(true);
    this.shade = new CityShade(this.renderer, { x0: -345, x1: 265, z0: CITY_Z - 545, z1: CITY_Z + 430 }, { size: 2048, sm: this.quality < 1 ? 2048 : 3072 });
    return this;
  }
  enter() {
    this.group.visible = true; this.group.updateMatrixWorld(true);
    if (this.sky) { this.sky.uniforms.uSunDir.value.copy(this.sunDir); this.sky.uniforms.uClear.value = 1; }
    this.scene.environment = this.dayEnv(); this.scene.environmentIntensity = 1;
    this.relight();
  }
  /** Sky light for the whole city, taken from the sky dome itself. */
  dayEnv() {
    if (this._env) return this._env; const s = this.sky, sc = new THREE.Scene(), dome = new THREE.Mesh(s.mesh.geometry, s.mesh.material), day = s.uniforms.uDay.value; dome.frustumCulled = false; dome.scale.setScalar(0.5); sc.add(dome);
    const pm = new THREE.PMREMGenerator(this.renderer); s.uniforms.uDay.value = 1; this._env = pm.fromScene(sc, 0.02, 0.1, 1000).texture; s.uniforms.uDay.value = day; pm.dispose(); return this._env;
  }
  relight() { this._casters ||= this.trees.casters(); this._casters.matrixWorld.identity(); this.shade.bake([...this.buildings.batches, ...this.marks.casters], [this._casters], this.sunDir); }
  /** Ground under a point. y (if given) decides between the bridge's deck and what is below it. */
  heightAt(x, z, y) {
    const q = z - CITY_Z; if (inCity(x, q)) { if (Math.abs(x) < 17 && q > MUSEUM.z0 && q < MUSEUM.z1) return Math.min(MUSEUM.stepTop, Math.max(CURB, (q - MUSEUM.z0) / 4.4 * MUSEUM.stepTop)); return cityGround(x, q); }
    if (x > BRIDGE.x0 - 1 && x < BRIDGE.x1 + 28 && Math.abs(q - BRIDGE.z) < BRIDGE.hw + 2) { const b = bridgeY(x); if (y === undefined || y > b - 2.2) return b + (Math.abs(q - BRIDGE.z) > BRIDGE.hw ? .22 : 0); }
    if (x < TUNNEL.x + 22 && x > TUNNEL.x - 26 && Math.abs(q - TUNNEL.z) < 6.6 && (y === undefined || y < 6)) return 0;
    return this.land.heightAt(x, q);
  }
  update(dt, t, camera, focus) {
    this.buildings.update(camera.position.x, camera.position.z - CITY_Z);
    this.trees.update(t, focus.x, focus.z - CITY_Z); this.props.update(focus.x, focus.z - CITY_Z); this.land.update(t); this.marks.update(t);
    _f.set(focus.x, 0, focus.z - CITY_Z); _c.set(camera.position.x, camera.position.y, camera.position.z - CITY_Z); this.traffic.update(dt, _f, _c); this.fleet.update(_c.x, _c.z, t);
    this.shade.focus(focus, 34, 46);
  }
}
