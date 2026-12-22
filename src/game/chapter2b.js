// Chapter 2, part two: the next morning. Grandpa Max tells Ben to leave the watch alone; Ben sneaks off down the
// trail anyway and tries out three new aliens: Wildmutt, Diamondhead and XLR8. (Original paraphrase of the pilot.)
import * as THREE from 'three';
import { FIRE, RV, TABLE, TRAIL, CRASH, BURN_TARGETS } from '../world/layout.js';
import { objectColliders } from '../world/collide.js';
import { loadForms } from './forms.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const SPOT = new THREE.Vector2(-27, -50);   // a bend in the trail, out of sight of the camp
export const LABEL = { wildmutt: 'WILDMUTT', diamondhead: 'DIAMONDHEAD', xlr8: 'XLR8', heatblast: 'HEATBLAST', greymatter: 'GREY MATTER', fourarms: 'FOUR ARMS', stinkfly: 'STINKFLY' };
export const COLOR = { wildmutt: [3, 1.4, 0.3], diamondhead: [0.6, 3, 2.4], xlr8: [0.5, 1.8, 3.2], heatblast: [3, 1.2, 0.3], greymatter: [1.6, 1.9, 2.0], fourarms: [3, 0.7, 0.45], stinkfly: [1.4, 2.8, 0.6] };

/** Load the three new forms and register them with the player (hidden until used). */
export const loadAliens = (g) => loadForms(g, ['wildmutt', 'diamondhead', 'xlr8']);

/** Run `fn(dt)` every frame from the story's update until it returns { done }. Its { prompt } shows a button hint. */
export function every(story, fn) {
  return new Promise((res) => {
    story.ext = (dt) => {
      const r = fn(dt) || {};
      if (r.done) { story.ext = null; res(r.value); }
      return r.prompt || null;
    };
  });
}

// ------------------------------------------------------------------ props & effects
/** Flying chunks (wood chips, rock and crystal shards) with gravity, a bounce and a fade. */
export class Debris {
  constructor(scene, terrain) { this.scene = scene; this.terrain = terrain; this.list = []; }
  spawn(pos, n, mat, size = 0.12, speed = 6, geo = null) {
    const G = geo || new THREE.BoxGeometry(1, 0.6, 0.8);
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(G, mat); const s = size * (0.5 + Math.random());
      m.scale.set(s, s * (0.5 + Math.random() * 0.8), s * (0.6 + Math.random() * 0.8));
      m.position.copy(pos).add(V((Math.random() - 0.5) * 0.6, Math.random() * 0.8, (Math.random() - 0.5) * 0.6));
      m.castShadow = true; this.scene.add(m);
      const a = Math.random() * Math.PI * 2, v = speed * (0.4 + Math.random() * 0.8);
      this.list.push({ m, v: V(Math.cos(a) * v, 2 + Math.random() * speed, Math.sin(a) * v), w: V(Math.random() * 9, Math.random() * 9, Math.random() * 9), life: 3.5 + Math.random() });
    }
  }
  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const d = this.list[i]; d.life -= dt;
      d.v.y -= 15 * dt; d.m.position.addScaledVector(d.v, dt);
      d.m.rotation.x += d.w.x * dt; d.m.rotation.y += d.w.y * dt; d.m.rotation.z += d.w.z * dt;
      const g = this.terrain.heightAt(d.m.position.x, d.m.position.z) + d.m.scale.y * 0.3;
      if (d.m.position.y < g) { d.m.position.y = g; d.v.y = Math.abs(d.v.y) * 0.3; d.v.x *= 0.5; d.v.z *= 0.5; d.w.multiplyScalar(0.5); }
      if (d.life < 0.6) d.m.scale.multiplyScalar(1 - dt * 3);
      if (d.life <= 0) { this.scene.remove(d.m); this.list.splice(i, 1); }
    }
  }
}

