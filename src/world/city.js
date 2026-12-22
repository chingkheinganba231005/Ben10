// The open city as the game sees it: the streets (city/citymap.js), the museum's great hall (museumhall.js), and the
// switch between them and the forest. Lives far from the forest (z = CITY_Z) in the same scene.
import { release } from '../core/release.js';
import * as THREE from 'three';
import { CITY_Z, WEST_X, NORTH_Z, QUAY_X, QUAY_Z } from './city/plan.js';
import { LAKE } from './city/land.js';
import { CityMap } from './city/citymap.js';
import { PropField } from './city/props.js';
import { MUSEUM } from './city/landmarks.js';
import { cityLitAll } from './city/shade.js';
import { CarSound } from './city/carsound.js';
import { buildHall, MUSEUM_IN } from './museumhall.js';
import { ktxLoader, loadKTX } from '../core/ktx.js';
import { guard } from '../core/loadguard.js';
import { treePictures } from './treetex.js';
import { lavaUniforms } from '../characters/heatblast.js';

export { CITY_Z, MUSEUM_IN };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), V = (x, y, z) => new THREE.Vector3(x, y, z), _d = new THREE.Vector3(), _f = new THREE.Vector3(), _v = new THREE.Vector3(), _c = new THREE.Vector3();

/** Half width and half length of the shadow under each form. */
const BLOB = { ben: [.23, .25], heatblast: [.36, .38], wildmutt: [.62, 1.0], diamondhead: [.5, .5], xlr8: [.34, .5], greymatter: [.07, .07], fourarms: [.85, .75], stinkfly: [.5, .9] };

export class City {
  constructor(g) {
    this.g = g; this.group = new THREE.Group(); this.group.name = 'cityStage'; this.group.position.z = CITY_Z;
    this.colliders = []; this.blockers = []; this.spots = {}; this.place = 'street';
  }

  async build(say) {
    const { assets, scene, renderer, world } = this.g;
    ktxLoader(renderer, assets.manager); const floor = async (n) => { const [d, m, arm] = await Promise.all(['diff', 'nor', 'arm'].map((k) => loadKTX(`./assets/city/tex/${n}_${k}.ktx2`, { aniso: 8 }))); return { d, n: m, arm }; };
    const map = this.map = new CityMap({ scene, renderer, quality: world.quality, sky: world.sky, manager: assets.manager });
    const [, pav, mar, bust] = await Promise.all([map.build(say), floor('pavement'), floor('marble'), assets.model('marble_bust_01').catch(() => null)]);
    this.traffic = map.traffic; this.fleet = map.fleet; this.props = map.props; this.trees = map.trees;
    // the story's places, read off the buildings themselves
    const spot = (set, block) => map.buildings.footprints.find((f) => f.it.set === set && f.it.block === block);
    const apt = spot('Downtown_BrownstoneOffice_2', 'main-south'), mall = spot('Downtown_Mall_1', 'linden-south');
    this.spots.fire = { front: apt.x0, z: apt.cz + CITY_Z, hz: apt.hz, h: apt.h };
    this.spots.mmart = V(mall.x1 + 4, 0.15, mall.cz + CITY_Z);
    this.museum = { ...MUSEUM, door: V(0, MUSEUM.stepTop, CITY_Z + MUSEUM.z1 - 0.8) };
    this._cordon(mall);
    // the hall, a set of its own
    buildHall(this, mar, pav);
    if (bust) { const b = bust.clone(), q = this.bustSpot; b.scale.setScalar(2.6); b.position.set(MUSEUM_IN.x + q.x, q.y + 0.25, MUSEUM_IN.z - CITY_Z + q.z); this.group.add(b); }
    this.group.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
    this.colliders.push(...map.colliders); this.blockers.push(...map.blockers);
    this.group.visible = false; scene.add(this.group); this.group.updateMatrixWorld(true);
    return this;
  }

