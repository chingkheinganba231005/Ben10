// Letting go of whole scenes. Their pictures and shapes leave the graphics chip and the page at once, instead of whenever
// the browser gets round to it: a tablet has no room for two places at a time.

/** Call f for every picture and shape something in the scene uses (shader uniforms included). */
export function eachAsset(root, f) {
  root?.traverse((o) => {
    for (const m of [].concat(o.material || [])) {
      for (const v of Object.values(m)) if (v?.isTexture) f(v);
      for (const u of Object.values(m.uniforms || {})) if (u?.value?.isTexture) f(u.value);
    }
    if (o.geometry) f(o.geometry);
  });
}

/** Free everything `gone` uses, except what's used by `stay` (scenes, or single pictures/shapes) as well. */
export function release(gone, stay = [], more = []) {
  const keep = new Set(), T = new Set(more.filter(Boolean)), Q = new Set(); let mb = 0, meshes = 0;
  const hold = (x) => { keep.add(x); if (x.source) keep.add(x.source); };
  for (const s of stay) if (s) { if (s.isObject3D) eachAsset(s, hold); else hold(s); }
  for (const o of gone) if (o) eachAsset(o, (x) => (x.isTexture ? T : Q).add(x));
  for (const t of T) {
    if (keep.has(t) || keep.has(t.source) || t.isRenderTargetTexture) continue;
    const im = t.source?.data; mb += (im?.width || 0) * (im?.height || 0) * (t.isCompressedTexture ? 1.33 : 5.33) / 1048576; t.onUpdate = null; t.dispose();
    if (t.isCompressedTexture) t.mipmaps = []; else if (typeof ImageBitmap !== 'undefined' && im instanceof ImageBitmap) { im.close(); t.source.data = null; } else if (im?.getContext) { im.width = im.height = 0; }
  }
  for (const q of Q) {
    if (keep.has(q)) continue; q.dispose(); meshes++;
    for (const a of [q.index, ...Object.values(q.attributes)]) if (a) { const o = a.isInterleavedBufferAttribute ? a.data : a; o.array = new o.array.constructor(0); }
  }
  for (const o of gone) o?.traverse((m) => { if (m.isInstancedMesh || m.isBatchedMesh) m.dispose(); if (m.isLight && m.shadow?.map) { m.shadow.map.dispose(); m.shadow.map = null; } });
  return { mb: Math.round(mb), meshes };
}
