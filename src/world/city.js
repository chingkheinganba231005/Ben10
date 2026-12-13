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
    const [gl, asp, pav, mar, hall] = await Promise.all([
      new GLTFLoader(assets.manager).loadAsync('./assets/city/downtown.glb'),
      assets.pbrFull('asphalt'), assets.pbrFull('pavement'), assets.pbrFull('marble'),
      new GLTFLoader(assets.manager).loadAsync('./assets/city/museum.glb'),
    ]);
    const G = this.group; G.position.set(0, 0, CITY_Z);
    this._ground(asp, pav);
    this._buildings(gl.scene);
    this._museumFront(mar);
    this._props();
    this._interior(hall.scene, mar);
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

  // ------------------------------------------------------------------ the scanned hall, placed far off as the interior
  _interior(hall, mar) {
    hall.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(hall);
    hall.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = false; o.receiveShadow = false;
      const m = o.material; if (m.emissiveMap) { m.emissiveIntensity = 0.9; }
    });
    // the scan's main floor is at y ≈ 1.25; drop it so the floor sits at 0
    const FLOOR = 1.25;
    const grp = new THREE.Group(); grp.add(hall);
    grp.position.set(MUSEUM_IN.x, -FLOOR, MUSEUM_IN.z - CITY_Z); this.group.add(grp);
    this.hall = { grp, box: b };
    // walk only in the central nave (x ±8.5, z -27…12 in scan space); the arcades, the end walls, the stair well
    // and the central display case are solid
    const O = MUSEUM_IN, add = (x0, x1, z0, z1, top = 30) => this.colliders.push({ x: O.x + (x0 + x1) / 2, z: O.z + (z0 + z1) / 2, ux: 1, uz: 0, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2, top });
    add(-20, -8.6, -35, 25); add(8.4, 20, -35, 25); add(-9, 9, -36, -27.2); add(-9, 9, 12.2, 25);
    add(1.2, 3.6, -25.2, -18.6, 3);
    this.floorAt = () => 0;
    this.nave = { x0: O.x - 8, x1: O.x + 8, z0: O.z - 26.5, z1: O.z + 11.5 };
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
    this._fireLight = world.fireLight; world.fires.length = 0;
  }
}

/** Load (once) and return the city. */
export async function loadCity(g) {
  if (!g._cityP) g._cityP = new City(g).build();
  return g._cityP;
}
