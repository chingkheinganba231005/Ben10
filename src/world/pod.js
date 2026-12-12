import * as THREE from 'three';
import { mulberry32 } from '../core/noise.js';

function panelTextures() {
  const W = 1024, H = 512;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const e = document.createElement('canvas'); e.width = W; e.height = H;
  const g = c.getContext('2d'), ge = e.getContext('2d');
  const rng = mulberry32(17);
  g.fillStyle = '#5d6168'; g.fillRect(0, 0, W, H);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, W, H);
  // panels
  for (let y = 0; y < H; y += 64) for (let x = 0; x < W; x += 96) {
    const v = 70 + rng() * 40;
    g.fillStyle = `rgb(${v},${v + 3},${v + 8})`; g.fillRect(x + 3, y + 3, 90, 58);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x + 3, y + 58, 90, 3);
    if (rng() < 0.4) { g.fillStyle = 'rgba(30,30,35,0.9)'; for (let i = 0; i < 4; i++) g.fillRect(x + 12 + i * 18, y + 20, 10, 3); }
  }
  // glowing seams
  ge.strokeStyle = '#6dff3c'; ge.lineWidth = 4;
  for (const y of [H * 0.5, H * 0.25]) { ge.beginPath(); ge.moveTo(0, y); ge.lineTo(W, y); ge.stroke(); }
  for (let x = 0; x < W; x += W / 4) { ge.beginPath(); ge.moveTo(x, 0); ge.lineTo(x, H * 0.5); ge.stroke(); }
  // scorch
  for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(20,14,10,${0.05 + rng() * 0.15})`; g.beginPath(); g.arc(rng() * W, H * 0.4 + rng() * H * 0.6, 4 + rng() * 30, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const te = new THREE.CanvasTexture(e); te.colorSpace = THREE.SRGBColorSpace;
  return [t, te];
}

export class Pod {
  constructor() {
    const R = 0.75; this.R = R;
    this.group = new THREE.Group(); this.group.name = 'pod';
    const [map, emi] = panelTextures();
    this.mat = new THREE.MeshPhysicalMaterial({ map, emissiveMap: emi, emissive: 0x6dff3c, emissiveIntensity: 2.2, metalness: 0.85, roughness: 0.38, clearcoat: 0.4, side: THREE.DoubleSide });
    this.hot = 1;
    const bottom = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 24, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), this.mat);
    bottom.castShadow = true; this.group.add(bottom);
    this.petals = [];
    for (let k = 0; k < 4; k++) {
      const phi0 = k * Math.PI / 2, mid = phi0 + Math.PI / 4;
      const geo = new THREE.SphereGeometry(R * 0.995, 24, 12, phi0 + 0.01, Math.PI / 2 - 0.02, 0, Math.PI / 2);
      const d = new THREE.Vector3(-Math.cos(mid), 0, Math.sin(mid));
      geo.translate(-d.x * R, 0, -d.z * R);
      const m = new THREE.Mesh(geo, this.mat); m.castShadow = true;
      const pivot = new THREE.Group(); pivot.position.copy(d).multiplyScalar(R); pivot.add(m);
      pivot.userData.axis = new THREE.Vector3().crossVectors(d, new THREE.Vector3(0, 1, 0)).normalize();
      this.group.add(pivot); this.petals.push(pivot);
    }
    // inner glow & cradle
    this.core = new THREE.Mesh(new THREE.SphereGeometry(R * 0.32, 24, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.3, 1.3, 0.3), transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.core.position.y = 0.05; this.group.add(this.core);
    const cradle = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.12, 24), new THREE.MeshStandardMaterial({ color: 0x1b1d20, metalness: 0.8, roughness: 0.3 }));
    cradle.position.y = -0.05; this.group.add(cradle);
    this.cradleTop = new THREE.Vector3(0, 0.08, 0);
    this.open = 0; this.openTarget = 0;
  }

  setOpen(v) { this.openTarget = v; }

  update(dt, t, particles) {
    this.open += (this.openTarget - this.open) * Math.min(1, dt * 2.2);
    for (const p of this.petals) p.quaternion.setFromAxisAngle(p.userData.axis, -this.open * 1.2); // opens like a flower, stays above the ground and out of Ben's way (the pod sits tilted in its crater)
    this.core.material.opacity = this.open * (0.2 + Math.sin(t * 6) * 0.06);
    this.mat.emissiveIntensity = 1.3 + Math.sin(t * 2.5) * 0.5 + this.open * 0.7;
    this.hot = Math.max(0, this.hot - dt * 0.02);
    if (particles && this.group.visible && this.group.parent) {
      const wp = this.group.getWorldPosition(_v);
      if (Math.random() < dt * 8) particles.smokePuff(_v2.copy(wp).setY(wp.y + 0.6), 0.9, 0.18);
      if (Math.random() < dt * 3 * this.hot) particles.burst(_v2.copy(wp).setY(wp.y + 0.4), 6, [0.8, 3, 0.6], 2.5, 0.5, 0.05, 6);
    }
  }
}
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
