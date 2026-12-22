"""Turns one vehicle model into the city's format: nose towards +z, wheels on the ground, metres; a body and one wheel in
three levels of detail sharing one baked texture page.
usage: blender -b --factory-startup -P bake_cars.py -- <name> <in.glb> <out dir>
writes <name>.npz (colour, roughness/metal/source material, opacity, position and shade maps), <name>_geo.npz, <name>.json; pack_cars.py joins them"""
import bpy, sys, json, re, math, os
import numpy as np
from mathutils import Vector, Matrix

name, inp, out = sys.argv[sys.argv.index('--') + 1:][:3]; RES = 1024
SPEC = {  # length, turn round, materials to drop, painted, glass, lamps, wheels, triangles near / wheel / far
    'taxi': dict(L=5.38, flip=0, drop='interior', paint='main_frame', glass='glass_window', lamp='^glass$', wheel='wheels_and_parts', n=(7600, 420, 1500)),
    'sedan': dict(L=5.2, flip=0, drop='interior', dropobj='taxi_sign', paint='main_frame', glass='glass_window', lamp='^glass$', wheel='wheels_and_parts', n=(7000, 420, 1500)),
    'suv': dict(L=4.75, flip=0, turn=90, only=lambda c: c[0] < -3, drop='SNOW|SUIT|HAIR|SKIN|EYE|LEATHER', paint='', glass='', lamp='', wheel='', wheelobj='WHEEL_', n=(8200, 460, 1600)),
    'police': dict(L=5.6, flip=0, drop='interior', paint='', glass='glass', lamp='roof_lights', wheel='wheel|brake', n=(7600, 420, 1500)),
    'classic': dict(L=5.2, flip=1, drop='Dome|License', paint='Paint', glass='Glass', lamp='Lights', wheel='Wheel', dropobj='trim2_M_Badge|badge|screws|Circle|ground', n=(7600, 420, 1500)),
    'sports': dict(L=4.55, flip=0, drop='', paint='Body_1|Body 1', glass='Glass|Window', lamp='HeadLight|TailLight|Light', wheel='', wheelobj='^Wheel', n=(8200, 460, 1600)),
    'van': dict(L=4.95, flip=0, drop='tissu', paint='metal_blanc', glass='^verre', lamp='phare', wheel='pneu', wheelgrow=True, n=(8200, 460, 1600)),
    'bus': dict(L=11.8, flip=1, drop='Interior|IntDoors|Shadow', paint='RoAZ_5236', glass='', lamp='', wheel='BusWheel', n=(1500, 420, 900)),
}[name]
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=inp); sc = bpy.context.scene
def sel(obs, act=None):
    bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in obs]; bpy.context.view_layer.objects.active = act or obs[0]
ms = [o for o in sc.objects if o.type == 'MESH']; sel(ms); bpy.ops.object.make_single_user(object=True, obdata=True); bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM'); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for o in list(ms):
    if SPEC.get('only') and not SPEC['only'](sum((Vector(c) for c in o.bound_box), Vector()) / 8): bpy.data.objects.remove(o); ms.remove(o); continue
    if SPEC.get('dropobj') and re.search(SPEC['dropobj'], o.name): bpy.data.objects.remove(o); ms.remove(o); continue
    if SPEC.get('wheelobj') and re.search(SPEC['wheelobj'], o.name): o['wheel'] = 1
# tag wheel faces with an attribute, then join everything
for o in ms:
    a = o.data.attributes.new('wh', 'INT', 'FACE'); v = [1 if (o.get('wheel') or (SPEC['wheel'] and o.data.materials and re.search(SPEC['wheel'], o.data.materials[min(p.material_index, len(o.data.materials) - 1)].name))) else 0 for p in o.data.polygons]; a.data.foreach_set('value', v)
    uv = o.data.uv_layers
    while len(uv) > 1: uv.remove(uv[len(uv) - 1])
    if not uv: uv.new(name='src')
    uv[0].name = 'src'
    for at in [q.name for q in o.data.attributes if q.name.startswith('Color') or q.domain == 'CORNER' and q.data_type in ('BYTE_COLOR', 'FLOAT_COLOR')]: o.data.attributes.remove(o.data.attributes[at])
