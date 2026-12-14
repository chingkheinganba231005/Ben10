"""Blender (bpy module): pose a built character (build.py's .blend) and render it, to judge the deformation.

Poses are world rotations relative to the canonical T-pose (tpose.py), the same convention as the game's animation
data, so frames of the game's clips can be shown directly. Synthetic poses are written as local rotations in the
T-pose frame (axis-angle, degrees) and chained down the skeleton.

usage: python posetest.py built.blend joints.json out_prefix pose[,pose...] [--views front,side,...] [--weights]
   pose: a name from POSES below, or ual:<clip>:<frame>
"""
import bpy, sys, json, math, os, struct
import numpy as np
from mathutils import Matrix, Vector, Quaternion

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tpose

args = [a for a in sys.argv[1:]]
opts = {}
for k in ('views', 'res', 'size', 'centre', 'weights'):
    if '--' + k in args:
        i = args.index('--' + k); opts[k] = args[i + 1]; del args[i:i + 2]
for k in ('xray', 'noflat'):
    if '--' + k in args: args.remove('--' + k); opts[k] = True
blend, joints_path, out = args[0], args[1], args[2]
pose_names = args[3].split(',')
views = opts.get('views', 'front,side').split(',')
ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))

bpy.ops.wm.open_mainfile(filepath=blend)
sc = bpy.context.scene
arm = sc.objects['Armature']
Jraw = json.load(open(joints_path)); AXES = Jraw.get('axes', {}); Jraw = Jraw.get('joints', Jraw)
J = {k: np.array(v, float) for k, v in Jraw.items()}
for s in ('left', 'right'):
    J[s + 'LowerArmTwist'] = (J[s + 'LowerArm'] + J[s + 'Hand']) / 2
    J[s + 'UpperLegHalf'] = J[s + 'UpperLeg'].copy()
R, P, order, PAR = tpose.compute(J, AXES)
H = max(v[1] for v in J.values())
C = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0.0]])  # VRM -> Blender


def qmat(q):  # (x, y, z, w) -> 3x3
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def rot(axis, deg):
    a = np.array(axis, float); a /= np.linalg.norm(a); t = math.radians(deg)
    K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + math.sin(t) * K + (1 - math.cos(t)) * K @ K


def apply_pose(D, hips_off=np.zeros(3)):
    """D: bone -> 3x3 world rotation delta from the T-pose (VRM space). Missing bones copy their parent."""
    full = {}
    for b in order:
        full[b] = D.get(b, full[PAR[b]] if b in PAR else np.eye(3))
    # runtime forearm twist: half of the hand's twist about the forearm axis, measured on the skin transforms
    for s in ('left', 'right'):
        if s + 'LowerArmTwist' not in full: continue
        Sl = full[s + 'LowerArm'] @ R[s + 'LowerArm']; Sh = full[s + 'Hand'] @ R[s + 'Hand']
        rel = Sl.T @ Sh  # hand relative to forearm, bind frame
        ax = J[s + 'Hand'] - J[s + 'LowerArm']; ax /= np.linalg.norm(ax)
        # swing-twist: twist angle of rel about ax
        q = Quaternion(Matrix(rel.tolist()).to_quaternion())
        proj = np.array([q.x, q.y, q.z]) @ ax
        ang = 2 * math.atan2(proj, q.w)
        full[s + 'LowerArmTwist'] = full[s + 'LowerArm'] @ R[s + 'LowerArm'] @ rot(ax, math.degrees(ang) * 0.5) @ R[s + 'LowerArm'].T
    # hip helpers: halfway between the pelvis's and the thigh's skin rotations
    for s in ('left', 'right'):
        if s + 'UpperLegHalf' not in full: continue
        Sh, Sl = full['hips'] @ R['hips'], full[s + 'UpperLeg'] @ R[s + 'UpperLeg']
        qa = Matrix(Sh.tolist()).to_quaternion(); qb = Matrix(Sl.tolist()).to_quaternion()
        Sm = np.array(qa.slerp(qb, 0.5).to_matrix())
        full[s + 'UpperLegHalf'] = Sm @ R[s + 'UpperLeg'].T
    pos = {'hips': J['hips'] + hips_off}
    for b in order[1:]:
        p = PAR[b]; pos[b] = pos[p] + full[p] @ R[p] @ (J[b] - J[p])
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='POSE')
    for pb in arm.pose.bones: pb.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()
    for b in order:
        pb = arm.pose.bones.get(b)
        if pb is None: continue
        Q = C @ (full[b] @ R[b]) @ C.T  # world rotation from the bind, in Blender space
        rest = pb.bone.matrix_local
        M = Matrix((Q @ np.array(rest.to_3x3())).tolist()).to_4x4()
        M.translation = Vector((C @ pos[b]).tolist())
        pb.matrix = M
        bpy.context.view_layer.update()
    bpy.ops.object.mode_set(mode='OBJECT')
    return pos


