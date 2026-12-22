// Chapter 2, part 3 — "And Then There Were 10", the end of the episode:
// XLR8 pays back two bullies from Ben's school, Vilgax's Mechadroid drones find Ben, Heatblast takes them apart,
// and Ben decides what the watch is for. (Dialogue is original, paraphrasing the episode's beats.)
import * as THREE from 'three';
import { Character } from '../characters/character.js';
import { every, clearCut, transformTo, timeoutBack, tick, Debris } from './chapter2b.js';
import { npcWalk } from './chapter2.js';
import { CRASH, CRASH_RADIUS } from '../world/layout.js';
import { glowTexture } from './space.js';
import { SpeedTrail } from '../fx/trail.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const BULLY = new THREE.Vector2(-21, -43); // on the trail, between the camp and the crater
const wait = (s) => new Promise((r) => setTimeout(r, s * 1000));

// ------------------------------------------------------------------ assets
let _p = null;
export function preload(g) {
  if (_p) return _p;
  _p = (async () => {
    const [cv, jv, gl] = await Promise.all([g.assets.vrm('cash.vrm'), g.assets.vrm('jt.vrm'), g.assets.gltf.loadAsync('./assets/characters/pill_box_postal_anon_mechdroid.glb')]);
    // stand-ins: two CC0 VRoid boys, re-coloured
    const cash = new Character(cv, { name: 'Cash', height: 1.62, fullHeight: true, groundSnap: true });
    const jt = new Character(jv, { name: 'J.T.', height: 1.5, fullHeight: true, groundSnap: true });
    tint(cash, /Hair/, 0xc29a62);  // sandy hair
    tint(jt, /Tops/, 0x6f7f4a);    // olive hoodie
    for (const c of [cash, jt]) { c.root.visible = false; g.scene.add(c.root); g.extra.push(c); }
    const src = gl.scene;
    src.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material; o.material = new THREE.MeshStandardMaterial({ map: m.map, color: 0xffffff, metalness: 0.55, roughness: 0.4, emissive: 0xffffff, emissiveMap: m.map, emissiveIntensity: 0.08 });
      o.castShadow = true;
    });
    return { cash, jt, drone: src };
  })();
  return _p;
}

/** Re-colour the materials whose name matches: the texture is turned to greyscale, then tinted. */
function tint(c, re, hex) {
  const seen = new Map();
  c.vrm.scene.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (!re.test(m.name) || !m.map?.image) continue;
      let t = seen.get(m.map);
      if (!t) {
        const img = m.map.image, cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
        const x = cv.getContext('2d'); x.drawImage(img, 0, 0);
        const d = x.getImageData(0, 0, cv.width, cv.height), a = d.data;
        for (let i = 0; i < a.length; i += 4) { const l = Math.min(255, (a[i] * 0.3 + a[i + 1] * 0.59 + a[i + 2] * 0.11) * 1.15); a[i] = a[i + 1] = a[i + 2] = l; }
        x.putImageData(d, 0, 0);
        t = new THREE.CanvasTexture(cv); t.colorSpace = m.map.colorSpace; t.flipY = m.map.flipY; t.wrapS = m.map.wrapS; t.wrapT = m.map.wrapT;
        seen.set(m.map, t);
      }
      m.map = t; if (m.uniforms?.map) m.uniforms.map.value = t;
      if (m.shadeMultiplyTexture) { m.shadeMultiplyTexture = t; if (m.uniforms?.shadeMultiplyTexture) m.uniforms.shadeMultiplyTexture.value = t; }
      m.color?.setHex(hex); m.shadeColorFactor?.setHex(hex).multiplyScalar(0.6);
      m.needsUpdate = true;
    }
  });
}

