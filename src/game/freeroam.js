// Free roam: the whole city to play in, with every unlocked form on the wheel. Starts after the latest chapter, or from
// the title screen.
import * as THREE from 'three';
import { loadCity, CITY_Z } from '../world/city.js';
import { FORM_INFO, infoOf, loadForm, loadForms } from './forms.js';
import { guard } from '../core/loadguard.js';
import { FormWheel } from './wheel.js';
import { Powers } from './powers.js';
import { MiniMap } from './minimap.js';
import { parkVan } from './chapter3.js';
import { impact } from '../fx/impact.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HERO_TIME = 240, RECHARGE = 9; // seconds: how long a form lasts, how long the dial needs afterwards
/** Where it begins: the plaza in front of the museum, next to the parked van. */
const START = { x: 7, z: 149.5, yaw: -0.12 }, VAN = { x: 26.5, z: 144.35, yaw: Math.PI / 2 };

export const wheelItems = () => {
  const items = FORM_INFO.map((f) => ({ ...f }));
  while (items.length < 10) items.push({ id: 'locked' + items.length, name: '', color: '#7b878d', locked: true });
  return items;
};

/** Load whatever is still missing for free roam (the city and all the forms). */
export function preloadRoam(g, say) {
  return (g._roamP ||= (async () => {
    const step = (m) => { guard.step(m); say(m); }, small = g.world.quality < 1, pending = loadCity(g, say); if (small) await pending; // tablets: one big thing at a time
    step('Calling the aliens…'); const all = loadForms(g, small ? [] : undefined); if (small) for (const f of FORM_INFO) await loadForm(g, f.id);
    const [city] = await Promise.all([pending, all]); step('Waking the city up…'); await city.startPhysics(); guard.done(20000); return city;
  })());
}

