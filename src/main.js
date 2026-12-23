import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { gradePass } from './fx/grade.js';
import { Input } from './core/input.js';
import { Audio } from './core/audio.js';
import { Voice } from './core/voice.js';
import { Assets } from './core/assets.js';
import { World } from './world/world.js';
import { Particles } from './fx/particles.js';
import { Character } from './characters/character.js';
import { CAST } from './characters/cast.js';
import { AnimLibrary } from './characters/anim.js';
import { MoveSet } from './characters/motion.js';
import { Omnitrix, makeHoloTexture } from './characters/omnitrix.js';
import { makeHeatblast, lavaUniforms } from './characters/heatblast.js';
import { Pod } from './world/pod.js';
import { CameraRig } from './game/camera.js';
import { Player } from './game/player.js';
import { UI } from './game/ui.js';
import { Director } from './game/director.js';
import { Story } from './game/story.js';
import { Prologue } from './game/prologue.js';
import { setSeeThrough } from './world/seethrough.js';
import { PauseMenu } from './game/pausemenu.js';
import { guard, watchContext } from './core/loadguard.js';

// A new version deployed while the game was open removes the old code chunks; reload once instead of breaking mid-story
window.addEventListener('vite:preloadError', (e) => {
  if (sessionStorage.getItem('ben10.reloaded')) return;
  e.preventDefault(); sessionStorage.setItem('ben10.reloaded', '1'); location.reload();
});
window.addEventListener('load', () => setTimeout(() => sessionStorage.removeItem('ben10.reloaded'), 30000));

// ------------------------------------------------------------------ quality
const params = new URLSearchParams(location.search);
const isMobile = matchMedia('(pointer: coarse)').matches || /iPad|iPhone|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent));
let quality = params.has('q') ? parseFloat(params.get('q')) : (isMobile ? 0.6 : 1);

// Graphics presets, switchable at runtime from the title screen (remembered between visits).
// The adaptive resolution only scales within [floor, pr] so the image never turns to mush.
const PRESETS = {
  performance: { label: 'Performance', pr: 1.0, floor: 0.85, msaa: 0, shadow: 1024, fireShadow: false, grass: 0.45, treeNear: 24, bloom: 0.5, shadowEvery: 2, people: 40 },
  balanced: { label: 'Balanced', pr: 1.5, floor: 1.1, msaa: 2, shadow: 1024, fireShadow: false, grass: 0.75, treeNear: 32, bloom: 0.5, shadowEvery: 2, people: 58 },
  quality: { label: 'Quality', pr: 2.0, floor: 1.25, msaa: 4, shadow: 2048, fireShadow: true, grass: 1, treeNear: 42, bloom: 1, shadowEvery: 1, people: 84 },
};
const PRESET_ORDER = ['performance', 'balanced', 'quality'];
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
let presetName = params.get('gfx') || store.get('ben10.gfx') || (isMobile ? 'balanced' : 'quality');
if (!PRESETS[presetName]) presetName = 'balanced';
// tablets and phones: same look, but shadows refresh every other frame and MSAA stays at 2 (a tile GPU pays per sample)
if (isMobile) { PRESETS.quality.shadowEvery = 2; PRESETS.quality.msaa = 2; PRESETS.quality.bloom = 0.6; PRESETS.quality.people = 64; PRESETS.balanced.people = 48; }
let preset = PRESETS[presetName];
if (guard.lite) for (const p of Object.values(PRESETS)) { p.msaa = 0; p.pr = Math.min(p.pr, 1.25); p.floor = Math.min(p.floor, 0.85); p.shadow = 1024; p.people = Math.min(p.people, 36); }
const basePR = () => Math.min(devicePixelRatio || 1, preset.pr);
let pixelRatio = basePR();
// Retina screens already supersample at 2x, so heavy MSAA on top is wasted work: drop to 2 samples there
const msaaFor = () => (basePR() >= 1.75 ? Math.min(2, preset.msaa) : preset.msaa);
const showFps = params.has('fps') || store.get('ben10.fps') === '1';

