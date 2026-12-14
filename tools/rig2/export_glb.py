"""Blender (bpy module): export a built character (build.py's .blend) as a GLB, with a rig sheet for posing it.

The GLB holds the skinned mesh in its modelled (bind) pose and the skeleton. The rig sheet (JSON) holds what a player
needs to pose it with the game's animation data: per bone its parent and its T-pose rotation R (the world rotation,
VRM space, from the bind pose to the canonical T-pose; tpose.py), the joints, and the hips height. A pose then sets
every bone's world rotation to D * R (D: the animation's world rotation delta from the T-pose).

usage: python export_glb.py built.blend joints.json out.glb out_rig.json
"""
import bpy, sys, os, json
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tpose

blend, joints_path, out_glb, out_rig = sys.argv[1:5]
bpy.ops.wm.open_mainfile(filepath=blend)
arm = bpy.data.objects['Armature']

raw = json.load(open(joints_path))
axes = raw.get('axes', {})
J = {k: np.array(v, float) for k, v in raw.get('joints', raw).items()}
for s in ('left', 'right'):  # helper bones (build.py adds them at these places)
    J[s + 'LowerArmTwist'] = (J[s + 'LowerArm'] + J[s + 'Hand']) / 2
    J[s + 'UpperLegHalf'] = J[s + 'UpperLeg'].copy()
R, P, order, PAR = tpose.compute(J, axes)


def quat(M):  # 3x3 rotation -> (x, y, z, w)
    t = np.trace(M)
    if t > 0:
        s = 2 * np.sqrt(1 + t); w = s / 4; x = (M[2, 1] - M[1, 2]) / s; y = (M[0, 2] - M[2, 0]) / s; z = (M[1, 0] - M[0, 1]) / s
    else:
        i = int(np.argmax(np.diag(M))); j, k = (i + 1) % 3, (i + 2) % 3
        s = 2 * np.sqrt(1 + M[i, i] - M[j, j] - M[k, k]); q = np.zeros(4)
        q[i] = s / 4; q[j] = (M[j, i] + M[i, j]) / s; q[k] = (M[k, i] + M[i, k]) / s; q[3] = (M[k, j] - M[j, k]) / s
        x, y, z, w = q
    q = np.array([x, y, z, w]); return (q / np.linalg.norm(q)).round(6).tolist()


names = {b.name for b in arm.data.bones}
rig = {
    'bones': [b for b in order if b in names],
    'parent': {b: PAR[b] for b in order if b in names and b in PAR},
    'R': {b: quat(R[b]) for b in order if b in names},
    'joints': {k: np.round(v, 5).tolist() for k, v in J.items()},
    'hips_height': float(J['hips'][1]),
    'missing': sorted(names - set(order)),  # bones with no T-pose rule (kept as modelled, following their parent)
}

for o in bpy.data.objects: o.select_set(o is arm or (o.type == 'MESH' and o.find_armature() is arm))
bpy.ops.export_scene.gltf(filepath=out_glb, export_format='GLB', use_selection=True, export_animations=False,
                          export_skins=True, export_yup=True, export_apply=False, export_morph=False)
json.dump(rig, open(out_rig, 'w'), separators=(',', ':'))
print('EXPORT_OK', json.dumps({'glb_bytes': os.path.getsize(out_glb), 'bones': len(rig['bones']), 'missing': rig['missing']}))
