"""Blender (bpy module): build a skinned character from its source mesh and joints.json.

The skin is bound in the pose the mesh was modelled in, so the mesh itself is never re-posed or baked; the T-pose
that VRM needs is set later on the skeleton only (finish.py). Body skin gets bone-heat weights that are then cleaned:
skull rigid above the neck, forearm twist split, at most 4 influences. Props and face parts are bound rigidly.

usage: python build.py characters/ben.json joints.json out.blend
"""
import bpy, bmesh, sys, json, os, math
import numpy as np
from mathutils import Vector, Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from meshload import Mesh
from joints import comps_by

cfg_path, joints_path, out_blend = sys.argv[1], sys.argv[2], sys.argv[3]
cfg = json.load(open(cfg_path))
J = json.load(open(joints_path))
J = J.get('joints', J)
src = cfg['source']
m = Mesh(src, cfg['height'], cfg.get('flip_x', False))
H = cfg['height']


def B(p):  # VRM space -> Blender space
    return Vector((p[0], -p[2], p[1]))


# ---------------------------------------------------------------- mesh
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=src)
obs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
assert len(obs) == 1, 'expected one object in the OBJ'
ob = obs[0]; ob.name = 'Source'
bpy.context.view_layer.objects.active = ob
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
co = np.array([v.co[:] for v in ob.data.vertices])
assert len(co) == len(m.V), 'vertex count differs from the numpy load'
P = m.V.copy()
if cfg.get('flip_x'): pass
chk = np.stack([co[:, 0] * (-1 if cfg.get('flip_x') else 1), co[:, 2], -co[:, 1]], 1)
chk = (chk - m.src_offset) * m.k
assert np.abs(chk - P).max() < 1e-4 * H, 'vertex order differs from the numpy load'
ob.data.vertices.foreach_set('co', np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1).reshape(-1))
ob.data.update()
if cfg.get('flip_x'):  # mirrored geometry: fix the winding
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.flip_normals(); bpy.ops.object.mode_set(mode='OBJECT')

# part of every vertex
part_of = np.array(['skin'] * len(P), dtype=object)
groups = cfg['parts']
assigned = {}
for name, rule in groups.items():
    for c in comps_by(m, rule):
        assigned.setdefault(c, name)
for c, name in assigned.items():
    part_of[m.comp == c] = name
unknown = sorted(set(m.comp[m.used]) - set(assigned))
assert not unknown, f'components without a part: {unknown}'

# ---------------------------------------------------------------- armature
CHAIN = cfg.get('hierarchy') or {}
PARENT = {'spine': 'hips', 'chest': 'spine', 'upperChest': 'chest', 'neck': 'upperChest', 'head': 'neck',
          'leftEye': 'head', 'rightEye': 'head', 'jaw': 'head'}
TAIL = {'hips': 'spine', 'spine': 'chest', 'chest': 'upperChest', 'upperChest': 'neck', 'neck': 'head', 'head': 'headTop', 'jaw': 'jawTip'}
for s in ('left', 'right'):
    PARENT.update({s + 'Shoulder': 'upperChest', s + 'UpperArm': s + 'Shoulder', s + 'LowerArm': s + 'UpperArm', s + 'Hand': s + 'LowerArm',
                   s + 'UpperLeg': 'hips', s + 'LowerLeg': s + 'UpperLeg', s + 'Foot': s + 'LowerLeg', s + 'Toes': s + 'Foot',
                   s + 'LowerArmTwist': s + 'LowerArm'})
    TAIL.update({s + 'Shoulder': s + 'UpperArm', s + 'UpperArm': s + 'LowerArm', s + 'LowerArm': s + 'Hand', s + 'Hand': s + 'MiddleProximal',
                 s + 'UpperLeg': s + 'LowerLeg', s + 'LowerLeg': s + 'Foot', s + 'Foot': s + 'Toes', s + 'Toes': s + 'ToeTip'})
    for f in ('Index', 'Middle', 'Ring', 'Little'):
        PARENT.update({s + f + 'Proximal': s + 'Hand', s + f + 'Intermediate': s + f + 'Proximal', s + f + 'Distal': s + f + 'Intermediate'})
        TAIL.update({s + f + 'Proximal': s + f + 'Intermediate', s + f + 'Intermediate': s + f + 'Distal', s + f + 'Distal': s + f + 'Tip'})
    PARENT.update({s + 'ThumbMetacarpal': s + 'Hand', s + 'ThumbProximal': s + 'ThumbMetacarpal', s + 'ThumbDistal': s + 'ThumbProximal'})
    TAIL.update({s + 'ThumbMetacarpal': s + 'ThumbProximal', s + 'ThumbProximal': s + 'ThumbDistal', s + 'ThumbDistal': s + 'ThumbTip'})
    # forearm twist helper: from the middle of the forearm to the wrist
    J[s + 'LowerArmTwist'] = list((np.array(J[s + 'LowerArm']) + np.array(J[s + 'Hand'])) / 2)
    TAIL[s + 'LowerArmTwist'] = s + 'Hand'
    # hip half-rotation helper: pivots at the hip joint, turns halfway between pelvis and thigh (driven at runtime)
    PARENT[s + 'UpperLegHalf'] = 'hips'
    J[s + 'UpperLegHalf'] = list(J[s + 'UpperLeg'])
    TAIL[s + 'UpperLegHalf'] = s + 'LowerLeg'
