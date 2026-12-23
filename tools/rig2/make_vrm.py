"""Turn a built character (export_glb.py: bind-pose GLB + rig sheet) into the VRM file the game loads.

The skin stays bound in the pose the model was made in (inverse bind matrices); the skeleton's rest pose in the file is
the canonical T-pose the VRM standard asks for. Materials and textures are taken over from an existing VRM by name, so the
look does not change. Helper bones (forearm twist, hip half-rotation) are plain nodes; the game drives them (rigdrive.js).

usage: python3 make_vrm.py built.glb rig.json look.vrm out.vrm "Name" [--own part=MeshName ...] [--mat new=old ...]
"""
import sys, json, struct
import numpy as np

args = sys.argv[1:]; own, matmap = {}, {}
while '--own' in args: i = args.index('--own'); k, v = args[i + 1].split('='); own[k] = v; del args[i:i + 2]
while '--mat' in args: i = args.index('--mat'); k, v = args[i + 1].split('='); matmap[k] = v; del args[i:i + 2]
SRC, RIG, LOOK, OUT, NAME = args[:5]


def load(p):
    b = open(p, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); o = 20 + n; ln = struct.unpack('<I', b[o:o + 4])[0]; return j, b[o + 8:o + 8 + ln]


js, bn = load(SRC); lk, lb = load(LOOK); rig = json.load(open(RIG))
TY = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}; NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def acc(i):
    a = js['accessors'][i]; v = js['bufferViews'][a['bufferView']]; t = TY[a['componentType']]; n = NC[a['type']]; o = v.get('byteOffset', 0) + a.get('byteOffset', 0); st = v.get('byteStride')
    if st and st != n * np.dtype(t).itemsize: raw = np.frombuffer(bn, np.uint8, st * (a['count'] - 1) + n * np.dtype(t).itemsize, o); return np.stack([np.frombuffer(raw[k * st:k * st + n * np.dtype(t).itemsize].tobytes(), t) for k in range(a['count'])])
    return np.frombuffer(bn, t, a['count'] * n, o).reshape(a['count'], n)


def qm(q): x, y, z, w = q; return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def mq(M):
    t = np.trace(M); q = np.zeros(4)
    if t > 0: s = 2 * np.sqrt(1 + t); q[:] = [(M[2, 1] - M[1, 2]) / s, (M[0, 2] - M[2, 0]) / s, (M[1, 0] - M[0, 1]) / s, s / 4]
    else: i = int(np.argmax(np.diag(M))); j, k = (i + 1) % 3, (i + 2) % 3; s = 2 * np.sqrt(1 + M[i, i] - M[j, j] - M[k, k]); q[i] = s / 4; q[j] = (M[j, i] + M[i, j]) / s; q[k] = (M[k, i] + M[i, k]) / s; q[3] = (M[k, j] - M[j, k]) / s
    return q / np.linalg.norm(q)


# ---- skeleton: rest = T-pose
B = rig['bones']; PAR = rig['parent']; J = {k: np.array(v, float) for k, v in rig['joints'].items()}; R = {b: qm(rig['R'][b]) for b in B}; P = {'hips': J['hips']}
for b in B[1:]: P[b] = P[PAR[b]] + R[PAR[b]] @ (J[b] - J[PAR[b]])
floor = min(P[s + 'Foot'][1] - J[s + 'Foot'][1] for s in ('left', 'right'))  # the legs are straight now: keep the soles on the ground
for b in B: P[b] = P[b] - np.array([0, floor, 0])
nodes = [{'name': b} for b in B]; ix = {b: i for i, b in enumerate(B)}
for b in B:
    n = nodes[ix[b]]; p = PAR.get(b)
    L, T = (R[b], P[b]) if p is None else (R[p].T @ R[b], R[p].T @ (P[b] - P[p])); n['rotation'] = [round(float(x), 7) for x in mq(L)]; n['translation'] = [round(float(x), 6) for x in T]
    if p is not None: nodes[ix[p]].setdefault('children', []).append(ix[b])

# ---- skin: every source mesh, grouped by material (and kept apart when the game switches a part on and off)
groups = {}
for nd in js['nodes']:
    if 'mesh' not in nd: continue
    names = [js['nodes'][k]['name'] for k in js['skins'][nd['skin']]['joints']]; m = js['meshes'][nd['mesh']]
    for q in m['primitives']:
        at = q['attributes']; mat = js['materials'][q['material']]['name']; key = (own.get(nd['name'], own.get(m.get('name'), 'Model')), matmap.get(mat, mat))
        jn = acc(at['JOINTS_0']).astype(int); wt = acc(at['WEIGHTS_0']).astype(np.float64); wt = wt / (255 if js['accessors'][at['WEIGHTS_0']]['componentType'] == 5121 else 65535 if js['accessors'][at['WEIGHTS_0']]['componentType'] == 5123 else 1); lut = np.array([ix[x] for x in names]); jn = lut[jn]; jn[wt <= 0] = 0
        wt /= np.maximum(wt.sum(1, keepdims=True), 1e-9); g = groups.setdefault(key, {'p': [], 'n': [], 'uv': [], 'j': [], 'w': [], 'i': [], 'c': 0}); g['p'].append(acc(at['POSITION'])); g['n'].append(acc(at['NORMAL'])); g['uv'].append(acc(at['TEXCOORD_0'])); g['j'].append(jn); g['w'].append(wt); g['i'].append(acc(q['indices']).reshape(-1).astype(np.int64) + g['c']); g['c'] += len(jn)

