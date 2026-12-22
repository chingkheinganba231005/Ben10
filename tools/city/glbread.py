"""Minimal GLB reader: list of (positions, normals, uvs, indices, material index) in world space, plus the images."""
import json, struct, io
import numpy as np
from PIL import Image
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}; NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
def load(path):
    b = open(path, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); B = b[20 + n + 8:]
    def acc(i):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; t = CT[a['componentType']]; c = NC[a['type']]; off = v.get('byteOffset', 0) + a.get('byteOffset', 0); st = v.get('byteStride') or c * np.dtype(t).itemsize
        r = np.ndarray((a['count'], c), t, B, off, (st, np.dtype(t).itemsize)).astype(np.float64 if t == np.float32 else t); return r
    def mat(nd):
        if 'matrix' in nd: return np.array(nd['matrix'], float).reshape(4, 4).T
        T = np.eye(4); x, y, z, w = nd.get('rotation', [0, 0, 0, 1]); s = nd.get('scale', [1, 1, 1]); R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]); T[:3, :3] = R * np.array(s); T[:3, 3] = nd.get('translation', [0, 0, 0]); return T
    out = []
    def walk(i, M):
        nd = j['nodes'][i]; W = M @ mat(nd)
        if 'mesh' in nd:
            for p in j['meshes'][nd['mesh']]['primitives']:
                a = p['attributes']; P = acc(a['POSITION']) @ W[:3, :3].T + W[:3, 3]; N = acc(a['NORMAL']) @ np.linalg.inv(W[:3, :3]) if 'NORMAL' in a else None; U = acc(a['TEXCOORD_0']) if 'TEXCOORD_0' in a else np.zeros((len(P), 2)); I = acc(p['indices']).ravel().astype(int) if 'indices' in p else np.arange(len(P)); out.append((P, N, U, I.reshape(-1, 3), p.get('material', 0), nd.get('name', '')))
        for c in nd.get('children', []): walk(c, W)
    for r in j['scenes'][j.get('scene', 0)]['nodes']: walk(r, np.eye(4))
    def img(i):
        im = j['images'][j['textures'][i]['source']]; v = j['bufferViews'][im['bufferView']]; return Image.open(io.BytesIO(B[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]))
    return out, j, img
