import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';

export class Assets {
  constructor(renderer, onProgress) {
    this.renderer = renderer;
    this.manager = new THREE.LoadingManager();
    this.manager.onProgress = (url, loaded, total) => onProgress?.(loaded / total, url);
    this.gltf = new GLTFLoader(this.manager);
    this.vrmLoader = new GLTFLoader(this.manager);
    this.vrmLoader.register((p) => new VRMLoaderPlugin(p));
    this.tex = new THREE.TextureLoader(this.manager);
    this.rgbe = new RGBELoader(this.manager);
    this.models = {}; this.textures = {};
    this.maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  }

  async model(name) {
    if (this.models[name]) return this.models[name];
    const g = await this.gltf.loadAsync(`./assets/models/${name}/${name}.gltf`);
    g.scene.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true;
        const m = o.material;
        if (m.map) m.map.anisotropy = this.maxAniso;
      }
    });
    this.models[name] = g.scene;
    return g.scene;
  }

  async texture(file, srgb = true, repeat = true) {
    const t = await this.tex.loadAsync(`./assets/textures/${file}`);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = this.maxAniso;
    return t;
  }

  async pbr(name) {
    const [d, n] = await Promise.all([this.texture(`${name}_diff.jpg`), this.texture(`${name}_nor.jpg`, false)]);
    return { d, n };
  }

  async pbrFull(name) {
    const [d, n, arm] = await Promise.all([this.texture(`${name}_diff.jpg`), this.texture(`${name}_nor.jpg`, false), this.texture(`${name}_arm.jpg`, false)]);
    return { d, n, arm };
  }

  async hdri(name) {
    const t = await this.rgbe.loadAsync(`./assets/hdri/${name}.hdr`);
    t.mapping = THREE.EquirectangularReflectionMapping;
    return t;
  }

  async vrm(file) {
    const g = await this.vrmLoader.loadAsync(`./assets/characters/${file}`);
    const vrm = g.userData.vrm;
    VRMUtils.removeUnnecessaryVertices(g.scene);
    VRMUtils.combineSkeletons?.(g.scene);
    VRMUtils.rotateVRM0(vrm);
    vrm.scene.traverse((o) => { o.frustumCulled = false; if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
    return vrm;
  }
}