def chain(locals_):
    """locals: bone -> [(axis, deg), ...] in the T-pose frame; returns world deltas"""
    D = {}
    for b in order:
        Dp = D.get(PAR[b], np.eye(3)) if b in PAR else np.eye(3)
        L = np.eye(3)
        for ax, deg in locals_.get(b, []): L = L @ rot(ax, deg)
        D[b] = Dp @ L
    return D


Z, Y, X = (0, 0, 1), (0, 1, 0), (1, 0, 0)
def fingers(side, prox, inter, dist, which=('Index', 'Middle', 'Ring', 'Little'), spread=0):
    sg = -1 if side == 'left' else 1  # left hand points +X: curling towards -Y is about -Z
    out = {}
    for f in which:
        out[side + f + 'Proximal'] = [(Z, sg * prox)]
        out[side + f + 'Intermediate'] = [(Z, sg * inter)]
        out[side + f + 'Distal'] = [(Z, sg * dist)]
    return out
def thumb(side, cmc_in, mcp, ip):
    sg = -1 if side == 'left' else 1
    return {side + 'ThumbMetacarpal': [(X, sg * -cmc_in * (-1 if side == 'left' else 1)), (Y, sg * 0)],
            side + 'ThumbProximal': [(Y, -sg * mcp)], side + 'ThumbDistal': [(Y, -sg * ip)]}
def both(fn, *a, **k):
    d = fn('left', *a, **k); d.update(fn('right', *a, **k)); return d
ARMS_DOWN = {'leftUpperArm': [(Z, -75)], 'rightUpperArm': [(Z, 75)], 'leftHand': [], 'rightHand': []}
POSES = {
    'tpose': {},
    'relaxed': {**ARMS_DOWN, **both(fingers, 20, 25, 15), **both(thumb, 10, 15, 10)},
    'fist': {**ARMS_DOWN, 'leftLowerArm': [(Y, 70)], 'rightLowerArm': [(Y, -70)], **both(fingers, 85, 100, 65), **both(thumb, 35, 40, 35)},
    'point': {**ARMS_DOWN, 'leftLowerArm': [(Y, 80)], 'rightLowerArm': [(Y, -80)], **both(fingers, 85, 100, 65, which=('Middle', 'Ring', 'Little')), **both(fingers, 0, 0, 0, which=('Index',)), **both(thumb, 35, 40, 35)},
    'spread': {'leftUpperArm': [(Y, 60)], 'rightUpperArm': [(Y, -60)]},
    'wrist': {'leftHand': [(Z, -60)], 'rightHand': [(Z, 50)], 'leftLowerArm': [(X, 0)]},
    'twist': {'leftHand': [(X, 80)], 'rightHand': [(X, -80)]},
    'elbow': {'leftLowerArm': [(Y, 120)], 'rightLowerArm': [(Y, -120)], 'leftUpperArm': [(Z, -30)], 'rightUpperArm': [(Z, 30)]},
    'armsup': {'leftUpperArm': [(Z, 80)], 'rightUpperArm': [(Z, -80)]},
    'armsfwd': {'leftUpperArm': [(Y, 85)], 'rightUpperArm': [(Y, -85)]},
    'sit': {**ARMS_DOWN, 'leftUpperLeg': [(X, -90)], 'rightUpperLeg': [(X, -90)], 'leftLowerLeg': [(X, 90)], 'rightLowerLeg': [(X, 90)], 'leftFoot': [], 'rightFoot': []},
    'squat': {**ARMS_DOWN, 'spine': [(X, 25)], 'leftUpperLeg': [(X, -120), (Z, 10)], 'rightUpperLeg': [(X, -120), (Z, -10)], 'leftLowerLeg': [(X, 135)], 'rightLowerLeg': [(X, 135)], 'leftFoot': [(X, -15)], 'rightFoot': [(X, -15)]},
    'kick': {**ARMS_DOWN, 'leftUpperLeg': [(X, -95)], 'leftLowerLeg': [(X, 10)], 'rightUpperLeg': [(X, 15)]},
    'lunge': {**ARMS_DOWN, 'leftUpperLeg': [(X, -70)], 'leftLowerLeg': [(X, 70)], 'rightUpperLeg': [(X, 30)], 'rightLowerLeg': [(X, 50)]},
    'bend': {**ARMS_DOWN, 'spine': [(X, 30)], 'chest': [(X, 20)], 'upperChest': [(X, 10)]},
    'twistbody': {**ARMS_DOWN, 'spine': [(Y, 20)], 'chest': [(Y, 15)], 'upperChest': [(Y, 10)], 'neck': [(Y, 15)], 'head': [(Y, 20)]},
    'headturn': {**ARMS_DOWN, 'neck': [(Y, 30), (X, 15)], 'head': [(Y, 30), (X, 15)]},
}
HIPS_DROP = {'squat': -0.55, 'sit': -0.0, 'lunge': -0.2}


