import { release } from '../core/release.js';
import { loadKTX } from '../core/ktx.js';
import * as THREE from 'three';
import { Character } from '../characters/character.js';
import { glowTexture, hullTextures, boxUV, stars, SpaceScene } from './space.js';

// Vilgax's crippled warship: the hull drifting in orbit after the battle, and inside it the regeneration chamber,
// where what is left of Vilgax floats in a tank of green fluid beside racks of folded Mechadroid drones.
// Two scenes, rendered through the game's post chain (game.setScene), updated by game.offWorld.

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// a pose for a body suspended in fluid: slack, head bowed, arms drifting
const FLOAT = {
  clip: 'Idle_Loop', rate: 0.35,
  proc: (t) => ({
    spine: [0.22 + Math.sin(t * 0.6) * 0.03, 0, 0], chest: [0.1, 0, 0], neck: [0.25, 0, 0], head: [0.32 + Math.sin(t * 0.5) * 0.04, 0, 0],
    leftUpperArm: [0.15, 0.2, -0.95 + Math.sin(t * 0.7) * 0.06], leftLowerArm: [0, -0.5, 0],
    rightUpperArm: [0.15, -0.2, 0.95 - Math.sin(t * 0.7 + 1) * 0.06], rightLowerArm: [0, 0.5, 0],
    leftUpperLeg: [-0.25, 0, 0.05], leftLowerLeg: [0.45, 0, 0], rightUpperLeg: [-0.15, 0, -0.05], rightLowerLeg: [0.35, 0, 0],
  }),
};
// waking: head up, chest out, fists clenched at his sides
const WAKE = {
  clip: 'Idle_Loop', rate: 0.5,
  proc: (t) => ({
    spine: [-0.05, 0, 0], chest: [-0.06, 0, 0], neck: [-0.05, 0, 0], head: [-0.12 + Math.sin(t * 1.3) * 0.02, 0, 0],
    leftUpperArm: [0.1, 0.25, -1.05], leftLowerArm: [0, -1.1, 0], rightUpperArm: [0.1, -0.25, 1.05], rightLowerArm: [0, 1.1, 0],
    leftUpperLeg: [-0.1, 0, 0.05], leftLowerLeg: [0.2, 0, 0], rightUpperLeg: [-0.05, 0, -0.05], rightLowerLeg: [0.15, 0, 0],
  }),
};
// the order: leaning in, right fist raised before him
const COMMAND = {
  clip: 'Idle_Loop', rate: 0.5,
  proc: (t) => ({
    spine: [0.12, 0.1, 0], chest: [0.05, 0, 0], head: [-0.15, 0.05, 0],
    rightUpperArm: [-0.45, 1.2, 0.1], rightLowerArm: [0, 1.7, 0], rightHand: [0, 0, -0.2],
    leftUpperArm: [0.1, 0.25, -1.05], leftLowerArm: [0, -1.1, 0],
    leftUpperLeg: [-0.1, 0, 0.05], leftLowerLeg: [0.2, 0, 0], rightUpperLeg: [-0.05, 0, -0.05], rightLowerLeg: [0.15, 0, 0],
  }),
};

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}