// ------------------------------------------------------------------ effects
/** A proper explosion: fireball, sparks, smoke column, an expanding shock ring, a flash of light and a shake. */
export function boom(g, pos, size = 1) {
  const { particles, audio, world, rig } = g;
  particles.burst(pos, Math.round(60 * size), [3, 1.4, 0.35], 9 * size, 0.9, 0.12, 6);
  particles.burst(pos, Math.round(30 * size), [3, 2.6, 1.6], 14 * size, 0.5, 0.05, 9); // white-hot sparks
  for (let k = 0; k < 18 * size; k++) particles.flame(pos, 2 * size, 0.9 * size);
  for (let k = 0; k < 8 * size; k++) particles.smokePuff(V(pos.x, pos.y + Math.random() * size, pos.z), 1.8 * size, 0.08, 0.5);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 1, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.6, 0.6), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  ring.position.copy(pos); ring.rotation.x = -Math.PI / 2; world.scene.add(ring);
  const L = world.fxLight2; L.color.setHex(0xff8a3a); L.position.copy(pos).setY(pos.y + 1); L.distance = 30 * size; L.intensity = 60 * size;
  let t = 0;
  const f = (dt) => {
    t += dt; const k = t / 0.6;
    ring.scale.setScalar(1 + k * 9 * size); ring.material.opacity = Math.max(0, 0.9 * (1 - k));
    L.intensity = Math.max(0, 60 * size * (1 - t / 0.45));
    if (k >= 1) { world.scene.remove(ring); ring.geometry.dispose(); ring.material.dispose(); g.updaters.delete(f); }
  };
  g.updaters.add(f);
  world.terrain.scorch(pos.x, pos.z, 2.6 * size, 0.9);
  audio.play('explosion', { volume: Math.min(1, 0.55 * size + 0.2), rate: 0.9 + Math.random() * 0.2 });
  const dd = g.camera.position.distanceTo(pos); rig.shake(Math.min(0.9, (0.6 * size * 12) / Math.max(6, dd)));
  g.input.rumble(Math.min(1, 0.5 * size), 300);
}