sel(ms); bpy.ops.object.join(); car = bpy.context.object
for m in car.modifiers: car.modifiers.remove(m)
# drop unwanted materials
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
if SPEC['drop']:
    bad = {i for i, m in enumerate(car.data.materials) if m and re.search(SPEC['drop'], m.name)}
    for p in car.data.polygons: p.select = p.material_index in bad
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.delete(type='FACE'); bpy.ops.object.mode_set(mode='OBJECT')
# scale, centre, turn
if SPEC.get('turn'): car.data.transform(Matrix.Rotation(math.radians(SPEC['turn']), 4, 'Z'))
def co(o): a = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get('co', a); return a.reshape(-1, 3)
P = co(car); lo, hi = np.percentile(P, .01, 0), np.percentile(P, 99.99, 0); s = SPEC['L'] / (hi[1] - lo[1]); M = Matrix.Scale(s, 4) @ Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]))
if SPEC['flip']: M = Matrix.Rotation(math.pi, 4, 'Z') @ M
car.data.transform(M); car.data.update(); P = co(car); print('BOX', P.min(0).round(2), P.max(0).round(2), 'tris', sum(len(p.vertices) - 2 for p in car.data.polygons))
# ---- wheels: faces marked as wheels near one of the four corners
wh = np.zeros(len(car.data.polygons), int); car.data.attributes['wh'].data.foreach_get('value', wh); C = np.array([p.center for p in car.data.polygons]); W = hi[0] - lo[0]; W = P[:, 0].max() - P[:, 0].min()
cand = (wh == 1) & (C[:, 2] < .95) & (np.abs(C[:, 0]) > W * .22); cent = []
for sx in (-1, 1):
    for sy in (-1, 1):
        f = cand & (np.sign(C[:, 0]) == sx) & (np.sign(C[:, 1]) == sy); vs = np.unique(np.concatenate([car.data.polygons[i].vertices[:] for i in np.nonzero(f)[0]])) if f.any() else []
        if len(vs): q = P[vs]; a, b = np.percentile(q, 1, 0), np.percentile(q, 99, 0); c = (a + b) / 2; cent.append((sx, sy, c, (b - a)))
for c in cent: print('WHEEL', c[0], c[1], c[2].round(3), c[3].round(3))
R = float(np.median([max(c[3][1], c[3][2]) for c in cent]) / 2); ax = {(c[0], c[1]): c[2] for c in cent}; ty = {sy: float(np.mean([ax[(sx, sy)][1] for sx in (-1, 1)])) for sy in (-1, 1)}; tx = float(np.mean([abs(c[2][0]) for c in cent])); ww = float(np.median([c[3][0] for c in cent])); print('R', round(R, 3), 'track', round(tx, 3), 'axles', ty, 'width', round(ww, 3))
isw = np.zeros(len(wh), bool)
for sy in (-1, 1):
    d = np.hypot(C[:, 1] - ty[sy], C[:, 2] - R); isw |= (d < R * 1.04) & (np.abs(np.abs(C[:, 0]) - tx) < ww * .75) & ((wh == 1) | bool(SPEC.get('wheelgrow')) & (d < R * .8))
for p, w in zip(car.data.polygons, isw): p.select = bool(w)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.separate(type='SELECTED'); bpy.ops.object.mode_set(mode='OBJECT'); wheels = [o for o in bpy.context.selected_objects if o != car][0]
for p in wheels.data.polygons: p.select = not (p.center[0] > 0 and p.center[1] < 0)   # keep the front wheel on +x
sel([wheels]); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.delete(type='FACE'); bpy.ops.object.mode_set(mode='OBJECT'); q = co(wheels); wc = Vector((ax[(1, -1)][0], (np.percentile(q[:, 1], .5) + np.percentile(q[:, 1], 99.5)) / 2, (q[:, 2].min() + q[:, 2].max()) / 2)); wheels.data.transform(Matrix.Translation(-wc)); R = float((q[:, 2].max() - q[:, 2].min()) / 2)

