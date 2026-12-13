// Chapter 3 — "Washington B.C." (episode 2, paraphrased): in Washington, Ben saves a father and son from a burning
// building. Dr. Animo, snubbed by the Verities science awards, attacks the M-Mart on a giant mutant frog (Ben gets
// Grey Matter instead of something big), then brings a museum T-rex back to life (Four Arms), and his mutant bird
// carries Gwen off over the city (Stinkfly). Animo is caught and never gets his award.
import * as THREE from 'three';
import { Character } from '../characters/character.js';
import { loadAlien } from '../characters/aliens.js';
import { makeHoloTexture } from '../characters/omnitrix.js';
import { loadCity, CITY_Z, MUSEUM_IN } from '../world/city.js';
import { every, transformTo, timeoutBack, Debris, clearCut, LABEL } from './chapter2b.js';
import { npcWalk } from './chapter2.js';
import { boom } from './chapter2c.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const Z = (lz) => CITY_Z + lz;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ loading
let _p = null;
export function preload(g) {
  if (_p) return _p;
  _p = (async () => {
    const [city, animoV, dadV, kidV, frog, bird, trex, sf, fa, gm] = await Promise.all([
      loadCity(g), g.assets.vrm('animo.vrm'), g.assets.vrm('cash.vrm'), g.assets.vrm('jt.vrm'),
      import('../characters/creatures.js').then((m) => m.loadFrog(g.assets)),
      import('../characters/creatures.js').then((m) => m.loadBird(g.assets)),
      import('../characters/trex.js').then((m) => m.loadTRex(g.assets, { length: 10 })),
      import('../characters/stinkfly.js').then((m) => m.loadStinkfly(g.assets)),
      loadAlien(g.assets, 'fourarms'), loadAlien(g.assets, 'greymatter'),
    ]);
    const animo = new Character(animoV, { name: 'Dr. Animo', height: 1.95, fullHeight: true, groundSnap: true });
    // the trapped father and son: two CC0 VRoid bodies again, re-dressed so they don't read as the bullies
    const dad = new Character(dadV, { name: 'Father', height: 1.78, fullHeight: true, groundSnap: true });
    const kid = new Character(kidV, { name: 'Boy', height: 1.2, fullHeight: true, groundSnap: true });
    recolor(dad, /Tops/, 0x3f5d7a); recolor(dad, /Hair/, 0x3a2a1e); recolor(kid, /Tops/, 0xc2462e); recolor(kid, /Hair/, 0x5a3b22);
    const extra = [animo, dad, kid, frog, bird, trex];
    for (const c of extra) { c.root.visible = false; g.scene.add(c.root); g.extra.push(c); }
    for (const [n, c] of [['stinkfly', sf], ['fourarms', fa], ['greymatter', gm]]) {
      g.scene.add(c.root); c.root.visible = false; g.player.addForm(n, c);
      try { (g.holoTex ||= {})[n] = makeHoloTexture(g.renderer, c.root); } catch (e) { console.warn('holo', e); }
    }
    // the museum's mounted fossil skeleton (the exhibit Animo brings to life); stands on the hall's plinth
    const sk = (await g.assets.gltf.loadAsync('./assets/characters/allosaurus_skeleton.glb')).scene;
    sk.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; o.material.color?.setHex(0xcbb894); o.material.roughness = 0.92; o.material.metalness = 0; } });
    const skel = new THREE.Group(); skel.add(sk);
    sk.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(sk, true), sz = bb.getSize(new THREE.Vector3());
    const k = 9.2 / Math.max(sz.x, sz.z); sk.scale.multiplyScalar(k);
    sk.position.set(-(bb.min.x + bb.max.x) / 2 * k, -bb.min.y * k, -(bb.min.z + bb.max.z) / 2 * k);
    if (sz.x > sz.z) skel.rotation.y = Math.PI / 2;
    skel.visible = false; g.scene.add(skel);
    trex.model.traverse((o) => { if (o.isMesh) o.userData.live = o.material; });
    return (g.ch3S = { city, animo, dad, kid, frog, bird, trex, skel });
  })();
  return _p;
}

function recolor(c, re, hex) {
  c.vrm.scene.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) if (re.test(m.name)) { m.color?.setHex(hex); m.shadeColorFactor?.setHex(hex).multiplyScalar(0.55); m.needsUpdate = true; }
  });
}
function place(c, x, lz, yaw = 0, H) { c.root.position.set(x, H(x, Z(lz)), Z(lz)); c.root.rotation.y = yaw; c.root.visible = true; }
const face = (c, p) => { c.root.rotation.y = Math.atan2(p.x - c.root.position.x, p.z - c.root.position.z); };

// ------------------------------------------------------------------ chapter
export async function chapter3(story, from = null) {
  const g = story.g;
  g.ui.objective(null);
  const pending = preload(g);
  let ready = false; pending.then(() => { ready = true; }, () => {});
  await new Promise((r) => setTimeout(r, 50));
  if (!ready) { // still loading: say so on the black screen instead of a silent pause
    await g.ui.fade(1, 400);
    g.ui.caption('CHAPTER 3', 'Loading Washington B.C.…', 0);
  }
  const S = await pending;
  if (!ready) g.ui.hideCaption();
  story.state = 'ch3'; story.ch3 = S;
  const fx = { debris: new Debris(g.world.scene, g.world.terrain) };
  g.updaters.add((dt) => fx.debris.update(dt));
  story.transformLines = {
    heatblast: { sound: 'flameRoar', text: ["Fire's no problem when you ARE the fire. Hang on in there!"] },
    greymatter: { pose: 'shock', text: ["Wait. Why is everything so BIG?", "Oh, come ON. I asked for big and the watch made me, like, five inches tall!"] },
    fourarms: { pose: 'hero', sound: 'roar', rate: 0.75, text: ["Four arms. Four fists. NOW we're talking!"] },
    stinkfly: { sound: 'whoosh', rate: 0.7, text: ["A bug?! Okay — a bug with WINGS. Hang on, Gwen!"] },
  };
  story.timeoutLines = {
    heatblast: "Back to plain old Ben. Still counts as a rescue, right?",
    greymatter: "Back to normal size. I'll never complain about being short again. …Probably.",
    fourarms: "Aw, man — timed out. Right when I was winning!",
    stinkfly: "Grounded again. Gwen — you okay?",
  };
  const order = ['arrive', 'fire', 'mmart', 'museum', 'bird'];
  const start = from ? order.indexOf(from) : 0;
  if (start <= 0) await arrive(story, S);
  else await setupCity(story, S);
  if (start <= 1) await fireRescue(story, S, fx);
  if (start <= 2) await mmart(story, S, fx);
  if (start <= 3) await museum(story, S, fx);
  await birdChase(story, S, fx);
}

