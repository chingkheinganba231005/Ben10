# Blender (4.x): an already-skinned glTF (e.g. a Sketchfab model) -> upright, +Z-facing, T-posed glTF with VRM bone names.
# usage: blender -b --factory-startup -P remap.py -- in.glb map.json height out.glb
# map.json: {"bones": {srcName: vrmName}, "attach": {meshNameSubstring: vrmBoneName}, "forward": "+X", "drop": [meshNameSubstring], "heightFrom": [meshNameSubstring]}
import bpy, sys, json, math
from mathutils import Vector, Matrix
argv = sys.argv[sys.argv.index('--') + 1:]
SRC, MAP, HEIGHT, OUT = argv[0], json.load(open(argv[1])), float(argv[2]), argv[3]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
sc = bpy.context.scene
for o in list(sc.objects):
    if o.type == 'MESH' and any(s in o.name for s in MAP.get('drop', [])): bpy.data.objects.remove(o)
arm = next(o for o in sc.objects if o.type == 'ARMATURE')
if MAP.get('texture'):  # e.g. a spec/gloss material the importer dropped: wire the diffuse image into every material
    img = bpy.data.images.load(MAP['texture'])
    for m in bpy.data.materials:
        if not m.use_nodes: continue
        nt = m.node_tree; bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if not bsdf:  # e.g. a Glossy+Diffuse network: rebuild as Principled
            nt.nodes.clear(); bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled'); out = nt.nodes.new('ShaderNodeOutputMaterial')
            nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
        tx = nt.nodes.new('ShaderNodeTexImage'); tx.image = img
        nt.links.new(tx.outputs['Color'], bsdf.inputs['Base Color'])
        bsdf.inputs['Roughness'].default_value = 0.85; bsdf.inputs['Metallic'].default_value = 0
for o in sc.objects:
    if o.type == 'MESH' and o.data.shape_keys: o.shape_key_clear()  # modifiers can't be applied with shape keys
meshes = [o for o in sc.objects if o.type == 'MESH']
# make what we see the rest pose (importers often leave a non-rest pose on the armature)
def bake_pose_as_rest(objs):
    for o in objs:
        if any(m.type == 'ARMATURE' for m in o.modifiers):
            bpy.context.view_layer.objects.active = o
            md = next(m for m in o.modifiers if m.type == 'ARMATURE'); bpy.ops.object.modifier_apply(modifier=md.name)
            o['_skinned'] = 1
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode='POSE'); bpy.ops.pose.armature_apply(selected=False); bpy.ops.object.mode_set(mode='OBJECT')
    for o in objs:
        if o.get('_skinned'): md = o.modifiers.new('Armature', 'ARMATURE'); md.object = arm
bake_pose_as_rest(meshes)
# rename bones first (vertex groups follow bone renames)
for b in arm.data.bones:
    if b.name in MAP['bones']: b.name = MAP['bones'][b.name]
# rigid parts (e.g. a flame crown) -> skinned 100% to a bone
for o in meshes:
    if not any(m.type == 'ARMATURE' for m in o.modifiers):
        tgt = next((v for k, v in MAP.get('attach', {}).items() if k in o.name), None)
        if not tgt: continue
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
        vg = o.vertex_groups.new(name=tgt); vg.add(list(range(len(o.data.vertices))), 1.0, 'REPLACE')
        md = o.modifiers.new('Armature', 'ARMATURE'); md.object = arm
# flatten the hierarchy, keeping world transforms
for o in [arm] + meshes:
    mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
for o in list(sc.objects):
    if o.type == 'EMPTY': bpy.data.objects.remove(o)
