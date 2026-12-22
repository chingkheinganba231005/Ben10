// Shader helper for the city's layered textures (many square layers behind one sampler, so walls of a dozen materials
// share a draw call; the layers are packed by tools/city/pack_textures.py and compressed by tools/ktx/encode.mjs).

/** GLSL: normal from a map's xy, in a frame built from screen derivatives of position and uv. */
export const PERTURB = /* glsl */`
vec3 cityBump(vec3 N, vec3 vp, vec2 uv, vec2 xy, float k) {
  vec3 q0 = dFdx(vp), q1 = dFdy(vp); vec2 s0 = dFdx(uv), s1 = dFdy(uv);
  vec3 q1p = cross(q1, N), q0p = cross(N, q0);
  vec3 T = q1p * s0.x + q0p * s1.x, B = q1p * s0.y + q0p * s1.y;
  float det = max(dot(T, T), dot(B, B)), sc = det == 0.0 ? 0.0 : inversesqrt(det);
  vec2 m = (xy * 2.0 - 1.0) * k; return normalize(T * (m.x * sc) + B * (m.y * sc) + N * sqrt(max(0.05, 1.0 - dot(m, m))));
}`;