def strip_small(c, size):
    import bmesh
    bm = bmesh.new(); bm.from_mesh(c.data); bm.verts.ensure_lookup_table(); seen = set(); dead = []
    for v in bm.verts:
        if v.index in seen: continue
        st, comp = [v], []; seen.add(v.index)
        while st:
            a = st.pop(); comp.append(a)
            for e in a.link_edges:
                b = e.other_vert(a)
                if b.index not in seen: seen.add(b.index); st.append(b)
        q = np.array([w.co for w in comp]); d = np.sort(q.max(0) - q.min(0))
        if d[2] < size or d[2] * d[1] < size * size * .35: dead += comp
    bmesh.ops.delete(bm, geom=dead, context='VERTS'); bm.to_mesh(c.data); bm.free()
def reduce(o, n, nm, strip=0):
    c = o.copy(); c.data = o.data.copy(); c.name = nm; sc.collection.objects.link(c)
    if strip: strip_small(c, strip)
    sel([c]); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=.0006); bpy.ops.mesh.quads_convert_to_tris(); bpy.ops.object.mode_set(mode='OBJECT'); t = len(c.data.polygons)
    if t > n: m = c.modifiers.new('d', 'DECIMATE'); m.ratio = n / t; m.use_collapse_triangulate = True; bpy.ops.object.modifier_apply(modifier='d')
    sel([c]); bpy.ops.object.shade_smooth()
    if hasattr(c.data, 'use_auto_smooth'): c.data.use_auto_smooth = True; c.data.auto_smooth_angle = math.radians(38)
    else: bpy.ops.object.shade_smooth_by_angle(angle=math.radians(38))
    m = c.modifiers.new('n', 'WEIGHTED_NORMAL'); m.mode = 'FACE_AREA_WITH_ANGLE'; m.weight = 80; m.keep_sharp = True; bpy.ops.object.modifier_apply(modifier='n'); print(nm, t, '->', len(c.data.polygons)); return c
