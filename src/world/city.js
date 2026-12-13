// Chapter 3's Washington: a downtown avenue built from the uploaded building set, with an M-Mart, a burning brick
// apartment block and the Museum of Natural History (classical portico out front, the scanned Hintze Hall inside).
// It lives far from the forest (z = CITY_Z) in the same scene; enter() hides the forest and swaps the ground height.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeByMaterial } from './lod.js';

export const CITY_Z = 3000;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const ROAD = 8, WALK = 12.5;            // road half-width, outer edge of the sidewalks
export const MUSEUM_IN = V(0, 0, CITY_Z + 900); // the interior hall sits well away from the street

/** Canvas texture with big painted lettering (shop and museum signs). */
function signTex(text, { w = 1024, h = 192, bg = '#b31b1b', fg = '#fff', font = 'bold 120px Georgia, serif', border = null } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, w, h);
  if (border) { x.strokeStyle = border; x.lineWidth = 10; x.strokeRect(8, 8, w - 16, h - 16); }
  x.fillStyle = fg; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export class City {
  constructor(g) {
    this.g = g; this.group = new THREE.Group(); this.group.name = 'city';
    this.colliders = []; this.blockers = []; this.fires = [];
    this.spots = {};
  }

  async build() {
    const { assets } = this.g;
    const [gl, asp, pav, mar] = await Promise.all([
      new GLTFLoader(assets.manager).loadAsync('./assets/city/downtown.glb'),
      assets.pbrFull('asphalt'), assets.pbrFull('pavement'), assets.pbrFull('marble'),
    ]);
    const G = this.group; G.position.set(0, 0, CITY_Z);
    this._ground(asp, pav);
    this._buildings(gl.scene);
    this._museumFront(mar);
    this._props();
    this._interior(mar, pav);
    G.traverse((o) => { if (o.isMesh) { o.receiveShadow = true; } });
    G.visible = false; this.g.scene.add(G);
    G.updateMatrixWorld(true);
    return this;
  }

  // ------------------------------------------------------------------ ground: asphalt road, raised sidewalks, plaza
  _ground(asp, pav) {
    const mat = (t, rx, ry, tint) => {
      const m = new THREE.MeshStandardMaterial({ map: t.d.clone(), normalMap: t.n.clone(), roughnessMap: t.arm.clone(), roughness: 1, color: tint || 0xffffff });
      for (const k of ['map', 'normalMap', 'roughnessMap']) { m[k].wrapS = m[k].wrapT = THREE.RepeatWrapping; m[k].repeat.set(rx, ry); m[k].needsUpdate = true; }
      return m;
    };
    const L = 340;
    const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD * 2, L), mat(asp, 4, 85, 0xb8b8b8));
    road.rotation.x = -Math.PI / 2; road.position.set(0, 0, 0); this.group.add(road);
    // painted lane lines: double yellow centre, dashed white lanes
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xd8b23a, transparent: true, opacity: 0.85, depthWrite: false });
    for (const x of [-0.12, 0.12]) { const l = new THREE.Mesh(new THREE.PlaneGeometry(0.12, L), lineMat); l.rotation.x = -Math.PI / 2; l.position.set(x, 0.012, 0); this.group.add(l); }
    const dash = new THREE.MeshBasicMaterial({ color: 0xe8e8e0, transparent: true, opacity: 0.8, depthWrite: false });
    const dg = new THREE.PlaneGeometry(0.14, 3);
    for (const x of [-4, 4]) for (let z = -L / 2; z < L / 2; z += 9) { const d = new THREE.Mesh(dg, dash); d.rotation.x = -Math.PI / 2; d.position.set(x, 0.012, z); this.group.add(d); }
    // sidewalks with a curb
    const sw = mat(pav, 2, 60, 0xd0ccc4);
    for (const s of [-1, 1]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(WALK - ROAD, 0.15, L), sw);
      b.position.set(s * (ROAD + WALK) / 2, 0.075, 0); this.group.add(b);
    }
    // the ground beyond (under the buildings) and the museum plaza at the north end
    const far = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), mat(pav, 60, 60, 0x9a968e));
    far.rotation.x = -Math.PI / 2; far.position.y = -0.02; this.group.add(far);
    const plaza = new THREE.Mesh(new THREE.BoxGeometry(70, 0.15, 30), mat(pav, 10, 4, 0xe0dcd2));
    plaza.position.set(0, 0.075, 160); this.group.add(plaza);
    this.plazaZ = [145, 175];
  }

  // ------------------------------------------------------------------ buildings from the uploaded downtown set
  _buildings(src) {
    src.updateMatrixWorld(true);
    // group the meshes into buildings by name, then merge pieces whose boxes overlap (e.g. a "_B" upper section)
    const groups = new Map();
    src.traverse((m) => {
      if (!m.isMesh) return;
      const k = (m.name.match(/^Downtown_[A-Za-z]+_\d+(_B)?/) || ['?'])[0];
      if (!groups.has(k)) groups.set(k, { meshes: [], box: new THREE.Box3() });
      const e = groups.get(k); e.meshes.push(m); e.box.expandByObject(m);
    });
    for (const [k, e] of [...groups]) {
      if (!k.endsWith('_B')) continue;
      const base = groups.get(k.slice(0, -2));
      if (base && base.box.intersectsBox(e.box)) { base.meshes.push(...e.meshes); base.box.union(e.box); groups.delete(k); }
    }
    this.bld = groups;
    // [key, side (+1 east / -1 west), z of its near-south corner, optional label]
    const east = ['Downtown_ModernOffice_4', 'Downtown_BrownstoneOffice_2', 'Downtown_Residential_2', 'Downtown_ClassicOffice_1', 'Downtown_ModernOffice_5', 'Downtown_Residential_4', 'Downtown_ModernOffice_3', 'Downtown_ModernOffice_1', 'Downtown_Residential_3'];
    const west = ['Downtown_ModernOffice_5_B', 'Downtown_Mall_1', 'Downtown_Residential_3', 'Downtown_BrownstoneOffice_1', 'Downtown_ArtDeco_1', 'Downtown_Brutal_1', 'Downtown_PublicBuilding_1', 'Downtown_ModernOffice_2', 'Downtown_ModernOffice_1_B'];
    this.placed = {};
    for (const [list, side] of [[east, 1], [west, -1]]) {
      let z = -165;
      for (const k of list) {
        if (z > 140) break;
        const p = this._place(k, side, z);
        if (p) { this.placed[k] ||= p; z = p.z1 + 3; }
      }
    }
    // a skyline closing off the south end of the avenue
    this._place('Downtown_Flatiron_1', 0, -205, { rot: 0 });
  }

  /** Put building `key` on `side` of the avenue starting at z0, front to the street. Returns its world box. */
  _place(key, side, z0, { rot } = {}) {
    const e = this.bld.get(key); if (!e) return null;
    const b = e.box, c = b.getCenter(V(0, 0, 0)), sz = b.getSize(V(0, 0, 0));
    const grp = new THREE.Group();
    for (const m of e.meshes) {
      const o = new THREE.Mesh(m.geometry, m.material);
      o.matrix.copy(m.matrixWorld); o.matrix.premultiply(new THREE.Matrix4().makeTranslation(-c.x, -b.min.y, -c.z));
      o.matrix.decompose(o.position, o.quaternion, o.scale); o.castShadow = true; grp.add(o);
    }
    // side +1 (east) faces -X: rotate -90°; west faces +X: +90°. Along the street the width is the local X size.
    const r = rot ?? (side > 0 ? -Math.PI / 2 : Math.PI / 2);
    grp.rotation.y = r;
    const along = side ? sz.x : sz.z, depth = side ? sz.z : sz.x;
    const x = side ? side * (WALK + 0.6 + depth / 2) : 0, z = side ? z0 + along / 2 : z0 - depth / 2;
    grp.position.set(x, 0, z);
    this.group.add(grp);
    const hx = (side ? depth : sz.x) / 2, hz = (side ? along : depth) / 2;
    const col = { x, z: z + CITY_Z, ux: 1, uz: 0, hx, hz, top: sz.y };
    this.colliders.push(col); this.blockers.push({ ...col, h: sz.y });
    return { grp, x, z, hx, hz, h: sz.y, z1: z + hz, front: x - side * hx };
  }

  // ------------------------------------------------------------------ museum: steps, columns, pediment, dome
  _museumFront(mar) {
    const stone = new THREE.MeshStandardMaterial({ map: mar.d, normalMap: mar.n, roughness: 0.75, color: 0xe9e2d4 });
    stone.map.repeat.set(2, 2);
    const g = new THREE.Group(); g.position.set(0, 0, 182); this.group.add(g);
    const box = (w, h, d, x, y, z, m = stone) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
    // main block: rusticated base, tall windows between pilasters, a heavy cornice
    const wall = stone.clone(); wall.map = mar.d.clone(); wall.map.wrapS = wall.map.wrapT = THREE.RepeatWrapping; wall.map.repeat.set(8, 3); wall.map.needsUpdate = true;
    box(80, 22, 40, 0, 11, 22, wall);
    box(81, 4, 41, 0, 2, 22);                  // base course
    box(82, 1.2, 42, 0, 22.6, 22);             // cornice
    box(80.6, 0.6, 40.6, 0, 8.2, 22);          // string course
    const win = new THREE.MeshStandardMaterial({ color: 0x1d2228, roughness: 0.25, metalness: 0.4 });
    for (const sx of [-1, 1]) for (let i = 0; i < 5; i++) {
      const x = sx * (21 + i * 4);
      box(2, 5, 0.3, x, 13.5, 1.95, win); box(2, 2.8, 0.3, x, 5.2, 1.95, win);
      box(0.8, 18, 0.8, x + 2, 13, 1.8);       // pilaster
    }
    // broad steps up to the portico
    for (let i = 0; i < 8; i++) box(34 - i * 0.2, 0.25 * (i + 1), 1, 0, 0.125 * (i + 1), -8.5 + i * 0.5);
    const stepTop = 2.0;
    box(34, stepTop, 8, 0, stepTop / 2, -2.5);
    // eight fluted-looking columns (many-sided cylinders) with bases and capitals
    const colGeo = new THREE.CylinderGeometry(0.85, 0.95, 13, 20);
    for (let i = 0; i < 8; i++) {
      const x = -14 + i * 4;
      const c = new THREE.Mesh(colGeo, stone); c.position.set(x, stepTop + 6.5, -5); c.castShadow = true; g.add(c);
      box(2.3, 0.5, 2.3, x, stepTop + 0.25, -5); box(2.3, 0.6, 2.3, x, stepTop + 13.2, -5);
    }
    box(34, 1.6, 4, 0, stepTop + 14.3, -4); // entablature
    // pediment
    const tri = new THREE.Shape(); tri.moveTo(-17.5, 0); tri.lineTo(17.5, 0); tri.lineTo(0, 5.5); tri.closePath();
    const ped = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 4, bevelEnabled: false }), stone);
    ped.position.set(0, stepTop + 15.1, -6); ped.castShadow = true; g.add(ped);
    // the rotunda dome behind
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 8, 40), stone); drum.position.set(0, 26, 22); g.add(drum);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(11, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x7d8f88, roughness: 0.55, metalness: 0.3 }));
    dome.position.set(0, 30, 22); g.add(dome);
    // name over the door
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(26, 1.3), new THREE.MeshStandardMaterial({ map: signTex('NATIONAL MUSEUM OF NATURAL HISTORY', { w: 2048, h: 102, bg: '#ddd5c4', fg: '#4a4236', font: 'bold 72px Georgia, serif' }), roughness: 0.8 }));
    sign.position.set(0, stepTop + 14.3, -6.05); sign.rotation.y = Math.PI; g.add(sign);
    // dark doorway
    const door = new THREE.Mesh(new THREE.PlaneGeometry(5, 7), new THREE.MeshBasicMaterial({ color: 0x14110e }));
    door.position.set(0, stepTop + 3.5, 1.95); door.rotation.y = Math.PI; g.add(door);
    // stepped ground for the walk up
    this.museum = { z0: 182 - 9, z1: 182 + 2, stepTop, door: V(0, stepTop, CITY_Z + 182 + 1.2) };
    // colliders: the block and the columns (with gaps between them to walk through)
    const add = (x, z, hx, hz, top) => this.colliders.push({ x, z: z + CITY_Z, ux: 1, uz: 0, hx, hz, top });
    add(0, 182 + 22, 40, 20, 40);
    for (let i = 0; i < 8; i++) this.colliders.push({ x: -14 + i * 4, z: CITY_Z + 182 - 5, r: 0.95, top: 30 });
    this.blockers.push({ x: 0, z: CITY_Z + 182 + 22, ux: 1, uz: 0, hx: 40, hz: 20, h: 40 });
  }

  // ------------------------------------------------------------------ street furniture
  _props() {
    const metal = new THREE.MeshStandardMaterial({ color: 0x2a2e2c, roughness: 0.5, metalness: 0.6 });
    const glow = new THREE.MeshStandardMaterial({ color: 0xfff1d0, emissive: 0xffe2a8, emissiveIntensity: 0.6 });
    const pole = new THREE.CylinderGeometry(0.09, 0.12, 6.5, 8), arm = new THREE.BoxGeometry(1.6, 0.08, 0.08), lamp = new THREE.BoxGeometry(0.6, 0.18, 0.3);
    const lamps = new THREE.Group();
    for (const s of [-1, 1]) for (let z = -150; z <= 140; z += 22) {
      const x = s * (ROAD + 0.7);
      const p = new THREE.Mesh(pole, metal); p.position.set(x, 3.25, z); lamps.add(p);
      const a = new THREE.Mesh(arm, metal); a.position.set(x - s * 0.8, 6.4, z); lamps.add(a);
      const l = new THREE.Mesh(lamp, glow); l.position.set(x - s * 1.5, 6.3, z); lamps.add(l);
      this.colliders.push({ x, z: z + CITY_Z, r: 0.15, top: 6.5 });
    }
    lamps.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.group.add(mergeByMaterial(lamps));
    // fire hydrants
    const red = new THREE.MeshStandardMaterial({ color: 0xa8231c, roughness: 0.5 });
    for (const [x, z] of [[9.2, -40], [-9.2, 20], [9.2, 75]]) {
      const h = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.75, 10), red); h.position.set(x, 0.52, z); h.castShadow = true; this.group.add(h);
      const t = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), red); t.position.set(x, 0.9, z); this.group.add(t);
      this.colliders.push({ x, z: z + CITY_Z, r: 0.25, top: 0.9 });
    }
    // M-Mart sign over the mall's front
    const mall = this.placed?.Downtown_Mall_1;
    if (mall) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.6), new THREE.MeshStandardMaterial({ map: signTex('M-MART', { bg: '#c21f1f', fg: '#fff7e0', font: 'bold 140px Arial Black, Arial, sans-serif', border: '#fff7e0' }), emissive: 0x551010, roughness: 0.6 }));
      s.position.set(mall.front + 0.12, 7.5, mall.z); s.rotation.y = Math.PI / 2; this.group.add(s);
      this.spots.mmart = V(mall.front + 4, 0.15, mall.z + CITY_Z);
    }
    const apt = this.placed?.Downtown_BrownstoneOffice_2;
    if (apt) this.spots.fire = { front: apt.front, z: apt.z + CITY_Z, hz: apt.hz, h: apt.h };
  }

  // ------------------------------------------------------------------ the museum's great hall (built, placed far off)
  // A two-storey Romanesque hall: marble floor with inlaid borders, arcades of columns and round arches carrying
  // a gallery, a grand staircase up to the back landing, and a glass-and-iron vaulted skylight.
  _interior(mar, pav) {
    const O = MUSEUM_IN, g = new THREE.Group(); g.position.set(O.x, 0, O.z - CITY_Z); this.group.add(g);
    const W = 12, Z0 = -33, Z1 = 18, GAL = 6.5, TOP = 14;   // half-width, back/front wall, gallery floor, cornice
    const tex = (t, rx, ry) => { const c = t.clone(); c.wrapS = c.wrapT = THREE.RepeatWrapping; c.repeat.set(rx, ry); c.needsUpdate = true; return c; };
    const stone = (rx, ry, color, rough = 0.7) => new THREE.MeshStandardMaterial({ map: tex(mar.d, rx, ry), normalMap: tex(mar.n, rx, ry), color, roughness: rough });
    const wallM = stone(6, 3, 0xcdb48e, 0.85), colM = stone(1, 3, 0xb99a72, 0.6), trimM = stone(4, 1, 0x9c7f5c, 0.7), darkM = stone(2, 2, 0x6f5a44, 0.6);
    const add = (geo, m, x, y, z, ry = 0, cast = true) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = cast; o.receiveShadow = true; g.add(o); return o; };
    const box = (w, h, d, m, x, y, z) => add(new THREE.BoxGeometry(w, h, d), m, x, y, z);
    // floor: polished marble tiles with a darker inlaid grid
    const fc = document.createElement('canvas'); fc.width = fc.height = 512; const fx = fc.getContext('2d');
    fx.fillStyle = '#e9e2d3'; fx.fillRect(0, 0, 512, 512);
    fx.fillStyle = '#8a6e52'; fx.fillRect(0, 0, 512, 14); fx.fillRect(0, 0, 14, 512);
    fx.fillStyle = '#b79c78'; fx.beginPath(); fx.moveTo(256, 120); fx.lineTo(392, 256); fx.lineTo(256, 392); fx.lineTo(120, 256); fx.fill();
    const inlay = new THREE.CanvasTexture(fc); inlay.colorSpace = THREE.SRGBColorSpace; inlay.wrapS = inlay.wrapT = THREE.RepeatWrapping; inlay.repeat.set(W * 2 / 3, (Z1 - Z0) / 3); inlay.anisotropy = 8;
    const floorM = new THREE.MeshStandardMaterial({ map: inlay, normalMap: tex(mar.n, 8, 16), roughness: 0.22, metalness: 0.0 });
    const floor = add(new THREE.PlaneGeometry(W * 2, Z1 - Z0), floorM, 0, 0, (Z0 + Z1) / 2, 0, false); floor.rotation.x = -Math.PI / 2;
    // outer walls, with tall blind arches and windows
    box(0.8, TOP + 1, Z1 - Z0, wallM, -W - 0.4, (TOP + 1) / 2, (Z0 + Z1) / 2);
    box(0.8, TOP + 1, Z1 - Z0, wallM, W + 0.4, (TOP + 1) / 2, (Z0 + Z1) / 2);
    box(W * 2 + 1.6, TOP + 1, 0.8, wallM, 0, (TOP + 1) / 2, Z0 - 0.4);
    box(W * 2 + 1.6, TOP + 1, 0.8, wallM, 0, (TOP + 1) / 2, Z1 + 0.4);
    const glow = new THREE.MeshStandardMaterial({ color: 0xbfd0e0, emissive: 0x9fb4c8, emissiveIntensity: 0.55, roughness: 0.2 });
    const archShape = (w, h, r) => { const sh = new THREE.Shape(); sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(w / 2, h - w / 2); sh.absarc(0, h - w / 2, w / 2, 0, Math.PI, false); sh.closePath(); return sh; };
    const winGeo = new THREE.ShapeGeometry(archShape(1.6, 4.2));
    for (const sx of [-1, 1]) for (let z = Z0 + 4; z < Z1 - 2; z += 5) {
      const w = add(winGeo, glow, sx * (W - 0.02), GAL + 1.6, z, sx > 0 ? -Math.PI / 2 : Math.PI / 2, false);
    }
    // the great arched window over the staircase
    add(new THREE.ShapeGeometry(archShape(7, 9)), glow, 0, GAL + 0.8, Z0 + 0.02, 0, false);
    // doors at the entrance
    const wood = new THREE.MeshStandardMaterial({ color: 0x4a2e1c, roughness: 0.55 });
    add(new THREE.ShapeGeometry(archShape(4.4, 6.5)), wood, 0, 0, Z1 - 0.02, Math.PI, false);
    box(5.4, 0.5, 0.5, trimM, 0, 6.6, Z1 - 0.2);
    // arcades: columns (base, shaft, capital), round arches, the gallery, its balustrade, upper columns
    const bay = 5, zs = []; for (let z = Z0 + 5.5; z <= Z1 - 3; z += bay) zs.push(z);
    const shaft = new THREE.CylinderGeometry(0.42, 0.46, GAL - 2.5 - 0.9, 20), base = new THREE.BoxGeometry(1.25, 0.5, 1.25), cap = new THREE.CylinderGeometry(0.72, 0.46, 0.5, 4, 1);
    const ushaft = new THREE.CylinderGeometry(0.3, 0.32, 4.6, 16);
    const spandrel = new THREE.ExtrudeGeometry((() => { const sh = new THREE.Shape(); const hw = bay / 2, r = bay / 2 - 0.55; sh.moveTo(-hw, 0); sh.lineTo(-r, 0); sh.absarc(0, 0, r, Math.PI, 0, true); sh.lineTo(hw, 0); sh.lineTo(hw, 2.5); sh.lineTo(-hw, 2.5); sh.closePath(); return sh; })(), { depth: 0.9, bevelEnabled: false });
    spandrel.translate(0, 0, -0.45);
    const uspan = new THREE.ExtrudeGeometry((() => { const sh = new THREE.Shape(); const hw = bay / 4, r = bay / 4 - 0.38; sh.moveTo(-hw, 0); sh.lineTo(-r, 0); sh.absarc(0, 0, r, Math.PI, 0, true); sh.lineTo(hw, 0); sh.lineTo(hw, 1.9); sh.lineTo(-hw, 1.9); sh.closePath(); return sh; })(), { depth: 0.6, bevelEnabled: false });
    uspan.translate(0, 0, -0.3);
    const AX = 8.5, spring = GAL - 2.5;
    for (const sx of [-1, 1]) {
      for (const z of zs) {
        box(1.25, 0.5, 1.25, darkM, sx * AX, 0.25, z);
        add(shaft, colM, sx * AX, 0.5 + (spring - 0.9) / 2, z);
        add(cap, trimM, sx * AX, spring - 0.15, z, Math.PI / 4);
        this.colliders.push({ x: O.x + sx * AX, z: O.z + z, r: 0.62, top: 20 });
      }
      for (let i = 0; i < zs.length - 1; i++) {
        const z = (zs[i] + zs[i + 1]) / 2;
        add(spandrel, wallM, sx * AX, spring, z, Math.PI / 2);
      }
      // gallery slab, its moulded edge, the balustrade
      box(W - AX + 0.6, 0.45, Z1 - Z0, trimM, sx * (AX + W) / 2, GAL - 0.22, (Z0 + Z1) / 2);
      box(0.5, 0.25, Z1 - Z0, darkM, sx * (AX - 0.3), GAL - 0.1, (Z0 + Z1) / 2);
      box(0.22, 0.14, Z1 - Z0, trimM, sx * (AX - 0.3), GAL + 1.0, (Z0 + Z1) / 2);
      const bal = new THREE.CylinderGeometry(0.06, 0.08, 0.9, 6);
      const balusters = new THREE.InstancedMesh(bal, trimM, Math.floor((Z1 - Z0) / 0.35));
      const mtx = new THREE.Matrix4();
      for (let i = 0; i < balusters.count; i++) { mtx.makeTranslation(sx * (AX - 0.3), GAL + 0.5, Z0 + 0.2 + i * 0.35); balusters.setMatrixAt(i, mtx); }
      balusters.castShadow = true; g.add(balusters);
      // upper arcade: twice as many slimmer columns and arches up to the cornice
      for (let z = zs[0]; z <= zs[zs.length - 1] + 0.01; z += bay / 2) add(ushaft, colM, sx * AX, GAL + 0.3 + 2.3, z);
      for (let z = zs[0] + bay / 4; z < zs[zs.length - 1]; z += bay / 2) add(uspan, wallM, sx * AX, GAL + 4.9, z, Math.PI / 2);
      box(1.4, 0.7, Z1 - Z0, trimM, sx * AX, TOP - 0.4, (Z0 + Z1) / 2); // cornice
      // the ceiling over the gallery
      box(W - AX + 0.8, 0.3, Z1 - Z0, wallM, sx * (AX + W) / 2, TOP - 0.1, (Z0 + Z1) / 2);
      this.colliders.push({ x: O.x + sx * (W + 1), z: O.z + (Z0 + Z1) / 2, ux: 1, uz: 0, hx: 1.2, hz: (Z1 - Z0) / 2, top: 30 });
    }
    // vaulted skylight: iron ribs and glass, the glass lets the sun through
    const ribM = new THREE.MeshStandardMaterial({ color: 0x3b3a36, roughness: 0.5, metalness: 0.6 });
    const glassM = new THREE.MeshStandardMaterial({ color: 0xd8e6f0, emissive: 0x8fa7bd, emissiveIntensity: 0.35, transparent: true, opacity: 0.45, roughness: 0.1, side: THREE.DoubleSide, depthWrite: false });
    const vault = add(new THREE.CylinderGeometry(AX, AX, Z1 - Z0, 28, 1, true, -Math.PI / 2, Math.PI), glassM, 0, TOP, (Z0 + Z1) / 2, 0, false);
    vault.rotation.x = Math.PI / 2; vault.rotation.z = Math.PI / 2; vault.renderOrder = 2;
    const rib = new THREE.TorusGeometry(AX - 0.05, 0.12, 6, 32, Math.PI);
    for (let z = Z0 + 1; z <= Z1 - 1; z += 2.5) add(rib, ribM, 0, TOP, z);
    for (let a = 0.35; a < Math.PI; a += 0.5) { const purlin = add(new THREE.BoxGeometry(0.12, 0.12, Z1 - Z0), ribM, Math.cos(a) * (AX - 0.05), TOP + Math.sin(a) * (AX - 0.05), (Z0 + Z1) / 2); }
    // end gables above the cornice
    for (const z of [Z0 - 0.4, Z1 + 0.4]) { const gab = add(new THREE.CylinderGeometry(W + 1, W + 1, 0.8, 32, 1, false, -Math.PI / 2, Math.PI), wallM, 0, TOP, z); gab.rotation.x = Math.PI / 2; }
    // grand staircase up to the back landing
    const steps = 26, rise = GAL / steps, run = 0.31, sz0 = -22;
    for (let i = 0; i < steps; i++) box(8, rise * (i + 1), run + 0.02, i % 2 ? wallM : colM, 0, rise * (i + 1) / 2, sz0 - run * (i + 0.5));
    const sEnd = sz0 - run * steps;
    box(W * 2, GAL, sEnd - Z0, wallM, 0, GAL / 2, (sEnd + Z0) / 2); // landing
    for (const sx of [-1, 1]) {
      // stringer walls with a sloped handrail
      const len = Math.hypot(run * steps, GAL);
      const rail = box(0.3, 0.25, len, trimM, sx * 4.15, GAL / 2 + 0.95, sz0 - run * steps / 2); rail.rotation.x = Math.atan2(GAL, run * steps);
      box(0.4, GAL, run * steps, wallM, sx * 4.2, GAL / 2, sz0 - run * steps / 2);
      add(new THREE.CylinderGeometry(0.25, 0.3, 1.3, 12), colM, sx * 4.2, 0.65, sz0 + 0.2); // newel posts
      add(new THREE.SphereGeometry(0.28, 12, 8), trimM, sx * 4.2, 1.45, sz0 + 0.2);
      // under the gallery beside the stairs: solid
      this.colliders.push({ x: O.x + sx * 6.4, z: O.z + (sz0 + Z0) / 2, ux: 1, uz: 0, hx: 2.2, hz: (sz0 - Z0) / 2, top: GAL });
    }
    this.colliders.push({ x: O.x, z: O.z + Z1 + 0.6, ux: 1, uz: 0, hx: W, hz: 0.8, top: 30 }, { x: O.x, z: O.z + Z0 - 0.6, ux: 1, uz: 0, hx: W, hz: 0.8, top: 30 });
    // exhibits: glass cases on plinths along the arcades, and the Verities banner over the landing
    const caseM = new THREE.MeshStandardMaterial({ color: 0xcfe0e8, transparent: true, opacity: 0.25, roughness: 0.05, depthWrite: false });
    const boneM = new THREE.MeshStandardMaterial({ color: 0xd9cdb0, roughness: 0.8 });
    for (const [x, z] of [[-6.2, -12], [6.2, -6], [-6.2, 3], [6.2, 9]]) {
      box(1.6, 0.9, 1.0, darkM, x, 0.45, z);
      add(new THREE.BoxGeometry(1.5, 0.9, 0.9), caseM, x, 1.35, z, 0, false);
      const skull = add(new THREE.SphereGeometry(0.22, 12, 8), boneM, x, 1.12, z); skull.scale.set(1.4, 0.8, 0.9);
      this.colliders.push({ x: O.x + x, z: O.z + z, ux: 1, uz: 0, hx: 0.85, hz: 0.55, top: 1.8 });
    }
    const bc = document.createElement('canvas'); bc.width = 512; bc.height = 1024; const bx = bc.getContext('2d');
    const grad = bx.createLinearGradient(0, 0, 0, 1024); grad.addColorStop(0, '#5a1414'); grad.addColorStop(1, '#2e0808'); bx.fillStyle = grad; bx.fillRect(0, 0, 512, 1024);
    bx.strokeStyle = '#d9b45a'; bx.lineWidth = 12; bx.strokeRect(24, 24, 464, 976);
    bx.fillStyle = '#e9c873'; bx.textAlign = 'center'; bx.font = 'bold 92px Georgia, serif'; bx.fillText('THE', 256, 330); bx.fillText('VERITIES', 256, 450);
    bx.font = 'italic 44px Georgia, serif'; bx.fillText('Excellence', 256, 600); bx.fillText('in Science', 256, 660);
    const bt = new THREE.CanvasTexture(bc); bt.colorSpace = THREE.SRGBColorSpace;
    for (const sx of [-1, 1]) add(new THREE.PlaneGeometry(2.4, 4.8), new THREE.MeshStandardMaterial({ map: bt, roughness: 0.9, side: THREE.DoubleSide }), sx * 5.5, GAL + 4.3, Z0 + 0.3, 0, false);
    // warm lamps along the galleries (no shadows: cheap)
    for (const [x, z] of [[-6, -18], [6, -18], [-6, 6], [6, 6]]) {
      const L = new THREE.PointLight(0xffc88a, 18, 22, 1.6); L.position.set(x, GAL - 0.8, z); g.add(L);
      add(new THREE.SphereGeometry(0.25, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.7, 1.1) }), x, GAL - 0.8, z, 0, false);
    }
    this.hallLights = g.children.filter((o) => o.isLight);
    // stairs climb; the landing is 6.5 m up
    this.floorAt = (x, z) => {
      const lx = x - O.x, lz = z - O.z;
      if (Math.abs(lx) < 4 && lz < sz0 && lz > sEnd) return Math.min(GAL, Math.ceil((sz0 - lz) / run) * rise);
      if (lz <= sEnd && Math.abs(lx) < W) return GAL;
      return 0;
    };
    this.nave = { x0: O.x - 7.5, x1: O.x + 7.5, z0: O.z + sz0 + 1, z1: O.z + Z1 - 2 };
    this.hall = { grp: g };
  }

  /** Ground height in world coordinates (sidewalks, plaza, museum steps); null outside the city. */
  heightAt(x, z) {
    const lz = z - CITY_Z;
    if (lz < -300 || lz > 1200) return null;
    if (lz > 600) return this.floorAt ? this.floorAt(x, z) : 0;
    const m = this.museum;
    if (m && Math.abs(x) < 17 && lz > m.z0 && lz < m.z1) return Math.min(m.stepTop, Math.max(0.15, ((lz - m.z0) / 4.2) * m.stepTop));
    if (lz > this.plazaZ[0] - 1 && lz < this.plazaZ[1] + 10 && Math.abs(x) < 35) return 0.15;
    return Math.abs(x) > ROAD ? 0.15 : 0;
  }

  /** Show the city, hide the forest, swap ground height, colliders, camera blockers and lighting to day. */
  enter() {
    const { world, scene, rig } = this.g;
    if (this.active) return; this.active = true;
    this.hidden = [];
    const keep = new Set([this.group, world.sky.mesh, this.g.camera]);
    for (const c of Object.values(this.g.player.forms)) keep.add(c.root);
    for (const o of scene.children) {
      if (keep.has(o) || o.isLight || !o.visible) continue;
      if (world.forestSet && !world.forestSet.has(o)) continue; // characters, particles, effects added later
      o.visible = false; this.hidden.push(o);
    }
    this.group.visible = true;
    const t = world.terrain;
    this._h = t.heightAt; this._s = t.splatAt;
    t.heightAt = (x, z) => this.heightAt(x, z) ?? this._h.call(t, x, z);
    t.splatAt = (x, z) => ({ dirt: 1, leaves: 0, burn: 0 });
    world.colliders.push(...this.colliders);
    this._blk = rig.blockers; rig.blockers = this.blockers;
    world.noValley = true;
    world.setDay(1);
    world.fog.density = 0.0045; world.fog.color.set(0xb9c7d2);
    world.fireLight.intensity = 0; world.porchLight.intensity = 0; world.lanternLight.intensity = 0;
    for (const f of world.fires) f.intensity = 0; // the campfire and the forest fires go out (the city adds its own)
  }
}

/** Load (once) and return the city. */
export async function loadCity(g) {
  if (!g._cityP) g._cityP = new City(g).build();
  return g._cityP;
}