/** Breakable things for the power tests: placed props with colliders that can be smashed once. */
function placeTargets(g, model, spots, scale, rot = 0) {
  const { world } = g, H = (x, z) => world.terrain.heightAt(x, z);
  // nudge each spot clear of trees and rocks, so every target can be reached
  const free = (x, z) => { const p = V(x, 0, z); world.collision.resolve(p, 2.2); return Math.hypot(p.x - x, p.z - z) < 0.01; };
  spots = spots.map(([x, z]) => {
    for (let r = 0; r < 8; r += 0.7) for (let a = 0; a < 6.28; a += 0.8) { const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; if (free(px, pz)) return [px, pz]; }
    return [x, z];
  });
  return spots.map(([x, z], i) => {
    const o = model.clone(); o.scale.setScalar(scale); o.rotation.y = rot + i * 2.1;
    o.position.set(x, H(x, z) - 0.05, z); world.scene.add(o);
    const cols = objectColliders(o, [], { shrink: 0.8 }); world.colliders.push(...cols);
    const bb = new THREE.Box3().setFromObject(o);
    return { obj: o, cols, pos: V(x, H(x, z), z), top: bb.max.y, r: Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) * 0.5, alive: true };
  });
}
function removeTarget(g, t) {
  t.alive = false; g.world.scene.remove(t.obj);
  for (const c of t.cols) { const i = g.world.colliders.indexOf(c); if (i >= 0) g.world.colliders.splice(i, 1); }
}

/** A camera position around `c` (looking back at it) whose line of sight isn't blocked by trees or rocks. */
/** Is the line from the subject out to a camera at angle a, distance dist, height h free of walls, vans and trees? */
function clearAt(g, c, a, dist, h, strict = false) {
  const W = g.world, H = (x, z) => W.terrain.heightAt(x, z), sx = Math.sin(a), sz = Math.cos(a);
  for (const o of [g.gwen, g.max, ...(g.extra || [])]) { // nobody's back in the picture
    const r = o?.root; if (!r?.visible || !r.parent || o === g.player.char) continue; const dx = r.position.x - c.x, dz = r.position.z - c.z, along = dx * sx + dz * sz;
    if (along > 0.5 && along < dist + 0.7 && Math.abs(dx * sz - dz * sx) < (o === g.max ? 0.75 : 0.5) + 0.22 * dist * (1 - along / (dist + 0.7)) * 0.4 && Math.abs(r.position.y - c.y) < 2) return false;
    if (strict && along > dist * 0.45 && along < dist + 0.3 && Math.abs(r.position.y - c.y) < 2 && Math.abs(dx * sz - dz * sx) < (o === g.max ? 0.6 : 0.36) + 0.68 * Math.max(0, dist - along)) return false; // …and nobody's arm hanging into the frame
  }
  for (let s = 0.8; s <= dist + 0.6; s += 0.35) {
    const p = V(c.x + Math.sin(a) * s, 0, c.z + Math.cos(a) * s); p.y = c.y + h * (s / dist);
    if (W.collision.hit(p, H(p.x, p.z), 6) || p.y < H(p.x, p.z) + 0.3) return false;
  }
  return true;
}
/** An orbit around c of `sweep` radians that stays clear the whole way: tries both directions and several starts. */
export function clearOrbit(g, c, yaw, dist, h, sweep = 2.4) {
  let best = null, bestBad = 1e9;
  for (const off of [-0.4, 0.4, -1.2, 1.2, 2.0, -2.0, 3.1]) for (const dir of [1, -1]) {
    const a0 = yaw + off; let bad = 0;
    for (let i = 0; i <= 8; i++) if (!clearAt(g, c, a0 + dir * sweep * i / 8, dist, h)) bad++;
    if (bad < bestBad) { bestBad = bad; best = [a0, a0 + dir * sweep]; }
    if (bad === 0) return best;
  }
  return best;
}
function clearAngle(g, c, yaw, dist, h, front = false) {
  const L = front ? [0, 0.45, -0.45, 0.9, -0.9, 1.3, -1.3] : [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3, 3.1];
  for (const strict of [true, false]) for (const off of L) if (clearAt(g, c, yaw + off, dist, h, strict)) return yaw + off;
  return yaw;
}
/** Companions standing where the camera is about to be step to the side of the hero (unseen: the picture shows only the watch). */
function stepAside(g, c, yaw) {
  const W = g.world, H = (x, z) => W.terrain.heightAt(x, z), y0 = H(c.x, c.z), taken = [], L = [g.gwen, g.max].filter((o) => o?.root?.visible && o.root.parent && o !== g.player.char && !o.pose && !(o.sitW > 0.05));
  const rel = (o) => { const p = o.root.position, a = Math.atan2(p.x - c.x, p.z - c.z) - yaw; return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))); }, far = (o) => Math.hypot(o.root.position.x - c.x, o.root.position.z - c.z);
  const free = (x, z) => { const y = H(x, z); if (Math.abs(y - y0) > 0.12 || taken.some((t) => Math.hypot(t.x - x, t.z - z) < 1.2)) return false;
    for (let i = 0; i < 6; i++) if (W.collision.hit(V(x + Math.sin(i * 1.047) * 0.45, y + 0.3, z + Math.cos(i * 1.047) * 0.45), y, 6)) return false; return true; };
  for (const o of L) { const d = far(o), r = rel(o); if (d > 8 || (r > 1.4 && r < 2.35 && d > 2.2)) { taken.push(o.root.position); continue; }
    let best = null, bd = 1e9; for (const s of [1, -1]) for (const a of [2.05, 1.85, 2.25, 1.65]) for (const q of [3, 2.6, 3.5]) { const x = c.x + Math.sin(yaw + s * a) * q, z = c.z + Math.cos(yaw + s * a) * q, m = Math.hypot(x - o.root.position.x, z - o.root.position.z) + Math.abs(a - 2.05); if (m < bd && free(x, z)) { bd = m; best = [x, z]; } }
    if (best) { o.root.position.set(best[0], H(best[0], best[1]), best[1]); o.root.rotation.y = Math.atan2(c.x - best[0], c.z - best[1]); if (o.vel?.set) o.vel.set(0, 0, 0); o.speed = 0; } taken.push(o.root.position); }
}
export function clearCut(g, c, yaw, dist, h, lookH, fov = 40, front = true) {
  const a = clearAngle(g, c, yaw, dist, h, front);
  g.director.cut(V(c.x + Math.sin(a) * dist, c.y + h, c.z + Math.cos(a) * dist), c.clone().setY(c.y + lookH), fov);
}

