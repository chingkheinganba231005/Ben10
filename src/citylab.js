// Development page: the city on its own (no characters or story), for looking at it quickly from anywhere.
// citylab.html?cam=x,y,z,tx,ty,tz  — keys: WASD + arrows to fly, shift = fast. window.lab for scripts.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { gradePass } from './fx/grade.js';
import { Sky } from './world/sky.js';
import { CityMap } from './world/city/citymap.js';
import { CITY_Z } from './world/city/plan.js';
import { CollisionWorld } from './world/collide.js';

const P = new URLSearchParams(location.search), canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
renderer.setPixelRatio(+P.get('pr') || 1); renderer.setSize(innerWidth, innerHeight); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.info.autoReset = false;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.12, 3200);
const sky = new Sky(); scene.add(sky.mesh); sky.uniforms.uDay.value = 1;
const sun = new THREE.DirectionalLight(0xffe9c8, 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 260 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05; scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xbcd4f0, 0x4a4030, 1.25); scene.add(hemi);
const map = new CityMap({ scene, renderer, quality: +P.get('q') || 1, sky, sun, hemi });
const t0 = performance.now(); await map.build((m) => { document.getElementById('i').textContent = m; });
const setTime = (n) => { const T = map.times[n]; map.enter(n); sun.color.setRGB(...T.sunCol); sun.intensity = T.sunI; hemi.color.setRGB(...T.sky); hemi.groundColor.setRGB(...T.ground); hemi.intensity = T.hemi; }; setTime(P.get('time') || 'day'); scene.fog = map.fog; document.getElementById('i').textContent = ''; const buildMs = Math.round(performance.now() - t0);
const c = (P.get('cam') || '0,1.7,-140,0,4,-60').split(',').map(Number), tgt = new THREE.Vector3(c[3], c[4], c[5]); tgt.z += CITY_Z; cam.position.set(c[0], c[1], c[2] + CITY_Z); cam.lookAt(tgt); // city coordinates
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, cam)); composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.55, 0.65, 1.0)); composer.addPass(new OutputPass()); const grade = gradePass(); grade.uniforms.uClear.value = 1; grade.uniforms.uVignette.value = 0.2; composer.addPass(grade);
const keys = {}; addEventListener('keydown', (e) => (keys[e.code] = 1)); addEventListener('keyup', (e) => (keys[e.code] = 0));
const clock = new THREE.Clock(), focus = new THREE.Vector3(), f = new THREE.Vector3(); let t = 0, auto = !P.has('still');
function render(dt = 0) {
  t += dt; cam.getWorldDirection(f); const v = (keys.ShiftLeft ? 60 : 12) * dt; if (keys.KeyW) cam.position.addScaledVector(f, v); if (keys.KeyS) cam.position.addScaledVector(f, -v); if (keys.KeyA) cam.translateX(-v); if (keys.KeyD) cam.translateX(v);
  if (keys.ArrowLeft) cam.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), dt); if (keys.ArrowRight) cam.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), -dt);
  focus.copy(cam.position).addScaledVector(f, 14).setY(0); map.update(dt, t, cam, focus); sky.update(t, cam.position);
  sun.target.position.copy(focus); sun.position.copy(focus).addScaledVector(sky.uniforms.uSunDir.value, 120); renderer.info.reset(); composer.render();
}
const collision = new CollisionWorld(map.colliders), who = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), speed: 0, form: 'ben', r: .32, on: false };
window.lab = { CITY_Z, setTime, collision, who, async physics() { collision.moving = (x, z, r) => map.carBoxes(x, z, r); const p = await map.startPhysics(collision); collision.gives = (c) => p.gives(c); this.phys = p; return p; },
  /** Let the city live for a while around (x, z). */ run(sec, x, z, dt = 1 / 60) { const f = new THREE.Vector3(x, 0, z + CITY_Z); if (!who.on) who.pos.copy(f); let ms = 0, n = 0; for (let i = 0; i < sec / dt; i++) { if (who.on) { who.pos.addScaledVector(who.vel, dt); f.copy(who.pos); } map.update(dt, t += dt, cam, f); const O = map.traffic.obstacles; O.length = 0; const a = performance.now(); this.phys?.update(dt, who); ms += performance.now() - a; n++; O.push(...(this.phys?.obstacles || [])); } return +(ms / n).toFixed(2); }, sim(sec, x, z, dt = 1 / 15) { const f = new THREE.Vector3(x, 0, z); for (let i = 0; i < sec / dt; i++) map.traffic.update(dt, f, f); }, THREE, scene, cam, map, renderer, render, sky, sun, buildMs,
  look(x, y, z, a, b, d, fov = 55) { cam.fov = fov; cam.updateProjectionMatrix(); cam.position.set(x, y, z + CITY_Z); cam.lookAt(a, b, d + CITY_Z); render(0.016); render(0.016); const i = renderer.info; return { calls: i.render.calls, tris: i.render.triangles, tex: i.memory.textures, geo: i.memory.geometries }; } };
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); });
if (auto) (function loop() { requestAnimationFrame(loop); render(Math.min(0.05, clock.getDelta())); document.getElementById('i').textContent = `${renderer.info.render.calls} draws  ${(renderer.info.render.triangles / 1e3) | 0}k tris  ${cam.position.toArray().map((v) => v.toFixed(1))}`; })();
else render(0.016);
window.labReady = true;