// ------------------------------------------------------------------ XLR8 vs the bullies
export async function bullies(story, fx) {
  const g = story.g, { director: d, ui, player, audio, particles, rig } = g; const H = story.H;
  const P = await preload(g);
  const { cash, jt } = P;
  const cx = BULLY.x, cz = BULLY.y, cy = H(cx, cz);
  cash.root.position.set(cx + 0.7, H(cx + 0.7, cz), cz); jt.root.position.set(cx - 0.7, H(cx - 0.7, cz + 0.3), cz + 0.3);
  cash.root.rotation.y = -Math.PI / 2 - 0.3; jt.root.rotation.y = Math.PI / 2 + 0.3; // facing each other
  for (const c of [cash, jt]) { c.root.visible = true; c.setPose(null); c.speed = 0; }
  cash.say(true);
  ui.objective('Someone is laughing down the trail…');
  ui.setMarker(V(cx, cy + 2.4, cz));
  story.bark('XLR8', 'Huh? I know that laugh…', player.char);
  await every(story, (dt) => { tick(story, fx, dt); if (Math.hypot(player.pos.x - cx, player.pos.z - cz) < 16) return { done: true }; return {}; });
  ui.setMarker(null); ui.objective(null);
  player.vel?.set?.(0, 0, 0); player.scriptSpeed = null;
  // ---- cutscene: the bullies
  d.begin();
  const mid = V(cx, cy, cz);
  d.cut(V(cx + 0.6, cy + 1.5, cz + 3.4), V(cx, cy + 1.3, cz), 38);
  cash.lookAt(jt.bones.head); jt.lookAt(cash.bones.head);
  await d.say('Cash', "Ha! Did you see that kid's face when we tossed his fishing rod in the lake?", cash);
  cash.say(false); jt.say(true); jt.playAction('nod', 0.8);
  await d.say('J.T.', "Classic, Cash! Total classic. Who's next?", jt);
  jt.say(false);
  const a = player.char, ap = player.pos.clone();
  a.lookAt(V(cx, cy + 1.5, cz));
  clearCut(g, ap, Math.atan2(cx - ap.x, cz - ap.z), 2.6, 1.6, 1.3, 40);
  await d.say('XLR8', "Cash and J.T. Of course. Those two have been shoving me into lockers since third grade…", a);
  await d.say('XLR8', "They're about to have a really, REALLY fast day.", a);
  a.lookAt(null); cash.lookAt(null); jt.lookAt(null);
  d.end();
  rig.snapBehind(player.yaw);
  // ---- run rings round them (played as a cutscene: at XLR8's speed it's too fast to steer by hand)
  d.begin();
  ui.objective(null);
  const R0 = 3.6, a0 = Math.atan2(player.pos.x - cx, player.pos.z - cz), LAPS = 3, DUR = 4.2;
  let prev = 0;
  d.cut(V(cx + 7.5, cy + 3.4, cz + 7.5), V(cx, cy + 1.0, cz), 52);
  audio.play('whoosh', { volume: 0.7, rate: 1.1 });
  const blur = new SpeedTrail(g.world.scene, { points: 64, life: 0.55 });
  await d.tween(DUR, (k) => {
    const dtk = Math.max(1e-3, director_dt(d));
    blur.update(dtk, player.pos, k > 0.04);
    const e = (k < 0.15 ? (k * k) / 0.3 : k - 0.075) / 0.925;   // quick launch, then full speed
    const ang = a0 + e * LAPS * Math.PI * 2, r = R0 + Math.sin(k * Math.PI * 6) * 0.25;
    player.pos.set(cx + Math.sin(ang) * r, 0, cz + Math.cos(ang) * r); player.pos.y = H(player.pos.x, player.pos.z);
    player.yaw = ang + Math.PI / 2;                                   // facing along the circle
    const v = ((e - prev) * LAPS * Math.PI * 2 * r) / dtk; prev = e;
    player.scriptSpeed = Math.min(30, v); player.curSpeed = Math.min(30, v); player._sync();
    tick(story, fx, dtk);
    // the dust devil grows and the two bullies spin in it
    const swirl = Math.min(1, k * 1.4);
    for (const c of [cash, jt]) { c.root.rotation.y += dtk * swirl * 9; c.setExpression('surprised', 1); }
    if (Math.random() < dtk * 40 * swirl) {
      const t = Math.random() * Math.PI * 2, rr = 1.2 + Math.random() * 2.5 * swirl;
      particles.burst(V(cx + Math.sin(t) * rr, cy + 0.2 + Math.random() * 2.5 * swirl, cz + Math.cos(t) * rr), 2, [0.55, 0.42, 0.3], 2.5, 0.8, 0.12, -1);
    }
    if (Math.random() < dtk * 2.5) audio.play('whoosh', { volume: 0.35 + 0.3 * swirl, rate: 1.2 + swirl * 0.4 });
  }, 'linear');
  // he skids to a stop a few metres out, facing them
  { const ang = a0 + LAPS * Math.PI * 2; player.pos.set(cx + Math.sin(ang) * 5.5, 0, cz + Math.cos(ang) * 5.5); player.pos.y = H(player.pos.x, player.pos.z);
    player.yaw = Math.atan2(cx - player.pos.x, cz - player.pos.z); player.scriptSpeed = null; player.curSpeed = 0; player.vel?.set?.(0, 0, 0); player._sync(); }
  { const fade = (dt) => { blur.update(dt, player.pos, false); if (!blur.mesh.visible) { g.updaters.delete(fade); blur.dispose(); } }; g.updaters.add(fade); }
  d.end();
  // ---- the whirlwind drops them
  d.begin({ skippable: false });
  d.cut(V(cx + 5.5, cy + 2.2, cz + 5.5), V(cx, cy + 1.2, cz), 46);
  await d.tween(1.2, (k) => {
    for (const c of [cash, jt]) { c.root.rotation.y += 0.5; c.root.position.y = H(c.root.position.x, c.root.position.z) + Math.sin(k * Math.PI) * 0.9; }
    particles.burst(V(cx + (Math.random() - 0.5) * 3, cy + Math.random() * 2.5, cz + (Math.random() - 0.5) * 3), 4, [0.55, 0.42, 0.3], 3, 0.7, 0.12, -1);
  });
  audio.play('rockBreak', { volume: 0.5, rate: 1.4 }); rig.shake(0.3);
  for (const c of [cash, jt]) { c.root.position.y = H(c.root.position.x, c.root.position.z); c.setPose('shock'); c.root.rotation.y = Math.atan2(player.pos.x - c.root.position.x, player.pos.z - c.root.position.z) + 0.4; }
  particles.burst(V(cx, cy + 0.3, cz), 40, [0.55, 0.42, 0.3], 4, 1, 0.15, 2);
  await d.wait(0.6);
  d.cut(V(cx + 2.2, cy + 1.0, cz + 2.4), V(cx, cy + 0.7, cz), 40);
  await d.say('Cash', "Wh-what WAS that?! Something blue just went around us like a hundred times!", cash);
  await d.say('J.T.', "It's a forest ghost! A super-fast forest ghost! I'm outta here!", jt);
  const away = V(cx - player.pos.x, 0, cz - player.pos.z).normalize();
  const runs = [cash, jt].map((c, i) => npcWalk(story, c, V(c.root.position.x + away.x * 30 + i, 0, c.root.position.z + away.z * 30), 4.2));
  await d.wait(1.0);
  clearCut(g, player.pos.clone(), player.yaw + 0.3, 2.4, 1.5, 1.3, 40);
  await d.say('XLR8', "Speed: one. Bullies: zero.", player.char);
  await Promise.race([Promise.all(runs), d.wait(2.5)]);
  for (const c of [cash, jt]) { c.root.visible = false; c.setPose(null); c.speed = 0; c.clearExpression(); }
  d.end();
  rig.snapBehind(player.yaw);
}

