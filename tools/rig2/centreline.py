"""Limb and torso centrelines from a mesh: the line through the centre of mass of every cross-section.

A limb is sliced by planes perpendicular to its own direction every few millimetres. Each slice is an ordered polygon
(the triangle-plane intersection, chained through shared edges); its area centroid is the centre of mass of that
slice. The chain of centroids is the limb's centreline. Bones are then fitted to it: each bone is the least-squares
line through the centroids of its segment, and a joint is where the lines of the two bones it connects meet, so each
bone runs through the middle of the limb's thickness along its whole length, and a limb that is straightened in the
T-pose comes out straight.

Coordinates: VRM 1.0 space (metres, +Y up, +Z forward, +X the character's left)."""
import numpy as np


def unit(v):
    v = np.asarray(v, float); return v / np.linalg.norm(v)


def basis(axis):
    a = unit(axis)
    ref = np.array([0, 0, 1.0]) if abs(a[2]) < 0.9 else np.array([1.0, 0, 0])
    u = unit(np.cross(a, ref)); w = np.cross(a, u)
    return a, u, w


class Sections:
    """ordered cross-sections of the triangles of a mesh selected by mask"""

    def __init__(self, V, F, weld, mask=None):
        self.V = V; self.weld = weld
        self.F = F if mask is None else F[mask[F].all(1)]

    def polygons(self, p, axis):
        """list of (points Nx3, closed) for the plane through p with normal axis"""
        a = unit(axis); d = (self.V - p) @ a
        D = d[self.F]; pos = D >= 0
        cross = ~(pos.all(1) | (~pos).all(1))
        F, D = self.F[cross], D[cross]
        seg_keys, seg_pts = [], []
        for tri, dd in zip(F, D):
            ks, ps = [], []
            for i, j in ((0, 1), (1, 2), (2, 0)):
                if (dd[i] >= 0) != (dd[j] >= 0):
                    t = dd[i] / (dd[i] - dd[j])
                    wi, wj = self.weld[tri[i]], self.weld[tri[j]]
                    ks.append((wi, wj) if wi < wj else (wj, wi))
                    ps.append(self.V[tri[i]] + (self.V[tri[j]] - self.V[tri[i]]) * t)
            if len(ks) == 2 and ks[0] != ks[1]:
                seg_keys.append(ks); seg_pts.append(ps)
        # chain segments through their shared edge keys
        at = {}
        for si, ks in enumerate(seg_keys):
            for k in ks: at.setdefault(k, []).append(si)
        used = np.zeros(len(seg_keys), bool); out = []
        for s0 in range(len(seg_keys)):
            if used[s0]: continue
            used[s0] = True
            # walk forward from end 1, then backward from end 0
            chain_f = [seg_pts[s0][0], seg_pts[s0][1]]; k = seg_keys[s0][1]; closed = False
            while True:
                nxt = [s for s in at.get(k, []) if not used[s]]
                if not nxt:
                    closed = seg_keys[s0][0] == k; break
                s = nxt[0]; used[s] = True
                j = 0 if seg_keys[s][0] == k else 1
                k = seg_keys[s][1 - j]; chain_f.append(seg_pts[s][1 - j])
            if not closed:
                k = seg_keys[s0][0]; back = []
                while True:
                    nxt = [s for s in at.get(k, []) if not used[s]]
                    if not nxt: break
                    s = nxt[0]; used[s] = True
                    j = 0 if seg_keys[s][0] == k else 1
                    k = seg_keys[s][1 - j]; back.append(seg_pts[s][1 - j])
                chain_f = back[::-1] + chain_f
            else:
                chain_f = chain_f[:-1]
            out.append((np.array(chain_f), closed))
        return out


def poly2d(P, p, axis):
    a, u, w = basis(axis)
    q = P - p
    return np.stack([q @ u, q @ w], 1), (a, u, w)


def area_centroid(P, p, axis):
    """area, centroid (3D) and mean radius of a closed planar polygon"""
    xy, (a, u, w) = poly2d(P, p, axis)
    x, y = xy[:, 0], xy[:, 1]; x1, y1 = np.roll(x, -1), np.roll(y, -1)
    cr = x * y1 - x1 * y
    A = cr.sum() / 2
    if abs(A) < 1e-12:
        c2 = xy.mean(0)
    else:
        c2 = np.array([((x + x1) * cr).sum(), ((y + y1) * cr).sum()]) / (6 * A)
    c = p + u * c2[0] + w * c2[1]
    r = np.linalg.norm(xy - c2, axis=1).mean()
    return abs(A), c, r


def inside(P, p, axis, q):
    xy, _ = poly2d(P, p, axis); qq, _ = poly2d(q[None], p, axis); qx, qy = qq[0]
    x, y = xy[:, 0], xy[:, 1]; x1, y1 = np.roll(x, -1), np.roll(y, -1)
    c = ((y > qy) != (y1 > qy)) & (qx < (x1 - x) * (qy - y) / np.where(y1 - y == 0, 1e-12, y1 - y) + x)
    return bool(c.sum() % 2)


def clip_slab(P, n, lo, hi):
    """clip a closed polygon to lo <= P.n <= hi (Sutherland-Hodgman on two half-planes)"""
    def clip(P, f):
        out = []
        for i in range(len(P)):
            a, b = P[i], P[(i + 1) % len(P)]; fa, fb = f(a), f(b)
            if fa >= 0: out.append(a)
            if (fa >= 0) != (fb >= 0): out.append(a + (b - a) * (fa / (fa - fb)))
        return np.array(out) if out else np.zeros((0, 3))
    P = clip(P, lambda x: x @ n - lo)
    if len(P) >= 3: P = clip(P, lambda x: hi - x @ n)
    return P


