import * as THREE from 'three';

/**
 * See-through occluders: fragments of trees, rocks and bushes that sit between the camera and its subject dissolve
 * with a soft screen-space dither (as in most third-person games) instead of whole objects popping out of existence.
 * Runs entirely on the GPU; shadows are untouched because the shadow-depth materials are not patched.
 */
export const seeUniforms = {
  uSeeA: { value: new THREE.Vector3() }, // camera
  uSeeB: { value: new THREE.Vector3() }, // subject (look point)
  uSeeOn: { value: 0 },
  uSeeR: { value: 0.9 },                 // radius of the clear tube around the line of sight (m)
};

export function addSeeThrough(material) {
  if (!material || material.userData.seeThrough) return;
  material.userData.seeThrough = true;
  const prev = material.onBeforeCompile, prevKey = material.customProgramCacheKey;
  material.onBeforeCompile = (sh, r) => {
    prev?.call(material, sh, r);
    Object.assign(sh.uniforms, seeUniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSeeWP;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          vec4 sw = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            sw = instanceMatrix * sw;
          #endif
          vSeeWP = (modelMatrix * sw).xyz;
        }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSeeWP; uniform vec3 uSeeA; uniform vec3 uSeeB; uniform float uSeeOn; uniform float uSeeR;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if (uSeeOn > 0.5) {
          vec3 ab = uSeeB - uSeeA; float L = max(length(ab), 1e-3); vec3 dir = ab / L;
          float s = dot(vSeeWP - uSeeA, dir);              // distance along the line of sight
          if (s < L - 0.35) {                              // only in front of the subject
            float d = length(vSeeWP - (uSeeA + dir * max(s, 0.0)));
            float r = mix(max(0.55, uSeeR * 0.6), uSeeR, clamp(s / L, 0.0, 1.0));
            float fade = (1.0 - smoothstep(r * (uSeeR > 2.0 ? 0.8 : 0.5), r, d)) * (uSeeR > 2.0 ? 1.1 : 0.92);
            float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            if (fade > ign) discard;
          }
        }`);
  };
  material.customProgramCacheKey = () => (prevKey ? prevKey.call(material) : '') + '|see';
  material.needsUpdate = true;
}

/** wide: radius of the clear tube in metres; some cutscene shots want a whole view cleared of leaves, not just the subject. */
export function setSeeThrough(on, cam, look, wide = 0) {
  seeUniforms.uSeeOn.value = on ? 1 : 0; seeUniforms.uSeeR.value = wide || 0.9;
  if (on) { seeUniforms.uSeeA.value.copy(cam); seeUniforms.uSeeB.value.copy(look); }
}

/** CPU side: does a vertical cylinder (x, z, radius r, y0..y1) come near the camera's line of sight to its subject? */
export function seeBlocks(x, z, r, y0, y1) {
  if (!seeUniforms.uSeeOn.value) return false;
  const a = seeUniforms.uSeeA.value, b = seeUniforms.uSeeB.value;
  const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1e-6;
  let k = ((x - a.x) * dx + (z - a.z) * dz) / L2;
  const w = Math.max(1, seeUniforms.uSeeR.value + 0.1);
  if (k > 1) return false;
  if (k < 0) return Math.hypot(x - a.x, z - a.z) < r + w - 0.2; // right beside / around the camera
  const px = a.x + dx * k, pz = a.z + dz * k;
  if (Math.hypot(x - px, z - pz) > r + w) return false;
  const y = a.y + (b.y - a.y) * k;
  return y > y0 - w && y < y1 + w;
}

/** A copy of a material that dissolves near the line of sight (only these copies pay for the discard). */
export function seeCopy(material, patch) {
  const m = material.clone(); patch?.(m); addSeeThrough(m); return m;
}