/** Enter the city: hide the forest, park the Rust Bucket, put everyone on the street. */
async function setupCity(story, S) {
  const g = story.g, { world, player, gwen, max } = g, H = story.H;
  S.city.enter(); g.city = S.city;
  if (!S.rv) {
    S.rv = world.rv.clone(); S.rv.visible = true; S.rv.position.set(-5.2, 0, Z(-150)); S.rv.rotation.set(0, 0, 0); world.scene.add(S.rv);
    world.colliders.push({ x: -5.2, z: Z(-150), ux: 0, uz: 1, hx: 4.6, hz: 1.35, top: 3.5 });
    world.colliders.push({ x: -5.2, z: Z(-150), ux: 1, uz: 0, hx: 1.35, hz: 4.6, top: 3.5 });
  }
  player.setForm('ben'); player.placeAt(-2.8, Z(-146), Math.PI);
  for (const c of [gwen, max]) { c.setPose(null); c.sitW = 0; c.seatProp = null; c.heldProp = null; c.lookAt(null); }
  place(gwen, -0.6, -149.0, -0.5, H); place(max, -2.4, -149.3, 0.2, H);
}

// ------------------------------------------------------------------ 1. arrival
async function arrive(story, S) {
  const g = story.g, { director: d, ui, audio, gwen, max, player } = g, H = story.H;
  await ui.fade(1, 900);
  await setupCity(story, S);
  g.compileAll?.(); // compile the city's shaders while the screen is black, not mid-shot
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  d.begin();
  audio.stopMusic();
  const fire = S.city.spots.fire;
  S.city.traffic?.setMode('flow');
  lightFire(story, S, true);
  d.cut(V(-30, 55, Z(-230)), V(0, 8, Z(-60)), 55);
  ui.fade(0, 1500);
  ui.caption('CHAPTER 3', 'Washington B.C.', 4200);
  d.move(V(-12, 22, Z(-185)), V(fire.front, 12, fire.z), 7, { fov: 50 });
  await d.wait(6.2);
  ui.hideCaption();
  const ben = player.char;
  d.cut(V(-3.5, 1.6, Z(-143.6)), V(-1.5, 1.25, Z(-149.2)), 44);
  ben.setExpression('bored', 0.6);
  await d.say('Ben', "Monuments, museums, more monuments. Grandpa, this is the most boring city on the planet.", ben);
  face(max, player.pos);
  await d.say('Grandpa Max', "This city is history, Ben! Every street here has a story.", max);
  gwen.lookAt(V(fire.front, 12, fire.z)); face(gwen, V(fire.front, 0, fire.z));
  await d.say('Gwen', "Uh… speaking of stories. Is that building on fire?!", gwen);
  ben.clearExpression();
  d.cut(V(4, 2.2, Z(-132)), V(fire.front, 6, fire.z), 46);
  await d.wait(1.6);
  // the father and son, trapped in the doorway behind burning rubble
  d.cut(V(fire.front - 5.5, 4.2, fire.z - 7.5), V(fire.front - 1.0, 1.0, fire.z + 0.2), 42);
  S.kid.setPose('wave');
  await d.say('Boy', "HELP! My dad's leg is stuck! Somebody help us!", S.kid);
  d.cut(V(-1.6, 1.7, Z(-150.6)), V(-2.8, 1.15, Z(-146)), 40);
  await d.say('Grandpa Max', "The fire trucks are still blocks away. Kids, stay back — I'll—", max);
  ben.setPose('watch');
  await d.say('Ben', "No time, Grandpa. This is a job for a guy who's fireproof!", ben);
  ben.setPose(null); gwen.lookAt(null);
  d.end();
  S.kid.setPose(null);
}

/** The burning apartment: big flames in the doorway and from the windows, the father and son behind them. */
function lightFire(story, S, on) {
  const g = story.g, { world } = g, fire = S.city.spots.fire, H = story.H;
  if (!on) { for (const f of S.fires || []) f.intensity = 0; return; }
  if (S.fires) return;
  const fx = fire.front;
  S.fires = [];
  // rubble ring around the doorway (the player puts these out)
  S.ring = [-2.2, 0, 2.2].map((dz, i) => {
    const p = V(fx - 2.4 + Math.abs(dz) * 0.35, 0.3, fire.z + dz);
    const f = world.addFire(p, 1.2, 1.0); S.fires.push(f);
    return { f, pos: p, alive: true };
  });
  // windows above: smoke and flame
  for (const [h, dz] of [[8.5, -4], [8.5, 3], [12.2, -1], [15.8, 4], [12.2, 5]]) { const f = world.addFire(V(fx - 0.4, h, fire.z + dz), 1.0, 0.9); f.smoky = true; S.fires.push(f); S.windows = (S.windows || []).concat(f); }
  // a charred beam over the rubble
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 5), new THREE.MeshStandardMaterial({ color: 0x1b1512, roughness: 0.95, emissive: 0x3a0e02 }));
  beam.position.set(fx - 1.9, 0.55, fire.z); beam.rotation.z = 0.25; world.scene.add(beam); S.beam = beam;
  // fire light on the facade
  const L = S.fireLight = new THREE.PointLight(0xff7a2a, 40, 26, 1.6); L.position.set(fx - 3, 3, fire.z); world.scene.add(L);
  // the trapped pair
  place(S.dad, fx - 0.9, fire.z - CITY_Z - 0.7, -Math.PI / 2, H); S.dad.setPose('kneel');
  place(S.kid, fx - 1.0, fire.z - CITY_Z + 0.6, -Math.PI / 2, H);
  world.colliders.push(S.ringCol = { x: fx - 1.6, z: fire.z, r: 2.4, top: 3 });
}