def section_at(S, p, axis, guess, slab=None, prefer='outer'):
    """the cross-section around `guess` on the plane (p, axis): (area, centroid, radius, polygon) or None.
    Closed polygons that contain the guess compete: 'outer' takes the largest (the visible surface, e.g. a sleeve
    over an arm), 'inner' the smallest. slab=(n, lo, hi) clips the polygon first (to cut the arms off the chest)."""
    best = None
    for P, closed in S.polygons(p, axis):
        if not closed or len(P) < 3: continue
        if slab is not None:
            P = clip_slab(P, *slab)
            if len(P) < 3: continue
        if not inside(P, p, axis, guess): continue
        A, c, r = area_centroid(P, p, axis)
        if best is None or (A > best[0] if prefer == 'outer' else A < best[0]): best = (A, c, r, P)
    return best


def trace(S, guides, step, start=0.0, end=None, slab=None, prefer='outer', iters=2, max_area=None):
    """Centreline along a guide polyline (list of points). Stations every `step` of arc length; each station's plane
    is perpendicular to the local centreline direction (first the guide's, then refined from the centroids).
    max_area drops sections that have merged with something bigger (an arm with the chest at the armpit).
    Returns a list of dicts: s (arc length along the guide), c (centroid), A (area), r (mean radius), n (plane normal)."""
    G = np.array(guides, float)
    seg = np.linalg.norm(np.diff(G, axis=0), axis=1); cum = np.r_[0, np.cumsum(seg)]
    L = cum[-1] if end is None else end
    ss = np.arange(start, L + 1e-9, step)

    def at(s):
        i = min(np.searchsorted(cum, s, 'right') - 1, len(seg) - 1)
        t = (s - cum[i]) / seg[i]
        return G[i] + (G[i + 1] - G[i]) * t, unit(G[i + 1] - G[i])

    pts = [at(s) for s in ss]
    P0 = np.array([p for p, _ in pts]); N = np.array([n for _, n in pts])
    # smooth the guide direction across the joints so the planes turn gradually
    out = None
    for it in range(iters):
        res = []
        for k, s in enumerate(ss):
            p, n = P0[k], N[k]
            r = section_at(S, p, n, p, slab=slab, prefer=prefer)
            if r is not None and max_area is not None and r[0] > max_area: r = None
            res.append(None if r is None else {'s': float(s), 'c': r[1], 'A': r[0], 'r': r[2], 'n': n.copy()})
        ok = [x for x in res if x is not None]
        if len(ok) < 3: return ok
        # refine: move stations onto the centroids and take directions from the centroid chain
        C = np.array([x['c'] for x in ok])
        T = np.gradient(C, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True)
        # light smoothing of the tangent
        Ts = T.copy(); Ts[1:-1] = T[:-2] + 2 * T[1:-1] + T[2:]; Ts /= np.linalg.norm(Ts, axis=1, keepdims=True)
        idx = [k for k, x in enumerate(res) if x is not None]
        for j, k in enumerate(idx): P0[k] = C[j]; N[k] = Ts[j]
        # stations that found no section (a rough guide running along the limb's edge): move them onto the
        # centroid chain between their neighbours, so the next pass cuts through the middle of the limb
        S_ok = ss[idx]
        for k, x in enumerate(res):
            if x is None and S_ok[0] < ss[k] < S_ok[-1]:
                P0[k] = np.array([np.interp(ss[k], S_ok, C[:, i]) for i in range(3)])
                N[k] = unit(np.array([np.interp(ss[k], S_ok, Ts[:, i]) for i in range(3)]))
        out = ok
    return out


def fit_line(C):
    """least-squares line through points: (centre, unit direction)"""
    c = C.mean(0); _, _, vt = np.linalg.svd(C - c); d = vt[0]
    return c, d


def closest_between(c1, d1, c2, d2):
    """midpoint of the closest points of two lines, and their distance"""
    w = c1 - c2; a, b, c = d1 @ d1, d1 @ d2, d2 @ d2; d, e = d1 @ w, d2 @ w
    den = a * c - b * b
    if abs(den) < 1e-9: return (c1 + c2) / 2, float(np.linalg.norm(np.cross(w, d1)))
    t1 = (b * e - c * d) / den; t2 = (a * e - b * d) / den
    p1, p2 = c1 + d1 * t1, c2 + d2 * t2
    return (p1 + p2) / 2, float(np.linalg.norm(p1 - p2))


def ray_hits(V, F, p, d):
    """parameters t where the line p + t d crosses the triangles F (Moller-Trumbore, all triangles at once), sorted"""
    d = np.asarray(d, float); p = np.asarray(p, float)
    v0, v1, v2 = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    e1, e2 = v1 - v0, v2 - v0; h = np.cross(d, e2); a = (e1 * h).sum(1)
    ok = np.abs(a) > 1e-12; f = np.zeros_like(a); f[ok] = 1 / a[ok]
    s = p - v0; u = f * (s * h).sum(1); q = np.cross(s, e1); v = f * (q @ d); t = f * (e2 * q).sum(1)
    hit = ok & (u >= 0) & (v >= 0) & (u + v <= 1)
    return np.sort(t[hit])


def point_seg_dist(p, a, b):
    ab = b - a; t = np.clip((p - a) @ ab / (ab @ ab), 0, 1); return np.linalg.norm(a + ab * t - p)