// ------------------------------------------------------------------ the chapter
export async function chapter2b(story, from = null) {
  const g = story.g;
  const aliensP = loadAliens(g).catch((e) => { console.error(e); return null; });
  import('./chapter2c.js').then((m) => m.preload(g)).catch((e) => console.error(e));
  const order = ['wildmutt', 'diamondhead', 'xlr8'];
  if (!from) { await morning(story); await sneak(story); }
  else { // (testing) jump straight to one of the trials
    g.world.setDay(1); g.omnitrix.setState('idle'); story.state = 'ch2b';
    if (!g.omnitrix.group.parent) g.omnitrix.attachTo(g.ben);
    g.player.setForm('ben'); g.player.placeAt(SPOT.x, SPOT.y, Math.PI * 0.8);
  }
  const ok = await aliensP;
  if (!ok) return;
  const fx = { debris: new Debris(g.world.scene, g.world.terrain) };
  story._fx = fx;
  g.updaters.add((dt) => fx.debris.update(dt)); // keeps falling after a test is over
  for (const n of order.slice(from ? order.indexOf(from) : 0)) await trial(story, n, fx);
}

async function morning(story) {
  const g = story.g, { director: d, ui, player, audio, world, max, gwen, omnitrix } = g; const H = story.H;
  const ben = g.ben;
  d.begin();
  world.setDay(1);
  world.sky.uniforms.uFireGlow.value = 0;
  world.fires[0].intensity = 0.35; // a small breakfast fire
  omnitrix.setState('idle');       // recharged overnight
  story.placeNPCs();
  max.setPose('cook'); gwen.setPose('type');
  gwen.root.visible = true; max.root.visible = true;
  // Ben steps out of the Rust Bucket
  const bx = RV.x - 2.4, bz = RV.z + 3.0;
  player.setForm('ben');
  player.placeAt(bx, bz, Math.atan2(FIRE.x - bx, FIRE.z - bz));
  ben.setPose(null);
  const fp = V(FIRE.x, H(FIRE.x, FIRE.z), FIRE.z);
  d.cut(V(fp.x - 9, fp.y + 5.5, fp.z + 9), V(fp.x + 1, fp.y + 1, fp.z - 1), 48);
  d.move(V(fp.x - 6.5, fp.y + 2.4, fp.z + 6.5), V(fp.x + 1.5, fp.y + 1.1, fp.z - 1.5), 6, { fov: 44 });
  ui.caption('The next morning', '', 3400);
  await ui.fade(0, 1800);
  await d.wait(3.5);
  const bp = player.pos.clone(), mp = max.root.position.clone();
  const toMax = V(mp.x - bp.x, 0, mp.z - bp.z).normalize(), side = V(-toMax.z, 0, toMax.x);
  ben.lookAt(max.bones.head); max.lookAt(ben.bones.head);
  d.cut(mp.clone().addScaledVector(toMax, 1.4).addScaledVector(side, 1.0).add(V(0, 1.15, 0)), mp.clone().setY(mp.y + 1.0), 38);
  max.setExpression('happy', 0.6);
  await d.say('Grandpa Max', "Morning, sport! Pancakes in five. And remember our deal — that watch stays switched off.", max);
  d.cut(bp.clone().addScaledVector(toMax, 2.0).addScaledVector(side, -0.7).add(V(0, 1.15, 0)), bp.clone().setY(bp.y + 1.0), 38);
  ben.setPose('handsHips');
  await d.say('Ben', "Yeah, yeah, I know. Actually, I'm gonna go for a walk first. Fresh air. Nature. All that stuff you love.", ben);
  const gp = gwen.root.position.clone();
  gwen.lookAt(ben.bones.head); gwen.setExpression('relaxed', 0.6);
  d.cut(gp.clone().add(V(1.6, 1.2, 1.2)), gp.clone().setY(gp.y + 1.0), 38);
  await d.say('Gwen', "Since when do YOU like nature?", gwen);
  ben.setPose('wave');
  d.cut(bp.clone().addScaledVector(toMax, 2.0).addScaledVector(side, -0.7).add(V(0, 1.15, 0)), bp.clone().setY(bp.y + 1.0), 38);
  await d.say('Ben', "Since… now! Back soon!", ben);
  ben.setPose(null); ben.lookAt(null); max.lookAt(null); gwen.lookAt(null); max.clearExpression(); gwen.clearExpression();
  gwen.setPose('type');
  d.end();
  ui.showHUD(true);
  g.rig.snapBehind(player.yaw);
}