out = {'asset': {'version': '2.0', 'generator': 'Ben10 rig2'}, 'accessors': [], 'bufferViews': [], 'meshes': [], 'nodes': nodes}; blob = bytearray()


def view(b, target=None): 
    while len(blob) % 4: blob.append(0)
    v = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(b)}
    if target: v['target'] = target
    out['bufferViews'].append(v); blob.extend(b); return len(out['bufferViews']) - 1


def add(a, ct, ty, target=None, mm=False, norm=False):
    d = {'bufferView': view(a.astype(TY[ct]).tobytes(), target), 'componentType': ct, 'count': len(a), 'type': ty}
    if mm: d['min'] = [float(x) for x in a.min(0)]; d['max'] = [float(x) for x in a.max(0)]
    if norm: d['normalized'] = True
    out['accessors'].append(d); return len(out['accessors']) - 1


look = {m['name']: i for i, m in enumerate(lk['materials'])}; stem = lambda s: s.rsplit('.', 1)[0]; bystem = {stem(k): v for k, v in look.items()}; mesh = {}; tris = 0
for (name, mat), g in groups.items():
    p, n, uv, jn, w, i = (np.concatenate(g[k]) for k in ('p', 'n', 'uv', 'j', 'w', 'i')); W = np.round(w * 65535).astype(np.int64); W[np.arange(len(W)), W.argmax(1)] += 65535 - W.sum(1)
    mi = look.get(mat, bystem.get(stem(mat))); assert mi is not None, (mat, list(look))
    prim = {'attributes': {'POSITION': add(p.astype(np.float32), 5126, 'VEC3', 34962, True), 'NORMAL': add(n, 5126, 'VEC3', 34962), 'TEXCOORD_0': add(uv, 5126, 'VEC2', 34962), 'JOINTS_0': add(jn, 5121, 'VEC4', 34962), 'WEIGHTS_0': add(W, 5123, 'VEC4', 34962, norm=True)}, 'indices': add(i.reshape(-1, 1), 5125, 'SCALAR', 34963), 'material': mi}
    if name not in mesh: mesh[name] = len(out['meshes']); out['meshes'].append({'name': name, 'primitives': []})
    out['meshes'][mesh[name]]['primitives'].append(prim); tris += len(i) // 3
ibm = np.zeros((len(B), 16)); ibm[:, [0, 5, 10, 15]] = 1
for b in B: ibm[ix[b], 12:15] = -J[b]
out['skins'] = [{'joints': list(range(len(B))), 'skeleton': ix['hips'], 'inverseBindMatrices': add(ibm, 5126, 'MAT4')}]
for name, k in mesh.items(): nodes.append({'name': name, 'mesh': k, 'skin': 0})
nodes.append({'name': 'Armature', 'children': [ix['hips']]}); out['scenes'] = [{'nodes': [len(nodes) - 1] + list(range(len(B), len(nodes) - 1))}]; out['scene'] = 0

# ---- materials and textures as they were
out['materials'] = lk['materials']; imgs = []
for im in lk.get('images', []): v = lk['bufferViews'][im['bufferView']]; imgs.append({**{k: x for k, x in im.items() if k != 'bufferView'}, 'bufferView': view(lb[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']])})
for k in ('textures', 'samplers'):
    if k in lk: out[k] = lk[k]
out['images'] = imgs; HUMAN = [b for b in B if not b.endswith(('Twist', 'Half'))]
ex = lk['extensions']['VRMC_vrm']; out['extensions'] = {'VRMC_vrm': {**{k: v for k, v in ex.items() if k not in ('humanoid', 'firstPerson', 'lookAt', 'expressions')}, 'humanoid': {'humanBones': {b: {'node': ix[b]} for b in HUMAN}}}}
out['extensionsUsed'] = [e for e in lk['extensionsUsed'] if e != 'EXT_meshopt_compression' and e != 'KHR_mesh_quantization']; req = [e for e in lk.get('extensionsRequired', []) if e in ('KHR_texture_basisu',)]
if req: out['extensionsRequired'] = req
while len(blob) % 4: blob.append(0)
out['buffers'] = [{'byteLength': len(blob)}]; h = json.dumps(out, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4)
open(OUT, 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(h) + len(blob)) + struct.pack('<II', len(h), 0x4E4F534A) + h + struct.pack('<II', len(blob), 0x004E4942) + bytes(blob))
print('OK', OUT, len(B), 'bones', tris, 'tris', sum(g['c'] for g in groups.values()), 'verts', f'{(28 + len(h) + len(blob)) / 1e6:.2f} MB', 'floor', round(floor, 4))
