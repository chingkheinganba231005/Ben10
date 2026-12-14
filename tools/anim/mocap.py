"""Motion-capture loaders with forward kinematics (numpy only).

Every loader returns a Motion: per-frame WORLD rotations G [F,J,4] expressed as deltas from the source skeleton's rest
pose (identity at rest), and world joint positions P [F,J,3]. Formats: BVH, Acclaim ASF/AMC (CMU), glTF/GLB animations.
Quaternions are (x, y, z, w).
"""
import os, re, sys
import numpy as np

sys.path.append(os.path.join(os.path.dirname(__file__), '..'))
from gltf_anim import GLB, qmul, qinv, qrot, qnorm  # noqa: E402


def qaxis(axis, ang):
    """Quaternions for rotations of `ang` radians [F] about a fixed unit axis."""
    h = np.asarray(ang) * 0.5
    s = np.sin(h)[..., None]
    return np.concatenate([np.asarray(axis, float) * s, np.cos(h)[..., None]], -1)


AX = {'X': (1, 0, 0), 'Y': (0, 1, 0), 'Z': (0, 0, 1)}


def qeuler(angles, order):
    """Intrinsic rotation product R = R[order[0]] * R[order[1]] * ... (angles in radians, [F,len(order)])."""
    angles = np.atleast_2d(angles)
    q = np.tile([0, 0, 0, 1.0], (angles.shape[0], 1))
    for k, a in enumerate(order):
        q = qmul(q, qaxis(AX[a], angles[:, k]))
    return q


def qfrom_to(a, b):
    """Shortest-arc rotation taking direction a to direction b (unit vectors, [...,3])."""
    a = a / np.linalg.norm(a, axis=-1, keepdims=True); b = b / np.linalg.norm(b, axis=-1, keepdims=True)
    c = np.cross(a, b); d = np.sum(a * b, -1, keepdims=True)
    q = np.concatenate([c, 1 + d], -1)
    bad = (1 + d[..., 0]) < 1e-8
    if np.any(bad):  # opposite: any perpendicular axis
        perp = np.cross(a[bad], [1, 0, 0]); perp[np.linalg.norm(perp, axis=-1) < 1e-6] = np.cross(a[bad], [0, 1, 0])[np.linalg.norm(perp, axis=-1) < 1e-6]
        q[bad] = np.concatenate([perp / np.linalg.norm(perp, axis=-1, keepdims=True), np.zeros((perp.shape[0], 1))], -1)
    return qnorm(q)


def qyaw(ang):
    return qaxis((0, 1, 0), ang)


class Motion:
    def __init__(self, names, parent, G, P, fps, meta=None):
        self.names, self.parent, self.G, self.P, self.fps = names, parent, G, P, float(fps)
        self.idx = {n: i for i, n in enumerate(names)}
        self.meta = meta or {}

    @property
    def F(self): return self.G.shape[0]

    def pos(self, spec, frames=slice(None)):
        """Joint position, or the mean of several joints when spec is a list."""
        if isinstance(spec, (list, tuple)):
            return np.mean([self.P[frames, self.idx[s]] for s in spec], 0)
        return self.P[frames, self.idx[spec]]

    def resample(self, fps):
        """Nearest-frame resample to a lower frame rate (mocap at 120 fps -> 30)."""
        if abs(fps - self.fps) < 1e-3: return self
        n = max(2, int(np.floor((self.F - 1) * fps / self.fps)) + 1)
        src = np.clip(np.round(np.arange(n) * self.fps / fps).astype(int), 0, self.F - 1)
        return Motion(self.names, self.parent, self.G[src], self.P[src], fps, self.meta)


# ---------------------------------------------------------------------------------------------------------------- BVH
def load_bvh(path):
    toks = open(path).read().split()
    i = 0
    names, parent, offset, chans = [], [], [], []
    stack = []
    while toks[i] != 'MOTION':
        t = toks[i]
        if t in ('ROOT', 'JOINT'):
            names.append(toks[i + 1]); parent.append(stack[-1] if stack else -1); offset.append(None); chans.append([])
            cur = len(names) - 1; i += 2
        elif t == 'End':  # End Site: a leaf with an offset; kept as a pseudo-joint "<parent>_end"
            names.append(names[stack[-1]] + '_end'); parent.append(stack[-1]); offset.append(None); chans.append([])
            cur = len(names) - 1; i += 2
        elif t == '{':
            stack.append(cur); i += 1
        elif t == '}':
            stack.pop(); i += 1
        elif t == 'OFFSET':
            offset[stack[-1]] = [float(x) for x in toks[i + 1:i + 4]]; i += 4
        elif t == 'CHANNELS':
            n = int(toks[i + 1]); chans[stack[-1]] = toks[i + 2:i + 2 + n]; i += 2 + n
        else:
            i += 1
    nf = int(toks[i + 2]); ft = float(toks[i + 5]); i += 6
    nc = sum(len(c) for c in chans)
    data = np.array(toks[i:i + nf * nc], float).reshape(nf, nc)
    J = len(names); off = np.array(offset, float)
    G = np.zeros((nf, J, 4)); P = np.zeros((nf, J, 3))
    col = 0
    Lq = np.tile([0, 0, 0, 1.0], (nf, J, 1)); Lt = np.repeat(off[None], nf, 0)
    for j in range(J):
        c = chans[j]
        if not c: continue
        block = data[:, col:col + len(c)]; col += len(c)
        pos = [k for k, n in enumerate(c) if n.endswith('position')]
        rot = [k for k, n in enumerate(c) if n.endswith('rotation')]
        if pos:  # translation channels replace the offset (the convention of these exporters: values == offset)
            for k in pos: Lt[:, j, 'XYZ'.index(c[k][0])] = block[:, k]
        if rot:
            Lq[:, j] = qeuler(np.radians(block[:, rot]), ''.join(c[k][0] for k in rot))
    for j in range(J):
        p = parent[j]
        if p < 0: G[:, j] = Lq[:, j]; P[:, j] = Lt[:, j]
        else:
            G[:, j] = qmul(G[:, p], Lq[:, j]); P[:, j] = P[:, p] + qrot(G[:, p], Lt[:, j])
    return Motion(names, parent, G, P, 1.0 / ft, {'path': path})