async function sneak(story) {
  const g = story.g, { ui, player } = g; const H = story.H;
  story.state = 'ch2b';
  ui.objective('Sneak off somewhere quiet to try the watch');
  ui.setMarker(V(SPOT.x, H(SPOT.x, SPOT.y) + 1.4, SPOT.y));
  let nag = 0;
  await every(story, (dt) => {
    nag += dt;
    if (player.isAlien) return {};
    if (Math.hypot(player.pos.x - SPOT.x, player.pos.z - SPOT.y) < 4) return { done: true };
    return {};
  });
  ui.setMarker(null);
  // the coast is clear
  const { director: d } = g, ben = g.ben;
  d.begin();
  const bp = player.pos.clone();
  const back = V(FIRE.x - bp.x, 0, FIRE.z - bp.z).normalize();
  ben.lookAt(V(FIRE.x, bp.y + 1.5, FIRE.z));
  d.cut(bp.clone().addScaledVector(back, -2.2).add(V(back.z * 0.8, 1.3, -back.x * 0.8)), bp.clone().setY(bp.y + 1.1), 40);
  await d.wait(1.0);
  await d.say('Ben', "Okay… coast is clear. Sorry, Grandpa — but there's no way I'm not trying this thing again.", ben);
  ben.lookAt(null); ben.setPose('watch');
  d.watchShot(g.omnitrix, back.clone().negate());
  await d.say('Ben', "Let's see who else is in here.", ben);
  ben.setPose(null);
  d.end();
  g.rig.snapBehind(player.yaw);
}

/** Press the dial, transform, pass the power test, time out. */
async function trial(story, name, fx) {
  const g = story.g, { ui, player, input } = g;
  ui.objective('Use the Omnitrix'); ui.setMarker(null);
  await every(story, () => {
    if (input.pressed('omni')) return { done: true };
    return { prompt: ['omni', 'Press the Omnitrix dial'] };
  });
  await transformTo(story, name);
  const test = { wildmutt: wildmuttTest, diamondhead: diamondheadTest, xlr8: xlr8Test }[name];
  await test(story, fx);
  if (name === 'xlr8') await (await import('./chapter2c.js')).bullies(story, fx); // still XLR8: payback time
  await timeoutBack(story, name);
}

