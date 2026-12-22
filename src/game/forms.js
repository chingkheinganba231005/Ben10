// Every form the player can take: loading them on demand, and what the form wheel shows about them.
import { loadAlien } from '../characters/aliens.js';
import { makeHoloTexture } from '../characters/omnitrix.js';

/** Wheel order, clockwise from the top. stats: speed, power, armour (0–5). */
export const FORM_INFO = [
  { id: 'heatblast', name: 'Heatblast', icon: 'flame', color: '#ff8b3d', text: 'Throws fire, hovers on flames', stats: [3, 4, 2] },
  { id: 'wildmutt', name: 'Wildmutt', icon: 'claws', color: '#f2a54c', text: 'Pounces and smashes', stats: [4, 3, 3] },
  { id: 'diamondhead', name: 'Diamondhead', icon: 'crystal', color: '#6fe8cf', text: 'Fires crystal shards', stats: [2, 4, 5] },
  { id: 'xlr8', name: 'XLR8', icon: 'speed', color: '#62b4ff', text: 'Runs faster than any car', stats: [5, 2, 1] },
  { id: 'greymatter', name: 'Grey Matter', icon: 'bulb', color: '#c3d0d6', text: 'Tiny; short-circuits machines', stats: [1, 1, 1] },
  { id: 'fourarms', name: 'Four Arms', icon: 'fist', color: '#ff5d4c', text: 'Punches cars across the street', stats: [2, 5, 4] },
  { id: 'stinkfly', name: 'Stinkfly', icon: 'wings', color: '#b9e24d', text: 'Flies and spits slime', stats: [4, 2, 2] },
];
export const infoOf = (id) => FORM_INFO.find((f) => f.id === id);

/** Load one form (once) and register it with the player, hidden until it's used. */
export function loadForm(g, name) {
  const P = (g._forms ||= {});
  return (P[name] ||= (async () => {
    if (g.player.forms[name]) return g.player.forms[name];
    const c = name === 'stinkfly' ? await (await import('../characters/stinkfly.js')).loadStinkfly(g.assets) : await loadAlien(g.assets, name);
    g.scene.add(c.root); c.root.visible = false; g.player.addForm(name, c);
    try { (g.holoTex ||= {})[name] = makeHoloTexture(g.renderer, c.root); } catch (e) { console.warn('holo', e); }
    return c;
  })());
}
export const loadForms = (g, names = FORM_INFO.map((f) => f.id)) => Promise.all(names.map((n) => loadForm(g, n)));