for s in ('left', 'right'):
    if s + 'Eye' in J:
        J[s + 'EyeTip'] = list(np.array(J[s + 'Eye']) + [0, 0, 0.03 * H])
        TAIL[s + 'Eye'] = s + 'EyeTip'
BONES = [b for b in PARENT if b in J] + ['hips']
order = ['hips']
while len(order) < len(BONES):
    for b in BONES:
        if b not in order and PARENT.get(b) in order: order.append(b)
arm_data = bpy.data.armatures.new('Armature')
arm = bpy.data.objects.new('Armature', arm_data)
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
eb = arm_data.edit_bones
for b in order:
    e = eb.new(b)
    e.head = B(J[b])
    t = TAIL.get(b)
    e.tail = B(J[t]) if t in J else e.head + Vector((0, 0, 0.03 * H))
    if (e.tail - e.head).length < 1e-4: e.tail = e.head + Vector((0, 0, 0.01 * H))
    if b != 'hips': e.parent = eb[PARENT[b]]
    e.use_connect = False
bpy.ops.armature.select_all(action='SELECT')
bpy.ops.armature.calculate_roll(type='GLOBAL_NEG_Y')
bpy.ops.object.mode_set(mode='OBJECT')
NODEFORM_HEAT = {'leftEye', 'rightEye', 'jaw', 'leftLowerArmTwist', 'rightLowerArmTwist', 'leftUpperLegHalf', 'rightUpperLegHalf'}

# ---------------------------------------------------------------- split parts into objects
def split(obj, keep_mask, name):
    """move the faces whose vertices are all in keep_mask into a new object"""
    bpy.ops.object.select_all(action='DESELECT'); obj.select_set(True); bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
    si = np.zeros(len(obj.data.vertices), np.int64); obj.data.attributes['src_index'].data.foreach_get('value', si)
    for p in obj.data.polygons: p.select = all(keep_mask[si[v]] for v in p.vertices)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.separate(type='SELECTED'); bpy.ops.object.mode_set(mode='OBJECT')
    new = [o for o in bpy.context.selected_objects if o is not obj][0]
    new.name = name; new.data.name = name
    return new

skin_parts = set(cfg.get('skin_parts', ['body', 'legs', 'feet']))
rigid = cfg.get('rigid', {})  # part -> bone
# every vertex keeps its original index in a layer so we can map back
lay = ob.data.attributes.new('src_index', 'INT', 'POINT')
lay.data.foreach_set('value', np.arange(len(P)))
objs = {}
for part in sorted(set(part_of)):
    if part in skin_parts: continue
    objs[part] = split(ob, part_of == part, part)
skin = ob; skin.name = 'Skin'; skin.data.name = 'Skin'

# ---------------------------------------------------------------- weights: bone heat on the skin
for b in arm_data.bones: b.use_deform = b.name not in NODEFORM_HEAT
# weld split vertices so the heat solver sees connected surfaces (UVs live on loops and survive)
bpy.ops.object.select_all(action='DESELECT'); skin.select_set(True); bpy.context.view_layer.objects.active = skin
bm = bmesh.new(); bm.from_mesh(skin.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=H * 2e-5)
bm.to_mesh(skin.data); bm.free()
bpy.ops.object.select_all(action='DESELECT')
skin.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
for b in arm_data.bones: b.use_deform = True

# numpy view of the skin weights
sv = len(skin.data.vertices)
names = [b.name for b in arm_data.bones]
bidx = {n: i for i, n in enumerate(names)}
Wm = np.zeros((sv, len(names)))
for g in skin.vertex_groups:
    if g.name not in bidx: continue
    gi = g.index; bi = bidx[g.name]
    for v in skin.data.vertices:
        for ge in v.groups:
            if ge.group == gi: Wm[v.index, bi] = ge.weight
