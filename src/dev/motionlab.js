// Motion lab (motionlab.html, development only): drives a character with the game's own player controller on a flat
// floor, following a script of stick input, and lays the result out as film strips plus numbers (src/dev/motioncheck.js).
//   lab.strip({ who, script, secs, every, views }) -> draws a sheet on the page's canvas, returns the measurements
import * as THREE from 'three';
import { Assets } from '../core/assets.js';
import { AnimLibrary } from '../characters/anim.js';
import { Character } from '../characters/character.js';
import { CAST } from '../characters/cast.js';
import { ALIENS, loadAlien } from '../characters/aliens.js';
import { Player } from '../game/player.js';
import { MotionCheck } from './motioncheck.js';
import { MoveSet } from '../characters/motion.js';

const log = (s) => { document.getElementById('log').textContent = s; };
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.setPixelRatio(1); renderer.autoClear = false;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x26303c);
scene.add(new THREE.HemisphereLight(0xe6eeff, 0x4a4032, 1.9));
const sun = new THREE.DirectionalLight(0xfff2e0, 2.3); sun.position.set(2, 5, 3); scene.add(sun, sun.target);
const grid = new THREE.GridHelper(60, 120, 0x5b6c80, 0x3c4855); grid.position.y = 0.001; scene.add(grid);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ color: 0x303a46 })); floor.rotation.x = -Math.PI / 2; scene.add(floor);

const nop = () => {}, silent = new Proxy({}, { get: () => nop });
const light = () => new THREE.PointLight(0xffffff, 0);
const world = { scene, terrain: { heightAt: () => 0, splatAt: () => ({ dirt: 0, surface: 'stone' }), scorch: nop }, collision: { groundAt: () => 0, hit: () => false }, resolveCollision: nop, fxLight: light(), fxLight2: light(), burnTargets: [] };
const rig = { yaw: Math.PI, pitch: 0, camera: new THREE.PerspectiveCamera(), forward(o) { return o.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }, right(o) { return o.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)); }, shake: nop };

let assets, lib, FORMS;
const chars = {};
async function get(who, over) {
  const key = who + JSON.stringify(over || {});
  if (chars[key]) return chars[key];
  let c;
  if (ALIENS[who]) c = await loadAlien(assets, who);
  else if (who === 'heatblast') c = (await import('../characters/heatblast.js')).makeHeatblast(await assets.vrm('heatblast.vrm'));
  else { const d = CAST[who], { motion = d.motion, move, ...o } = over || {}; c = new Character(await assets.vrm(o.file || d.file), { ...d.cfg, ...o }); if (motion) c.useMotion(await MoveSet.load(motion), { ...(d.move || {}), ...(move || {}) }); }
  c.vrm.scene.traverse((o) => { if (o.isMesh) o.frustumCulled = false; if (o.isMesh && o.name.startsWith('Omnitrix')) o.visible = false; });
  c.root.visible = false; scene.add(c.root); return (chars[key] = c);
}

/** script: [[time, { x, y, sprint, jump, pose, action, talk, look }], …] — each entry holds until the next one. */
function inputAt(script, t, last) {
  let cur = {}; for (const [at, v] of script) if (t >= at - 1e-6) cur = v;
  const fresh = cur !== last.cur; last.cur = cur;
  return { cur, fresh, input: { move: { x: cur.x || 0, y: cur.y || 0 }, device: 'keyboard', held: (k) => (k === 'sprint' ? !!cur.sprint : k === 'jump' ? !!cur.jump : false), pressed: (k) => (k === 'jump' ? !!cur.jump && fresh : false) } };
}