near = reduce(car, SPEC['n'][0], 'near'); wheel = reduce(wheels, SPEC['n'][1], 'wheel')
# ---- one texture page for body and wheel
for o in (near, wheel): o.data.uv_layers.new(name='atlas'); o.data.uv_layers.active = o.data.uv_layers['atlas']; o.data.uv_layers['atlas'].active_render = False; o.data.uv_layers['src'].active_render = True
sel([near, wheel], near); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=.004, area_weight=.3, correct_aspect=True, scale_to_bounds=False); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(margin=.004, rotate=True); bpy.ops.object.mode_set(mode='OBJECT')
# ---- far version: body and four wheels in one mesh, same page
def hull(o, n, vox, nm):
    c = o.copy(); c.data = o.data.copy(); c.name = nm; sc.collection.objects.link(c); sel([c]); m = c.modifiers.new('so', 'SOLIDIFY'); m.thickness = vox * 1.3; bpy.ops.object.modifier_apply(modifier='so'); m = c.modifiers.new('r', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = vox; bpy.ops.object.modifier_apply(modifier='r')
    import bmesh; bm = bmesh.new(); bm.from_mesh(c.data); bm.verts.ensure_lookup_table(); seen = np.zeros(len(bm.verts), bool); best = []
    for v in bm.verts:   # the outside skin only
        if seen[v.index]: continue
        st, comp = [v], []; seen[v.index] = True
        while st:
            q = st.pop(); comp.append(q)
            for e in q.link_edges:
                w = e.other_vert(q)
                if not seen[w.index]: seen[w.index] = True; st.append(w)
        best.append(comp)
    ext = lambda k: max(np.ptp([v.co[i] for v in k]) for i in range(3)); big = max(best, key=ext); bmesh.ops.delete(bm, geom=[v for k in best if k is not big for v in k], context='VERTS'); bm.to_mesh(c.data); bm.free()
    t = len(c.data.polygons) * 2; m = c.modifiers.new('d', 'DECIMATE'); m.ratio = n / t; m.use_collapse_triangulate = True; m.use_symmetry = True; m.symmetry_axis = 'X'; bpy.ops.object.modifier_apply(modifier='d'); bpy.ops.object.shade_smooth(); c.data.use_auto_smooth = True; c.data.auto_smooth_angle = math.radians(30); m = c.modifiers.new('n', 'WEIGHTED_NORMAL'); m.weight = 80; bpy.ops.object.modifier_apply(modifier='n'); print(nm, 'hull', t, '->', len(c.data.polygons)); return c
fb = hull(near, SPEC['n'][2] - 4 * 90, .045 if name != 'bus' else .09, 'far'); fw = []
for sx in (1, -1):
    for sy in (-1, 1):
        w = reduce(wheel, 90, 'fw'); w.data.transform(Matrix.Translation((sx * tx, ty[sy], R)) @ (Matrix.Rotation(math.pi, 4, 'Z') if sx < 0 else Matrix.Identity(4))); fw.append(w)
nw = sum(len(w.data.polygons) for w in fw); sel([fb] + fw, fb); bpy.ops.object.join(); far = bpy.context.object; far['nw'] = nw
# ---- bake
sc.render.engine = 'CYCLES'; sc.cycles.samples = 1; sc.cycles.use_denoising = False; sc.render.bake.margin = 10; sc.render.bake.use_clear = False
mats = {m for o in (near, wheel) for m in o.data.materials if m}; names = sorted(m.name for m in mats); rx = lambda k, m: bool(SPEC[k]) and bool(re.search(SPEC[k], m.name))
def bsdf(m): return next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
def prep(img, fn):
    for m in mats:
        m.use_nodes = True; nt = m.node_tree; [nt.nodes.remove(n) for n in list(nt.nodes) if n.name.startswith('BK')]; e = nt.nodes.new('ShaderNodeEmission'); e.name = 'BKe'; o = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'); nt.links.new(e.outputs[0], o.inputs[0]); fn(m, nt, e, bsdf(m)); t = nt.nodes.new('ShaderNodeTexImage'); t.name = 'BKi'; t.image = img; nt.nodes.active = t; [setattr(n, 'select', n == t) for n in nt.nodes]
def src(nt, b, k, dv):
    if b is None: return None, dv
    i = b.inputs[k]; return (i.links[0].from_socket if i.links else None), (i.default_value if not i.links else dv)
def newimg(n, res, srgb): im = bpy.data.images.new(n, res, res, alpha=True, float_buffer=not srgb); im.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'; return im
def bake(im, typ='EMIT', spp=1): sc.cycles.samples = spp; sel([near, wheel], near); bpy.ops.object.bake(type=typ, margin=10, use_clear=False, uv_layer='atlas')
near.hide_render = wheel.hide_render = False; car.hide_render = wheels.hide_render = far.hide_render = True; wheel.location = (0, 0, 40)
def fcol(m, nt, e, b):
    s1, v = src(nt, b, 'Base Color', (.5, .5, .5, 1))
    if s1 is not None: nt.links.new(s1, e.inputs[0])
    else: e.inputs[0].default_value = v
IC = newimg('c', RES, False); prep(IC, fcol); bake(IC)
def fmat(m, nt, e, b):
    rs, rv = src(nt, b, 'Roughness', .6); me, mv = src(nt, b, 'Metallic', 0.0); cb = nt.nodes.new('ShaderNodeCombineColor'); cb.name = 'BKc'
    if rs is not None: nt.links.new(rs, cb.inputs[0])
    else: cb.inputs[0].default_value = rv
    if me is not None: nt.links.new(me, cb.inputs[1])
    else: cb.inputs[1].default_value = mv
    cb.inputs[2].default_value = (names.index(m.name) + 1) / 64; nt.links.new(cb.outputs[0], e.inputs[0])
IM = newimg('m', RES, False); prep(IM, fmat); bake(IM)
def fop(m, nt, e, b):
    sa, av = src(nt, b, 'Alpha', 1.0)
    if sa is not None: nt.links.new(sa, e.inputs[0])
    else: e.inputs[0].default_value = (av, av, av, 1)
IO = newimg('o', RES, False); prep(IO, fop); bake(IO)
def fpos(m, nt, e, b): g = nt.nodes.new('ShaderNodeTexCoord'); g.name = 'BKg'; v = nt.nodes.new('ShaderNodeVectorMath'); v.name = 'BKv'; v.operation = 'MULTIPLY_ADD'; v.inputs[1].default_value = (1 / 14,) * 3; v.inputs[2].default_value = (.5,) * 3; nt.links.new(g.outputs['Object'], v.inputs[0]); nt.links.new(v.outputs[0], e.inputs[0])
IP = newimg('p', RES, False); prep(IP, fpos); bake(IP)
IA = newimg('a', RES, False); prep(IA, lambda m, nt, e, b: None); w = bpy.data.worlds.new('w'); sc.world = w; bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, 0)); bpy.context.object.location.z = -.01; bake(IA, 'AO', 20)
px = lambda im: np.array(im.pixels[:], np.float32).reshape(RES, RES, 4)[::-1]
np.savez_compressed(f'{out}/{name}.npz', c=px(IC)[..., :3].astype(np.float16), m=px(IM)[..., :3], o=px(IO)[..., 0].astype(np.float16), p=px(IP)[..., :3].astype(np.float16), a=px(IA)[..., 0].astype(np.float16)); wheel.location = (0, 0, 0)
# ---- export the geometry with the new coordinates only
for o in (near, wheel, far):
    uv = o.data.uv_layers
    while len(uv) > (2 if 'atlas' in uv else 1): uv.remove(uv[len(uv) - 1])
    if not uv: uv.new(name='atlas')
    if 'src' in uv: uv.remove(uv['src'])
    uv[0].name = 'UVMap'; o.data.materials.clear(); [o.data.attributes.remove(a) for a in list(o.data.attributes) if a.name == 'wh']