export async function transformTo(story, name) {
  const g = story.g, { director: d, ui, player, audio, world, particles, omnitrix, input, rig } = g;
  const ben = player.char;
  ui.objective(null); ui.prompt(null);
  d.begin({ skippable: false });
  const bp = player.pos.clone(), fwd = V(Math.sin(player.yaw), 0, Math.cos(player.yaw));
  ben.setPose('watch');
  omnitrix.setHolo(g.holoTex?.[name]); omnitrix.setState('active');
  audio.beep(990, 0.12, 0.1, 'sine'); audio.beep(1480, 0.18, 0.08, 'sine');
  d.watchShot(omnitrix, fwd);
  await d.wait(0.9);
  stepAside(g, bp, player.yaw);
  ben.setPose('slapWatch');
  clearCut(g, bp, player.yaw, 2.6, 1.0, 1.1, 44);
  await d.wait(0.42); // the slap lands on the dial
  audio.beep(220, 0.08, 0.25, 'square'); rig.shake(0.25);
  await d.wait(0.1);
  audio.omnitrixTransform(); input.rumble(1, 1000);
  const L = world.fxLight2; L.color.setHex(0x6dff3c); L.position.copy(bp).setY(bp.y + 1); L.distance = 18;
  { const [o0, o1] = clearOrbit(g, bp, player.yaw, 3.2, 1.1); d.orbit(bp, 3.2, 1.1, o0, o1, 1.4, V(0, 1.0, 0)); }
  await d.tween(1.0, (k) => { L.intensity = 40 * k; particles.energy(V(bp.x, bp.y + 1, bp.z), [0.6, 3.2, 0.5], 10, 0.9, 3); }, 'in');
  ui.flash(1, 800, '#c8ffb0'); rig.shake(0.6);
  omnitrix.setState('idle');
  player.setForm(name);
  const a = player.char;
  L.intensity = 0;
  particles.burst(V(bp.x, bp.y + 1, bp.z), 120, COLOR[name], 8, 1.2, 0.1, 3);
  const far = { wildmutt: 3.6, diamondhead: 6.0, xlr8: 4.2, heatblast: 4.4, greymatter: 1.6, fourarms: 7.0, stinkfly: 4.6 }[name] || 4, h = player.spec.cam;
  clearCut(g, bp, player.yaw + 0.15, far, h * 0.75, h * 0.6, 40);
  ui.toast(LABEL[name] + '!');
  if (name === 'wildmutt') {
    a.setPose('roar'); audio.play('roar', { volume: 0.9 }); rig.shake(0.5);
    await d.wait(2.2);
    a.setPose(null);
    await d.say('Wildmutt', "*sniff sniff* …GRRRAWR!", a);
  } else if (name === 'diamondhead') {
    a.setPose('hero'); audio.play('crystalBreak', { volume: 0.6, rate: 0.7 });
    await d.wait(1.0);
    await d.say('Diamondhead', "Whoa. I'm made of crystal! Rock-hard AND good-looking.", a);
    a.setPose(null);
  } else if (name === 'heatblast' && !story.transformLines?.heatblast) {
    a.setPose('hero'); audio.play('flameRoar', { volume: 0.7 });
    await d.wait(0.8);
    await d.say('Heatblast', "Remember me? Time to turn these tin cans into toasters!", a);
    a.setPose(null);
  } else if (story.transformLines?.[name]) {
    const L = story.transformLines[name];
    a.setPose(L.pose ?? 'hero'); if (L.sound) audio.play(L.sound, { volume: 0.7, rate: L.rate || 1 });
    await d.wait(0.8);
    for (const line of [].concat(L.text)) await d.say(LABEL[name].replace(/\b\w/g, (c) => c).replace(/(\w)(\w*)/g, (m, a1, b) => a1 + b.toLowerCase()), line, a);
    a.setPose(null);
  } else {
    a.setPose('hero'); audio.play('whoosh', { volume: 0.6, rate: 1.4 });
    await d.wait(0.8);
    await d.say('XLR8', "Okay, this one feels FAST. Like, really, really fast.", a);
    a.setPose(null);
  }
  d.end();
  rig.snapBehind(player.yaw);
  story.omniTime = 120; story.omniLabel = LABEL[name];
  audio.startMusic('action'); audio.setMusicMood('action');
}

