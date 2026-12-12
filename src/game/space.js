import * as THREE from 'three';
import { mulberry32 } from '../core/noise.js';

// The prologue's space battle: Earth at dawn seen from orbit, a fleeing courier ship, the warship
// hunting it, and the pod carrying the Omnitrix launched towards the night side of the planet.
// A separate scene, rendered through the same post chain as the forest.

const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const EARTH_R = 6000;
export const EARTH_C = V(0, -EARTH_R - 650, 0);
// the sun sits low over the limb ahead; the ground straight below is still night
export const SUN_DIR = V(-0.45, -0.12, -0.88).normalize();

function cnv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, srgb = true) { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }

export function glowTexture(stops = [[0, 'rgba(255,255,255,1)'], [0.2, 'rgba(255,255,255,0.55)'], [0.5, 'rgba(255,255,255,0.12)'], [1, 'rgba(255,255,255,0)']]) {
  const [c, g] = cnv(256, 256);
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  for (const [o, col] of stops) gr.addColorStop(o, col);
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  return tex(c);
}

/** Painted hull plating: panels, seams, grime and window lights (emissive). */
export function hullTextures(seed, { base, var: vr = 22, light = '#8dff6a', windows = 0.25, stripe = null }) {
  const W = 1024, rng = mulberry32(seed);
  const [c, g] = cnv(W, W), [e, ge] = cnv(W, W), [r, gr] = cnv(W, W);
  g.fillStyle = base; g.fillRect(0, 0, W, W);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, W, W);
  gr.fillStyle = '#888'; gr.fillRect(0, 0, W, W);
  const [br, bg, bb] = base.match(/\w\w/g).map((h) => parseInt(h, 16));
  // irregular plating
  const panel = (x, y, w, h) => {
    const k = (rng() - 0.5) * vr;
    g.fillStyle = `rgb(${br + k},${bg + k},${bb + k * 1.1})`; g.fillRect(x + 2, y + 2, w - 4, h - 4);
    g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(x, y + h - 3, w, 3); g.fillRect(x + w - 3, y, 3, h);
    g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(x, y, w, 2);
    gr.fillStyle = `rgb(${110 + rng() * 80},${110},${110})`; gr.fillRect(x + 2, y + 2, w - 4, h - 4);
    if (rng() < 0.3) { g.fillStyle = 'rgba(0,0,0,0.3)'; for (let i = 0; i < 5; i++) g.fillRect(x + 8 + i * 9, y + 8, 5, h * 0.4); }
  };
  const split = (x, y, w, h, d) => {
    if (d > 4 || (d > 1 && rng() < 0.25) || w < 40 || h < 40) { panel(x, y, w, h); return; }
    if (w > h) { const s = Math.round(w * (0.3 + rng() * 0.4)); split(x, y, s, h, d + 1); split(x + s, y, w - s, h, d + 1); }
    else { const s = Math.round(h * (0.3 + rng() * 0.4)); split(x, y, w, s, d + 1); split(x, y + s, w, h - s, d + 1); }
  };
  for (let y = 0; y < W; y += 256) for (let x = 0; x < W; x += 256) split(x, y, 256, 256, 0);
  if (stripe) { g.fillStyle = stripe; g.fillRect(0, W * 0.46, W, W * 0.05); g.fillRect(0, W * 0.53, W, W * 0.012); }
  // window strips and running lights
  for (let i = 0; i < 70 * windows; i++) {
    const x = rng() * W, y = rng() * W, n = 3 + Math.floor(rng() * 14);
    for (let k = 0; k < n; k++) {
      if (rng() < 0.2) continue;
      ge.fillStyle = rng() < 0.85 ? light : '#ffd28a'; ge.globalAlpha = 0.5 + rng() * 0.5;
      ge.fillRect(x + k * 7, y, 4, 3);
      g.fillStyle = '#111'; g.fillRect(x + k * 7, y, 4, 3);
    }
  }
  ge.globalAlpha = 1;
  // soot and micro-meteor wear
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(10,10,10,${0.03 + rng() * 0.08})`; g.beginPath(); g.arc(rng() * W, rng() * W, 1 + rng() * 16, 0, 7); g.fill(); }
  for (let i = 0; i < 160; i++) { const x = rng() * W, y = rng() * W, l = 20 + rng() * 90; const gd = g.createLinearGradient(x, y, x + l, y); gd.addColorStop(0, 'rgba(0,0,0,0.25)'); gd.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gd; g.fillRect(x, y, l, 2 + rng() * 3); }
  const map = tex(c), emi = tex(e), rough = tex(r, false);
  for (const t of [map, emi, rough]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return { map, emissiveMap: emi, roughnessMap: rough };
}

/** Box-projected UVs (per face), so plating reads at a constant scale on any shape. */
export function boxUV(geo, s) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i += 3) {
    const nx = Math.abs(n.getX(i) + n.getX(i + 1) + n.getX(i + 2)), ny = Math.abs(n.getY(i) + n.getY(i + 1) + n.getY(i + 2)), nz = Math.abs(n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2));
    for (let k = i; k < i + 3; k++) {
      const x = p.getX(k) * s, y = p.getY(k) * s, z = p.getZ(k) * s;
      if (nx >= ny && nx >= nz) { uv[k * 2] = z; uv[k * 2 + 1] = y; } else if (ny >= nz) { uv[k * 2] = x; uv[k * 2 + 1] = z; } else { uv[k * 2] = x; uv[k * 2 + 1] = y; }
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** A top-view outline (x = side, y = forward) extruded downward into a bevelled hull slab, forward = +z. */
function slab(pts, depth, bevel, s, mirror = true) {
  const sh = new THREE.Shape();
  sh.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
  if (mirror) for (let i = pts.length - 2; i > 0; i--) sh.lineTo(-pts[i][0], pts[i][1]);
  sh.closePath();
  const geo = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 8 });
  geo.rotateX(Math.PI / 2); // shape y -> +z, extrusion -> down
  geo.translate(0, depth / 2, 0);
  return boxUV(geo, s);
}

function buildWarship() {
  const root = new THREE.Group(); root.name = 'warship';
  const hull = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.3, roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 1.3, ...hullTextures(11, { base: '#535b51', light: '#8dff6a', windows: 0.45 }) });
  const dark = new THREE.MeshStandardMaterial({ color: 0x9aa39a, metalness: 0.3, roughness: 0.6, ...hullTextures(12, { base: '#343a34', windows: 0 }) });
  const add = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); root.add(m); return m; };
  // main hull: a long armoured arrowhead
  add(slab([[0, 230], [26, 170], [48, 70], [70, -20], [104, -96], [96, -132], [58, -150], [0, -142]], 30, 7, 1 / 60), hull);
  // upper deck and command tower
  add(slab([[0, 150], [20, 90], [36, 0], [46, -90], [30, -128], [0, -124]], 18, 5, 1 / 50), dark, 0, 22, 0);
  add(slab([[0, 30], [14, 6], [18, -40], [10, -60], [0, -58]], 26, 4, 1 / 30), hull, 0, 44, -50);
  add(slab([[0, 0], [9, -6], [10, -22], [0, -26]], 8, 2, 1 / 20), dark, 0, 62, -48);
  // lower keel
  add(slab([[0, 160], [16, 80], [30, -60], [20, -126], [0, -130]], 16, 5, 1 / 50), dark, 0, -24, 0);
  // forward mandibles
  for (const s of [1, -1]) {
    const m = add(slab([[0, 120], [6, 80], [12, 0], [9, -40], [0, -50]], 12, 3, 1 / 40), hull, s * 44, -4, 150);
    m.rotation.y = -s * 0.12; m.rotation.z = s * 0.15;
    const fin = add(slab([[0, 40], [4, 0], [3, -60], [0, -70]], 40, 2, 1 / 30), dark, s * 92, 10, -70);
    fin.rotation.z = s * 0.5;
  }
  // greebles: thousands of small structures read as scale
  const rng = mulberry32(5);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const greeb = new THREE.InstancedMesh(boxUV(box, 0.2), dark, 420);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < 420; i++) {
    const z = -140 + rng() * 330, wmax = z > 70 ? 48 - (z - 70) * 0.25 : 48 + (70 - z) * 0.25;
    const top = rng() < 0.7;
    p.set((rng() - 0.5) * wmax * 1.3, top ? 15 + rng() * 8 : -20 - rng() * 6, z);
    sc.set(2 + rng() * 9, 1 + rng() * 5, 2 + rng() * 14);
    m4.compose(p, q, sc); greeb.setMatrixAt(i, m4);
  }
  root.add(greeb);
  // engines
  const nozzle = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, metalness: 0.9, roughness: 0.35 });
  const flame = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.8, 0.2) });
  const glowTex = glowTexture();
  root.userData.engines = [];
  for (const [x, y, r] of [[0, 0, 17], [-40, -4, 12], [40, -4, 12]]) {
    const n = add(new THREE.CylinderGeometry(r, r * 1.2, 22, 40, 1, true), nozzle, x, y, -152); n.rotation.x = Math.PI / 2;
    const f = add(new THREE.CircleGeometry(r * 0.92, 40), flame, x, y, -158); f.rotation.y = Math.PI;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(1.6, 0.5, 0.14), blending: THREE.AdditiveBlending, depthWrite: false }));
    s.position.set(x, y, -166); s.scale.setScalar(r * 2.8); root.add(s);
    root.userData.engines.push(s);
  }
  // running lights
  for (const [x, y, z, c] of [[104, 0, -96, [4, 0.3, 0.2]], [-104, 0, -96, [0.3, 4, 0.4]], [0, 70, -48, [4, 4, 4]]]) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(...c), blending: THREE.AdditiveBlending, depthWrite: false }));
    s.position.set(x, y, z); s.scale.setScalar(9); root.add(s);
  }
  root.userData.bow = V(0, 0, 232);
  return root;
}

function buildCourier() {
  const root = new THREE.Group(); root.name = 'courier';
  const paint = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.3, roughness: 0.35, clearcoat: 0.6, emissive: 0xffffff, emissiveIntensity: 1.6, ...hullTextures(21, { base: '#c9ccd2', var: 14, light: '#7fd8ff', windows: 0.25, stripe: '#2a8f9a' }) });
  const dark = new THREE.MeshStandardMaterial({ color: 0x30343a, metalness: 0.8, roughness: 0.4 });
  const add = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); root.add(m); return m; };
  // fuselage (lathe, forward = +z)
  const prof = [[0, -17], [2.4, -16.5], [3.3, -13], [4.1, -6], [4.4, 0], [4.0, 7], [2.8, 13], [1.2, 17], [0, 18.5]].map(([r, y]) => new THREE.Vector2(r, y));
  const fus = new THREE.LatheGeometry(prof, 40); fus.rotateX(Math.PI / 2);
  add(boxUV(fus, 1 / 9), paint).scale.set(1, 0.72, 1);
  // swept wings with a slight dihedral
  for (const s of [1, -1]) {
    const w = add(slab([[0, 6], [2, 4], [16, -8], [17, -12], [0, -10]], 0.5, 0.3, 1 / 9, false), paint, s * 3, -0.4, -2);
    if (s < 0) w.scale.x = -1;
    w.rotation.z = s * 0.12;
    const tip = add(slab([[0, 3], [0.6, 0], [0.5, -5], [0, -6]], 3.2, 0.25, 1 / 4), dark, s * 18.5, 1.0, -11);
    tip.rotation.z = s * 0.2;
  }
  // canopy
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x0b1a24, metalness: 0.2, roughness: 0.05, clearcoat: 1, emissive: 0x1a5a7a, emissiveIntensity: 0.4 });
  const can = add(new THREE.SphereGeometry(1, 32, 16), glass, 0, 2.2, 7); can.scale.set(1.6, 1.1, 4.2);
  // engines
  const glowTex = glowTexture();
  root.userData.engines = [];
  for (const x of [3.6, -3.6]) {
    const n = add(new THREE.CylinderGeometry(1.5, 1.8, 9, 28), dark, x, -0.6, -12); n.rotation.x = Math.PI / 2;
    const f = add(new THREE.CircleGeometry(1.4, 28), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 1.3, 2.5) }), x, -0.6, -16.6); f.rotation.y = Math.PI;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(0.45, 1.0, 2.2), blending: THREE.AdditiveBlending, depthWrite: false }));
    s.position.set(x, -0.6, -18); s.scale.setScalar(4); root.add(s); root.userData.engines.push(s);
  }
  return root;
}

function earthMaterial(maps) {
  return new THREE.ShaderMaterial({
    uniforms: { dayMap: { value: maps.day }, nightMap: { value: maps.night }, specMap: { value: maps.spec }, cloudMap: { value: maps.clouds }, sunDir: { value: SUN_DIR }, uTime: { value: 0 } },
    vertexShader: /* glsl */`
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){ vUv = uv; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform sampler2D dayMap, nightMap, specMap, cloudMap; uniform vec3 sunDir; uniform float uTime;
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){
        vec3 n = normalize(vN), v = normalize(cameraPosition - vW);
        float d = dot(n, sunDir);
        float day = smoothstep(-0.1, 0.2, d);
        vec3 col = texture2D(dayMap, vUv).rgb * max(d, 0.0) * 2.2 * vec3(1.0, 0.96, 0.9);
        float cloud = texture2D(cloudMap, vUv + vec2(uTime * 0.0006, 0.0)).r;
        vec3 h = normalize(sunDir + v);
        col += pow(max(dot(n, h), 0.0), 70.0) * texture2D(specMap, vUv).r * 1.6 * day * (1.0 - cloud) * vec3(1.0, 0.85, 0.65);
        col = mix(col, vec3(1.0, 0.98, 0.95) * max(d, 0.0) * 2.0, cloud * 0.92);
        vec2 cell = floor(vUv * vec2(24576.0, 12288.0));
        float sp = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
        float sp2 = fract(sin(dot(floor(vUv * vec2(6144.0, 3072.0)), vec2(39.3468, 11.135))) * 24634.6345);
        float cities = smoothstep(0.62, 0.95, sp) * 3.0 + smoothstep(0.5, 0.9, sp2) * 0.3;
        col += pow(texture2D(nightMap, vUv).rgb, vec3(1.5)) * cities * vec3(1.0, 0.72, 0.38) * 1.6 * (1.0 - day) * (1.0 - cloud * 0.85);
        col += vec3(0.6, 0.22, 0.05) * exp(-pow((d - 0.02) / 0.025, 2.0)) * 0.1; // thin dawn band along the terminator
        col += texture2D(dayMap, vUv).rgb * vec3(0.35, 0.45, 0.8) * 0.02 * (1.0 - day); // faint moonlit continents
        float fr = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        col += vec3(0.25, 0.5, 1.0) * fr * smoothstep(-0.15, 0.35, d) * 1.2;
        col += vec3(0.002, 0.004, 0.01);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

function atmosphereMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { sunDir: { value: SUN_DIR }, uC: { value: EARTH_C }, uR: { value: EARTH_R }, uH: { value: EARTH_R * 0.022 } },
    vertexShader: /* glsl */`
      varying vec3 vN; varying vec3 vW;
      void main(){ vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */`
      uniform vec3 sunDir, uC; uniform float uR, uH; varying vec3 vN; varying vec3 vW;
      void main(){
        vec3 rd = normalize(vW - cameraPosition), oc = uC - cameraPosition;
        float tca = max(dot(oc, rd), 0.0);
        vec3 p = cameraPosition + rd * tca;                     // closest approach to the planet's centre
        float h = (length(p - uC) - uR) / uH;                   // 0 at the ground, 1 at the top of the shell
        float sd = dot(normalize(p - uC), sunDir);
        vec3 col = mix(vec3(1.0, 0.38, 0.1), vec3(0.3, 0.58, 1.0), smoothstep(-0.02, 0.25, sd));
        float a = exp(-max(h, 0.0) * 5.0) * smoothstep(-0.25, 0.08, sd) * 1.3 * (1.0 - smoothstep(0.85, 1.0, h));
        gl_FragColor = vec4(col * a, 1.0);
      }`,
    side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  });
}

function milkyWay() {
  const W = 2048, H = 1024, [c, g] = cnv(W, H), rng = mulberry32(3);
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 2600; i++) {
    const x = rng() * W, band = H * 0.5 + Math.sin(x / W * Math.PI * 2) * H * 0.18;
    const y = band + (rng() + rng() + rng() - 1.5) * H * 0.09, r = 6 + rng() * 40;
    const warm = rng() < 0.35;
    const c0 = warm ? `${255},${190 + rng() * 40 | 0},${140 + rng() * 40 | 0}` : `${150 + rng() * 60 | 0},${170 + rng() * 50 | 0},255`, al = 0.02 + rng() * 0.035;
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${c0},${al})`); gr.addColorStop(1, `rgba(${c0},0)`);
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 700; i++) { // dust lanes
    const x = rng() * W, y = H * 0.5 + Math.sin(x / W * Math.PI * 2) * H * 0.18 + (rng() - 0.5) * H * 0.05;
    const r = 5 + rng() * 22, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(0,0,0,${0.06 + rng() * 0.08})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return tex(c);
}

