import * as THREE from 'three';
import { Character } from './character.js';

// Heatblast: a living magma-rock body with glowing flame patches and a crown of fire.
export const lavaUniforms = { uTime: { value: 0 }, uHeat: { value: 1 }, uSunny: { value: 0 } }; // uSunny: 1 in broad daylight, where fire looks paler, not brighter

export function makeHeatblast(vrm) {
  // Rigged Heatblast model (magma-rock body, glowing flame patches, flame crown, Omnitrix badge on the chest)
  const ch = new Character(vrm, { name: 'Heatblast', height: 1.72, armIK: true, headLevel: {}, seatOff: 0.06, groundSnap: true, kneeEase: [0.3, 0.15] });
  ch._fireMats = [];
  ch.vrm.scene.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      const n = m.name || '';
      if (/^fire/.test(n)) { m.emissiveIntensity = 0.42; o.castShadow = false; if (!ch._fireMats.includes(m)) ch._fireMats.push(m); }        // flames glow into the bloom
      else if (/Omnitrix/.test(n)) m.emissiveIntensity = 0.8;
    }
  });
  ch.isHeatblast = true;
  return ch;
}

/** Emit Heatblast's crown fire & body embers. */
export function emitHeatblastFlames(ch, particles, dt, intensity = 1) {
  const tt = lavaUniforms.uTime.value; // living flame flicker on the body's fire patches
  const sun = lavaUniforms.uSunny.value;
  if (ch._fireMats) for (const m of ch._fireMats) {
    m.emissiveIntensity = (0.42 + Math.sin(tt * 11) * 0.05 + Math.sin(tt * 23.7) * 0.04) * lavaUniforms.uHeat.value * (1 - 0.55 * sun);
    if (ch._sunny !== sun && m.color) { m._base ||= m.color.clone(); m.color.copy(m._base).multiply(_tint.setRGB(1 - 0.36 * sun, 1 - 0.52 * sun, 1 - 0.7 * sun)); if (m.shadeColorFactor) { m._shade ||= m.shadeColorFactor.clone(); m.shadeColorFactor.copy(m._shade).multiply(_tint); } }
  }
  ch._sunny = sun;
  const head = ch.boneWorld('head', _h);
  const up = _u.set(0, 1, 0);
  ch._flameAcc = (ch._flameAcc || 0) + dt * 26 * intensity; // the model has its own flame crown; particles just make it lick upwards
  while (ch._flameAcc > 1) {
    ch._flameAcc -= 1;
    const p = _p.copy(head).addScaledVector(up, 0.38);
    particles.fire.spawn({
      pos: { x: p.x + (Math.random() - 0.5) * 0.18, y: p.y + Math.random() * 0.05, z: p.z + (Math.random() - 0.5) * 0.18 },
      vel: { x: (Math.random() - 0.5) * 0.3, y: 1.6 + Math.random() * 1.6, z: (Math.random() - 0.5) * 0.3 },
      life: 0.3 + Math.random() * 0.3, size: [0.42, 0.08], color: [1.8, 1.0, 0.35], color2: [1.2, 0.22, 0.03],
      alpha: [1, 0], drag: 2.5, buoyancy: 2.5, spin: 3, turb: 2,
    });
    if (Math.random() < 0.3) {
      const b = ['leftHand', 'rightHand', 'leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm'][Math.floor(Math.random() * 6)];
      const q = ch.boneWorld(b, _p);
      particles.fire.spawn({ pos: q, vel: { x: 0, y: 0.8, z: 0 }, life: 0.3, size: [0.35, 0.05], color: [3, 1.5, 0.5], color2: [1.4, 0.2, 0.03], alpha: [0.8, 0], drag: 2, buoyancy: 1.5, spin: 3 });
    }
    if (Math.random() < 0.15) particles.ember(head, 0.8);
  }
}
const _tint = new THREE.Color(), _h = new THREE.Vector3(), _u = new THREE.Vector3(), _p = new THREE.Vector3();
