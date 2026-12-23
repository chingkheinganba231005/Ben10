import { BEN_FIDGETS } from './character.js';

// The human cast: model files (rigged by tools/rig2), whose recorded movement each of them moves with (motion.js) and the
// few per-body settings Character needs. Shared by the game, the animation browser and the motion lab.
//   motion: movement set, public/assets/anim/moves_*   move: { calm: size of the arm swing, gapMove: feet apart when walking (hip widths) }
// where a stout man's hands go when he puts them on his hips
const SIDE = { waist: [0.2, 0.14], F: [-0.3, -0.55, 0.6] }, MAX_HIPS = { left: SIDE, right: SIDE };

export const CAST = {
  ben: { file: 'ben_tennyson.vrm', motion: 'm1', move: { calm: 0.88 }, cfg: { name: 'Ben', style: 'restless', height: 1.36, fullHeight: true, armIK: true, seatOff: 0.06, headLevel: {}, anim: { fidgets: BEN_FIDGETS } } },
  gwen: { file: 'gwen_tennyson.vrm', motion: 'f1', move: { calm: 0.5 }, cfg: { name: 'Gwen', style: 'composed', height: 1.38, fullHeight: true, armIK: true, chestDepth: 0.085, seatOff: 0.06, seatBack: -0.05, headLevel: {} } },
  max: { file: 'grandpa_max.vrm', motion: 'm2', move: { calm: 0.75, gapMove: 0.98 }, cfg: { name: 'Grandpa Max', style: 'weighty', height: 1.8, fullHeight: true, armIK: true, chestDepth: 0.2, seatOff: 0.07, stoolBack: 0.14, headLevel: {},
    ikTweak: { handsHips: MAX_HIPS, hipTouch: MAX_HIPS } } }, // his hands rest on the sides of the belly, fingers forward
};
