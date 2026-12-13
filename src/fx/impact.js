// Hit effects for the fights: a bright flash at the point of contact, an expanding shock ring, sparks, a moment of
// hit-stop (the game slows for a few frames so a blow lands with weight) and a camera kick.
import * as THREE from 'three';
import { glowTexture } from '../game/space.js';

let _tex = null;
const _v = new THREE.Vector3();

/**
 * g: the game; pos: world point; opts: color [r,g,b] (linear), size (m), stop (s of hit-stop), shake, ring (bool),
 * sparks (count). Returns nothing; everything cleans itself up.
 */
export function impact(g, pos, { color = [1, 0.85, 0.55], size = 1.6, stop = 0.07, shake = 0.4, ring = true, sparks = 26, rumble = 0.6 } = {}) {
  const scene = g.world.scene;
  _tex ||= glowTexture();
  const col = new THREE.Color(color[0], color[1], color[2]).multiplyScalar(1.8);
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: _tex, color: col, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
  flash.position.copy(pos); flash.scale.setScalar(size * 0.25); flash.renderOrder = 10; scene.add(flash);
  let rm = null;
  if (ring) {
    rm = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 40), new THREE.MeshBasicMaterial({ color: col, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    rm.position.copy(pos); rm.lookAt(_v.copy(g.camera.position)); rm.scale.setScalar(size * 0.2); rm.renderOrder = 10; scene.add(rm);
  }
  if (sparks) g.particles.burst(pos, sparks, color.map((c) => c * 3), 7 * size / 1.6, 0.45, 0.06, 6);
  if (stop) g.hitStop = Math.max(g.hitStop || 0, stop);
  if (shake) g.rig.shake(shake);
  if (rumble) g.input.rumble?.(rumble, 160);
  let t = 0;
  const up = (dt) => {
    t += dt; const k = t / 0.28;
    flash.scale.setScalar(size * (0.25 + k * 0.55)); flash.material.opacity = Math.max(0, 0.85 * (1 - k) * (1 - k));
    if (rm) { rm.scale.setScalar(size * (0.15 + k * 0.75)); rm.material.opacity = Math.max(0, 0.45 * (1 - k) * (1 - k)); }
    if (k >= 1) {
      g.updaters.delete(up);
      flash.removeFromParent(); flash.material.dispose();
      if (rm) { rm.removeFromParent(); rm.geometry.dispose(); rm.material.dispose(); }
    }
  };
  g.updaters.add(up);
}

/** A splat of goo on impact (Stinkfly's slime): green flash, droplets, no hit-stop by default. */
export function splat(g, pos, size = 1.4) {
  impact(g, pos, { color: [0.55, 1, 0.2], size, stop: 0.04, shake: 0.2, ring: true, sparks: 34, rumble: 0.3 });
  for (let i = 0; i < 6; i++) g.particles.smokePuff(_v.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * size, (Math.random() - 0.5) * size, (Math.random() - 0.5) * size)), 0.9 * size, 0.35, 0.35);
}
