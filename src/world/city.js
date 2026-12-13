// Chapter 3's Washington: a downtown avenue built from the uploaded building set, with an M-Mart, a burning brick
// apartment block and the Museum of Natural History (classical portico out front, the scanned Hintze Hall inside).
// It lives far from the forest (z = CITY_Z) in the same scene; enter() hides the forest and swaps the ground height.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeByMaterial } from './lod.js';
import { dressCity } from './citydress.js';
import { Traffic } from './citytraffic.js';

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
    await dressCity(this);
    try { this.traffic = await new Traffic(this).load(); } catch (e) { console.warn('traffic', e); }
    this._interior(mar, pav);
    try { // the landing's bust (marble, Poly Haven), scaled up to statue size
      const bust = (await this.g.assets.model('marble_bust_01')).clone(); const b = this.bustSpot;
      bust.scale.setScalar(2.6); bust.position.set(MUSEUM_IN.x + b.x, b.y + 0.25, MUSEUM_IN.z - CITY_Z + b.z); // faces down the hall (+z)
      this.group.add(bust);
    } catch (e) { console.warn('bust', e); }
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
    road.rotation.x = -Math.PI / 2; road.position.set(0, 0, 0); this.group.add(road); this.roadMat = road.material;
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
    this._skyline();
  }

  /** The city beyond the avenue: blocks of buildings behind the facades and along the cross streets, then a
   *  hazy ring of towers, so no view ever ends at an empty horizon. Merged by material: a few draw calls. */
  _skyline() {
    const keys = [...this.bld.keys()].filter((k) => k !== '?' && !/Mall|Flatiron/.test(k));
    const sky = new THREE.Group();
    let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const blocked = (x, z, h) => {
      const hit = (x0, x1, z0, z1) => x + h > x0 && x - h < x1 && z + h > z0 && z - h < z1;
      return hit(-56, 56, -172, 136)            // the avenue and its own buildings
        || hit(8, 400, 128, 151)                // north cross street (east)
        || hit(-400, 400, -190, -167)           // south cross street
        || hit(-48, 48, 136, 260)               // museum plaza and museum
        || hit(-26, 26, -245, -190);            // the Flatiron
    };
    for (let x = -170; x <= 170; x += 34) for (let z = -290; z <= 290; z += 34) {
      const cx = x + (rnd() - 0.5) * 6, cz = z + (rnd() - 0.5) * 6;
      if (blocked(cx, cz, 15)) continue;
      const e = this.bld.get(keys[(rnd() * keys.length) | 0]);
      const b = e.box, c = b.getCenter(V(0, 0, 0)), sz = b.getSize(V(0, 0, 0));
      const k = Math.min(1, 29 / Math.max(sz.x, sz.z)), ky = k * (0.9 + rnd() * 0.7);
      const grp = new THREE.Group();
      for (const m of e.meshes) {
        const o = new THREE.Mesh(m.geometry, m.material);
        o.matrix.copy(m.matrixWorld); o.matrix.premultiply(new THREE.Matrix4().makeTranslation(-c.x, -b.min.y, -c.z));
        o.matrix.decompose(o.position, o.quaternion, o.scale); grp.add(o);
      }
      grp.scale.set(k, ky, k); grp.rotation.y = ((rnd() * 4) | 0) * Math.PI / 2; grp.position.set(cx, 0, cz);
      sky.add(grp);
    }
    // far ring: plain towers lost in the haze, closing every horizon
    const towerM = new THREE.MeshStandardMaterial({ color: 0x8d97a3, roughness: 0.9 });
    const tg = new THREE.BoxGeometry(1, 1, 1); tg.translate(0, 0.5, 0);
    for (let i = 0; i < 90; i++) {
      const a = (i / 90) * Math.PI * 2 + rnd() * 0.05, r = 330 + rnd() * 160;
      const t = new THREE.Mesh(tg, towerM); t.scale.set(18 + rnd() * 30, 35 + rnd() * 110, 18 + rnd() * 30);
      t.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); t.rotation.y = rnd() * Math.PI; sky.add(t);
    }
    sky.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
    this.group.add(mergeByMaterial(sky));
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
    // Victorian terracotta: buff blocks with bands of slate blue-grey, fine mortar joints (repeats every 2 m)
    const tc = document.createElement('canvas'); tc.width = tc.height = 512; const tx = tc.getContext('2d');
    const rows = [['#c9a77c', 92], ['#c4a175', 92], ['#8d949a', 40], ['#c8a679', 92], ['#c1a073', 92], ['#ccab80', 104]];
    let ry = 0;
    rows.forEach(([c, h], i) => {
      tx.fillStyle = c; tx.fillRect(0, ry, 512, h);
      for (let k = 0; k < 400; k++) { tx.fillStyle = `rgba(${Math.random() < 0.5 ? '255,240,220' : '60,40,25'},${Math.random() * 0.05})`; tx.fillRect(Math.random() * 512, ry + Math.random() * h, 3 + Math.random() * 10, 2 + Math.random() * 4); }
      tx.fillStyle = 'rgba(70,52,36,0.55)'; tx.fillRect(0, ry, 512, 2);
      const bw = h > 50 ? 96 : 48, off = (i % 2) * bw / 2;
      for (let x = off; x < 512 + bw; x += bw) tx.fillRect(x % 512, ry, 2, h);
      ry += h;
    });
    const terra = new THREE.CanvasTexture(tc); terra.colorSpace = THREE.SRGBColorSpace; terra.wrapS = terra.wrapT = THREE.RepeatWrapping; terra.anisotropy = 8;
    const terraM = (rx, rym) => { const t = terra.clone(); t.repeat.set(rx, rym); t.needsUpdate = true; return new THREE.MeshStandardMaterial({ map: t, normalMap: tex(mar.n, rx, rym), normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.88 }); };
    const wallM = terraM(20, 6), colM = stone(1, 3, 0x8e9aa3, 0.72), trimM = stone(4, 1, 0xb08c62, 0.8), darkM = stone(2, 2, 0x5e6870, 0.75);
    for (const m of [wallM, colM, trimM, darkM]) m.envMapIntensity = 0.35;
    const add = (geo, m, x, y, z, ry = 0, cast = true) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = cast; o.receiveShadow = true; g.add(o); return o; };
    const box = (w, h, d, m, x, y, z) => add(new THREE.BoxGeometry(w, h, d), m, x, y, z);
    // floor: polished marble tiles with a darker inlaid grid
    const fc = document.createElement('canvas'); fc.width = fc.height = 512; const fx = fc.getContext('2d');
    fx.fillStyle = '#e9e2d3'; fx.fillRect(0, 0, 512, 512);
    fx.fillStyle = '#8a6e52'; fx.fillRect(0, 0, 512, 14); fx.fillRect(0, 0, 14, 512);
    fx.fillStyle = '#b79c78'; fx.beginPath(); fx.moveTo(256, 120); fx.lineTo(392, 256); fx.lineTo(256, 392); fx.lineTo(120, 256); fx.fill();
    const inlay = new THREE.CanvasTexture(fc); inlay.colorSpace = THREE.SRGBColorSpace; inlay.wrapS = inlay.wrapT = THREE.RepeatWrapping; inlay.repeat.set(W * 2 / 3, (Z1 - Z0) / 3); inlay.anisotropy = 8;
    const floorM = new THREE.MeshStandardMaterial({ map: inlay, normalMap: tex(mar.n, 8, 16), normalScale: new THREE.Vector2(0.4, 0.4), roughness: 0.78, metalness: 0.0, envMapIntensity: 0.25 }); // honed, not polished
    const floor = add(new THREE.PlaneGeometry(W * 2, Z1 - Z0), floorM, 0, 0, (Z0 + Z1) / 2, 0, false); floor.rotation.x = -Math.PI / 2;
    // outer walls, with tall blind arches and windows
    box(0.8, TOP + 1, Z1 - Z0, wallM, -W - 0.4, (TOP + 1) / 2, (Z0 + Z1) / 2);
    box(0.8, TOP + 1, Z1 - Z0, wallM, W + 0.4, (TOP + 1) / 2, (Z0 + Z1) / 2);
    box(W * 2 + 1.6, TOP + 1, 0.8, wallM, 0, (TOP + 1) / 2, Z0 - 0.4);
    box(W * 2 + 1.6, TOP + 1, 0.8, wallM, 0, (TOP + 1) / 2, Z1 + 0.4);
    // leaded glass: small diamond quarries of pale amber/green glass with a coloured border, lit from outside
    const wc = document.createElement('canvas'); wc.width = 256; wc.height = 512; const wx = wc.getContext('2d');
    wx.fillStyle = '#e8dcb8'; wx.fillRect(0, 0, 256, 512);
    for (let y = 0; y < 512; y += 24) for (let x = 0; x < 256; x += 24) { wx.fillStyle = `hsl(${45 + Math.random() * 25},${30 + Math.random() * 20}%,${72 + Math.random() * 12}%)`; wx.fillRect(x, y, 24, 24); }
    wx.strokeStyle = '#3a3530'; wx.lineWidth = 2.2;
    for (let k = -512; k < 512; k += 24) { wx.beginPath(); wx.moveTo(k, 0); wx.lineTo(k + 512, 512); wx.stroke(); wx.beginPath(); wx.moveTo(k + 512, 0); wx.lineTo(k, 512); wx.stroke(); }
    wx.fillStyle = '#6b8f7a'; wx.fillRect(0, 0, 18, 512); wx.fillRect(238, 0, 18, 512); wx.fillStyle = '#9c3b2e'; wx.fillRect(18, 0, 6, 512); wx.fillRect(232, 0, 6, 512);
    wx.fillStyle = '#2d2a26'; wx.fillRect(122, 0, 12, 512); wx.fillRect(0, 250, 256, 12); // mullion and transom
    const leaded = new THREE.CanvasTexture(wc); leaded.colorSpace = THREE.SRGBColorSpace; leaded.anisotropy = 8;
    const glow = new THREE.MeshStandardMaterial({ map: leaded, emissiveMap: leaded, emissive: 0xffe9c2, emissiveIntensity: 0.9, roughness: 0.35 });
    const revealM = stone(1, 2, 0x8a7356, 0.8);
    const archShape = (w, h, r) => { const sh = new THREE.Shape(); sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(w / 2, h - w / 2); sh.absarc(0, h - w / 2, w / 2, 0, Math.PI, false); sh.closePath(); return sh; };
    const uvFit = (geo) => { geo.computeBoundingBox(); const b = geo.boundingBox, uv = geo.attributes.uv, P = geo.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, (P.getX(i) - b.min.x) / (b.max.x - b.min.x), (P.getY(i) - b.min.y) / (b.max.y - b.min.y)); return geo; };
    const winGeo = uvFit(new THREE.ShapeGeometry(archShape(1.6, 4.2)));
    // a window: glass set 0.35 m back in a stone reveal with a projecting sill and an arched hood moulding
    const windowAt = (geo, w, h, x, y, z, ry) => {
      const k = new THREE.Group(); k.position.set(x, y, z); k.rotation.y = ry; g.add(k);
      // the glass sits on the wall face; the stone surround projects into the room so it reads as a deep reveal
      const gl = new THREE.Mesh(geo, glow); gl.position.z = 0.03; k.add(gl);
      for (const sx of [-1, 1]) { const j = new THREE.Mesh(new THREE.BoxGeometry(0.22, h - w / 2, 0.4), revealM); j.position.set(sx * (w / 2 + 0.11), (h - w / 2) / 2, 0.2); k.add(j); }
      const arch = new THREE.Mesh(new THREE.TorusGeometry(w / 2 + 0.11, 0.11, 6, 24, Math.PI), revealM); arch.position.set(0, h - w / 2, 0.2); arch.scale.z = 1.8; k.add(arch);
      const sill = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.16, 0.55), trimM); sill.position.set(0, -0.08, 0.27); k.add(sill);
      const hood = new THREE.Mesh(new THREE.TorusGeometry(w / 2 + 0.26, 0.09, 6, 24, Math.PI), trimM); hood.position.set(0, h - w / 2, 0.42); k.add(hood);
      return k;
    };
    for (const sx of [-1, 1]) for (let z = Z0 + 4; z < Z1 - 2; z += 5) windowAt(winGeo, 1.6, 4.2, sx * (W - 0.01), GAL + 1.6, z, sx > 0 ? -Math.PI / 2 : Math.PI / 2);
    // the great arched window over the staircase landing (sun-lit evening glass)
    windowAt(uvFit(new THREE.ShapeGeometry(archShape(7, 9))), 7, 9, 0, GAL + 0.9, Z0 + 0.01, 0);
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
    // the ceiling: a coffered barrel vault of painted panels (botanical roundels on green, gilt frames), with a
    // narrow glazed lantern along the crown. Solid, seen from inside only; it doesn't cast the sun's shadow.
    const cc = document.createElement('canvas'); cc.width = cc.height = 256; const cx = cc.getContext('2d');
    cx.fillStyle = '#9c7a4c'; cx.fillRect(0, 0, 256, 256);                       // gilt-ochre frame
    cx.fillStyle = '#5d4630'; cx.fillRect(14, 14, 228, 228);
    cx.fillStyle = '#566a4c'; cx.fillRect(22, 22, 212, 212);                     // sage panel
    cx.fillStyle = '#b89558'; cx.lineWidth = 3; cx.strokeStyle = '#c9a86a'; cx.strokeRect(34, 34, 188, 188);
    cx.beginPath(); cx.arc(128, 128, 64, 0, Math.PI * 2); cx.fillStyle = '#d9c9a0'; cx.fill(); cx.stroke();
    cx.strokeStyle = '#4c6b3a'; cx.lineWidth = 5; // a stylised plant: stem and leaves
    cx.beginPath(); cx.moveTo(128, 178); cx.bezierCurveTo(120, 140, 138, 110, 128, 80); cx.stroke();
    cx.fillStyle = '#6f8f4e'; for (const [lx, ly, r] of [[110, 150, -0.6], [146, 132, 0.6], [112, 112, -0.5], [142, 98, 0.5]]) { cx.save(); cx.translate(lx, ly); cx.rotate(r); cx.beginPath(); cx.ellipse(0, 0, 18, 7, 0, 0, Math.PI * 2); cx.fill(); cx.restore(); }
    cx.fillStyle = '#b04a3a'; cx.beginPath(); cx.arc(128, 78, 8, 0, Math.PI * 2); cx.fill();
    const coffer = new THREE.CanvasTexture(cc); coffer.colorSpace = THREE.SRGBColorSpace; coffer.wrapS = coffer.wrapT = THREE.RepeatWrapping; coffer.anisotropy = 8;
    coffer.repeat.set(9, Math.round((Z1 - Z0) / 2.6));
    const vaultM = new THREE.MeshStandardMaterial({ map: coffer, roughness: 0.8, side: THREE.BackSide });
    // the vault surface: a barrel from the cornice up, faces pointing inward, a 1.7 m glazed slot left along the crown
    const slot = 0.1;
    const barrel = (a0, a1) => {
      const segA = 18, pos = [], uv = [], idx = [];
      for (let i = 0; i <= segA; i++) {
        const a = a0 + (a1 - a0) * i / segA, x = Math.cos(a) * AX, y = TOP + Math.sin(a) * AX;
        for (const [j, z] of [[0, Z0], [1, Z1]]) { pos.push(x, y, z); uv.push(a * AX / 2.6, j * (Z1 - Z0) / 2.6); }
      }
      for (let i = 0; i < segA; i++) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
      return geo;
    };
    coffer.repeat.set(1, 1);
    vaultM.side = THREE.DoubleSide;
    add(barrel(0, Math.PI / 2 - slot), vaultM, 0, 0, 0, 0, true);
    add(barrel(Math.PI / 2 + slot, Math.PI), vaultM, 0, 0, 0, 0, true);
    // transverse arches (ribs) marking each bay, in the same slate stone as the columns
    const rib = new THREE.TorusGeometry(AX - 0.12, 0.22, 8, 40, Math.PI);
    for (const z of zs) add(rib, colM, 0, TOP, z, 0, false);
    // the lantern: a glazed strip along the crown with iron glazing bars, the evening sky glowing through
    const sky = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.95, 0.88, 0.76) });
    const lw = 2 * AX * Math.sin(slot) + 0.3;
    const lan = add(new THREE.PlaneGeometry(lw, Z1 - Z0), sky, 0, TOP + AX + 0.3, (Z0 + Z1) / 2, 0, false); lan.rotation.x = Math.PI / 2;
    for (const sx of [-1, 1]) { const side = add(new THREE.BoxGeometry(0.12, 0.8, Z1 - Z0), trimM, sx * lw / 2, TOP + AX + 0.2, (Z0 + Z1) / 2, 0, false); }
    const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(lw, 0.07, 0.07), ribM_(), Math.floor((Z1 - Z0) / 0.9));
    for (let i = 0; i < bars.count; i++) bars.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, TOP + AX + 0.55, Z0 + 0.45 + i * 0.9));
    g.add(bars);
    function ribM_() { return new THREE.MeshStandardMaterial({ color: 0x2f2c28, roughness: 0.5, metalness: 0.6 }); }
    // end gables: solid half-discs closing the vault over each end wall
    { const sh = new THREE.Shape(); sh.moveTo(-W - 1, 0); sh.lineTo(W + 1, 0); sh.lineTo(W + 1, 0.01); sh.absarc(0, 0, AX + 0.6, 0, Math.PI, false); sh.lineTo(-W - 1, 0.01); sh.closePath();
      const gm = wallM.clone(); gm.side = THREE.DoubleSide;
      for (const z of [Z0 - 0.42, Z1 + 0.42]) add(new THREE.ShapeGeometry(sh), gm, 0, TOP, z, 0, true); }
    // the galleries' floor: the same honed marble as the hall
    for (const sx of [-1, 1]) { const gf = add(new THREE.PlaneGeometry(W - AX + 0.6, Z1 - Z0), floorM, sx * (AX + W) / 2, GAL + 0.005, (Z0 + Z1) / 2, 0, false); gf.rotation.x = -Math.PI / 2; }
    // grand staircase up to the back landing
    const steps = 26, rise = GAL / steps, run = 0.31, sz0 = -22;
    for (let i = 0; i < steps; i++) box(8, rise * (i + 1), run + 0.02, i % 2 ? wallM : colM, 0, rise * (i + 1) / 2, sz0 - run * (i + 0.5));
    const sEnd = sz0 - run * steps;
    box(W * 2, GAL, sEnd - Z0, wallM, 0, GAL / 2, (sEnd + Z0) / 2); // landing
    for (const sx of [-1, 1]) {
      // stringer walls with a sloped handrail
      const len = Math.hypot(run * steps, GAL), ang = Math.atan2(GAL, run * steps);
      const tri = new THREE.Shape(); tri.moveTo(0, 0); tri.lineTo(run * steps, 0); tri.lineTo(run * steps, GAL + 0.25); tri.lineTo(0, 0.25); tri.closePath();
      const str = add(new THREE.ExtrudeGeometry(tri, { depth: 0.4, bevelEnabled: false }), colM, sx * 4.2 - 0.2, 0, sz0, Math.PI / 2);
      const rail = box(0.26, 0.18, len, trimM, sx * 4.2, GAL / 2 + 0.25 + 1.0, sz0 - run * steps / 2); rail.rotation.x = ang;
      const nb = Math.floor(len / 0.32), bm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.07, 0.9, 6), trimM, nb), mm = new THREE.Matrix4();
      for (let i = 0; i < nb; i++) { const t = (i + 0.5) / nb; mm.makeTranslation(sx * 4.2, 0.25 + t * GAL + 0.5, sz0 - t * run * steps); bm.setMatrixAt(i, mm); }
      bm.castShadow = true; g.add(bm);
      add(new THREE.CylinderGeometry(0.25, 0.3, 1.3, 12), colM, sx * 4.2, 0.65, sz0 + 0.2); // newel posts
      add(new THREE.SphereGeometry(0.28, 12, 8), trimM, sx * 4.2, 1.45, sz0 + 0.2);
      // under the gallery beside the stairs: solid
      this.colliders.push({ x: O.x + sx * 6.4, z: O.z + (sz0 + Z0) / 2, ux: 1, uz: 0, hx: 2.2, hz: (sz0 - Z0) / 2, top: GAL });
    }
    this.colliders.push({ x: O.x, z: O.z + Z1 + 0.6, ux: 1, uz: 0, hx: W, hz: 0.8, top: 30 }, { x: O.x, z: O.z + Z0 - 0.6, ux: 1, uz: 0, hx: W, hz: 0.8, top: 30 });
    // tall oak display cabinets against the aisle walls, glass fronts, specimens on shelves
    const oak = new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.55 });
    const glassF = new THREE.MeshStandardMaterial({ color: 0xdfeaf0, transparent: true, opacity: 0.18, roughness: 0.05, metalness: 0.1, depthWrite: false });
    const shelfItem = [new THREE.SphereGeometry(0.13, 10, 8), new THREE.ConeGeometry(0.1, 0.32, 8), new THREE.BoxGeometry(0.22, 0.16, 0.14), new THREE.TorusGeometry(0.1, 0.035, 6, 14)];
    const itemM = [new THREE.MeshStandardMaterial({ color: 0xd8c9a6, roughness: 0.8 }), new THREE.MeshStandardMaterial({ color: 0x6e7f86, roughness: 0.4, metalness: 0.3 }), new THREE.MeshStandardMaterial({ color: 0x9a6b3e, roughness: 0.7 }), new THREE.MeshStandardMaterial({ color: 0xc7b27a, roughness: 0.5 })];
    for (const sx of [-1, 1]) for (let i = 0; i < zs.length - 1; i++) {
      const z = (zs[i] + zs[i + 1]) / 2; if (z < sz0 + 1) continue;
      const x = sx * (W - 0.45);
      box(0.8, 0.5, 3.2, oak, x, 0.25, z);                               // base
      box(0.8, 0.12, 3.3, oak, x, 3.1, z);                               // cornice
      for (const dz of [-1.6, 1.6]) box(0.8, 2.5, 0.1, oak, x, 1.75, z + dz); // ends
      box(0.06, 2.5, 3.2, oak, x + sx * 0.37, 1.75, z);                  // back
      for (const y of [1.15, 1.8, 2.45]) box(0.7, 0.04, 3.1, oak, x, y, z);  // shelves
      add(new THREE.BoxGeometry(0.02, 2.5, 3.1), glassF, x - sx * 0.39, 1.75, z, 0, false);
      for (const y of [1.15, 1.8, 2.45]) for (let k = 0; k < 4; k++) { const n = (i * 7 + k * 3 + (y * 10 | 0)) % 4; add(shelfItem[n], itemM[n], x, y + 0.17, z - 1.1 + k * 0.73, k, false); }
      this.colliders.push({ x: O.x + x, z: O.z + z, ux: 1, uz: 0, hx: 0.45, hz: 1.7, top: 3.2 });
    }
    // exhibits: glass cases on plinths along the arcades, and the Verities banner over the landing
    const caseM = new THREE.MeshStandardMaterial({ color: 0xcfe0e8, transparent: true, opacity: 0.25, roughness: 0.05, depthWrite: false });
    const boneM = new THREE.MeshStandardMaterial({ color: 0xd9cdb0, roughness: 0.8 });
    for (const [x, z] of [[-6.2, -12], [6.2, -6], [-6.2, 3], [6.2, 9]]) {
      box(1.6, 0.9, 1.0, darkM, x, 0.45, z);
      add(new THREE.BoxGeometry(1.5, 0.9, 0.9), caseM, x, 1.35, z, 0, false);
      const skull = add(new THREE.SphereGeometry(0.22, 12, 8), boneM, x, 1.12, z); skull.scale.set(1.4, 0.8, 0.9);
      this.colliders.push({ x: O.x + x, z: O.z + z, ux: 1, uz: 0, hx: 0.85, hz: 0.55, top: 1.8 });
    }
    // the dinosaur exhibit: a low slate plinth with a brass edge and a bronze plaque, posts and red velvet rope
    const PX = -2.5, PZ = -14, PW = 2.2, PL = 5.6, PH = 0.18;
    const exhibit = new THREE.Group(); g.add(exhibit);
    const brass = new THREE.MeshStandardMaterial({ color: 0xb08a3e, roughness: 0.35, metalness: 0.85 });
    const pl = new THREE.Mesh(new THREE.BoxGeometry(PW * 2, PH, PL * 2), darkM); pl.position.set(PX, PH / 2, PZ); pl.receiveShadow = true; exhibit.add(pl);
    for (const [w, d, x, z] of [[PW * 2 + 0.06, 0.06, 0, PL], [PW * 2 + 0.06, 0.06, 0, -PL], [0.06, PL * 2, PW, 0], [0.06, PL * 2, -PW, 0]]) { const e = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, d), brass); e.position.set(PX + x, PH, PZ + z); exhibit.add(e); }
    const qc = document.createElement('canvas'); qc.width = 512; qc.height = 256; const qx = qc.getContext('2d');
    qx.fillStyle = '#6a5228'; qx.fillRect(0, 0, 512, 256); qx.strokeStyle = '#c9a65a'; qx.lineWidth = 8; qx.strokeRect(10, 10, 492, 236);
    qx.fillStyle = '#ecd9a6'; qx.textAlign = 'center'; qx.font = 'bold 52px Georgia, serif'; qx.fillText('TYRANT LIZARD', 256, 100);
    qx.font = 'italic 30px Georgia, serif'; qx.fillText('Late Cretaceous · 68 million years ago', 256, 160); qx.fillText('Mounted cast skeleton', 256, 204);
    const qt = new THREE.CanvasTexture(qc); qt.colorSpace = THREE.SRGBColorSpace;
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.55, 0.06), [darkM, darkM, darkM, darkM, new THREE.MeshStandardMaterial({ map: qt, roughness: 0.4, metalness: 0.6 }), darkM]);
    plaque.position.set(PX, 0.62, PZ + PL + 0.75); plaque.rotation.x = -0.5; exhibit.add(plaque);
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.6, 8), brass); stand.position.set(PX, 0.3, PZ + PL + 0.8); exhibit.add(stand);
    const ropes = new THREE.Group(); exhibit.add(ropes);
    const velvet = new THREE.MeshStandardMaterial({ color: 0x7a1020, roughness: 0.85 });
    const post = new THREE.CylinderGeometry(0.035, 0.045, 0.95, 10), foot = new THREE.CylinderGeometry(0.17, 0.19, 0.04, 16), knob = new THREE.SphereGeometry(0.06, 10, 8);
    const ring = []; const RX = PW + 0.9, RZ = PL + 0.55;
    for (let i = 0; i < 4; i++) { const t = i / 3; ring.push([-RX + 2 * RX * t, RZ]); }
    for (let i = 1; i < 6; i++) ring.push([RX, RZ - 2 * RZ * i / 5]);
    for (let i = 1; i < 4; i++) ring.push([RX - 2 * RX * i / 3, -RZ]);
    for (let i = 1; i < 5; i++) ring.push([-RX, -RZ + 2 * RZ * i / 5]);
    ring.forEach(([x, z], i) => {
      for (const [geo, y] of [[post, 0.475], [foot, 0.02], [knob, 0.98]]) { const m = new THREE.Mesh(geo, brass); m.position.set(PX + x, y, PZ + z); m.castShadow = true; ropes.add(m); }
      const [x2, z2] = ring[(i + 1) % ring.length];
      const a = new THREE.Vector3(PX + x, 0.9, PZ + z), b = new THREE.Vector3(PX + x2, 0.9, PZ + z2), mid = a.clone().lerp(b, 0.5).setY(0.72);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 12, 0.025, 6), velvet); tube.castShadow = true; ropes.add(tube);
    });
    exhibit.visible = false;  // shown by the museum scene
    this.exhibit = exhibit; this.exhibitRopes = ropes; this.plinthTop = PH;
    // a warm spotlight raking down on the exhibit from the gallery
    const spot = new THREE.SpotLight(0xffd9a8, 70, 30, 0.5, 0.7, 1.4); spot.position.set(PX + 6, GAL + 5, PZ + 6); spot.target.position.set(PX, 2, PZ); g.add(spot, spot.target);
    // the landing: a heroic marble bust on a tall pedestal under the great window (placed by build once loaded)
    this.bustSpot = { x: 0, y: GAL, z: (Z0 + sz0 - run * steps) / 2 };
    const ped = box(1.3, 2.2, 1.3, colM, 0, GAL + 1.1, this.bustSpot.z); this.bustSpot.y = GAL + 2.2;
    box(1.6, 0.25, 1.6, trimM, 0, GAL + 2.2, this.bustSpot.z); box(1.7, 0.3, 1.7, trimM, 0, GAL + 0.15, this.bustSpot.z);
    const bc = document.createElement('canvas'); bc.width = 512; bc.height = 1024; const bx = bc.getContext('2d');
    const grad = bx.createLinearGradient(0, 0, 0, 1024); grad.addColorStop(0, '#5a1414'); grad.addColorStop(1, '#2e0808'); bx.fillStyle = grad; bx.fillRect(0, 0, 512, 1024);
    bx.strokeStyle = '#d9b45a'; bx.lineWidth = 12; bx.strokeRect(24, 24, 464, 976);
    bx.fillStyle = '#e9c873'; bx.textAlign = 'center'; bx.font = 'bold 92px Georgia, serif'; bx.fillText('THE', 256, 330); bx.fillText('VERITIES', 256, 450);
    bx.font = 'italic 44px Georgia, serif'; bx.fillText('Excellence', 256, 600); bx.fillText('in Science', 256, 660);
    const bt = new THREE.CanvasTexture(bc); bt.colorSpace = THREE.SRGBColorSpace;
    for (const sx of [-1, 1]) add(new THREE.PlaneGeometry(2.4, 4.8), new THREE.MeshStandardMaterial({ map: bt, roughness: 0.9, side: THREE.DoubleSide }), sx * 5.5, GAL + 4.3, Z0 + 0.3, 0, false);
    // warm lamps along the galleries (no shadows: cheap)
    for (const [x, z] of [[-6, -18], [6, -18], [-6, -6], [6, -6], [-6, 6], [6, 6]]) {
      const L = new THREE.PointLight(0xffc88a, 14, 20, 1.6); L.position.set(x, GAL - 0.8, z); g.add(L);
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
    this._sun = world.sky.uniforms.uSunDir.value.clone();
    world.sky.uniforms.uSunDir.value.set(0.42, 0.74, 0.52).normalize();   // late-morning sun, well above the roofs
    world.setDay(1);
    world.fog.density = 0.0045; world.fog.color.set(0xb9c7d2);
    world.fireLight.intensity = 0; world.porchLight.intensity = 0; world.lanternLight.intensity = 0;
    world.fireLight.visible = world.porchLight.visible = world.lanternLight.visible = false; // an off light still renders its shadow map (six faces for the fire) unless hidden
    for (const f of world.fires) f.intensity = 0; // the campfire and the forest fires go out (the city adds its own)
    if (this.tickSignals && !this._sigU) { this._sigU = (dt) => { this.tickSignals(dt); if (this.group.visible) this.traffic?.update(dt); }; this.g.updaters.add(this._sigU); }
    this.traffic?.setMode('flow');
  }
}

/** Load (once) and return the city. */
export async function loadCity(g) {
  if (!g._cityP) g._cityP = new City(g).build();
  return g._cityP;
}