// ------------------------------------------------------------------ the drones
class Drone {
  constructor(g, src) {
    this.g = g;
    const box = new THREE.Box3().setFromObject(src), size = box.getSize(V(0, 0, 0)), k = 1.5 / Math.max(size.x, size.z);
    this.model = src.clone(true); this.model.scale.setScalar(k); this.model.position.y = -(box.min.y + size.y * 0.5) * k;
    this.root = new THREE.Group(); this.root.add(this.model);
    const tex = glowTexture();
    this.eye = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: new THREE.Color(2.4, 0.15, 0.08), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.eye.scale.setScalar(0.35); this.eye.position.set(0, 0.15, 0.62); this.root.add(this.eye);
    this.jet = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: new THREE.Color(1.6, 0.45, 0.12), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.jet.scale.setScalar(0.9); this.jet.position.set(0, -0.55, -0.1); this.root.add(this.jet);
    this.pos = this.root.position; this.alive = true; this.hp = 3; this.aimH = 0; this.r = 1.2;
    this.t = Math.random() * 10; this.cool = 1.5 + Math.random() * 1.5; this.orbit = Math.random() * Math.PI * 2; this.hurt = 0;
    g.world.scene.add(this.root);
  }
  remove() { this.g.world.scene.remove(this.root); }
}

/** Red laser bolts from the drones: near misses on Ben, real hits on the aliens (knock-back, no damage). */
class Lasers {
  constructor(g) {
    this.g = g; this.list = [];
    this.geo = new THREE.CylinderGeometry(0.05, 0.05, 1.6, 6); this.geo.rotateX(Math.PI / 2);
    this.mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.25, 0.15) });
  }
  fire(from, to) {
    const m = new THREE.Mesh(this.geo, this.mat); m.position.copy(from); m.lookAt(to); this.g.world.scene.add(m);
    const v = to.clone().sub(from).normalize().multiplyScalar(34);
    this.list.push({ m, v, life: 2 });
    this.g.audio.play(['plasma1', 'plasma2', 'plasma3'][Math.floor(Math.random() * 3)], { volume: 0.35, rate: 1.1 + Math.random() * 0.2 });
  }
  update(dt, player) {
    const { world, particles } = this.g;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i]; b.life -= dt; b.m.position.addScaledVector(b.v, dt);
      const p = b.m.position, gy = world.terrain.heightAt(p.x, p.z);
      const near = Math.hypot(p.x - player.pos.x, p.z - player.pos.z) < 0.7 && p.y < player.pos.y + 2 && p.y > player.pos.y;
      if (b.life <= 0 || p.y < gy + 0.05 || near || world.collision.hit(p, gy, 6)) {
        particles.burst(p, 18, [3, 0.4, 0.2], 5, 0.4, 0.06, 6);
        for (let k = 0; k < 3; k++) particles.smokePuff(p, 0.6, 0.1);
        world.terrain.scorch(p.x, p.z, 0.8, 0.6);
        this.g.audio.play('flameBurst', { volume: 0.25, rate: 1.6 });
        if (Math.hypot(p.x - player.pos.x, p.z - player.pos.z) < 1.4) { // knocked about
          const k = V(player.pos.x - p.x, 0, player.pos.z - p.z).normalize();
          if (player.vel) player.vel.addScaledVector(k, 6);
          player.char.playAction('flinch', 0.45); this.g.rig.shake(0.35); this.g.input.rumble(0.6, 250);
        }
        world.scene.remove(b.m); this.list.splice(i, 1);
      }
    }
  }
  clear() { for (const b of this.list) this.g.world.scene.remove(b.m); this.list.length = 0; }
}

