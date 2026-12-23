# Blender: glTF/GLB -> OBJ + MTL + textures (for landmarks.py / rig.py)
# usage: blender -b --factory-startup -P glb2obj.py -- in.glb out_dir
import bpy, sys, os
argv = sys.argv[sys.argv.index('--') + 1:]
src, out = argv[0], argv[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
for o in list(bpy.context.scene.objects):
    if o.type != 'MESH': continue
for img in bpy.data.images:
    if img.packed_file:
        ext = '.png' if img.file_format == 'PNG' else '.jpg'
        name = bpy.path.clean_name(img.name) + ext
        img.filepath_raw = os.path.join(out, name); img.save()
bpy.ops.wm.obj_export(filepath=os.path.join(out, 'Model.obj'), export_materials=True, path_mode='RELATIVE', export_uv=True, export_normals=True, apply_modifiers=True)
print('OBJ_OK')
