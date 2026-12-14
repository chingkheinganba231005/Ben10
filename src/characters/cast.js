import { BEN_FIDGETS } from './character.js';

// The human cast: model files and the per-body settings Character needs (shared by the game and the animation browser).
export const CAST = {
  ben: { file: 'ben_tennyson.vrm', cfg: { name: 'Ben', height: 1.36, fullHeight: true, armIK: true, seatOff: 0.06, headLevel: {}, neckBack: 0.03, ikTweak: { crossArms: { left: { at: [-0.12, -0.32, 1.5], elbow: [1.15, -0.45, 1.25] }, right: { onArm: { t: 0.82 } } } }, armHang: 0.24, groundSnap: true, kneeEase: [0.5, 0.35], stance: 0.05, walkStride: 2.2, jogAt: 2.6, idleLegs: 0.7, anim: { fidgets: BEN_FIDGETS } } },
  gwen: { file: 'gwen_tennyson.vrm', cfg: { name: 'Gwen', height: 1.38, fullHeight: true, armIK: true, chestDepth: 0.085, seatOff: 0.06, seatBack: -0.05, headLevel: {}, armHang: 0.06, groundSnap: true, kneeEase: [0.35, 0.2], anim: { idle: 'Idle_Loop' } } },
  max: { file: 'grandpa_max.vrm', cfg: { name: 'Grandpa Max', height: 1.8, fullHeight: true, stance: 0.24, idleLegs: 0.85, runTwist: 0.3, armHang: 0.12, armIK: true, chestDepth: 0.2, seatOff: 0.07, stoolBack: 0.14, headLevel: {}, groundSnap: true, kneeEase: [0.35, 0.15] } },
};