/** Deck grating: dark metal squares with slots, scuffed. */
function gratingTex() {
  return canvasTex(512, 512, (g, W) => {
    g.fillStyle = '#1b2020'; g.fillRect(0, 0, W, W);
    for (let y = 0; y < W; y += 64) for (let x = 0; x < W; x += 64) {
      const k = 20 + Math.random() * 10; g.fillStyle = `rgb(${k + 8},${k + 12},${k + 12})`; g.fillRect(x + 3, y + 3, 58, 58);
      g.fillStyle = '#070909'; for (let i = 0; i < 5; i++) g.fillRect(x + 10, y + 10 + i * 10, 44, 4);
      g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(x + 3, y + 3, 58, 2);
    }
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.15})`; g.beginPath(); g.arc(Math.random() * W, Math.random() * W, 2 + Math.random() * 18, 0, 7); g.fill(); }
  });
}

/** The regeneration fluid: green, bubbling, brightest at the bottom. */
function fluidMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uLevel: { value: 1 } },
    vertexShader: 'varying vec3 vP; varying vec3 vN; varying vec3 vV; void main(){ vP = position; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: /* glsl */`
      uniform float uTime, uLevel; varying vec3 vP; varying vec3 vN; varying vec3 vV;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main(){
        float y = vP.y;                                  // 0..1 up the tank (geometry is unit height)
        if (y > uLevel) discard;
        float a = atan(vP.z, vP.x);
        // rising bubbles: columns of soft dots
        vec2 g = vec2(a * 6.0, y * 9.0 - uTime * 1.6);
        vec2 id = floor(g), f = fract(g) - 0.5;
        float r = h(id); float bub = r > 0.62 ? smoothstep(0.22, 0.05, length(f + vec2(sin(uTime * 3.0 + r * 9.0) * 0.15, 0.0))) : 0.0;
        float rim = pow(1.0 - abs(dot(vN, vV)), 2.0);
        float caust = 0.5 + 0.5 * sin(a * 9.0 + y * 14.0 + uTime * 2.2) * sin(a * 4.0 - y * 6.0 - uTime * 1.3);
        vec3 c = vec3(0.03, 0.26, 0.1) * (0.5 + 0.5 * (1.0 - y)) * (0.6 + 0.4 * caust) + vec3(0.25, 0.7, 0.3) * bub * 0.5 + vec3(0.1, 0.45, 0.2) * rim * 0.5;
        gl_FragColor = vec4(c, 0.42 + rim * 0.3);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
}

export class VilgaxShip {
  constructor(g) { this.g = g; this.t = 0; this.drones = []; this.flying = []; this.sparkT = 0; }

  async build() {
    const g = this.g;
    // ---------- exterior: reuse the prologue's orbit (Earth, sun, stars), only the wrecked warship in it
    this.space = new SpaceScene(g.pod);
    await this.space.build();
    this.space.courier.visible = false; this.space.pod.visible = false;
    const war = this.space.warship; war.position.set(0, 40, -900); war.rotation.set(0.12, 2.6, -0.22);
    this.space.onUpdate = (dt, t) => {
      war.rotation.z = -0.22 + Math.sin(t * 0.15) * 0.03; war.position.y = 40 + Math.sin(t * 0.2) * 3;
      this.sparkT -= dt;
      if (this.sparkT < 0) { // the hull still burning: sparks and small blasts along it
        this.sparkT = 0.25 + Math.random() * 0.5;
        const p = V((Math.random() - 0.5) * 60, (Math.random() - 0.2) * 30, (Math.random() - 0.5) * 220).applyEuler(war.rotation).add(war.position);
        this.space.burst(p, 40, 12, [3, 1.2, 0.3], 0.8);
        if (Math.random() < 0.3) this.space.boom(p, 8, 1.2);
      }
    };

    // ---------- interior
    const S = this.scene = new THREE.Scene();
    S.background = new THREE.Color(0x020403);
    S.fog = new THREE.FogExp2(0x030806, 0.045);
    S.add(new THREE.HemisphereLight(0x223a33, 0x050706, 0.6));
    const key = new THREE.DirectionalLight(0x9fb8ff, 0.5); key.position.set(-6, 9, 8); S.add(key); // cold light from the window
    // the tank's green spill (outside the glass, front and back: a light inside it would burn out the body it holds)
    this.tankLight = new THREE.PointLight(0x4dff7a, 9, 14, 1.6); this.tankLight.position.set(0, 3.9, 2.8); S.add(this.tankLight);
    this.tankLight2 = new THREE.PointLight(0x4dff7a, 5, 12, 1.6); this.tankLight2.position.set(0, 2.2, -2.3); S.add(this.tankLight2);
    this.alarm = new THREE.SpotLight(0xff2a14, 0, 22, 0.55, 0.6, 1.2); this.alarm.position.set(0, 6.6, 0); S.add(this.alarm); S.add(this.alarm.target);

    // hall: an eight-sided chamber, ribbed walls, a viewport onto Earth behind the tank
    const hullT = hullTextures(31, { base: '#2c3330', light: '#5dff8a', windows: 0.18 });
    const wallM = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.45, roughness: 0.55, emissive: 0xffffff, emissiveIntensity: 0.35, ...hullT });
    const darkM = new THREE.MeshStandardMaterial({ color: 0x3a423f, metalness: 0.6, roughness: 0.45 });
    const R = 9, H = 7;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, w = 2 * R * Math.tan(Math.PI / 8);
      if (i === 4) continue; // the viewport wall (−Z)
      const wall = new THREE.Mesh(boxUV(new THREE.BoxGeometry(w, H, 0.4), 0.18), wallM);
      wall.position.set(Math.sin(a) * R, H / 2, Math.cos(a) * R); wall.rotation.y = a; S.add(wall);
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.5, H, 0.9), darkM);
      const ra = a + Math.PI / 8; rib.position.set(Math.sin(ra) * (R / Math.cos(Math.PI / 8) - 0.3), H / 2, Math.cos(ra) * (R / Math.cos(Math.PI / 8) - 0.3)); rib.rotation.y = ra; S.add(rib);
    }
    // viewport frame + glass
    const vw = 2 * R * Math.tan(Math.PI / 8);
    for (const [x, y, w, h] of [[0, 0.6, vw, 1.2], [0, H - 0.7, vw, 1.4], [-vw / 2 + 0.25, H / 2, 0.5, H], [vw / 2 - 0.25, H / 2, 0.5, H], [0, H / 2, 0.25, H]]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.6), darkM); b.position.set(x, y, -R); S.add(b);
    }
    // Earth and stars outside (far, unfogged)
    const outside = new THREE.Group(); S.add(outside);
    const st = stars(2500, 900); st.material.fog = false; outside.add(st); this.stars = st;
    const day = await loadKTX('./assets/textures/space/earth_day.ktx2', { aniso: 8 }).catch(() => null);
    const earth = new THREE.Mesh(new THREE.SphereGeometry(260, 96, 64), new THREE.MeshStandardMaterial({ map: day, color: day ? 0xffffff : 0x2a5fa0, roughness: 0.8, emissive: 0x0a1830, emissiveIntensity: 0.5 }));
    earth.material.fog = false; earth.position.set(60, -230, -520); earth.rotation.set(0.4, 2.2, 0); outside.add(earth); this.earth = earth;
    const sunL = new THREE.DirectionalLight(0xfff0dd, 2.2); sunL.position.set(-400, 200, -300); sunL.target = earth; outside.add(sunL);
    const atmo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture([[0, 'rgba(0,0,0,0)'], [0.45, 'rgba(0,0,0,0)'], [0.5, 'rgba(120,180,255,0.65)'], [0.62, 'rgba(60,120,255,0.12)'], [1, 'rgba(0,0,0,0)']]), blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    atmo.scale.setScalar(260 * 2 * 1.22); atmo.position.copy(earth.position); outside.add(atmo);

    // floor and ceiling
    const gt = gratingTex(); gt.repeat.set(9, 9);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(R + 0.5, 8), new THREE.MeshStandardMaterial({ map: gt, metalness: 0.6, roughness: 0.6, color: 0xb0b8b4 }));
    floor.rotation.x = -Math.PI / 2; floor.rotation.z = Math.PI / 8; S.add(floor);
    const ceil = new THREE.Mesh(new THREE.CircleGeometry(R + 0.5, 8), darkM); ceil.rotation.x = Math.PI / 2; ceil.rotation.z = Math.PI / 8; ceil.position.y = H; S.add(ceil);
    // ceiling pipes and hanging cables
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.3, p0 = V(Math.sin(a) * 1.0, 4.4, Math.cos(a) * 1.0), p2 = V(Math.sin(a) * (R - 1), H - 0.2, Math.cos(a) * (R - 1));
      const curve = new THREE.QuadraticBezierCurve3(p0, V(p0.x * 2.4, H + 0.2, p0.z * 2.4), p2);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.07 + (i % 3) * 0.03, 8), darkM); S.add(tube);
    }

    // the regeneration tank
    const tank = this.tank = new THREE.Group(); S.add(tank);
    const metal = new THREE.MeshStandardMaterial({ color: 0x59625e, metalness: 0.8, roughness: 0.35 });
    const glowRing = new THREE.MeshStandardMaterial({ color: 0x0c1a10, emissive: 0x4dff7a, emissiveIntensity: 1.1 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.0, 0.7, 32), metal); base.position.y = 0.35; tank.add(base);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.05, 8, 48), glowRing); ring.rotation.x = Math.PI / 2; ring.position.y = 0.72; tank.add(ring);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.5, 0.6, 32), metal); cap.position.y = 4.4; tank.add(cap);
    const ring2 = ring.clone(); ring2.position.y = 4.08; tank.add(ring2);
    const fluidGeo = new THREE.CylinderGeometry(1.42, 1.42, 1, 40, 1, true); fluidGeo.translate(0, 0.5, 0);
    this.fluid = new THREE.Mesh(fluidGeo, fluidMaterial()); this.fluid.position.y = 0.7; this.fluid.scale.y = 3.4; this.fluid.renderOrder = 2; tank.add(this.fluid);
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(1.48, 1.48, 3.4, 40, 1, true), new THREE.MeshStandardMaterial({ color: 0xaaffcc, metalness: 0.1, roughness: 0.05, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
    glass.position.y = 0.7 + 1.7; glass.renderOrder = 3; tank.add(glass); this.glass = glass;
    for (let i = 0; i < 4; i++) { // struts
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.5, 0.16), metal); s.position.set(Math.sin(a) * 1.55, 2.4, Math.cos(a) * 1.55); tank.add(s);
    }
    // consoles in front of the tank
    const scr = canvasTex(256, 128, (c, w, h) => {
      c.fillStyle = '#021006'; c.fillRect(0, 0, w, h); c.strokeStyle = '#3dff72'; c.lineWidth = 2;
      c.beginPath(); for (let x = 0; x < w; x++) c.lineTo(x, 64 + Math.sin(x * 0.12) * 18 * Math.sin(x * 0.013)); c.stroke();
      c.fillStyle = '#3dff72'; c.font = '14px monospace'; for (let i = 0; i < 4; i++) c.fillRect(10, 96 + i * 7, 40 + Math.random() * 120, 3);
    });
    for (const x of [-2.6, 2.6]) {
      const con = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.0, 0.7), darkM); con.position.set(x, 0.5, 2.4); con.rotation.y = -x * 0.15; S.add(con);
      const sc = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.6), new THREE.MeshBasicMaterial({ map: scr, color: new THREE.Color(1.4, 1.4, 1.4) }));
      sc.position.set(x, 1.15, 2.42); sc.rotation.set(-0.5, -x * 0.15, 0); S.add(sc);
    }

    // Vilgax
    const vrm = await g.assets.vrm('vilgax.vrm');
    Character.POSES.vilgaxFloat ||= FLOAT; Character.POSES.vilgaxWake ||= WAKE; Character.POSES.vilgaxCommand ||= COMMAND;
    const vil = this.vilgax = new Character(vrm, { name: 'Vilgax', height: 2.3, armIK: false, headLevel: null, groundSnap: false });
    vil.root.position.set(0, 0.95, 0); S.add(vil.root);
    vil.setPose('vilgaxFloat');
    vil.vrm.scene.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) { if (m.emissive) m.emissive.setRGB(0.02, 0.06, 0.03); } });

    // Mechadroid drones, folded in their racks along the side walls
    const gl = await g.assets.gltf.loadAsync('./assets/characters/pill_box_postal_anon_mechdroid.glb');
    const src = gl.scene;
    src.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material; o.material = new THREE.MeshStandardMaterial({ map: m.map, color: 0xffffff, metalness: 0.55, roughness: 0.4, emissive: 0xffffff, emissiveMap: m.map, emissiveIntensity: 0.06 });
    });
    const box = new THREE.Box3().setFromObject(src), size = box.getSize(V(0, 0, 0)), k = 1.7 / Math.max(size.x, size.z);
    const eyeTex = glowTexture();
    for (let i = 0; i < 6; i++) {
      const side = i < 3 ? -1 : 1, j = i % 3;
      const d = src.clone(true); d.scale.setScalar(k);
      const holder = new THREE.Group(); holder.add(d); d.position.y = -box.min.y * k;
      const a = side * (Math.PI / 2 + (j - 1) * 0.42);
      holder.position.set(Math.sin(a) * (R - 1.6), 2.2, Math.cos(a) * (R - 1.6)); holder.rotation.y = a + Math.PI;
      const legs = []; d.traverse((o) => { if (/^LEG_TOP/.test(o.name)) legs.push({ o, r0: o.rotation.clone() }); });
      const eye = new THREE.Sprite(new THREE.SpriteMaterial({ map: eyeTex, color: new THREE.Color(1.6, 0.12, 0.06), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
      eye.scale.setScalar(0.2); eye.position.set(0, 0.75, 0.55); holder.add(eye);
      const jet = new THREE.Sprite(new THREE.SpriteMaterial({ map: eyeTex, color: new THREE.Color(1.4, 0.35, 0.1), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
      jet.scale.setScalar(0.55); jet.position.set(0, 0.1, -0.2); holder.add(jet);
      // a cradle on the wall behind it
      const cradle = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.25, 1.4), darkM); cradle.position.copy(holder.position).setY(1.9); cradle.rotation.y = holder.rotation.y; S.add(cradle);
      S.add(holder);
      this.drones.push({ holder, legs, eye, jet, fold: 1, on: 0, home: holder.position.clone() });
    }
    this._applyFold();
    // a launch hatch in the floor by the viewport, glowing when open
    this.hatch = new THREE.Mesh(new THREE.CircleGeometry(1.6, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.05, 0.05, 0.05) }));
    this.hatch.rotation.x = -Math.PI / 2; this.hatch.position.set(0, 0.02, -6); S.add(this.hatch);
    this.hatchRing = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.06, 8, 48), glowRing.clone()); this.hatchRing.rotation.x = Math.PI / 2; this.hatchRing.position.set(0, 0.04, -6); S.add(this.hatchRing);
    this.hatchRing.material.emissive.setHex(0xff3a1a); this.hatchRing.material.emissiveIntensity = 0.4;
    return this;
  }

  _applyFold() {
    for (const d of this.drones) for (const l of d.legs) { l.o.rotation.copy(l.r0); l.o.rotation.x += d.fold * 1.1; }
  }

  /** Drones wake: eyes light, legs unfold (staggered). */
  wakeDrones() { this.drones.forEach((d, i) => { d.wakeAt = this.t + i * 0.35; }); }

  /** Drones drop off their cradles and dive through the open hatch, one after another. */
  launchDrones() {
    this.hatchOpen = true;
    this.drones.forEach((d, i) => { d.launchAt = this.t + 0.4 + i * 0.45; });
  }

  update(dt, camera) {
    this.t += dt; const t = this.t;
    if (this.mode === 'space') { this.space.update(dt, camera); return; }
    this.fluid.material.uniforms.uTime.value = t;
    this.stars.material.uniforms.uTime.value = t;
    this.earth.rotation.y += dt * 0.004;
    this.tankLight.intensity = (this.tankBase ?? 9) + Math.sin(t * 2.1) * 0.9 + Math.sin(t * 5.3) * 0.5;
    if (this.alarmOn) { this.alarm.intensity = 40; this.alarm.target.position.set(Math.sin(t * 3) * 8, 0, Math.cos(t * 3) * 8); }
    this.vilgax.update(dt, camera);
    if (this.hatchOpen) this.hatchRing.material.emissiveIntensity = 1.4 + Math.sin(t * 8) * 0.5;
    for (const d of this.drones) {
      if (d.wakeAt !== undefined && t > d.wakeAt) { d.on = Math.min(1, d.on + dt * 2); d.fold = Math.max(0.15, d.fold - dt * 1.4); }
      d.eye.material.opacity = d.on * (0.85 + Math.random() * 0.15);
      if (d.launchAt !== undefined && t > d.launchAt) {
        const u = t - d.launchAt;
        // off the cradle, across to the hatch, then down through it
        const to = V(0, 2.4, -6), p = d.home.clone().lerp(to, Math.min(1, u / 1.1));
        if (u > 1.1) p.y = 2.4 - (u - 1.1) ** 2 * 9;
        d.holder.position.copy(p); d.fold = Math.min(1, d.fold + dt * 2);
        d.holder.rotation.y += (Math.atan2(to.x - d.home.x, to.z - d.home.z) - d.holder.rotation.y) * Math.min(1, dt * 4);
        d.jet.material.opacity = Math.min(1, u * 3) * (0.8 + Math.random() * 0.2);
        d.holder.visible = p.y > -3;
      }
    }
    this._applyFold();
  }

  dispose() { this.space?.dispose(); release([this.scene], [this.g.pod.group, this.g.scene]); }
}