export async function drones(story, fx) {
  const g = story.g, { director: d, ui, player, audio, omnitrix, world, rig, input, particles } = g; const H = story.H;
  const P = await preload(g);
  // a little later, Ben heads back past the crater: open sky, room to run
  await ui.fade(1, 600);
  { const a = 0.9, r = CRASH_RADIUS + 5, x = CRASH.x + Math.sin(a) * r, z = CRASH.y + Math.cos(a) * r; player.placeAt(x, z, Math.atan2(CRASH.x - x, CRASH.y - z)); } // facing across the crater
  rig.snapBehind(player.yaw);
  ui.caption('A little later…', '', 2200);
  await ui.fade(0, 900);
  const ben = player.char, bp = player.pos.clone();
  // three drones drop out of the sky
  const ds = [0, 1, 2].map(() => new Drone(g, P.drone));
  ds.forEach((dr, i) => { const a = player.yaw + (i - 1) * 0.6; dr.pos.set(bp.x + Math.sin(a) * 9, H(bp.x, bp.z) + 30 + i * 5, bp.z + Math.cos(a) * 9); dr.orbit = a; });
  const lasers = new Lasers(g);
  const hoverAt = (dr, dt, R = 8, hgt = 4.2) => {
    dr.t += dt; dr.orbit += dt * 0.35;
    const tx = player.pos.x + Math.sin(dr.orbit) * R, tz = player.pos.z + Math.cos(dr.orbit) * R;
    const ty = Math.max(H(tx, tz), player.pos.y) + hgt + Math.sin(dr.t * 1.7) * 0.5;
    dr.pos.x += (tx - dr.pos.x) * Math.min(1, dt * 1.2); dr.pos.z += (tz - dr.pos.z) * Math.min(1, dt * 1.2); dr.pos.y += (ty - dr.pos.y) * Math.min(1, dt * 1.5);
    dr.root.rotation.y = Math.atan2(player.pos.x - dr.pos.x, player.pos.z - dr.pos.z);
    dr.root.rotation.z = Math.sin(dr.t * 1.3) * 0.12; dr.root.rotation.x = 0.25;
    dr.jet.material.opacity = 0.7 + Math.random() * 0.3;
    if (dr.hurt > 0) { dr.hurt -= dt; if (Math.random() < dt * 20) particles.burst(dr.pos, 3, [3, 2, 0.8], 4, 0.3, 0.04, 8); if (Math.random() < dt * 8) particles.smokePuff(dr.pos, 0.6, 0.06); }
  };
  const upd = (dt) => { lasers.update(dt, player); };
  g.updaters.add(upd);
  // ---- cutscene: they arrive
  d.begin();
  audio.play('shipEngine', { volume: 0.5, rate: 1.6 });
  const fw = V(Math.sin(player.yaw), 0, Math.cos(player.yaw));
  ben.lookAt(bp.clone().addScaledVector(fw, 9).setY(bp.y + 6));
  // low behind Ben, looking past him into the sky over the crater
  d.cut(bp.clone().addScaledVector(fw, -3.2).add(V(fw.z * 1.0, 1.0, -fw.x * 1.0)), bp.clone().addScaledVector(fw, 9).setY(bp.y + 8), 55);
  const y0 = ds.map((dr) => dr.pos.y);
  await d.tween(3.0, (k) => { ds.forEach((dr, i) => { const gy = H(dr.pos.x, dr.pos.z) + 3.2 + i * 0.4; dr.pos.y = y0[i] + (gy - y0[i]) * (1 - (1 - k) ** 3); dr.root.rotation.y = Math.atan2(bp.x - dr.pos.x, bp.z - dr.pos.z); dr.root.rotation.x = 0.25; dr.jet.material.opacity = 0.7 + Math.random() * 0.3; }); }, 'linear');
  d.cut(bp.clone().addScaledVector(fw, -3.2).add(V(fw.z * 1.0, 1.0, -fw.x * 1.0)), bp.clone().addScaledVector(fw, 9).setY(bp.y + 3.4), 50);
  await d.wait(0.8);
  ben.setExpression('surprised', 1);
  clearCut(g, bp, player.yaw, 2.2, 1.3, 1.25, 40);
  await d.say('Ben', "Uh… those don't look like park rangers.", ben);
  // the scan: a red fan of light sweeping over Ben, stopping on the watch
  const scan = new THREE.Mesh(new THREE.ConeGeometry(1.2, 5, 24, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 0.12, 0.08), transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  world.scene.add(scan);
  const d0 = ds[1];
  { const toD = d0.pos.clone().sub(bp).setY(0).normalize(), sd = V(-toD.z, 0, toD.x);
    const D = Math.hypot(d0.pos.x - bp.x, d0.pos.z - bp.z), mid = bp.clone().addScaledVector(toD, D * 0.45); // side on, with Ben and the drone both well inside the frame
    d.cut(mid.clone().addScaledVector(sd, D * 0.95 + 1.5).setY(bp.y + 1.7), mid.clone().setY(bp.y + 1.2), 46, { clear: 4.5 }); }
  audio.beep(520, 0.4, 0.06, 'sawtooth');
  await d.tween(1.6, (k) => {
    const tgt = V(bp.x + Math.sin(k * 9) * 0.6 * (1 - k), bp.y + 0.2 + k * 0.8, bp.z);
    scan.position.copy(d0.pos).lerp(tgt, 0.5); scan.lookAt(tgt); scan.rotateX(-Math.PI / 2);
    scan.scale.set(1, d0.pos.distanceTo(tgt) / 5, 1);
  });
  world.scene.remove(scan);
  ben.setPose('watch');
  await d.say('Ben', "And they're staring right at the watch. Great. Just great.", ben);
  ben.setPose(null); ben.clearExpression(); ben.lookAt(null);
  d.end();
  rig.snapBehind(player.yaw);
  audio.startMusic('action'); audio.setMusicMood('action');
  // ---- run! (the watch is still recharging)
  let left = 16;
  ui.objective('Run! Dodge the lasers until the Omnitrix recharges');
  story.bark('Ben', "Okay, okay — new plan: RUN!", ben);
  await every(story, (dt) => {
    left -= dt;
    for (const dr of ds) {
      hoverAt(dr, dt, 7.5, 3.0);
      dr.cool -= dt;
      if (dr.cool <= 0) { // aim near Ben, not at him: they want the watch, not a crater
        dr.cool = 1.4 + Math.random() * 1.4;
        const lead = V(player.vel?.x || 0, 0, player.vel?.z || 0).multiplyScalar(0.25);
        const off = V((Math.random() - 0.5) * 3.2, 0, (Math.random() - 0.5) * 3.2);
        if (off.length() < 1.2) off.setLength(1.2);
        const to = player.pos.clone().add(lead).add(off); to.y = H(to.x, to.z);
        lasers.fire(dr.pos.clone().add(V(0, 0.1, 0)), to);
      }
    }
    ui.objective(`Run! Dodge the lasers until the Omnitrix recharges   ${Math.max(0, left).toFixed(0)}s`);
    if (left <= 0) return { done: true };
    return { prompt: ['sprint', 'Sprint!'] };
  });
  omnitrix.setState('idle'); audio.beep(990, 0.12, 0.1, 'sine'); audio.beep(1480, 0.18, 0.08, 'sine');
  story.bark('Ben', "It's green! Finally!", ben);
  ui.objective('Use the Omnitrix');
  await every(story, (dt) => {
    for (const dr of ds) { hoverAt(dr, dt, 8, 3.0); }
    if (input.pressed('omni')) return { done: true };
    return { prompt: ['omni', 'Press the Omnitrix dial'] };
  });
  lasers.clear();
  await transformTo(story, 'heatblast');
  // ---- Heatblast vs the drones
  const oldTargets = world.burnTargets, oldHit = player.onFireballHit;
  world.burnTargets = ds; player.aimTargets = ds;
  let down = 0;
  player.onFireballHit = (pos, target) => {
    if (!target || !(target instanceof Drone) || !target.alive) return;
    target.hp--; target.hurt = 1.2; particles.burst(target.pos, 30, [3, 2, 0.8], 7, 0.5, 0.05, 8);
    audio.play('rockBreak', { volume: 0.4, rate: 1.8 });
    target.cool = Math.max(target.cool, 0.8);
    if (target.hp <= 0) {
      target.alive = false; down++;
      boom(g, target.pos.clone(), 1.3);
      fx.debris.spawn(target.pos.clone(), 10, new THREE.MeshStandardMaterial({ color: 0x3a3e44, metalness: 0.7, roughness: 0.4 }), 0.22, 8);
      // the wreck drops
      const wreck = target.model; target.root.remove(target.eye); target.root.remove(target.jet);
      const fall = { v: 0 };
      const f = (dt) => {
        fall.v -= 18 * dt; target.pos.y += fall.v * dt; target.root.rotation.x += dt * 3; target.root.rotation.z += dt * 2;
        const gy = H(target.pos.x, target.pos.z) + 0.3;
        if (target.pos.y <= gy) { target.pos.y = gy; target.root.rotation.set(0.6, target.root.rotation.y, 1.2); particles.burst(target.pos, 20, [0.4, 0.35, 0.3], 3, 0.8, 0.12, 4); g.updaters.delete(f); for (let k = 0; k < 6; k++) particles.smokePuff(target.pos, 1, 0.06); }
      };
      g.updaters.add(f);
      wreck.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.color.setRGB(0.25, 0.22, 0.2); o.material.emissiveIntensity = 0; } });
      story.bark('Heatblast', ['One down!', "That's two! Who's next?", 'And that makes three. Scrap metal!'][down - 1], player.char);
    }
  };
  ui.objective('Heatblast: destroy the drones (0/3)');
  await every(story, (dt) => {
    tick(story, fx, dt);
    for (const dr of ds) {
      if (!dr.alive) continue;
      hoverAt(dr, dt, 8 + Math.sin(dr.t * 0.5) * 2, 2.8);
      dr.cool -= dt;
      if (dr.cool <= 0) { // now they mean it
        dr.cool = 1.6 + Math.random() * 1.2;
        const to = player.pos.clone().add(V((Math.random() - 0.5) * 1.6, 0.9, (Math.random() - 0.5) * 1.6));
        lasers.fire(dr.pos.clone(), to);
      }
    }
    // smoke and sparks from the fallen ones
    for (const dr of ds) if (!dr.alive && Math.random() < dt * 3) particles.smokePuff(dr.pos, 0.8, 0.05);
    ui.objective(`Heatblast: destroy the drones (${down}/3)`);
    if (down >= 3) return { done: true };
    return { prompt: down === 0 ? ['attack', 'Throw fireballs (aim locks on)'] : null };
  });
  ui.objective(null);
  lasers.clear();
  world.burnTargets = oldTargets; player.aimTargets = null; player.onFireballHit = oldHit;
  await wait(1.6);
  await timeoutBack(story, 'heatblast');
  g.updaters.delete(upd);
  return ds;
}