def apply_all(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
apply_all([arm] + meshes)
# face -Y in Blender (= +Z in glTF)
fwd = MAP.get('forward', '-Y')
ang = {'+X': -math.pi / 2, '-X': math.pi / 2, '+Y': math.pi, '-Y': 0}[fwd]
R = Matrix.Rotation(ang, 4, 'Z')
for o in [arm] + meshes: o.matrix_world = R @ o.matrix_world
apply_all([arm] + meshes)
# scale + floor + centre
dg = bpy.context.evaluated_depsgraph_get()
def bbox(objs):
    bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get()
    lo = Vector((1e9,) * 3); hi = Vector((-1e9,) * 3)
    for o in objs:
        e = o.evaluated_get(dg); m = e.to_mesh()
        for v in m.vertices:
            p = o.matrix_world @ v.co; lo = Vector(map(min, lo, p)); hi = Vector(map(max, hi, p))
        e.to_mesh_clear()
    return lo, hi
hm = [o for o in meshes if any(s in o.name for s in MAP.get('heightFrom', [o.name]))] or meshes
lo, hi = bbox(hm); alo, ahi = bbox(meshes)
k = HEIGHT / (hi.z - alo.z)
T = Matrix.Scale(k, 4) @ Matrix.Translation(Vector((-(alo.x + ahi.x) / 2, -(alo.y + ahi.y) / 2, -alo.z)))
for o in [arm] + meshes: o.matrix_world = T @ o.matrix_world
apply_all([arm] + meshes)
if MAP.get('centerHips') and 'hips' in arm.data.bones:  # a long tail shifts the bbox centre: centre the body on the pelvis instead
    hp = arm.data.bones['hips'].head_local
    for o in [arm] + meshes: o.matrix_world = Matrix.Translation(Vector((-hp.x, -hp.y, 0))) @ o.matrix_world
    apply_all([arm] + meshes)
# exact T-pose
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE')
CHILD = {'UpperArm': 'LowerArm', 'LowerArm': 'Hand', 'UpperLeg': 'LowerLeg', 'LowerLeg': 'Foot', 'Foot': 'Toes'}
def aim(pb, d):
    m = pb.matrix.copy(); h = m.translation.copy()
    cur = (m.to_3x3() @ Vector((0, 1, 0))).normalized()
    for k, c in CHILD.items():  # aim along the limb (bone to child joint): a bone's own axis may point anywhere
        if pb.name.endswith(k) and pb.name[:-len(k)] + c in pbs:
            v = pbs[pb.name[:-len(k)] + c].matrix.translation - h
            if v.length > 1e-4: cur = v.normalized()
    q = cur.rotation_difference(d)
    pb.matrix = Matrix.Translation(h) @ q.to_matrix().to_4x4() @ Matrix.Translation(-h) @ m
    bpy.context.view_layer.update()
pbs = arm.pose.bones
for s, sx in (('left', 1), ('right', -1)):
    for n in ('UpperArm', 'LowerArm', 'Hand'):
        if s + n in pbs: aim(pbs[s + n], Vector((sx, 0, 0)))
    if MAP.get('aimLegs', True):
        for n in ('UpperLeg', 'LowerLeg'):
            if s + n in pbs: aim(pbs[s + n], Vector((0, 0, -1)))
    for n, d in MAP.get('pose', {}).get(s, {}).items():  # custom rest pose, e.g. a quadruped's front legs down to the ground
        if s + n in pbs: aim(pbs[s + n], Vector((d[0] * sx, d[1], d[2])).normalized())
bpy.ops.object.mode_set(mode='OBJECT')
for o in meshes:
    bpy.context.view_layer.objects.active = o
    md = next(m for m in o.modifiers if m.type == 'ARMATURE'); bpy.ops.object.modifier_apply(modifier=md.name)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE'); bpy.ops.pose.armature_apply(selected=False); bpy.ops.object.mode_set(mode='OBJECT')
for o in meshes:
    md = o.modifiers.new('Armature', 'ARMATURE'); md.object = arm; o.parent = arm
lo, hi = bbox(meshes)
per = {o.name: [list(map(lambda v: round(v, 2), b)) for b in bbox([o])] for o in meshes}
rep = {'per': per, 'bbox': [list(map(lambda v: round(v, 3), lo)), list(map(lambda v: round(v, 3), hi))],
       'joints': {b.name: [round(b.head_local.x, 3), round(b.head_local.z, 3), round(-b.head_local.y, 3)] for b in arm.data.bones if b.name in MAP['bones'].values()},
       'tris': sum(len(o.data.polygons) for o in meshes)}
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_skins=True, export_animations=False, export_morph=False, export_apply=False)
print('REMAP_OK', json.dumps(rep))
