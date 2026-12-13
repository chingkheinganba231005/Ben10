import * as THREE from 'three';
import { clamp, damp, dampAngle } from '../core/noise.js';

// Third-person orbit camera with terrain collision, smoothing, shake, and cinematic override.
export class CameraRig {
  constructor(camera, terrain) {
    this.camera = camera; this.terrain = terrain;
    this.yaw = Math.PI; this.pitch = 0.18; this.dist = 3.6; this.targetDist = 3.6;
    this.target = new THREE.Vector3();
    this.smoothTarget = new THREE.Vector3();
    this.shakeAmt = 0; this.shakeT = 0;
    this.mode = 'follow';
    this.cine = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 55 };
    this.baseFov = 55; this.fovBoost = 0;
    this.blockers = []; // {x,z,r,h}
    this.autoYawDelay = 0;
  }

  shake(a = 0.3) { this.shakeAmt = Math.max(this.shakeAmt, a); }

  snapBehind(yawFacing) { this.yaw = yawFacing + Math.PI; }

  update(dt, input, followPos, height = 1.35, moving = false, facingYaw = 0) {
    const cam = this.camera;
    this.shakeT += dt;
    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 1.2);
    const sh = this.shakeAmt * this.shakeAmt;
    const shake = _s.set(Math.sin(this.shakeT * 37) * sh, Math.sin(this.shakeT * 43 + 1) * sh, Math.sin(this.shakeT * 31 + 2) * sh).multiplyScalar(0.35);

    if (this.mode === 'cinematic') {
      cam.position.copy(this.cine.pos).add(shake);
      if (!this.noFloor) {
        const floor = this.terrain.heightAt(cam.position.x, cam.position.z) + 0.35;
        if (cam.position.y < floor) cam.position.y = floor;
      }
      cam.lookAt(this.cine.look);
      cam.fov = damp(cam.fov, this.cine.fov, 4, dt); cam.updateProjectionMatrix();
      return;
    }
    // input
    if (input) {
      this.yaw -= input.look.x; this.pitch = clamp(this.pitch + input.look.y, -0.6, 1.1);
      if (Math.abs(input.look.x) + Math.abs(input.look.y) > 0.0001) this.autoYawDelay = 2.0;
    }
    this.autoYawDelay -= dt;
    // gentle auto-follow behind the character when moving and not manually looking
    if (moving && this.autoYawDelay < 0 && input?.device !== 'kb') this.yaw = dampAngle(this.yaw, facingYaw + Math.PI, 0.6, dt);

    this.target.copy(followPos); this.target.y += height * 0.92;
    if (this.smoothTarget.lengthSq() === 0) this.smoothTarget.copy(this.target);
    this.smoothTarget.x = damp(this.smoothTarget.x, this.target.x, 14, dt);
    this.smoothTarget.z = damp(this.smoothTarget.z, this.target.z, 14, dt);
    this.smoothTarget.y = damp(this.smoothTarget.y, this.target.y, 8, dt);

    const d = this.targetDist;
    const dir = _d.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    // collision: march toward desired position, stop above terrain and before blockers
    let want = d;
    for (let i = 1; i <= 12; i++) {
      const k = (i / 12) * d;
      const px = this.smoothTarget.x + dir.x * k, pz = this.smoothTarget.z + dir.z * k, py = this.smoothTarget.y + dir.y * k;
      if (py < this.terrain.heightAt(px, pz) + 0.3) { want = Math.max(0.8, k - 0.3); break; }
      let hit = false;
      for (const b of this.blockers) {
        if (py > b.h) continue;
        if (b.r !== undefined) { if ((px - b.x) ** 2 + (pz - b.z) ** 2 < b.r * b.r) { hit = true; break; } continue; }
        const dx = px - b.x, dz = pz - b.z;
        if (Math.abs(dx * b.ux + dz * b.uz) < b.hx && Math.abs(-dx * b.uz + dz * b.ux) < b.hz) { hit = true; break; }
      }
      if (hit) { want = Math.max(0.8, k - 0.4); break; }
    }
    this.dist = want < this.dist ? damp(this.dist, want, 20, dt) : damp(this.dist, want, 3, dt);
    cam.position.copy(this.smoothTarget).addScaledVector(dir, this.dist);
    // shoulder offset to the right
    const right = _r.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    cam.position.addScaledVector(right, 0.45 * Math.min(1, this.dist / 3));
    const minY = this.terrain.heightAt(cam.position.x, cam.position.z) + 0.25;
    if (cam.position.y < minY) cam.position.y = minY;
    cam.position.add(shake);
    _l.copy(this.smoothTarget).addScaledVector(right, 0.45 * Math.min(1, this.dist / 3));
    cam.lookAt(_l);
    cam.fov = damp(cam.fov, this.baseFov + this.fovBoost, 4, dt); cam.updateProjectionMatrix();
  }

  /** Forward direction on the ground plane (for camera-relative movement). */
  forward(out = new THREE.Vector3()) { return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }
  right(out = new THREE.Vector3()) { return out.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw)).negate(); }
}
const _s = new THREE.Vector3(), _d = new THREE.Vector3(), _r = new THREE.Vector3(), _l = new THREE.Vector3();