export function stars(n, radius) {
  const rng = mulberry32(9), pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = rng() * 2 - 1, a = rng() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    pos.set([Math.cos(a) * s * radius, u * radius, Math.sin(a) * s * radius], i * 3);
    const b = Math.pow(rng(), 6) * 5 + 0.25, t = rng();
    col.set(t < 0.2 ? [b * 1.0, b * 0.8, b * 0.6] : t < 0.6 ? [b, b, b] : [b * 0.75, b * 0.85, b * 1.1], i * 3);
    size[i] = 1.2 + Math.pow(rng(), 4) * 3.0;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uPR: { value: 1 }, uTime: { value: 0 } },
    vertexShader: /* glsl */`
      attribute vec3 color; attribute float size; uniform float uPR, uTime; varying vec3 vC;
      void main(){ vC = color * (0.85 + 0.15 * sin(uTime * 2.0 + position.x)); vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = size * uPR; }`,
    fragmentShader: /* glsl */`
      varying vec3 vC; void main(){ float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vC * smoothstep(0.5, 0.0, d), 1.0); }`,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  });
  const p = new THREE.Points(geo, mat); p.frustumCulled = false;
  return p;
}

export class SpaceScene {
  constructor(pod) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000);
    this.t = 0; this.onUpdate = null;
    this.podSource = pod;
  }

  async build(loader) {
    const S = this.scene;
    const load = (f, srgb = true) => new Promise((res) => loader.load('./assets/textures/space/' + f, (t) => { if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; res(t); }, undefined, () => res(null)));
    const [day, night, spec, clouds] = await Promise.all([load('earth_day.jpg'), load('earth_night.jpg'), load('earth_spec.jpg', false), load('earth_clouds.jpg', false)]);
    for (const t of [day, night, spec, clouds]) if (t) t.wrapS = THREE.RepeatWrapping;

    // sky
    this.stars = stars(7000, 90000); S.add(this.stars);
    const mw = new THREE.Mesh(new THREE.SphereGeometry(95000, 48, 24), new THREE.MeshBasicMaterial({ map: milkyWay(), side: THREE.BackSide, depthWrite: false, color: new THREE.Color(0.4, 0.4, 0.45) }));
    mw.rotation.set(0.9, 0.4, 0.5); S.add(mw);
    const glow = glowTexture([[0, 'rgba(255,255,255,1)'], [0.06, 'rgba(255,250,235,0.9)'], [0.2, 'rgba(255,220,170,0.25)'], [0.55, 'rgba(255,190,120,0.05)'], [1, 'rgba(255,180,100,0)']]);
    this.sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: new THREE.Color(5, 4.4, 3.8), blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    this.sun.position.copy(SUN_DIR).multiplyScalar(80000); this.sun.scale.setScalar(8000); S.add(this.sun);

    // Earth, rotated so the American Midwest sits in the night below the battle
    const earth = new THREE.Mesh(new THREE.SphereGeometry(EARTH_R, 192, 128), earthMaterial({ day, night, spec, clouds }));
    earth.position.copy(EARTH_C);
    const lat = THREE.MathUtils.degToRad(39), lon = THREE.MathUtils.degToRad(-96);
    const phi = lon + Math.PI, th = Math.PI / 2 - lat;
    const a = V(-Math.cos(phi) * Math.sin(th), Math.cos(th), Math.sin(phi) * Math.sin(th));
    earth.quaternion.setFromUnitVectors(a, V(0.04, 1, 0.1).normalize());
    this.earth = earth; S.add(earth);
    const atmo = new THREE.Mesh(new THREE.SphereGeometry(EARTH_R * 1.022, 160, 100), atmosphereMaterial());
    atmo.position.copy(EARTH_C); S.add(atmo); this.atmo = atmo;

    // light
    const sunL = new THREE.DirectionalLight(0xfff1dc, 3.4); sunL.position.copy(SUN_DIR).multiplyScalar(1000); S.add(sunL);
    S.add(new THREE.HemisphereLight(0x101828, 0x2a4f88, 1.1)); // earthshine from below
    this.flashLight = new THREE.PointLight(0xffb070, 0, 900, 1.2); S.add(this.flashLight);

    // ships
    this.warship = buildWarship(); S.add(this.warship);
    this.courier = buildCourier(); S.add(this.courier);
    this.pod = this.podSource.group.clone(true); this.pod.scale.setScalar(1.3);
    S.add(this.pod);
    const pg = glowTexture();
    this.podGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: pg, color: new THREE.Color(0.3, 1.5, 0.25), blending: THREE.AdditiveBlending, depthWrite: false }));
    this.podGlow.scale.setScalar(2.6); this.pod.add(this.podGlow);
    // entry plasma: a glowing shell that grows as the pod hits the atmosphere
    this.plasma = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
      uniforms: { uHeat: { value: 0 }, uTime: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); vP = position; gl_Position = projectionMatrix * mv; }',
      fragmentShader: `uniform float uHeat, uTime; varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main(){
          float core = pow(abs(dot(vN, vV)), 1.8);                       // soft edges, glowing middle
          float along = smoothstep(-1.0, 0.85, vP.z);                     // +z = the pod's nose; fades to the tail
          float a = atan(vP.y, vP.x);
          float streak = 0.55 + 0.45 * sin(a * 7.0 + vP.z * 5.0 + uTime * 40.0) * sin(a * 3.0 - uTime * 17.0);
          vec3 c = mix(vec3(1.0, 0.18, 0.04), vec3(1.6, 1.05, 0.6), along * along);
          gl_FragColor = vec4(c * core * along * streak * uHeat * 1.2, 1.0);
        }`,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }));
    this.plasma.scale.set(2.2, 2.2, 5); this.plasma.visible = false; S.add(this.plasma);
    this.trail = [];
    for (let i = 0; i < 26; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: pg, color: new THREE.Color(0.4, 2.4, 0.4), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      s.visible = false; S.add(s); this.trail.push(s);
    }
    this.trailPts = [];

    // weapons fx
    this.boltGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 8, 1, true);
    this.boltMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 3.2, 0.5), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    this.bolts = [];
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 16, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 9, 2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.beam.visible = false; S.add(this.beam);
    this.booms = [];
    this.boomTex = glowTexture([[0, 'rgba(255,255,240,1)'], [0.25, 'rgba(255,200,110,0.85)'], [0.55, 'rgba(255,110,30,0.35)'], [1, 'rgba(120,30,10,0)']]);
    this.sparks = this._sparks(900);
  }

  _sparks(n) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({ size: 3, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, map: glowTexture() });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; this.scene.add(pts);
    return { pts, pos, col, vel: new Float32Array(n * 3), life: new Float32Array(n), next: 0, n };
  }

  burst(at, n = 120, speed = 30, color = [4, 1.6, 0.4], size = 1) {
    const s = this.sparks;
    for (let i = 0; i < n; i++) {
      const k = s.next; s.next = (s.next + 1) % s.n;
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u), sp = speed * (0.3 + Math.random());
      s.pos.set([at.x, at.y, at.z], k * 3);
      s.vel.set([Math.cos(a) * r * sp, u * sp, Math.sin(a) * r * sp], k * 3);
      s.col.set(color, k * 3); s.life[k] = 0.6 + Math.random() * 1.2 * size;
    }
  }

  boom(at, size = 20, dur = 1.6) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.boomTex, color: new THREE.Color(4, 3, 2.2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    s.position.copy(at); this.scene.add(s);
    this.booms.push({ s, t: 0, dur, size });
    this.flashLight.position.copy(at); this.flashLight.intensity = 2500 * (size / 20);
    this.burst(at, Math.round(size * 8), size * 2.2);
  }

  /** A bolt from `from` flying along `dir` (unit) at `speed`. */
  fire(from, dir, speed = 900, len = 34) {
    const m = new THREE.Mesh(this.boltGeo, this.boltMat);
    m.position.copy(from); m.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, dir); m.scale.set(1, len, 1);
    this.scene.add(m); this.bolts.push({ m, v: dir.clone().multiplyScalar(speed), life: 2.5 });
  }

  /** Points the pod trail at its recent positions. */
  _trail(dt) {
    if (!this.trailOn) { for (const s of this.trail) s.visible = false; this.trailPts.length = 0; return; }
    this.trailPts.unshift(this.pod.position.clone());
    if (this.trailPts.length > this.trail.length * 2) this.trailPts.length = this.trail.length * 2;
    this.trail.forEach((s, i) => {
      const p = this.trailPts[i * 2]; s.visible = !!p; if (!p) return;
      s.position.copy(p); const k = 1 - i / this.trail.length;
      s.scale.setScalar((1 + this.heat * 2.2) * (0.4 + k));
      s.material.color.setRGB(0.15 + this.heat * 1.3 * k, 0.9 * k + this.heat * 0.45 * k, 0.15 * k + this.heat * 0.08);
      s.material.opacity = k * 0.8;
    });
  }

  update(dt, camera) {
    this.t += dt;
    this.earth.material.uniforms.uTime.value = this.t;
    this.stars.material.uniforms.uTime.value = this.t;
    this.stars.material.uniforms.uPR.value = Math.max(1, camera.userData.pr || 1);
    this.onUpdate?.(dt, this.t);
    for (const e of [...this.warship.userData.engines, ...this.courier.userData.engines]) e.material.opacity = 0.85 + Math.random() * 0.15;
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i]; b.m.position.addScaledVector(b.v, dt); b.life -= dt;
      b.m.visible = b.m.position.distanceToSquared(camera.position) > 900;
      if (b.life <= 0) { this.scene.remove(b.m); this.bolts.splice(i, 1); }
    }
    for (let i = this.booms.length - 1; i >= 0; i--) {
      const b = this.booms[i]; b.t += dt; const k = b.t / b.dur;
      b.s.scale.setScalar(b.size * (0.4 + Math.pow(k, 0.4) * 1.6));
      b.s.material.opacity = Math.max(0, 1 - k);
      b.s.material.color.setRGB(4 * (1 - k * 0.5), 3 * (1 - k * 0.8), 2.2 * (1 - k));
      if (k >= 1) { this.scene.remove(b.s); b.s.material.dispose(); this.booms.splice(i, 1); }
    }
    this.flashLight.intensity *= Math.exp(-dt * 5);
    const s = this.sparks;
    for (let i = 0; i < s.n; i++) {
      if (s.life[i] <= 0) continue;
      s.life[i] -= dt;
      if (s.life[i] <= 0) { s.col.fill(0, i * 3, i * 3 + 3); continue; }
      for (let k = 0; k < 3; k++) s.pos[i * 3 + k] += s.vel[i * 3 + k] * dt;
      const f = Math.exp(-dt * 1.4); for (let k = 0; k < 3; k++) { s.vel[i * 3 + k] *= f; s.col[i * 3 + k] *= Math.exp(-dt * 1.2); }
    }
    s.pts.geometry.attributes.position.needsUpdate = true; s.pts.geometry.attributes.color.needsUpdate = true;
    this.plasma.material.uniforms.uTime.value = this.t;
    this._trail(dt);
  }

  dispose() {
    this.scene.traverse((o) => { o.geometry?.dispose?.(); if (o.material && o.material !== this.podSource.mat) { o.material.map?.dispose?.(); o.material.dispose?.(); } });
  }
}