export async function freeRoam(story, { time = 'day' } = {}) {
  const g = story.g, { ui, player, rig, world, gwen, max, audio, omnitrix } = g;
  story.state = 'roam'; story.ext = null; ui.objective(null); ui.setMarker(null); ui.prompt(null); ui.boss(null); player.onAttack = player.onLand = null; player.aimTargets = null; player.rooted = false;
  const here = !!g._cityP; await ui.fade(1, here ? 700 : 300); // (it's already loaded when Chapter 3 has just ended)
  if (!here) { ui.caption('Washington B.C.', 'Loading the city…', 0); g.hold = true; await sleep(60); }
  const pending = preloadRoam(g, (m) => ui.caption('Washington B.C.', m, 0));
  const city = await pending.finally(() => { g.hold = false; }); g.city = city;
  // everyone in place, by day, before the picture comes back
  if (!city.active) { city.time = time; city.enter(); } else { city.setTime(time); city.setPlace('street'); }
  city.people(null); city.tidy(); city.live = true; city.cordon.visible = false; city.closeStreet(false); city.lightCast();
  for (const c of g.extra || []) if (c.root && c !== gwen && c !== max) c.root.visible = false; // the chapter's actors go home
  const S = (g.ch3S ||= { city }); if (S.skel) S.skel.visible = false; parkVan(g, S, VAN.x, VAN.z, VAN.yaw);
  const H = (x, z) => world.terrain.heightAt(x, z), put = (c, x, z, yaw) => { c.setPose(null); c.sitW = 0; c.seatProp = null; c.heldProp = null; c.speed = 0; c.lookAt(null); c.root.position.set(x, H(x, z + CITY_Z), z + CITY_Z); c.root.rotation.y = yaw; c.root.visible = true; };
  put(max, 19.4, 148.7, 2.5); put(gwen, 21.3, 148.2, -2.2); city.walkers = [gwen, max];
  if (!omnitrix.group.parent) omnitrix.attachTo(g.ben); omnitrix.setState('idle');
  player.setForm('ben'); player.placeAt(START.x, START.z + CITY_Z, START.yaw); rig.mode = 'follow'; g.titleCam = false; rig.snapBehind(START.yaw); rig.pitch = 0.12;
  g.compileAll?.(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const roam = new Roam(story, city); g.roam = roam; const mini = (g.minimap ||= new MiniMap(g, city.map)); mini.pins = [{ x: VAN.x, z: VAN.z, kind: 'van' }]; mini.show(g.pauseMenu?.o.store.get('ben10.map') !== '0'); story.ext = (dt) => roam.update(dt);
  g.input.setTouchButton('omni', true); document.body.classList.add('roam'); audio.stopMusic(); ui.hideCaption(); ui.caption('Free roam', 'Washington B.C.', 4200);
  // a look down the avenue from above, then down behind him
  const d = g.director, S0 = V(START.x, H(START.x, START.z + CITY_Z), START.z + CITY_Z), back = V(-Math.sin(START.yaw), 0, -Math.cos(START.yaw)), W = (x, y, z) => V(x, y, z + CITY_Z);
  d.begin(); d.cut(W(-4, 44, -36), W(2, 14, 190), 50); ui.fade(0, 1200); await d.move(W(-5, 26, 66), W(3, 9, 196), 3.2, { fov: 48, e: 'inOut' });
  await d.move(S0.clone().addScaledVector(back, 3.6).add(V(0, 1.9, 0)), S0.clone().addScaledVector(back, -6).add(V(0, 1.25, 0)), 2.6, { fov: 55, e: 'inOut' }); d.end(); rig.snapBehind(START.yaw); rig.pitch = 0.12; ui.showHUD(true);
  setTimeout(() => { if (g.roam === roam) ui.objective(g.input.device === 'touch' ? 'Explore the city  ·  tap the dial to choose a form' : `Explore the city  ·  ${g.input.glyph('omni')} opens the form wheel`); }, 3200);
  setTimeout(() => { if (g.roam === roam) ui.objective(null); }, 15000);
  return roam;
}

class Roam {
  constructor(story, city) {
    const g = this.g = story.g; this.story = story; this.city = city; this.powers = new Powers(g, city); this.powers.attach();
    this.wheel = g.wheel ||= new FormWheel(g.input, g.audio, wheelItems()); this.left = 0; this.charge = 0; this.busy = false; this.chat = 0; this._safe = g.player.pos.clone();
  }
  get form() { return this.g.player.formName; }

  update(dt) {
    const g = this.g, { ui, input, player, omnitrix } = g; let prompt = null;
    // ---- the wheel (time all but stops while it's open)
    if (this.wheel.isOpen) {
      const r = this.wheel.update(); if (r) { this._closed(); if (r.pick && r.pick !== this.form) this.change(r.pick); else if (r.pick) this.change('ben'); }
    } else if (input.pressed('omni') && !this.busy) {
      if (this.charge > 0) { g.audio.beep(220, 0.25, 0.1, 'square'); ui.toast?.('Recharging'); } else { this.wheel.open(this.form); g.menu = true; g.timeScale = 0.06; document.body.classList.add('wheel-open'); document.exitPointerLock && input.device === 'touch' && document.exitPointerLock(); }
    }
    // ---- how long a form lasts
    if (player.isAlien && !this.busy) {
      const was = this.left; this.left -= dt; ui.omni(true, this.left / HERO_TIME, infoOf(this.form).name.toUpperCase()); if (this._hue !== this.form) { this._hue = this.form; ui.el.omniLabel.style.color = infoOf(this.form).color; ui.el.omniLabel.style.textShadow = `0 0 10px ${infoOf(this.form).color}66`; }
      if (this.left < 8 && Math.floor(was) !== Math.floor(this.left)) g.audio.beep(1800, 0.08, 0.1);
      if (this.left <= 0) this.change('ben', true);
    } else if (!this.busy) {
      if (this.charge > 0) { this.charge -= dt; ui.omni(true, 1 - this.charge / RECHARGE, 'RECHARGING'); if (this.charge <= 0) { omnitrix.setState('idle'); g.audio.beep(1480, 0.18, 0.08, 'sine'); } } else ui.omni(true, 1, ''); if (this._hue !== 'ben') { this._hue = 'ben'; ui.el.omniLabel.style.color = ''; ui.el.omniLabel.style.textShadow = ''; }
    }
    this.powers.update(dt); this._edge(dt); g.minimap?.update(dt);
    // ---- a word with the family
    this.chat -= dt; for (const [c, lines] of [[g.gwen, GWEN], [g.max, MAX]]) { const d = c.root.position.distanceTo(player.pos); c.lookAt(d < 4.5 ? player.char.bones.head : null); if (d < 2.6 && !prompt) { prompt = ['interact', `Talk to ${c.name}`]; if (input.pressed('interact') && this.chat <= 0) { this.chat = 1.6; const k = player.isAlien ? 'alien' : 'ben', l = lines[k]; c._li = ((c._li ?? -1) + 1) % l.length; this.story.bark(c.name, l[c._li], c); } } }
    return g.menu ? null : prompt || this.powers.prompt();
  }
  _closed() { const g = this.g; g.menu = false; g.inputBlock = 2; g.timeScale = 1; document.body.classList.remove('wheel-open'); }

  /** Change form where he stands: about a second for Ben (he slaps the dial), at once from one form to another. */
  async change(name, timedOut = false) {
    const g = this.g, { player, omnitrix, audio, ui, rig, particles, input } = g; if (this.busy) return; this.busy = true;
    const from = this.form, info = infoOf(name), rgb = info ? new THREE.Color(info.color) : new THREE.Color(timedOut ? '#ff5a4a' : '#8dff6a');
    if (from === 'ben') {
      const still = player.grounded && player.curSpeed < 3; omnitrix.setHolo(g.holoTex?.[name]); omnitrix.setState('active'); audio.beep(990, 0.12, 0.1, 'sine');
      if (still) { player.rooted = true; player.char.setPose('slapWatch'); } await sleep(still ? 430 : 160); audio.beep(220, 0.08, 0.25, 'square'); rig.shake(0.2);
    }
    // the flash, a ring of light on the ground, and the new shape
    const p = player.pos, c = [rgb.r * 2.4 + .2, rgb.g * 2.4 + .2, rgb.b * 2.4 + .2], mid = p.clone().setY(p.y + 1);
    audio.play('omniTransform', { volume: 0.7, rate: 1.35, reverb: 0.3, offset: 0.45 }); setTimeout(() => audio.play('flameBurst', { volume: 0.3, rate: 0.7, reverb: 0.4 }), 60);
    ui.flash(0.55, 420, timedOut ? '#ff8a7a' : '#d2ffc0'); impact(g, mid, { color: [rgb.r, rgb.g, rgb.b], size: 3.4, stop: 0, shake: 0.35, ring: true, sparks: 0, rumble: 0.7 }); particles.energy(mid, c, 26, 1.0, 4); particles.burst(mid, 60, c, 7, 0.8, 0.09, 3); this._ring(p, rgb);
    player.rooted = false; player.setForm(name); omnitrix.setState(name === 'ben' && timedOut ? 'charging' : 'idle'); this.powers.reset();
    if (name === 'ben') { this.left = 0; this.charge = timedOut ? RECHARGE : 0; if (from !== 'ben') player.char.setExpression?.('surprised', 0.6), setTimeout(() => g.ben.clearExpression?.(), 900); }
    else { this.left = HERO_TIME; ui.toast(info.name.toUpperCase()); if (player.grounded && player.curSpeed < 1) this._flourish(name); }
    this.busy = false; input.lastTap = null;
  }
  /** A short pose after changing, dropped as soon as he moves. */
  _flourish(name) {
    const g = this.g, c = g.player.char; c.setPose(name === 'wildmutt' ? 'roar' : 'hero'); if (name === 'wildmutt' || name === 'fourarms') g.audio.play('roar', { volume: 0.55, rate: name === 'fourarms' ? 0.75 : 1 }); const t0 = performance.now();
    const f = () => { if (g.player.char !== c || performance.now() - t0 > 1100 || Math.hypot(g.input.move.x, g.input.move.y) > 0.1 || g.player.attackCooldown > 0.05 || !g.player.grounded) { if (c.pose === 'hero' || c.pose === 'roar') c.setPose(null); g.updaters.delete(f); } }; g.updaters.add(f);
  }
  _ring(p, rgb) {
    const g = this.g, m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 56).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: rgb.clone().multiplyScalar(2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); m.position.copy(p).setY(p.y + 0.06); g.scene.add(m); let t = 0;
    const f = (dt) => { t += dt; const k = t / 0.55; m.scale.setScalar(0.6 + 5.5 * (1 - (1 - Math.min(1, k)) ** 3)); m.material.opacity = Math.max(0, 0.8 * (1 - k)); if (k >= 1) { g.updaters.delete(f); m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); } }; g.updaters.add(f);
  }

  /** The world ends in water and hills: deep water and the far wilds turn him back gently. */
  _edge(dt) {
    const g = this.g, p = g.player.pos, z = p.z - CITY_Z, far = Math.max(-340 - p.x - 330, p.x - 234 - 330, -530 - z - 330, z - 259 - 330);
    if (far > 0) { const k = Math.min(1, dt * 3); p.x += (this._safe.x - p.x) * k * 0.2; p.z += (this._safe.z - p.z) * k * 0.2; if (!(this._told > 0)) { this._told = 12; this.story.bark(g.player.isAlien ? infoOf(this.form).name : 'Ben', "Nothing out here but trees. Better turn around.", g.player.char); } } else this._safe.lerp(p, Math.min(1, dt));
    this._told = Math.max(0, (this._told || 0) - dt);
  }
}

const GWEN = {
  ben: ['The museum opens at ten. You could learn something. Just saying.', 'Try not to get run over while you stare at that watch.', 'I counted nine kinds of taxi so far. It is a very long day.', 'If you find a bakery, I would like a croissant. Please.'],
  alien: ['Could you be any more obvious?', 'People are filming you. Again.', 'Whatever you broke, I was never here.'],
};
const MAX = {
  ben: ['Take your time, sport. The old van needs to cool down anyway.', 'Stay on the pavement and look both ways, all right?', 'There is a park behind the museum, and a harbour to the south. Go and have a look!', 'Back by dinner. I am making something special.'],
  alien: ['Easy with that, kiddo. This town only has so many windows.', 'Remember: help people first, show off second.', 'Careful. That thing times out when you need it most.'],
};