  /** Police barriers and two patrol cars across the avenue on both sides of the mall (shown while the street is closed). */
  _cordon(mall) {
    const P = new PropField(), z0 = mall.cz - 27, z1 = mall.cz + 27;
    for (const [z, r] of [[z0, 0], [z1, Math.PI]]) for (let x = -7; x <= 7.1; x += 1.75) P.add('barrierA', x, z, r + Math.sin(x * 7) * 0.06, { y: 0 });
    for (const [z, s] of [[z0, -1], [z1, 1]]) for (const x of [-9.6, 9.6]) P.add('cone', x, z + s * 0.4, 0);
    P.build(this.map.buildings.facadeMat); for (const o of P.list) P.mesh.setVisibleAt(o.id, true);
    const g = new THREE.Group(); g.visible = false; g.add(P.mesh); this.map.group.add(g); const map = this.map, cars = [];
    const posts = [[-3.2, z0 - 4.2, 1.35], [3.4, z1 + 4.4, -1.8]];
    this.cordon = {
      get visible() { return g.visible; },
      set visible(on) {
        if (on === g.visible) return; g.visible = on;
        if (on) for (const [x, z, r] of posts) { const c = map.fleet.add('police', x, 0, z, r, [1, 1, 1]); if (c) { c.state = 'post'; c.siren = 1; cars.push(c); } }
        else for (const c of cars.splice(0)) map.fleet.remove(c);
      },
    };
  }

  /** Close the avenue between South Street and Maple Street to cars (or open it again). */
  closeStreet(on, z0 = -178, z1 = -62) {
    const T = this.traffic, L = T.net.lanes.filter((l) => l.seg.road?.id === 'main' && l.seg.a0 >= z0 && l.seg.a1 <= z1); for (const l of L) if (on) T.closed.add(l); else T.closed.delete(l);
    if (this.active) T.refill(0, (z0 + z1) / 2);
  }

  // ------------------------------------------------------------------ ground
  heightAt(x, z, y) { return z < 1000 ? this.floorAt(x, z) : this.map.heightAt(x, z, y); }
  /** Height of the water over a point, or null where it's dry. */
  waterAt(x, z) { return z < 1000 ? null : this.map.waterAt(x, z); }
  /** What is underfoot, for footsteps. */
  surfaceAt(x, z) { return z < 1000 ? 'stone' : this.map.surfaceAt(x, z); }

  // ------------------------------------------------------------------ things that move and break
  get phys() { return this.map.phys; }
  /** Load the physics and the effects that go with it (once), and the city's sounds. */
  startPhysics() {
    return (this._physP ||= Promise.all([this.map.startPhysics(this.g.world.collision), import('./city/cityfx.js'), this.g.audio.addCity()]).then(([phys, m]) => { this.fx = new m.CityFX(this.g, this.map); this.fx.attach(phys); const c = this.map.crowd; if (c) { phys.people = c; c.phys = phys; c.fx = this.fx; } this.traffic.onHonk = (c) => this.fx.honk(_v.set(c.x, c.y + 1, c.z + CITY_Z), c.slot); return phys; }));
  }
  /** Everything back where it belongs, no fires, no wrecks. */
  tidy() { this.map.crowd?.clear(); this.phys?.reset(); this.fx?.clear(); }

  // ------------------------------------------------------------------ coming and going
  /** Show the city, hide the forest, swap ground height, colliders, camera blockers and lighting. */
  enter() {
    const { world, scene, rig, player } = this.g;
    if (this.active) return; this.active = true;
    this.hidden = [];
    const keep = new Set([this.group, this.map.group, world.sky.mesh, this.g.camera]);
    for (const c of Object.values(player.forms)) keep.add(c.root);
    for (const o of scene.children) {
      if (keep.has(o) || o.isLight || !o.visible) continue;
      if (world.forestSet && !world.forestSet.has(o)) continue; // characters, particles, effects added later
      o.visible = false; this.hidden.push(o);
    }
    const t = world.terrain;
    this._h = t.heightAt; this._s = t.splatAt; this._sc = t.scorch;
    t.heightAt = (x, z, y) => this.heightAt(x, z, y);
    t.splatAt = (x, z) => ({ dirt: 1, leaves: 0, burn: 0, surface: this.surfaceAt(x, z) });
    t.scorch = () => {};
    this._list = world.colliders.splice(0); world.colliders.push(...this.colliders);
    const C = world.collision; C.stepUp = 0.36; C.flatTops = true; C.moving = (x, z, r) => this.map.carBoxes(x, z, r); C.gives = (c) => !!this.map.phys?.gives(c);
    this._blk = rig.blockers; rig.blockers = this.blockers; rig.waterAt = (x, z) => this.waterAt(x, z); rig.moving = (x, z, r) => (this.place === 'street' ? this.map.carBoxes(x, z, r) : []);
    world.noValley = true; world.city = this;
    this._sun = world.sky.uniforms.uSunDir.value.clone(); this._env0 = scene.environment;
    for (const l of [world.fireLight, world.porchLight, world.lanternLight]) { l.intensity = 0; l.visible = false; } // an off light still renders its shadow map unless hidden
    for (const f of world.fires) f.intensity = 0; // the campfire and the forest fires go out (the city adds its own)
    this.map.shadowR = world.moon.shadow.mapSize.x >= 2048 ? 45 : 36; world.shadowRange(this.map.shadowR, 120);
    this.lightCast();
    releaseForest(this.g);
    this.map.enter(this.time || 'day'); this.setPlace('street', true);
    this.traffic.setMode('flow'); this.crowd = this.map.startCrowd(C); if (this.crowd) { this.crowd.fx = this.fx; this.crowd.clear(); }
  }

