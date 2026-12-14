// Animation browser (animlab.html): every motion-capture clip the game can use, played on Ben, Gwen or Grandpa Max.
// Pick a clip, copy its name, then use it in a cutscene: character.setPose('<name>') or character.playAction('<name>').
// Deep links for checks: animlab.html?clip=BN1_Walk_Sad&who=gwen&t=0.5&paused
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Assets } from './core/assets.js';
import { AnimLibrary } from './characters/anim.js';
import { Character } from './characters/character.js';
import { CAST } from './characters/cast.js';

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a2330);
scene.fog = new THREE.Fog(0x1a2330, 14, 40);
const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 100);
camera.position.set(1.6, 1.3, 3.4);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 0.8, 0); controls.enableDamping = true;

scene.add(new THREE.HemisphereLight(0xdfe9ff, 0x3a3226, 1.6));
const sun = new THREE.DirectionalLight(0xfff2e0, 2.4);
sun.position.set(3, 6, 4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 20 });
scene.add(sun, sun.target);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: 0x2b3542, roughness: 0.95 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const grid = new THREE.GridHelper(80, 80, 0x4b5a6d, 0x37424f); grid.position.y = 0.002; scene.add(grid);

function resize() {
  const r = canvas.parentElement.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false); camera.aspect = r.width / r.height; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

main().catch((e) => { console.error(e); $('clipName').textContent = 'Failed to load: ' + e.message; });

async function main() {
  // ------------------------------------------------------------------------------------------------ library + cast
  const assets = new Assets(renderer);
  const lib = await AnimLibrary.load();
  Character.lib = lib;
  const chars = {};
  let char = null;
  async function setWho(who) {
    if (!chars[who]) chars[who] = new Character(await assets.vrm(CAST[who].file), CAST[who].cfg);
    if (char) scene.remove(char.root);
    char = chars[who]; char.fidgetsOn = false; scene.add(char.root);
    if (current) play(current);
  }

  const CORE = Object.keys(lib.clips).map((name) => ({ name, bank: null, cat: 'core', src: 'quaternius', desc: 'Quaternius Universal Animation Library', dur: lib.clips[name].dur, loop: /_Loop$/.test(name) }));
  const cat = await lib.catalog().catch(() => ({ banks: {} }));
  const ITEMS = [...CORE];
  for (const [bank, b] of Object.entries(cat.banks)) for (const [name, c] of Object.entries(b.clips)) ITEMS.push({ name, bank, ...c });
  const CATS = ['all', 'core', 'locomotion', 'sneak', 'gesture', 'emotion', 'interact', 'fight', 'dodge', 'hurt', 'fall', 'floor', 'jump', 'climb', 'swim', 'acrobatics', 'dance', 'other']
    .filter((c) => c === 'all' || ITEMS.some((i) => i.cat === c));
  const SRC = { quaternius: 'Quaternius (CC0)', bandai1: 'Bandai Namco Research 1 (CC BY-NC 4.0)', bandai2: 'Bandai Namco Research 2 (CC BY-NC 4.0)', cmu: 'CMU mocap' };

  // --------------------------------------------------------------------------------------------------------- UI
  let catOn = params.get('cat') || 'all', current = null, paused = params.has('paused'), rate = 1;
  const catsEl = $('cats'), listEl = $('list');
  for (const c of CATS) {
    const b = document.createElement('button'); b.textContent = `${c} (${c === 'all' ? ITEMS.length : ITEMS.filter((i) => i.cat === c).length})`;
    b.onclick = () => { catOn = c; render(); }; b.dataset.cat = c; catsEl.appendChild(b);
  }
  $('search').oninput = () => render();
  function render() {
    for (const b of catsEl.children) b.classList.toggle('on', b.dataset.cat === catOn);
    const words = $('search').value.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = ITEMS.filter((i) => (catOn === 'all' || i.cat === catOn) && words.every((w) => `${i.name} ${i.desc} ${i.cat} ${i.style || ''}`.toLowerCase().includes(w)));
    $('count').textContent = `${hits.length} clips`;
    listEl.replaceChildren(...hits.map((i) => {
      const d = document.createElement('div'); d.className = 'clip' + (current?.name === i.name ? ' on' : '');
      d.innerHTML = `<b></b><span>${i.dur.toFixed(1)}s${i.loop ? ' ⟳' : ''}</span><i></i>`;
      d.querySelector('b').textContent = i.name; d.querySelector('i').textContent = `${i.cat} · ${i.desc}`;
      d.onclick = () => { play(i); for (const e of listEl.children) e.classList.remove('on'); d.classList.add('on'); };
      return d;
    }));
  }

  async function play(item) {
    current = item;
    $('clipName').textContent = item.name;
    $('clipMeta').textContent = `${item.cat} · ${item.desc} · ${item.dur.toFixed(2)} s${item.loop ? ' · loop' : ''}${item.speed ? ` · stride ${item.speed.toFixed(2)} hip-heights/s` : ''} · ${SRC[item.src] || item.src}`;
    if (item.bank) await lib.need(item.name); // fetches just this clip's bytes
    if (current !== item || !char) return;
    char.setPose(null); char.setPose(item.name);
    char.poseW = 1; char.prevPoseW = 0; // show the clip from its first frame, no fade from idle
    char._clipDef(item.name).rate = rate;
    char.root.position.set(0, 0, 0);
  }
  $('restart').onclick = () => current && play(current);
  $('pause').onclick = () => { paused = !paused; $('pause').textContent = paused ? 'Play' : 'Pause'; };
  $('rate').onchange = (e) => { rate = parseFloat(e.target.value); if (current) char._clipDef(current.name).rate = rate; };
  $('copy').onclick = () => current && navigator.clipboard?.writeText(current.name);
  $('who').onchange = (e) => setWho(e.target.value);

  // ----------------------------------------------------------------------------------------------------------- run
  const who = params.get('who') || 'ben'; $('who').value = who;
  await setWho(who);
  render();
  const first = ITEMS.find((i) => i.name === params.get('clip')) || ITEMS.find((i) => i.name === 'BN1_Walk_Normal') || ITEMS[0];
  await play(first);
  if (params.has('t')) { char.poseT = parseFloat(params.get('t')); char.update(0, camera); }
  if (paused) $('pause').textContent = 'Play';
  window.__lab = { lib, get char() { return char; }, play: (name) => play(ITEMS.find((i) => i.name === name)), ITEMS, scene, camera, controls };

  const clock = new THREE.Clock();
  const hips = new THREE.Vector3();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 1 / 20);
    if (char) {
      char.update(paused ? 0 : dt, camera);
      if (current && !paused) { // one-shots hold their last frame for a moment, then replay
        const c = lib.clips[current.name];
        if (c && !current.loop && char.poseT * rate > c.dur + 0.8) play(current);
      }
      char.vrm.humanoid.getNormalizedBoneNode('hips')?.getWorldPosition(hips);
      const k = 1 - Math.exp(-4 * dt), tx = controls.target;
      const dx = (hips.x - tx.x) * k, dz = (hips.z - tx.z) * k;
      tx.x += dx; tx.z += dz; camera.position.x += dx; camera.position.z += dz;
      tx.y += (Math.max(0.35, hips.y) - tx.y) * k;
      sun.position.set(hips.x + 3, 6, hips.z + 4); sun.target.position.copy(hips);
    }
    controls.update();
    renderer.render(scene, camera);
  });
}
