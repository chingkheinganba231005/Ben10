# Blender (4.x) batch rigging: OBJ + landmark JSON -> skinned, T-posed glTF with VRM-named bones.
# usage: blender -b --factory-startup -P rig.py -- in.obj landmarks.json height out.glb [report.json]
import bpy, bmesh, sys, json, math
from mathutils import Vector, Matrix, Quaternion

argv = sys.argv[sys.argv.index('--') + 1:]
OBJ, LM, HEIGHT, OUT = argv[0], argv[1], float(argv[2]), argv[3]
REPORT = argv[4] if len(argv) > 4 else None
SPLIT = json.loads(argv[5]) if len(argv) > 5 else {}  # {name: [xmin, xmax, zmin, zmax, maxVerts]} in fractions of height (Blender space)
J = json.load(open(LM))
rep = {}

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=OBJ)  # OBJ y-up/+z-forward -> Blender z-up, model faces -Y
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
for o in bpy.context.scene.objects: o.select_set(o in meshes)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1: bpy.ops.object.join()
ob = bpy.context.view_layer.objects.active
ob.name = 'Body'
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# normalise exactly like landmarks.py: centre x/y, feet at z=0, height HEIGHT
vs = [v.co for v in ob.data.vertices]
mn = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
mx = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
k = HEIGHT / (mx.z - mn.z)
off = Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mn.z))
for v in ob.data.vertices: v.co = (v.co - off) * k
ob.data.update()

# weld split vertices so bone-heat sees connected surfaces (UVs live on loops, so they survive)
bm = bmesh.new(); bm.from_mesh(ob.data)
before = len(bm.verts)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=HEIGHT * 0.0004)
bm.to_mesh(ob.data); bm.free()
rep['verts'] = [before, len(ob.data.vertices)]

def P(name):  # landmark (OBJ space) -> Blender space
    x, y, z = J[name]; return Vector((x, -z, y))

# ---------------------------------------------------------------- armature
arm_data = bpy.data.armatures.new('Armature')
arm = bpy.data.objects.new('Armature', arm_data)
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
eb = arm_data.edit_bones
spec = [('hips', 'hips', 'spine', None), ('spine', 'spine', 'chest', 'hips'), ('chest', 'chest', 'upperChest', 'spine'),
        ('upperChest', 'upperChest', 'neck', 'chest'), ('neck', 'neck', 'head', 'upperChest'), ('head', 'head', 'headTop', 'neck')]
for s in ('left', 'right'):
    spec += [(s + 'Shoulder', s + 'Shoulder', s + 'UpperArm', 'upperChest'), (s + 'UpperArm', s + 'UpperArm', s + 'LowerArm', s + 'Shoulder'),
             (s + 'LowerArm', s + 'LowerArm', s + 'Hand', s + 'UpperArm'), (s + 'Hand', s + 'Hand', s + 'HandTip', s + 'LowerArm'),
             (s + 'UpperLeg', s + 'UpperLeg', s + 'LowerLeg', 'hips'), (s + 'LowerLeg', s + 'LowerLeg', s + 'Foot', s + 'UpperLeg'),
             (s + 'Foot', s + 'Foot', s + 'Toes', s + 'LowerLeg'), (s + 'Toes', s + 'Toes', s + 'ToeTip', s + 'Foot')]
for name, h, t, parent in spec:
    b = eb.new(name); b.head = P(h); b.tail = P(t)
    if (b.tail - b.head).length < 1e-4: b.tail = b.head + Vector((0, 0, 0.02))
    if parent: b.parent = eb[parent]
    b.use_connect = False
    b.use_deform = True
# sensible rolls (z axis forward-ish) so the exported bone frames are tidy
bpy.ops.armature.select_all(action='SELECT')
bpy.ops.armature.calculate_roll(type='GLOBAL_NEG_Y')
bpy.ops.object.mode_set(mode='OBJECT')

# ---------------------------------------------------------------- skin
bpy.ops.object.select_all(action='DESELECT')
ob.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type='ARMATURE_AUTO')

# vertices the heat solver missed (loose eyes, teeth, hair cards...) -> nearest bone segments
bones = [(b.name, arm.matrix_world @ b.head_local, arm.matrix_world @ b.tail_local) for b in arm.data.bones]
def seg_dist(p, a, b):
    ab = b - a; t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-12))); return (a + ab * t - p).length