  /** Characters take the city's baked sun and sky light too. */
  lightCast() {
    const g = this.g, all = new Set([...Object.values(g.player.forms), g.gwen, g.max, ...(g.extra || [])]);
    for (const c of all) if (c?.root) cityLitAll(c.root);
  }

  /** Back to the forest. */
  leave() {
    if (!this.active) return; this.active = false; lavaUniforms.uSunny.value = 0; this.g.particles.fire.uniforms.uDay.value = 0;
    const { world, scene, rig } = this.g, t = world.terrain, C = world.collision;
    this.group.visible = this.map.group.visible = false; for (const o of this.hidden) o.visible = true;
    t.heightAt = this._h; t.splatAt = this._s; t.scorch = this._sc;
    this.people(null); world.colliders.length = 0; world.colliders.push(...this._list); C.stepUp = 0; C.flatTops = false; C.moving = null; C.gives = null; this.tidy(); this.live = false;
    rig.blockers = this._blk; rig.waterAt = null; rig.moving = null; world.noValley = false; world.city = null; this._quiet();
    world.sky.uniforms.uSunDir.value.copy(this._sun); world.sky.uniforms.uClear.value = 0; world.sky.uniforms.uDusk.value = 0; scene.environment = this._env0; this.map.shade.enable(false);
    for (const l of [world.fireLight, world.porchLight, world.lanternLight]) l.visible = true;
    world.shadowRange(28, 70); this.g.setScene(null); this.g.look = null;
  }

  /** 'street' or 'hall'. The two never show together: different light, different lamps. Changing the lamps means new
   *  shaders, so do it behind a black screen (then g.compileAll()). */
  setPlace(p, force) {
    if (p === this.place && !force) return; this.place = p;
    const { world, scene } = this.g, out = p === 'street';
    this.map.group.visible = out; this.group.visible = !out; world.sky.mesh.visible = true;
    this.map.shade.enable(out); lavaUniforms.uSunny.value = 0; this.g.particles.fire.uniforms.uDay.value = 0;
    if (out) this.setTime(this.time || 'day', true);
    else {
      world.setDay(0.45); scene.environment = this._env0; scene.environmentIntensity = 0.7;
      world.fog.density = 0.0012; world.fog.color.set(0x8c7c68); this.g.look = null; this.g.setScene(null);
    }
    this._x = undefined;
  }

  /** 'day' (late morning) or 'dusk'. */
  setTime(time, force) {
    if (time === this.time && !force) return; this.time = time;
    const { world, scene } = this.g, u = world.sky.uniforms, T = this.map.times[time];
    u.uSunDir.value.copy(T.sun); u.uClear.value = 1; u.uDusk.value = T.dusk; world.setDay(1);
    world.moonDir.copy(T.sun); world.moon.color.setRGB(...T.sunCol); world.moon.intensity = T.sunI;
    world.hemi.color.setRGB(...T.sky); world.hemi.groundColor.setRGB(...T.ground); world.hemi.intensity = T.hemi;
    scene.environment = this.map.dayEnv(time); scene.environmentIntensity = T.env;
    world.fog.color.copy(T.fog); world.fog.density = T.fogD;
    this.map.setLight(time); this.map.setLamps?.(T.lamps); lavaUniforms.uSunny.value = time === 'day' ? 1 : 0; this.g.particles.fire.uniforms.uDay.value = time === 'day' ? 1 : 0.25;
    this.g.look = { clear: 1, vignette: 0.2 }; this.g.setScene(null, { near: 0.12, far: 3200 });
  }

  /** People in the streets while the story is told: quiet zones [{ x, z, r }] and onlookers [[x, z, yaw]]; null = nobody. */
  people(quiet, fixed) { this.peopled = !!quiet; this.crowd?.stage(quiet || [], fixed || []); }