/**
 * Cutscene: far above the Earth, Vilgax learns who has the Omnitrix and sends his drones after it.
 * (Dialogue is an original paraphrase of the pilot's story beats.)
 */
export async function vilgaxCutscene(story, shipP) {
  const g = story.g, d = g.director, { ui, audio, rig } = g;
  d.begin();
  const ship = await shipP;
  const S = ship.space, war = S.warship, vil = ship.vilgax;
  const enter = (mode) => {
    ship.mode = mode; g.offWorld = ship;
    if (mode === 'space') { g.setScene(S.scene, { near: 0.5, far: 200000 }); rig.noFloor = true; }
    else { g.setScene(ship.scene, { near: 0.05, far: 2500 }); rig.noFloor = true; }
  };
  g.compileAll(S.scene); g.compileAll(ship.scene);

  // ---- outside: the wreck drifting over the dawn line
  enter('space');
  audio.startMusic('mystery');
  const wp = war.position;
  d.cut(V(wp.x + 520, wp.y + 90, wp.z + 300), V(wp.x, wp.y - 90, wp.z), 40); // looking sunward: the lit limb and dawn line below the wreck
  ui.caption('Meanwhile…', 'High above the Earth', 3600);
  await ui.fade(0, 1400);
  await d.move(V(wp.x + 440, wp.y + 60, wp.z + 250), V(wp.x, wp.y - 80, wp.z), 4.5, { fov: 36 });

  // ---- inside: the regeneration chamber
  await ui.fade(1, 500);
  enter('ship');
  d.cut(V(6.2, 3.4, 7.6), V(0, 2.3, 0), 44);
  await ui.fade(0, 900);
  await d.move(V(3.6, 2.8, 4.6), V(0, 2.6, 0), 3.5, { fov: 38 });
  d.cut(V(0.5, 2.85, 2.35), V(0, 2.85, 0), 34); // through the glass: what is left of him
  await d.wait(1.6);

  // a drone on its cradle wakes to report
  const dr = ship.drones[1], dp = dr.holder.position;
  dr.wakeAt = ship.t; // eyes on
  const toC = V(-dp.x, 0, -dp.z).normalize();
  d.cut(dp.clone().addScaledVector(toC, 2.6).add(V(0, 0.9, 0)), dp.clone().add(V(0, 0.6, 0)), 40);
  await d.say('Drone', 'Lord Vilgax. The courier’s escape pod reached the third planet. The Omnitrix has bonded with one of its inhabitants.', null);
  await d.say('Drone', 'A juvenile human.', null);

  // Vilgax stirs: the fluid drains, the glass rises, he stands
  d.cut(V(0.25, 0.85, 3.5), V(0, 2.5, 0), 42); // low, straight on: between the struts
  vil.setPose('vilgaxWake');
  audio.hiss(2.6, 0.28); // the tank draining
  const f = ship.fluid.material.uniforms.uLevel, gl = ship.glass;
  await d.tween(2.4, (k) => { f.value = 1 - k; vil.root.position.y = 0.95 - 0.25 * k; ship.tankBase = 9 + 7 * k; });
  await d.tween(1.6, (k) => { gl.position.y = 2.4 + k * 3.6; });
  await d.say('Vilgax', 'A child… I was nearly destroyed taking that device, and now a child wears it?', vil);

  // the order
  d.cut(V(0.9, 1.35, 3.7), V(-0.3, 2.75, -1), 40); // framed between the front struts, the planet behind him
  vil.setPose('vilgaxCommand');
  ship.alarmOn = true;
  const beeps = setInterval(() => { if (!ship.alarmOn) clearInterval(beeps); else audio.beep(520, 0.25, 0.06); }, 900);
  await d.say('Vilgax', 'Wake the drones. Find the child, and bring me the Omnitrix. Nothing else matters.', vil);
  ui.hideDialog();
  ship.wakeDrones();
  d.cut(V(0, 2.6, 3.5), V(-6, 2.3, 0), 46);
  await d.move(V(0, 2.6, 3.5), V(6, 2.3, 0), 3.0);
  // launch
  ship.launchDrones();
  for (let i = 0; i < 6; i++) setTimeout(() => audio.play('fireball', { volume: 0.35, rate: 0.6 }), 400 + i * 450);
  d.cut(V(3.5, 1.6, -2.5), V(0, 1.2, -6), 50);
  await d.wait(3.8);

  // ---- outside again: red streaks falling towards the night side
  await ui.fade(1, 400);
  enter('space');
  d.cut(V(wp.x - 260, wp.y - 40, wp.z - 200), V(wp.x, wp.y - 180, wp.z + 40), 46); // below the hull, looking down at the planet
  await ui.fade(0, 500);
  S.boltMat.color.setRGB(3.2, 0.5, 0.25);
  for (let i = 0; i < 6; i++) {
    const from = wp.clone().add(V((Math.random() - 0.5) * 40, -30, (Math.random() - 0.5) * 80));
    S.fire(from, V((Math.random() - 0.5) * 0.2, -1, 0.15 + Math.random() * 0.1).normalize(), 150, 30);
    S.burst(from, 30, 10, [3, 0.6, 0.2], 0.6);
    await d.wait(0.35);
  }
  await d.wait(1.6);
  await ui.fade(1, 1200);
  audio.stopMusic();
  S.boltMat.color.setRGB(0.35, 3.2, 0.5);
  // back home
  g.offWorld = null; ship.mode = null; ship.alarmOn = false;
  g.setScene(null); rig.noFloor = false; ship.dispose(); // (it isn't seen again: make room)
  d.end();
}
