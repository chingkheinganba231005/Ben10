// Chapter 3 — "Washington B.C." (episode 2, paraphrased): in Washington, Ben saves a father and son from a burning
// building. Dr. Animo, snubbed by the Verities science awards, attacks the M-Mart on a giant mutant frog (Ben gets
// Grey Matter instead of something big), then brings a museum T-rex back to life (Four Arms), and his mutant bird
// carries Gwen off over the city (Stinkfly). Animo is caught and never gets his award.
import * as THREE from 'three';
import { Character } from '../characters/character.js';
import { loadForms } from './forms.js';
import { guard } from '../core/loadguard.js';
import { loadCity, CITY_Z, MUSEUM_IN } from '../world/city.js';
import { every, transformTo, timeoutBack, Debris, clearCut, LABEL } from './chapter2b.js';
import { npcWalk } from './chapter2.js';
import { boom } from './chapter2c.js';
import { impact, splat } from '../fx/impact.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const Z = (lz) => CITY_Z + lz;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ loading
let _p = null;
export function preload(g, say) {
  if (_p) return _p;
  _p = (async () => {
    const first = loadCity(g, say); if (g.world.quality < 1) await first; // tablets: one big thing at a time
    if (g.world.quality < 1) { guard.step('Calling the actors…'); say?.('Calling the actors…'); }
    const [city, animoV, dadV, kidV, frog, bird, trex] = await Promise.all([
      first, g.assets.vrm('animo.vrm'), g.assets.vrm('cash.vrm'), g.assets.vrm('jt.vrm'),
      import('../characters/creatures.js').then((m) => m.loadFrog(g.assets)),
      import('../characters/creatures.js').then((m) => m.loadBird(g.assets)),
      import('../characters/trex.js').then((m) => m.loadTRex(g.assets, { length: 10 })),
      loadForms(g, ['stinkfly', 'fourarms', 'greymatter']),
    ]);
    const animo = new Character(animoV, { name: 'Dr. Animo', height: 1.95, fullHeight: true, groundSnap: true });
    // the trapped father and son: two CC0 VRoid bodies again, re-dressed so they don't read as the bullies
    const dad = new Character(dadV, { name: 'Father', height: 1.78, fullHeight: true, groundSnap: true });
    const kid = new Character(kidV, { name: 'Boy', height: 1.2, fullHeight: true, groundSnap: true });
    recolor(dad, /Tops/, 0x3f5d7a); recolor(dad, /Hair/, 0x3a2a1e); recolor(kid, /Tops/, 0xc2462e); recolor(kid, /Hair/, 0x5a3b22);
    const extra = [animo, dad, kid, frog, bird, trex];
    for (const c of extra) { c.root.visible = false; g.scene.add(c.root); g.extra.push(c); }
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
    guard.done(20000); return (g.ch3S = { city, animo, dad, kid, frog, bird, trex, skel });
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
  let ready = false; if (_p) { _p.then(() => { ready = true; }, () => {}); await new Promise((r) => setTimeout(r, 50)); }
  const card = !ready;
  if (card) { // still loading: say so on the black screen instead of a silent pause
    await g.ui.fade(1, 400);
    g.ui.caption('CHAPTER 3', 'Loading Washington B.C.…', 0);
  }
  g.hold = card; // nothing to draw behind the card: the whole processor goes into loading (and the forest makes room for the city)
  const S = await preload(g, (m) => { if (g.hold) g.ui.caption('CHAPTER 3', m, 0); }).finally(() => { g.hold = false; });
  if (card) { g.ui.hideCaption(); if (from) g.ui.fade(0, 600); } // (jumping straight to a later part: no arrival fade-in)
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

/** Park the Rust Bucket at (x, z) in city coordinates with its nose turned to `yaw` (0 = north), or take it away (x = null). */
export function parkVan(g, S, x, z = 0, yaw = 0) {
  const { world } = g, city = S.city;
  S.rv ||= world.rv.clone();
  if (S.rvCol) { world.collision.remove(S.rvCol); S.rvCol = null; }
  city.standing = [];
  S.rv.visible = x !== null;
  if (x === null) return;
  if (!S.rv.parent) world.scene.add(S.rv);
  S.rv.position.set(x, 0, Z(z)); S.rv.rotation.set(0, yaw - Math.PI / 2, 0); // the model's nose is +x
  const s = Math.sin(yaw), c = Math.cos(yaw);
  world.colliders.push(S.rvCol = { x, z: Z(z), ux: s, uz: c, hx: 4.6, hz: 1.35, top: 3.5 });
  city.standing = [-3, 0, 3].map((d) => ({ x: x + s * d, y: 0, z: z + c * d, r: 1.6, still: true }));
}

/** Enter the city: hide the forest, park the Rust Bucket, put everyone on the street. */
async function setupCity(story, S) {
  const g = story.g, { world, player, gwen, max } = g, H = story.H;
  S.city.enter(); g.city = S.city;
  S.city.walkers = [gwen, max, S.dad, S.kid, S.animo];
  S.city.closeStreet(true); S.city.traffic.setMode('flow'); // the block around the Rust Bucket is closed to cars; the city goes on around it
  S.city.people([{ x: -2, z: -128, r: 42 }, { x: -9, z: -152, r: 20 }], [[-9.2, -113.4, 1.7], [-10.6, -112.5, 1.75], [-8.9, -108.2, 2.0], [-10.9, -107.4, 1.9], [-10.0, -103.6, 2.2], [8.6, -98.6, 2.9], [9.9, -97.6, 3.05], [-9.4, -99.2, 2.4]]); // the town goes about its day; a few stop and watch the smoke
  parkVan(g, S, -6.35, -150, 0); // along the west kerb; the family stands on the pavement ahead of its nose
  player.setForm('ben'); player.placeAt(-10.7, Z(-142.6), 2.95);
  for (const c of [gwen, max]) { c.setPose(null); c.sitW = 0; c.seatProp = null; c.heldProp = null; c.lookAt(null); }
  place(gwen, -9.1, -143.4, -1.1, H); place(max, -10.3, -145.0, -0.17, H);
}

// ------------------------------------------------------------------ 1. arrival
async function arrive(story, S) {
  const g = story.g, { director: d, ui, audio, gwen, max, player } = g, H = story.H;
  await ui.fade(1, 900);
  await setupCity(story, S);
  S.city.closeStreet(false); lightFire(story, S, true);
  g.compileAll?.(); // compile the city's shaders while the screen is black, not mid-shot
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  d.begin();
  audio.stopMusic();
  const fire = S.city.spots.fire;
  d.cut(V(0, 70, Z(-214)), V(5, 8, Z(-106)), 46);
  ui.fade(0, 1500);
  ui.caption('CHAPTER 3', 'Washington B.C.', 4200);
  d.move(V(-4, 27, Z(-184)), V(fire.front - 1, 9, fire.z), 7, { fov: 44 });
  await d.wait(6.2);
  ui.hideCaption();
  const ben = player.char;
  S.city.closeStreet(true);
  d.cut(V(-5.0, 1.5, Z(-140.6)), V(-10.2, 0.78, Z(-143.9)), 40);   // from the street: all three on the pavement, the Rust Bucket's nose beside them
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
  d.cut(V(-9.5, 1.5, Z(-140.9)), V(-10.2, 0.98, Z(-145.0)), 36);   // past Ben's shoulder to Max
  await d.say('Grandpa Max', "The fire trucks are still blocks away. Kids, stay back — I'll—", max);
  ben.setPose('watch'); d.cut(V(-9.4, 1.2, Z(-144.7)), V(-10.7, 0.82, Z(-142.6)), 40);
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
    const drawing = near && (input.held('interact') || S.absorbing === near);
    if (drawing !== S.drawing) { S.drawing = drawing; player.char.setPose(drawing ? 'absorb' : null); player.rooted = drawing; }
    if (drawing) {
      near.f.intensity = Math.max(0, near.f.intensity - dt * 0.7);
      // he turns to the fire, arms out; the flames stream in a spiral into his palms
      player.yaw = Math.atan2(near.pos.x - player.pos.x, near.pos.z - player.pos.z); player._sync();
      const hands = player.char.boneWorld('rightHand', V(0, 0, 0)).add(player.char.boneWorld('leftHand', V(0, 0, 0))).multiplyScalar(0.5);
      if (Math.random() < dt * 12) particles.energy(near.pos.clone().setY(1), [2, 0.8, 0.2], 2, 0.4, 2);
      S.absT = (S.absT || 0) + dt;
      for (let i = 0; i < 2; i++) {
        const k = Math.random(), sw = Math.sin(k * Math.PI) * 0.6, a = S.absT * 9 + k * 12;
        const p = near.pos.clone().setY(near.pos.y + 0.8).lerp(hands, k * k).add(V(Math.cos(a) * sw, Math.sin(a) * sw * 0.6, Math.sin(a) * sw));
        particles.flame(p, 0.3 - k * 0.16, 0.1);
      }
      if (Math.random() < dt * 4) particles.burst(hands, 1, [1.6, 0.7, 0.2], 0.8, 0.25, 0.05, 0);
      S.fireLight.intensity *= 0.6 + 0.4 * near.f.intensity; // the doorway dims as he drinks the fire in
      if (Math.random() < dt * 3) audio.play('flameBurst', { volume: 0.25, rate: 1.3 });
      if (near.f.intensity <= 0.02) {
        near.alive = false; near.f.intensity = 0; left--;
        audio.play('flameRoar', { volume: 0.5, rate: 1.2 }); rig.shake(0.2);
        ui.objective(`Heatblast: absorb the flames around the doorway (${3 - left}/3)`); next();
      }
    }
    if (g.cheat && (g.cheatT = (g.cheatT || 0) + dt) > 6) { left = 0; g.cheatT = 0; }
    if (left <= 0) return { done: true };
    return { prompt: near && !drawing && S.absorbing !== near ? ['interact', input.device === 'touch' ? 'Tap to absorb the flames' : 'Hold to absorb the flames'] : null };
  });
  ui.setMarker(null); ui.objective(null);
  if (S.drawing) { S.drawing = false; player.char.setPose(null); player.rooted = false; }
  // lift the beam and lead them out
  d.begin({ skippable: false });
  const pp = player.pos.clone();
  world.collision.remove(S.ringCol);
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
  S.city.cordon.visible = true;   // police have closed the block
  S.city.people([{ x: -2, z: -120, r: 62 }]); // and sent everybody away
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
  animo.root.visible = true; animo.setPose('ride');
  const ride = () => { animo.root.position.copy(frog.root.localToWorld(frog.seat.clone())); animo.root.rotation.y = frog.root.rotation.y; };
  S.ride = ride; g.updaters.add(ride);
  await frog.hopTo(V(mm.x + 1, H(mm.x + 1, mm.z), mm.z), 1.0, 3.5);
  audio.play('rockBreak', { volume: 0.7, rate: 0.6 }); rig.shake(0.6);
  frog.squash = 0.6;
  d.cut(V(mm.x + 8, 2.5, mm.z + 6), frog.root.position.clone().setY(3.2), 44);
  gwen.setPose('shock'); ben(g).setPose('shock');
  await d.say('Gwen', "That is NOT a normal frog!", gwen);
  gwen.setPose(null); ben(g).setPose(null);
  d.cut(animo.root.position.clone().add(V(3.4, 1.0, 1.7)), animo.root.position.clone().add(V(0, 0.42, 0)), 40);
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
  // the fight: the frog leaps at him; when it lands it sits stunned for a few seconds — a glowing spot under its belly
  // shows the nerve cluster. Get under it and strike: Grey Matter springs up and zaps it. Three strikes.
  ui.objective('Grey Matter: wait for the frog to land, then strike the glowing nerve under its belly');
  setTimeout(() => ui.toast('Grey Matter is tiny — but a genius'), 400);
  await d.say('Grey Matter', "Fascinating. Rana catesbeiana, grossly enlarged. The sciatic nerve cluster should be right… under… there.", player.char, { auto: 3200 });
  const NEEDED = 3; let hits = 0, cool = 1.2, busy = false, done = false, nag = 0, clock = 0;
  const STUN = 3.6, REACH = 3.4;
  ui.boss('MUTANT FROG', 1, 'Wait for it to land…');
  // the weak spot: a pulsing glow under the belly, and a ring on the ground showing how close to get
  const glowTex = (await import('./space.js')).glowTexture();
  const nerve = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(0.6, 2.4, 3.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  nerve.visible = false; world.scene.add(nerve);
  const zone = new THREE.Mesh(new THREE.RingGeometry(REACH - 0.25, REACH, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 2, 2.6), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
  zone.rotation.x = -Math.PI / 2; zone.visible = false; world.scene.add(zone);
  const belly = () => frog.root.localToWorld(V(0, frog.height * 0.22, frog.length * 0.05));
  const frogHop = async () => {
    busy = true;
    const p = player.pos, f = frog.root.position;
    const dir = V(p.x - f.x, 0, p.z - f.z), dist = dir.length(); dir.normalize();
    const land = f.clone().addScaledVector(dir, Math.min(9, Math.max(2, dist - 0.6)));
    land.x = THREE.MathUtils.clamp(land.x, -11, 11); land.y = H(land.x, land.z);
    if (Math.random() < 0.3 && dist < 9) { // the tongue
      frog.root.rotation.y = Math.atan2(dir.x, dir.z);
      frog.lickAt(() => player.pos.clone().setY(player.pos.y + 0.25), 0.8);
      audio.play('whoosh', { volume: 0.4, rate: 1.6 });
      await sleep(400);
      if (player.pos.distanceTo(frog.root.localToWorld(frog.mouth.clone())) < 7 && Math.random() < 0.6) knock(story, frog.root.position, "Ew — tongue! Close one!");
      await sleep(700);
    } else {
      ui.boss('MUTANT FROG', 1 - hits / NEEDED, 'Wait for it to land…');
      audio.play('whoosh', { volume: 0.4, rate: 0.6 });
      await frog.hopTo(land, 0.9, 3.0);
      audio.play('rockBreak', { volume: 0.55, rate: 0.5 }); rig.shake(0.45);
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; particles.smokePuff(land.clone().add(V(Math.cos(a) * 2.2, 0.2, Math.sin(a) * 2.2)), 1.2, 0.5, 0.3); }
      if (Math.hypot(player.pos.x - land.x, player.pos.z - land.z) < 1.2) knock(story, land, "Whoa! Nearly got squished!");
      frog.stun = STUN;
      ui.boss('MUTANT FROG', 1 - hits / NEEDED, 'STUNNED — GET UNDER IT AND STRIKE!');
      const t0 = clock; while (clock - t0 < STUN && frog.stun > 0) await sleep(50);
      frog.stun = 0;
    }
    busy = false; cool = 0.5 + Math.random() * 0.7;
  };
  player.onAttack = (form) => {
    if (form !== 'greymatter' || done || hits >= NEEDED) return; // it's over after the last hit
    player.attackCooldown = 0.5;
    const f = frog.root.position, dist = Math.hypot(player.pos.x - f.x, player.pos.z - f.z);
    if (dist < 7) { player.yaw = Math.atan2(f.x - player.pos.x, f.z - player.pos.z); player._sync(); }
    if (frog.stun > 0 && dist < REACH) {
      // spring up into the belly and zap the nerve
      hits++; frog.stun = 0;
      player.char.playAction('zap', 0.45); player.vy = 6.5; player.grounded = false;
      const at = belly();
      setTimeout(() => {
        impact(g, at, { color: [0.6, 1.6, 2.2], size: 2.2, stop: 0.1, shake: 0.5 });
        g.particles.energy?.(at, [0.6, 2.2, 3], 14, 0.6, 3);
        audio.play('roar', { volume: 0.6, rate: 1.9 }); audio.beep?.(1400, 0.06, 0.12, 'square');
        frog.squash = 0.5; frog.stun = 0; frog.hitT = 0.6; // convulse
        ui.boss('MUTANT FROG', 1 - hits / NEEDED, hits < NEEDED ? 'Wait for it to land…' : '');
        ui.objective(`Grey Matter: strike the nerve cluster (${hits}/${NEEDED})`);
        story.bark('Grey Matter', ["Bullseye! Er… nerve-eye.", "Basic biology, people!", "And THAT is why you study!"][hits - 1], player.char);
      }, 200);
    } else if (dist < 5.5) {
      // too early (or not under it): a feeble bonk, and a hint
      player.char.playAction('jab', 0.35);
      setTimeout(() => impact(g, frog.root.localToWorld(V(0, frog.height * 0.4, frog.length * 0.3)), { color: [0.7, 0.7, 0.7], size: 0.6, stop: 0, shake: 0.08, ring: false, sparks: 8, rumble: 0.2 }), 140);
      if (clock - nag > 3) { nag = clock; story.bark('Grey Matter', frog.stun > 0 ? 'Closer — I need to be right under it!' : "Its hide is too thick. I have to wait until it lands!", player.char); }
    }
  };
  let endT = 0;
  await every(story, (dt) => {
    clock += dt;
    story.omniTime = Math.max(30, story.omniTime - dt); ui.omni(true, story.omniTime / 120, 'GREY MATTER');
    const stunned = frog.stun > 0;
    nerve.visible = zone.visible = stunned;
    if (stunned) {
      const pulse = 0.5 + 0.5 * Math.sin(clock * 9);
      nerve.position.copy(belly()); nerve.scale.setScalar(0.9 + pulse * 0.6); nerve.material.opacity = 0.6 + pulse * 0.4;
      zone.position.set(frog.root.position.x, frog.root.position.y + 0.06, frog.root.position.z); zone.material.opacity = 0.25 + pulse * 0.35;
      if (Math.random() < dt * 8) particles.burst(frog.root.position.clone().setY(frog.root.position.y + frog.height * 1.05), 1, [2.2, 2.2, 0.6], 0.6, 0.5, 0.06, -0.5); // dizzy sparkles
    }
    ui.setMarker(stunned ? belly().setY(frog.root.position.y + frog.height + 0.6) : null);
    if (!busy && hits < NEEDED) { cool -= dt; if (cool <= 0) frogHop(); }
    if (g.cheat && (g.cheatT = (g.cheatT || 0) + dt) > 8) { hits = NEEDED; g.cheatT = 0; }
    if (hits >= NEEDED && !busy && (endT += dt) > 0.6) done = true; // the last hit lands (and empties the bar) before the fight ends
    if (done) return { done: true };
    const near = stunned && Math.hypot(player.pos.x - frog.root.position.x, player.pos.z - frog.root.position.z) < REACH;
    const touch = g.input.device === 'touch';
    return { prompt: near ? ['attack', touch ? 'Tap to zap the nerve!' : 'Zap the nerve!'] : stunned ? ['attack', 'Run under the frog!'] : null };
  });
  nerve.removeFromParent(); zone.removeFromParent(); ui.boss(null);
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
  parkVan(g, S, null); S.city.cordon.visible = false; S.city.closeStreet(false); S.city.setTime('dusk'); S.city.people([{ x: 0, z: 150, r: 9 }]);
  for (const f of S.fires || []) f.intensity = 0;
  if (S.fireLight) { world.scene.remove(S.fireLight); S.fireLight = null; }
  player.setForm('ben');
  d.begin();
  d.cut(V(0, 3.0, Z(118)), V(0, 12, Z(185)), 50);
  g.compileAll?.();
  ui.fade(0, 1200);
  ui.caption('That evening', 'The Museum of Natural History', 3000);
  await d.wait(3.2);
  // inside the hall
  await ui.fade(1, 600);
  S.city.setPlace('hall');
  // the exhibit: the mounted skeleton on its plinth, rope barrier round it; the living T-rex waits hidden
  trex.root.position.set(O.x - 2.5, 0, O.z - 14); trex.root.rotation.y = 0; trex.root.visible = false; trex.speed = 0; trex.frozen = true;
  S.skel.position.set(O.x - 2.5, S.city.plinthTop || 0.15, O.z - 14); S.skel.rotation.y = S.skelYaw ?? S.skel.rotation.y; S.skel.visible = true;
  if (S.city.exhibit) S.city.exhibit.visible = true;
  player.placeAt(O.x + 1, O.z + 8, Math.PI);
  place(gwen, O.x - 0.6, O.z - CITY_Z + 9, Math.PI, H); place(max, O.x + 2.4, O.z - CITY_Z + 9.6, Math.PI, H);
  animo.root.visible = true; animo.setPose(null); animo.root.position.set(O.x + 3, 0, O.z - 9); animo.root.rotation.y = -2.3;
  d.cut(V(O.x + 4, 1.6, O.z + 14), V(O.x - 1, 3.5, O.z - 10), 52);
  g.compileAll?.();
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
  d.cut(V(O.x + 1.5, 1.45, O.z + 5.4), V(O.x + 0.9, 0.78, O.z + 9.3), 46);
  gwen.setPose('shock');
  await d.say('Gwen', "It's ALIVE! Ben, do something!", gwen);
  gwen.setPose(null);
  await d.say('Grandpa Max', "Gwen, behind the pillar — now!", max);
  d.end();
  npcWalk(story, gwen, V(O.x - 7.2, 0, O.z + 10.5), 2.6); npcWalk(story, max, V(O.x - 7.0, 0, O.z + 8.6), 2.2);
  // Animo climbs onto the beast's back
  const back = () => { const p = trex.bones.hips.getWorldPosition(V(0, 0, 0)); animo.root.position.set(p.x, p.y + 0.4, p.z); animo.root.rotation.y = trex.root.rotation.y; };
  animo.setPose('ride'); g.updaters.add(back); S.back = back;
  ui.objective('Use the Omnitrix');
  await every(story, () => (input.pressed('omni') ? { done: true } : { prompt: ['omni', 'Press the Omnitrix dial'] }));
  await transformTo(story, 'fourarms');
  // ---- the fight: a brawl. Punch combos (the fourth blow is a haymaker), jump-slams, a health bar; at two-thirds and
  // one-third health the T-rex is knocked off its feet, lies stunned (punches do extra damage) and gets back up.
  // It fights back with a telegraphed bite (head pulls back, jaw opens), a tail sweep and a short charge.
  const MAXHP = 100; let hp = MAXHP, busy = false, cool = 1.6, phase = 0, down = 0, downs = 0, combo = 0, lastPunch = -9, clock = 0;
  const tr = trex.root;
  ui.objective('Four Arms: take down the T-rex');
  ui.boss('T-REX', 1);
  const headPos = () => trex.bones.head.getWorldPosition(V(0, 0, 0));
  const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const clampArena = (v) => { v.x = THREE.MathUtils.clamp(v.x, O.x - 5, O.x + 5); v.z = THREE.MathUtils.clamp(v.z, O.z - 22, O.z + 8); return v; };
  const turnTo = (p, k = 1) => { const y = Math.atan2(p.x - tr.position.x, p.z - tr.position.z), y0 = tr.rotation.y; tr.rotation.y = y0 + Math.atan2(Math.sin(y - y0), Math.cos(y - y0)) * k; };
  const knockDown = async () => { // off its feet, on its side
    busy = true; down = 1; downs++;
    const side = Math.sign(Math.sin(player.yaw - tr.rotation.y)) || 1;
    audio.play('roar', { volume: 0.9, rate: 0.5 });
    await d.tween(0.7, (k) => { tr.rotation.z = side * k * k * 1.35; tr.position.y = Math.sin(k * Math.PI) * 0.5; }, 'in');
    rig.shake(1.0); g.input.rumble(1, 500); audio.play('explosion', { volume: 0.55, rate: 0.5 });
    for (let i = 0; i < 16; i++) particles.smokePuff(tr.position.clone().add(V((Math.random() - 0.5) * 7, 0.3, (Math.random() - 0.5) * 5)), 2, 0.35, 0.45);
    story.bark('Four Arms', downs === 1 ? "TIMBER! …That's what you say for dinosaurs, right?" : "Stay DOWN!", player.char);
    ui.boss('T-REX', hp / MAXHP, "IT'S DOWN — POUND IT!");
    const t0 = clock; while (clock - t0 < 3.4 && hp > 0) await sleep(50);
    if (hp <= 0) return; // the last blow landed while it was down
    ui.boss('T-REX', hp / MAXHP, '');
    trex.roar(); audio.play('roar', { volume: 0.9, rate: 0.6 });
    await d.tween(1.1, (k) => { tr.rotation.z = side * (1 - k) * 1.35; tr.position.y = Math.sin(k * Math.PI) * 0.3; }, 'inOut');
    tr.rotation.z = 0; tr.position.y = 0; rig.shake(0.5);
    down = 0; busy = false; cool = 0.6;
  };
  const hurtPlayer = (from, line) => { knock(story, from, line); player.char.playAction('knockback', 0.7); player.attackCooldown = 0.7; combo = 0; };
  const hit = (dmg, at, heavy) => {
    if (hp <= 0) return;
    const before = hp; hp = Math.max(0, hp - dmg * (down ? 1.5 : 1));
    const side = Math.sign(Math.sin(player.yaw - tr.rotation.y + Math.PI / 2)) || 1;
    trex.flinch(side, heavy ? 2 : 1);
    impact(g, at, { color: [1, 0.86, 0.6], size: heavy ? 2.6 : 1.6, stop: heavy ? 0.12 : 0.06, shake: heavy ? 0.7 : 0.35, rumble: heavy ? 1 : 0.55 });
    audio.play('rockBreak', { volume: heavy ? 1 : 0.7, rate: heavy ? 0.55 : 0.75 + Math.random() * 0.15 });
    if (!down) { // stagger back
      const back = V(tr.position.x - player.pos.x, 0, tr.position.z - player.pos.z).normalize().multiplyScalar(heavy ? 2.2 : 0.7);
      const from = tr.position.clone(), to = clampArena(from.clone().add(back));
      d.tween(heavy ? 0.45 : 0.25, (k) => { tr.position.x = from.x + (to.x - from.x) * k; tr.position.z = from.z + (to.z - from.z) * k; }, 'out');
    }
    ui.boss('T-REX', hp / MAXHP, down ? "IT'S DOWN — POUND IT!" : '');
    if (!down && hp > 0 && ((before > 66 && hp <= 66) || (before > 33 && hp <= 33))) knockDown();
    if (heavy && Math.random() < 0.5 && hp > 0) story.bark('Four Arms', ['Four fists beat two tiny arms!', "Who's extinct now?", 'Bad dino!', 'Sit! Stay!'][Math.floor(Math.random() * 4)], player.char);
  };
  const trexAI = async () => {
    busy = true;
    const p = player.pos, dist = flat(p, tr.position);
    const r = Math.random();
    if (dist < 7.5 && r < 0.55) {
      // BITE: the tell — head pulls back, jaw opens, a low growl — then the lunge
      turnTo(p);
      audio.play('roar', { volume: 0.45, rate: 0.9 });
      await d.tween(0.75, (k) => { trex.windup = k; turnTo(player.pos, 0.08); }, 'out');
      trex.windup = 0; trex.snap(); audio.play('whoosh', { volume: 0.6, rate: 0.7 });
      const from = tr.position.clone(), fwd = V(Math.sin(tr.rotation.y), 0, Math.cos(tr.rotation.y));
      const headOff = flat(headPos(), tr.position);
      const to = clampArena(from.clone().addScaledVector(fwd, Math.min(3, Math.max(0, dist - headOff - 1.5))));
      await d.tween(0.3, (k) => { tr.position.x = from.x + (to.x - from.x) * k; tr.position.z = from.z + (to.z - from.z) * k; }, 'in');
      const hp2 = headPos();
      if (flat(hp2, player.pos) < 3.2 && player.grounded !== false) hurtPlayer(tr.position, "Hey! Watch the teeth!");
      await sleep(700);
    } else if (dist < 7 && r < 0.85) {
      // TAIL SWEEP: a full spin; jump it or get clear
      audio.play('whoosh', { volume: 0.7, rate: 0.5 });
      const y0 = tr.rotation.y, dir = Math.random() < 0.5 ? 1 : -1; let hitDone = false;
      await d.tween(1.0, (k) => {
        tr.rotation.y = y0 + dir * k * Math.PI * 2;
        if (!hitDone && k > 0.35 && k < 0.8 && flat(player.pos, tr.position) < 6.5 && player.pos.y - H(player.pos.x, player.pos.z) < 0.8) { hitDone = true; hurtPlayer(tr.position, 'Oof! Tail!'); }
      }, 'inOut');
      await sleep(500);
    } else {
      // CHARGE a few metres, then snap
      if (Math.random() < 0.35) { trex.roar(); audio.play('roar', { volume: 0.8, rate: 0.6 }); rig.shake(0.4); await sleep(1500); }
      const yaw = Math.atan2(p.x - tr.position.x, p.z - tr.position.z), go = Math.min(8, Math.max(0, dist - flat(headPos(), tr.position) - 1.6));
      const from = tr.position.clone(), to = clampArena(from.clone().add(V(Math.sin(yaw) * go, 0, Math.cos(yaw) * go)));
      const y0 = tr.rotation.y;
      await d.tween(Math.max(0.6, go / 4.5), (k) => {
        tr.rotation.y = y0 + Math.atan2(Math.sin(yaw - y0), Math.cos(yaw - y0)) * Math.min(1, k * 2);
        tr.position.x = from.x + (to.x - from.x) * k; tr.position.z = from.z + (to.z - from.z) * k; trex.speed = go > 0.5 ? 4.5 : 0;
      }, 'inOut');
      trex.speed = 0; trex.snap(); audio.play('rockBreak', { volume: 0.35, rate: 1.5 });
      await sleep(350);
      if (flat(headPos(), player.pos) < 3.2) hurtPlayer(tr.position, 'Whoa — heavy!');
      await sleep(700);
    }
    if (!down) busy = false;
    cool = 0.7 + Math.random() * 0.9;
  };
  player.onAttack = (form) => {
    if (form !== 'fourarms' || hp <= 0) return;
    // combo: jab, cross, jab, then a two-handed haymaker; a pause resets it
    if (clock - lastPunch > 0.9) combo = 0;
    lastPunch = clock;
    const n = combo++ % 4, heavy = n === 3;
    player.attackCooldown = heavy ? 0.6 : 0.3;
    player.char.playAction(heavy ? 'haymaker' : n % 2 ? 'cross' : 'jab', heavy ? 0.6 : 0.38);
    audio.play('whoosh', { volume: heavy ? 0.6 : 0.4, rate: heavy ? 0.7 : 1.1 + Math.random() * 0.2 });
    // lock on: turn to face the beast if it's in reach
    const tgt = down ? tr.position : headPos();
    const dT = flat(tgt, player.pos);
    if (dT < 6) {
      player.yaw = Math.atan2(tgt.x - player.pos.x, tgt.z - player.pos.z); player._sync();
      // step in behind the punch so the fist actually lands on the snout (a boxer's lunge), never into the body
      const want = down ? 2.4 : 1.55, go = Math.min(2.2, Math.max(0, dT - want)), ux = Math.sin(player.yaw), uz = Math.cos(player.yaw);
      let t = 0; const lungeT = heavy ? 0.24 : 0.14;
      const up = (dt) => { const k0 = Math.min(1, t / lungeT); t += dt; const k1 = Math.min(1, t / lungeT); const s2 = go * (ease(k1) - ease(k0)); player.pos.x += ux * s2; player.pos.z += uz * s2; if (k1 >= 1) g.updaters.delete(up); };
      const ease = (k) => 1 - (1 - k) * (1 - k);
      g.updaters.add(up);
    }
    setTimeout(() => {
      const h = headPos(), body = trex.bones.hips.getWorldPosition(V(0, 0, 0));
      const dH = flat(h, player.pos), dB = flat(body, player.pos);
      if (dH < 4.4 || dB < 4.8) {
        const fist = player.pos.clone().add(V(Math.sin(player.yaw) * 1.6, player.spec.cam * 0.85, Math.cos(player.yaw) * 1.6));
        const at = (dH < dB ? h : body).clone().lerp(fist, 0.25);
        hit(heavy ? 14 : 6, at, heavy);
      }
    }, heavy ? 260 : 150);
  };
  player.onLand = (form, vy) => {
    if (form !== 'fourarms' || vy < 7) return;
    rig.shake(0.6); audio.play('rockBreak', { volume: 0.7, rate: 0.5 });
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; particles.smokePuff(player.pos.clone().add(V(Math.cos(a) * 1.8, 0.2, Math.sin(a) * 1.8)), 1.2, 0.5, 0.3); }
    if (flat(tr.position, player.pos) < 5.5) hit(12, player.pos.clone().setY(player.pos.y + 0.5), true);
  };
  world.colliders.push(S.rexCol = { x: 0, z: 0, r: 1.6, top: 4 });
  await every(story, (dt) => {
    clock += dt;
    story.omniTime = Math.max(30, story.omniTime - dt); ui.omni(true, story.omniTime / 120, 'FOUR ARMS');
    const hp3 = trex.bones.hips.getWorldPosition(V(0, 0, 0)); S.rexCol.x = hp3.x; S.rexCol.z = hp3.z; // the body is solid
    ui.setMarker(null);
    if (!busy && hp > 0) { cool -= dt; if (cool <= 0) trexAI(); }
    if (g.cheat && (g.cheatT = (g.cheatT || 0) + dt) > 1.2) { g.cheatT = 0; hit(9, headPos(), Math.random() < 0.3); }
    if (hp <= 0) return { done: true };
    const tip = phase++ < 260 ? (g.input.device === 'touch' ? 'Tap to punch — keep tapping for a combo · jump and land on it' : 'Punch — keep punching for a combo · jump and land on it') : down ? "It's down — pound it!" : null;
    return { prompt: tip ? ['attack', tip] : null };
  });
  ui.boss(null);
  trex.windup = 0; tr.rotation.z = 0; tr.position.y = 0;
  player.onAttack = null; player.onLand = null; ui.setMarker(null); ui.objective(null);
  world.collision.remove(S.rexCol);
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
  await ui.fade(1, 450);
  parkVan(g, S, null); S.city.setTime('dusk'); S.city.setPlace('street'); S.city.cordon.visible = false; S.city.closeStreet(false); S.city.people([{ x: 0, z: 165, r: 24 }]);
  if (!S.carry) { // started here (debug)
    S.carry = () => { const t = bird.talons(V(0, 0, 0)); gwen.root.position.set(t.x, t.y - 1.45, t.z); gwen.root.rotation.y = bird.root.rotation.y; };
    g.updaters.add(S.carry); gwen.root.visible = true; gwen.setPose('shock');
  }
  // out on the museum steps
  player.setForm('ben'); player.placeAt(0, Z(163), Math.PI); rig.snapBehind(Math.PI);
  g.compileAll?.(); setTimeout(() => ui.fade(0, 700), 60);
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
  animo.root.visible = true; animo.setPose('ride');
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
  const gooMat = new THREE.MeshStandardMaterial({ color: 0x7fbf2a, emissive: 0x1a3a06, roughness: 0.2, metalness: 0 }); // stuck slime: wet, not glowing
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
        // the hit lands ON the bird: snap the splat and the goo to its body, on the side the shot came from
        const bc = bird.root.position.clone().add(V(0, 0.2, 0)), side = b.m.position.clone().sub(bc).setLength(0.75), onBody = bc.clone().add(side);
        splat(g, onBody, 1.5);
        audio.play('roar', { volume: 0.6, rate: 1.9 }); audio.play('rockBreak', { volume: 0.3, rate: 2.2 });
        // the goo sticks: a dripping blob on the bird for a few seconds, and the bird reels
        { const goo = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), gooMat); bird.root.add(goo); goo.position.copy(bird.root.worldToLocal(onBody.clone()));
          let gt = 0; const drip = (dt2) => { gt += dt2; goo.scale.set(1 + gt * 0.1, Math.max(0.05, 1 - gt * 0.2) * (1 + gt * 0.35), 1 + gt * 0.1); if (Math.random() < dt2 * 4) particles.burst(goo.getWorldPosition(V(0, 0, 0)), 1, [0.7, 1.6, 0.25], 0.3, 0.8, 0.07, 6); if (gt > 5) { g.updaters.delete(drip); goo.removeFromParent(); } }; g.updaters.add(drip); }
        bird.reel = 1;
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
  // (one lamp of the fixed pool changing colour: adding lights would rebuild every shader mid-scene)
  const lamp = world.fxLight; lamp.distance = 34; lamp.position.set(0, 2.6, Z(152));
  const cops = [[-7, 151, 1.9], [7.5, 152, -2.1]].map(([x, z, r]) => S.city.fleet.add('police', x, 0.15, z, r, [1, 1, 1])).filter(Boolean); for (const c of cops) { c.state = 'post'; c.siren = 1; }
  let st = 0; const siren = (dt) => { st += dt; const w = Math.sin(st * 9); lamp.color.setHex(w > 0 ? 0xff2a2a : 0x2a5aff); lamp.intensity = Math.abs(w) * 34; };
  g.updaters.add(siren);
  for (let i = 0; i < 6; i++) setTimeout(() => audio.beep(i % 2 ? 960 : 720, 0.35, 0.05, 'sawtooth'), i * 380);
  await d.wait(1.6);
  await timeoutBack(story, 'stinkfly');
  d.begin();
  d.cut(V(-2.6, 1.5, Z(163)), player.pos.clone().setY(player.pos.y + 1.2), 42);
  await d.say('Gwen', "So. Still think Washington's boring?", gwen);
  await d.say('Ben', "Giant frogs, a living T-rex, a mad scientist on a mutant bird? This place rules.", player.char);
  await d.say('Grandpa Max', "Let's get back to the Rust Bucket. I think we've seen enough history for one day.", max);
  g.updaters.delete(siren); lamp.intensity = 0; lamp.color.setHex(0xff7a2a); lamp.distance = 14; for (const c of cops) c.siren = 0;
  animo.root.visible = false;
  d.end();
}

/** Debug entry: jump straight to a part of the chapter. */
export async function debug(story, part) {
  await chapter3(story, part);
}