// ------------------------------------------------------------------ 2. Heatblast and the fire
async function fireRescue(story, S, fx) {
  const g = story.g, { director: d, ui, player, input, audio, particles, rig, world, gwen, max } = g;
  const fire = S.city.spots.fire;
  S.city.traffic?.setMode('halt');            // the fire stops the street: drivers pull up and watch
  lightFire(story, S, true);
  ui.objective('Use the Omnitrix'); ui.setMarker(null);
  await every(story, () => (input.pressed('omni') ? { done: true } : { prompt: ['omni', 'Press the Omnitrix dial'] }));
  await transformTo(story, 'heatblast');
  ui.objective('Heatblast: absorb the flames around the doorway (0/3)');
  let left = 3;
  const next = () => { const r = S.ring.find((x) => x.alive); ui.setMarker(r ? r.pos.clone().setY(2.2) : null); };
  next();
  await every(story, (dt) => {
    story.omniTime = Math.max(30, story.omniTime - dt); ui.omni(true, story.omniTime / 120, 'HEATBLAST');
    S.fireLight.intensity = 30 + Math.sin(performance.now() * 0.02) * 6;
    let near = null;
    for (const r of S.ring) if (r.alive && Math.hypot(r.pos.x - player.pos.x, r.pos.z - player.pos.z) < 3.0) near = r;
    if (near && input.pressed('interact') && input.device === 'touch') S.absorbing = near;   // touch: tap once, it keeps drawing
    if (near && (input.held('interact') || S.absorbing === near)) {
      near.f.intensity = Math.max(0, near.f.intensity - dt * 0.7);
      // the flames stream into Heatblast
      if (Math.random() < dt * 40) particles.energy(near.pos.clone().setY(1), [3, 1.2, 0.3], 3, 0.6, 2);
      for (let i = 0; i < 2; i++) particles.flame(near.pos.clone().lerp(player.pos.clone().setY(player.pos.y + 1.2), Math.random()), 0.6, 0.15);
      if (Math.random() < dt * 3) audio.play('flameBurst', { volume: 0.25, rate: 1.3 });
      if (near.f.intensity <= 0.02) {
        near.alive = false; near.f.intensity = 0; left--;
        audio.play('flameRoar', { volume: 0.5, rate: 1.2 }); rig.shake(0.2);
        ui.objective(`Heatblast: absorb the flames around the doorway (${3 - left}/3)`); next();
      }
    }
    if (g.cheat && (g.cheatT = (g.cheatT || 0) + dt) > 6) { left = 0; g.cheatT = 0; }
    if (left <= 0) return { done: true };
    return { prompt: near && S.absorbing !== near ? ['interact', input.device === 'touch' ? 'Tap to absorb the flames' : 'Hold to absorb the flames'] : null };
  });
  ui.setMarker(null); ui.objective(null);
  // lift the beam and lead them out
  d.begin({ skippable: false });
  const pp = player.pos.clone();
  world.colliders.splice(world.colliders.indexOf(S.ringCol), 1);
  player.placeAt(fire.front - 2.2, fire.z + 0.4, -Math.PI / 2 + Math.PI);
  player.yaw = Math.PI / 2; player._sync();
  d.cut(V(fire.front - 6.5, 1.7, fire.z + 3.5), V(fire.front - 1.6, 1.0, fire.z), 42);
  player.char.setPose('slam');
  await d.wait(0.6);
  audio.play('woodBreak', { volume: 0.8, rate: 0.7 });
  const beam = S.beam;
  await d.tween(0.8, (k) => { beam.position.y = 0.55 + k * 2.5; beam.position.x = fire.front - 1.9 - k * 3; beam.rotation.x = k * 1.2; });
  fx.debris.spawn(beam.position.clone(), 10, beam.material, 0.18, 4);
  world.scene.remove(beam);
  player.char.setPose(null);
  S.dad.setPose(null);
  await d.say('Heatblast', "One hot rescue, coming right up. Let's go — stay close to me, the fire won't touch you.", player.char);
  // everyone walks out to the street; the window fires die down behind them
  const out = V(fire.front - 9, 0, fire.z + 2);
  d.move(V(fire.front - 14, 2.2, fire.z - 6), V(fire.front - 6, 1.2, fire.z), 4);
  await Promise.all([npcWalk(story, S.dad, out, 1.3), npcWalk(story, S.kid, out.clone().add(V(0.3, 0, -0.9)), 1.3), player.walkTo(d, out.clone().add(V(0.6, 0, 1.4)), 1.6),
    d.tween(4, (k) => { for (const f of S.windows) f.intensity = Math.max(0.15, 1 - k * 0.85); })]);
  face(S.dad, player.pos); face(S.kid, player.pos);
  d.cut(V(out.x - 3.2, 1.5, out.z - 1.2), V(out.x + 0.4, 1.3, out.z + 0.4), 40);
  await d.say('Father', "You walked straight through the fire… Thank you. Whoever — whatever — you are.", S.dad);
  S.kid.setPose('wave');
  await d.say('Boy', "A fire guy who puts OUT fires? That's the coolest thing EVER!", S.kid);
  S.kid.setPose(null);
  await d.say('Heatblast', "All in a day's work. Now get somewhere safe — and maybe check your smoke alarm.", player.char);
  d.end();
  S.fireLight.intensity = 6;
  for (const c of [S.dad, S.kid]) npcWalk(story, c, V(-8, 0, fire.z + 30), 1.4).then(() => { c.root.visible = false; });
  await timeoutBack(story, 'heatblast');
  // Gwen and Max catch up with the news
  d.begin();
  const bp = player.pos.clone();
  const gw = bp.clone().add(V(-1.5, 0, 1.2)), mx = bp.clone().add(V(-1.8, 0, -0.6));
  gwen.root.position.copy(gw.clone().add(V(-6, 0, 3))); max.root.position.copy(mx.clone().add(V(-6, 0, 1)));
  gwen.root.visible = max.root.visible = true;
  d.cut(bp.clone().add(V(2.6, 1.6, 1.6)), bp.clone().add(V(-1.6, 1.2, 0.2)), 44);
  await Promise.all([npcWalk(story, gwen, gw, 1.8), npcWalk(story, max, mx, 1.6)]);
  face(gwen, bp); face(max, bp); face(player.char, gw); player.yaw = player.char.root.rotation.y;
  await d.say('Gwen', "Nice going, hero. You know half the street just filmed a walking bonfire?", gwen);
  await d.say('Grandpa Max', "You did good, Ben. But there's more trouble. I just heard it on the radio — strange animals, all over town.", max);
  await d.say('Grandpa Max', "And somebody broke into the zoo last night. Every cage, empty.", max);
  await d.say('Ben', "Creepy animals and a city full of museums. Okay, Washington's getting less boring by the minute.", player.char);
  d.end();
}

