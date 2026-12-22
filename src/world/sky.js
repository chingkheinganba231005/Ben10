import * as THREE from 'three';

// Painterly night sky dome: gradient, glowing horizon, drifting clouds, stars, a moon,
// plus the orbital battle flashes and the falling pod streak for the meteor event.
export class Sky {
  constructor() {
    this.uniforms = {
      uTime: { value: 0 },
      uMoonDir: { value: new THREE.Vector3(-0.35, 0.42, -0.84).normalize() },
      uSunsetDir: { value: new THREE.Vector3(0.75, 0.0, 0.66).normalize() },
      uNight: { value: 0.85 },              // 0 = blue hour, 1 = deep night (the episode opens at night)
      uFlash: { value: 0.0 },               // orbital battle flash
      uFlashDir: { value: new THREE.Vector3(0.3, 0.8, -0.5).normalize() },
      uFireGlow: { value: 0.0 },            // forest-fire glow on the horizon
      uFireDir: { value: new THREE.Vector3(-0.5, 0.0, -0.85).normalize() },
      uDay: { value: 0 },                   // 0 = night, 1 = morning
      uSunDir: { value: new THREE.Vector3(0.62, 0.32, 0.5).normalize() },
      uClear: { value: 0 },                 // by day: 0 = soft morning haze, 1 = clear blue with separate clouds
      uGrey: { value: 0 },                  // only while the sky is captured as ambient light: less blue, or all shade turns navy
      uDusk: { value: 0 },                  // by day: 1 = evening, a low sun with the sky burning around it
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: /* glsl */`
        varying vec3 vDir;
        void main(){
          vDir = normalize(position);
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */`
        varying vec3 vDir;
        uniform float uTime, uNight, uFlash, uFireGlow, uDay, uClear, uDusk, uGrey;
        uniform vec3 uMoonDir, uSunsetDir, uFlashDir, uFireDir, uSunDir;
        float h31(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
          return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
        float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*vn(p); p*=2.03; a*=.5; } return s; }
        float stars(vec3 d){
          vec3 p = d * 260.0; vec3 i = floor(p); vec3 f = fract(p) - 0.5;
          float r = h31(i);
          float s = smoothstep(0.08, 0.0, length(f)) * step(0.965, r);
          float tw = 0.6 + 0.4 * sin(uTime * (1.0 + r * 4.0) + r * 50.0);
          return s * tw * (r - 0.965) * 30.0;
        }
        void main(){
          vec3 d = normalize(vDir);
          float y = d.y;
          // ---- gradient (blue hour) ----
          vec3 zenith = mix(vec3(0.035, 0.06, 0.16), vec3(0.012, 0.02, 0.05), uNight);
          vec3 mid    = mix(vec3(0.12, 0.17, 0.36), vec3(0.03, 0.05, 0.12), uNight);
          vec3 horizon= mix(vec3(0.55, 0.42, 0.52), vec3(0.08, 0.09, 0.16), uNight);
          vec3 col = mix(horizon, mid, smoothstep(-0.02, 0.22, y));
          col = mix(col, zenith, smoothstep(0.2, 0.85, y));
          // warm afterglow where the sun went down
          float sd = max(dot(normalize(vec3(d.x, 0.0, d.z)), uSunsetDir), 0.0);
          float glow = pow(sd, 6.0) * exp(-max(y, 0.0) * 7.0) * (1.0 - uNight * 0.8);
          col += vec3(1.0, 0.45, 0.18) * glow * 0.9 + vec3(0.9, 0.3, 0.35) * pow(sd, 2.0) * exp(-max(y,0.)*3.0) * 0.15 * (1.0 - uNight);
          // stars & milky way
          float starMask = smoothstep(0.02, 0.35, y);
          vec2 mw = vec2(atan(d.x, d.z) * 2.0, d.y * 5.0 + sin(atan(d.x, d.z) * 1.0) * 1.5);
          float band = exp(-pow(d.y * 3.0 - sin(atan(d.x,d.z)*1.3) * 1.2 - 0.6, 2.0)) * fbm(mw * 1.5);
          col += vec3(0.35, 0.38, 0.55) * band * 0.12 * starMask * (0.4 + uNight);
          col += vec3(1.0, 0.97, 0.9) * stars(d) * starMask * (0.55 + 0.45 * uNight);
          // moon
          float md = dot(d, uMoonDir);
          float disc = smoothstep(0.99962, 0.9998, md);
          vec2 mp = vec2(dot(d, normalize(cross(uMoonDir, vec3(0,1,0)))), d.y - uMoonDir.y) * 900.0;
          float crater = fbm(mp * 0.12) * 0.35;
          col = mix(col, vec3(1.0, 0.97, 0.88) * (0.85 - crater), disc);
          col += vec3(0.55, 0.65, 0.95) * pow(max(md, 0.0), 900.0) * 0.6;
          col += vec3(0.35, 0.45, 0.75) * pow(max(md, 0.0), 40.0) * 0.12 + vec3(0.25, 0.32, 0.55) * pow(max(md, 0.0), 6.0) * 0.06; // moon halo
          // clouds (painted, thin, lit by moon & afterglow)
          if (y > 0.0) {
            vec2 cuv = d.xz / (y + 0.12) * 1.4 + vec2(uTime * 0.006, uTime * 0.002);
            float c = fbm(cuv) * 1.1 - 0.35 + fbm(cuv * 3.1 + 7.0) * 0.25;
            c = smoothstep(0.08, 0.6, c) * smoothstep(0.0, 0.25, y);
            vec3 cc = mix(vec3(0.16, 0.18, 0.3), vec3(0.62, 0.42, 0.45), pow(sd, 3.0) * (1.0 - uNight));
            cc += vec3(0.3, 0.35, 0.5) * pow(max(md, 0.0), 12.0);
            cc = mix(cc, cc * 0.35, uNight);
            col = mix(col, cc, c * 0.75);
          }
          // orbital battle flashes
          float fd = max(dot(d, uFlashDir), 0.0);
          col += vec3(0.55, 1.0, 0.5) * pow(fd, 30.0) * uFlash * 2.0 + vec3(0.6, 0.9, 1.0) * pow(fd, 4.0) * uFlash * 0.25;
          // forest fire glow
          float ff = max(dot(normalize(vec3(d.x, 0.0, d.z)), uFireDir), 0.0);
          col += vec3(1.0, 0.35, 0.08) * pow(ff, 3.0) * exp(-max(y, 0.0) * 5.0) * uFireGlow;
          // below horizon: dark forest silhouette tone
          col = mix(col, vec3(0.02, 0.03, 0.045), smoothstep(0.0, -0.08, y));
          // ---- morning: clear blue sky, a low sun with a warm halo near the horizon, white painted clouds ----
          if (uDay > 0.001) {
            vec3 dc = mix(vec3(0.78, 0.84, 0.9), vec3(0.42, 0.6, 0.9), smoothstep(-0.02, 0.28, y));
            dc = mix(dc, vec3(0.16, 0.34, 0.78), smoothstep(0.28, 0.95, y));
            if (uClear > 0.0) {
              vec3 cl = mix(vec3(0.50, 0.66, 0.86), vec3(0.20, 0.41, 0.80), smoothstep(0.0, 0.30, y)); cl = mix(cl, vec3(0.055, 0.17, 0.52), smoothstep(0.25, 1.0, y)); dc = mix(dc, cl, uClear);
            }
            float sdn = max(dot(d, uSunDir), 0.0);
            vec3 sh = normalize(vec3(uSunDir.x, 0.0, uSunDir.z));
            float sa0 = dot(normalize(vec3(d.x, 0.0, d.z)), sh), sa = max(sa0, 0.0);
            if (uDusk > 0.0) { // gold at the sun, rose further round, violet-blue opposite and overhead
              float w = sa0 * 0.5 + 0.5, up = max(y, 0.0);
              vec3 low = mix(vec3(0.42, 0.34, 0.46), vec3(1.0, 0.52, 0.22), smoothstep(0.35, 1.0, w)), mid2 = mix(vec3(0.30, 0.29, 0.47), vec3(0.78, 0.42, 0.36), smoothstep(0.3, 1.0, w)), hi2 = mix(vec3(0.075, 0.10, 0.27), vec3(0.20, 0.18, 0.34), w);
              vec3 du = mix(mix(low, mid2, smoothstep(0.0, 0.20, up)), hi2, smoothstep(0.12, 0.80, up)); dc = mix(dc, du, uDusk);
            }
            dc += vec3(1.0, 0.62, 0.32) * pow(sa, 5.0) * exp(-max(y, 0.0) * 5.0) * 0.4 * (1.0 - 0.75 * uClear * (1.0 - uDusk));
            dc += vec3(1.0, 0.9, 0.7) * pow(sdn, 14.0) * 0.35 + vec3(1.2, 1.1, 0.95) * smoothstep(0.9993, 0.9997, sdn) * 3.0;
            if (y > 0.0) {
              vec2 cuv = d.xz / (y + 0.12) * 1.4 + vec2(uTime * 0.006, uTime * 0.002);
              float c = fbm(cuv) * 1.1 - 0.35 + fbm(cuv * 3.1 + 7.0) * 0.25;
              c = smoothstep(0.1 + 0.16 * uClear, 0.62 - 0.08 * uClear, c) * smoothstep(0.0, 0.25 - 0.12 * uClear, y);
              float lit = 0.8 + 0.2 * fbm(cuv * 2.0 + 3.0);
              vec3 cw = mix(vec3(0.72, 0.76, 0.84), vec3(1.0, 0.97, 0.92), lit) + vec3(1.0, 0.7, 0.45) * pow(sdn, 6.0) * 0.4;
              cw = mix(cw, mix(vec3(0.34, 0.27, 0.40), vec3(1.05, 0.56, 0.36), smoothstep(0.1, 0.95, sa0 * 0.5 + 0.5)) * (0.72 + 0.4 * lit), uDusk);
              dc = mix(dc, cw, c * 0.85);
            }
            dc = mix(dc, vec3(0.28, 0.33, 0.3), smoothstep(0.0, -0.08, y));
            col = mix(col, dc, uDay);
          }
          col = mix(col, dot(col, vec3(0.30, 0.50, 0.20)) * vec3(1.08, 1.0, 0.90), uGrey);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), mat);
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'sky';
  }
  update(t, camPos) {
    this.uniforms.uTime.value = t;
    this.mesh.position.copy(camPos);
  }
}
