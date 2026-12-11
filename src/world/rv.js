import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mulberry32 } from '../core/noise.js';

// Grandpa's motorhome — a well-loved 70s RV, built procedurally with painted livery,
// grime, chrome, glass and warm interior light.

function liveryTexture() {
  const W = 2048, H = 720, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const rng = mulberry32(7);
  // base paint: warm cream with subtle vertical sun-fade
  const base = g.createLinearGradient(0, 0, 0, H);
  base.addColorStop(0, '#efe6cf'); base.addColorStop(0.6, '#e4d8bd'); base.addColorStop(1, '#c9b998');
  g.fillStyle = base; g.fillRect(0, 0, W, H);
  // stripes (y measured from top; texture v=0 at bottom of body)
  const yOf = (h) => H - ((h - 0.45) / 3.0) * H; // world height -> px
  const stripe = (h0, h1, col) => { g.fillStyle = col; g.fillRect(0, yOf(h1), W, yOf(h0) - yOf(h1)); };
  stripe(1.25, 1.55, '#7a3b1c');
  stripe(1.55, 1.68, '#d0702a');
  stripe(1.7, 1.76, '#e5a33a');
  // a swoosh up towards the cab-over
  g.fillStyle = '#7a3b1c';
  g.beginPath(); g.moveTo(W * 0.74, yOf(1.25)); g.bezierCurveTo(W * 0.82, yOf(1.3), W * 0.86, yOf(2.6), W * 0.97, yOf(2.75));
  g.lineTo(W, yOf(2.75)); g.lineTo(W, yOf(2.45)); g.bezierCurveTo(W * 0.9, yOf(2.35), W * 0.86, yOf(1.55), W * 0.78, yOf(1.55)); g.closePath(); g.fill();
  // panel seams
  g.strokeStyle = 'rgba(80,60,40,0.25)'; g.lineWidth = 2;
  for (let x = 160; x < W * 0.72; x += 210) { g.beginPath(); g.moveTo(x, yOf(3.2)); g.lineTo(x, yOf(0.5)); g.stroke(); }
  // rivets
  g.fillStyle = 'rgba(90,70,50,0.35)';
  for (let x = 40; x < W; x += 34) { g.fillRect(x, yOf(3.18), 3, 3); g.fillRect(x, yOf(0.62), 3, 3); }
  // grime: road dirt near the bottom, streaks below windows & rust spots
  for (let i = 0; i < 2600; i++) {
    const x = rng() * W, y = H - Math.pow(rng(), 2.2) * H * 0.45;
    g.fillStyle = `rgba(${70 + rng() * 40},${55 + rng() * 25},${35 + rng() * 20},${0.03 + rng() * 0.07})`;
    g.beginPath(); g.arc(x, y, 2 + rng() * 14, 0, 7); g.fill();
  }
  for (let i = 0; i < 90; i++) {
    const x = rng() * W, y0 = rng() * H * 0.5, len = 30 + rng() * 160;
    const gr = g.createLinearGradient(0, y0, 0, y0 + len);
    gr.addColorStop(0, 'rgba(110,70,40,0.18)'); gr.addColorStop(1, 'rgba(110,70,40,0)');
    g.fillStyle = gr; g.fillRect(x, y0, 2 + rng() * 4, len);
  }
  for (let i = 0; i < 60; i++) {
    const x = rng() * W, y = H * (0.55 + rng() * 0.45);
    g.fillStyle = `rgba(${120 + rng() * 50},${55 + rng() * 20},${20},${0.15 + rng() * 0.3})`;
    g.beginPath(); g.ellipse(x, y, 2 + rng() * 9, 1 + rng() * 5, rng() * 3, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.repeat.set(1 / 8.7, 1 / 3.0); t.offset.set(0.5, -0.15);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

function grimeRoughness() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d'); const rng = mulberry32(3);
  g.fillStyle = '#6a6a6a'; g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${200 + rng() * 55},${200 + rng() * 55},${200 + rng() * 55},${0.05 + rng() * 0.1})`; g.beginPath(); g.arc(rng() * 512, 128 + Math.pow(rng(), 0.5) * 128, 2 + rng() * 8, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.repeat.set(1 / 8.7, 1 / 3.0); t.offset.set(0.5, -0.15); return t;
}

function tireTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 64;
  const g = c.getContext('2d'); g.fillStyle = '#7a7a7a'; g.fillRect(0, 0, 512, 64);
  g.fillStyle = '#2a2a2a';
  for (let x = 0; x < 512; x += 16) { g.fillRect(x, 6, 7, 22); g.fillRect(x + 8, 36, 7, 22); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

export function buildRV() {
  const root = new THREE.Group(); root.name = 'RustBucket';
  // ---------- body (side-profile extrusion) ----------
  const s = new THREE.Shape();
  s.moveTo(-4.3, 0.55);
  s.lineTo(3.9, 0.55);
  s.quadraticCurveTo(4.22, 0.56, 4.24, 0.85);
  s.lineTo(4.22, 1.25);
  s.quadraticCurveTo(4.18, 1.46, 3.92, 1.5);
  s.lineTo(3.4, 1.6);
  s.quadraticCurveTo(3.25, 1.62, 3.18, 1.74);
  s.lineTo(2.82, 2.36);
  s.lineTo(3.32, 2.42);
  s.quadraticCurveTo(3.58, 2.47, 3.6, 2.72);
  s.quadraticCurveTo(3.6, 3.12, 3.2, 3.22);
  s.quadraticCurveTo(2.9, 3.3, 2.6, 3.3);
  s.lineTo(-4.0, 3.3);
  s.quadraticCurveTo(-4.3, 3.3, -4.3, 3.0);
  s.lineTo(-4.3, 0.55);
  const W = 2.3;
  const bodyGeo = new THREE.ExtrudeGeometry(s, { depth: W, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.07, bevelSegments: 4, curveSegments: 10, steps: 1 });
  bodyGeo.translate(0, 0, -W / 2);
  bodyGeo.computeVertexNormals();
  const livery = liveryTexture();
  const paint = new THREE.MeshPhysicalMaterial({
    map: livery, roughnessMap: grimeRoughness(), roughness: 0.55, metalness: 0.05, clearcoat: 0.35, clearcoatRoughness: 0.45,
  });
  const body = new THREE.Mesh(bodyGeo, paint);
  body.castShadow = body.receiveShadow = true;
  root.add(body);

  const chrome = new THREE.MeshStandardMaterial({ color: 0xd8dade, metalness: 1, roughness: 0.22 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1b1c1e, metalness: 0.6, roughness: 0.6 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.92, bumpMap: tireTexture(), bumpScale: 2 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0a1218, metalness: 0.1, roughness: 0.05, clearcoat: 1, envMapIntensity: 1.6 });
  const warmGlass = new THREE.MeshStandardMaterial({ color: 0x3a2a1a, emissive: 0xffa040, emissiveIntensity: 0.95, roughness: 0.2 });
  const curtain = new THREE.MeshStandardMaterial({ color: 0x9a5a2a, emissive: 0xff8a2a, emissiveIntensity: 0.7, roughness: 0.9 });
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, shadow = true) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = shadow; m.receiveShadow = true; root.add(m); return m;
  };
  const zs = W / 2 + 0.075;

  // ---------- windows ----------
  const win = (x, y, w, h, lit, side) => {
    const g = new RoundedBoxGeometry(w, h, 0.03, 3, 0.06);
    const z = side * (zs + 0.005);
    add(new RoundedBoxGeometry(w + 0.1, h + 0.1, 0.03, 3, 0.08), chrome, x, y, side * (zs - 0.004));
    add(g, lit ? warmGlass : glass, x, y, z);
    if (lit) { // curtains half drawn
      const cg = new THREE.PlaneGeometry(w * 0.3, h * 0.95);
      add(cg, curtain, x - w * 0.34, y, z + side * 0.018, 0, side > 0 ? 0 : Math.PI, 0, false);
    }
  };
  for (const side of [1, -1]) {
    win(-3.2, 2.35, 1.2, 0.72, side > 0, side);
    win(-1.3, 2.35, 1.5, 0.72, true, side);
    win(1.95, 2.0, 0.95, 0.75, false, side); // cab side window
    win(3.0, 2.85, 0.55, 0.35, side < 0, side); // cab-over bunk window
  }
  // rear window
  add(new RoundedBoxGeometry(0.03, 0.6, 1.4, 3, 0.06), glass, -4.38, 2.45, 0);
  // windshield (sloped)
  const ws = add(new RoundedBoxGeometry(0.03, 0.8, 2.15, 3, 0.08), glass, 3.01, 2.04, 0, 0, 0, -0.56);
  ws.renderOrder = 1;
  // ---------- door (right side, +z) ----------
  add(new RoundedBoxGeometry(0.82, 1.95, 0.03, 3, 0.05), new THREE.MeshPhysicalMaterial({ map: livery, roughness: 0.5, clearcoat: 0.3 }), 0.35, 1.55, zs + 0.01);
  add(new RoundedBoxGeometry(0.4, 0.45, 0.03, 3, 0.05), warmGlass, 0.35, 2.12, zs + 0.03);
  add(new THREE.BoxGeometry(0.16, 0.04, 0.05), chrome, 0.65, 1.5, zs + 0.05);
  add(new THREE.BoxGeometry(0.9, 0.06, 0.42), darkMetal, 0.35, 0.42, zs + 0.18); // step
  // porch light
  const porch = add(new THREE.SphereGeometry(0.07, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffe0a0, emissive: 0xffc070, emissiveIntensity: 1.6 }), 0.95, 2.62, zs + 0.06);
  // awning roll
  add(new THREE.CylinderGeometry(0.09, 0.09, 4.4, 16), new THREE.MeshStandardMaterial({ color: 0x5a6b4a, roughness: 0.8 }), -1.5, 3.12, zs + 0.1, 0, 0, Math.PI / 2);
  // ---------- front ----------
  add(new RoundedBoxGeometry(0.16, 0.22, 2.4, 3, 0.05), chrome, 4.27, 0.68, 0); // bumper
  add(new RoundedBoxGeometry(0.06, 0.5, 1.4, 3, 0.03), darkMetal, 4.27, 1.08, 0); // grille
  for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(0.02, 0.03, 1.34), chrome, 4.3, 0.88 + i * 0.075, 0, 0, 0, 0, false);
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff6e0, emissive: 0xfff0d0, emissiveIntensity: 0.15, roughness: 0.1, metalness: 0.2 });
  for (const zz of [0.88, -0.88]) {
    add(new THREE.CylinderGeometry(0.13, 0.13, 0.06, 24), chrome, 4.25, 1.1, zz, 0, 0, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.1, 0.1, 0.07, 24), headMat, 4.27, 1.1, zz, 0, 0, Math.PI / 2);
  }
  // mirrors
  for (const side of [1, -1]) {
    add(new THREE.CylinderGeometry(0.015, 0.015, 0.5, 8), chrome, 3.15, 1.95, side * (zs + 0.2), Math.PI / 2, 0, 0);
    add(new RoundedBoxGeometry(0.06, 0.32, 0.2, 2, 0.03), darkMetal, 3.15, 1.95, side * (zs + 0.45));
  }
  // ---------- rear ----------
  add(new RoundedBoxGeometry(0.16, 0.2, 2.4, 3, 0.05), chrome, -4.42, 0.7, 0);
  const tail = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff1a0a, emissiveIntensity: 0.6, roughness: 0.2 });
  for (const zz of [0.95, -0.95]) add(new RoundedBoxGeometry(0.05, 0.38, 0.16, 2, 0.03), tail, -4.4, 1.05, zz);
  // ladder
  for (const zz of [0.62, 0.22]) add(new THREE.CylinderGeometry(0.02, 0.02, 2.6, 8), chrome, -4.47, 2.05, zz);
  for (let i = 0; i < 8; i++) add(new THREE.CylinderGeometry(0.015, 0.015, 0.4, 8), chrome, -4.47, 0.95 + i * 0.32, 0.42, Math.PI / 2, 0, 0, false);
  // spare tyre on back
  add(new THREE.TorusGeometry(0.33, 0.12, 14, 32), rubber, -4.5, 1.55, -0.55, 0, Math.PI / 2, 0);
  // ---------- roof ----------
  add(new RoundedBoxGeometry(0.9, 0.28, 0.8, 3, 0.06), new THREE.MeshStandardMaterial({ color: 0xd9d4c8, roughness: 0.6 }), -1.0, 3.48, 0);
  add(new RoundedBoxGeometry(0.7, 0.1, 0.7, 3, 0.04), new THREE.MeshStandardMaterial({ color: 0xbfc4c8, roughness: 0.4, transparent: true, opacity: 0.85 }), 1.5, 3.38, 0.3);
  for (const zz of [0.95, -0.95]) add(new THREE.CylinderGeometry(0.025, 0.025, 4.8, 8), chrome, -2.0, 3.45, zz, 0, 0, Math.PI / 2, false);
  // ---------- chassis & wheels ----------
  add(new THREE.BoxGeometry(8.2, 0.35, 2.0), darkMetal, 0, 0.42, 0);
  const wheels = [];
  const wheel = (x, z) => {
    const g = new THREE.Group(); g.position.set(x, 0.5, z);
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.16, 18, 40), rubber); tire.castShadow = true;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.2, 28), chrome); hub.rotation.x = Math.PI / 2;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), chrome);
    cap.rotation.x = Math.sign(z) * Math.PI / 2; cap.position.z = Math.sign(z) * 0.1;
    g.add(tire, hub, cap);
    for (const m of [tire, hub, cap]) m.userData.keep = true; // stay separate so the wheels can turn
    wheels.push(g);
    // fender arch (dark)
    const arch = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.32, 24, 1, true, -Math.PI / 2, Math.PI), darkMetal);
    arch.rotation.x = Math.PI / 2; arch.rotation.y = Math.PI; arch.position.set(x, 0.55, z - Math.sign(z) * 0.06); arch.scale.set(1, 1, 1);
    root.add(g, arch);
  };
  wheel(2.9, 1.0); wheel(2.9, -1.0); wheel(-2.6, 1.0); wheel(-2.6, -1.0);
  root.userData.porchLightPos = porch.position.clone().add(new THREE.Vector3(0, -0.15, 0.75));
  root.userData.size = { len: 8.9, width: 2.6 };
  root.userData.wheels = wheels; root.userData.headMat = headMat; root.userData.tailMat = tail;
  return root;
}