// ------------------------------------------------------------------ 3. the M-Mart: Animo and the frog (Grey Matter)
async function mmart(story, S, fx) {
  const g = story.g, { director: d, ui, player, input, audio, particles, rig, world, gwen, max } = g, H = story.H;
  const mm = S.city.spots.mmart, frog = S.frog, animo = S.animo;
  lightFire(story, S, false);
  S.city.traffic?.setMode('halt'); if (S.city.cordon) S.city.cordon.visible = true;   // police have closed the block
  if (S.fireLight) S.fireLight.intensity = 0;
  // everyone outside the M-Mart
  player.setForm('ben'); player.placeAt(mm.x + 9, mm.z - 4, -Math.PI / 2);
  place(gwen, mm.x + 9.5, mm.z - CITY_Z - 5.6, -Math.PI / 2, H); place(max, mm.x + 10.6, mm.z - CITY_Z - 3.2, -Math.PI / 2, H);
  frog.root.visible = false; animo.root.visible = false;
  d.begin();
  d.cut(V(mm.x + 12.8, 1.6, mm.z - 8.4), V(mm.x + 2, 2.4, mm.z - 0.6), 48);
  await d.say('Gwen', "Can we at least grab snacks before the next museum?", gwen);
  // the crash
  audio.play('explosion', { volume: 0.8, rate: 0.7 }); rig.shake(0.8); g.input.rumble(1, 600);
  particles.burst(V(mm.x - 3.6, 2, mm.z), 60, [0.5, 0.48, 0.45], 8, 1.0, 0.12, 10);
  for (let i = 0; i < 12; i++) particles.smokePuff(V(mm.x - 3.5, 1 + Math.random() * 3, mm.z + (Math.random() - 0.5) * 6), 2.2, 0.3, 0.5);
  fx.debris.spawn(V(mm.x - 3.4, 2.5, mm.z), 30, new THREE.MeshStandardMaterial({ color: 0x9fb3bd, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.6 }), 0.16, 8);
  frog.root.position.set(mm.x - 6, H(mm.x - 6, mm.z), mm.z); frog.root.rotation.y = Math.PI / 2; frog.root.visible = true;
  animo.root.visible = true; animo.setPose(null);
  const ride = () => { animo.root.position.copy(frog.root.localToWorld(frog.seat.clone())); animo.root.rotation.y = frog.root.rotation.y; };
  S.ride = ride; g.updaters.add(ride);
  await frog.hopTo(V(mm.x + 1, H(mm.x + 1, mm.z), mm.z), 1.0, 3.5);
  audio.play('rockBreak', { volume: 0.7, rate: 0.6 }); rig.shake(0.6);
  frog.squash = 0.6;
  d.cut(V(mm.x + 8, 2.5, mm.z + 6), frog.root.position.clone().setY(3.2), 44);
  gwen.setPose('shock'); ben(g).setPose('shock');
  await d.say('Gwen', "That is NOT a normal frog!", gwen);
  gwen.setPose(null); ben(g).setPose(null);
  d.cut(animo.root.position.clone().add(V(3.2, 0.9, 1.6)), animo.root.position.clone().add(V(0, 1.4, 0)), 38);
  await d.say('Dr. Animo', "Behold! A humble amphibian, perfected by my Transmodulator!", animo);
  await d.say('Dr. Animo', "The Verities committee called my work 'unworthy'. Tonight, Washington will learn what it means to mock Dr. Animo!", animo);
  d.cut(V(mm.x + 5.5, 1.7, mm.z - 6.5), V(mm.x + 10.4, 1.45, mm.z - 3.6), 40);
  await d.say('Grandpa Max', "The zoo break-in… it was him. Everybody, get back!", max);
  await d.say('Ben', "Giant frog? I need something BIG. Really, really big.", ben(g));
  d.end();
  npcWalk(story, gwen, V(mm.x + 16, 0, mm.z - 12), 2.4); npcWalk(story, max, V(mm.x + 17, 0, mm.z - 10.5), 2.2);
  ui.objective('Use the Omnitrix');
  await every(story, () => (input.pressed('omni') ? { done: true } : { prompt: ['omni', 'Press the Omnitrix dial'] }));
  await transformTo(story, 'greymatter');
  // the fight: the frog leaps at him; when it lands it sits stunned for a moment — get underneath and go for the nerve
  ui.objective('Grey Matter: when the frog lands, get underneath it and hit its nerve cluster (0/3)');
  setTimeout(() => ui.toast('Grey Matter is tiny — but a genius'), 400);
  await d.say('Grey Matter', "Fascinating. Rana catesbeiana, grossly enlarged. The sciatic nerve cluster should be right… under… there.", player.char, { auto: 3200 });
  let hits = 0, cool = 1.2, busy = false, done = false;
  const frogHop = async () => {
    busy = true;
    const p = player.pos, f = frog.root.position;
    const dir = V(p.x - f.x, 0, p.z - f.z), dist = dir.length(); dir.normalize();
    const land = f.clone().addScaledVector(dir, Math.min(9, Math.max(2, dist - 0.6)));
    land.x = THREE.MathUtils.clamp(land.x, -11, 11); land.y = H(land.x, land.z);
    if (Math.random() < 0.35 && dist < 9) { // the tongue
      frog.root.rotation.y = Math.atan2(dir.x, dir.z);
      frog.lickAt(() => player.pos.clone().setY(player.pos.y + 0.25), 0.8);
      audio.play('whoosh', { volume: 0.4, rate: 1.6 });
      await sleep(400);
      if (player.pos.distanceTo(frog.root.localToWorld(frog.mouth.clone())) < 7 && Math.random() < 0.6) knock(story, frog.root.position, "Ew — tongue! Close one!");
      await sleep(700);
    } else {
      audio.play('whoosh', { volume: 0.4, rate: 0.6 });
      await frog.hopTo(land, 0.9, 3.0);
      audio.play('rockBreak', { volume: 0.55, rate: 0.5 }); rig.shake(0.45);
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; particles.smokePuff(land.clone().add(V(Math.cos(a) * 2.2, 0.2, Math.sin(a) * 2.2)), 1.2, 0.5, 0.3); }
      if (Math.hypot(player.pos.x - land.x, player.pos.z - land.z) < 1.2) knock(story, land, "Whoa! Nearly got squished!");
      frog.stun = 2.6;
      await sleep(2600);
    }
    busy = false; cool = 0.6 + Math.random() * 0.8;
  };
  player.onAttack = (form) => {
    if (form !== 'greymatter') return;
    player.attackCooldown = 0.6;
    player.char.playAction('throw', 0.4);
    const f = frog.root.position;
    if (frog.stun > 0 && Math.hypot(player.pos.x - f.x, player.pos.z - f.z) < 2.6) {
      hits++; frog.stun = 0; frog.squash = 0.55;
      audio.play('roar', { volume: 0.5, rate: 1.8 }); rig.shake(0.35);
      particles.burst(f.clone().setY(0.6), 30, [2.5, 2.6, 1.2], 5, 0.6, 0.06, 4);
      ui.objective(`Grey Matter: when the frog lands, get underneath it and hit its nerve cluster (${hits}/3)`);
      const quips = ["Bullseye! Er… nerve-eye.", "Basic biology, people!", "And THAT is why you study!"];
      story.bark('Grey Matter', quips[hits - 1], player.char);
    }
  };
  await every(story, (dt) => {
    story.omniTime = Math.max(30, story.omniTime - dt); ui.omni(true, story.omniTime / 120, 'GREY MATTER');
    ui.setMarker(frog.stun > 0 ? frog.root.position.clone().setY(1.2) : null);
    if (!busy && hits < 3) { cool -= dt; if (cool <= 0) frogHop(); }
    if (g.cheat && (g.cheatT = (g.cheatT || 0) + dt) > 8) { hits = 3; g.cheatT = 0; }
    if (hits >= 3 && !busy) done = true;
    if (done) return { done: true };
    const near = frog.stun > 0 && Math.hypot(player.pos.x - frog.root.position.x, player.pos.z - frog.root.position.z) < 2.6;
    return { prompt: near ? ['attack', 'Hit the nerve cluster'] : null };
  });
  player.onAttack = null; ui.setMarker(null); ui.objective(null);
  // the frog collapses and shrinks back; Animo flees
  d.begin({ skippable: false });
  const fp = frog.root.position.clone();
  g.updaters.delete(S.ride);
  d.cut(fp.clone().add(V(6, 2.4, 4)), fp.clone().setY(1.4), 44);
  audio.play('roar', { volume: 0.6, rate: 0.6 });
  animo.setPose(null); animo.root.position.set(fp.x + 2.6, H(fp.x + 2.6, fp.z + 1), fp.z + 1); animo.playAction('flinch', 0.5);
  await d.tween(1.6, (k) => { frog.body.rotation.z = k * 1.4; frog.root.scale.setScalar(1 - k * 0.92); });
  for (let i = 0; i < 8; i++) particles.smokePuff(fp.clone().setY(0.5), 1.5, 0.4, 0.4);
  frog.root.visible = false; frog.root.scale.setScalar(1); frog.body.rotation.z = 0;
  face(animo, player.pos);
  d.cut(animo.root.position.clone().add(V(-2.4, 1.6, 2.2)), animo.root.position.clone().setY(animo.root.position.y + 1.6), 38);
  await d.say('Dr. Animo', "Bested by a… a tiny grey… thing? No matter. The frog was merely a test.", animo);
  await d.say('Dr. Animo', "Tonight, at the Museum of Natural History, I will show the Verities what REAL genius looks like!", animo);
  // smoke bomb
  audio.play('explosion', { volume: 0.4, rate: 1.4 });
  for (let i = 0; i < 16; i++) particles.smokePuff(animo.root.position.clone().add(V((Math.random() - 0.5) * 2, Math.random() * 2, (Math.random() - 0.5) * 2)), 2.0, 0.2, 0.6);
  await d.wait(0.5); animo.root.visible = false;
  await d.wait(0.8);
  d.cut(player.pos.clone().add(V(0.9, 0.5, 0.9)), player.pos.clone().setY(player.pos.y + 0.35), 40);
  await d.say('Grey Matter', "The museum. And the Verities ceremony is tonight. He's going to crash the party.", player.char);
  d.end();
  await timeoutBack(story, 'greymatter');
}
const ben = (g) => g.player.forms.ben;

