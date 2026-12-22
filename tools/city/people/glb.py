# minimal GLB reader (numpy)
import json, struct, numpy as np
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}; NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
class GLB:
    def __init__(s, path):
        b = open(path, 'rb').read(); assert b[:4] == b'glTF'; o = 12; s.bin = b''
        while o < len(b):
            n, t = struct.unpack_from('<II', b, o); c = b[o+8:o+8+n]; o += 8 + n
            if t == 0x4E4F534A: s.j = json.loads(c)
            elif t == 0x004E4942: s.bin = c
    def acc(s, i):
        a = s.j['accessors'][i]; dt = CT[a['componentType']]; nc = NC[a['type']]; n = a['count']
        if 'bufferView' not in a: return np.zeros((n, nc), dt)
        v = s.j['bufferViews'][a['bufferView']]; off = v.get('byteOffset', 0) + a.get('byteOffset', 0); st = v.get('byteStride', 0); sz = np.dtype(dt).itemsize*nc
        if st and st != sz: r = np.stack([np.frombuffer(s.bin, dt, nc, off + k*st) for k in range(n)])
        else: r = np.frombuffer(s.bin, dt, n*nc, off).reshape(n, nc)
        return r.astype(np.float32)/np.iinfo(dt).max if a.get('normalized') else r
    def image(s, i):
        v = s.j['bufferViews'][s.j['images'][i]['bufferView']]; o = v.get('byteOffset', 0); return s.bin[o:o+v['byteLength']]
