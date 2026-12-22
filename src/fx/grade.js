// The game's final colour pass: cool shadows, warm highlights, a little saturation, vignette and fine grain.
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export function gradePass() {
  return new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVignette: { value: 0.32 }, uWarm: { value: 0 }, uClear: { value: 0 }, uRes: { value: new THREE.Vector2(innerWidth, innerHeight) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */`
      uniform sampler2D tDiffuse; uniform float uTime, uVignette, uWarm, uClear; uniform vec2 uRes; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + uTime) * 43758.5453); }
      void main(){
        vec2 uv = vUv;
        vec2 cc = uv - 0.5;
        // subtle lens chroma at the edges
        float ca = dot(cc, cc) * 0.006;
        vec3 col;
        col.r = texture2D(tDiffuse, uv + cc * ca).r;
        col.g = texture2D(tDiffuse, uv).g;
        col.b = texture2D(tDiffuse, uv - cc * ca).b;
        // painterly grade: cool shadows, warm highlights, gentle saturation lift
        float l = dot(col, vec3(0.299, 0.587, 0.114));
        vec3 shadowTint = vec3(0.86, 0.95, 1.12), highTint = mix(vec3(1.06, 1.0, 0.9), vec3(1.02, 1.0, 0.975), uClear); // uClear: a clear day in the city, less amber
        col *= mix(shadowTint, highTint, smoothstep(0.08, 0.7, l));
        col = mix(vec3(l), col, 1.12);
        col += vec3(0.010, 0.012, 0.022) * (1.0 - l); // lifted blue blacks
        col = mix(col, col * vec3(1.15, 0.92, 0.8), uWarm);
        // vignette
        float v = smoothstep(0.85, 0.2, length(cc * vec2(1.0, 0.85)));
        col *= mix(1.0 - uVignette, 1.0, v);
        // fine film grain
        col += (h(uv * uRes) - 0.5) * 0.018;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}