export async function timeoutBack(story, name) {
  const g = story.g, { director: d, ui, player, audio, particles, omnitrix, rig } = g;
  // the warning beeps, then the flash back to Ben
  g.omnitrix.setState('timeout');
  const beeper = setInterval(() => audio.beep(1800, 0.08, 0.1), 450);
  await new Promise((r) => setTimeout(r, 2200));
  clearInterval(beeper);
  d.begin({ skippable: false });
  const bp = player.pos.clone(), fwd = V(Math.sin(player.yaw), 0, Math.cos(player.yaw));
  clearCut(g, bp, player.yaw + 0.15, 3.0, 1.4, 1.1, 42);
  await d.wait(0.3);
  ui.flash(1, 800, '#ff6a5a'); audio.omnitrixTransform();
  particles.burst(V(bp.x, bp.y + 1, bp.z), 70, [3, 0.5, 0.3], 6, 1, 0.1, 3);
  player.setForm('ben');
  omnitrix.setState(name === 'xlr8' ? 'charging' : 'idle');
  ui.omni(false);
  const ben = player.char;
  ben.setExpression('surprised', 0.8);
  await d.wait(0.7);
  clearCut(g, bp, player.yaw + 0.2, 1.8, 1.2, 0.95, 40);
  const lines = {
    wildmutt: "Ha! A dog with no eyes and he still found everything. Gross… but awesome. Next!",
    diamondhead: "Crystal guy can smash boulders. That is SO going on my list. Who's next?",
    xlr8: "Ugh, the watch is red again. Doesn't matter — that was the best morning EVER.",
    heatblast: "Three robots, zero problems. Okay… maybe one problem. Who sent them?",
  };
  await d.say('Ben', story.timeoutLines?.[name] || lines[name], ben);
  ben.clearExpression();
  d.end();
  audio.stopMusic();
  rig.snapBehind(player.yaw);
}

// ------------------------------------------------------------------ power tests
/** Common per-frame bits while transformed: the Omnitrix timer and the debris. */
export function tick(story, fx, dt) {
  story.omniTime = Math.max(20, story.omniTime - dt); // never times out mid-test
  story.g.ui.omni(true, story.omniTime / 120, story.omniLabel);
}

async function wildmuttTest(story, fx) {
  const g = story.g, { ui, player, audio, particles, rig, world } = g;
  const c = SPOT, f = V(Math.sin(player.yaw), 0, Math.cos(player.yaw));
  const spots = [[c.x + f.x * 7 - f.z * 3, c.y + f.z * 7 + f.x * 3], [c.x + f.x * 10 + f.z * 4, c.y + f.z * 10 - f.x * 4], [c.x + f.x * 4 + f.z * 6, c.y + f.z * 4 - f.x * 6]];
  const stumps = placeTargets(g, world.models.stump, spots, 1.4); story._targets = stumps;
  const chip = new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.9 });
  let smashed = 0;
  const smash = (t) => {
    removeTarget(g, t); smashed++;
    fx.debris.spawn(t.pos.clone().setY(t.pos.y + 0.4), 22, chip, 0.12, 6);
    for (let i = 0; i < 5; i++) particles.smokePuff(t.pos.clone().setY(t.pos.y + 0.3), 1.2, 0.35, 0.3);
    audio.play('woodBreak', { volume: 0.8, rate: 0.8 + Math.random() * 0.3 }); rig.shake(0.25);
    ui.objective(`Wildmutt: smash the old stumps (${smashed}/3)`);
    next();
  };
  const next = () => { const t = stumps.find((s) => s.alive); ui.setMarker(t ? t.pos.clone().setY(t.top + 0.6) : null); };
  ui.objective('Wildmutt: smash the old stumps (0/3)'); next();
  setTimeout(() => ui.toast('Wildmutt is blind — but he can smell everything'), 300);
  let pound = -1; // time until the front paws hit the ground
  player.onAttack = (form) => {
    if (form !== 'wildmutt') return;
    player.attackCooldown = 1.0;
    player.char.playAction('smash', 0.9); // rears up, then slams both front paws down
    audio.play('roar', { volume: 0.75, rate: 0.95 + Math.random() * 0.1 });
    pound = 0.45;
  };
  const impact = () => {
    const p = player.pos, fw = V(Math.sin(player.yaw), 0, Math.cos(player.yaw));
    const hit = p.clone().addScaledVector(fw, 1.3);
    rig.shake(0.55); g.input.rumble(0.8, 350);
    audio.play('woodBreak', { volume: 0.35, rate: 0.6 });
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; particles.smokePuff(hit.clone().add(V(Math.cos(a) * 1.2, 0.15, Math.sin(a) * 1.2)), 1.0, 0.45, 0.3); }
    particles.burst(hit.clone().setY(hit.y + 0.1), 30, [0.5, 0.42, 0.3], 5, 0.7, 0.07, 12);
    world.terrain.scorch?.(hit.x, hit.z, 1.6, 0.25);
    for (const t of stumps) {
      if (!t.alive) continue;
      const dv = V(t.pos.x - hit.x, 0, t.pos.z - hit.z), dist = dv.length();
      if (dist < t.r + 3.2) smash(t);
    }
  };
  player.onLand = (form, vy) => {
    if (form !== 'wildmutt') return;
    for (const t of stumps) if (t.alive && Math.hypot(t.pos.x - player.pos.x, t.pos.z - player.pos.z) < t.r + 1.4) smash(t);
    particles.smokePuff(player.pos.clone().setY(player.pos.y + 0.2), 1, 0.4, 0.3);
  };
  await every(story, (dt) => {
    tick(story, fx, dt);
    if (pound > 0) { pound -= dt; if (pound <= 0) impact(); }
    if (smashed >= 3 && pound <= 0) return { done: true };
    return { prompt: smashed === 0 ? ['attack', 'Smash   ·   jump to pounce'] : null };
  });
  player.onAttack = null; player.onLand = null; ui.setMarker(null);
  ui.objective(null);
  await new Promise((r) => setTimeout(r, 900));
}