SP = np.array([v.co[:] for v in skin.data.vertices]); SPv = np.stack([SP[:, 0], SP[:, 2], -SP[:, 1]], 1)  # VRM space
missing = Wm.sum(1) < 1e-4
report = {'heat_unweighted': int(missing.sum())}
# vertices the heat solver left empty: nearest bone segments
segs = [(bidx[b], np.array(J[b]), np.array(J[TAIL[b]]) if TAIL.get(b) in J else np.array(J[b])) for b in order if b not in NODEFORM_HEAT]
def seg_d(p, a, c):
    ab = c - a; t = np.clip(((p - a) @ ab) / max(ab @ ab, 1e-12), 0, 1); return np.linalg.norm(a + np.outer(t, ab) - p, axis=1) if p.ndim > 1 else np.linalg.norm(a + ab * t - p)
if missing.any():
    D = np.stack([seg_d(SPv[missing], a, c) for _, a, c in segs], 1)
    nn = np.argsort(D, 1)[:, :2]
    for r, v in enumerate(np.where(missing)[0]):
        d0, d1 = D[r, nn[r, 0]], D[r, nn[r, 1]]; w0, w1 = 1 / max(d0, 1e-5), 1 / max(d1, 1e-5)
        Wm[v, segs[nn[r, 0]][0]] = w0 / (w0 + w1); Wm[v, segs[nn[r, 1]][0]] = w1 / (w0 + w1)

# rigid skull: everything above the neck's top blends to the head over a short band, the neck below
hy = J['head'][1]; ny = J['neck'][1]
band = cfg.get('head_band', 0.25) * (hy - ny)
a = np.clip((SPv[:, 1] - (hy - band)) / (2 * band), 0, 1); a = a * a * (3 - 2 * a)
headish = Wm[:, [bidx['head'], bidx['neck']]].sum(1) > 0.05
upper = SPv[:, 1] > hy - band
sel = headish & upper
tot = Wm[sel].sum(1)
Wm[sel] *= (1 - a[sel])[:, None]
Wm[sel, bidx['head']] += a[sel] * tot

def smooth(x): x = np.clip(x, 0, 1); return x * x * (3 - 2 * x)

# the chin and lips hang below the head joint, in front of the neck: they belong to the skull, not to the neck
fc = cfg.get('face')
if fc:
    f = smooth((SPv[:, 1] - fc['y'][0]) / (fc['y'][1] - fc['y'][0])) * smooth((SPv[:, 2] - fc['z'][0]) / (fc['z'][1] - fc['z'][0])) * headish
    tot = Wm.sum(1); Wm *= (1 - f)[:, None]; Wm[:, bidx['head']] += f * tot

# forearm twist: the lower arm's weight moves to the twist helper towards the wrist
for s in ('left', 'right'):
    e, w = np.array(J[s + 'LowerArm']), np.array(J[s + 'Hand'])
    ax = w - e; t = ((SPv - e) @ ax) / (ax @ ax)
    f = np.clip((t - 0.2) / 0.75, 0, 1); f = f * f * (3 - 2 * f)
    li, ti = bidx[s + 'LowerArm'], bidx[s + 'LowerArmTwist']
    Wm[:, ti] += Wm[:, li] * f; Wm[:, li] *= (1 - f)

