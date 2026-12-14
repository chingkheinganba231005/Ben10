"""Load a character's source mesh (OBJ) into numpy, normalised to VRM 1.0 space: +Y up, +Z forward (the way the
character faces), +X = the character's left, feet at y=0, centred on x/z, scaled to a target height in metres.
Also labels connected components (welded by position) so face parts, props and clothing pieces can be told apart."""
import numpy as np, collections


def load_obj(path):
    V, F, FM, mat = [], [], [], None
    for line in open(path, errors='ignore'):
        if line.startswith('v '): V.append([float(x) for x in line.split()[1:4]])
        elif line.startswith('usemtl'): mat = line.split(None, 1)[1].strip()
        elif line.startswith('f '):
            idx = [int(t.split('/')[0]) for t in line.split()[1:]]
            idx = [i - 1 if i > 0 else len(V) + i for i in idx]
            for k in range(1, len(idx) - 1): F.append([idx[0], idx[k], idx[k + 1]]); FM.append(mat)
    return np.array(V, float), np.array(F, int), FM


class Mesh:
    def __init__(self, path, height, flip_x=False):
        V, F, FM = load_obj(path)
        if flip_x: V[:, 0] *= -1
        mn, mx = V.min(0), V.max(0)
        V = V - [(mn[0] + mx[0]) / 2, mn[1], (mn[2] + mx[2]) / 2]
        self.k = height / (mx[1] - mn[1])
        self.V = V * self.k; self.F = F; self.FM = FM; self.H = height
        self.src_offset = np.array([(mn[0] + mx[0]) / 2, mn[1], (mn[2] + mx[2]) / 2])
        q = np.round(self.V / (height * 1e-5)).astype(np.int64)
        _, w = np.unique(q, axis=0, return_inverse=True); self.weld = w.reshape(-1)
        par = np.arange(self.weld.max() + 1)
        def f(a):
            r = a
            while par[r] != r: r = par[r]
            while par[a] != r: par[a], a = r, par[a]
            return r
        for a, b, c in self.weld[F]:
            for x, y in ((a, b), (b, c)):
                rx, ry = f(x), f(y)
                if rx != ry: par[rx] = ry
        root = np.array([f(x) for x in range(len(par))])
        _, comp = np.unique(root[self.weld], return_inverse=True)
        self.comp = comp.reshape(-1)  # component id per vertex
        self.ncomp = self.comp.max() + 1
        self.vmat = [None] * len(self.V)
        for fi, (a, b, c) in enumerate(F):
            for x in (a, b, c): self.vmat[x] = FM[fi]
        used = np.zeros(len(self.V), bool); used[F.reshape(-1)] = True
        self.used = used

    def comps(self):
        """[(id, nverts, centre, min, max, main material)] largest first."""
        out = []
        for c in range(self.ncomp):
            m = (self.comp == c) & self.used
            if not m.any(): continue
            P = self.V[m]; mats = collections.Counter(self.vmat[i] for i in np.where(m)[0])
            out.append((c, int(m.sum()), P.mean(0), P.min(0), P.max(0), mats.most_common(1)[0][0]))
        return sorted(out, key=lambda r: -r[1])

    def mask(self, comps):
        return np.isin(self.comp, list(comps)) & self.used
