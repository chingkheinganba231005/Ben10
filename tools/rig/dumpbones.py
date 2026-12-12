import bpy, sys
argv = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=argv[0])
arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
bpy.context.view_layer.update()
for pb in arm.pose.bones:
    h = arm.matrix_world @ pb.head; t = arm.matrix_world @ pb.tail
    print('BONE', repr(pb.name), [round(v, 3) for v in h], [round(v, 3) for v in t])
from mathutils import Vector
lo = Vector((1e9,)*3); hi = Vector((-1e9,)*3)
dg = bpy.context.evaluated_depsgraph_get()
for o in bpy.context.scene.objects:
    if o.type != 'MESH': continue
    e = o.evaluated_get(dg); m = e.to_mesh()
    for v in m.vertices:
        p = o.matrix_world @ v.co; lo = Vector(map(min, lo, p)); hi = Vector(map(max, hi, p))
    print('MESH', o.name, len(m.polygons)); e.to_mesh_clear()
print('BBOX', [round(v,3) for v in lo], [round(v,3) for v in hi])