const VIEWS = { side: [1, 0.02, 0], left: [-1, 0.02, 0], front: [0, 0.02, 1], back: [0, 0.02, -1], quarter: [0.72, 0.28, 0.72], top: [0, 1, 0.001] };
async function strip({ who = 'ben', cfg = null, script = [[0, {}]], secs = 4, every = 0.2, views = ['side', 'front'], w = 150, h = 230, cols = 16, dt = 1 / 60, warm = 1.2, from = 0, follow = true, tall = 1.12, seed = 1, form = 'ben', draw = true, fixed = null, clips = [], setup = null, trace = null } = {}) {
  const TR = []; let s = seed; const R = Math.random; Math.random = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; // the same "random" every run
  try {
    if (clips.length) await lib.need(...clips);
    const c = await get(who, cfg); for (const o of Object.values(chars)) o.root.visible = o === c;
    await c.ready; // (motion data still on its way)
    const p = new Player({ ben: c }, world, silent, silent); p.formName = 'ben'; Object.defineProperty(p, 'spec', { get: () => FORMS[form] });
    p.placeAt(0, 0, 0); c.setPose(null); c.poseW = 0; c.prevPoseW = 0; c.action = null; c.speed = 0; c.animSpeed = 0; c.root.rotation.y = 0; c.talking = 0; c.lookAt(null); c.reset?.(); c.acting?.reset(); c.fidget = null; c.fidgetW = 0; c.idleTime = 0; c.fidgetsOn = false; c.mover?.reset(); c.feet?.reset(); c._g = null;
    if (setup) await new Function('c', 'p', 'THREE', 'lab', setup)(c, p, THREE, lab);
    const last = {}, H = c.cfg.height, chk = new MotionCheck(c);
    for (let t = 0; t < warm; t += dt) { p.update(dt, inputAt([[0, {}]], 0, {}).input, rig, t); c.update(dt, rig.camera); }
    const shots = Math.floor((secs - from) / every + 1e-6), rows = Math.ceil(shots / cols) * views.length;
    if (draw) { renderer.setSize(Math.min(cols, shots) * w, rows * h); renderer.setScissorTest(true); renderer.clear(); }
    const cam = new THREE.OrthographicCamera(); const hh = H * tall / 2, ww = hh * w / h; cam.left = -ww; cam.right = ww; cam.top = hh; cam.bottom = -hh; cam.near = -20; cam.far = 40; cam.updateProjectionMatrix();
    let n = 0, next = from;
    for (let t = 0; t < secs - 1e-6; t += dt) {
      const { cur, fresh, input } = inputAt(script, t, last);
      if (fresh) { if ('pose' in cur) c.setPose(cur.pose); if (cur.action) c.playAction(cur.action, cur.dur); if ('talk' in cur) c.say(!!cur.talk, typeof cur.talk === 'string' ? cur.talk : undefined); if (cur.nod) c.acting?.nod(cur.nod); if ('expr' in cur) c.setExpression(cur.expr); if ('look' in cur) c.lookAt(cur.look ? new THREE.Vector3(...cur.look) : null); if (cur.js) new Function('c', 'p', 'THREE', cur.js)(c, p, THREE); }
      p.controls = cur.controls !== false; p.update(dt, input, rig, t); c.update(dt, rig.camera); scene.updateMatrixWorld(true);
      chk.frame(dt, t, p);
      if (trace && t >= trace[0] && t < trace[1] && c.feet) { const F = c.feet, M = c.mover, y = c.root.rotation.y, fw = [Math.sin(y), Math.cos(y)], q = c.root.position, L = F.leg * c.scale; TR.push([+t.toFixed(3), M.set.takes[M.set.take[Math.floor(M.f)]].name + (M.mirror ? '*' : ''), +M.f.toFixed(1), M.jumps, +M.rate.toFixed(2), +M.stride.toFixed(2), +M.ex.toFixed(3), +(c.bones.hips.position.y * c.scale / M.hipH).toFixed(3), +(F.drop / F.leg).toFixed(3), ...F.side.flatMap((f, k) => [f.on ? 1 : 0, +M.until[k].toFixed(2), +M.ahead[k].toFixed(2), +(((f.W.x - q.x) * fw[0] + (f.W.z - q.z) * fw[1]) / L).toFixed(2), +((f.off.x * fw[0] + f.off.z * fw[1]) / L).toFixed(2), +((f.W.y - q.y) / L).toFixed(2), (() => { const a = f.d1.clone().applyQuaternion(f.qu), b = f.d2.clone().applyQuaternion(f.ql), m = F.m0; return `${Math.round(Math.atan2(a.z * m, -a.y) * 57.3)}/${Math.round(a.angleTo(b) * 57.3)}/${(f.A.distanceTo(f.hj) / (f.l1 + f.l2)).toFixed(3)}`; })()])]); }
      if (draw && t >= next - 1e-6 && n < shots) {
        next += every; const col = n % cols, row = Math.floor(n / cols) * views.length;
        const q = c.root.position, yaw = follow ? p.yaw : 0;
        views.forEach((v, k) => {
          const d = new THREE.Vector3(...VIEWS[v]).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
          const at = fixed ? new THREE.Vector3(...fixed) : new THREE.Vector3(q.x, H * (tall / 2 - 0.04) + q.y * 0, q.z); cam.position.copy(at).addScaledVector(d, 5); cam.up.set(0, 1, 0); if (v === 'top') cam.up.set(Math.sin(yaw), 0, Math.cos(yaw)); cam.lookAt(at); cam.updateMatrixWorld(true);
          sun.position.copy(at).add(new THREE.Vector3(1.5, 4, 3).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw)); sun.target.position.copy(at);
          const y = (rows - 1 - (row + k)) * h; renderer.setViewport(col * w, y, w, h); renderer.setScissor(col * w, y, w - 1, h - 1); renderer.render(scene, cam);
        });
        n++;
      }
    }
    const r = chk.report(); r.frames = n; if (trace) { r.trace = TR; r.legs = c.feet.side.map((f) => ({ hip: f.hip.toArray(), l1: f.l1, l2: f.l2, toe: f.toe.toArray(), ankleY: f.ankleY, toeY: f.toeY, hj: f.hj.toArray(), A: f.A.toArray(), T: f.T.toArray(), tip: f.tip.toArray(), ank: f.ank.toArray() })); r.hips = [c.rest.hips.y, c.scale, c.bones.hips.position.toArray(), c.legLen]; } log(JSON.stringify(r, null, 1)); return r;
  } finally { Math.random = R; }
}