from mathutils.bvhtree import BVHTree
from mathutils.geometry import barycentric_transform
def sampler(o):
    me = o.data; me.calc_loop_triangles(); V = [v.co.copy() for v in me.vertices]; T = [tuple(t.vertices) for t in me.loop_triangles]; L = [tuple(t.loops) for t in me.loop_triangles]; bvh = BVHTree.FromPolygons(V, T); uv = me.uv_layers[0].data
    def f(p):
        q, n, i, d = bvh.find_nearest(p); a, b, c = (V[k] for k in T[i]); ua, ub, uc = (uv[k].uv.to_3d() for k in L[i]); r = barycentric_transform(q, a, b, c, ua, ub, uc); return r.x, r.y
    return f
geo = {}
for o in (near, wheel, far):
    me = o.data; me.calc_loop_triangles()
    if hasattr(me, 'calc_normals_split'): me.calc_normals_split()
    lt = np.empty(len(me.loop_triangles) * 3, int); me.loop_triangles.foreach_get('loops', lt); V = co(o); vi = np.empty(len(me.loops), int); me.loops.foreach_get('vertex_index', vi); nn = np.empty(len(me.loops) * 3); me.loops.foreach_get('normal', nn); uv = np.empty(len(me.loops) * 2); me.uv_layers[0].data.foreach_get('uv', uv)
    p, n, u = V[vi[lt]], nn.reshape(-1, 3)[lt], uv.reshape(-1, 2)[lt]; t = p.reshape(-1, 3, 3); ok = np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1) > 1e-9; k = np.repeat(ok, 3)
    key = {near: 'near', wheel: 'wheel', far: 'far'}[o]; geo[key + '_p'] = p[k].astype(np.float32); geo[key + '_n'] = n[k].astype(np.float32); geo[key + '_u'] = u[k].astype(np.float32)
    if o is far:   # four samples per triangle: its middle and towards each corner
        fn, fw_ = sampler(near), sampler(wheel); tri = p[k].reshape(-1, 3, 3).astype(float); W = np.array([[1, 1, 1], [3, 1, 1], [1, 3, 1], [1, 1, 3]], float); W /= W.sum(1, keepdims=True); S = np.zeros((len(tri), 4, 2), np.float32); nwheel = far['nw']
        for i, t3 in enumerate(tri):
            for q in range(4):
                c3 = W[q] @ t3; wh = i >= len(tri) - nwheel
                if wh: sx = 1 if c3[0] > 0 else -1; yy = ty[-1] if abs(c3[1] - ty[-1]) < abs(c3[1] - ty[1]) else ty[1]; S[i, q] = fw_(Vector((sx * (c3[0] - sx * tx), sx * (c3[1] - yy), c3[2] - R)))
                else: S[i, q] = fn(Vector(c3))
        geo['far_s'] = S
np.savez_compressed(f'{out}/{name}_geo.npz', **geo)
P = co(near); json.dump(dict(mats=names, L=SPEC['L'], R=R, tx=tx, ty=[-ty[-1], -ty[1]], w=ww, box=[P.min(0).tolist(), P.max(0).tolist()], tris=[len(near.data.polygons), len(wheel.data.polygons), len(far.data.polygons)]), open(f'{out}/{name}.json', 'w')); print('DONE', name)
