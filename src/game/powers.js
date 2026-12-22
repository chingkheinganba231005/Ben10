// What each form can do in the open world. Attacks act on whatever is around: they ask the city's physics to push,
// break and burn things (city.phys, loaded a moment after the city), and bring their own light, dust and sound.
import * as THREE from 'three';
import { Debris } from './chapter2b.js';
import { impact, splat } from '../fx/impact.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export class Powers {
  constructor(g, city) { this.g = g; this.city = city; this.debris = new Debris(g.world.scene, g.world.terrain); this.shots = []; this.combo = 0; this.last = -9; this.t = 0; this.used = {}; }
  attach() { const p = this.g.player; p.onAttack = (f, rig, tap) => this.attack(f, rig, tap); p.onLand = (f, vy) => this.land(f, vy); p.onFireballHit = (pos) => { this.phys?.blast(pos, 3, 1400, { heat: 1 }); const w = this.phys?.face(pos, 0.7); if (w) this.city.fx?.wall(w.point, w.normal, 0.5, true); else if (pos.y - this.g.world.terrain.heightAt(pos.x, pos.z, pos.y + 0.5) < 0.6) this.city.fx?.scorch.add(pos.clone().setY(this.g.world.terrain.heightAt(pos.x, pos.z, pos.y + 0.5)), V(0, 1, 0), 1.9); }; }
  detach() { const p = this.g.player; p.onAttack = p.onLand = p.onFireballHit = null; }
  reset() { this.combo = 0; this.pound = 0; }
  get phys() { return this.city.phys; }
  get fwd() { const y = this.g.player.yaw; return V(Math.sin(y), 0, Math.cos(y)); }

  attack(form, rig, tap) {
    const { player, audio } = this.g, c = player.char; this.used[form] = true;
    if (form === 'ben') { player.attackCooldown = 0.42; c.playAction(this.combo++ % 2 ? 'cross' : 'jab', 0.38); this.after(0.14, () => this.phys?.strike(player.pos, this.fwd, 1.2, 60, { by: 'ben' })); }
    else if (form === 'wildmutt') { player.attackCooldown = 0.95; c.playAction('smash', 0.85); audio.play('roar', { volume: 0.6, rate: 0.95 + Math.random() * 0.1 }); this.after(0.42, () => this.slam(1.4, 1.5, 5000)); }
    else if (form === 'fourarms') this.punch();
    else if (form === 'diamondhead') this.volley(rig, tap);
    else if (form === 'stinkfly') this.spit(rig, tap);
    else if (form === 'xlr8') { player.attackCooldown = 0.5; c.playAction('jab', 0.22); this.after(0.06, () => { this.gust(); }); }
    else if (form === 'greymatter') { player.attackCooldown = 0.6; c.playAction('zap', 0.45); this.after(0.18, () => this.zap()); }
  }
  after(s, fn) { (this.later ||= []).push({ t: s, fn }); }

  /** Four Arms: jab, cross, jab, then a haymaker; a pause starts the combination again. */
  punch() {
    const { player, audio } = this.g; if (this.t - this.last > 0.95) this.combo = 0; this.last = this.t; const n = this.combo++ % 4, big = n === 3;
    player.attackCooldown = big ? 0.6 : 0.3; player.char.playAction(big ? 'haymaker' : n % 2 ? 'cross' : 'jab', big ? 0.6 : 0.38); audio.play('whoosh', { volume: big ? 0.55 : 0.35, rate: big ? 0.7 : 1.1 + Math.random() * 0.2 });
    this.after(big ? 0.26 : 0.15, () => { const at = player.pos.clone().addScaledVector(this.fwd, 1.9).setY(player.pos.y + 1.5), hit = this.phys?.strike(player.pos, this.fwd, big ? 2.9 : 2.4, big ? 16000 : 6500, { up: big ? 0.45 : 0.22, by: 'fourarms' }); if (hit) { impact(this.g, hit.point || at, { size: big ? 2.8 : 1.7, stop: big ? 0.11 : 0.05, shake: big ? 0.7 : 0.35, rumble: big ? 1 : 0.5 }); return; } const w = this.phys?.face(at, big ? 1.3 : 0.9); if (w) { this.city.fx?.wall(w.point, w.normal, big ? 0.9 : 0.35); impact(this.g, w.point.clone().addScaledVector(w.normal, 0.2), { size: big ? 2 : 1.2, stop: big ? 0.08 : 0.04, shake: big ? 0.6 : 0.3, sparks: 10, rumble: big ? 0.9 : 0.4 }); } });
  }
  /** Both fists or paws into the ground: dust, a ring, everything near jumps. */
  slam(ahead, size, power) {
    const { player, particles, rig, audio, input } = this.g, p = player.pos.clone().addScaledVector(this.fwd, ahead); rig.shake(0.35 + size * 0.15); input.rumble(0.8, 300); audio.play('rockBreak', { volume: 0.6, rate: 0.55 });
    for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283; particles.smokePuff(V(p.x + Math.cos(a) * size, p.y + 0.15, p.z + Math.sin(a) * size), 0.8 + size * 0.3, 0.55, 0.3); } particles.burst(p.clone().setY(p.y + 0.1), 24, [0.55, 0.52, 0.48], 4 + size, 0.6, 0.06, 12);
    this.phys?.blast(p, 2.6 + size * 1.2, power, { up: 0.8, by: player.formName }); if (this.city.fx && size > 1.2) { this.city.fx.cracks.add(p, V(0, 1, 0), size * 1.5); this.city.fx.chips.spawn(p, 14, 'stone', { speed: 3.2, spread: size * 0.5 }); }
  }
  /** Diamondhead: three shards from the hand; they stick where they land for a while. */
  volley(rig, tap) {
    const { player, audio, world } = this.g; player.attackCooldown = 0.32; const aim = player.aimPoint(rig, tap, new THREE.Vector3()); player.yaw = Math.atan2(aim.x - player.pos.x, aim.z - player.pos.z); player._sync(); player.char.playAction('throw', 0.4);
    if (!this.shardGeo) { this.shardGeo = new THREE.OctahedronGeometry(1, 0).scale(0.07, 0.07, 0.34); this.shardMat = new THREE.MeshStandardMaterial({ color: 0x7ff5d0, emissive: 0x2a9c80, emissiveIntensity: 0.6, roughness: 0.15, metalness: 0.1 }); }
    this.after(0.14, () => { const h = player.char.boneWorld('rightHand', new THREE.Vector3()); for (let k = 0; k < 3; k++) { const m = new THREE.Mesh(this.shardGeo, this.shardMat); m.position.copy(h); m.visible = !k; world.scene.add(m); const d = aim.clone().sub(h).normalize().add(V((Math.random() - 0.5) * 0.05, (Math.random() - 0.5) * 0.05, (Math.random() - 0.5) * 0.05)).normalize(); m.lookAt(m.position.clone().add(d)); this.shots.push({ kind: 'shard', m, d, v: d.clone().multiplyScalar(46), life: 1.6, wait: k * 0.05 }); } audio.play('crystalShot', { volume: 0.45, rate: 1.2 + Math.random() * 0.3 }); });
  }
  /** Stinkfly: a blob of slime along the line of sight. */
  spit(rig, tap) {
    const { player, audio, world } = this.g; player.attackCooldown = 0.35; player.char.playAction('spit', 0.4); audio.play('whoosh', { volume: 0.35, rate: 1.9 }); const from = player.char.bones.head.getWorldPosition(V(0, 0, 0)), to = player.aimPoint(rig, tap, V(0, 0, 0));
    this.slimeGeo ||= new THREE.SphereGeometry(0.2, 10, 8); this.slimeMat ||= new THREE.MeshStandardMaterial({ color: 0x9adf3a, emissive: 0x2c5210, roughness: 0.25 }); const m = new THREE.Mesh(this.slimeGeo, this.slimeMat); m.position.copy(from); world.scene.add(m); const d = to.sub(from).normalize(); this.shots.push({ kind: 'slime', m, d, v: d.clone().multiplyScalar(38), life: 2.4, wait: 0 });
  }
  gust() { const { player, particles, audio } = this.g, p = player.pos, f = this.fwd; audio.play('whoosh', { volume: 0.45, rate: 1.5 }); for (let i = 0; i < 12; i++) { const a = (Math.random() - 0.5) * 1.1, d = V(f.x * Math.cos(a) - f.z * Math.sin(a), 0, f.z * Math.cos(a) + f.x * Math.sin(a)); particles.burst(p.clone().addScaledVector(d, 1 + Math.random() * 2).setY(p.y + 0.4 + Math.random() * 1.1), 1, [0.5, 1.5, 2.8], 1, 0.35, 0.09, 0); } this.phys?.gust(p, f, 7, 900); }
  zap() {
    const { player, particles, audio } = this.g, at = player.pos.clone().addScaledVector(this.fwd, 0.5).setY(player.pos.y + 0.35), hit = this.phys?.short(player.pos, 3.2); audio.beep(1500, 0.06, 0.12, 'square'); particles.energy(hit ? hit.point : at, [0.6, 2.2, 3], hit ? 22 : 8, 0.4, 2); if (hit) impact(this.g, hit.point, { color: [0.6, 1.6, 2.2], size: 1.4, stop: 0, shake: 0.12, ring: true, rumble: 0.3 });
  }

  land(form, vy) {
    if (form === 'fourarms' && vy > 6.5) this.slam(0.3, 2.0, 9000 + vy * 500); else if (form === 'wildmutt') this.slam(0.6, 0.9, 2500); else if (form === 'diamondhead' && vy > 6) this.slam(0, 1.3, 5000);
    else if (vy > 15 && form !== 'stinkfly') { this.g.rig.shake(0.3); this.g.player.char.playAction('land', 0.5); }
  }

  /** The first times in a new form, say what the attack is. */
  prompt() {
    const f = this.g.player.formName, touch = this.g.input.device === 'touch'; if (this.used[f] || f === 'ben') return null;
    const T = { heatblast: 'Throw a fireball', wildmutt: 'Smash', diamondhead: 'Fire crystal shards', xlr8: 'Blast of wind', greymatter: 'Short-circuit a machine', fourarms: 'Punch — keep going for a combination', stinkfly: 'Spit slime' }[f]; return ['attack', touch ? T[0].toUpperCase() + T.slice(1) : T];
  }

  update(dt) {
    this.t += dt; const g = this.g, { world, player, particles } = g; this.debris.update(dt);
    if (this.later?.length) { const L = this.later; this.later = []; for (const e of L) { e.t -= dt; if (e.t <= 0) e.fn(); else this.later.push(e); } }
    const T = world.terrain;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i]; if (s.stuck) { s.life -= dt; if (s.life < 0.4) s.m.scale.multiplyScalar(Math.max(0, 1 - dt * 5)); if (s.life <= 0) { world.scene.remove(s.m); this.shots.splice(i, 1); } continue; }
      if (s.wait > 0) { s.wait -= dt; if (s.wait > 0) continue; s.m.visible = true; } s.life -= dt; if (s.kind === 'slime') { s.v.y -= 5 * dt; if (Math.random() < 0.5) particles.burst(s.m.position, 1, [0.7, 1.6, 0.25], 0.5, 0.3, 0.05, 2); }
      const n = Math.max(1, Math.ceil(s.v.length() * dt / 0.4)); let hit = s.life <= 0;
      for (let k = 0; k < n && !hit; k++) { s.m.position.addScaledVector(s.v, dt / n); const gy = T.heightAt(s.m.position.x, s.m.position.z, s.m.position.y), wy = this.city.waterAt(s.m.position.x, s.m.position.z); if (wy !== null && s.m.position.y < wy) { hit = 'water'; this.city.fx?.wade(s.m.position.clone().setY(wy), 0.7); } else if (s.m.position.y < gy || world.collision.hit(s.m.position, gy, 6)) hit = 'wall'; }
      if (!hit) continue; const p = s.m.position.clone();
      if (s.kind === 'slime') { if (hit === 'wall') { splat(g, p, 1.1); this.phys?.goo(p, 1.6); } world.scene.remove(s.m); this.shots.splice(i, 1); continue; }
      if (hit === 'wall') { particles.burst(p, 10, [0.8, 3, 2.4], 3, 0.4, 0.04, 6); this.phys?.blast(p, 0.9, 500, { by: 'shard', dir: s.d }); s.stuck = true; s.life = 5; s.m.position.addScaledVector(s.d, -0.12); if (Math.random() < 0.4) g.audio.play('crystalBreak', { volume: 0.2, rate: 1.4 }); } else { world.scene.remove(s.m); this.shots.splice(i, 1); }
    }
    // XLR8: a blue streak behind him, faster than a jog
    if (player.formName === 'xlr8' && player.curSpeed > 8) { if (!this.trail) { this.trail = false; import('../fx/trail.js').then((m) => { this.trail = new m.SpeedTrail(world.scene); }); } if (Math.random() < dt * player.curSpeed) particles.burst(player.pos.clone().setY(player.pos.y + 0.3 + Math.random() * 1.2), 1, [0.4, 1.6, 3.2], 0.3, 0.3, 0.08, 0); }
    if (this.trail) this.trail.update(dt, player.pos, player.formName === 'xlr8' && player.curSpeed > 9);
  }
}