// ------------------------------------------------------------------ renderer
const canvas = document.getElementById('game');
// (no depth buffer on the canvas itself: the 3D picture is drawn in the buffers below, the canvas only gets the finished one)
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, depth: false, powerPreference: 'high-performance', stencil: false });
watchContext(canvas);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = isMobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.info.autoReset = false; // the composer renders several passes; count the whole frame
renderer.shadowMap.autoUpdate = false; // updated manually (every frame, or every other frame on mobile presets)
let frameNo = 0;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.08, 1500);
scene.add(camera);

// ------------------------------------------------------------------ post
// Of the two full-screen buffers only one ever holds the 3D scene, so only that one has depth and anti-aliasing (they take
// far more memory than the picture itself: 60 MB on an iPad); the other just passes the picture on.
const rt = new THREE.WebGLRenderTarget(innerWidth * pixelRatio, innerHeight * pixelRatio, { type: THREE.HalfFloatType, depthBuffer: false });
const composer = new EffectComposer(renderer, rt), sceneRT = composer.renderTarget2;
sceneRT.depthBuffer = true; sceneRT.samples = msaaFor();
composer.setPixelRatio(pixelRatio);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.55, 0.65, 1.0);
// bloom is a soft glow: on mobile presets it runs at half resolution (a quarter of the pixels)
const bloomSetSize = bloom.setSize.bind(bloom);
// the glow is a blur, so it never needs more than screen (CSS-pixel) resolution, even on a 2x Retina display
const bloomK = () => (preset.bloom ?? 1) / Math.max(1, pixelRatio);
bloom.setSize = (w, h) => bloomSetSize(Math.max(1, Math.round(w * bloomK())), Math.max(1, Math.round(h * bloomK())));
// a single NaN/Inf pixel (half-float overflow on mobile GPUs) would smear through the bloom mips and blank the screen
bloom.materialHighPassFilter.fragmentShader = bloom.materialHighPassFilter.fragmentShader.replace(
  'vec4 texel = texture2D( tDiffuse, vUv );',
  'vec4 texel = texture2D( tDiffuse, vUv ); texel.rgb = (any(isnan(texel.rgb)) || any(isinf(texel.rgb))) ? vec3(0.0) : min(texel.rgb, vec3(48.0));');
bloom.materialHighPassFilter.needsUpdate = true;
composer.addPass(bloom);
composer.addPass(new OutputPass());
const grade = gradePass();
composer.addPass(grade);

// ------------------------------------------------------------------ systems
const input = new Input(canvas);
input.wantPointerLock = !isMobile;
const audio = new Audio();
const ui = new UI(input);
ui.voice = new Voice(store);
const loadFill = document.getElementById('loadfill');
const loadText = document.getElementById('loadtext');
let fileProg = 0;
const setProgress = (msg) => { if (msg) loadText.textContent = msg; };
const assets = new Assets(renderer, (p) => { fileProg = p; loadFill.style.width = `${Math.round(p * 100)}%`; });

if (input.device === 'touch') { document.body.classList.add('touch'); }

