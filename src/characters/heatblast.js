import * as THREE from 'three';
import { Character } from './character.js';

// Heatblast: a living magma-rock body with glowing fissures and a crown of fire.
export const lavaUniforms = { uTime: { value: 0 }, uHeat: { value: 1 } };

function lavaMaterial(src) {
  const m = new THREE.MeshStandardMaterial({ color: 0x2a1610, roughness: 0.82, metalness: 0.05, emissive: 0xffffff, emissiveIntensity: 1 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = lavaUniforms.uTime; sh.uniforms.uHeat = lavaUniforms.uHeat;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vBind; uniform float uTime, uHeat;
        vec3 h33(vec3 p){ p = vec3(dot(p,vec3(127.1,311.7,74.7)), dot(p,vec3(269.5,183.3,246.1)), dot(p,vec3(113.5,271.9,124.6))); return fract(sin(p)*43758.5453123); }
        // returns distance to the nearest cell edge (F2-F1)
        float cells(vec3 p){
          vec3 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
          for (int x=-1;x<=1;x++) for (int y=-1;y<=1;y++) for (int z=-1;z<=1;z++){
            vec3 g = vec3(float(x),float(y),float(z)); vec3 o = h33(i+g);
            vec3 r = g + o - f; float d = dot(r,r);
            if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
          }
          return sqrt(d2) - sqrt(d1);
        }`)
      .replace('#include <map_fragment>', `
        vec3 bp = vBind * 6.5;
        float e = cells(bp + vec3(0.0, -uTime * 0.15, 0.0));
        float e2 = cells(bp * 2.3 + 11.0);
        float crack = 1.0 - smoothstep(0.03, 0.16, e);
        float fine = (1.0 - smoothstep(0.02, 0.08, e2)) * 0.5;
        float pulse = 0.75 + 0.25 * sin(uTime * 3.0 + vBind.y * 12.0);
        float heat = clamp(crack + fine * (1.0 - crack), 0.0, 1.0) * pulse * uHeat;
        float plate = smoothstep(0.1, 0.5, e);
        diffuseColor.rgb = mix(vec3(0.07, 0.035, 0.025), vec3(0.22, 0.1, 0.06), plate * (0.5 + 0.5 * fract(sin(floor(e*20.0))*100.0)));
      `)
      .replace('#include <emissivemap_fragment>', `
        vec3 hot = mix(vec3(1.0, 0.18, 0.02), vec3(1.0, 0.75, 0.25), heat * heat);
        totalEmissiveRadiance = hot * heat * 2.3;
        // molten rim glow
        float fres = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 3.0);
        totalEmissiveRadiance += vec3(1.0, 0.35, 0.05) * fres * 0.55 * uHeat;
      `);
  };
  m.customProgramCacheKey = () => 'lava';
  return m;
}

export function makeHeatblast(vrm) {
  const ch = new Character(vrm, {
    name: 'Heatblast', height: 1.72, headScale: 1.0,
    look: [{ match: 'Hair', hide: true }, { match: 'Tie', hide: true }],
  });
  const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.2, 1.2) });
  const lava = new Map();
  ch.replaceMaterials((m, o) => {
    const n = m.name || '';
    if (n.includes('EyeWhite') || n.includes('EyeIris') || n.includes('EyeHighlight')) return eyeMat;
    if (n.includes('Eyeline') || n.includes('Eyelash') || n.includes('Brow') || n.includes('EyeExtra')) { o.visible = n.includes('Brow') ? false : o.visible; return new THREE.MeshBasicMaterial({ color: 0x1a0804, map: m.map, transparent: true, alphaTest: 0.4 }); }
    if (!lava.has('l')) lava.set('l', lavaMaterial(m));
    return lava.get('l');
  });
  ch.vrm.scene.traverse((o) => { if (o.isMesh && /Hair|Tie/.test(o.material?.name || '')) o.visible = false; });
  ch.isHeatblast = true;
  return ch;
}

/** Emit Heatblast's crown fire & body embers. */
export function emitHeatblastFlames(ch, particles, dt, intensity = 1) {
  const head = ch.boneWorld('head', _h);
  const up = _u.set(0, 1, 0);
  ch._flameAcc = (ch._flameAcc || 0) + dt * 70 * intensity;
  while (ch._flameAcc > 1) {
    ch._flameAcc -= 1;
    const p = _p.copy(head).addScaledVector(up, 0.14);
    particles.fire.spawn({
      pos: { x: p.x + (Math.random() - 0.5) * 0.18, y: p.y + Math.random() * 0.05, z: p.z + (Math.random() - 0.5) * 0.18 },
      vel: { x: (Math.random() - 0.5) * 0.3, y: 1.6 + Math.random() * 1.6, z: (Math.random() - 0.5) * 0.3 },
      life: 0.35 + Math.random() * 0.35, size: [0.75, 0.15], color: [3, 1.8, 0.6], color2: [1.6, 0.3, 0.04],
      alpha: [1, 0], drag: 2.5, buoyancy: 2.5, spin: 3, turb: 2,
    });
    if (Math.random() < 0.25) {
      const b = ['leftHand', 'rightHand', 'leftShoulder', 'rightShoulder', 'leftLowerArm', 'rightLowerArm'][Math.floor(Math.random() * 6)];
      const q = ch.boneWorld(b, _p);
      particles.fire.spawn({ pos: q, vel: { x: 0, y: 0.8, z: 0 }, life: 0.3, size: [0.35, 0.05], color: [3, 1.5, 0.5], color2: [1.4, 0.2, 0.03], alpha: [0.8, 0], drag: 2, buoyancy: 1.5, spin: 3 });
    }
    if (Math.random() < 0.15) particles.ember(head, 0.8);
  }
}
const _h = new THREE.Vector3(), _u = new THREE.Vector3(), _p = new THREE.Vector3();