groups = {g.index: g.name for g in ob.vertex_groups}
fixed = 0
for v in ob.data.vertices:
    tot = sum(g.weight for g in v.groups if g.group in groups)
    if tot > 1e-3: continue
    d = sorted((seg_dist(v.co, a, b), n) for n, a, b in bones)[:2]
    w0 = 1 / max(d[0][0], 1e-4); w1 = 1 / max(d[1][0], 1e-4)
    for (dist, n), w in zip(d, (w0, w1)):
        ob.vertex_groups[n].add([v.index], w / (w0 + w1), 'REPLACE')
    fixed += 1
rep['unweighted_fixed'] = fixed

# ---------------------------------------------------------------- split loose parts into their own meshes (e.g. a wrist gadget)
bodies = [ob]
for nm, (x0, x1, z0, z1, nmax) in SPLIT.items():
    H = HEIGHT
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.verts.ensure_lookup_table()
    seen = set(); pick = set()
    for v in bm.verts:
        if v.index in seen: continue
        stack = [v]; comp = []; seen.add(v.index)
        while stack:
            a = stack.pop(); comp.append(a.index)
            for e in a.link_edges:
                b = e.other_vert(a)
                if b.index not in seen: seen.add(b.index); stack.append(b)
        cs = [bm.verts[i].co for i in comp]
        if len(comp) <= nmax and all(x0 * H <= c.x <= x1 * H and z0 * H <= c.z <= z1 * H for c in cs): pick.update(comp)
    bm.free()
    if not pick: continue
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
    for i in pick: ob.data.vertices[i].select = True
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.separate(type='SELECTED'); bpy.ops.object.mode_set(mode='OBJECT')
    new = [o for o in bpy.context.selected_objects if o is not ob][0]; new.name = nm; new.data.name = nm
    bodies.append(new); rep['split_' + nm] = len(pick)

# ---------------------------------------------------------------- exact T-pose (arms straight out along ±X)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE')
def aim(pb, target_dir):
    m = pb.matrix.copy(); head = m.translation.copy()
    cur = (m.to_3x3() @ Vector((0, 1, 0))).normalized()
    q = cur.rotation_difference(target_dir)
    r = q.to_matrix().to_4x4() @ Matrix.Translation(-head)
    pb.matrix = Matrix.Translation(head) @ r @ m
    bpy.context.view_layer.update()
for s, sx in (('left', 1), ('right', -1)):
    for n in ('UpperArm', 'LowerArm', 'Hand'):
        aim(arm.pose.bones[s + n], Vector((sx, 0, 0)))
    # legs straight down
    for n in ('UpperLeg', 'LowerLeg'):
        aim(arm.pose.bones[s + n], Vector((0, 0, -1)))
bpy.ops.object.mode_set(mode='OBJECT')
# bake the pose into the mesh and make it the rest pose
for bo in bodies:
    bpy.context.view_layer.objects.active = bo
    mod = next(m for m in bo.modifiers if m.type == 'ARMATURE')
    bpy.ops.object.modifier_apply(modifier=mod.name)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE')
bpy.ops.pose.armature_apply(selected=False)
bpy.ops.object.mode_set(mode='OBJECT')
for bo in bodies:
    m = bo.modifiers.new('Armature', 'ARMATURE'); m.object = arm

# report final joint positions (glTF / VRM space: y up, +z forward)
rep['joints'] = {b.name: [round(b.head_local.x, 4), round(b.head_local.z, 4), round(-b.head_local.y, 4)] for b in arm.data.bones}
for mat in {mt for bo in bodies for mt in bo.data.materials}:
    if mat and mat.node_tree:
        for n in mat.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED':
                n.inputs['Roughness'].default_value = 0.8
                if 'Specular IOR Level' in n.inputs: n.inputs['Specular IOR Level'].default_value = 0.2
rep['materials'] = [mt.name for mt in ob.data.materials if mt]

bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_skins=True, export_animations=False,
                          export_morph=False, export_apply=False, export_materials='EXPORT', export_texcoords=True, export_normals=True)
if REPORT: json.dump(rep, open(REPORT, 'w'), indent=1)
print('RIG_OK', json.dumps({k: v for k, v in rep.items() if k != 'joints'}))
