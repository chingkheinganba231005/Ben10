# Ben 10 — *And Then There Were 10* (fan game, scene 1)

An unofficial, non-commercial open-world fan retelling of the original *Ben 10* story, built in the browser with three.js.
Anime-style characters (VRM / MToon toon shading) sit in a realistic, PBR-textured forest at night, with a painterly colour grade. Characters move with motion-capture animation.

**▶ Play it in your browser: https://chingkheinganba231005.github.io/Ben10/** (desktop, iPad / phone, or Xbox controller)

![The campsite at night: the Rust Bucket, the campfire, Gwen at the picnic table and Grandpa Max roasting sausages](docs/media/camp.jpg)

| | |
|---|---|
| ![Prologue: a courier ship over the night side of Earth](docs/media/space_courier.jpg) | ![Prologue: the warship's beam](docs/media/space_battle.jpg) |
| ![The pod burning through the atmosphere](docs/media/space_reentry.jpg) | ![The Rust Bucket driving to camp with its headlights on](docs/media/drive.jpg) |
| ![Grandpa Max roasting sausages by the fire](docs/media/max_fire.jpg) | ![The crash site in the woods](docs/media/crater.jpg) |
| ![The Omnitrix on Ben's wrist](docs/media/omnitrix.jpg) | ![Heatblast](docs/media/heatblast.jpg) |

| Walking around camp | The pod's fall | The night drive |
|---|---|---|
| ![Ben walking around the campsite](docs/media/camp_walk.webp) | ![The pod falling to Earth](docs/media/pod.webp) | ![The Rust Bucket on the forest road](docs/media/drive.webp) |

*Captured in-game, no editing.*

> This is the first **vertical slice**, meant to be reviewed before story and mechanics are built out one piece at a time.

## What's in scene 1
0. **Prologue** (hold Esc / Start / tap-and-hold to skip it). A cold open in orbit above Earth: a small courier ship runs from a huge warship, launches a pod towards the night side of the planet and is destroyed; the pod burns down through the atmosphere. Then the title card, and the Rust Bucket's night drive to the campsite with opening credits.
1. **Intro cutscene.** The camp later that night: Grandpa Max roasts sausages on a stick by the fire, Gwen blogs, and Ben sulks.
2. **Firewood.** Gather 3 bundles around the clearing. You can also talk to Gwen and Max.
3. **Forest trail.** Walk the trail until green flashes light up the sky and something crashes in the woods.
4. **Crash site.** A smoking crater with an alien pod. The pod opens and the Omnitrix jumps onto Ben's wrist.
5. **Transformation.** Press the dial for a hologram, a green flash, and **Heatblast**.
6. **Powers.** Aim with the reticle, throw fireballs and hover on flames. Set the fallen logs alight, and the forest catches fire.
7. **Timeout.** The Omnitrix beeps red, Ben changes back, and it's *To be continued…* After that, free roam.

## Controls
| | Keyboard / mouse | Xbox controller | Touch (iPad / phone) |
|---|---|---|---|
| Move (walk) | WASD / arrows | Left stick | Left thumb (floating joystick) |
| Camera | Mouse (click to lock) | Right stick | Drag anywhere outside the joystick |
| Run | Hold Shift | Click left stick (toggle) | Sprint button (toggle) |
| Jump / hover | Space (hold to hover as Heatblast) | A | Swipe up |
| Interact | E | X | Tap the screen |
| Omnitrix | F | Y | Omnitrix dial (appears once Ben has the watch) |
| Fireball | Left click / Q (aims at the reticle) | RT / RB (aims at the reticle) | Tap where you want it to go |
| Advance dialog | Enter / Space / click | A | Tap |
| Skip cutscene | Hold Esc | Hold Start | Tap & hold |

On touch screens only the joystick and the sprint button are shown; everything else is a tap or a swipe. Use the Fullscreen button on the title screen. On iPhone, use *Share → Add to Home Screen* to get true fullscreen through the web-app manifest.

### Voices
Dialogue is spoken with your device's built-in text-to-speech voices, a different voice for each character. It's a stand-in until there's real voice acting; turn it off with **Voices** on the title screen.

### Graphics settings
The title screen has a **Graphics** button (Performance / Balanced / Quality; tablets and phones start on Balanced) and an **FPS meter** toggle. Add `?gfx=performance` or `?fps` to the URL to set them directly. The resolution adapts within the preset's limits when the frame rate drops.

## Run locally
```bash
npm install
npm run dev        # http://localhost:5173  (also reachable from an iPad on the same Wi-Fi)
npm run build      # production build in dist/
```

## Deploy
`.github/workflows/pages.yml` builds and deploys to **GitHub Pages** on every push to `main`. To use it, enable it once under *Settings → Pages → Source: GitHub Actions*.

## Project layout
```
src/
  core/        input (kb/mouse, gamepad, touch), audio (recorded SFX + streamed music), asset loading, noise
  world/       terrain (heightmap + splat-blended PBR ground + crater), sky, forest/grass, RV, pod, layout
  characters/  VRM character (recolouring, mocap animation layers, face), anim (retargeted clip runtime), Omnitrix, Heatblast
  fx/          particle pools (fire, smoke, embers)
  game/        player controller, camera rig, cutscene director, prologue (space battle + drive), story/missions, HUD
public/assets/ models, textures, HDRI, VRM characters, animations, sounds (see CREDITS.md)
tools/        retarget.py — converts the Quaternius animation library to public/assets/anim/
```

### Character models and rigging
Ben, Gwen and Grandpa Max are static OBJ models that `tools/rig/` turns into animated VRM characters (Blender 4 + Python):

```bash
# 1. find the joints from the mesh (writes a JSON + a check plot); T = T-pose, A = A-pose
python3 tools/rig/landmarks.py Model.obj 1.36 T lm.json
# 2. build a skeleton with VRM bone names, auto-weight the skin, bake an exact T-pose
blender -b --factory-startup -P tools/rig/rig.py -- Model.obj lm.json 1.36 out.glb report.json
#    optional 6th arg splits loose parts into their own mesh, e.g. Ben's watch:
#    '{"Omnitrix":[0.19,0.31,0.46,0.57,400]}'
# 3. add the VRM 1.0 humanoid + MToon toon materials
python3 tools/rig/tovrm.py out.glb public/assets/characters/name.vrm "Name"
```

Any `.vrm` (for example one made in the free **VRoid Studio**) can also be dropped into `public/assets/characters/`; the file names and per-character settings are in `src/main.js`.

See [CREDITS.md](CREDITS.md) for every asset and its license.
