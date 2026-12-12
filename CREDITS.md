# Credits & licenses

This is an **unofficial, non-commercial fan project**. *Ben 10*, its characters and story are © Cartoon Network / Warner Bros. Discovery. All dialogue in this game is an original paraphrase written for this fan retelling. The Ben, Gwen and Grandpa Max character models were supplied by the project owner from a fan-shared model pack and are not original to this project (see below); everything else listed here is free / open licensed.

## Characters (3D)
| Asset | Used for | Author | License |
|---|---|---|---|
| `ben_tennyson.vrm`, `gwen_tennyson.vrm`, `grandpa_max.vrm` | Ben, Gwen, Grandpa Max | Models from the fan-shared "Ben 10 Hero Time 3D model pack" (DeviantArt, cameroncarson) supplied by the project owner — original archive kept in `public/assets/characters/` | Not open licensed; Ben 10 characters © Cartoon Network. Auto-rigged and converted to VRM for this project by `tools/rig/` |
| `heatblast.vrm` (from `heatblast.glb`) | Heatblast | ["Heatblast" by zakariya6878](https://sketchfab.com/3d-models/heatblast-820a15e5fdfc4b62a64208d2338af33c) on Sketchfab, supplied by the project owner | CC-BY-4.0; Ben 10 characters © Cartoon Network. Re-oriented, T-posed and converted to VRM by `tools/rig/remap.py` + `tovrm.py` |
| `vilgax.vrm` (from `vilgax_ben_10_protector_of_earth.glb`) | Vilgax | ["Vilgax [ben 10 protector of earth]" by eternity3DDesign](https://sketchfab.com/3d-models/vilgax-ben-10-protector-of-earth-735ed5872ab14ae6a68bde789c8502f5) on Sketchfab, supplied by the project owner | CC-BY-4.0; Ben 10 characters © Cartoon Network. Auto-rigged and converted to VRM by `tools/rig/` |
| `pill_box_postal_anon_mechdroid.glb` | Vilgax's drones | ["Pill Box Postal Anon Mechdroid" by JohnnySix](https://sketchfab.com/3d-models/pill-box-postal-anon-mechdroid-1f8b681f6d25429ea4ef046532db2660) on Sketchfab, supplied by the project owner | CC-BY-4.0 |
| `wildmutt_ben_10_vilgax_attacks_fan_model.glb` | Wildmutt | ["Wildmutt (Ben 10: Vilgax Attacks fan model)" by TacticalNerd1963](https://sketchfab.com/3d-models/wildmutt-ben-10-vilgax-attacks-fan-model-1554c9e1fbe84dfa941ef6f7e697fe7e) on Sketchfab, supplied by the project owner | CC-BY-4.0; Ben 10 characters © Cartoon Network |
| `xlr8_-ben_10.glb` | XLR8 | ["XLR8 -Ben 10" by Nathan_zica](https://sketchfab.com/3d-models/xlr8-ben-10-4eb0c3c9eaa04fe6872504d94bec59e7) on Sketchfab, supplied by the project owner | CC-BY-4.0; Ben 10 characters © Cartoon Network |
| `diamondhead_-_ben_10.glb` | Diamondhead | ["Diamondhead - Ben 10" by thanhtp](https://sketchfab.com/3d-models/diamondhead-ben-10-14d80a6b70ce4732b35a6bf88899f2cc) on Sketchfab, supplied by the project owner | CC-BY-4.0; Ben 10 characters © Cartoon Network |
| `cash.vrm`, `jt.vrm` | Stand-ins for Cash and J.T. (hair / hoodie re-coloured at runtime) | VRoid Project (pixiv) samples "Sakurada Fumiriya" and "HairSample_Male" | CC0 — via [OpenGameArt "VRoid Studio CC0 models"](https://opengameart.org/content/vroid-studio-cc0-models); textures downscaled to 512 px |
| `earth.glb` (not used in game: its 1024 px maps are smaller than the Earth textures already in use) | — | ["Earth" by AirStudios](https://sketchfab.com/3d-models/earth-5f9c35be31a047928eace8b415a8ee3a) on Sketchfab, supplied by the project owner | CC-BY-4.0 |
| `ben_10_heatblast.glb` (not used in game) | — | ["Ben 10 Heatblast" by alnmathew](https://sketchfab.com/3d-models/ben-10-heatblast-5c58d812347a4ee09f9ee2b8bc42518b) on Sketchfab | CC-BY-4.0 |

Textures inside the VRM files were downscaled to 1024 px for mobile. The VRoid samples used earlier (`AvatarSample_D.vrm`, `Base_Male.vrm`) are no longer part of the game.

## Environment (3D models, textures, HDRI) — all CC0 from [Poly Haven](https://polyhaven.com)
- Models: `stone_fire_pit`, `wooden_picnic_table`, `folding_wooden_stool`, `wooden_lantern_01`, `metal_jerrycan`, `tree_stump_01`, `rock_moss_set_01`, `rock_moss_set_02`, `fern_02`, `shrub_03`, `dry_branches_medium_01`, `dead_tree_trunk`
- Textures: `forest_ground_04`, `forest_leaves_04`, `dirt_floor`, `burned_ground_01`, `pine_bark`
- HDRI: `moonlit_golf`

## Space (prologue)
- Earth day, night-lights, specular and cloud maps (`public/assets/textures/space/`): NASA imagery (Blue Marble / Earth at Night, public domain), in the downscaled versions shipped with the [three.js examples](https://github.com/mrdoob/three.js/tree/r180/examples/textures/planets) (MIT).
- The warship, courier ship, stars and Milky Way are built procedurally in `src/game/space.js`.

## Trees
- [EZ-Tree](https://github.com/dgreenheck/ez-tree) procedural tree generator by Daniel Greenheck — MIT (bark & leaf textures bundled with the library).

## Sound
| File | Source | License |
|---|---|---|
| `campfire.mp3` | "Fireplace Sound loop" — OpenGameArt | CC0 |
| `crickets.mp3` | "Crickets Ambient Noise - loopable" — OpenGameArt | CC0 |
| `birds.mp3` | "Ambient Bird Sounds" by isaiah658 — OpenGameArt | CC0 |
| `explosion.mp3` | "Synthesized explosion" — OpenGameArt | CC0 |
| `fireball.mp3`, `flame_burst.mp3`, `flame_roar.mp3`, `flame_loop.mp3` | "Fire Staff Sound Effects" by LEGIT Audio — OpenGameArt | CC0 |

| `step_leaves1/2.mp3`, `step_dirt1/2.mp3` | "Different steps on wood, stone, leaves, gravel and mud" by TinyWorlds — OpenGameArt | CC0 |
| `omni_transform.mp3`, `omni_beep1-3.mp3` | "50 CC0 Sci-Fi SFX" by rubberduck — OpenGameArt | CC0 |
| `plasma_shot1-3.mp3`, `plasma_heavy.mp3` | "Sci-Fi Pack Vol 1" by **JC Sounds** (https://opengameart.org/content/jc-sounds-sci-fi-pack-vol-1), trimmed and faded | CC-BY 4.0 — credit: JC Sounds |
| `meteor_rumble.mp3` | "rumble fx" by cinameng — OpenGameArt | CC0 |
| `roar.mp3` | "CC0 Deep Monster Roar" — OpenGameArt (trimmed) | CC0 |
| `wood_break.mp3`, `rock_break.mp3`, `crystal_break.mp3`, `crystal_shot.mp3` | "75 CC0 breaking / falling / hit sfx" — OpenGameArt | CC0 |
| `whoosh.mp3` | "Air whoosh" by pyranostudios — OpenGameArt | CC0 |
| `rv_engine.wav`, `rv_engine_off.mp3`, `rv_brake.mp3`, `rv_door.mp3` | "Car Sound Effects Pack" by GGBotNet — OpenGameArt (engine loop trimmed into a seamless loop) | CC0 |
| `ship_engine.wav` | "Rocket Engine" by theMinesAreShakin — OpenGameArt (made loopable) | CC0 |

## Music
| File | Track | Author | License |
|---|---|---|---|
| `music_calm.mp3` | "Alone with the Stars" | Tsorthan Grove — OpenGameArt | CC0 |
| `music_mystery.mp3` | "Pondering the Cosmos" (first 2½ minutes) | Ruskerdax — OpenGameArt | CC0 |
| `music_action.mp3` | "Battle Theme A" | cynicmusic — OpenGameArt | CC0 |

## Animation
- Motion-capture clips from the [Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html) and [Universal Animation Library 2](https://quaternius.com/packs/universalanimationlibrary2.html) by Quaternius — CC0. Retargeted to the VRM characters by `tools/retarget.py` (output in `public/assets/anim/`).

## Code libraries
- [three.js](https://threejs.org) — MIT
- [@pixiv/three-vrm](https://github.com/pixiv/three-vrm) — MIT
- [Vite](https://vitejs.dev) — MIT
