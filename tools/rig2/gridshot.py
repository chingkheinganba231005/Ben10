"""Blender: render a source OBJ (normalised like meshload.Mesh) with a metric grid and optional joint markers, for
placing and checking joints by eye. Coordinates on the grid are VRM space (x = character's left, y up, z forward).
usage: python gridshot.py in.obj height out_prefix view:cx:cy:size[:res] ... [--joints joints.json] [--flipx] [--hide comp,comp]"""
import bpy, sys, json, math
import numpy as np
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view
from PIL import Image, ImageDraw, ImageFont

args = sys.argv[1:]
opts = {}
while any(a.startswith('--') for a in args):
    i = next(i for i, a in enumerate(args) if a.startswith('--'))
    k = args[i][2:]
    if k in ('flipx', 'wire', 'xray'): opts[k] = True; args.pop(i)
    else: opts[k] = args[i + 1]; del args[i:i + 2]
src, height, out = args[0], float(args[1]), args[2]
shots = args[3:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.wm.obj_import(filepath=src)
sc = bpy.context.scene
obs = [o for o in sc.objects if o.type == 'MESH']
for o in obs: o.select_set(True)
bpy.context.view_layer.objects.active = obs[0]
if len(obs) > 1: bpy.ops.object.join()
ob = bpy.context.view_layer.objects.active
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
co = np.array([v.co[:] for v in ob.data.vertices])  # blender: X, Y=-z_obj, Z=y_obj
P = np.stack([co[:, 0], co[:, 2], -co[:, 1]], 1)    # -> obj/VRM space
if opts.get('flipx'): P[:, 0] *= -1
mn, mx = P.min(0), P.max(0)
P = (P - [(mn[0] + mx[0]) / 2, mn[1], (mn[2] + mx[2]) / 2]) * (height / (mx[1] - mn[1]))
B = np.stack([P[:, 0], -P[:, 2], P[:, 1]], 1)
ob.data.vertices.foreach_set('co', B.reshape(-1))
ob.data.update()
if opts.get('wire'):
    md = ob.modifiers.new('w', 'WIREFRAME'); md.thickness = height * 0.0004; md.use_replace = False
sc.render.engine = 'BLENDER_WORKBENCH'
sh = sc.display.shading; sh.light = 'STUDIO'; sh.color_type = 'TEXTURE'; sh.show_cavity = True
if opts.get('xray'): sh.show_xray = True; sh.xray_alpha = 0.35
sc.world = bpy.data.worlds.new('w'); sc.world.color = (0.35, 0.37, 0.4); sc.view_settings.view_transform = 'Standard'
cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); sc.collection.objects.link(cam); sc.camera = cam; cd.type = 'ORTHO'
J = json.load(open(opts['joints'])) if 'joints' in opts else {}
LINKS = [('hips', 'spine'), ('spine', 'chest'), ('chest', 'upperChest'), ('upperChest', 'neck'), ('neck', 'head'), ('head', 'headTop')]
for s in ('left', 'right'):
    LINKS += [('upperChest', s + 'Shoulder'), (s + 'Shoulder', s + 'UpperArm'), (s + 'UpperArm', s + 'LowerArm'), (s + 'LowerArm', s + 'Hand'),
              ('hips', s + 'UpperLeg'), (s + 'UpperLeg', s + 'LowerLeg'), (s + 'LowerLeg', s + 'Foot'), (s + 'Foot', s + 'Toes'), (s + 'Toes', s + 'ToeTip')]
    for f in ('Index', 'Middle', 'Ring', 'Little'):
        LINKS += [(s + 'Hand', s + f + 'Proximal'), (s + f + 'Proximal', s + f + 'Intermediate'), (s + f + 'Intermediate', s + f + 'Distal'), (s + f + 'Distal', s + f + 'Tip')]
    LINKS += [(s + 'Hand', s + 'ThumbMetacarpal'), (s + 'ThumbMetacarpal', s + 'ThumbProximal'), (s + 'ThumbProximal', s + 'ThumbDistal'), (s + 'ThumbDistal', s + 'ThumbTip')]
