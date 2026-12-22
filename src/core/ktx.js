// Pictures that stay compressed on the graphics chip (KTX2 / Basis Universal). One takes a quarter of the memory of a
// JPEG's or PNG's, is quicker to draw with, and the page never holds it unpacked: what makes the city fit in a tablet.
// Made with tools/ktx/encode.mjs.
import * as THREE from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { guard } from './loadguard.js';

let loader = null, gl = null;
/** The loader everyone shares. Call once with the renderer (and the manager that counts the files) before anything else. */
export function ktxLoader(renderer, manager) {
  if (!loader && renderer) { gl = renderer; loader = new KTX2Loader(manager).setTranscoderPath('./basis/').setWorkerLimit(2); loader.detectSupport(renderer); }
  return loader;
}

/** Loading is over for now: stop the two decoders (each keeps its own block of memory); they start again when needed. */
export function restKTX() { const w = loader?.workerPool; if (w && !w.workerStatus && !w.queue.length) w.dispose(); }

/** Load one picture (or a stack of layers) and put it on the graphics chip. */
export async function loadKTX(url, { aniso = 4, repeat = true } = {}) {
  const t = await loader.loadAsync(url); if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; return send(t);
}

/** Hand a finished texture to the graphics chip right away and let go of the page's own copy. */
export function send(t) {
  if (guard.lite && t.isCompressedTexture && t.mipmaps.length > 3 && t.image.width > 256) { t.mipmaps = t.mipmaps.slice(1); t.image = { ...t.image, width: t.mipmaps[0].width, height: t.mipmaps[0].height }; } // light mode: half the size
  gl.initTexture(t); forget(t); return t;
}

/** The same picture with its own tiling. It shares the one on the graphics chip: a plain clone() would send it all over again. */
export function retile(t, x, y) { const c = t.clone(); c.source.version--; c.wrapS = c.wrapT = THREE.RepeatWrapping; c.repeat.set(x, y); return c; }

/** Drop the page's copy of a picture the graphics chip already has. */
export function forget(t) {
  if (t.isCompressedTexture) { t.mipmaps = t.mipmaps.map((m) => ({ width: m.width, height: m.height, data: null })); return; }
  const d = t.source?.data; if (!d) return;
  if (typeof ImageBitmap !== 'undefined' && d instanceof ImageBitmap) { const { width, height } = d; d.close(); t.source.data = { width, height }; } else if (d.data) d.data = null;
}

/** The same for everything a model wears, as soon as each picture has been sent. */
export function forgetWhenSent(root) {
  root.traverse((o) => { for (const m of [].concat(o.material || [])) for (const v of [...Object.values(m), ...Object.values(m.uniforms || {}).map((u) => u?.value)]) if (v?.isCompressedTexture && !v.onUpdate) v.onUpdate = () => forget(v); });
  return root;
}

/** Drop the page's copy of a mesh's points once they're on the graphics chip (for meshes nothing reads again). */
export function sendGeometry(g) {
  const drop = function () { this.array = new this.array.constructor(0); };
  for (const a of [g.index, ...Object.values(g.attributes)]) if (a) (a.isInterleavedBufferAttribute ? a.data : a).onUpload(drop);
  return g;
}
guard.onDone = restKTX;
