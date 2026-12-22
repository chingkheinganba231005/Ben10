// Bark and leaves of the generated trees as compressed pictures (made with tools/ktx/encode.mjs). The tree generator carries
// its own copies inside its code; these take their place before anything is sent to the graphics chip.
import { loadKTX } from '../core/ktx.js';

const NAMES = [...['oak', 'birch', 'pine'].flatMap((t) => [`bark_${t}_d`, `bark_${t}_n`, `bark_${t}_a`]), ...['oak', 'ash', 'aspen', 'pine'].map((t) => `leaf_${t}`)];
const T = {}; let P = null;
/** Load them all (once); makeTreeVariant uses them from then on. */
export const loadTreeTextures = () => (P ||= Promise.all(NAMES.map(async (n) => { T[n] = await loadKTX(`./assets/textures/trees/${n}.ktx2`, { aniso: 2, repeat: !n.startsWith('leaf') }); })));
/** All of them (the city's trees use the forest's). */
export const treePictures = () => Object.values(T);
/** The compressed picture for one of the generator's, repeated the way the generator wants it. */
export const treeTex = (name, own) => { const t = T[name]; if (!t || !own) return own; t.repeat.copy(own.repeat); return t; };
/** A solid spot on each leaf picture (found when they were made), for the wood that shares its material in the shadow mesh. */
export const SOLID = { oak: [.578, .672], ash: [.484, .359], aspen: [.484, .766], pine: [.422, .141], street: [.109, .422] };
