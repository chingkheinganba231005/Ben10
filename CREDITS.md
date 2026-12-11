# Credits & licenses

This is an **unofficial, non-commercial fan project**. *Ben 10*, its characters and story are © Cartoon Network / Warner Bros. Discovery. All dialogue in this game is an original paraphrase written for this fan retelling. No assets from official Ben 10 shows or games are used.

## Characters (3D)
| Asset | Used for | Author | License |
|---|---|---|---|
| `Base_Male.vrm` (VRoid sample) | Ben, Grandpa Max, Heatblast (re-colored / re-shaded at runtime) | VRoid Project (pixiv) | CC0 — via [OpenGameArt "VRoid Studio CC0 models"](https://opengameart.org/content/vroid-studio-cc0-models) |
| `AvatarSample_D.vrm` (VRoid sample "Sendagaya Shibu") | Gwen (re-colored at runtime) | VRoid Project (pixiv) | VRoid Hub conditions: everyone may use, modify, redistribute, commercial use allowed, credit unnecessary |

Textures inside the VRM files were downscaled to 1024 px for mobile.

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
| `explosion.mp3` | "Synthesized explosion" — OpenGameArt | CC0 |
| `fireball.mp3`, `flame_burst.mp3`, `flame_roar.mp3`, `flame_loop.mp3` | "Fire Staff Sound Effects" by LEGIT Audio — OpenGameArt | CC0 |

| `step_leaves1/2.mp3`, `step_dirt1/2.mp3` | "Different steps on wood, stone, leaves, gravel and mud" by TinyWorlds — OpenGameArt | CC0 |
| `omni_transform.mp3`, `omni_beep1-3.mp3` | "50 CC0 Sci-Fi SFX" by rubberduck — OpenGameArt | CC0 |
| `plasma_shot1-3.mp3`, `plasma_heavy.mp3` | "Sci-Fi Pack Vol 1" by **JC Sounds** (https://opengameart.org/content/jc-sounds-sci-fi-pack-vol-1), trimmed and faded | CC-BY 4.0 — credit: JC Sounds |
| `meteor_rumble.mp3` | "rumble fx" by cinameng — OpenGameArt | CC0 |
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