  /** Each frame, once the camera has moved: detail, culling, traffic and everything else that lives in the streets. */
  frame(dt, t, camera, player, rig) {
    // what matters is around the player, or in a cutscene around what the shot looks at
    if (rig.mode === 'cinematic') { camera.getWorldDirection(_d); const k = Math.min(16, camera.position.distanceTo(rig.cine.look)); _f.copy(camera.position).addScaledVector(_d, k); }
    else _f.copy(player.pos);
    if (_f.y > 8) _f.addScaledVector(this.g.world.moonDir, -_f.y / Math.max(0.2, this.g.world.moonDir.y)); // high up: the shadows wanted are those on the ground
    _f.y = Math.max(0, Math.min(_f.y, 6)); this.g.world.placeSun(_f);
    this._sounds(dt, camera, player); if (this.place !== 'street') return;
    // eyes (and cameras) adapt: a street in the shade is seen brighter, coming out into the sun it settles again
    if ((this._ex = (this._ex || 0) + 1) % 6 === 1) this._sunny = this.map.sunny(_f.x, _f.z);
    const want = 1.42 - 0.40 * this._sunny; this.exposure = this.exposure === undefined || this._cutAt !== rig.cuts ? want : this.exposure + (want - this.exposure) * Math.min(1, dt * 1.4); this._cutAt = rig.cuts;
    // who drivers brake for
    const O = this.traffic.obstacles; O.length = 0;
    if (player.char.root.visible) O.push(this._ob(0, player.pos, player.spec.r, player.vel));
    let i = 1; for (const c of this.walkers || []) if (c.root.visible) O.push(this._ob(i++, c.root.position, 0.4, null));
    for (const o of this.standing || []) O.push(o);
    if (this.live && this.phys) { // free roam: whatever is near him can be knocked about
      const w = this._who ||= { pos: player.pos, vel: null, speed: 0, form: 'ben', r: .3, on: true, onHit: (o, J) => { rig.shake(Math.min(.35, J / 9000 + .04)); this.g.input.rumble?.(Math.min(.8, J / 4000 + .1), 120); } };
      w.pos = player.pos; w.vel = player.vel; w.speed = player.curSpeed; w.form = player.formName; w.r = player.spec.r; w.on = player.char.root.visible && rig.mode !== 'cinematic'; this.phys.update(dt, w); for (const o of this.phys.obstacles) O.push(o);
    }
    const crowd = this.crowd; if (crowd) { // the people, and drivers who brake for whoever is on the road
      const h = this._hero ||= {}, S = this._story ||= []; h.x = player.pos.x; h.y = player.pos.y; h.z = player.pos.z - CITY_Z; h.vx = player.vel.x; h.vz = player.vel.z; h.r = player.spec.r; h.form = player.formName; h.speed = player.curSpeed; h.on = player.char.root.visible && rig.mode !== 'cinematic';
      S.length = 0; for (const c of this.walkers || []) if (c.root.visible) { const o = this._ob(20 + S.length, c.root.position, 0.36, null); o.solid = true; S.push(o); } if (!h.on && player.char.root.visible) { const o = this._ob(19, player.pos, 0.36, null); o.solid = true; S.push(o); }
      crowd.mode = this.live || this.peopled ? 'on' : 'off'; crowd.max = this.g.gfx?.people || 48; _c.set(_f.x, 0, _f.z - CITY_Z); crowd.update(dt, _c, camera, h, S, this._feet(player)); for (const w of crowd.road) O.push(w);
    }
    this.map.trees.see(rig?.mode === 'follow' ? player.pos : null, Math.min(2, (player.spec?.h ?? 1.5) * .7)); this.fx?.update(dt); this.map.update(dt, t, camera, _f);
  }
  /** The sound of the place: streets hum more where there's traffic, waves along the quay, birds where there are trees. */
  _sounds(dt, camera, player) {
    const A = this.g.audio; if (!A?.ready || !A.buffers.amb_city || !this.g.started) return; if (!A.loops.amb_city) { A.loop('amb_city', 0); A.loop('amb_water', 0); }
    { const e = camera.matrixWorld.elements, T = this.g.timeScale ?? 1, E = this._ear ||= {}; E.x = camera.position.x; E.y = camera.position.y; E.z = camera.position.z - CITY_Z; E.rx = e[0]; E.rz = e[2]; (this.cars_ ||= new CarSound(A)).update(1 / 60, this.traffic.cars, E, this.place === 'street' && T > .01 ? (T < .5 ? .5 : 1) : 0, T < .5); }
    if ((this._sn = (this._sn || 0) - dt) > 0) return; this._sn = .25; const x = camera.position.x, z = camera.position.z - CITY_Z, y = camera.position.y, out = this.place === 'street';
    let near = 0; for (const c of this.traffic.cars) { const d = Math.hypot(c.x - x, c.z - z); if (d < 70 && c.v > 1) near += 1 - d / 70; }
    const town = clamp(1 - Math.max(0, WEST_X - x, x - QUAY_X, z - NORTH_Z, QUAY_Z - z) / 130, 0, 1), shore = clamp(1 - Math.max(0, Math.min(QUAY_X - 4 - x, z + 455, 1e9)) / 34, 0, 1) * (z < 300 ? 1 : 0), lake = clamp(1.7 - Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz), 0, 1);
    const wind = clamp(1 - y / 130, .25, 1), park = clamp((z - NORTH_Z + 12) / 40, 0, 1) * (z < 520 ? 1 : 0), square = clamp(1 - Math.hypot(x + 154, z + 17) / 46, 0, 1), hills = clamp((WEST_X + 20 - x) / 60, 0, 1), day = this.time === 'day' ? 1 : .35;
    A.setLoopVolume('amb_city', out ? (.12 + .26 * Math.min(1, near / 3.2)) * (.3 + .7 * town) * (1 - park * .45) * wind : .05, 1.2);
    A.setLoopVolume('amb_water', out ? Math.max(shore * .5, lake * .3) * clamp(1 - (y - 4) / 40, .1, 1) : 0, 1.0); this.birds = out ? Math.max(park, square * .55, hills, .12) * .42 * day * wind : 0;
  }
  _quiet() { const A = this.g.audio; this.birds = 0; this.cars_?.stop(); this.cars_ = null; if (A?.loops.amb_city) { A.stopLoop('amb_city', 1); A.stopLoop('amb_water', 1); } }
  /** Where the main characters stand, for the soft shadow under them. */
  _feet(player) {
    const g = this.g, F = this._ft ||= [], P = this._fp ||= []; F.length = 0; for (const c of [player.char, g.gwen, g.max, ...(g.extra || [])]) {
      const r = c?.root; if (!r?.visible || !r.parent || F.length > 9) continue; const p = r.position, y = this.map.heightAt(p.x, p.z, p.y + .5), up = p.y - y; if (up > 3 || up < -.3) continue; const s = BLOB[c === player.char ? player.formName : ''] || [.27, .29], o = P[F.length] ||= {}; o.x = p.x; o.y = y; o.z = p.z - CITY_Z; o.w = s[0] * (1 + up * .3); o.l = s[1] * (1 + up * .3); o.yaw = r.rotation.y; o.k = .58 * Math.max(0, 1 - up / 3); F.push(o);
    } return F;
  }
  _ob(i, p, r, v) { const o = (this._obs ||= [])[i] ||= {}; o.x = p.x; o.y = p.y; o.z = p.z - CITY_Z; o.r = r; o.vx = v?.x || 0; o.vz = v?.z || 0; return o; }
}

