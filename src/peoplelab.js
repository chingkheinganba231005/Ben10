// Development page: the city's people on plain ground, for judging looks and motion. window.lab for scripts.
import * as THREE from 'three';
import { People } from './world/city/people.js';

const canvas = document.getElementById('c'), renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(innerWidth, innerHeight); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, .1, 200); scene.background = new THREE.Color(0x9db4c4);
const sun = new THREE.DirectionalLight(new THREE.Color().setRGB(1, .815, .578), 3); sun.position.set(6, 13, 9); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 }); sun.shadow.normalBias = .02; scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(new THREE.Color().setRGB(.62, .68, .76), new THREE.Color().setRGB(.12, .10, .075), 1.9));
const g = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x9a968c })); g.receiveShadow = true; scene.add(g); const grid = new THREE.GridHelper(60, 60, 0x777777, 0x8a867c); grid.position.y = .003; scene.add(grid);
const P = await People.load('./assets/city/', 64); scene.add(P.mesh);
const rng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
window.lab = {
  P, THREE, cam, scene, rng, clear() { for (const p of P.list) if (p.on) P.drop(p); },
  /** A row of people: [{ want, seed, clip, t, lod, yaw, over, carry, x, z }] */
  row(list, gap = .85) { this.clear(); return list.map((q, i) => { const p = P.take(rng(q.seed ?? i * 7 + 1), q.want || {}); p.x = q.x ?? (i - (list.length - 1) / 2) * gap; p.z = q.z ?? 0; p.yaw = q.yaw ?? 0; p.play(q.clip || 'idle', { fade: 0 }); p.bt = q.t || 0; if (q.over) { p.gesture(q.over, { loop: true }); p.ot = q.ot || 0; p.ow = 1; } if (q.carry) P.carry(p, q.carry); if (q.seat) p.seat = q.seat; P.setLod(p, q.lod ?? 0); p.look = q.look || 0; p.pose(0); return p; }); },
  view(x, y, z, a, b, c, fov = 30) { cam.fov = fov; cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); cam.position.set(x, y, z); cam.lookAt(a, b, c); P.flush(); renderer.render(scene, cam); return { tris: renderer.info.render.triangles, calls: renderer.info.render.calls }; },
};
window.labReady = true;
