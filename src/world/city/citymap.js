// The open city: ground, buildings, edges and everything that lives in it, plus its lighting. World-space group is at
// z = CITY_Z; everything inside is in city coordinates (see plan.js).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CITY_Z, CURB, cityGround, WEST_X, QUAY_X, NORTH_Z, QUAY_Z } from './plan.js';
import { loadArray } from './texarray.js';
import { buildGround, G } from './ground.js';
import { CityBuildings } from './buildings.js';
import { CityShade } from './shade.js';

const SUN = new THREE.Vector3(0.42, 0.74, 0.52).normalize();

export class CityMap {
  constructor({ scene, renderer, quality = 1, sky, manager = THREE.DefaultLoadingManager }) {
    this.scene = scene; this.renderer = renderer; this.quality = quality; this.sky = sky; this.manager = manager;
    this.group = new THREE.Group(); this.group.name = 'city'; this.group.position.z = CITY_Z;
    this.colliders = []; this.blockers = []; this.sunDir = SUN.clone(); this.fog = new THREE.FogExp2(0xb4c6d6, 0.0011);
  }
  async _tex() {
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy()), L = new THREE.TextureLoader(this.manager), U = './assets/city/tex/';
    const one = async (n, srgb) => { const t = await L.loadAsync(`${U}${n}.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
    const pair = async (n) => { const [d, m] = await Promise.all([one(n + '_d', true), one(n + '_n')]); return { d, n: m }; };
    const arr = async (n) => { const [d, m] = await Promise.all([loadArray(`${U}${n}_d.jpg`, { srgb: true, aniso: Math.min(4, aniso), manager: this.manager }), loadArray(`${U}${n}_n.jpg`, { aniso: 2, manager: this.manager })]); return { d, n: m }; };
    const [road, walk, facade, ground] = await Promise.all([pair('road'), pair('walk'), arr('facade'), arr('ground')]); return { road, walk, facade, ground };
  }
  async build(say = () => {}) {
    say('Unpacking the city…'); const gl = new GLTFLoader(this.manager);
    const [tex, downtown] = await Promise.all([this._tex(), gl.loadAsync('./assets/city/downtown.glb')]); this.tex = tex;
    say('Raising the buildings…'); const t0 = performance.now();
    this.buildings = new CityBuildings().build(downtown.scene, tex, { quality: this.quality }); this.group.add(this.buildings.group); this.genMs = performance.now() - t0;
    this.ground = buildGround(tex, this.zones(), this.buildings.footprints); this.group.add(this.ground);
    for (const f of this.buildings.footprints) { const c = { x: f.cx, z: f.cz + CITY_Z, ux: 1, uz: 0, hx: f.hx, hz: f.hz, top: f.h + CURB }; this.colliders.push(c); this.blockers.push({ ...c, h: f.h + CURB }); }
    this.group.visible = false; this.scene.add(this.group); this.group.updateMatrixWorld(true);
    this.shade = new CityShade(this.renderer, { x0: -345, x1: 265, z0: CITY_Z - 545, z1: CITY_Z + 430 }, { size: 2048, sm: this.quality < 1 ? 2048 : 3072 });
    return this;
  }
  zones() { return {}; }
  enter() {
    this.group.visible = true; this.group.updateMatrixWorld(true);
    if (this.sky) this.sky.uniforms.uSunDir.value.copy(this.sunDir);
    this.scene.environment = this.dayEnv(); this.scene.environmentIntensity = 1;
    this.relight();
  }
  /** Sky light for the whole city, taken from the sky dome itself. */
  dayEnv() {
    if (this._env) return this._env; const s = this.sky, sc = new THREE.Scene(), dome = new THREE.Mesh(s.mesh.geometry, s.mesh.material), day = s.uniforms.uDay.value; dome.frustumCulled = false; dome.scale.setScalar(0.5); sc.add(dome);
    const pm = new THREE.PMREMGenerator(this.renderer); s.uniforms.uDay.value = 1; this._env = pm.fromScene(sc, 0.02, 0.1, 1000).texture; s.uniforms.uDay.value = day; pm.dispose(); return this._env;
  }
  relight() { this.shade.bake([...this.buildings.batches], [], this.sunDir); }
  heightAt(x, z) { return cityGround(x, z - CITY_Z); }
  update(dt, t, camera, focus) {
    this.buildings.update(camera.position.x, camera.position.z - CITY_Z);
    this.shade.focus(focus, 34, 46);
  }
}
