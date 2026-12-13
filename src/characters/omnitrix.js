import * as THREE from 'three';

function dialTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#0d0f0d'; g.fillRect(0, 0, S, S);
  // hourglass
  g.fillStyle = '#ffffff';
  g.beginPath(); g.moveTo(S * 0.2, S * 0.12); g.lineTo(S * 0.8, S * 0.12); g.lineTo(S * 0.56, S * 0.5); g.lineTo(S * 0.8, S * 0.88);
  g.lineTo(S * 0.2, S * 0.88); g.lineTo(S * 0.44, S * 0.5); g.closePath(); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function holoTexture() {
  // Heatblast silhouette for the hologram selector
  const W = 128, H = 192, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.beginPath(); // flame head
  g.moveTo(64, 6); g.quadraticCurveTo(80, 26, 76, 36); g.quadraticCurveTo(92, 30, 88, 14); g.quadraticCurveTo(102, 40, 84, 58);
  g.lineTo(44, 58); g.quadraticCurveTo(26, 40, 40, 14); g.quadraticCurveTo(38, 30, 52, 36); g.quadraticCurveTo(46, 22, 64, 6); g.fill();
  g.beginPath(); g.ellipse(64, 66, 20, 18, 0, 0, 7); g.fill();
  g.beginPath(); g.moveTo(34, 86); g.lineTo(94, 86); g.lineTo(108, 140); g.lineTo(96, 142); g.lineTo(86, 104); g.lineTo(84, 186); g.lineTo(70, 186);
  g.lineTo(64, 140); g.lineTo(58, 186); g.lineTo(44, 186); g.lineTo(42, 104); g.lineTo(32, 142); g.lineTo(20, 140); g.closePath(); g.fill();
  const t = new THREE.CanvasTexture(c); return t;
}

