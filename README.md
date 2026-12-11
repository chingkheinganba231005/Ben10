# Ben 10 — *And Then There Were 10* (fan game, scene 1)

An unofficial, non-commercial open-world fan retelling of the original *Ben 10* story, built in the browser with three.js.
Anime-style characters (VRM / MToon toon shading) sit in a realistic, PBR-textured forest at blue hour, with a painterly colour grade.

> This is the first **vertical slice**, meant to be reviewed before story and mechanics are built out one piece at a time.

## What's in scene 1
1. **Intro cutscene.** The camp at dusk: Grandpa Max cooks his weird food, Gwen blogs, and Ben sulks.
2. **Firewood.** Gather 3 bundles around the clearing. You can also talk to Gwen and Max.
3. **Forest trail.** Walk the trail until green flashes light up the sky and something crashes in the woods.
4. **Crash site.** A smoking crater with an alien pod. The pod opens and the Omnitrix jumps onto Ben's wrist.
5. **Transformation.** Press the dial for a hologram, a green flash, and **Heatblast**.
6. **Powers.** Throw fireballs and hover on flames. Set the fallen logs alight, and the forest catches fire.
7. **Timeout.** The Omnitrix beeps red, Ben changes back, and it's *To be continued…* After that, free roam.

## Controls
| | Keyboard / mouse | Xbox controller | Touch (iPad / phone) |
|---|---|---|---|
| Move | WASD / arrows | Left stick | Left thumb (floating joystick) |
| Camera | Mouse (click to lock) | Right stick | Drag on right half |
| Sprint | Shift | Click left stick (toggle) | » button (toggle) |
| Jump / hover | Space (hold to hover as Heatblast) | A | ⤒ |
| Interact | E | X | ✋ |
| Omnitrix | F | Y | ⌚ |
| Fireball | Left click / Q | RT / RB | 🔥 |
| Advance dialog | Enter / Space / click | A | Tap |
| Skip cutscene | Hold Esc | Hold Start | Tap & hold |

On iPad the game asks for fullscreen when you press Start, and there is a ⛶ button in the HUD. On iPhone, use *Share → Add to Home Screen* to get true fullscreen through the web-app manifest.

## Run locally
```bash
npm install
npm run dev        # http://localhost:5173  (also reachable from an iPad on the same Wi-Fi)
npm run build      # production build in dist/
```
Add `?q=0.6` to the URL to force the lighter quality preset; mobile devices pick it automatically. Resolution also adapts on its own when the frame rate drops.

## Deploy
`.github/workflows/pages.yml` builds and deploys to **GitHub Pages** on every push to `main`. To use it, enable it once under *Settings → Pages → Source: GitHub Actions*.

## Project layout
```
src/
  core/        input (kb/mouse, gamepad, touch), audio (samples + synth + generative score), asset loading, noise
  world/       terrain (heightmap + splat-blended PBR ground + crater), sky, forest/grass, RV, pod, layout
  characters/  VRM character (recolouring, procedural animation, face), Omnitrix, Heatblast
  fx/          particle pools (fire, smoke, embers)
  game/        player controller, camera rig, cutscene director, story/missions, HUD
public/assets/ models, textures, HDRI, VRM characters, sounds (see CREDITS.md)
```

### Swapping in better character models
Characters are plain `.vrm` files, so you can design exact Ben, Gwen and Max look-alikes in the free **VRoid Studio**, export them as VRM, and drop them into `public/assets/characters/`. The file names and per-character recolour rules are in `src/main.js`.

See [CREDITS.md](CREDITS.md) for every asset and its license.