LINKS += [('head', 'leftEye'), ('head', 'rightEye'), ('head', 'jaw'), ('jaw', 'jawTip')]
DIRS = {'front': (0, -1, 0), 'back': (0, 1, 0), 'left': (1, 0, 0), 'right': (-1, 0, 0), 'top': (0, 0, 1), 'bottom': (0, 0, -1)}
for spec in shots:
    parts = spec.split(':'); view = parts[0]
    if view == 'at':  # at:dx,dy,dz:cx,cy,cz:size[:res]  (VRM space direction towards the camera, and centre)
        dv = [float(x) for x in parts[1].split(',')]; cv = [float(x) for x in parts[2].split(',')]
        size = float(parts[3]); res = int(parts[4]) if len(parts) > 4 else 900
        d = Vector((dv[0], -dv[2], dv[1])).normalized(); c = Vector((cv[0], -cv[2], cv[1])); cx, cy = cv[0], cv[1]
    else:
        cx, cy, size = (float(x) for x in parts[1:4]); res = int(parts[4]) if len(parts) > 4 else 900
        d = Vector(DIRS[view]) if view in DIRS else Vector([float(x) for x in view.split(',')]).normalized()
    # centre given in VRM space (x, y, z?) -> for front/back use (cx, cy) as (x, y); left/right as (z, y); top as (x, z)
    if view == 'at': pass
    elif view in ('front', 'back'): c = Vector((cx, 0, cy))
    elif view in ('left', 'right'): c = Vector((0, -cx, cy))
    elif view in ('top', 'bottom'): c = Vector((cx, -cy, 0.7))
    else: c = Vector((cx, 0, cy))
    cd.ortho_scale = size; cd.clip_end = height * 10
    cam.location = c + d * height * 4; cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    sc.render.resolution_x = sc.render.resolution_y = res
    f = f'{out}_{view if view in DIRS else "v"}_{cx:+.2f}_{cy:+.2f}.png' if view != 'at' else f'{out}_at{shots.index(spec)}.png'; sc.render.filepath = f
    bpy.ops.render.render(write_still=True)
    bpy.context.view_layer.update()
    im = Image.open(f).convert('RGB'); dr = ImageDraw.Draw(im, 'RGBA'); W = im.size[0]
    def px(p):  # VRM-space point -> pixel
        q = world_to_camera_view(sc, cam, Vector((p[0], -p[2], p[1]))); return (q.x * W, (1 - q.y) * W)
    # grid: 1 cm minor (if zoomed), 5/10 cm major in the view plane
    step = 0.01 if size < 0.5 else 0.05
    if view == 'at': step = None
    ax = {'front': (0, 1), 'back': (0, 1), 'left': (2, 1), 'right': (2, 1), 'top': (0, 2), 'bottom': (0, 2)}.get(view, (0, 1))
    lo = [c[0] - size, c[2] - size]; 
    cen = {'front': (cx, cy), 'back': (cx, cy), 'left': (cx, cy), 'right': (cx, cy), 'top': (cx, cy), 'bottom': (cx, cy)}.get(view, (cx, cy))
    for a in (np.arange(math.floor((cen[0] - size) / step) * step, cen[0] + size, step) if step else []):
        for b in (0,):
            p0 = [0, 0, 0]; p1 = [0, 0, 0]; p0[ax[0]] = a; p1[ax[0]] = a; p0[ax[1]] = cen[1] - size; p1[ax[1]] = cen[1] + size
            major = abs(round(a / (step * 5)) * step * 5 - a) < 1e-6
            dr.line([px(p0), px(p1)], fill=(255, 255, 255, 90 if major else 35), width=1)
            if major: x, y = px(p0); dr.text((px([a if ax[0] == 0 else 0, cen[1] + size * 0.97 if ax[1] == 1 else 0, a if ax[0] == 2 else (cen[1] + size * 0.97 if ax[1] == 2 else 0)])[0] + 2, 4), f'{a:+.2f}', fill=(255, 255, 255, 200))
    for b in (np.arange(math.floor((cen[1] - size) / step) * step, cen[1] + size, step) if step else []):
        p0 = [0, 0, 0]; p1 = [0, 0, 0]; p0[ax[1]] = b; p1[ax[1]] = b; p0[ax[0]] = cen[0] - size; p1[ax[0]] = cen[0] + size
        major = abs(round(b / (step * 5)) * step * 5 - b) < 1e-6
        dr.line([px(p0), px(p1)], fill=(255, 255, 255, 90 if major else 35), width=1)
        if major: dr.text((4, px(p0)[1] + 2), f'{b:+.2f}', fill=(255, 255, 255, 200))
    r = max(3, W // 220)
    for a, b in LINKS:
        if a in J and b in J: dr.line([px(J[a]), px(J[b])], fill=(255, 40, 200, 230), width=2)
    for k, p in J.items():
        x, y = px(p); dr.ellipse([x - r, y - r, x + r, y + r], outline=(255, 255, 0, 255), width=2)
    im.save(f)
    print('SHOT', f)