/** Clips side by side: one row (or two) per clip, `n` frames spread over the clip (or over from..to seconds). */
async function sheet({ who = 'ben', cfg = null, clips, n = 10, views = ['side'], w = 120, h = 190, from = 0, to = null, tall = 1.12, pair = 1, raw = false, up = null } = {}) { // up: height of the middle of the picture (share of the body height)
  await lib.need(...clips.map((x) => x.name || x).filter((x) => !lib.clips[x])); const c = await get(who, cfg); for (const o of Object.values(chars)) o.root.visible = o === c;
  const rowsPer = views.length, rows = Math.ceil(clips.length / pair) * rowsPer; renderer.setSize(n * w * pair, rows * h); renderer.setScissorTest(true); renderer.clear();
  const H = c.cfg.height, cam = new THREE.OrthographicCamera(), hh = H * tall / 2, ww = hh * w / h; cam.left = -ww; cam.right = ww; cam.top = hh; cam.bottom = -hh; cam.near = -20; cam.far = 40; cam.updateProjectionMatrix();
  c.root.position.set(0, 0, 0); c.root.rotation.y = 0; c.speed = 0; c.animSpeed = 0; c.fidgetsOn = false; c.talking = 0; c.lookAt(null); c.action = null; const info = [];
  clips.forEach((q, r) => {
    const name = q.name || q, cl = lib.clips[name], a = q.from ?? from, b = q.to ?? to ?? cl.dur;
    c.setPose(null); c.action = null; c.setPose(name); c.poseW = 1; c.prevPoseW = 0;
    for (let i = 0; i < n; i++) {
      c.poseT = a + (b - a) * (cl.loop ? i / n : i / Math.max(1, n - 1)); for (let k = 0; k < 3; k++) { c.poseT = a + (b - a) * (cl.loop ? i / n : i / Math.max(1, n - 1)); c.poseW = 1; c.prevPoseW = 0; c.update(1e-4, rig.camera); } scene.updateMatrixWorld(true);
      const hp = c.bones.hips.getWorldPosition(new THREE.Vector3());
      views.forEach((v, k) => {
        const d = new THREE.Vector3(...VIEWS[v]).normalize(), at = new THREE.Vector3(hp.x, up == null ? H * (tall / 2 - 0.04) : up * H + (hp.y - c.rest.hips.y * c.scale), hp.z); cam.position.copy(at).addScaledVector(d, 5); cam.up.set(0, 1, 0); cam.lookAt(at); cam.updateMatrixWorld(true);
        const x = ((r % pair) * n + i) * w, y = (rows - 1 - (Math.floor(r / pair) * rowsPer + k)) * h; renderer.setViewport(x, y, w, h); renderer.setScissor(x, y, w - 1, h - 1); renderer.render(scene, cam);
      });
    }
    info.push(`${r} ${name} ${cl.dur.toFixed(2)}s sp ${cl.speed}`);
  });
  c.setPose(null); return info;
}
const lab = { strip, sheet, get, chars, Character, CAST, THREE, renderer, scene, world, rig, Player };
(async () => {
  assets = new Assets(renderer); lib = await AnimLibrary.load(); Character.lib = lib; Character.groundAt = () => 0; await lib.loadPack('acting'); ({ FORMS } = await import('../game/player.js'));
  Object.assign(lab, { lib, FORMS }); window.lab = lab; log('Ready'); document.title = 'Motion lab ready';
})();