async function diamondheadTest(story, fx) {
  const g = story.g, { ui, player, audio, particles, rig, world } = g;
  // boulders out in the open, around the crater where the pod landed
  const rocks = placeTargets(g, world.models.rocks1, [[CRASH.x + 7, CRASH.y + 4], [CRASH.x - 6, CRASH.y + 6], [CRASH.x + 2, CRASH.y - 8]], 1.0);
  for (const t of rocks) t.aimH = 0.6;
  player.aimTargets = rocks;
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x77736a, roughness: 0.95 });
  const shardMat = new THREE.MeshStandardMaterial({ color: 0x7ff5d0, emissive: 0x2a9c80, emissiveIntensity: 0.6, roughness: 0.15, metalness: 0.1 });
  const shardGeo = new THREE.OctahedronGeometry(1, 0); shardGeo.scale(0.07, 0.07, 0.32);
  const shards = [];
  let smashed = 0;
  const next = () => { const t = rocks.find((s) => s.alive); ui.setMarker(t ? t.pos.clone().setY(t.top + 0.8) : null); };
  ui.objective('Diamondhead: shatter the boulders by the crater (0/3)'); next();
  const shatter = (t) => {
    removeTarget(g, t); smashed++;
    fx.debris.spawn(t.pos.clone().setY(t.pos.y + 0.5), 26, rockMat, 0.25, 7, new THREE.DodecahedronGeometry(1, 0));
    for (let i = 0; i < 8; i++) particles.smokePuff(t.pos.clone().setY(t.pos.y + 0.5), 1.6, 0.45, 0.35);
    audio.play('rockBreak', { volume: 0.9, rate: 0.9 + Math.random() * 0.2 }); rig.shake(0.35); g.input.rumble(0.5, 300);
    ui.objective(`Diamondhead: shatter the boulders by the crater (${smashed}/3)`);
    next();
  };
  player.onAttack = (form, rig2, tap) => {
    if (form !== 'diamondhead') return;
    player.attackCooldown = 0.32;
    const aim = player.aimPoint(rig2, tap, new THREE.Vector3()); // (snaps onto a boulder near the line of sight)
    player.yaw = Math.atan2(aim.x - player.pos.x, aim.z - player.pos.z); player._sync();
    player.char.playAction('throw', 0.4);
    setTimeout(() => {
      const hand = player.char.boneWorld('rightHand', new THREE.Vector3());
      for (let k = 0; k < 3; k++) {
        const m = new THREE.Mesh(shardGeo, shardMat); m.position.copy(hand); world.scene.add(m);
        const dir = aim.clone().sub(hand).normalize().add(V((Math.random() - 0.5) * 0.05, (Math.random() - 0.5) * 0.05, (Math.random() - 0.5) * 0.05)).normalize();
        m.lookAt(m.position.clone().add(dir));
        shards.push({ m, v: dir.multiplyScalar(34 + k * 2), life: 1.6, delay: k * 0.06 });
      }
      audio.play('crystalShot', { volume: 0.5, rate: 1.2 + Math.random() * 0.3 });
    }, 140);
  };
  await every(story, (dt) => {
    tick(story, fx, dt);
    for (let i = shards.length - 1; i >= 0; i--) {
      const s = shards[i];
      if (s.delay > 0) { s.delay -= dt; continue; }
      s.life -= dt; s.m.position.addScaledVector(s.v, dt);
      let hit = s.life <= 0 || s.m.position.y < world.terrain.heightAt(s.m.position.x, s.m.position.z);
      for (const t of rocks) if (t.alive && Math.hypot(t.pos.x - s.m.position.x, t.pos.z - s.m.position.z) < t.r + 0.3 && s.m.position.y < t.top + 0.3) { shatter(t); hit = true; }
      if (!hit && world.collision.hit(s.m.position, world.terrain.heightAt(s.m.position.x, s.m.position.z), 6)) hit = true;
      if (hit) {
        particles.burst(s.m.position, 10, [0.8, 3, 2.4], 3, 0.5, 0.05, 6);
        world.scene.remove(s.m); shards.splice(i, 1);
      }
    }
    if (smashed >= 3) return { done: true };
    return { prompt: smashed === 0 ? ['attack', 'Fire crystal shards'] : null };
  });
  player.onAttack = null; player.aimTargets = null; ui.setMarker(null); ui.objective(null);
  for (const s of shards) world.scene.remove(s.m);
  await new Promise((r) => setTimeout(r, 900));
}