# hips: the heat solution lets the thigh pull the seat and waistband around, which tears the buttock open when the
# leg lifts. Around each hip joint the weights are set geometrically instead, as a function of the distance down the
# leg from a fold line: pelvis above it, the half-rotation helper on it, the thigh below. The fold sits at the joint
# in front (groin crease, a tight blend) and lower and softer behind (the gluteal mass rides partly with the femur).
src_of = np.zeros(sv, np.int64); skin.data.attributes['src_index'].data.foreach_get('value', src_of)
spart = part_of[src_of]
hc = {'front': [0.0, 0.45], 'side': [0.05, 0.7], 'back': [0.45, 1.0], 'inner': [0.55, 0.6], 'split': 0.015}
hc.update(cfg.get('hip', {}))
torso_b = [bidx[b] for b in ('hips', 'spine', 'chest') if b in bidx]
lam = {}; eta = {}
for s, sg in (('left', 1), ('right', -1)):
    hj, kn = np.array(J[s + 'UpperLeg']), np.array(J[s + 'LowerLeg'])
    L = np.linalg.norm(kn - hj); d = (kn - hj) / L
    rel = SPv - hj; a = rel @ d; rad = rel - np.outer(a, d)
    fw = np.array([0, 0, 1.0]); fw -= d * (fw @ d); fw /= np.linalg.norm(fw)
    lat = np.cross(d, fw) * (1 if np.cross(d, fw)[0] * sg > 0 else -1)  # outward
    cf, cl = rad @ fw, rad @ lat
    # thigh radius just below the joint, on the thigh's own skin (a slab across the leg alone would also catch the
    # fingertips of hands hanging at that height)
    band = (a > 0.1 * L) & (a < 0.25 * L) & (np.isin(spart, list(skin_parts))) & (SPv[:, 0] * sg > 0) \
        & (Wm[:, bidx[s + 'UpperLeg']] > 0.5 * Wm.sum(1))
    rho = np.percentile(np.linalg.norm(rad[band], axis=1), 85)
    # fold offset and blend width interpolated around the leg by angle (cos/sin weights of the four directions)
    ang = np.arctan2(cl, cf)  # 0 front, +pi/2 outside, pi back, -pi/2 inside
    wf, wb = np.clip(np.cos(ang), 0, None) ** 2, np.clip(-np.cos(ang), 0, None) ** 2
    wo, wi = np.clip(np.sin(ang), 0, None) ** 2, np.clip(-np.sin(ang), 0, None) ** 2
    f = (wf * hc['front'][0] + wb * hc['back'][0] + wo * hc['side'][0] + wi * hc['inner'][0]) * rho
    w = (wf * hc['front'][1] + wb * hc['back'][1] + wo * hc['side'][1] + wi * hc['inner'][1]) * rho
    t = (a - f) / w
    g1 = np.clip(t + 1, 0, 1); g1 = g1 * g1 * (3 - 2 * g1)   # pelvis -> helper over [-1, 0]
    g2 = np.clip(t, 0, 1); g2 = g2 * g2 * (3 - 2 * g2)        # helper -> thigh over [0, 1]
    side = np.clip((SPv[:, 0] * sg + hc['split']) / (2 * hc['split']), 0, 1)
    lam[s] = g2 * side; eta[s] = (g1 - g2) * side
    report[s + '_thigh_radius'] = float(rho)
legish = [bidx[s + b] for s in ('left', 'right') for b in ('UpperLeg', 'LowerLeg')]
zone = (Wm[:, torso_b + legish].sum(1) > 0.9 * Wm.sum(1)) & np.isin(spart, list(skin_parts)) & (SPv[:, 1] < J['spine'][1]) & (SPv[:, 1] > J['leftLowerLeg'][1] + 0.25 * (J['leftUpperLeg'][1] - J['leftLowerLeg'][1]))
for v in np.where(zone)[0]:
    row = Wm[v]
    tw = row[torso_b]; tw = tw / tw.sum() if tw.sum() > 1e-6 else np.eye(len(torso_b))[0]
    new = np.zeros_like(row)
    T = 1 - sum(lam[s][v] + eta[s][v] for s in ('left', 'right'))
    new[torso_b] = T * tw
    for s in ('left', 'right'):
        lb = [bidx[s + 'UpperLeg'], bidx[s + 'LowerLeg']]
        lw = row[lb]; lw = lw / lw.sum() if lw.sum() > 1e-6 else np.array([1.0, 0])
        new[lb] += lam[s][v] * lw
        new[bidx[s + 'UpperLegHalf']] += eta[s][v]
    Wm[v] = new

# where one garment hangs over another (a shirt over trousers) its hem moves with what is under it
for sm in cfg.get('seams', []):
    from mathutils.kdtree import KDTree
    under = np.where((spart == sm['under']) & (SPv[:, 1] > sm['y'][0] - 0.12 * H / 1.36))[0]; over = np.where((spart == sm['over']) & (SPv[:, 1] < sm['y'][1]) & (Wm[:, [bidx[b] for b in names if 'Arm' in b or 'Hand' in b or 'Proximal' in b or 'Intermediate' in b or 'Distal' in b or 'Thumb' in b]].sum(1) < 0.05 * Wm.sum(1)))[0]
    kd = KDTree(len(under)); W0 = Wm / np.maximum(Wm.sum(1, keepdims=True), 1e-9)
    for i, v in enumerate(under): kd.insert(Vector(SPv[v].tolist()), i)
    kd.balance(); report['seam_' + sm['over']] = [len(over), len(under)]
    for v in over:
        hit = kd.find_n(Vector(SPv[v].tolist()), 4); w = np.array([1 / max(h[2], 1e-4) for h in hit]); w /= w.sum(); t = 1 - smooth((SPv[v, 1] - sm['y'][0]) / (sm['y'][1] - sm['y'][0]))
        Wm[v] = W0[v] * (1 - t) + t * sum(wi * W0[under[h[1]]] for wi, h in zip(w, hit))

