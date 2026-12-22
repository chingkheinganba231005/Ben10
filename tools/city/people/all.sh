#!/bin/bash
# Rebuild everything for the crowd and copy it into the game: bash tools/city/people/all.sh <workdir> <folder with the VRoid sample people>
# The samples are pixiv's CC0 models: HairSample_Male, HairSample_Female, Sakurada Fumiriya, Sendagaya Shino, Base_Male, Base_Female, AvatarSample_D, AvatarSample_E.
set -e; H=$(cd "$(dirname "$0")" && pwd); O=$1; mkdir -p "$O/out"
python3 -I "$H/bake.py" "$O" "$2"; node "$H/simplify.mjs" "$O" "$O"; python3 "$H/anims.py" "$O/out"
python3 - "$O" <<'PY'
import sys; from PIL import Image
P=sys.argv[1]+'/'; a=Image.open(P+'atlas.png').crop((0,0,2048,1216)); r,g,b,m=a.split(); Image.merge('RGB',(r,g,b)).save(P+'out/people_d.webp',quality=90,method=6); m.convert('L').save(P+'out/people_m.webp',quality=70,method=6)
PY
cp "$O/people.json" "$O/people.bin" "$O"/out/* "$H/../../../public/assets/city/"