# ----------------------------------------------------------------------------------------------------- ASF/AMC (CMU)
def load_asf(path):
    s = open(path).read()
    bones = {'root': {'dir': np.zeros(3), 'len': 0.0, 'axis': np.zeros(3), 'order': 'XYZ', 'dof': ['rx', 'ry', 'rz']}}
    m = re.search(r':root(.*?):bonedata', s, re.S)
    ax = re.search(r'axis\s+(\w+)', m.group(1)); bones['root']['order'] = ax.group(1) if ax else 'XYZ'
    for b in re.findall(r'begin(.*?)end', s.split(':bonedata')[1].split(':hierarchy')[0], re.S):
        name = re.search(r'name\s+(\S+)', b).group(1)
        d = np.array(re.search(r'direction\s+(\S+)\s+(\S+)\s+(\S+)', b).groups(), float)
        L = float(re.search(r'length\s+(\S+)', b).group(1))
        a = re.search(r'axis\s+(\S+)\s+(\S+)\s+(\S+)\s+(\w+)', b)
        dof = re.search(r'dof\s+([^\n]+)', b)
        bones[name] = {'dir': d, 'len': L, 'axis': np.array(a.groups()[:3], float), 'order': a.group(4),
                       'dof': dof.group(1).split() if dof else []}
    hier = s.split(':hierarchy')[1]
    parent = {}
    for line in re.search(r'begin(.*?)end', hier, re.S).group(1).strip().splitlines():
        p, *cs = line.split()
        for c in cs: parent[c] = p
    order = ['root']
    while len(order) < len(bones):
        for b in bones:
            if b not in order and parent.get(b) in order: order.append(b)
    return bones, parent, order


def _euler_static_xyz(deg, order='XYZ'):
    """Acclaim convention (as in the CMU parsers): R = Rz * Ry * Rx for 'XYZ' (static axes, x applied first)."""
    r = np.radians(deg)
    return qeuler(r[:, ::-1], order[::-1])


def load_amc(asf, amc_path, fps=120):
    bones, parent, order = asf
    frames = []
    cur = None
    for line in open(amc_path):
        line = line.strip()
        if not line or line[0] in '#:': continue
        if line.isdigit():
            cur = {}; frames.append(cur); continue
        k, *v = line.split(); cur[k] = np.array(v, float)
    F = len(frames)
    names = order + [b + '_end' for b in order if b != 'root']
    J = len(names); idx = {n: i for i, n in enumerate(names)}
    G = np.zeros((F, J, 4)); P = np.zeros((F, J, 3))
    M = {}  # matrix_i = matrix_parent * C * Rdof * C^-1 (world delta from rest)
    for b in order:
        bd = bones[b]
        C = np.repeat(_euler_static_xyz(bd['axis'][None], bd['order']), F, 0)
        vals = np.zeros((F, 3))
        if b == 'root':
            raw = np.array([f['root'] for f in frames])
            P[:, idx['root']] = raw[:, :3]
            vals = raw[:, 3:6]
        elif bd['dof']:
            raw = np.array([f.get(b, np.zeros(len(bd['dof']))) for f in frames])
            for k, d in enumerate(bd['dof']):
                if d in ('rx', 'ry', 'rz'): vals[:, 'xyz'.index(d[1])] = raw[:, k]
        Rd = _euler_static_xyz(vals, 'XYZ')
        local = qmul(qmul(C, Rd), qinv(C))
        Mp = M[parent[b]] if b != 'root' else np.tile([0, 0, 0, 1.0], (F, 1))
        M[b] = qnorm(qmul(Mp, local))
        G[:, idx[b]] = M[b]
        if b != 'root':
            start = P[:, idx[parent[b]] + 0] if parent[b] == 'root' else P[:, idx[parent[b] + '_end']]
            P[:, idx[b]] = start
            P[:, idx[b + '_end']] = start + qrot(M[b], np.repeat((bd['dir'] * bd['len'])[None], F, 0))
            G[:, idx[b + '_end']] = M[b]
    par = [-1] * J
    for b in order[1:]:
        par[idx[b]] = idx[parent[b]]; par[idx[b + '_end']] = idx[b]
    return Motion(names, par, G, P, fps, {'path': amc_path})


# ------------------------------------------------------------------------------------------------------------ glTF
def load_gltf(path, anim, fps=30):
    g = GLB(path)
    T0, R0, S0 = g.rest()
    WP0, WR0 = g.world(T0[None], R0[None], S0)
    t, T, R, S = g.sample(anim, fps)
    WP, WR = g.world(T, R, S)
    G = qnorm(qmul(WR, qinv(WR0)))  # delta from the bind/rest pose
    names = [n.get('name', f'n{i}') for i, n in enumerate(g.nodes)]
    return Motion(names, g.parent, G, WP, fps, {'path': path, 'anim': anim})