# nothing above the waist follows a thigh
legs_all = [i for i, b in enumerate(names) if 'Leg' in b or 'Foot' in b or 'Toes' in b]; lift = smooth((SPv[:, 1] - J['hips'][1]) / max(1e-6, J['spine'][1] - J['hips'][1])) * np.isin(spart, list(skin_parts))
mv = Wm[:, legs_all] * lift[:, None]; Wm[:, legs_all] -= mv; Wm[:, bidx['hips']] += mv.sum(1)

# nor does the upper half of a thigh follow the shin
for s in ('left', 'right'):
    a, k = np.array(J[s + 'UpperLeg']), np.array(J[s + 'LowerLeg']); t = (SPv - a) @ (k - a) / ((k - a) @ (k - a)); mv = Wm[:, bidx[s + 'LowerLeg']] * (1 - smooth((t - 0.55) / 0.3)); Wm[:, bidx[s + 'LowerLeg']] -= mv; Wm[:, bidx[s + 'UpperLeg']] += mv

# vertices at the same place move together, and one that disagrees with all its neighbours follows them
from mathutils.kdtree import KDTree
kd = KDTree(len(SPv)); near = np.arange(len(SPv))
for i, v in enumerate(SPv): kd.insert(Vector(v.tolist()), i)
kd.balance()
def root(i):
    while near[i] != i: near[i] = near[near[i]]; i = near[i]
    return i
for i, v in enumerate(SPv):
    for _, k, _ in kd.find_range(Vector(v.tolist()), 5e-4 * H):
        a, b = root(i), root(k)
        if a != b: near[max(a, b)] = min(a, b)
_, weldix = np.unique([root(i) for i in range(len(SPv))], return_inverse=True); weldix = weldix.ravel(); nw = weldix.max() + 1
Wm /= np.maximum(Wm.sum(1, keepdims=True), 1e-9); Wu = np.zeros((nw, Wm.shape[1])); np.add.at(Wu, weldix, Wm); Wu /= np.maximum(Wu.sum(1, keepdims=True), 1e-9)
ed = np.array([e.vertices[:] for e in skin.data.edges]); ed = weldix[ed]; ed = np.unique(np.sort(ed[ed[:, 0] != ed[:, 1]], 1), axis=0); report['stray_vertices'] = 0
for _ in range(4):
    Nb = np.zeros_like(Wu); cnt = np.zeros(nw); np.add.at(Nb, ed[:, 0], Wu[ed[:, 1]]); np.add.at(Nb, ed[:, 1], Wu[ed[:, 0]]); np.add.at(cnt, ed[:, 0], 1); np.add.at(cnt, ed[:, 1], 1); Nb /= np.maximum(cnt, 1)[:, None]
    bad = (np.abs(Wu - Nb).sum(1) / 2 > cfg.get('stray', 0.4)) & (cnt > 2)
    if not bad.any(): break
    report['stray_vertices'] += int(bad.sum()); Wu[bad] = Nb[bad]
Wm = Wu[weldix].copy()

# at most 4 influences, normalised
def limit(W, k=4, eps=0.01):
    W = W.copy(); W[W < eps] = 0
    idx = np.argsort(-W, 1)[:, k:]
    np.put_along_axis(W, idx, 0, 1)
    s = W.sum(1, keepdims=True); s[s == 0] = 1
    return W / s
Wm = limit(Wm)
for g in list(skin.vertex_groups): skin.vertex_groups.remove(g)
for bi, n in enumerate(names):
    vs = np.where(Wm[:, bi] > 0)[0]
    if not len(vs): continue
    g = skin.vertex_groups.new(name=n)
    for v in vs: g.add([int(v)], float(Wm[v, bi]), 'REPLACE')

# ---------------------------------------------------------------- rigid parts
for part, o in objs.items():
    bone = rigid.get(part)
    assert bone, f'part {part} has no bone'
    o.parent = arm
    g = o.vertex_groups.new(name=bone)
    g.add(list(range(len(o.data.vertices))), 1.0, 'REPLACE')
    md = o.modifiers.new('Armature', 'ARMATURE'); md.object = arm
skin.modifiers[0].name = 'Armature'

report['bones'] = len(names)
report['skin_verts'] = sv
json.dump(report, open(out_blend.replace('.blend', '_build.json'), 'w'), indent=1)
bpy.ops.wm.save_as_mainfile(filepath=out_blend)
print('BUILD_OK', json.dumps(report))