// ------------------------------------------------------------------ what the watch is for
/** A direction near `base` along which a 5 m-wide lane of `len` m from `p` has no trees, rocks or wrecks —
 *  so the run-in path, and the camera looking down it, stay clear. */
function clearDir(g, p, base, len, avoid = []) {
  const W = g.world, H = (x, z) => W.terrain.heightAt(x, z), a0 = Math.atan2(base.x, base.z);
  for (let i = 0; i < 36; i++) {
    const a = a0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 18);
    const dx = Math.sin(a), dz = Math.cos(a);
    let ok = true;
    for (let s = -3; s <= len && ok; s += 0.5) for (const o of [-2.4, -1.6, -0.8, 0, 0.8, 1.6, 2.4]) {
      const q = V(p.x + dx * s + dz * o, 0, p.z + dz * s - dx * o); q.y = H(q.x, q.z) + 1;
      if (W.collision.hit(q, q.y - 1, 6) || (s > 1 && avoid.some((w) => Math.hypot(w.x - q.x, w.z - q.z) < 1.6))) { ok = false; break; }
    }
    if (ok) return V(dx, 0, dz);
  }
  return base;
}

export async function heroChoice(story, wrecks) {
  // start loading Chapter 3 now, during the talk, so the city is ready when this chapter ends
  if (story.g.world.quality >= 1) import('./chapter3.js').then((m) => m.preload(story.g)).catch((e) => console.warn('ch3 preload', e)); // (tablets can't hold the forest and the city together: they load it behind the chapter's card)
  const g = story.g, { director: d, ui, player, audio, max, gwen, rig } = g; const H = story.H;
  const ben = player.char, bp = player.pos.clone();
  const wp = (wrecks || []).map((w) => w.pos.clone());
  const fwd = V(Math.sin(player.yaw), 0, Math.cos(player.yaw));
  // Grandpa Max and Gwen come running from the camp
  const campDir = clearDir(g, bp, V(-bp.x, 0, -bp.z).normalize(), 19, wp);
  for (const [c, s] of [[max, 1], [gwen, -1]]) {
    c.heldProp = null; c.seatProp = null; c.sitW = 0; c.setPose(null); c.root.visible = true; c.clearExpression();
    const p = bp.clone().addScaledVector(campDir, 16).add(V(campDir.z * s * 1.2, 0, -campDir.x * s * 1.2));
    c.root.position.set(p.x, H(p.x, p.z), p.z);
  }
  d.begin();
  player.placeAt(bp.x, bp.z, Math.atan2(campDir.x, campDir.z)); // Ben turns towards the voices
  audio.setMusicMood('calm');
  const stopAt = (s) => bp.clone().addScaledVector(campDir, 2.2).add(V(campDir.z * s * 0.9, 0, -campDir.x * s * 0.9));
  d.cut(bp.clone().addScaledVector(campDir, -2.3).add(V(campDir.z * 0.9, 1.45, -campDir.x * 0.9)), bp.clone().addScaledVector(campDir, 6).setY(bp.y + 1.1), 42); // over Ben's shoulder
  ben.lookAt(max.bones.head);
  const side = V(-campDir.z, 0, campDir.x);
  const runs = [npcWalk(story, max, stopAt(1), 3.4), npcWalk(story, gwen, stopAt(-1), 3.6)];
  await d.say('Grandpa Max', "Ben! BEN! We heard explosions clear back at camp!", max, { auto: 600 });
  await Promise.all(runs);
  const face = (c, at) => { c.root.rotation.y = Math.atan2(at.x - c.root.position.x, at.z - c.root.position.z); };
  for (const c of [max, gwen]) { face(c, bp); c.lookAt(ben.bones.head); }
  player.yaw = Math.atan2(max.root.position.x - bp.x, max.root.position.z - bp.z); player._sync?.();
  ben.lookAt(max.bones.head);
  // over-the-shoulder shot of `subj`'s face, from behind `over` (positions from the real head bones)
  const head = (c) => c.bones.head.getWorldPosition(new THREE.Vector3());
  const ots = (subj, over, sideK = 1, fov = 34) => {
    const a = head(subj), o = head(over), dir = o.clone().sub(a).setY(0).normalize(), side = V(-dir.z, 0, dir.x);
    const pos = o.clone().addScaledVector(dir, 0.85).addScaledVector(side, 0.6 * sideK); pos.y = Math.max(o.y, a.y) + 0.08;
    d.cut(pos, a.clone().setY(a.y - 0.06), fov);
  };
  ots(max, ben, 1);
  max.setExpression('surprised', 0.6);
  await d.say('Grandpa Max', "Are you hurt? What happened out here?", max);
  ots(ben, max, -1);
  ben.setExpression('happy', 0.8);
  await d.say('Ben', "I'm fine! Better than fine. These robot things came after the watch — and I trashed them. Me!", ben);
  ots(gwen, ben, -1);
  if (wp[0]) gwen.lookAt(wp[0].clone().setY(wp[0].y + 0.3)); else gwen.lookAt(ben.bones.head);
  gwen.setExpression('surprised', 0.5);
  await d.say('Gwen', "Robots. In the woods. Who sends robots after a ten-year-old?", gwen);
  // Max walks over to the nearest wreck and kneels beside it
  const wreck = wp.slice().sort((p, q) => p.distanceTo(bp) - q.distanceTo(bp))[0];
  if (wreck && wreck.distanceTo(bp) < 14) {
    const m0 = max.root.position, toW = V(wreck.x - m0.x, 0, wreck.z - m0.z), L = toW.length();
    const kp = m0.clone().addScaledVector(toW.normalize(), Math.max(0, L - 0.9));
    await npcWalk(story, max, kp, 1.6);
    face(max, wreck); max.lookAt(wreck); max.setPose('kneel');
    const mid = kp.clone().lerp(wreck, 0.5), perp = V(-toW.z, 0, toW.x);
    d.cut(mid.clone().addScaledVector(perp, 3.4).addScaledVector(toW, -0.9).setY(mid.y + 1.5), mid.clone().addScaledVector(toW, -0.3).setY(mid.y + 0.75), 42);
  } else ots(max, ben, 1);
  max.setExpression('angry', 0.3);
  await d.say('Grandpa Max', "Someone who knows exactly what that watch is. These things aren't from around here… and whoever built them won't stop at three.", max);
  max.setPose(null); max.clearExpression();
  await npcWalk(story, max, stopAt(1), 1.4); face(max, bp); max.lookAt(ben.bones.head);
  player.yaw = Math.atan2(max.root.position.x - bp.x, max.root.position.z - bp.z); player._sync?.();
  ots(ben, max, -1);
  ben.setExpression('relaxed', 0.6); ben.setPose('watch');
  await d.say('Ben', "Then I'm not taking it off. Think about it, Grandpa — I could actually help people with this thing.", ben);
  ben.setPose(null);
  await d.say('Ben', "Not just goof around. Really help. Like a hero.", ben);
  ots(max, ben, 1);
  max.setExpression('happy', 0.7); max.playAction('nod', 0.8);
  await d.say('Grandpa Max', "Heroes don't show off, and they don't go it alone. If you want to use it to help people, we do it together. As a team. Deal?", max);
  ots(ben, max, -1);
  ben.setExpression('happy', 1); ben.setPose('wave');
  await d.say('Ben', "Deal! …So can I still use it to scare Cash and J.T.?", ben);
  ben.setPose(null);
  ots(gwen, ben, -1);
  gwen.setExpression('angry', 0.5); gwen.lookAt(ben.bones.head);
  await d.say('Gwen', "Unbelievable. The fate of the world, and he's thinking about payback.", gwen);
  // wide side-on shot of all three, rising slowly
  const cen = bp.clone().add(max.root.position).add(gwen.root.position).multiplyScalar(1 / 3);
  d.cut(cen.clone().addScaledVector(side, 6.5).addScaledVector(campDir, -1.5).setY(cen.y + 1.6), cen.clone().setY(cen.y + 1.0), 44);
  d.move(cen.clone().addScaledVector(side, 8.5).addScaledVector(campDir, -3).setY(cen.y + 4.5), cen.clone().setY(cen.y + 1.0), 6, { fov: 46 });
  ui.caption('END OF CHAPTER 2', 'Ben has chosen to use the Omnitrix to help others', 0);
  await d.wait(3.4);
  await ui.fade(1, 1100); // straight to black: Chapter 3 follows, no free-roam gap
  ui.hideCaption();
  for (const c of [ben, max, gwen]) { c.clearExpression(); c.lookAt(null); c.setPose(null); }
  d.end();
  rig.snapBehind(player.yaw);
}

/** Everything after the alien tests: called by the story once XLR8 has timed out. */
export async function chapter2c(story) {
  const fx = story._fx || { debris: new Debris(story.g.world.scene, story.g.world.terrain) };
  const wrecks = await drones(story, fx);
  await heroChoice(story, wrecks);
}

function director_dt(d) { return d.lastDt || 1 / 60; }
