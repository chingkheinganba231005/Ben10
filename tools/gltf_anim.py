"""Minimal glTF (.glb) animation reader + forward kinematics (numpy). Used by retarget.py."""
import json, struct
import numpy as np

COMP = {5126: (np.float32, 4), 5122: (np.int16, 2), 5123: (np.uint16, 2), 5120: (np.int8, 1), 5121: (np.uint8, 1)}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

def qmul(a, b):
    ax, ay, az, aw = np.moveaxis(a, -1, 0); bx, by, bz, bw = np.moveaxis(b, -1, 0)
    return np.stack([aw*bx + ax*bw + ay*bz - az*by, aw*by - ax*bz + ay*bw + az*bx,
                     aw*bz + ax*by - ay*bx + az*bw, aw*bw - ax*bx - ay*by - az*bz], -1)
def qinv(a): return a * np.array([-1, -1, -1, 1.0])
def qrot(q, v):
    vq = np.concatenate([v, np.zeros(v.shape[:-1] + (1,))], -1)
    return qmul(qmul(q, vq), qinv(q))[..., :3]
def qnorm(q): return q / np.linalg.norm(q, axis=-1, keepdims=True)

class GLB:
    def __init__(self, path):
        b = open(path, 'rb').read()
        jl = struct.unpack('<I', b[12:16])[0]
        self.j = json.loads(b[20:20 + jl])
        off = 20 + jl
        bl = struct.unpack('<I', b[off:off + 4])[0]
        self.bin = b[off + 8: off + 8 + bl]
        self.nodes = self.j['nodes']
        self.parent = [-1] * len(self.nodes)
        for i, n in enumerate(self.nodes):
            for c in n.get('children', []): self.parent[c] = i
        self.byname = {n.get('name'): i for i, n in enumerate(self.nodes)}
        # topological order (parents first)
        order, seen = [], set()
        def visit(i):
            if i in seen: return
            if self.parent[i] >= 0: visit(self.parent[i])
            seen.add(i); order.append(i)
        for i in range(len(self.nodes)): visit(i)
        self.order = order

    def acc(self, ai):
        a = self.j['accessors'][ai]; bv = self.j['bufferViews'][a['bufferView']]
        dt, sz = COMP[a['componentType']]; n = NCOMP[a['type']]
        start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        arr = np.frombuffer(self.bin, dtype=dt, count=a['count'] * n, offset=start).reshape(a['count'], n).astype(np.float64)
        if a.get('normalized') or (a['componentType'] != 5126 and n == 4):
            arr = arr / float(np.iinfo(dt).max)
        return arr

    def rest(self):
        T = np.zeros((len(self.nodes), 3)); R = np.tile([0, 0, 0, 1.0], (len(self.nodes), 1)); S = np.ones((len(self.nodes), 3))
        for i, n in enumerate(self.nodes):
            if 'translation' in n: T[i] = n['translation']
            if 'rotation' in n: R[i] = n['rotation']
            if 'scale' in n: S[i] = n['scale']
        return T, R, S

    def anim_names(self): return [a['name'] for a in self.j['animations']]

    def sample(self, name, fps=30):
        """Returns (times, local T [F,N,3], local R [F,N,4]) for the named clip."""
        a = next(x for x in self.j['animations'] if x['name'] == name)
        T0, R0, S0 = self.rest()
        dur = 0
        chans = []
        for ch in a['channels']:
            s = a['samplers'][ch['sampler']]
            t = self.acc(s['input'])[:, 0]; v = self.acc(s['output'])
            dur = max(dur, t[-1]); chans.append((ch['target']['node'], ch['target']['path'], t, v, s.get('interpolation', 'LINEAR')))
        F = max(2, int(round(dur * fps)) + 1)
        times = np.linspace(0, dur, F)
        T = np.repeat(T0[None], F, 0); R = np.repeat(R0[None], F, 0)
        for node, path, t, v, interp in chans:
            if interp == 'CUBICSPLINE': v = v.reshape(len(t), 3, -1)[:, 1]
            if path == 'translation':
                T[:, node] = np.stack([np.interp(times, t, v[:, k]) for k in range(3)], -1)
            elif path == 'rotation':
                # make quaternion track continuous then lerp+normalize
                v = v.copy()
                for k in range(1, len(v)):
                    if np.dot(v[k], v[k - 1]) < 0: v[k] = -v[k]
                R[:, node] = qnorm(np.stack([np.interp(times, t, v[:, k]) for k in range(4)], -1))
        return times, T, R, S0

    def world(self, T, R, S):
        """Forward kinematics for F frames: world positions [F,N,3], world rotations [F,N,4] (scale assumed uniform per node)."""
        F, N = T.shape[0], T.shape[1]
        WP = np.zeros((F, N, 3)); WR = np.zeros((F, N, 4)); WS = np.ones((F, N, 1))
        for i in self.order:
            p = self.parent[i]
            if p < 0:
                WP[:, i] = T[:, i]; WR[:, i] = R[:, i]; WS[:, i] = S[i][0]
            else:
                WP[:, i] = WP[:, p] + qrot(WR[:, p], T[:, i] * WS[:, p])
                WR[:, i] = qmul(WR[:, p], R[:, i]); WS[:, i] = WS[:, p] * S[i][0]
        return WP, WR