def ual(clip, frame):
    meta = json.load(open(os.path.join(ROOT, 'public/assets/anim/ual.json')))
    c = meta['clips'][clip]; bones = meta['bones']; nb = len(bones)
    buf = open(os.path.join(ROOT, 'public/assets/anim/ual.bin'), 'rb').read()
    q = np.frombuffer(buf, '<i2', c['frames'] * nb * 4, c['q']).reshape(c['frames'], nb, 4)[frame] / 32767
    h = np.frombuffer(buf, '<i2', c['frames'] * 3, c['h']).reshape(c['frames'], 3)[frame] / 8192
    D = {}
    for i, b in enumerate(bones):
        qq = q[i] / np.linalg.norm(q[i]); D[b] = qmat(qq)
    return D, h * J['hips'][1]


# ---------------------------------------------------------------- rendering
sc.render.engine = 'BLENDER_WORKBENCH'
sh = sc.display.shading; sh.light = 'STUDIO'; sh.color_type = 'TEXTURE'; sh.show_cavity = True; sh.cavity_type = 'BOTH'
sc.world = bpy.data.worlds.new('w'); sc.world.color = (0.36, 0.38, 0.42); sc.view_settings.view_transform = 'Standard'
if opts.get('xray'): sh.show_xray = True; sh.xray_alpha = 0.5
if opts.get('weights'):
    # 'all': a colour per bone blended by weight; a bone name: that bone's weight as a heat map
    wb = opts['weights']
    rng = np.random.default_rng(3)
    for o in sc.objects:
        if o.type != 'MESH': continue
        cols = {g.index: rng.uniform(0.15, 1.0, 3) for g in o.vertex_groups}
        sel = [g.index for g in o.vertex_groups if g.name in wb.split('+')]
        ca = o.data.color_attributes.new('w', 'FLOAT_COLOR', 'POINT')
        arr = np.zeros((len(o.data.vertices), 4)); arr[:, 3] = 1
        for v in o.data.vertices:
            if wb == 'all':
                c = np.zeros(3); t = 0
                for g in v.groups: c += cols[g.group] * g.weight; t += g.weight
                arr[v.index, :3] = c / max(t, 1e-6)
            else:
                w = sum(g.weight for g in v.groups if g.group in sel)
                arr[v.index, :3] = (np.array([1, 0.15, 0.05]) * w + np.array([0.1, 0.2, 0.9]) * (1 - w)) if w > 0.002 else (0.75, 0.75, 0.75)
        ca.data.foreach_set('color', arr.reshape(-1))
        o.data.color_attributes.active_color = ca
    sh.color_type = 'VERTEX'
cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); sc.collection.objects.link(cam); sc.camera = cam; cd.type = 'ORTHO'
res = int(opts.get('res', 800))
VIEWS = {'front': (0, 0, 1), 'back': (0, 0, -1), 'side': (1, 0, 0), 'rside': (-1, 0, 0), 'q34': (0.7, 0.25, 0.7), 'top': (0, 1, 0.01), 'low': (0.3, -0.6, 0.75), 'bq34': (-0.7, 0.2, -0.7), 'bq34r': (0.7, 0.2, -0.7), 'under': (0.1, -1, -0.35), 'fq34r': (-0.7, 0.2, 0.7)}
for pn in pose_names:
    if pn.startswith('ual:'):
        _, clip, fr = pn.split(':'); D, off = ual(clip, int(fr))
    else:
        D = chain(POSES[pn]); off = np.array([0, HIPS_DROP.get(pn, 0) * J['hips'][1], 0])
    pos = apply_pose(D, off)
    for v in views:
        if v.startswith('hand') or v.startswith('lhand') or v.startswith('rhand'):
            side = 'right' if v.startswith('rhand') else 'left'
            c = pos[side + 'MiddleProximal']; size = 0.2 * H; dv = {'back': (0, 1, 0.3), 'palm': (0, -1, 0.3), 'side': (0, 0.2, 1), 'out': (1 if side == 'left' else -1, 0.2, 0.2)}[v.split('_')[1] if '_' in v else 'back']
            dv = np.array(dv, float)
            if pn in ('relaxed', 'fist', 'point') or pn.startswith('ual:'): dv = {'back': (1 if side == 'left' else -1, 0.1, 0.4), 'palm': (-1 if side == 'left' else 1, 0.1, 0.4), 'side': (0, 0.1, 1), 'out': (0, 0.1, 1)}[v.split('_')[1] if '_' in v else 'back']
        else:
            dv = np.array(VIEWS[v], float); c = np.array([0, H * 0.5, 0]) + np.array([pos['hips'][0], 0, pos['hips'][2]]); size = H * 1.15
            if 'centre' in opts: c = pos[opts['centre']]; size = float(opts.get('size', 0.5))
        dv = dv / np.linalg.norm(dv)
        d = Vector((C @ dv).tolist()); cc = Vector((C @ c).tolist())
        cd.ortho_scale = size; cd.clip_end = H * 10
        cam.location = cc + d * H * 4; cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
        sc.render.resolution_x = sc.render.resolution_y = res
        sc.render.filepath = f'{out}_{pn.replace(":", "-")}_{v}.png'
        bpy.ops.render.render(write_still=True)
        print('SHOT', sc.render.filepath)
