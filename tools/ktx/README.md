# Packed pictures and shapes

The game keeps its pictures compressed on the graphics chip: a quarter of the memory of a JPEG or PNG, which is what lets
the city fit in a tablet. These scripts make them. Once: `cd tools/ktx && npm install`.

- `node pack.mjs in.vrm out.vrm [rdo] [max size]` repacks the pictures inside a `.vrm`, `.glb` or `.gltf`. One-colour pictures
  become a tiny tile. `KEEP='Hair' node pack.mjs …` leaves the pictures of matching materials alone (Cash's hair and J.T.'s
  top are repainted while the game runs, which only works with ordinary pictures).
- `node run.mjs jobs.json 0 1` converts loose pictures. A job: `{ "src", "out", "uastc": true, "srgb": colour picture?,
  "rdo": 1.25, "flip": true }`; `"layers": 512` cuts a tall strip into a stack. Pictures loaded on their own need
  `flip: true`, pictures inside models don't.

Then the shapes: `node shapes.mjs in.vrm out.vrm` (after `pack.mjs`) squeezes points, normals, weights and triangles for
the download (EXT_meshopt_compression, a quarter of the size). The game unpacks them to the same numbers as before, off by
less than a tenth of a millimetre; the script checks that and prints the biggest difference.

The ordinary pictures from before are in the git history up to c59d1df; the city's are in `tools/city/src`.