/** The story never goes back from the city to the forest, so everything only the forest needs is given back: textures and
 *  meshes on the graphics chip, the decoded pictures and the page's own copies. Tablets can't hold both places at once. */
export function releaseForest(g) {
  const { world, scene } = g; if (g.prologue) { g.prologue.space.dispose(); g.prologue = null; } // (the opening in space, if it hasn't been played)
  if (g.forestGone || !world.forestSet) return; g.forestGone = true;
  const aims = new Set(); scene.traverse((o) => { if (o.isLight && o.target) aims.add(o.target); }); // (what the sun and the lamps point at must stay, or they stop turning)
  const gone = scene.children.filter((o) => world.forestSet.has(o) && o !== world.sky.mesh && o !== g.camera && !o.isLight && !aims.has(o)); for (const o of gone) scene.remove(o);
  // what's left in the scene stays, and so do the van and everybody who comes along
  const cast = [...Object.values(g.player.forms), g.gwen, g.max, ...(g.extra || [])].map((c) => c?.root), t = world.terrain;
  g.released = release(gone, [scene, world.rv, ...cast, g.omnitrix?.group, scene.environment, ...treePictures()], [...world.groundTex, t.splatTex, t.heightTex]); // (the ground's pictures sit inside its shader)
  if (world.quality < 1) g.audio.leaveForest();
}

/** Load (once) and return the city. Behind a loading card (nothing is drawn) the forest makes room first. */
export async function loadCity(g, say) {
  if (!g._cityP) { if (g.hold) releaseForest(g); g._cityP = new City(g).build((m) => { guard.step(m); say(m); }).then((c) => { guard.done(20000); return c; }); }
  return g._cityP;
}
