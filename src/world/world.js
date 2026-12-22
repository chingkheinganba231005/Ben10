import * as THREE from 'three';
import { Terrain } from './terrain.js';
import { Sky } from './sky.js';
import { loadTreeTextures } from './treetex.js';
import { Forest, Grass, scatterInstanced, windUniforms, setViewCone } from './vegetation.js';
import { buildRV } from './rv.js';
import { CollisionWorld, objectColliders, footprint } from './collide.js';
import { lodReady, simplifyObject, mergeByMaterial } from './lod.js';
import { CAMP, FIRE, RV, TABLE, CRASH, CRASH_RADIUS, TRAIL, ROAD, ROAD_EXT, DRIVE, FIREWOOD, BURN_TARGETS, distToPolyline } from './layout.js';
import { mulberry32 } from '../core/noise.js';

export class World {
  constructor(scene, renderer, assets, quality) {
    this.charTime = { value: 0 };
    this.scene = scene; this.assets = assets; this.quality = quality;
    this.colliders = [];
    this.collision = new CollisionWorld(this.colliders);
    this.fires = []; // {pos, intensity, light?}
    this.interactables = [];
    this.t = 0;
  }

  async build(progress) {
    const A = this.assets, scene = this.scene;
    progress?.('Painting the forest floor…');
    const [ground, leaves, dirt, burn, bark, hdr] = await Promise.all([
      A.pbr('forest_ground_04'), A.pbr('forest_leaves_04'), A.pbr('dirt_floor'), A.pbr('burned_ground_01'), A.pbr('pine_bark'), A.hdri('moonlit_golf'),
    ]);
    // ---------- environment lighting ----------
    const pmrem = new THREE.PMREMGenerator(A.renderer);
    const env = pmrem.fromEquirectangular(hdr).texture;
    scene.environment = env; scene.environmentIntensity = 0.55;
    hdr.dispose(); pmrem.dispose();

    this.fog = new THREE.FogExp2(0x1a2236, 0.017);
    scene.fog = this.fog;

    this.sky = new Sky(); scene.add(this.sky.mesh);

    this.hemi = new THREE.HemisphereLight(0x5a6fa8, 0x1a1712, 0.75);
    scene.add(this.hemi);
    this.moon = new THREE.DirectionalLight(0xa9bcff, 1.25);
    this.moon.castShadow = true;
    const sm = this.quality >= 1 ? 2048 : 1024;
    this.moon.shadow.mapSize.set(sm, sm);
    const sc = this.moon.shadow.camera; sc.left = -28; sc.right = 28; sc.top = 28; sc.bottom = -28; sc.near = 1; sc.far = 160;
    this.moon.shadow.bias = -0.0004; this.moon.shadow.normalBias = 0.04;
    this.moonDir = new THREE.Vector3(-0.35, 0.62, -0.7).normalize();
    scene.add(this.moon, this.moon.target);

    // fixed pool of point lights (count never changes -> no shader recompiles)
    this.fireLight = new THREE.PointLight(0xff8a3a, 30, 22, 1.6);
    this.fireLight.position.set(FIRE.x, 0, FIRE.z);
    this.fireLight.castShadow = this.quality >= 1;
    this.fireLight.shadow.mapSize.set(512, 512); this.fireLight.shadow.bias = -0.002; this.fireLight.shadow.radius = 4;
    // the campfire's shadow only draws what's around the camp (marked in _markFireCasters): a point-light shadow
    // renders its casters six times, and the whole forest in there cost ~7M triangles and ~280 draw calls a frame.
    // three.js renders each light's shadow right after that light's updateMatrices(), so the far casters are
    // switched off for the fire's six faces and back on for the moon's.
    this._fireSkip = []; this._skipOff = false;
    const fireUM = this.fireLight.shadow.updateMatrices.bind(this.fireLight.shadow);
    this.fireLight.shadow.updateMatrices = (light, vp = 0) => { if (vp === 0) this._fireSkipSet(true); fireUM(light, vp); };
    const moonUM = this.moon.shadow.updateMatrices.bind(this.moon.shadow);
    this.moon.shadow.updateMatrices = (light) => { this._fireSkipSet(false); moonUM(light); };
    this.porchLight = new THREE.PointLight(0xffc27a, 2.4, 10, 1.6);
    this.fxLight = new THREE.PointLight(0xff7a2a, 0, 14, 1.6);       // fireballs / heatblast
    this.fxLight2 = new THREE.PointLight(0x7dff5a, 0, 12, 1.6);      // omnitrix / pod
    scene.add(this.fireLight, this.porchLight, this.fxLight, this.fxLight2);

    // ---------- terrain ----------
    progress?.('Shaping the valley…');
    this.terrain = new Terrain({ ground, leaves, dirt, burn }); this.groundTex = [ground, leaves, dirt, burn].flatMap(Object.values);
    scene.add(this.terrain.mesh);
    const H = (x, z) => this.terrain.heightAt(x, z);
    this.fireLight.position.y = H(FIRE.x, FIRE.z) + 0.8;

    // ---------- forest ----------
    progress?.('Growing pine trees…');
    await new Promise((r) => setTimeout(r, 0));
    await lodReady;
    await loadTreeTextures(); this.forest = new Forest(scene, this.terrain, this.quality);
    this.colliders.push(...this.forest.colliders);
    progress?.('Planting grass…');
    this.grass = new Grass(scene, this.terrain, this.quality >= 1 ? 26000 : 11000, this.quality >= 1 ? 60 : 44);

    // ---------- props ----------
    progress?.('Unpacking the camp…');
    const [pit, table, stool, lantern, jerry, stump, rocks1, rocks2, fern, shrub, branches, deadTrunk] = await Promise.all([
      'stone_fire_pit', 'wooden_picnic_table', 'folding_wooden_stool', 'wooden_lantern_01', 'metal_jerrycan', 'tree_stump_01',
      'rock_moss_set_01', 'rock_moss_set_02', 'fern_02', 'shrub_03', 'dry_branches_medium_01', 'dead_tree_trunk',
    ].map((n) => A.model(n)));
    this.models = { pit, table, stool, lantern, jerry, stump, rocks1, rocks2, fern, shrub, branches, deadTrunk };
    // the scans are far denser than a game needs: simplify once (UVs/seams kept) before cloning
    await lodReady;
    simplifyObject(deadTrunk, 0.12); simplifyObject(stump, 0.25); simplifyObject(jerry, 0.2);
    simplifyObject(rocks1, 0.3); simplifyObject(rocks2, 0.3); simplifyObject(branches, 0.35);
    const place = (obj, x, z, rot = 0, s = 1, dy = 0) => {
      const o = obj.clone(); o.position.set(x, H(x, z) + dy, z); o.rotation.y = rot; o.scale.setScalar(s); scene.add(o); return o;
    };
    // campfire
    place(pit, FIRE.x, FIRE.z, 0.3, 1.0, 0.08);
    this.colliders.push({ x: FIRE.x, z: FIRE.z, r: 0.85 });
    const logMat = new THREE.MeshStandardMaterial({ map: bark.d, normalMap: bark.n, roughness: 0.9, color: 0x6b5a4a });
    const charMat = new THREE.MeshStandardMaterial({ color: 0x140c08, roughness: 1, emissive: 0xff3a08, emissiveIntensity: 0.12 });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.75, 10), i % 2 ? logMat : charMat);
      log.position.set(FIRE.x + Math.cos(a) * 0.18, H(FIRE.x, FIRE.z) + 0.22, FIRE.z + Math.sin(a) * 0.18);
      log.rotation.set(0, -a, 1.1); log.rotateX(0.0);
      log.lookAt(FIRE.x, H(FIRE.x, FIRE.z) + 0.55, FIRE.z); log.rotateX(Math.PI / 2);
      log.castShadow = true; scene.add(log);
    }
    this.fires.push({ pos: new THREE.Vector3(FIRE.x, H(FIRE.x, FIRE.z) + 0.2, FIRE.z), intensity: 1, kind: 'camp' });
    // seating around the fire
    const seats = [[-2.4, 3.8, 1.2], [2.3, 4.6, -1.6], [0.6, 0.9, 3.0]];
    this.seats = seats.map(([x, z, r]) => { const o = place(stool, x, z, r, 1.0); this.colliders.push({ x, z, r: 0.35 }); return o; });
    objectColliders(place(deadTrunk, -1.4, 6.2, 0.2, 0.75, 0.12), this.colliders, { shrink: 0.8, minH: 0.15 });
    // picnic table + lantern + laptop
    this.table = place(table, TABLE.x, TABLE.z, TABLE.rot, 1.0);
    objectColliders(this.table, this.colliders, { shrink: 0.95, minH: 0.2 });
    const lanL = new THREE.Vector3(-0.15, 0, -0.85).applyAxisAngle(new THREE.Vector3(0, 1, 0), TABLE.rot); // far end of the table, out of Gwen's close-up
    const lan = place(lantern, TABLE.x + lanL.x, TABLE.z + lanL.z, 0.2, 1.0, 0.76);
    this.lanternLight = new THREE.PointLight(0xffb060, 3.5, 7, 1.8);
    this.lanternLight.position.set(lan.position.x, lan.position.y + 0.2, lan.position.z);
    scene.add(this.lanternLight);
    const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2, 0.9) });
    const flameBulb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), glowMat);
    flameBulb.position.copy(this.lanternLight.position).add(new THREE.Vector3(0, -0.06, 0)); scene.add(flameBulb);
    this.laptop = this._laptop(); this.laptop.position.set(TABLE.x - 0.35, H(TABLE.x, TABLE.z) + 0.765, TABLE.z - 0.15); this.laptop.rotation.y = TABLE.rot + 0.4;
    scene.add(this.laptop);
    // the RV
    this.rv = mergeByMaterial(buildRV());
    this.rv.position.set(RV.x, H(RV.x, RV.z) - 0.05, RV.z); this.rv.rotation.y = RV.rot;
    scene.add(this.rv);
    this.rv.updateMatrixWorld(true);
    const porch = this.rv.localToWorld(this.rv.userData.porchLightPos.clone());
    this.porchLight.position.copy(porch);
    // RV collision: a chain of circles along its length
    for (let i = -4; i <= 4; i++) {
      const p = this.rv.localToWorld(new THREE.Vector3(i * 0.98, 0, 0));
      this.colliders.push({ x: p.x, z: p.z, r: 1.35, rv: true });
    }
    objectColliders(place(jerry, RV.x - 2.6, RV.z + 2.0, 0.6, 1.0), this.colliders, { minH: 0.15, minR: 0.05 });
    // camp chairs by the RV door
    place(stool, RV.x - 0.6, RV.z + 2.4, 0.9, 1.0); this.colliders.push({ x: RV.x - 0.6, z: RV.z + 2.4, r: 0.35 });

    // ---------- scatter: rocks, ferns, shrubs, branches ----------
    progress?.('Scattering ferns and stones…');
    const avoidCamp = (x, z, r = 9) => Math.hypot(x - CAMP.x, z - CAMP.y) < r || distToPolyline(x, z, TRAIL) < 2.2 || distToPolyline(x, z, ROAD) < 2.5 || Math.hypot(x - RV.x, z - RV.z) < 6;
    const nearTree = (x, z, r) => this.forest.colliders.some((c) => (c.x - x) ** 2 + (c.z - z) ** 2 < r * r);
    const fernN = Math.round(900 * this.quality);
    this.scatters = [];
    const onDrive = (x, z) => distToPolyline(x, z, DRIVE) < 3.8; // the Rust Bucket's whole route, so it never drives through a rock
    const scat = (s, t, src, o) => this.scatters.push(scatterInstanced(s, t, src, { clear: onDrive, ...o }));
    scat(scene, this.terrain, fern, { near: 16, far: 62, loRatio: 0.2, count: fernN, seed: 5, area: { x: -10, z: -40, w: 260, d: 260 }, minScale: 0.9, maxScale: 2.0, avoid: (x, z) => avoidCamp(x, z, 8) || Math.hypot(x - CRASH.x, z - CRASH.y) < CRASH_RADIUS * 1.6 || Math.hypot(x, z + 40) > 145 });
    scat(scene, this.terrain, shrub, { near: 20, far: 95, loRatio: 0.15, count: Math.round(500 * this.quality), seed: 8, area: { x: -10, z: -40, w: 260, d: 260 }, minScale: 2.5, maxScale: 5, clear: (x, z) => distToPolyline(x, z, DRIVE) < 5.5, avoid: (x, z) => avoidCamp(x, z, 10) || Math.hypot(x, z + 40) > 145, colliders: this.colliders, colliderR: 1, colliderShrink: 0.38 });
    scat(scene, this.terrain, branches, { near: 12, far: 45, loRatio: 0.25, count: Math.round(260 * this.quality), seed: 11, area: { x: -10, z: -40, w: 240, d: 240 }, minScale: 0.8, maxScale: 1.4, avoid: (x, z) => avoidCamp(x, z, 6), sink: 0.05 });
    for (const [src, seed, n] of [[rocks1, 21, 40], [rocks2, 22, 40]]) {
      scat(scene, this.terrain, src, { near: 26, far: 110, loRatio: 0.2, count: n, seed, area: { x: -10, z: -40, w: 260, d: 260 }, minScale: 0.6, maxScale: 1.6, sink: 0.25, castShadow: true, clear: (x, z) => distToPolyline(x, z, DRIVE) < 4.6, /* tested per rock of the set */ avoid: (x, z) => avoidCamp(x, z, 11) || nearTree(x, z, 2.5), colliders: this.colliders, colliderR: 1.2, tilt: 0.3 });
    }
    // a few rocks framing the campsite clearing (merged into one mesh per material afterwards)
    const rockRing = new THREE.Group(); scene.add(rockRing);
    const rng = mulberry32(42);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + rng() * 0.4, r = 13 + rng() * 5;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (distToPolyline(x, z, TRAIL) < 3 || distToPolyline(x, z, DRIVE) < 4 || Math.hypot(x - RV.x, z - RV.z) < 6) continue;
      const o = place(i % 2 ? rocks1 : rocks2, x, z, rng() * 6, 0.5 + rng() * 0.4, -0.2);
      objectColliders(o, this.colliders, { shrink: 0.85 });
      rockRing.attach(o);
    }
    mergeByMaterial(rockRing);

    // ---------- firewood pickups ----------
    this.firewood = FIREWOOD.map((p, i) => {
      const o = branches.clone(); o.scale.setScalar(1.2);
      o.position.set(p.x, H(p.x, p.y) + 0.05, p.y); o.rotation.y = i * 1.7;
      scene.add(o);
      const glint = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.3, 0.8), transparent: true, opacity: 0.8 }));
      glint.position.set(p.x, H(p.x, p.y) + 0.45, p.y); scene.add(glint);
      return { obj: o, glint, pos: new THREE.Vector3(p.x, H(p.x, p.y), p.y), taken: false };
    });

    // ---------- burn targets: dead fallen trunks near the crater ----------
    this.burnTargets = BURN_TARGETS.map((p, i) => {
      const o = deadTrunk.clone(); o.scale.setScalar(1.6);
      o.position.set(p.x, H(p.x, p.y) + 0.1, p.y); o.rotation.y = i * 1.3 + 0.4;
      scene.add(o);
      objectColliders(o, this.colliders, { shrink: 0.8, minH: 0.15 });
      return { obj: o, pos: new THREE.Vector3(p.x, H(p.x, p.y) + 0.4, p.y), burning: false, burnT: 0 };
    });

    // camera blockers (RV)
    this.cameraBlockers = this.colliders.filter((c) => c.rv).map((c) => ({ ...c, h: this.rv.position.y + 3.4 }));
    this.forest.update(new THREE.Vector3(0, 0, 0), true);
  }

  _laptop() {
    const g = new THREE.Group();
    const shell = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: 0.6, roughness: 0.35 });
    const c = document.createElement('canvas'); c.width = 256; c.height = 160; const x = c.getContext('2d');
    const gr = x.createLinearGradient(0, 0, 0, 160); gr.addColorStop(0, '#2b6fd6'); gr.addColorStop(1, '#173a7a'); x.fillStyle = gr; x.fillRect(0, 0, 256, 160);
    x.fillStyle = 'rgba(255,255,255,.85)'; for (let i = 0; i < 7; i++) x.fillRect(18, 22 + i * 17, 120 + ((i * 53) % 90), 6);
    x.fillStyle = '#9fe06a'; x.fillRect(170, 20, 64, 48);
    const scr = new THREE.CanvasTexture(c); scr.colorSpace = THREE.SRGBColorSpace;
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.018, 0.24), shell);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.22, 0.012), shell);
    lid.position.set(0, 0.11, -0.12); lid.rotation.x = -0.25;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.31, 0.19), new THREE.MeshBasicMaterial({ map: scr, color: new THREE.Color(1.6, 1.6, 1.6) }));
    screen.position.set(0, 0, 0.007); lid.add(screen);
    g.add(base, lid);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    return g;
  }

  _markFireCasters() {
    this._fireSkipSet(false);
    const F = this.fireLight.position, r2 = 22 * 22, skip = this._fireSkip; skip.length = 0;
    this.scene.traverse((o) => {
      if (!o.isMesh || !o.castShadow) return;
      if (!o.isInstancedMesh) {
        const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere();
        _v.copy(g.boundingSphere.center).applyMatrix4(o.matrixWorld);
        if (_v.distanceToSquared(F) < r2) return; // near the camp: throws a campfire shadow
      }
      skip.push(o);
    });
  }
  _fireSkipSet(off) {
    if (off === this._skipOff) return;
    this._skipOff = off;
    for (const o of this._fireSkip) o.castShadow = !off;
  }

  update(dt, t, viewPos, focus, particles) {
    this.charTime.value = t;
    this.t = t;
    windUniforms.uTime.value = t;
    this.sky.update(t, viewPos);
    if (this.city) { this._flames(dt, particles); return; } // the city looks after itself once the camera has moved (city.js frame)
    this._fireSkipSet(false);
    if (this.fireLight.castShadow && (this._fcT = (this._fcT || 0) - dt) <= 0) { this._fcT = 1; this._markFireCasters(); }
    this.terrain.uniforms.uTime.value = t;
    this.grass.update(viewPos, focus);
    this.placeSun(focus);
    // campfire light flicker
    const fl = 0.82 + Math.sin(t * 13.1) * 0.06 + Math.sin(t * 7.3 + 1) * 0.07 + Math.sin(t * 23.7) * 0.04 + (Math.random() - 0.5) * 0.06;
    this.fireLight.intensity = 21 * fl * (this.fires[0]?.intensity ?? 1);
    this.lanternLight.intensity = 3.2 + Math.sin(t * 9) * 0.25;
    this._flames(dt, particles);
    // firewood glints
    for (const w of this.firewood) if (!w.taken) { w.glint.material.opacity = 0.45 + Math.sin(t * 4 + w.pos.x) * 0.35; w.glint.position.y = w.pos.y + 0.45 + Math.sin(t * 2) * 0.05; }
  }

  /** The sun's or moon's shadow follows the focus point (texel-snapped to avoid shimmering). */
  placeSun(focus) {
    const S = this.moon.shadow, ts = 2 * S.camera.right / S.mapSize.x, fx = Math.round(focus.x / ts) * ts, fz = Math.round(focus.z / ts) * ts;
    this.moon.target.position.set(fx, focus.y, fz);
    this.moon.position.set(fx, focus.y, fz).addScaledVector(this.moonDir, this.sunDist || 70);
  }
  /** How far around the focus the realtime shadow reaches (metres), and how far away the light stands. */
  shadowRange(r, dist = 70) {
    const c = this.moon.shadow.camera; c.left = c.bottom = -r; c.right = c.top = r; c.far = dist * 2 + 20; c.updateProjectionMatrix(); this.sunDist = dist;
    this.moon.shadow.normalBias = r > 30 ? 0.05 : 0.04;
  }

  /** Flames, smoke and embers of every fire that is burning. */
  _flames(dt, particles) {
    if (particles) {
      for (const f of this.fires) {
        if (f.intensity <= 0.01) continue;
        f.acc = (f.acc || 0) + dt * (f.kind === 'camp' ? 55 : 40 * f.intensity);
        while (f.acc > 1) {
          f.acc -= 1;
          particles.flame(f.pos, f.kind === 'camp' ? 0.85 : 1.4 * f.intensity, f.kind === 'camp' ? 0.25 : 0.9 * f.scale);
          if (Math.random() < (f.smoky ? 0.4 : 0.12)) particles.smokePuff(_v.copy(f.pos).setY(f.pos.y + (f.kind === 'camp' ? 1.0 : f.smoky ? 0.9 + Math.random() * 1.2 : 2.0)).add(f.smoky ? _v2.set((Math.random() - 0.5) * 1.6, 0, (Math.random() - 0.5) * 1.6) : _v2.set(0, 0, 0)), f.kind === 'camp' ? 0.8 : 1.6, f.smoky ? 0.3 : 0.12, f.smoky ? 0.55 : 0.35);
          if (Math.random() < 0.08) particles.ember(f.pos, f.kind === 'camp' ? 1 : 1.6);
        }
      }
    }
  }

  /** Night (0) to morning (1): sky, sun, ambient, fog, campfire. */
  setDay(k) {
    this.day = k;
    const L = (a, b) => a + (b - a) * k, C = (a, b) => new THREE.Color(a).lerp(new THREE.Color(b), k);
    this.sky.uniforms.uDay.value = k;
    this.hemi.color.copy(C(0x5a6fa8, 0xbcd4f0)); this.hemi.groundColor.copy(C(0x1a1712, 0x4a4030)); this.hemi.intensity = L(0.75, 1.25);
    this.moon.color.copy(C(0xa9bcff, 0xffe9c8)); this.moon.intensity = L(1.25, 3.0);
    this.moonDir.copy(new THREE.Vector3(-0.35, 0.62, -0.7).normalize().lerp(this.sky.uniforms.uSunDir.value, k).normalize());
    this.fog.color.copy(C(0x1a2236, 0xa8bccb)); this.fog.density = L(0.017, 0.0105);
    this.scene.environmentIntensity = L(0.55, 0.9);
    this.porchLight.intensity = L(2.4, 0);
  }

  /** After the camera has moved: level of detail and view-cone culling for the forest and scatters. */
  updateLod(camera) {
    if (this.city) return;
    setViewCone(camera);
    this.forest.update(camera.position);
    for (const s of this.scatters) s.update(camera.position);
  }
  updateSee() { if (this.city) return; this.forest.updateSee(); for (const s of this.scatters) s.updateSee(); }

  /** A charred, still-smouldering version of a material: blackened wood with glowing ember cracks that breathe. */
  charMaterial(src) {
    const m = src.clone();
    m.color = new THREE.Color(0x2a221c); m.roughness = 1; m.metalness = 0;
    if (m.emissive) m.emissive.setHex(0x000000);
    const T = this.charTime;
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uCharT = T;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCharP;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCharP = position;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vCharP; uniform float uCharT;
        float chH(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float chN(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(chH(i), chH(i + vec3(1,0,0)), f.x), mix(chH(i + vec3(0,1,0)), chH(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(chH(i + vec3(0,0,1)), chH(i + vec3(1,0,1)), f.x), mix(chH(i + vec3(0,1,1)), chH(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { vec3 q = vCharP * 14.0; float n = chN(q) * 0.6 + chN(q * 2.3) * 0.4;
          float crack = smoothstep(0.022, 0.0, abs(n - 0.5)) * smoothstep(0.45, 0.65, chN(vCharP * 2.0 + 7.0)); // thin glowing veins, in patches
          float breathe = 0.55 + 0.45 * sin(uCharT * 2.3 + chN(q * 0.5) * 12.0);
          diffuseColor.rgb *= mix(0.45, 1.1, chN(q * 3.1)) * (1.0 - 0.7 * crack); // scaly char: darker and lighter flakes
          totalEmissiveRadiance += vec3(1.0, 0.3, 0.04) * crack * breathe * 1.6; }`);
    };
    m.customProgramCacheKey = () => 'char';
    return m;
  }

  addFire(pos, intensity = 1, scale = 1) {
    const f = { pos: pos.clone(), intensity, scale, kind: 'wild' };
    this.fires.push(f); return f;
  }

  resolveCollision(pos, radius) {
    this.collision.resolve(pos, radius);
    if (this.noValley) return; // Chapter 3's city
    // keep inside the valley
    const r = Math.hypot(pos.x, pos.z + 40);
    if (r > 140) { pos.x *= 140 / r; pos.z = (pos.z + 40) * 140 / r - 40; }
  }
}
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
