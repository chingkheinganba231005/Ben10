// Chapter 2, part one: Gwen and Grandpa Max reach the burning clearing, put the fire out, and the family talks
// it over back at camp. (Dialogue is an original paraphrase of the pilot's story beats.)
import * as THREE from 'three';
import { FIRE } from '../world/layout.js';
import { VilgaxShip, vilgaxCutscene } from './vilgaxship.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** A red fire extinguisher, held by its handle: +Z (the hose nozzle) points where it sprays. */
function makeExtinguisher() {
  const g = new THREE.Group();
  const red = new THREE.MeshStandardMaterial({ color: 0xb3161a, roughness: 0.35, metalness: 0.2 });
  const black = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.6 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x9a9a9a, roughness: 0.3, metalness: 0.8 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.42, 16), red); body.position.set(0, -0.26, -0.02); g.add(body);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.065, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), red); dome.position.set(0, -0.05, -0.02); g.add(dome);
  const valve = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.06, 10), steel); valve.position.set(0, -0.0, -0.02); g.add(valve);
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.11), steel); lever.position.set(0, 0.03, 0.02); lever.rotation.x = -0.25; g.add(lever);
  const hose = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 8), black); hose.rotation.x = Math.PI / 2; hose.position.set(0, -0.01, 0.15); g.add(hose);
  const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.014, 0.1, 10, 1, true), black); horn.rotation.x = Math.PI / 2; horn.position.set(0, -0.01, 0.34); g.add(horn);
  g.traverse((o) => { o.castShadow = true; });
  g.userData.nozzle = V(0, -0.01, 0.4);
  return g;
}

const SPRAY_POSE = {
  clip: 'Idle_Loop',
  ik: {
    right: { at: [-0.7, -0.55, 3.0], pole: [-1, -0.7, -0.2], hand: [-1.2, -0.3, 0] },
    left: { at: [0.15, -0.3, 5.0], pole: [1, -0.7, -0.2], hand: [-1.2, 0.3, 0] },
  },
  proc: (t) => ({ spine: [0.12, 0, 0], head: [0.08, 0, 0], hips: [0, Math.sin(t * 1.3) * 0.05, 0] }),
};

export async function chapter2(story) {
  const g = story.g, Character = g.ben.constructor;
  if (!Character.POSES.spray) Character.POSES.spray = SPRAY_POSE;
  // promising Grandpa… with his fingers crossed behind his back
  // Vilgax's ship loads in the background while the family talks
  const shipP = new VilgaxShip(g).build().catch((e) => { console.error(e); return null; });
  await rescue(story);
  await campTalk(story);
  if (await shipP) await vilgaxCutscene(story, shipP);
}

/** Walk (or run) an NPC to a point during a cutscene, turning to face where they're going. */
export function npcWalk(story, c, target, speed = 1.3) {
  const d = story.g.director, H = story.H;
  const from = c.root.position.clone(), dist = Math.hypot(target.x - from.x, target.z - from.z);
  if (dist < 0.05) return Promise.resolve();
  c.setPose(null); c.sitW = 0; c.seatProp = null;
  c.root.rotation.y = Math.atan2(target.x - from.x, target.z - from.z);
  let prev = 0;
  return d.tween(dist / speed + 0.5, (k) => {
    const e = k * k * (3 - 2 * k);
    c.root.position.set(from.x + (target.x - from.x) * e, 0, from.z + (target.z - from.z) * e);
    c.root.position.y = H(c.root.position.x, c.root.position.z);
    const de = Math.max(0, e - prev); prev = e;
    c.speed = k >= 1 ? 0 : Math.min(speed * 1.6, (de * dist) / Math.max(d.lastDt || 1 / 60, 1e-3));
  }, 'linear').then(() => { c.speed = 0; });
}

