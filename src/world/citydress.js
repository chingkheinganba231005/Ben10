// Street furniture for Chapter 3's avenue: trees in tree pits, benches, bins, planters, hydrants, crosswalks and
// working traffic signals. Repeated props are drawn as InstancedMeshes so a whole street costs a few draw calls.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const ROAD = 8, WALK = 12.5;

/** Instance every mesh of `model` at each transform ([x, y, z, rotY, scale]); returns the group. */
export function instanceModel(model, list, { shadow = true } = {}) {
  const g = new THREE.Group();
  if (!list.length) return g;
  model.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const T = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  model.traverse((m) => {
    if (!m.isMesh) return;
    const local = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
    const im = new THREE.InstancedMesh(m.geometry, m.material, list.length);
    list.forEach(([x, y, z, ry = 0, sc = 1], i) => {
      T.compose(p.set(x, y, z), q.setFromAxisAngle(up, ry), s.set(sc, sc, sc)).multiply(local);
      im.setMatrixAt(i, T);
    });
    im.castShadow = shadow; im.receiveShadow = true; im.computeBoundingSphere();
    g.add(im);
  });
  return g;
}

export async function dressCity(city) {
  const { assets } = city.g, G = city.group, CZ = city.group.position.z;
  const [bench, bin, planter, hydrant, barrier, covered] = await Promise.all(
    ['modular_street_seating', 'metal_trash_can', 'planter_box_01', 'fire_hydrant', 'concrete_road_barrier', 'covered_car'].map((n) => assets.model(n)));
  const col = (x, z, r, top) => city.colliders.push({ x, z: z + CZ, r, top });
  const box = (x, z, hx, hz, top, ux = 1, uz = 0) => city.colliders.push({ x, z: z + CZ, ux, uz, hx, hz, top });

  // keep the busy story spots clear: the M-Mart front (west) and the burning apartment (east)
  const mall = city.placed?.Downtown_Mall_1, apt = city.placed?.Downtown_BrownstoneOffice_2;
  const clear = (side, z, pad = 0) => (side < 0 && mall && Math.abs(z - mall.z) < (mall.hz || 10) + 6 + pad)
    || (side > 0 && apt && Math.abs(z - apt.z) < (apt.hz || 8) + 6 + pad) || z > 136;
  const CROSS = [-62, 28, 112];                                  // crosswalk z's
  const nearCross = (z, d = 7) => CROSS.some((c) => Math.abs(z - c) < d);

  // ---- street trees: two leafy broadleaf varieties (uploaded street_trees.glb), alternated along the avenue
  const tgl = await new GLTFLoader(assets.manager).loadAsync('./assets/city/street_trees.glb');
  tgl.scene.updateMatrixWorld(true);
  const variety = (prefix) => {
    const grp = new THREE.Group();
    tgl.scene.traverse((m) => {
      if (!m.isMesh || !m.name.startsWith(prefix)) return;
      const o = new THREE.Mesh(m.geometry, m.material); o.matrix.copy(m.matrixWorld); o.matrix.decompose(o.position, o.quaternion, o.scale);
      if (/leaves/.test(m.material.name)) { m.material.transparent = false; m.material.alphaTest = 0.5; m.material.side = THREE.DoubleSide; m.material.depthWrite = true; }
      grp.add(o);
    });
    const b = new THREE.Box3().setFromObject(grp, true), sz = b.getSize(new THREE.Vector3()), k = 7.6 / sz.y;
    // centre on the trunk: the lowest vertices' middle
    const wrap = new THREE.Group(); grp.scale.setScalar(k); grp.position.set(-(b.min.x + b.max.x) / 2 * k, -b.min.y * k, -(b.min.z + b.max.z) / 2 * k); wrap.add(grp); wrap.updateMatrixWorld(true);
    return wrap;
  };
  const treeA = variety('tree4'), treeB = variety('tree6');
  // ---- street trees in square soil pits with iron grates
  const trees = [], pits = [];
  for (const side of [-1, 1]) for (let z = -152; z <= 132; z += 15) {
    const zz = z + (side > 0 ? 7 : 0);
    if (clear(side, zz) || nearCross(zz)) continue;
    const x = side * (ROAD + 2.4);
    trees.push([x, 0.15, zz, (zz * 7.3) % 6.28, 0.9 + ((Math.abs(zz) * 13) % 5) * 0.05]);
    pits.push([x, zz]); col(x, zz, 0.3, 7);
  }
  G.add(instanceModel(treeA, trees.filter((_, i) => i % 2 === 0)), instanceModel(treeB, trees.filter((_, i) => i % 2 === 1)));
  const pitM = new THREE.MeshStandardMaterial({ color: 0x3a2e22, roughness: 1 });
  const grateM = new THREE.MeshStandardMaterial({ color: 0x1d1f1e, roughness: 0.55, metalness: 0.7 });
  const pitG = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, 0.02, 1.5), pitM, pits.length);
  const rimG = new THREE.InstancedMesh(new THREE.TorusGeometry(0.98, 0.05, 4, 4).rotateX(Math.PI / 2).rotateY(Math.PI / 4), grateM, pits.length);
  const m4 = new THREE.Matrix4();
  pits.forEach(([x, z], i) => { pitG.setMatrixAt(i, m4.makeTranslation(x, 0.155, z)); rimG.setMatrixAt(i, m4.makeTranslation(x, 0.17, z)); });
  pitG.receiveShadow = rimG.receiveShadow = true; G.add(pitG, rimG);

  // ---- benches (backs to the buildings), bins beside them, planters along the shop fronts
  const benches = [], bins = [], planters = [];
  for (const side of [-1, 1]) for (let z = -140; z <= 125; z += 30) {
    const zz = z + (side > 0 ? 15 : 0);
    if (clear(side, zz, 3) || nearCross(zz, 9)) continue;
    const x = side * (WALK - 0.9), ry = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    benches.push([x, 0.15, zz, ry, 0.95]);
    box(x, zz, 0.45, 2.2, 0.9, 1, 0);
    bins.push([x, 0.15, zz + 3.4, ry, 0.9]); col(x, zz + 3.4, 0.5, 0.9);
  }
  for (const side of [-1, 1]) for (let z = -147; z <= 130; z += 10) {
    if (clear(side, z, 2) || nearCross(z, 5) || benches.some((b) => b[0] * side > 0 && Math.abs(b[2] - z) < 5)) continue;
    const x = side * (WALK - 0.45);
    planters.push([x, 0.15, z, side > 0 ? -Math.PI / 2 : Math.PI / 2, 1.1]); col(x, z, 0.4, 0.5);
  }
  G.add(instanceModel(bench, benches), instanceModel(bin, bins), instanceModel(planter, planters));

  // ---- hydrants at the curb
  const hyd = [[9.0, -40], [-9.0, 20], [9.0, 75], [-9.0, -110]].filter(([x, z]) => !clear(Math.sign(x), z, -4));
  G.add(instanceModel(hydrant, hyd.map(([x, z]) => [x, 0.15, z, x > 0 ? Math.PI / 2 : -Math.PI / 2, 1])));
  hyd.forEach(([x, z]) => col(x, z, 0.3, 0.8));

  // ---- crosswalks: zebra bars + stop lines
  const zebraM = new THREE.MeshStandardMaterial({ color: 0xeae7de, roughness: 0.8, transparent: true, opacity: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const bars = [];
  for (const c of CROSS) {
    for (let x = -ROAD + 0.6; x < ROAD - 0.4; x += 1.2) bars.push([x, c, 0.6, 3.6]);
    bars.push([-ROAD / 2, c - 3.2, ROAD - 0.4, 0.35], [ROAD / 2, c + 3.2, ROAD - 0.4, 0.35]);
  }
  const zebra = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), zebraM, bars.length);
  bars.forEach(([x, z, w, d], i) => zebra.setMatrixAt(i, m4.makeScale(w, 1, d).setPosition(x, 0.014, z)));
  zebra.receiveShadow = true; G.add(zebra);

  // ---- traffic signals at each crosswalk: pole on the right-hand corner, mast arm over the lanes
  const pole = new THREE.MeshStandardMaterial({ color: 0x2b302c, roughness: 0.45, metalness: 0.7 });
  const head = new THREE.MeshStandardMaterial({ color: 0x1c1d1b, roughness: 0.6, metalness: 0.3 });
  const lampMat = (c) => new THREE.MeshStandardMaterial({ color: 0x111111, emissive: c, emissiveIntensity: 0 });
  const signals = [];
  for (const c of CROSS) for (const side of [-1, 1]) {
    const sg = new THREE.Group();
    const x = side * (ROAD + 0.5), z = c - side * 4.2;               // northbound stops south of the crossing (x<0)
    sg.position.set(x, 0.15, z);
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 6.2, 10), pole); p.position.y = 3.1; sg.add(p);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 6.5, 8), pole); arm.rotation.z = Math.PI / 2; arm.position.set(-side * 3.25, 6.0, 0); sg.add(arm);
    const facing = side < 0 ? Math.PI : 0;                            // faces the oncoming lane's drivers
    const lamps = {};
    for (const hx of [-side * 2.4, -side * 5.4]) {
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.25, 0.32), head); h.position.set(hx, 5.35, 0); sg.add(h);
      [['r', 0xff2a1a, 0.38], ['y', 0xffb31a, 0], ['g', 0x2aff7a, -0.38]].forEach(([k, colr, dy]) => {
        const l = new THREE.Mesh(new THREE.CircleGeometry(0.12, 14), (lamps[k + hx] = lampMat(colr)));
        l.position.set(hx, 5.35 + dy, (side < 0 ? -1 : 1) * 0.165); l.rotation.y = facing; sg.add(l);
        (lamps[k] ||= []).push(l.material);
      });
    }
    // pedestrian push-button box and a small street-name sign on the pole
    const sign = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.3, 0.03), new THREE.MeshStandardMaterial({ color: 0x1f6b3a, roughness: 0.6 }));
    sign.position.set(0, 4.4, 0); sign.rotation.y = Math.PI / 2; sg.add(sign);
    sg.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    G.add(sg); col(x, z, 0.18, 6.2);
    signals.push({ z: c, dir: side < 0 ? 1 : -1, stopZ: c - (side < 0 ? 1 : -1) * 4.6, lamps });
  }
  city.signals = signals;
  city.signalState = 'g';
  const setSig = (s) => { city.signalState = s; for (const S of signals) for (const k of ['r', 'y', 'g']) for (const m of S.lamps[k]) m.emissiveIntensity = k === s ? 3.2 : 0; };
  setSig('g');
  // a slow cycle: 14 s green, 3 s amber, 9 s red
  let t = 0;
  city.tickSignals = (dt) => { t = (t + dt) % 26; setSig(t < 14 ? 'g' : t < 17 ? 'y' : 'r'); };

  // ---- police cordon props, hidden until the attack scenes (shown by chapter3)
  const cordon = new THREE.Group(); cordon.visible = false;
  const bar = [];
  if (mall) for (const dz of [-16, 16]) for (let x = -7; x <= 7; x += 1.7) bar.push([x, 0, mall.z + dz + (dz > 0 ? 10 : -10), 0, 1]);
  cordon.add(instanceModel(barrier, bar));
  cordon.add(instanceModel(covered, [[5.8, 0, (mall?.z ?? 0) + 4, 0.12, 1], [-5.8, 0, (apt?.z ?? 40) - 20, Math.PI - 0.08, 1]]));
  G.add(cordon); city.cordon = cordon;
}