async function xlr8Test(story, fx) {
  const g = story.g, { ui, player, audio, particles, world, rig } = g; const H = story.H;
  // a ring course down the trail to the crater and around it
  const path = [[-38, -62], [-46, -74], [-52, -84], [-60, -98], [-70, -100], [-68, -84], [-56, -78], [-44, -90]];
  const ringGeo = new THREE.TorusGeometry(1.7, 0.07, 8, 40);
  const rings = path.map(([x, z], i) => {
    const [nx, nz] = path[Math.min(path.length - 1, i + 1)], [px, pz] = path[Math.max(0, i - 1)];
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 1.6, 3.0), transparent: true, opacity: 0.85 }));
    m.position.set(x, H(x, z) + 1.6, z); m.rotation.y = Math.atan2(nx - px, nz - pz);
    m.visible = false; world.scene.add(m);
    return { m, pos: m.position, done: false };
  });
  let idx = 0, timer = 0, started = false;
  const show = () => { rings.forEach((r, i) => { r.m.visible = !r.done && i <= idx + 1; r.m.material.opacity = i === idx ? 0.9 : 0.35; }); ui.setMarker(rings[idx] ? rings[idx].pos.clone().setY(rings[idx].pos.y + 1.2) : null); };
  const reset = () => { idx = 0; timer = 0; started = false; for (const r of rings) r.done = false; show(); };
  reset();
  ui.objective(`XLR8: race through the rings (0/${rings.length})`);
  setTimeout(() => story.bark('XLR8', "Rings? Pfft. Let's see how fast this guy goes!", player.char), 300);
  let trail = 0;
  const blur = new (await import('../fx/trail.js')).SpeedTrail(world.scene);
  await every(story, (dt) => {
    tick(story, fx, dt);
    const sp = player.curSpeed;
    blur.update(dt, player.pos, sp > 9);
    // speed streaks and a wind roar that rises with speed
    if (sp > 8) { trail += dt * sp * 2; while (trail > 1) { trail--; particles.burst(player.pos.clone().setY(player.pos.y + 0.3 + Math.random() * 1.2), 1, [0.4, 1.6, 3.2], 0.3, 0.35, 0.09, 0); } }
    if (sp > 14 && Math.random() < dt * 3) rig.shake(0.08);
    if (started) {
      timer += dt;
      ui.objective(`XLR8: race through the rings (${idx}/${rings.length})   ${Math.max(0, 25 - timer).toFixed(1)}s`);
      if (timer > 25) {
        story.bark('XLR8', 'Too slow?! Me? Again!', player.char); reset();
        ui.objective(`XLR8: race through the rings (0/${rings.length})`);
      }
    }
    const r = rings[idx];
    if (r && player.pos.distanceTo(r.pos) < 2.6 + Math.min(1.5, sp * 0.06)) {
      r.done = true; idx++; started = true;
      audio.beep(880 + idx * 90, 0.08, 0.12, 'sine');
      particles.burst(r.pos, 24, [0.4, 1.6, 3.2], 4, 0.5, 0.08, 1);
      show();
      if (idx >= rings.length) return { done: true };
    }
    return { prompt: !started ? ['sprint', g.input.device === 'touch' ? 'Turn on Sprint to run at super speed' : 'Hold to run at super speed'] : null };
  });
  for (const r of rings) world.scene.remove(r.m);
  blur.dispose();
  ui.setMarker(null);
  ui.objective(null);
  ui.toast(`${timer.toFixed(1)} seconds!`);
  await story.bark('XLR8', timer < 12 ? "Under twelve seconds. I'm basically a blur!" : "Done! Okay, I can definitely go faster.", player.char);
  await new Promise((r) => setTimeout(r, 1500));
}