/** Pick a clear straight run-up of `len` metres towards `p`, preferring the direction of `towards`. */
function clearApproach(world, p, towards, len) {
  const blockers = world.forest.colliders.concat(world.colliders.filter((c) => c.r !== undefined));
  const base = Math.atan2(towards.x - p.x, towards.z - p.z);
  for (let i = 0; i < 24; i++) {
    const a = base + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 12);
    const dx = Math.sin(a), dz = Math.cos(a);
    let ok = true;
    for (let s = 1.5; s <= len && ok; s += 0.75) {
      const x = p.x + dx * s, z = p.z + dz * s;
      for (const c of blockers) if ((c.x - x) ** 2 + (c.z - z) ** 2 < ((c.r || 0.3) + 0.6) ** 2) { ok = false; break; }
    }
    if (ok) return V(dx, 0, dz);
  }
  return V(Math.sin(base), 0, Math.cos(base));
}

// Staged at the end of the trail by the crater: open ground (no trees), the trail as the run-up lane.
const STAGE = V(-53, 0, -86), TRAIL_IN = V(-46, 0, -74);

async function rescue(story) {
  const g = story.g, { director: d, ui, player, audio, world, particles, max, gwen } = g; const H = story.H;
  const ben = player.char;
  d.begin({ skippable: true });
  await ui.fade(1, 700);
  const O = STAGE.clone(); O.y = H(O.x, O.z);
  const T = TRAIL_IN.clone().sub(STAGE).setY(0).normalize(), R = V(T.z, 0, -T.x);
  const at = (t, r, y = 0) => { const p = O.clone().addScaledVector(T, t).addScaledVector(R, r); p.y = H(p.x, p.z) + y; return p; };
  player.placeAt(O.x, O.z, Math.atan2(T.x, T.z)); player.pos.y = O.y;
  // the fire has crept right up to the clearing's edge
  for (const [t, r] of [[-5, 4], [-7, -3], [-3, -6], [-9, 1], [2, 7], [-1, -9]]) { const p = at(t, r, 0.1); world.addFire(p, 1.1, 1.0); world.terrain.scorch(p.x, p.z, 2.5, 0.8); }
  const ext = [makeExtinguisher(), makeExtinguisher()];
  for (const e of ext) world.scene.add(e);
  const fires = world.fires.filter((f) => f.kind === 'wild');
  const aimAt = (f) => f.pos.clone().setY(f.pos.y + 0.2);
  const near = (p) => fires.filter((f) => f.intensity > 0.05).sort((a, b) => a.pos.distanceToSquared(p) - b.pos.distanceToSquared(p))[0];
  const npcs = [[max, 0.9, ext[0]], [gwen, -0.9, ext[1]]];
  for (const [c, r, e] of npcs) {
    c.setPose(null); c.sitW = 0; c.seatProp = null; c.lookAt(null); c.clearExpression();
    c.root.visible = true; c.root.position.copy(at(16, r)); c.root.rotation.y = Math.atan2(-T.x, -T.z);
    c.saveProp = c.heldProp; c.heldProp = { mesh: e, bone: 'rightHand', target: O.clone() };
  }
  ben.setPose('dismay'); ben.lookAt(null);
  // Ben hears them before he sees them
  d.cut(at(-2.6, 1.1, 1.5), at(8, 0, 1.2), 46);
  await ui.fade(0, 700);
  await d.say('Gwen', 'BEN?! Ben, where are you?!', null, { auto: 1.4 });
  ben.lookAt(max.bones.head);
  const runs = npcs.map(([c, r]) => npcWalk(story, c, at(2.2, r), 3.6));
  d.move(at(-3.2, 2.2, 1.6), at(6, 0, 1.1), 4.5, { fov: 44 });
  await Promise.all(runs);
  max.lookAt(ben.bones.head); gwen.lookAt(ben.bones.head);
  max.setExpression('surprised', 0.8); gwen.setExpression('angry', 0.7);
  d.cut(at(0.3, 1.5, 1.55), max.root.position.clone().setY(max.root.position.y + 1.5), 38);
  await d.say('Grandpa Max', "Ben! Thank goodness you're in one piece. Stand back — we'll handle this!", max);
  // spray!
  for (const [c] of npcs) c.setPose('spray');
  max.lookAt(null); gwen.lookAt(null);
  let spraying = true;
  const sprayLoop = () => {
    if (!spraying) return;
    for (const [c, , e] of npcs) {
      const f = near(c.root.position);
      if (!f) continue;
      c.heldProp.target = aimAt(f);
      const yaw = Math.atan2(f.pos.x - c.root.position.x, f.pos.z - c.root.position.z);
      let dy = yaw - c.root.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); c.root.rotation.y += dy * 0.08;
      if (Math.abs(dy) > 1.0) continue; // turn first, then spray
      const tip = e.localToWorld(e.userData.nozzle.clone()), v = aimAt(f).sub(tip).normalize();
      for (let k = 0; k < 5; k++) {
        particles.smoke.spawn({
          pos: { x: tip.x, y: tip.y, z: tip.z },
          vel: { x: v.x * 7 + (Math.random() - 0.5) * 0.8, y: v.y * 7 + Math.random() * 0.4, z: v.z * 7 + (Math.random() - 0.5) * 0.8 },
          life: 0.8 + Math.random() * 0.5, size: [0.18, 1.6], color: [1.1, 1.1, 1.15], color2: [0.7, 0.7, 0.75], alpha: [0.85, 0], drag: 2.2, buoyancy: 0.15, spin: 1, turb: 0.5,
        });
      }
      if (f.pos.distanceTo(c.root.position) < 9) {
        f.intensity = Math.max(0, f.intensity - 0.01);
        if (Math.random() < 0.3) particles.smokePuff(f.pos.clone().setY(f.pos.y + 0.6), 1.4, 0.45, 0.4); // steam
      }
    }
    requestAnimationFrame(sprayLoop);
  };
  sprayLoop();
  // wide, from the side: the two of them hosing down the flames at the clearing's edge
  d.cut(at(5, 6, 2.4), at(-3, -1, 0.9), 50);
  await d.wait(2.5);
  d.cut(at(-1.5, -4.5, 1.5), gwen.root.position.clone().setY(gwen.root.position.y + 1.2), 40);
  await d.say('Gwen', "Seriously?! We leave you alone for ten minutes and you set the forest on FIRE?", gwen);
  // the rest goes out off-screen
  await ui.fade(1, 900);
  spraying = false;
  for (const f of fires) f.intensity = 0;
  world.sky.uniforms.uFireGlow.value = 0;
  if (story._fogColor) world.fog.color.copy(story._fogColor);
  for (let i = 0; i < 40; i++) particles.smokePuff(at((Math.random() - 0.5) * 24, (Math.random() - 0.5) * 24, 0.5 + Math.random()), 2.2, 0.3, 0.35);
  for (const e of ext) e.visible = false;
  for (const [c] of npcs) { c.heldProp = null; c.setPose(null); c.lookAt(ben.bones.head); }
  // gather round Ben
  max.root.position.copy(at(1.7, 0.8)); gwen.root.position.copy(at(1.6, -0.8));
  for (const c of [max, gwen]) c.root.rotation.y = Math.atan2(O.x - c.root.position.x, O.z - c.root.position.z);
  player.placeAt(O.x, O.z, Math.atan2(T.x, T.z));
  ben.setPose(null); ben.lookAt(gwen.bones.head);
  await d.wait(0.3);
  // over Ben's shoulder onto Gwen
  d.cut(at(-1.2, 1.0, 1.6), gwen.root.position.clone().setY(gwen.root.position.y + 1.1), 40);
  ui.fade(0, 900);
  gwen.setPose('handsHips');
  await d.say('Gwen', 'Okay, doofus. Start explaining.', gwen);
  // reverse: between the two of them onto Ben
  d.cut(at(2.6, -0.1, 1.4), at(0, 0, 1.1), 40);
  ben.setPose('point'); ben.setExpression('surprised', 0.6);
  await d.say('Ben', "It wasn't my fault! This watch-thing jumped onto my wrist, and then I turned into this — fire guy! An actual fire guy!", ben);
  ben.setPose(null);
  d.cut(at(-1.2, 1.0, 1.6), gwen.root.position.clone().setY(gwen.root.position.y + 1.1), 40);
  await d.say('Gwen', "Uh-huh. Right. And I'm secretly a mermaid.", gwen);
  d.cut(player.pos.clone().addScaledVector(T, 1.3).addScaledVector(R, 1.5).setY(player.pos.y + 1.3), player.pos.clone().setY(player.pos.y + 0.95), 38);
  ben.setPose('watch'); ben.lookAt(null);
  await d.say('Ben', "I'll prove it! Watch this…  …come on…  It's not doing anything.", ben);
  ben.setPose(null); ben.lookAt(max.bones.head);
  max.setExpression('surprised', 0.4);
  d.cut(at(0.5, -1.4, 1.6), max.root.position.clone().setY(max.root.position.y + 1.5), 36);
  await d.say('Grandpa Max', "Hmm. Let me have a look at that, Ben.", max);
  max.lookAt(ben.boneWorld('leftHand'));
  await d.wait(1.2);
  max.lookAt(ben.bones.head); max.clearExpression();
  await d.say('Grandpa Max', "It's late, and it's been a long night. Let's get back to camp — we'll talk this over there.", max);
  gwen.setPose(null); gwen.clearExpression(); ben.clearExpression();
  await ui.fade(1, 1200);
  d.end();
}

