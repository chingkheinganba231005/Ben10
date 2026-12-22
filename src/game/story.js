import * as THREE from 'three';
import { chapter2 } from './chapter2.js';
import { chapter2b } from './chapter2b.js';
import { FIRE, RV, TABLE, CRASH, METEOR_TRIGGER, CRASH_RADIUS } from '../world/layout.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Episode 1 — "And Then There Were 10" (fan retelling). One vertical slice:
// campsite intro -> firewood -> the meteor -> the pod -> the Omnitrix -> Heatblast -> forest fire -> timeout.
export class Story {
  constructor(g) {
    this.g = g; // game context
    this.state = 'intro';
    this.firewood = 0;
    this.burned = 0;
    this.omniTime = 0;
    this.ambientCooldown = 0;
  }

  get H() { return (x, z) => this.g.world.terrain.heightAt(x, z); }

  // ------------------------------------------------------------------ setup
  placeNPCs() {
    const { max, gwen, world } = this.g; const H = this.H;
    // Grandpa Max on a camp stool at the fire, roasting sausages on a stick
    const mx = FIRE.x + 1.5, mz = FIRE.z - 0.95;
    max.root.position.set(mx, H(mx, mz), mz);
    max.root.rotation.y = Math.atan2(FIRE.x - mx, FIRE.z - mz);
    if (!this.maxStool) {
      const st = world.models.stool.clone();
      const fx = Math.sin(max.root.rotation.y), fz = Math.cos(max.root.rotation.y), back = max.cfg.stoolBack ?? 0; // under his seat, not his knees
      st.position.set(mx - fx * back, H(mx, mz), mz - fz * back); st.rotation.y = max.root.rotation.y + Math.PI / 2;
      world.scene.add(st); st.updateMatrixWorld(true);
      max.seatHeight = new THREE.Box3().setFromObject(st).max.y - H(mx, mz);
      st.scale.set(0.6, 0.88, 0.6); // a seat that fits under his backside: the frame stays clear of his knees and thighs
      this.maxStool = st;
      max.seatProp = st; // the stool stays under his pelvis, wherever the sitting animation puts it
      // the roasting stick: a peeled green branch with two sausages on the end
      const stick = new THREE.Group();
      const wood = new THREE.MeshStandardMaterial({ color: 0x8a6a48, roughness: 0.85 });
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 1.25, 6), wood);
      shaft.rotation.x = Math.PI / 2; shaft.position.z = 0.5; stick.add(shaft);
      const sMat = new THREE.MeshStandardMaterial({ color: 0x7a2e18, roughness: 0.45, emissive: 0x2a0800, emissiveIntensity: 0.4 });
      const sausages = [0, 1].map(() => { const sg = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.07, 4, 8), sMat); sg.rotation.x = Math.PI / 2; stick.add(sg); return sg; });
      // a branch long enough that the sausages hang right over the flames
      const fitStick = (dist) => {
        const L = Math.min(1.9, Math.max(1.1, dist + 0.05));
        shaft.scale.y = (L + 0.12) / 1.25; shaft.position.z = (L - 0.12) / 2;
        sausages[0].position.z = L - 0.16; sausages[1].position.z = L - 0.05;
      };
      fitStick(1.4);
      stick.traverse((o) => { o.castShadow = true; });
      world.scene.add(stick);
      max.heldProp = { mesh: stick, bone: 'rightHand', grip: true, fit: fitStick, target: V(FIRE.x + 0.25, H(FIRE.x, FIRE.z) + 0.7, FIRE.z - 0.15), when: (c) => c.pose === 'cook' || c.pose === 'campTalk' };
    }
    max.setPose('cook');
    // Gwen on the picnic table bench with her laptop
    const tbl = world.table; tbl.updateMatrixWorld(true);
    const seat = tbl.localToWorld(V(0.78, 0, 0.15));
    gwen.root.position.set(seat.x, H(seat.x, seat.z), seat.z);
    const facing = tbl.localToWorld(V(0, 0, 0.15)).sub(seat);
    gwen.root.rotation.y = Math.atan2(facing.x, facing.z);
    gwen.setPose('type');
    { // sit exactly on the bench top under her (measured, not assumed)
      const back = facing.clone().setY(0).normalize().negate(); let top = -1;
      for (const k of [0, 0.1, 0.2, 0.3]) {
        const px = seat.x + back.x * k, pz = seat.z + back.z * k;
        const hit = new THREE.Raycaster(V(px, H(px, pz) + 2, pz), V(0, -1, 0), 0, 3).intersectObject(tbl, true)[0];
        if (hit) top = Math.max(top, hit.point.y - H(seat.x, seat.z));
      }
      if (top > 0.2) {
        // the picnic table is adult height: she sits on a folded sleeping bag so the keyboard isn't at her shoulders
        if (!this.cushion) {
          const cv = document.createElement('canvas'); cv.width = cv.height = 64; const cx = cv.getContext('2d');
          cx.fillStyle = '#2f5d8a'; cx.fillRect(0, 0, 64, 64); cx.fillStyle = 'rgba(200,60,40,.55)';
          for (let i = 0; i < 64; i += 16) { cx.fillRect(i, 0, 5, 64); cx.fillRect(0, i, 64, 5); }
          const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(2, 2);
          const geo = new THREE.BoxGeometry(0.3, 0.115, 0.26, 4, 1, 4); geo.translate(0, -0.0575, 0); // exactly bench top → her seat, no gap below // top face at y=0 (her seat)
          const pa = geo.attributes.position; // puff it up: soft rounded top
          for (let i = 0; i < pa.count; i++) { const x = pa.getX(i) / 0.15, z = pa.getZ(i) / 0.13; if (pa.getY(i) > -0.01) pa.setY(i, -0.02 * Math.max(x * x, z * z)); } // soft rounded edges
          geo.computeVertexNormals();
          this.cushion = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
          this.cushion.castShadow = this.cushion.receiveShadow = true; world.scene.add(this.cushion);
        }
        this.cushion.position.set(seat.x + back.x * 0.07, H(seat.x, seat.z) + top + 0.115, seat.z + back.z * 0.07); // spans bench top → her seat height
        this.cushion.rotation.y = gwen.root.rotation.y;
        gwen.seatHeight = top + 0.1; gwen.seatProp = this.cushion; // centred under her pelvis
      }
    }
    const lap = tbl.localToWorld(V(0.44, 0.765, 0.15)); // right in front of her, so the typing lines up
    world.laptop.position.copy(lap); world.laptop.rotation.y = gwen.root.rotation.y + Math.PI;
    world.laptop.updateMatrixWorld(true); // wrists rest at the front edge of the keyboard
    gwen.ikTargets = { left: world.laptop.localToWorld(V(-0.07, 0.022, 0.1)), right: world.laptop.localToWorld(V(0.07, 0.022, 0.1)) }; // (the laptop faces her: its +x is her right)
    world.colliders.push({ x: seat.x, z: seat.z, r: 0.35 }, { x: max.root.position.x, z: max.root.position.z, r: 0.35 });
  }

  // ------------------------------------------------------------------ flow
  async start() {
    const g = this.g;
    this.placeNPCs();
    g.player.placeAt(RV.x - 2.2, RV.z + 3.6, Math.PI * 0.85);
    g.rig.snapBehind(g.player.yaw);
    if (g.prologue) { await g.prologue.run(); this.fromPrologue = true; g.prologue = null; }
    await this.intro();
    this.state = 'firewood';
    this.g.ui.objective('Gather firewood (0/3)');
    this._nextFirewoodMarker();
  }

  async intro() {
    const { director: d, ui, max, gwen, player, audio, world } = this.g;
    const ben = player.char; const H = this.H;
    d.begin();
    ben.setPose(null);
    const HV = (x, y, z) => V(x, H(x, z) + y, z);
    d.cut(HV(-2, 30, 5), HV(0.5, 0, 1.5), 50); // high above the clearing, looking down on camp
    if (this.fromPrologue) await d.wait(0.7); // let the first (heaviest) frames of the camp render while still black
    ui.fade(0, 2500);
    audio.startMusic('calm');
    if (this.fromPrologue) ui.caption('Later that night', 'Night one · somewhere deep in the woods', 4200);
    else ui.caption('Summer Vacation', 'Night one · somewhere deep in the woods', 4200);
    await d.move(HV(-6, 4.5, 9.5), HV(1, 1.4, 2), 8, { fov: 45, via: [HV(-3.5, 18, 6.5), HV(-5, 9, 8.5)] });
    // Grandpa at the fire
    const mp = max.root.position;
    const mf = V(Math.sin(max.root.rotation.y), 0, Math.cos(max.root.rotation.y)), ms = V(mf.z, 0, -mf.x);
    d.cut(mp.clone().addScaledVector(mf, 2.0).addScaledVector(ms, 1.45).setY(mp.y + 1.55), V(mp.x, mp.y + 1.45, mp.z), 38);
    max.lookAt(null);
    max.setExpression('happy', 0.9);
    const mv = d.move(mp.clone().addScaledVector(mf, 1.7).addScaledVector(ms, 1.2).setY(mp.y + 1.6), V(mp.x, mp.y + 1.5, mp.z), 6);
    await d.say('Grandpa Max', "Ahh, nothing beats the great outdoors! Who's ready for my famous marshmallow-and-sardine kebabs?", max);
    await mv;
    // Gwen at the laptop
    const gp = gwen.root.position;
    const gf = V(Math.sin(gwen.root.rotation.y), 0, Math.cos(gwen.root.rotation.y)), gs = V(gf.z, 0, -gf.x);
    d.cut(gp.clone().addScaledVector(gf, 1.9).addScaledVector(gs, 1.1).setY(gp.y + 1.35), V(gp.x, gp.y + 0.95, gp.z), 36);
    gwen.setExpression('relaxed', 0.6);
    await d.say('Gwen', "Pass. I packed granola bars. Now — 'Summer blog, day one: stuck in a motorhome with my doofus cousin.'", gwen);
    // Ben, unimpressed
    const bp = ben.root.position;
    const faceTo = (q) => { player.yaw = Math.atan2(q.x - player.pos.x, q.z - player.pos.z); player._sync(); };
    faceTo(gwen.root.position); // he turns to her (not just his head)
    ben.lookAt(gwen.bones.head); ben.setExpression('angry', 0.7);
    d.cut(V(bp.x + Math.sin(player.yaw) * 2.2, bp.y + 1.35, bp.z + Math.cos(player.yaw) * 2.2), V(bp.x, bp.y + 1.15, bp.z), 40);
    ben.setPose(null);
    await d.say('Ben', "Hey! I can hear you, you know. This summer was supposed to be awesome — video games, sleeping in… not bugs and a dweeb with a laptop.", ben);
    gwen.lookAt(ben.bones.head);
    await d.say('Gwen', 'Takes one to know one, doofus.', gwen);
    // Max referees
    d.cut(V(mp.x - 2.5, mp.y + 1.7, mp.z + 2.8), V((mp.x + bp.x) / 2, 1.2 + mp.y, (mp.z + bp.z) / 2), 48);
    faceTo(mp); ben.lookAt(max.bones.head);
    max.lookAt(ben.bones.head); max.setPose('campTalk'); max.action = null; max.playAction('nod', 0.8);
    await d.say('Grandpa Max', "Alright, you two — truce. Ben, the fire's getting low. Grab some firewood from around the clearing, would you?", max);
    ben.setExpression('relaxed', 0.3);
    await d.say('Ben', 'Fine. Anything to get away from the Gwen-ternet.', ben);
    gwen.setExpression('angry', 0.5);
    max.setPose('cook'); max.clearExpression(); gwen.lookAt(null); gwen.clearExpression();
    ben.setPose(null); ben.clearExpression(); ben.lookAt(null);
    if (ui.el.fade.style.opacity !== '0') ui.fade(0, 300);
    ui.hideCaption();
    d.end();
    ui.showHUD(true);
    this.g.rig.snapBehind(player.yaw);
    audio.stopMusic(); // gameplay at camp: just the night forest and the fire
  }

  _nextFirewoodMarker() {
    const { world, ui, player } = this.g;
    const left = world.firewood.filter((w) => !w.taken);
    if (!left.length) return;
    left.sort((a, b) => a.pos.distanceTo(player.pos) - b.pos.distanceTo(player.pos));
    ui.setMarker(left[0].pos.clone().setY(left[0].pos.y + 0.8));
  }

  // ------------------------------------------------------------------ per-frame
  update(dt) {
    const g = this.g, { ui, player, world, input, director } = g;
    if (director.active) { ui.prompt(null); return; }
    this.ambientCooldown -= dt;
    let prompt = null;
    const pp = player.pos;

    if (this.state === 'firewood') {
      for (const w of world.firewood) {
        if (w.taken) continue;
        if (w.pos.distanceTo(pp) < 1.8) {
          prompt = ['interact', 'Pick up firewood'];
          if (input.pressed('interact')) {
            w.taken = true; w.obj.visible = false; w.glint.visible = false;
            this.firewood++;
            player.char.playAction('nod', 0.5);
            g.audio.footstep(1.4, 'leaves'); g.audio.beep(660, 0.06, 0.05, 'triangle');
            const quips = ['Sticks. Wow. Most exciting summer ever.', 'Two down. Is it too late to go to space camp?', 'Done! Grandpa better appreciate this.'];
            this.bark('Ben', quips[this.firewood - 1], player.char);
            if (this.firewood >= 3) { this.state = 'return'; ui.objective('Bring the firewood to Grandpa Max'); ui.setMarker(V(FIRE.x, this.H(FIRE.x, FIRE.z) + 1.6, FIRE.z)); }
            else { ui.objective(`Gather firewood (${this.firewood}/3)`); this._nextFirewoodMarker(); }
          }
          break;
        }
      }
    } else if (this.state === 'return') {
      if (pp.distanceTo(g.max.root.position) < 3.2) { this.state = 'busy'; this.returnFirewood(); }
    } else if (this.state === 'walk') {
      if (Math.hypot(pp.x - METEOR_TRIGGER.x, pp.z - METEOR_TRIGGER.y) < 7) { this.state = 'busy'; this.meteor(); }
    } else if (this.state === 'investigate') {
      if (Math.hypot(pp.x - CRASH.x, pp.z - CRASH.y) < CRASH_RADIUS + 3) { this.state = 'busy'; this.podScene(); }
    } else if (this.state === 'transform') {
      prompt = ['omni', 'Press the Omnitrix dial'];
      if (input.pressed('omni')) { this.state = 'busy'; this.transform(); }
    } else if (this.state === 'powers' || this.state === 'fire') {
      this.omniTime -= dt;
      ui.omni(true, Math.max(0, this.omniTime / 150));
      if (this.state === 'powers' && this.omniTime < 30) this.omniTime = 30; // keep playing until the logs are lit
      if (this.state === 'powers' && this.burned === 0) prompt = ['attack', this.g.input.device === 'touch' ? 'Throw a fireball   ·   tap Jump in the air to hover' : 'Throw a fireball   ·   hold jump to hover'];
    } else if (this.ext) { // a chapter's own per-frame logic (see chapter2b.js)
      const r = this.ext(dt); if (r) prompt = r;
    } else if (this.state === 'free') {
      if (input.pressed('omni')) { g.audio.beep(220, 0.25, 0.1, 'square'); this.bark('Ben', "Come on, come on… it's still recharging. Stupid watch!", player.char); }
    }

    // ambient chatter with family at camp
    if (['firewood', 'return', 'walk', 'free'].includes(this.state)) {
      for (const [npc, lines] of [[g.gwen, this.gwenLines()], [g.max, this.maxLines()]]) {
        const d = npc.root.position.distanceTo(pp);
        if (d < 4) npc.lookAt(player.char.bones.head); else npc.lookAt(null);
        if (d < 2.4 && !prompt) {
          prompt = ['interact', `Talk to ${npc.name}`];
          if (input.pressed('interact') && this.ambientCooldown <= 0) {
            this.ambientCooldown = 1.5;
            const l = lines[Math.floor(Math.random() * lines.length)];
            this.bark(npc.name, l, npc);
          }
        }
      }
    }
    if (prompt) ui.prompt(prompt[0], prompt[1]); else ui.prompt(null);
  }

  gwenLines() {
    return this.state === 'free' ? ["Ben? What happened to your watch? …Why does it look like that?"] : [
      "Shoo. I'm blogging.", 'Did you know there are over 40 kinds of moss in this forest? …Of course you didn\'t.',
      "If you're bored, go count the trees. That should keep you busy until college.", 'Grandpa says the trail leads to a lake. Try not to fall in.'];
  }
  maxLines() {
    return [
      'When I was your age, we didn\'t need video games. We had stars! And sardines.',
      'Smell that fresh pine air, Ben? That\'s the smell of adventure!', 'Careful around the fire, kiddo.',
      'The Rust Bucket\'s never let me down yet. Well… mostly.'];
  }

  async bark(name, text, speaker) {
    const { ui } = this.g;
    this._barkId = (this._barkId || 0) + 1; const id = this._barkId;
    const p = ui.say(name, text, { speaker, auto: 2200 });
    const mine = ui._typing; // hide it when it ends, unless a cutscene line has replaced it in the meantime
    p.then(() => { if (this._barkId === id && ui._typing === mine) ui.hideDialog(); });
  }

  // ------------------------------------------------------------------ beats
  async returnFirewood() {
    const { director: d, ui, max, gwen, player } = this.g;
    const ben = player.char;
    ui.setMarker(null); ui.objective(null);
    d.begin();
    const mp = max.root.position, bp = player.pos;
    d.cut(V((mp.x + bp.x) / 2 + 2.6, mp.y + 1.5, (mp.z + bp.z) / 2 + 2.6), V((mp.x + bp.x) / 2, mp.y + 1.2, (mp.z + bp.z) / 2), 45);
    player.yaw = Math.atan2(mp.x - bp.x, mp.z - bp.z); player._sync(); // face Grandpa while they talk
    max.setPose('campTalk'); max.lookAt(ben.bones.head); ben.lookAt(max.bones.head); max.setExpression('happy', 1);
    await d.say('Grandpa Max', "Thanks, Ben! Now why don't you go stretch your legs — explore a little. The trail starts right past the camp.", max);
    await d.say('Grandpa Max', "Just stay on the path, and be back before the kebabs are ready!", max);
    ben.setExpression('happy', 0.6);
    await d.say('Ben', "Finally, something that isn't totally lame. Later!", ben);
    gwen.lookAt(ben.bones.head);
    await d.say('Gwen', "Try not to get eaten by a bear, doofus.", gwen);
    max.setPose('cook'); max.clearExpression(); ben.clearExpression(); ben.lookAt(null); gwen.lookAt(null);
    d.end();
    this.state = 'walk';
    ui.objective('Take a walk down the forest trail');
    ui.setMarker(V(METEOR_TRIGGER.x, this.H(METEOR_TRIGGER.x, METEOR_TRIGGER.y) + 1.5, METEOR_TRIGGER.y));
  }

  async meteor() {
    const g = this.g, { director: d, ui, player, audio, world, particles, rig, input } = g;
    const ben = player.char; const H = this.H;
    ui.setMarker(null); ui.objective(null);
    d.begin({ skippable: false });
    audio.setMusicMood('mystery');
    const bp = player.pos.clone();
    // everything is staged along the line from Ben toward the crash site
    const toC = V(CRASH.x - bp.x, 0, CRASH.y - bp.z).normalize(), side = V(toC.z, 0, -toC.x);
    player.yaw = Math.atan2(toC.x, toC.z); player._sync();
    const AT = (f, s, y) => V(bp.x + toC.x * f + side.x * s, bp.y + y, bp.z + toC.z * f + side.z * s);
    // over-the-shoulder, looking up at the sky above the crash
    d.cut(AT(-1.7, 0.55, 1.1), AT(30, -3.6, 33), 54, { clear: 12 }); // (over the treetops; the crowns in the way fade out)
    ben.lookAt(AT(40, 0, 60));
    // orbital battle flashes
    const sky = world.sky.uniforms;
    for (let i = 0; i < 6; i++) {
      sky.uFlashDir.value.set(toC.x * 0.6 + side.x * (Math.random() - 0.5) * 0.7, 0.65 + Math.random() * 0.3, toC.z * 0.6 + side.z * (Math.random() - 0.5) * 0.7).normalize();
      d.tween(0.5, (k) => { sky.uFlash.value = Math.sin(k * Math.PI); }, 'linear');
      if (i % 2 === 0) audio.play('explosion', { volume: 0.1 + Math.random() * 0.06, rate: 0.42 + Math.random() * 0.1, reverb: 0.9 }); // far-off thunder of the battle in orbit
      await d.wait(0.35 + Math.random() * 0.4);
    }
    ben.setExpression('surprised', 1);
    await d.say('Ben', 'Whoa… are those shooting stars? Green ones?', ben, { auto: 900 });
    // the pod falls
    const start = V(CRASH.x + toC.x * 210 - side.x * 70, 150, CRASH.y + toC.z * 210 - side.z * 70);
    const end = V(CRASH.x, H(CRASH.x, CRASH.y) + 0.4, CRASH.y);
    const meteor = new THREE.Group();
    meteor.add(new THREE.Mesh(new THREE.SphereGeometry(1.6, 20, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 6, 1.2), fog: false })));
    const halo = new THREE.Mesh(new THREE.SphereGeometry(4.2, 20, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 1.6, 0.35), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    meteor.add(halo);
    world.scene.add(meteor);
    audio.whoosh(3.0, 0.6);
    // cut above the treetops: watch it streak across the night sky and dive into the forest
    const hc = H(CRASH.x - toC.x * 70 + side.x * 45, CRASH.y - toC.z * 70 + side.z * 45);
    const skyCam = V(CRASH.x - toC.x * 70 + side.x * 45, Math.max(hc, H(CRASH.x, CRASH.y)) + 48, CRASH.y - toC.z * 70 + side.z * 45);
    const skyCam2 = skyCam.clone().add(V(0, -6, 0)).addScaledVector(toC, 14);
    d.cut(skyCam, start.clone().lerp(end, 0.3), 55, { clear: 9 });
    const L = world.fxLight2; L.color.setHex(0x8dff6a); L.distance = 90;
    await d.tween(3.0, (k) => {
      meteor.position.lerpVectors(start, end, k);
      halo.scale.setScalar(0.85 + Math.random() * 0.3);
      L.position.copy(meteor.position); L.intensity = 80;
      for (let i = 0; i < 10; i++) particles.fire.spawn({ pos: meteor.position, vel: { x: (Math.random() - 0.5) * 3, y: (Math.random() - 0.5) * 3, z: (Math.random() - 0.5) * 3 }, life: 1.4, size: [14, 2], color: [1.5, 3, 1.2], color2: [2.5, 0.6, 0.1], alpha: [1, 0], drag: 1 });
      particles.smokePuff(meteor.position, 5, 0.25);
      // camera drifts in and keeps the meteor framed, leading it toward the impact point
      d.rig.cine.pos.lerpVectors(skyCam, skyCam2, k);
      d.rig.cine.look.copy(meteor.position).lerp(end, 0.35);
      d.rig.cine.fov = 55 - 5 * k;
    }, 'in');
    // impact!
    world.scene.remove(meteor);
    audio.play('explosion', { volume: 1, rate: 0.6, reverb: 0.8 });
    audio.play('flameRoar', { volume: 0.6, rate: 0.8 });
    input.rumble(1, 700);
    ui.flash(0.85, 1400, '#d6ffc0');
    rig.shake(1.2);
    world.terrain.enableCrater();
    world.terrain.uniforms.uEmber.value = 1;
    L.position.copy(end).setY(end.y + 3); L.intensity = 22;
    particles.burst(end, 200, [1.5, 3, 1], 22, 2.2, 0.25, 9);
    for (let i = 0; i < 60; i++) particles.smokePuff(V(end.x + (Math.random() - 0.5) * 8, end.y + Math.random() * 6, end.z + (Math.random() - 0.5) * 8), 3, 0.1);
    // place pod & crash fires
    g.pod.group.position.copy(end).setY(H(CRASH.x, CRASH.y) + 0.15);
    g.pod.group.rotation.set(0.25, 0.6, -0.15);
    world.scene.add(g.pod.group);
    if (!this.podCol) { this.podCol = { x: 0, z: 0, r: 0.85, top: 0 }; world.collision.list.push(this.podCol); }
    Object.assign(this.podCol, { x: g.pod.group.position.x, z: g.pod.group.position.z, r: 0.85, top: g.pod.group.position.y + 0.8 });
    this.crashFires = [];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.4, r = CRASH_RADIUS * (1.0 + Math.random() * 0.5);
      const fp = V(CRASH.x + Math.cos(a) * r, 0, CRASH.y + Math.sin(a) * r); fp.y = H(fp.x, fp.z) + 0.1;
      this.crashFires.push(world.addFire(fp, 0.6, 0.6));
    }
    world.sky.uniforms.uFireGlow.value = 0.25;
    ben.setPose('shock'); ben.playAction('flinch', 0.6);
    await d.wait(1.0);
    d.cut(AT(1.4, 1.75, 0.95), AT(0.1, 0, 0.78), 44); // low three-quarter on Ben ducking, the burning crash glow off to the side
    ben.lookAt(rig.camera); ben.setExpression('surprised', 1);
    await d.say('Ben', "Whoa! That was close! …Something just crashed in the woods.", ben);
    ben.setExpression('happy', 0.8); ben.setPose(null);
    await d.say('Ben', "Okay, Gwen's gonna be SO jealous. I've gotta check this out!", ben);
    ben.lookAt(null); ben.clearExpression();
    d.end();
    L.intensity = 6; L.distance = 24;
    audio.setMusicMood('mystery');
    this.state = 'investigate';
    ui.objective('Investigate the crash site');
    ui.setMarker(V(CRASH.x, H(CRASH.x, CRASH.y) + 2.2, CRASH.y));
  }

  async podScene() {
    const g = this.g, { director: d, ui, player, audio, world, particles, pod, omnitrix, input } = g;
    const ben = player.char; const H = this.H;
    ui.setMarker(null); ui.objective(null);
    d.begin({ skippable: false });
    const pp = pod.group.position.clone();
    // reveal shot of the crater
    const dirIn = V(player.pos.x - pp.x, 0, player.pos.z - pp.z).normalize();
    { // approach along a seam between two petals, so the opening flaps never sweep through Ben
      let best = null, bd = -2;
      for (const a of [V(1, 0, 0), V(-1, 0, 0), V(0, 0, 1), V(0, 0, -1)]) {
        a.applyQuaternion(pod.group.getWorldQuaternion(new THREE.Quaternion())).setY(0).normalize();
        const dd = a.dot(dirIn); if (dd > bd) { bd = dd; best = a; }
      }
      dirIn.copy(best);
    }
    const rim = pp.clone().addScaledVector(dirIn, CRASH_RADIUS * 0.75); rim.y = H(rim.x, rim.z);
    player.placeAt(rim.x, rim.z, Math.atan2(-dirIn.x, -dirIn.z));
    d.cut(V(pp.x + dirIn.x * 14 + 4, pp.y + 6, pp.z + dirIn.z * 14 + 4), pp.clone().setY(pp.y + 0.5), 45);
    await d.move(V(pp.x + dirIn.x * 6 + 2, pp.y + 2.2, pp.z + dirIn.z * 6 + 2), pp.clone().setY(pp.y + 0.5), 4, { fov: 40 });
    ben.setExpression('surprised', 0.7); ben.lookAt(pod.group);
    await d.say('Ben', "No way… that's no meteor. It's some kind of… pod?", ben);
    // walk closer
    const near = pp.clone().addScaledVector(dirIn, 2.0); // outside the reach of the open petals (~1.4 m) near.y = H(near.x, near.z);
    const from = player.pos.clone();
    await player.walkTo(d, near, 1.15);
    // pod opens
    audio.hiss(2.5, 0.3);
    pod.setOpen(1);
    if (this.podCol) { this.podCol.r = 1.25; world.collision.n = -1; } // the open petals
    const L = world.fxLight2; L.color.setHex(0x8dff6a); L.position.copy(pp).setY(pp.y + 0.9); L.intensity = 3.5; L.distance = 8;
    const side = V(-dirIn.z, 0, dirIn.x);
    d.cut(pp.clone().addScaledVector(side, 2.2).addScaledVector(dirIn, 1.0).setY(pp.y + 1.2), pp.clone().addScaledVector(dirIn, 0.6).setY(pp.y + 0.6), 42);
    ben.setPose('kneel');
    await d.wait(2.2);
    // the device
    const dev = new THREE.Group();
    const devWatch = omnitrix.group;
    omnitrix.group.removeFromParent();
    dev.add(devWatch); devWatch.position.set(0, 0, 0); devWatch.rotation.set(0, 0, 0); devWatch.scale.setScalar(ben.scale);
    dev.position.copy(pp).add(pod.cradleTop).setY(pp.y + 0.25);
    world.scene.add(dev);
    omnitrix.setState('idle');
    await d.say('Ben', "Huh. It's… a watch?", ben, { auto: 700 });
    // leap onto the wrist
    audio.beep(880, 0.1, 0.1); audio.beep(1320, 0.1, 0.1);
    const startP = dev.position.clone();
    await d.tween(0.45, (k) => {
      const wrist = ben.boneWorld('leftLowerArm', _w).lerp(ben.boneWorld('leftHand', _w2), 0.8);
      dev.position.lerpVectors(startP, wrist, k); dev.position.y += Math.sin(k * Math.PI) * 0.5;
      dev.rotation.x += 0.4; dev.rotation.y += 0.3;
      particles.energy(dev.position, [0.6, 3, 0.5], 2, 0.05, 0.5);
    }, 'in');
    world.scene.remove(dev); dev.remove(devWatch); devWatch.scale.setScalar(1); devWatch.rotation.set(0, 0, 0);
    omnitrix.attachTo(ben);
    ui.flash(0.9, 700); audio.play('flameBurst', { volume: 0.2, rate: 2 }); audio.beep(220, 0.3, 0.12, 'sawtooth');
    input.rumble(0.8, 300);
    ben.setPose('pullWatch'); ben.setExpression('surprised', 1); ben.lookAt(null);
    const bp = player.pos;
    d.cut(V(bp.x + Math.sin(player.yaw) * 1.6 + side.x * 0.6, bp.y + 1.2, bp.z + Math.cos(player.yaw) * 1.6 + side.z * 0.6), V(bp.x, bp.y + 0.95, bp.z), 42);
    await d.say('Ben', 'AAAH! Get it off! Get it OFF!', ben);
    await d.say('Ben', "…It's not coming off. Okay. Okay. Don't panic, Tennyson.", ben);
    ben.setPose('watch'); ben.setExpression('relaxed', 0.4);
    d.watchShot(this.g.omnitrix, V(Math.sin(player.yaw + 0.6), 0, Math.cos(player.yaw + 0.6)), { dist: 0.85 });
    await d.say('Ben', "Well… it IS kinda cool-looking. I wonder what this button does…", ben);
    pod.setOpen(0.35); if (this.podCol) this.podCol.r = 1.0;
    ben.setPose(null); ben.clearExpression();
    d.end();
    L.intensity = 6;
    this.state = 'transform';
    g.input.setTouchButton('omni', true); ben.hasWatch = true;
    ui.objective('Find out what the watch does');
    g.audio.stopMusic();
  }

  async transform() {
    const g = this.g, { director: d, ui, player, audio, world, particles, omnitrix, input, rig } = g;
    const ben = player.char;
    ui.objective(null); ui.prompt(null);
    d.begin({ skippable: false });
    const bp = player.pos.clone();
    const fwd = V(Math.sin(player.yaw), 0, Math.cos(player.yaw));
    ben.setPose('watch');
    d.cut(bp.clone().addScaledVector(fwd, 1.3).add(V(0.4, 1.25, 0)), bp.clone().setY(bp.y + 1.0), 40);
    await d.wait(0.6);
    omnitrix.setHolo(g.holoTex?.heatblast); omnitrix.setState('active');
    audio.beep(990, 0.12, 0.1, 'sine'); audio.beep(1480, 0.18, 0.08, 'sine');
    await d.wait(0.5);
    d.watchShot(omnitrix, fwd);
    await d.say('Ben', 'Whoa… a hologram? Who are you supposed to be?', ben, { auto: 700 });
    ben.setPose('slapWatch');
    d.cut(bp.clone().addScaledVector(fwd, 2.4).add(V(0.5, 1.0, 0)), bp.clone().setY(bp.y + 1.1), 42);
    await d.wait(0.42); // the slap lands on the dial
    audio.beep(220, 0.08, 0.25, 'square'); rig.shake(0.25);
    await d.wait(0.12);
    audio.omnitrixTransform();
    input.rumble(1, 1200);
    // green energy swirl
    const L = world.fxLight2; L.color.setHex(0x6dff3c); L.position.copy(bp).setY(bp.y + 1); L.distance = 18;
    d.orbit(bp, 3.0, 1.1, player.yaw - 0.4, player.yaw + 2.2, 1.6, V(0, 1.0, 0));
    await d.tween(1.1, (k) => {
      L.intensity = 50 * k;
      particles.energy(V(bp.x, bp.y + 1, bp.z), [0.6, 3.2, 0.5], 12, 0.9, 3);
      ui.el.flash.style.opacity = k * 0.4;
    }, 'in');
    ui.flash(1, 900, '#c8ffb0');
    rig.shake(0.8);
    omnitrix.setState('idle');
    // swap to Heatblast
    player.setForm('heatblast');
    const hb = player.char;
    hb.setPose('hero');
    world.fxLight.intensity = 3;
    audio.play('flameRoar', { volume: 0.9, rate: 1.0 });
    particles.burst(V(bp.x, bp.y + 1, bp.z), 160, [3, 1.4, 0.4], 9, 1.4, 0.12, 3);
    for (let i = 0; i < 40; i++) particles.flame(V(bp.x, bp.y + Math.random() * 1.8, bp.z), 1.8, 0.6);
    world.terrain.scorch(bp.x, bp.z, 3.5, 1);
    L.intensity = 0;
    await d.wait(1.6);
    ui.toast('HEATBLAST!');
    d.cut(bp.clone().addScaledVector(fwd, 2.2).add(V(0.5, 1.6, 0)), bp.clone().setY(bp.y + 1.45), 38);
    hb.setExpression('surprised', 1);
    await d.say('Heatblast', "Whoa! I'm on FIRE! …And it doesn't even hurt?!", hb);
    hb.setExpression('happy', 1);
    await d.say('Heatblast', "Okay, this is officially the coolest — er, hottest — thing EVER.", hb);
    hb.setPose(null); hb.clearExpression();
    audio.startMusic('action'); audio.setMusicMood('action');
    audio.loop('flameLoop', 0.18, 'sfx');
    d.end();
    rig.snapBehind(player.yaw);
    this.state = 'powers';
    this.omniTime = 150;
    ui.objective(`Test your powers: torch the fallen logs (0/${world.burnTargets.length})`);
    ui.prompt('attack', 'Throw fireball');
    setTimeout(() => this.bark('Heatblast', 'Let\'s see what these hands can do… those old logs look like good target practice!', hb), 600);
    this._nextBurnMarker();
    player.onFireballHit = (pos, target) => this.onFireballHit(pos, target);
  }

  _nextBurnMarker() {
    const { world, ui, player } = this.g;
    const left = world.burnTargets.filter((b) => !b.burning);
    if (!left.length) { ui.setMarker(null); return; }
    left.sort((a, b) => a.pos.distanceTo(player.pos) - b.pos.distanceTo(player.pos));
    ui.setMarker(left[0].pos.clone().setY(left[0].pos.y + 1.5));
  }

  onFireballHit(pos, target) {
    const { world, ui } = this.g;
    if (target && !target.burning && this.state === 'powers') {
      target.burning = true;
      // flames along the whole trunk, not one bonfire in the middle
      const o = target.obj, ry = o.rotation.y; o.rotation.y = 0; o.updateMatrixWorld(true);
      const bb = new THREE.Box3().setFromObject(o); o.rotation.y = ry; o.updateMatrixWorld(true);
      const lx = bb.max.x - bb.min.x, lz = bb.max.z - bb.min.z, len = Math.max(lx, lz);
      const ax = lx > lz ? new THREE.Vector3(Math.cos(ry), 0, -Math.sin(ry)) : new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry));
      const c = bb.getCenter(new THREE.Vector3()).sub(o.position).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry).add(o.position);
      target.fires = [-0.32, 0, 0.32].map((u, i) => { const f = world.addFire(c.clone().addScaledVector(ax, u * len).setY(target.pos.y), i === 1 ? 0.9 : 0.6, 0.7); f.smoky = true; return f; });
      target.fire = target.fires[1];
      target.obj.traverse((o) => { if (o.isMesh) o.material = world.charMaterial(o.material); }); // blackened wood with glowing ember cracks
      world.terrain.scorch(target.pos.x, target.pos.z, 3.5, 1);
      this.burned++;
      ui.objective(`Test your powers: torch the fallen logs (${this.burned}/${world.burnTargets.length})`);
      const lines = ['Bullseye!', 'Ha! Too easy!', 'I could get used to this!'];
      if (this.burned < world.burnTargets.length) this.bark('Heatblast', lines[(this.burned - 1) % 3], this.g.player.char);
      this._nextBurnMarker();
      if (this.burned >= world.burnTargets.length) this.forestFire();
    }
  }

  async forestFire() {
    const g = this.g, { ui, world, audio, player } = g; const H = this.H;
    this.state = 'fire';
    ui.setMarker(null);
    ui.objective('Uh-oh… the fire is spreading!');
    // fire creeps out from the logs into the trees
    const spawnRing = (center, n, rMin, rMax) => {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, r = rMin + Math.random() * (rMax - rMin);
        const p = V(center.x + Math.cos(a) * r, 0, center.z + Math.sin(a) * r); p.y = H(p.x, p.z) + 0.1;
        world.addFire(p, 0.9 + Math.random() * 0.5, 0.8 + Math.random() * 0.6);
        world.terrain.scorch(p.x, p.z, 2.5, 0.8);
      }
    };
    for (const b of world.burnTargets) spawnRing(b.pos, 3, 2, 6);
    world.sky.uniforms.uFireGlow.value = 0.8;
    this._fogColor = world.fog.color.clone();
    world.fog.color.setHex(0x2a1e22);
    await this.bark('Heatblast', "Uh-oh. Maybe that was a little TOO hot…", player.char);
    setTimeout(() => { for (const b of world.burnTargets) spawnRing(b.pos, 3, 5, 11); }, 4000);
    await new Promise((r) => setTimeout(r, 7000));
    // the Omnitrix times out
    this.omniTime = 6;
    g.omnitrix.setState('timeout');
    audio.beep(1800, 0.1, 0.12); setTimeout(() => audio.beep(1800, 0.1, 0.12), 300); setTimeout(() => audio.beep(1800, 0.1, 0.12), 600);
    this.bark('Heatblast', "Hey… what's that beeping?", player.char);
    const beeper = setInterval(() => audio.beep(1800, 0.08, 0.1), 500);
    await new Promise((r) => setTimeout(r, 4200));
    clearInterval(beeper);
    await this.timeout();
  }

  async timeout() {
    const g = this.g, { director: d, ui, player, audio, world, particles, omnitrix, rig } = g;
    d.begin({ skippable: false });
    const bp = player.pos.clone(), fwd = V(Math.sin(player.yaw), 0, Math.cos(player.yaw));
    d.cut(bp.clone().addScaledVector(fwd, 2.6).add(V(0.4, 1.4, 0)), bp.clone().setY(bp.y + 1.2), 42);
    await d.wait(0.4);
    ui.flash(1, 900, '#ff6a5a');
    audio.omnitrixTransform(); audio.stopLoop('flameLoop');
    particles.burst(V(bp.x, bp.y + 1, bp.z), 80, [3, 0.5, 0.3], 6, 1, 0.1, 3);
    player.setForm('ben');
    world.fxLight.intensity = 0;
    omnitrix.setState('charging');
    ui.omni(false);
    const ben = player.char;
    ben.setPose('watch'); ben.setExpression('surprised', 1);
    await d.wait(0.8);
    d.cut(bp.clone().addScaledVector(fwd, 1.6).add(V(0.3, 1.2, 0)), bp.clone().setY(bp.y + 0.95), 40);
    await d.say('Ben', "What?! No, no, no — not NOW! Change me back! I mean — change me into the fire guy again!", ben);
    ben.setPose('dismay'); ben.lookAt(V(bp.x - 10, bp.y + 3, bp.z - 6));
    await d.say('Ben', "…I am in SO much trouble.", ben);
    audio.stopMusic();
    // wide shot of the burning forest
    d.move(V(bp.x + 18, bp.y + 12, bp.z + 22), V(bp.x, bp.y + 2, bp.z), 6, { fov: 50 });
    await d.wait(2.2);
    ben.setPose(null); ben.clearExpression(); ben.lookAt(null);
    this.state = 'chapter2'; // before d.end(), so the 'fire' state can't re-show the Omnitrix HUD
    ui.omni(false);
    d.end();
    // ---- Chapter 2 ----
    await chapter2(this);
    await chapter2b(this);
    await (await import('./chapter2c.js')).chapter2c(this);
    // ---- Chapter 3 ----
    await (await import('./chapter3.js')).chapter3(this);
    await this.afterChapter3();
  }

  /** The end card of the latest chapter, then the whole city to play in. */
  async afterChapter3() {
    const { ui } = this.g;
    await ui.fade(1, 900);
    ui.caption('TO BE CONTINUED…', 'Next: the road trip rolls on — and Vilgax is still watching', 0);
    await new Promise((r) => setTimeout(r, 4500));
    ui.hideCaption();
    await (await import('./freeroam.js')).freeRoam(this);
  }
}
const _w = new THREE.Vector3(), _w2 = new THREE.Vector3();