/** A near miss: knocked back, a flash, a shake. */
function knock(story, from, line) {
  const g = story.g, p = g.player;
  const dir = V(p.pos.x - from.x, 0, p.pos.z - from.z); if (dir.lengthSq() < 1e-4) dir.set(1, 0, 0); dir.normalize();
  p.vel.addScaledVector(dir, 9); p.vy = 4; p.grounded = false;
  g.ui.flash(0.5, 300, '#ffffff'); g.rig.shake(0.4); g.input.rumble(0.6, 250);
  if (line) story.bark(LABEL[p.formName] ? LABEL[p.formName].replace(/(\w)(\w*)/g, (m, a, b) => a + b.toLowerCase()) : 'Ben', line, p.char);
}

// ------------------------------------------------------------------ 4. the museum: the T-rex (Four Arms)
async function museum(story, S, fx) {
  const g = story.g, { director: d, ui, player, input, audio, particles, rig, world, gwen, max } = g, H = story.H;
  const O = MUSEUM_IN, trex = S.trex, animo = S.animo;
  // evening falls on the city; the museum front
  await ui.fade(1, 900);
  world.setDay(0.45); world.fog.density = 0.006; world.fog.color.set(0x7f8aa0);
  for (const f of S.fires || []) f.intensity = 0;
  player.setForm('ben');
  d.begin();
  d.cut(V(0, 3.0, Z(118)), V(0, 12, Z(185)), 50);
  ui.fade(0, 1200);
  ui.caption('That evening', 'The Museum of Natural History', 3000);
  await d.wait(3.2);
  // inside the hall
  await ui.fade(1, 600);
  // the exhibit: the mounted skeleton on its plinth, rope barrier round it; the living T-rex waits hidden
  trex.root.position.set(O.x - 2.5, 0, O.z - 14); trex.root.rotation.y = 0; trex.root.visible = false; trex.speed = 0; trex.frozen = true;
  S.skel.position.set(O.x - 2.5, S.city.plinthTop || 0.15, O.z - 14); S.skel.rotation.y = S.skelYaw ?? S.skel.rotation.y; S.skel.visible = true;
  if (S.city.exhibit) S.city.exhibit.visible = true;
  world.fog.density = 0.0012; world.fog.color.set(0x8c7c68);   // indoors: no street haze
  player.placeAt(O.x + 1, O.z + 8, Math.PI);
  place(gwen, O.x - 0.6, O.z - CITY_Z + 9, Math.PI, H); place(max, O.x + 2.4, O.z - CITY_Z + 9.6, Math.PI, H);
  animo.root.visible = true; animo.setPose(null); animo.root.position.set(O.x + 3, 0, O.z - 9); animo.root.rotation.y = -2.3;
  d.cut(V(O.x + 4, 1.6, O.z + 14), V(O.x - 1, 3.5, O.z - 10), 52);
  ui.fade(0, 900);
  await d.wait(1.0);
  { // three-shot from the entrance side, looking into the lit hall (not at the dark doors)
    const c = player.pos.clone().add(gwen.root.position).add(max.root.position).multiplyScalar(1 / 3);
    d.cut(c.clone().add(V(1.6, 1.55, 5.2)), c.clone().add(V(0, 1.15, 0)), 50);
  }
  await d.say('Gwen', "The ceremony hall's empty. Everybody must already be upstairs.", gwen);
  d.cut(V(O.x + 6, 1.8, O.z - 3), animo.root.position.clone().setY(1.7), 40);
  animo.setPose('point');
  await d.say('Dr. Animo', "Kings once walked this Earth. Mighty. Feared. Reduced to bones for children to gawk at.", animo);
  await d.say('Dr. Animo', "Rise, king of the tyrant lizards. RISE!", animo);
  // the Transmodulator beam: a green flash, the cast comes to life
  const L = world.fxLight2; L.color.setHex(0x7dff4a); L.position.copy(trex.root.position).setY(5); L.distance = 30;
  d.cut(V(O.x + 8, 3.5, O.z - 2), V(O.x - 2.5, 4, O.z - 14), 48);
  audio.omnitrixTransform();
  await d.tween(1.4, (k) => { L.intensity = 60 * k; particles.energy(trex.root.position.clone().setY(3 + Math.random() * 3), [0.8, 3, 0.6], 8, 1.2, 4); }, 'in');
  ui.flash(1, 700, '#c8ffb0'); L.intensity = 0;
  S.skel.visible = false; trex.root.visible = true; trex.frozen = false;      // bones become a living tyrant
  if (S.city.exhibitRopes) S.city.exhibitRopes.visible = false;                // it tramples the rope barrier
  trex.roar(); audio.play('roar', { volume: 1, rate: 0.55 }); rig.shake(0.9); g.input.rumble(1, 900);
  await d.wait(2.4);
  animo.setPose(null);
  d.cut(V(O.x + 1.4, 1.5, O.z + 6.4), V(O.x + 0.9, 1.3, O.z + 9.3), 44);
  gwen.setPose('shock');
  await d.say('Gwen', "It's ALIVE! Ben, do something!", gwen);
  gwen.setPose(null);
  await d.say('Grandpa Max', "Gwen, behind the pillar — now!", max);
  d.end();
  npcWalk(story, gwen, V(O.x - 7.2, 0, O.z + 10.5), 2.6); npcWalk(story, max, V(O.x - 7.0, 0, O.z + 8.6), 2.2);
  // Animo climbs onto the beast's back
  const back = () => { const p = trex.bones.hips.getWorldPosition(V(0, 0, 0)); animo.root.position.set(p.x, p.y + 0.4, p.z); animo.root.rotation.y = trex.root.rotation.y; };
  animo.setPose(null); g.updaters.add(back); S.back = back;
  ui.objective('Use the Omnitrix');
  await every(story, () => (input.pressed('omni') ? { done: true } : { prompt: ['omni', 'Press the Omnitrix dial'] }));
  await transformTo(story, 'fourarms');
  // the fight
  let hp = 6, busy = false, cool = 1.5, phase = 0;
  ui.objective(`Four Arms: knock out the T-rex (${6 - hp}/6)`);
  const headPos = () => trex.bones.head.getWorldPosition(V(0, 0, 0));
  const trexAI = async () => {
    busy = true;
    const p = player.pos, t = trex.root.position;
    const yaw = Math.atan2(p.x - t.x, p.z - t.z);
    if (Math.random() < 0.25) { trex.roar(); audio.play('roar', { volume: 0.8, rate: 0.6 }); rig.shake(0.4); await sleep(1800); }
    // turn and charge a few metres
    const from = t.clone(), dist = Math.hypot(p.x - t.x, p.z - t.z), go = Math.min(8, Math.max(0, dist - 4.5));
    const to = from.clone().add(V(Math.sin(yaw) * go, 0, Math.cos(yaw) * go));
    to.x = THREE.MathUtils.clamp(to.x, O.x - 5, O.x + 5); to.z = THREE.MathUtils.clamp(to.z, O.z - 22, O.z + 8);
    const y0 = trex.root.rotation.y;
    await d.tween(Math.max(0.6, go / 4), (k) => {
      trex.root.rotation.y = y0 + Math.atan2(Math.sin(yaw - y0), Math.cos(yaw - y0)) * Math.min(1, k * 2);
      trex.root.position.lerpVectors(from, to, k); trex.speed = go > 0.5 ? 4 : 0;
    }, 'inOut');
    trex.speed = 0;
    // snap
    trex.snap(); audio.play('rockBreak', { volume: 0.35, rate: 1.5 });
    await sleep(350);
    const hp2 = headPos();
    if (Math.hypot(hp2.x - player.pos.x, hp2.z - player.pos.z) < 3.2) knock(story, trex.root.position, "Hey! Watch the teeth!");
    await sleep(900);
    busy = false; cool = 0.8 + Math.random() * 1.0;
  };
  const hit = (strength) => {
    hp--; trex.playAction('roar');
    const h = headPos();
    particles.burst(h, 40, [2.8, 2.4, 1.6], 6, 0.6, 0.08, 4);
    audio.play('rockBreak', { volume: 0.9, rate: 0.7 }); rig.shake(0.5 * strength); g.input.rumble(0.9, 300);
    // stagger back
    const back = V(trex.root.position.x - player.pos.x, 0, trex.root.position.z - player.pos.z).normalize().multiplyScalar(1.6 * strength);
    const from = trex.root.position.clone(), to = from.clone().add(back);
    to.x = THREE.MathUtils.clamp(to.x, O.x - 5, O.x + 5); to.z = THREE.MathUtils.clamp(to.z, O.z - 22, O.z + 8);
    d.tween(0.4, (k) => trex.root.position.lerpVectors(from, to, k), 'out');
    ui.objective(`Four Arms: knock out the T-rex (${6 - hp}/6)`);
    const quips = ["Bad dino!", "Four fists beat two tiny arms!", "Who's extinct now?", "Sit! Stay!", "One more!"];
    if (hp > 0) story.bark('Four Arms', quips[5 - hp] || '', player.char);
  };
  player.onAttack = (form) => {
    if (form !== 'fourarms') return;
    player.attackCooldown = 0.55;
    player.char.playAction('throw', 0.45);
    audio.play('whoosh', { volume: 0.4, rate: 0.9 });
    const h = headPos(), body = trex.root.position;
    setTimeout(() => {
      const dH = Math.hypot(h.x - player.pos.x, h.z - player.pos.z), dB = Math.hypot(body.x - player.pos.x, body.z - player.pos.z);
      if ((dH < 4.2 || dB < 4.6) && hp > 0) hit(1);
    }, 220);
  };
  player.onLand = (form, vy) => {
    if (form !== 'fourarms' || vy < 7) return;
    rig.shake(0.6); audio.play('rockBreak', { volume: 0.7, rate: 0.5 });
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; particles.smokePuff(player.pos.clone().add(V(Math.cos(a) * 1.8, 0.2, Math.sin(a) * 1.8)), 1.2, 0.5, 0.3); }
    if (Math.hypot(trex.root.position.x - player.pos.x, trex.root.position.z - player.pos.z) < 5.5 && hp > 0) hit(1.5);
  };
  world.colliders.push(S.rexCol = { x: 0, z: 0, r: 1.6, top: 4 });
  await every(story, (dt) => {
    story.omniTime = Math.max(30, story.omniTime - dt); ui.omni(true, story.omniTime / 120, 'FOUR ARMS');
    // the T-rex's body is solid
    const hp3 = trex.bones.hips.getWorldPosition(V(0, 0, 0)); S.rexCol.x = hp3.x; S.rexCol.z = hp3.z;
    ui.setMarker(headPos().add(V(0, 1.2, 0)));
    if (!busy && hp > 0) { cool -= dt; if (cool <= 0) trexAI(); }
    if (g.cheat && (g.cheatT = (g.cheatT || 0) + dt) > 8) { hp = 0; g.cheatT = 0; }
    if (hp <= 0 && !busy) return { done: true };
    return { prompt: phase++ < 200 ? ['attack', 'Punch   ·   jump and land on it'] : null };
  });
  player.onAttack = null; player.onLand = null; ui.setMarker(null); ui.objective(null);
  world.colliders.splice(world.colliders.indexOf(S.rexCol), 1);
  // the T-rex topples; Animo jumps clear and whistles for his bird
  d.begin({ skippable: false });
  g.updaters.delete(S.back); animo.setPose(null);
  const tp = trex.root.position.clone();
  d.cut(tp.clone().add(V(9, 3.2, 5)), tp.clone().setY(2.5), 50);
  audio.play('roar', { volume: 0.9, rate: 0.45 });
  animo.root.position.set(tp.x + 3.5, 0, tp.z + 2); animo.playAction('flinch', 0.5);
  await d.tween(1.2, (k) => { trex.root.rotation.z = k * k * 1.45; trex.root.position.y = Math.sin(k * Math.PI) * 0.4; }, 'in');
  rig.shake(1.0); g.input.rumble(1, 600); audio.play('explosion', { volume: 0.6, rate: 0.5 });
  for (let i = 0; i < 20; i++) particles.smokePuff(tp.clone().add(V((Math.random() - 0.5) * 8, 0.4, (Math.random() - 0.5) * 6)), 2, 0.3, 0.4);
  trex.speed = 0;
  face(animo, player.pos);
  d.cut(animo.root.position.clone().add(V(-2.6, 1.6, 2.4)), animo.root.position.clone().setY(1.6), 38);
  await d.say('Dr. Animo', "Insufferable creature! Very well — if I cannot have my award, I will have a hostage!", animo);
  // the bird swoops down through the hall and takes Gwen
  const bird = S.bird;
  bird.root.visible = true; bird.flap = 1.4;
  const gw = gwen.root.position.clone();
  const p0 = V(O.x, 18, O.z - 20), p1 = gw.clone().add(V(0, 2.4, 0)), p2 = V(O.x + 2, 22, O.z + 4);
  d.cut(gw.clone().add(V(6.5, 1.3, -2.5)), gw.clone().setY(gw.y + 1.7), 55); // low: Gwen and the swooping bird sit above the dialogue box
  gwen.setPose('shock'); audio.play('roar', { volume: 0.7, rate: 1.7 });
  await d.tween(1.6, (k) => { bird.root.position.lerpVectors(p0, p1, k); bird.root.rotation.y = Math.atan2(p1.x - p0.x, p1.z - p0.z); });
  S.carry = () => { const t = bird.talons(V(0, 0, 0)); gwen.root.position.set(t.x, t.y - 1.45, t.z); gwen.root.rotation.y = bird.root.rotation.y; };
  g.updaters.add(S.carry);
  await d.say('Gwen', "BEN! HELP!", gwen, { auto: 1300 });
  animo.root.visible = false; // he rides off on its back
  await d.tween(1.8, (k) => { bird.root.position.lerpVectors(p1, p2, k); }, 'in');
  bird.root.visible = false;
  d.cut(V(player.pos.x + 4, 3, player.pos.z + 4), player.pos.clone().setY(2.6), 46);
  await d.say('Grandpa Max', "It's heading for the roof! Ben — go!", max);
  d.end();
  await timeoutBack(story, 'fourarms');
  trex.root.visible = false;
}