export class Omnitrix {
  constructor() {
    this.group = new THREE.Group(); this.group.name = 'omnitrix';
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2d31, metalness: 0.7, roughness: 0.35 });
    const black = new THREE.MeshStandardMaterial({ color: 0x0c0d0f, metalness: 0.4, roughness: 0.5 });
    const silver = new THREE.MeshStandardMaterial({ color: 0xbfc5cc, metalness: 1, roughness: 0.25 });
    this.greenMat = new THREE.MeshStandardMaterial({ color: 0x0d140d, emissive: 0x6dff3c, emissiveIntensity: 2.5, emissiveMap: dialTexture(), roughness: 0.2, metalness: 0.2 });
    this.glowMat = new THREE.MeshStandardMaterial({ color: 0x0b120b, emissive: 0x6dff3c, emissiveIntensity: 1.5, roughness: 0.3 });
    // band around the wrist (axis along local X = along forearm)
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.047, 0.06, 32, 1, true), dark);
    band.rotation.z = Math.PI / 2; band.material.side = THREE.DoubleSide;
    const bandEdges = [-0.03, 0.03].map((x) => { const m = new THREE.Mesh(new THREE.TorusGeometry(0.047, 0.005, 8, 32), silver); m.rotation.y = Math.PI / 2; m.position.x = x; return m; });
    // green accent strips on the band
    const strips = [0.8, 2.4, -0.8, -2.4].map((a) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.006, 0.012), this.glowMat);
      m.position.set(0, Math.cos(a) * 0.049, Math.sin(a) * 0.049); m.rotation.x = -a; return m;
    });
    // watch body + dial on the back of the wrist (+Y)
    this.body = new THREE.Group(); this.body.position.y = 0.045;
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.046, 0.022, 32), dark); housing.position.y = 0.006;
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.006, 10, 32), silver); bezel.rotation.x = Math.PI / 2; bezel.position.y = 0.018;
    this.dial = new THREE.Group(); this.dial.position.y = 0.018;
    const face = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.006, 32), [black, this.greenMat, black]);
    face.rotation.y = Math.PI / 2;
    this.dial.add(face);
    const buttons = [-1, 1].map((s) => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.01, 0.014), black); m.position.set(0, 0.006, s * 0.047); return m; });
    this.body.add(housing, bezel, this.dial, ...buttons);
    this.group.add(band, ...bandEdges, ...strips, this.body);
    this.group.traverse((o) => { if (o.isMesh) { o.castShadow = false; } });
    // hologram
    this.holo = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.165), new THREE.MeshBasicMaterial({
      map: holoTexture(), color: new THREE.Color(0.35, 1.5, 0.4), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.holo.position.y = 0.16; this.holo.visible = false;
    this.body.add(this.holo);
    this.light = null;
    this.state = 'idle'; this.t = 0; this.raise = 0; this.timeoutBlink = 0;
  }

  attachTo(character) {
    const arm = character.bones.leftLowerArm, hand = character.bones.leftHand;
    this.group.position.copy(hand.position).multiplyScalar(0.8);
    arm.add(this.group);
  }

  setState(s) { this.state = s; this.t = 0; }

  /** Show this form in the hologram (a silhouette texture from makeHoloTexture), or the default Heatblast. */
  setHolo(tex) {
    const m = this.holo.material; m.map = tex || (this._defHolo ||= m.map); m.needsUpdate = true;
  }

  update(dt, camera) {
    this.t += dt;
    const active = this.state === 'active';
    this.raise += ((active ? 1 : 0) - this.raise) * Math.min(1, dt * 10);
    this.dial.position.y = 0.018 + this.raise * 0.012;
    this.dial.rotation.y += active ? dt * 0.8 : 0;
    let col = 0x6dff3c, inten = 1.8 + Math.sin(this.t * 3) * 0.6;
    if (this.state === 'timeout') { col = Math.sin(this.t * 14) > 0 ? 0xff2a1a : 0x330000; inten = 3; }
    if (this.state === 'charging') { col = 0xff2a1a; inten = 1.2 + Math.sin(this.t * 2) * 0.4; }
    if (active) inten = 3.2;
    this.greenMat.emissive.setHex(col); this.greenMat.emissiveIntensity = inten;
    this.glowMat.emissive.setHex(col); this.glowMat.emissiveIntensity = inten * 0.6;
    this.holo.visible = this.raise > 0.05;
    this.holo.material.opacity = this.raise * (0.75 + Math.sin(this.t * 25) * 0.1);
    if (camera && this.holo.visible) {
      // billboard the hologram towards the camera (yaw only in world)
      this.holo.lookAt(camera.getWorldPosition(_v));
    }
  }
}
const _v = new THREE.Vector3();

/** Render a character's model as a flat white silhouette (front view, fitted) into a texture for the hologram. */
export function makeHoloTexture(renderer, root) {
  const W = 128, H = 192, rt = new THREE.WebGLRenderTarget(W * 2, H * 2);
  const parent = root.parent, vis = root.visible, pos = root.position.clone(), rot = root.rotation.y;
  const sc = new THREE.Scene(); sc.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
  sc.add(root); root.visible = true; root.position.set(0, 0, 0); root.rotation.y = 0; root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root), c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
  const half = Math.max(sz.y / 2, (sz.x / 2) * (H / W)) * 1.06;
  const cam = new THREE.OrthographicCamera(-half * W / H, half * W / H, half, -half, 0.01, 50);
  cam.position.set(c.x, c.y, c.z + 10); cam.lookAt(c);
  const prevRT = renderer.getRenderTarget(), prevClear = renderer.getClearColor(new THREE.Color()), prevA = renderer.getClearAlpha();
  renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(sc, cam);
  renderer.setRenderTarget(prevRT); renderer.setClearColor(prevClear, prevA);
  sc.remove(root); if (parent) parent.add(root); root.visible = vis; root.position.copy(pos); root.rotation.y = rot;
  sc.overrideMaterial.dispose();
  return rt.texture;
}