function toggleFullscreen() {
  const el = document.documentElement;
  const fs = document.fullscreenElement || document.webkitFullscreenElement;
  if (fs) (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
  else {
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (req) req.call(el, { navigationUI: 'hide' })?.catch?.(() => {});
    else ui.toast('Add to Home Screen for fullscreen');
    screen.orientation?.lock?.('landscape').catch(() => {});
  }
}
document.getElementById('fsBtn').addEventListener('click', toggleFullscreen);
document.getElementById('fsBtnTitle').addEventListener('click', toggleFullscreen);

let game = null;

async function load() {
  setProgress('Loading the summer road trip…');
  const audioP = audio.init().catch((e) => console.warn(e));
  const world = new World(scene, renderer, assets, quality);
  await world.build(setProgress);
  world.forestSet = new Set(scene.children); // what Chapter 3's city hides
  setProgress('Waking up Ben, Gwen and Grandpa Max…');
  const [benV, gwenV, maxV, hbV, animLib, moves] = await Promise.all([
    assets.vrm(CAST.ben.file), assets.vrm(CAST.gwen.file), assets.vrm(CAST.max.file), assets.vrm('heatblast.vrm'), AnimLibrary.load().then(async (l) => { await l.loadPack('acting').catch((e) => console.warn('acting', e)); return l; }),
    Promise.all([CAST.ben, CAST.gwen, CAST.max].map((d) => MoveSet.load(d.motion))),
  ]);
  Character.lib = animLib;
  Character.groundAt = (x, z, y) => Math.max(world.terrain.heightAt(x, z, y), world.collision.groundAt(x, z, y)); // where their feet can stand
  const ben = new Character(benV, CAST.ben.cfg);
  ben.vrm.scene.traverse((o) => { if (o.isMesh && o.name.startsWith('Omnitrix')) { ben.builtinWatch = o; o.visible = false; } });
  const gwen = new Character(gwenV, CAST.gwen.cfg);
  const max = new Character(maxV, CAST.max.cfg);
  [ben, gwen, max].forEach((c, i) => c.useMotion(moves[i], [CAST.ben, CAST.gwen, CAST.max][i].move));
  ui.cast = () => [ben, gwen, max]; // who listens when somebody speaks
  const heatblast = makeHeatblast(hbV);
  fixFaces(gwen, max);
  for (const c of [ben, gwen, max, heatblast]) scene.add(c.root);
  heatblast.root.visible = false;

  const particles = new Particles(scene);
  const pod = new Pod();
  const omnitrix = new Omnitrix();
  const rig = new CameraRig(camera, world.terrain);
  rig.blockers = world.cameraBlockers;
  // Max and Gwen count as things the camera must not stand behind (unless they're right beside the hero)
  const folk = []; rig.folk = (t, d) => { folk.length = 0; for (const c of [game.max, game.gwen]) { if (!c?.root.visible || !c.root.parent || c === player.char) continue; const p = c.root.position, q = (p.x - t.x) ** 2 + (p.z - t.z) ** 2; if (q > 1.2 && q < (d + 1) ** 2) folk.push({ x: p.x, y: p.y, z: p.z, h: 1.95, r: c === game.max ? .85 : .5 }); } return folk; };
  const player = new Player({ ben, heatblast }, world, particles, audio);
  world.scene = scene;
  const director = new Director(rig, ui, input);
  game = { scene, camera, renderer, world, particles, pod, omnitrix, rig, player, director, ui, input, audio, assets, ben, gwen, max, heatblast };
  game.pauseMenu = new PauseMenu(game, { store, gfx: () => preset.label, nextGfx: () => applyPreset(PRESET_ORDER[(PRESET_ORDER.indexOf(presetName) + 1) % PRESET_ORDER.length]) });
  try { game.holoTex = { heatblast: makeHoloTexture(renderer, heatblast.root) }; } catch (e) { console.warn('holo', e); }
  // swap the rendered scene (the prologue's orbit), keeping the post chain
  game.setScene = (sc, { near = 0.08, far = 1500 } = {}) => {
    renderPass.scene = sc || scene; camera.near = near; camera.far = far; camera.updateProjectionMatrix();
  };
  // compile every material in the scene, including hidden objects (far LOD levels, culled tree buckets,
  // props shown later), so nothing has to compile mid-cutscene: on iPad that stalled for a second or more
  game.compileAll = (sc = scene) => {
    const hidden = [];
    sc.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    renderer.compile(sc, camera);
    // upload every texture now too: three.js uploads a texture the first time something using it is drawn, and on
    // iPad a batch of big textures coming into view (e.g. the camera descending onto the camp) stalls a frame
    const seen = new Set();
    sc.traverse((o) => {
      if (!o.material) return;
      for (const m of [].concat(o.material)) {
        for (const k in m) { const v = m[k]; if (v && v.isTexture && !seen.has(v)) { seen.add(v); renderer.initTexture(v); } }
        if (m.uniforms) for (const k in m.uniforms) { const v = m.uniforms[k]?.value; if (v && v.isTexture && !seen.has(v)) { seen.add(v); renderer.initTexture(v); } }
      }
    });
    for (const o of hidden) o.visible = false;
  };
  applyPreset(presetName);
  game.story = new Story(game);
  // test hook: play the Vilgax ship cutscene on its own
  game.updaters = new Set();
  game.extra = []; // characters spawned by tests / one-off scenes, updated every frame
  game.spawnStinkfly = async () => { const m = await import('./characters/stinkfly.js'); const c = await m.loadStinkfly(assets); scene.add(c.root); game.extra.push(c); return c; };
  game.spawnTRex = async (o) => { const m = await import('./characters/trex.js'); const c = await m.loadTRex(assets, o); scene.add(c.root); game.extra.push(c); return c; };
  game.spawnCreature = async (kind) => { const m = await import('./characters/creatures.js'); const c = kind === 'bird' ? await m.loadBird(assets) : await m.loadFrog(assets); scene.add(c.root); game.extra.push(c); return c; };
  game.spawnAlien = async (name) => { const m = await import('./characters/aliens.js'); const c = await m.loadAlien(assets, name); scene.add(c.root); game.extra.push(c); return c; };
  game.debugCh2c = async (part) => { const m = await import('./game/chapter2c.js'); game.story.state = 'ch2b'; game.world.setDay(1); const fx = { debris: new (await import('./game/chapter2b.js')).Debris(game.world.scene, game.world.terrain) }; game.updaters.add((dt) => fx.debris.update(dt)); game.story._fx = fx; await m.preload(game); if (part === 'bullies') { await (await import('./game/chapter2b.js')).loadAliens(game); game.player.setForm('xlr8'); game.story.omniTime = 120; await m.bullies(game.story, fx); } else if (part === 'hero') await m.heroChoice(game.story, []); else await m.chapter2c(game.story); };
  game.debugCh2b = async (from) => { const m = await import('./game/chapter2b.js'); game.story.state = 'chapter2'; await m.chapter2b(game.story, from); };
  game.debugCity = async (at = 'street') => { const m = await import('./world/city.js'); game.hold = true; const c = await m.loadCity(game); c.enter(); game.hold = false; game.city = c; game.story.state = 'free'; const p = at === 'museum' ? [m.MUSEUM_IN.x, m.MUSEUM_IN.z - 10, 0] : at === 'fire' ? [c.spots.fire.front - 8, c.spots.fire.z, -Math.PI / 2 * -1] : [0, m.CITY_Z - 120, 0]; game.player.placeAt(p[0], p[1], p[2]); game.titleCam = false; game.rig.mode = 'follow'; game.rig.snapBehind(p[2]); return c; };
  game.debugCh3 = async (part) => { if (!game.omnitrix.group.parent) game.omnitrix.attachTo(game.ben); const m = await import('./game/chapter3.js'); game.story.state = 'ch3'; await m.chapter3(game.story, part); };
  game.debugVilgax = async () => { const m = await import('./game/vilgaxship.js'); await m.vilgaxCutscene(game.story, new m.VilgaxShip(game).build()); };
  if (!params.has('noprologue')) {
    setProgress('Charting a course through orbit…');
    game.prologue = new Prologue(game);
    await game.prologue.build();
  }
  await audioP;
  // warm up shaders
  setProgress('Compiling shaders…');
  scene.add(pod.group);
  game.compileAll();
  scene.remove(pod.group);
  if (game.prologue) { camera.far = 200000; renderer.compile(game.prologue.space.scene, camera); camera.far = 1500; }
  loadFill.style.width = '100%';
  setProgress(guard.stopped ? `Last time the city stopped loading at “${guard.stopped.replace(/…$/, '')}”. This time it loads lighter.` : 'Ready.');
  for (const id of ['roamBtn', 'ch3Btn']) document.getElementById(id).disabled = false;
  const btn = document.getElementById('startBtn'); btn.disabled = false; btn.focus();
  document.getElementById('title').classList.add('ready');
  document.getElementById('fade').style.opacity = 0;
  // idle title view: moonlit forest (the camp stays out of shot)
  game.titleCam = true;
  game.story.placeNPCs();
  player.placeAt(world.rv.position.x - 2.2, world.rv.position.z + 3.6, Math.PI * 0.85);
}

async function start(mode) {
  if (!game || game.started) return;
  game.started = true;
  audio.unlock(); ui.voice.unlock();
  if (isMobile) toggleFullscreen();
  document.getElementById('title').classList.add('hidden');
  const fd = document.getElementById('fade'); fd.style.transition = 'none'; fd.style.opacity = 1;
  game.titleCam = false;
  if (mode === 'roam') import('./game/freeroam.js').then((m) => m.freeRoam(game.story)).catch((e) => console.error(e));
  else if (mode === 'ch3') { if (!game.omnitrix.group.parent) game.omnitrix.attachTo(game.ben); ui.showHUD(true); import('./game/chapter3.js').then((m) => m.chapter3(game.story)).then(() => game.story.afterChapter3()).catch((e) => console.error(e)); }
  else game.story.start().catch((e) => console.error(e));
}
document.getElementById('startBtn').addEventListener('click', () => start());
document.getElementById('roamBtn').addEventListener('click', () => start('roam'));
document.getElementById('ch3Btn').addEventListener('click', () => start('ch3'));
window.addEventListener('keydown', (e) => { if ((e.code === 'Enter' || e.code === 'Space') && game && !game.started && !/^(roamBtn|ch3Btn|gfxBtn|voiceBtn|fpsBtn|fsBtnTitle)$/.test(document.activeElement?.id) && !document.getElementById('startBtn').disabled) start(); });

// ------------------------------------------------------------------ loop
const clock = new THREE.Clock();
const DT_MAX = params.has('dtmax') ? parseFloat(params.get('dtmax')) : 1 / 20;
let t = 0, fpsAvg = 60, lowTime = 0, tScale = 1;
const _clearLook = new THREE.Vector3(), _aimP = new THREE.Vector3();
const reticle = document.getElementById('reticle');
const focus = new THREE.Vector3();

// Touch devices that can't hold 60 fps lock to a steady 30: an even 33 ms cadence looks smooth, while a rate that
// hovers in between (alternating 16 ms and 33 ms frames) reads as stutter, especially when running.
let lock30 = false, lockT = 0, lastFrameTs = 0;
function frame(ts = 0) {
  requestAnimationFrame(frame);
  const cpu0 = performance.now();
  if (lock30 && ts - lastFrameTs < 30) return;
  lastFrameTs = ts;
  renderer.info.reset();
  // resize at the start of a frame, right before rendering: resizing the canvas clears it, and doing it
  // after the frame was drawn showed a black frame (the start-up / cutscene flicker)
  if (sizeDirty) { sizeDirty = false; applySize(); }
  else if (scaleDirty) { scaleDirty = false; applyRenderScale(); }
  if (++frameNo % (lock30 ? 1 : preset.shadowEvery || 1) === 0) renderer.shadowMap.needsUpdate = true; // locked: every frame costs the same
  // the campfire's six-sided shadow redraws every other frame (only people moving near the fire change it)
  if (game) { const fs = game.world.fireLight.shadow; fs.autoUpdate = false; if ((frameNo & 1) === 0) fs.needsUpdate = true; }
  // test hooks: game.paused freezes time; game.step advances exactly one fixed step while paused (frame-by-frame capture)
  let dt = Math.min(clock.getDelta(), DT_MAX);
  if (game?.paused) { dt = game.step || 0; game.step = 0; }
  if (game?.timeScale !== undefined) dt *= (tScale += ((game.menu ? game.timeScale : 1) - tScale) * 0.3); // the form wheel slows the world down
  if (game?.hitStop > 0) { game.hitStop -= dt; dt *= 0.06; } // a blow landing: a few frames of near-freeze
  t += dt;
  input.update(dt);
  if (!game) { renderer.render(scene, camera); return; }
  if (game.hold) return; // something big is loading behind a black screen: leave the processor to it
  const { world, particles, player, rig, director, ui, story, gwen, max, omnitrix, pod } = game;

  // gamepad "start" on the title screen
  if (!game.started && (input.pressed('jump') || input.pressed('advance')) && input.device === 'pad') start();

  game.pauseMenu?.update();
  director.update(dt);
  game.prologue?.update(dt);
  game.offWorld?.update(dt, camera); // a scene away from the forest (Vilgax's ship)
  const inSpace = game.prologue?.active === 'space' || !!game.offWorld;
  if (game.started) story.update(dt);
  const menu = game.menu || game.inputBlock > 0; if (game.inputBlock > 0) game.inputBlock--; // choosing on the wheel: the click isn't an attack
  player.controls = !director.active && !player.rooted && !menu; // rooted: busy on the spot (e.g. drawing in fire)
  player.update(dt, director.active || menu ? null : input, rig, t);

  for (const c of [gwen, max]) c.update(dt, camera);
  if (game.extra) for (const c of game.extra) c.update(dt, camera);
  for (const f of game.updaters) f(dt); // effects that outlive the scene that made them (debris, …)
  player.char.update(dt, camera);
  omnitrix.update(dt, camera);
  pod.update(dt, t, particles);
  lavaUniforms.uTime.value = t;

  focus.copy(game.focusOverride || player.pos);
  // trees/rocks between the camera and its subject dissolve (GPU dither): in cutscenes, what the shot frames;
  // in play, Ben (set again after the camera has moved this frame, below)
  const seeOn = !game.titleCam && !inSpace && !world.city;
  if (!inSpace) world.update(dt, t, camera.position, focus, particles);
  // ambience: crickets at night / birds in the morning, the crackle of the campfire when you're near it
  if (game.started && audio.ready) {
    if (!game.ambOn) { game.ambOn = true; audio.loop('crickets', 0); audio.loop('campfire', 0); audio.loop('birds', 0); }
    const fire = world.fires[0] || { pos: camera.position, intensity: 0 }, dF = camera.position.distanceTo(fire.pos), day = world.day || 0;
    const wild = !inSpace && !world.city; // the city brings its own sounds
    audio.setLoopVolume('crickets', wild ? 0.55 * (1 - day) : 0, 1.5);
    audio.setLoopVolume('birds', wild ? 0.6 * day : world.city?.birds || 0, 1.5);
    audio.setLoopVolume('campfire', !wild ? 0 : Math.min(1, fire.intensity) * 0.9 * Math.max(0, 1 - dF / 16) ** 1.5, 0.4);
  }
  particles.update(dt, t);

  if (game.titleCam) {
    // on the forest trail at night, looking away from the camp (no spoilers), drifting slowly towards the moon
    rig.mode = 'cinematic';
    const u = 0.5 + 0.5 * Math.sin(t * 0.025 - 1.57), px = -6 - 4 * u, pz = -12 - 8 * u, th = world.terrain.heightAt(px, pz);
    const dx = -0.447 + 0.06 * Math.sin(t * 0.04), dz = -0.894;
    rig.cine.pos.set(px, th + 2.4 + Math.sin(t * 0.7) * 0.02, pz);
    rig.cine.look.set(px + dx * 20, th + 6.0, pz + dz * 20); rig.cine.fov = 55;
    rig.update(dt, null, player.pos);
  } else {
    if (!director.active) { rig.targetDist = player.spec.dist ?? 3.6; rig.side = player.spec.side ?? 0.45; }
    rig.update(dt, director.active || menu ? null : input, player.pos, player.spec.cam + (player.swim ? 0.34 : 0), player.char.speed > 0.5, player.yaw);
  }
  if (!inSpace && world.city) world.city.frame(dt, t, camera, player, rig);
  if (!inSpace) world.updateLod(camera); // after the camera moved: no frame drawn with last frame's culling
  if (!seeOn) setSeeThrough(false);
  else if (rig.mode === 'cinematic') setSeeThrough(true, camera.position, rig.cine.look, rig.cine.clear || 0);
  else setSeeThrough(true, camera.position, _clearLook.copy(player.pos).setY(player.pos.y + player.spec.cam * 0.72));
  if (!inSpace) world.updateSee();
  ui.update(camera, player.pos);
  // Heatblast's aiming reticle (keyboard/pad: screen centre; on touch screens the tap itself aims)
  const aiming = !!player.spec.aims && player.controls && !director.active;
  const showRet = aiming && input.device !== 'touch';
  if (showRet !== game.reticleOn) { game.reticleOn = showRet; reticle.classList.toggle('hidden', !showRet); }
  if (aiming && (frameNo & 3) === 0) { player.aimPoint(rig, null, _aimP); reticle.classList.toggle('lock', !!player.aimTarget); }
  grade.uniforms.uTime.value = t % 100;
  grade.uniforms.uWarm.value = world.sky.uniforms.uFireGlow.value * 0.25;
  renderer.toneMappingExposure = (world.city && world.city.place === 'street' && world.city.exposure) || 1.05;
  grade.uniforms.uClear.value = game.look?.clear ?? 0; grade.uniforms.uVignette.value = game.look?.vignette ?? 0.32;

  if (game.noDraw) { cpuAvg = cpuAvg * 0.95 + (performance.now() - cpu0) * 0.05; game.cpuMs = cpuAvg; return; } // test hook: let the game run on without drawing
  composer.render(dt);
  cpuAvg = cpuAvg * 0.95 + (performance.now() - cpu0) * 0.05;

  // adaptive resolution, bounded by the preset so it can't fall to a blurry mess
  const rawDt = Math.max(clock.elapsedTime - lastT, 1e-3); lastT = clock.elapsedTime;
  fpsAvg = fpsAvg * 0.95 + (1 / rawDt) * 0.05;
  const floor = Math.min(basePR(), preset.floor);
  // only the internal buffers change size (the canvas never resizes, so no blank frames); steps are rare and
  // going back up needs a long stretch of headroom so it can't bounce between two sizes
  if (!lock30 && isMobile && fpsAvg < 52 && fpsAvg > 20 && !game?.titleCam) { lockT += rawDt; if (lockT > 3) { lock30 = true; lowTime = 0; } } else lockT = 0;
  if (fpsAvg < (lock30 ? 27 : isMobile ? 40 : 50) && pixelRatio > floor + 0.01) { lowTime += rawDt; if (lowTime > 4) { pixelRatio = Math.max(floor, pixelRatio - 0.15); scaleDirty = true; lowTime = 0; downs++; } }
  else if (!lock30 && fpsAvg > 57 && pixelRatio < basePR() - 0.01 && downs < 3) { highTime += rawDt; if (highTime > 12) { pixelRatio = Math.min(basePR(), pixelRatio + 0.15); scaleDirty = true; highTime = 0; } }
  else { lowTime = 0; highTime = 0; }
  if (fpsEl && (fpsTick += rawDt) > 0.5) {
    fpsTick = 0;
    const info = renderer.info.render;
    fpsEl.textContent = `${fpsAvg.toFixed(0)} fps${lock30 ? ' (locked 30)' : ''} · ${preset.label} · ${(pixelRatio).toFixed(2)}x · ${info.calls} draws · ${(info.triangles / 1e6).toFixed(1)}M tris · cpu ${cpuAvg.toFixed(1)} ms`;
  }
}

// ------------------------------------------------------------------ graphics presets
let cpuAvg = 0, lastT = 0, highTime = 0, fpsTick = 0, sizeDirty = false, scaleDirty = false, downs = 0;
const fpsEl = showFps ? Object.assign(document.body.appendChild(document.createElement('div')), { id: 'fpsMeter' }) : null;
function applyPreset(name) {
  presetName = name; preset = PRESETS[name]; store.set('ben10.gfx', name);
  pixelRatio = basePR();
  if (sceneRT.samples !== msaaFor()) { sceneRT.samples = msaaFor(); sceneRT.dispose(); }
  applySize();
  gfxBtn.textContent = `Graphics: ${preset.label}`;
  if (!game) return;
  const w = game.world; game.gfx = preset;
  w.fireLight.castShadow = preset.fireShadow;
  if (w.moon.shadow.mapSize.x !== preset.shadow) {
    w.moon.shadow.mapSize.set(preset.shadow, preset.shadow);
    w.moon.shadow.map?.dispose(); w.moon.shadow.map = null;
  }
  w.grass.setDensity(preset.grass);
  w.forest.nearDist = preset.treeNear; w.forest.update(camera.position, true);
}
const gfxBtn = document.getElementById('gfxBtn');
gfxBtn.textContent = `Graphics: ${preset.label}`;
const voiceBtn = document.getElementById('voiceBtn');
const voiceLabel = () => { voiceBtn.textContent = ui.voice.synth ? `Voices: ${ui.voice.enabled ? 'On' : 'Off'}` : 'Voices: unavailable'; };
voiceLabel();
voiceBtn.addEventListener('click', () => { ui.voice.setEnabled(!ui.voice.enabled); voiceLabel(); if (ui.voice.enabled) ui.voice.speak('Ben', 'Okay, this is gonna be awesome!'); });
const fpsBtn = document.getElementById('fpsBtn');
fpsBtn.textContent = `FPS meter: ${showFps ? 'On' : 'Off'}`;
fpsBtn.addEventListener('click', () => { store.set('ben10.fps', showFps ? '0' : '1'); fpsBtn.textContent = `FPS meter: ${showFps ? 'Off' : 'On'} (after reload)`; });
gfxBtn.addEventListener('click', () => applyPreset(PRESET_ORDER[(PRESET_ORDER.indexOf(presetName) + 1) % PRESET_ORDER.length]));

function applySize() {
  renderer.setPixelRatio(basePR());
  renderer.setSize(innerWidth, innerHeight);
  applyRenderScale();
}
function applyRenderScale() {
  composer.setPixelRatio(pixelRatio);
  composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  grade.uniforms.uRes.value.set(innerWidth, innerHeight);
  camera.userData.pr = pixelRatio;
  game?.particles.setScale(innerHeight * pixelRatio * 0.5 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), innerHeight * pixelRatio * 0.32);
}
window.addEventListener('resize', () => { sizeDirty = true; });
document.addEventListener('visibilitychange', () => { if (document.hidden) audio.ctx?.suspend(); else if (game?.started) audio.ctx?.resume(); });

load().then(() => applySize()).catch((e) => { console.error(e); loadText.textContent = 'Failed to load: ' + e.message; });
frame();
window.__game = () => game;
window.__THREE = THREE; // for automated scene checks

/** Small fixes to the source models' faces: Gwen's brows lost their (black) texture. Max keeps his original drawn mouth line. */
function fixFaces(gwen, max) {
  gwen.vrm.scene.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) if (m.name?.startsWith('black') && !m.map) {
      m.color?.setRGB(0.055, 0.04, 0.035); m.shadeColorFactor?.setRGB(0.03, 0.02, 0.02); m.needsUpdate = true;
    }
  });
}