// ------------------------------------------------------------------ 5. Stinkfly vs the bird, over the avenue
async function birdChase(story, S, fx) {
  const g = story.g, { director: d, ui, player, input, audio, particles, rig, world, gwen, max } = g, H = story.H;
  const bird = S.bird, animo = S.animo;
  S.city.traffic?.setMode('flow'); if (S.city.cordon) S.city.cordon.visible = false;
  if (!S.carry) { // started here (debug)
    S.carry = () => { const t = bird.talons(V(0, 0, 0)); gwen.root.position.set(t.x, t.y - 1.45, t.z); gwen.root.rotation.y = bird.root.rotation.y; };
    g.updaters.add(S.carry); gwen.root.visible = true; gwen.setPose('shock');
  }
  world.setDay(0.45); world.fog.density = 0.005; world.fog.color.set(0x7f8aa0);
  // out on the museum steps
  player.setForm('ben'); player.placeAt(0, Z(163), Math.PI);
  ui.objective('Use the Omnitrix');
  bird.root.visible = true;
  // it circles above the avenue (kept between the buildings, so the chase stays in the open)
  const C = V(0, 26, Z(70)); let ang = 0;
  const fly = (dt) => {
    ang += dt * 0.22;
    const x = Math.sin(ang) * 5.5, z = Math.cos(ang) * 60;
    bird.root.rotation.y = Math.atan2(Math.cos(ang) * 5.5, -Math.sin(ang) * 60);
    bird.root.position.set(C.x + x, C.y + Math.sin(ang * 2.1) * 4, C.z + z);
  };
  S.fly = fly; g.updaters.add(fly);
  // Animo rides the bird
  animo.root.visible = true; animo.setPose(null);
  const ride = () => { animo.root.position.copy(bird.root.position).add(V(0, 0.3, 0)); animo.root.rotation.y = bird.root.rotation.y; };
  S.ride2 = ride; g.updaters.add(ride);
  await every(story, () => (input.pressed('omni') ? { done: true } : { prompt: ['omni', 'Press the Omnitrix dial'] }));
  await transformTo(story, 'stinkfly');
  // flight + slime: hit the bird four times and it lets go of Gwen
  ui.objective(`Stinkfly: slime the bird (0/4)   ·   ${g.input.device === 'touch' ? 'tap Jump to climb' : 'hold jump to climb'}`);
  setTimeout(() => ui.toast('Fly: move with the camera · jump to climb · interact to dive'), 400);
  let hits = 0;
  const target = { pos: bird.root.position, aimH: 0, alive: true };
  player.aimTargets = [target];
  const slimeMat = new THREE.MeshStandardMaterial({ color: 0x9adf3a, emissive: 0x3a6a10, roughness: 0.3 });
  const blobs = [];
  player.onAttack = (form, rig2, tap) => {
    if (form !== 'stinkfly') return;
    player.attackCooldown = 0.35;
    player.char.playAction('spit', 0.4);
    audio.play('whoosh', { volume: 0.4, rate: 1.9 });
    const from = player.char.bones.head.getWorldPosition(V(0, 0, 0));
    const to = player.aimPoint(rig2, tap);
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), slimeMat); m.position.copy(from); world.scene.add(m);
    blobs.push({ m, v: to.sub(from).normalize().multiplyScalar(38), life: 2.5 });
  };
  await every(story, (dt) => {
    story.omniTime = Math.max(30, story.omniTime - dt); ui.omni(true, story.omniTime / 120, 'STINKFLY');
    ui.setMarker(bird.root.position.clone().add(V(0, 2.5, 0)));
    for (let i = blobs.length - 1; i >= 0; i--) {
      const b = blobs[i]; b.life -= dt; b.v.y -= 4 * dt; b.m.position.addScaledVector(b.v, dt);
      if (Math.random() < 0.5) particles.burst(b.m.position, 1, [0.7, 1.6, 0.25], 0.5, 0.3, 0.05, 2);
      if (b.m.position.distanceTo(bird.root.position) < 3.2) {
        hits++; b.life = 0;
        particles.burst(b.m.position, 40, [0.8, 2, 0.3], 6, 0.7, 0.08, 3);
        audio.play('roar', { volume: 0.6, rate: 1.9 }); rig.shake(0.25);
        bird.flap = 2.2; setTimeout(() => { bird.flap = 1; }, 900);
        ui.objective(`Stinkfly: slime the bird (${hits}/4)   ·   ${g.input.device === 'touch' ? 'tap Jump to climb' : 'hold jump to climb'}`);
      }
      if (b.life <= 0) { world.scene.remove(b.m); blobs.splice(i, 1); }
    }
    if (g.cheat && (g.cheatT = (g.cheatT || 0) + dt) > 8) { hits = 4; g.cheatT = 0; }
    if (hits >= 4) return { done: true };
    return { prompt: ['attack', 'Spit slime'] };
  });
  for (const b of blobs) world.scene.remove(b.m);
  player.onAttack = null; player.aimTargets = null; ui.setMarker(null); ui.objective(null);
  // the bird lets go — catch her!
  d.begin({ skippable: false });
  g.updaters.delete(S.carry); g.updaters.delete(S.fly);
  const drop = gwen.root.position.clone();
  d.cut(drop.clone().add(V(-Math.sign(drop.x || 1) * 5, -2.5, 7)), drop.clone().add(V(0, 0.8, 0)), 52);
  await d.say('Gwen', "AAAAH!", gwen, { auto: 900 });
  const catchAt = drop.clone().add(V(0, -12, 0));
  player.pos.copy(catchAt).add(V(4, -1, 3)); player._sync();
  await Promise.all([
    d.tween(1.0, (k) => { gwen.root.position.lerpVectors(drop, catchAt, k * k); }, 'linear'),
    d.tween(1.0, (k) => { player.pos.lerpVectors(catchAt.clone().add(V(4, -1, 3)), catchAt.clone().add(V(0, -1.2, 0)), k); player._sync(); }, 'out'),
  ]);
  S.held = () => { gwen.root.position.copy(player.pos).add(V(0, -0.9, 0)); gwen.root.rotation.y = player.yaw; };
  g.updaters.add(S.held);
  d.cut(player.pos.clone().add(V(-Math.sign(player.pos.x || 1) * 1.2, -1.0, 4.8)), player.pos.clone().setY(player.pos.y - 0.4), 46); // looks down the avenue, sky behind
  await d.say('Stinkfly', "Gotcha! Uh… sorry about the smell.", player.char);
  await d.say('Gwen', "You saved me. I am NOT saying thank you to a giant bug. …Thank you.", gwen);
  // Animo, slimed: the bird crash-lands him on the museum steps
  bird.flap = 0.6;
  const steps = V(4, H(4, Z(172)), Z(172));
  g.updaters.delete(S.ride2);
  await d.tween(2.2, (k) => { bird.root.position.lerpVectors(bird.root.position.clone(), steps.clone().add(V(0, 1.5, 0)), k * 0.2); animo.root.position.copy(bird.root.position).add(V(0, 0.3, 0)); });
  bird.root.visible = false; animo.root.visible = true; animo.setPose(null);
  animo.root.position.copy(steps); animo.root.rotation.y = Math.PI;
  // land everyone on the steps
  g.updaters.delete(S.held);
  player.placeAt(0, Z(166), 0); gwen.setPose(null); place(gwen, -1.4, 165.4, 0, H);
  place(max, 2.0, 164.5, 0.3, H);
  d.cut(V(0.6, 1.7, Z(167.2)), V(4, 1.55, Z(172)), 40);
  await d.say('Dr. Animo', "No… my Transmodulator is clogged with — with SLIME! Do you have any idea what you've done?!", animo);
  d.cut(V(4.8, 1.8, Z(174)), V(2, 1.5, Z(164.5)), 40);
  await d.say('Grandpa Max', "Saved the city from a mad scientist, by the look of it. The police are on their way, Doctor.", max);
  d.cut(V(0.9, 1.9, Z(167.8)), V(4, 1.7, Z(172)), 34);
  await d.say('Dr. Animo', "Mark my words — the world will recognise my genius! I DESERVED that award!", animo);
  // sirens: red and blue light washing over the steps
  const red = new THREE.PointLight(0xff2a2a, 0, 30, 1.5), blue = new THREE.PointLight(0x2a5aff, 0, 30, 1.5);
  red.position.set(-6, 2, Z(150)); blue.position.set(6, 2, Z(150)); world.scene.add(red, blue);
  let st = 0; const siren = (dt) => { st += dt; red.intensity = Math.max(0, Math.sin(st * 9)) * 40; blue.intensity = Math.max(0, -Math.sin(st * 9)) * 40; };
  g.updaters.add(siren);
  for (let i = 0; i < 6; i++) setTimeout(() => audio.beep(i % 2 ? 960 : 720, 0.35, 0.05, 'sawtooth'), i * 380);
  await d.wait(1.6);
  await timeoutBack(story, 'stinkfly');
  d.begin();
  d.cut(V(-2.6, 1.5, Z(163)), player.pos.clone().setY(player.pos.y + 1.2), 42);
  await d.say('Gwen', "So. Still think Washington's boring?", gwen);
  await d.say('Ben', "Giant frogs, a living T-rex, a mad scientist on a mutant bird? This place rules.", player.char);
  await d.say('Grandpa Max', "Let's get back to the Rust Bucket. I think we've seen enough history for one day.", max);
  g.updaters.delete(siren); world.scene.remove(red, blue);
  animo.root.visible = false;
  d.end();
}

/** Debug entry: jump straight to a part of the chapter. */
export async function debug(story, part) {
  await chapter3(story, part);
}