async function campTalk(story) {
  const g = story.g, { director: d, ui, player, max, gwen, world, audio } = g; const H = story.H;
  const ben = player.char;
  d.begin({ skippable: true });
  // back at camp: Max on his stool, Gwen on the bench, Ben on the log by the fire
  story.placeNPCs();
  max.setPose('campTalk'); max.heldProp = max.saveProp || max.heldProp; gwen.setPose('sit');
  gwen.root.visible = true; max.root.visible = true;
  const fp = V(FIRE.x, H(FIRE.x, FIRE.z), FIRE.z);
  // Ben stands across the fire from Max
  const mp = max.root.position, away = V(fp.x - mp.x, 0, fp.z - mp.z).normalize();
  const bpos = fp.clone().addScaledVector(away, 1.8); bpos.y = H(bpos.x, bpos.z);
  player.placeAt(bpos.x, bpos.z, Math.atan2(-away.x, -away.z));
  ben.setPose(null); ben.lookAt(max.bones.head);
  max.lookAt(ben.bones.head); gwen.lookAt(ben.bones.head);
  world.fires[0].intensity = 0.6;
  audio.startMusic('calm');
  await d.wait(0.4);
  d.cut(fp.clone().add(V(away.z * 4.5, 1.4, -away.x * 4.5)).addScaledVector(away, 0.5), fp.clone().setY(fp.y + 0.9), 46);
  ui.caption('Back at camp', 'Past midnight', 3200);
  await ui.fade(0, 1500);
  await d.wait(1.2);
  d.cut(mp.clone().addScaledVector(away, 1.6).add(V(-away.z * 1.2, 1.2, away.x * 1.2)), mp.clone().setY(mp.y + 1.15), 38);
  await d.say('Grandpa Max', "Ben, listen to me carefully. Until we understand what that watch is, I want you to leave it alone. No more fire guy. Promise me.", max);
  const B = player.pos.clone(); // where he actually ended up
  d.cut(B.clone().addScaledVector(away, -2.0).add(V(away.z * 0.8, 1.3, -away.x * 0.8)), B.clone().setY(B.y + 1.1), 40);
  ben.setPose('handsHips');
  await d.say('Ben', "Okay, okay. I promise, Grandpa.", ben);
  // …fingers crossed behind his back
  d.cut(B.clone().addScaledVector(away, 1.4).add(V(away.z * 0.3, 0.8, -away.x * 0.3)), B.clone().setY(B.y + 0.6), 36); // framed on the hand at his lower back
  ben.setPose('crossFingers');
  await d.wait(1.6);
  const gp = gwen.root.position;
  const gf = V(Math.sin(gwen.root.rotation.y), 0, Math.cos(gwen.root.rotation.y)), gr = V(-gf.z, 0, gf.x);
  d.cut(gp.clone().addScaledVector(gr, 1.2).addScaledVector(gf, 1.5).add(V(0, 1.25, 0)), gp.clone().setY(gp.y + 1.05), 38); // from her side, clear of the laptop
  gwen.setExpression('relaxed', 0.6);
  await d.say('Gwen', "He is SO going to mess with it.", gwen);
  ben.setPose(null);
  await d.say('Grandpa Max', "Lights out, you two. Big day tomorrow.", max);
  await ui.fade(1, 1500);
  audio.stopMusic();
  max.lookAt(null); gwen.lookAt(null); ben.lookAt(null); gwen.clearExpression();
  d.end();
}
