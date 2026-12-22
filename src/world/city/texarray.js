// Texture arrays: many square layers behind one sampler, so walls of a dozen materials share a draw call.
// Files are vertical strips of layers (see tools/city/pack_textures.py).
import * as THREE from 'three';

export async function loadArray(url, { srgb = false, aniso = 4, manager = THREE.DefaultLoadingManager } = {}) {
  manager.itemStart(url);
  try {
    const blob = await (await fetch(url)).blob();
    const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const S = bmp.width, n = Math.round(bmp.height / S), data = new Uint8Array(S * S * 4 * n);
    const c = document.createElement('canvas'); c.width = c.height = S;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.setTransform(1, 0, 0, -1, 0, S); // first row = bottom of the picture, so v runs up a wall
    for (let i = 0; i < n; i++) { x.drawImage(bmp, 0, i * S, S, S, 0, 0, S, S); data.set(x.getImageData(0, 0, S, S).data, i * S * S * 4); }
    bmp.close?.();
    const t = new THREE.DataArrayTexture(data, S, S, n);
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true;
    return t;
  } finally { manager.itemEnd(url); }
}

/** GLSL: normal from a map's xy, in a frame built from screen derivatives of position and uv. */
export const PERTURB = /* glsl */`
vec3 cityBump(vec3 N, vec3 vp, vec2 uv, vec2 xy, float k) {
  vec3 q0 = dFdx(vp), q1 = dFdy(vp); vec2 s0 = dFdx(uv), s1 = dFdy(uv);
  vec3 q1p = cross(q1, N), q0p = cross(N, q0);
  vec3 T = q1p * s0.x + q0p * s1.x, B = q1p * s0.y + q0p * s1.y;
  float det = max(dot(T, T), dot(B, B)), sc = det == 0.0 ? 0.0 : inversesqrt(det);
  vec2 m = (xy * 2.0 - 1.0) * k; return normalize(T * (m.x * sc) + B * (m.y * sc) + N * sqrt(max(0.05, 1.0 - dot(m, m))));
}`;
