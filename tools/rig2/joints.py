"""Joint placement for a source mesh in its own (modelled) pose.

Body joints start from approximate anatomical positions given per character (characters/<name>.json) and are then
centred in the limb's true cross-section (the mesh is sliced by the plane through the joint, perpendicular to the
bone), so every joint sits in the middle of the limb's thickness; knees and elbows can be biased towards the back,
where their hinge axes are. Fingers are found automatically: the hand is cut into its five branches, each finger's
centreline is traced, and the knuckle / finger joints are spaced by human phalanx proportions. Eyes are the centres of
spheres fitted to the eyeball meshes.

usage: python3 joints.py characters/ben.json out_joints.json
Coordinates: VRM 1.0 space (metres, +Y up, +Z the way the character faces, +X the character's left)."""
import sys, json, os
import numpy as np
from meshload import Mesh

# phalanx lengths (proximal, middle, distal) in mm, adult averages; only the ratios are used
PHALANX = {'Index': (39.8, 22.4, 15.8), 'Middle': (44.6, 26.3, 17.4), 'Ring': (41.4, 25.7, 17.3), 'Little': (32.7, 18.1, 15.8)}


def unit(v): return v / np.linalg.norm(v)


def frame(axis):
    """two unit vectors perpendicular to axis"""
    a = unit(np.asarray(axis, float))
    ref = np.array([0, 0, 1.0]) if abs(a[2]) < 0.9 else np.array([1.0, 0, 0])
    u = unit(np.cross(a, ref)); w = np.cross(a, u)
    return u, w


class Slicer:
    def __init__(self, m, mask):
        self.V = m.V; self.weld = m.weld
        keep = mask[m.F].all(1)
        self.F = m.F[keep]

    def loops(self, p, axis):
        """cross-section of the mesh by the plane through p with normal axis: list of point arrays (one per loop)"""
        a = unit(np.asarray(axis, float)); d = (self.V - p) @ a
        D = d[self.F]; s = np.sign(D); s[s == 0] = 1
        cross = ~((s[:, 0] == s[:, 1]) & (s[:, 1] == s[:, 2]))
        segs = []
        for tri, dd in zip(self.F[cross], D[cross]):
            pts = []
            for i, j in ((0, 1), (1, 2), (2, 0)):
                if (dd[i] >= 0) != (dd[j] >= 0):
                    t = dd[i] / (dd[i] - dd[j])
                    key = tuple(sorted((self.weld[tri[i]], self.weld[tri[j]])))
                    pts.append((key, self.V[tri[i]] + (self.V[tri[j]] - self.V[tri[i]]) * t))
            if len(pts) == 2: segs.append(pts)
        # connect segments that share an edge key
        par = {}
        def f(k):
            while par[k] != k: par[k] = par[par[k]]; k = par[k]
            return k
        pos = {}
        for (k1, p1), (k2, p2) in segs:
            for k, q in ((k1, p1), (k2, p2)): par.setdefault(k, k); pos[k] = q
            r1, r2 = f(k1), f(k2)
            if r1 != r2: par[r1] = r2
        groups = {}
        for k in par: groups.setdefault(f(k), []).append(pos[k])
        return [np.array(g) for g in groups.values()]

    def section(self, p, axis, pick_radius=None):
        """the loop nearest p (optionally only points within pick_radius of p)"""
        best = None
        for L in self.loops(p, axis):
            dmin = np.linalg.norm(L - p, axis=1).min()
            if best is None or dmin < best[0]: best = (dmin, L)
        if best is None: return None
        L = best[1]
        if pick_radius: L = L[np.linalg.norm(L - p, axis=1) < pick_radius]
        return L if len(L) >= 3 else None


def centre_in_section(sl, p, axis, lateral=None, back=0.0, front_dir=(0, 0, 1), radius=None, keep=None):
    """Move p to the middle of the limb's cross-section. lateral: in-plane axis used for the 'width' (default: x
    projected into the plane); back: shift towards the back of the limb as a fraction of its depth (knees, elbows).
    keep: in-plane axes not to move ('depth' or 'width')."""
    L = sl.section(p, axis, radius)
    if L is None: return p, None
    a = unit(np.asarray(axis, float))
    fd = np.asarray(front_dir, float); fd = unit(fd - a * (fd @ a))
    wd = np.cross(a, fd)  # width direction
    q = (L - p)
    du, dw = q @ fd, q @ wd
    newp = p.copy()
    if keep != 'depth': newp = newp + fd * ((du.min() + du.max()) / 2 - back * (du.max() - du.min()))
    if keep != 'width': newp = newp + wd * ((dw.min() + dw.max()) / 2)
    return newp, {'depth': float(du.max() - du.min()), 'width': float(dw.max() - dw.min())}


def fit_sphere(P):
    A = np.c_[2 * P, np.ones(len(P))]; b = (P ** 2).sum(1)
    x, *_ = np.linalg.lstsq(A, b, rcond=None)
    c = x[:3]; r = np.sqrt(x[3] + c @ c)
    return c, r


def comps_by(m, rule):
    """component ids selected by a rule: list of ids, or {'material': name}, or {'near': [x,y,z], 'max_verts': n}"""
    out = []
    for c, n, cen, mn, mx, mat in m.comps():
        ok = True
        if 'material' in rule: ok &= mat == rule['material']
        if 'max_verts' in rule: ok &= n <= rule['max_verts']
        if 'min_verts' in rule: ok &= n >= rule['min_verts']
        if 'box' in rule:
            lo, hi = np.array(rule['box'][0]), np.array(rule['box'][1]); ok &= bool(np.all(cen >= lo) & np.all(cen <= hi))
        if ok: out.append(c)
    return out


# ------------------------------------------------------------------------------------------------------- the hand
def hand_joints(m, mask, wrist, elbow, side, cfg, report):
    """Finger joints for one hand. Returns {boneName: point} and the hand's frame."""
    sg = 1 if side == 'left' else -1
    V = m.V
    ax = unit(wrist - elbow)
    t = (V - wrist) @ ax
    reach = cfg.get('hand_reach', 0.16) * m.H / 1.36
    lat = np.linalg.norm((V - wrist) - np.outer(t, ax), axis=1)
    hand = mask & (t > -0.01 * m.H) & (t < reach) & (lat < reach * 0.8)
    idx = np.where(hand)[0]
    tris = m.F[hand[m.F].all(1)]
    weld = m.weld

    def components(sel):
        """connected components (welded) among the selected vertex indices"""
        selset = np.zeros(len(V), bool); selset[sel] = True
        tt = tris[selset[tris].all(1)]
        par = {}
        def f(a):
            while par[a] != a: par[a] = par[par[a]]; a = par[a]
            return a
        for v in sel: par[weld[v]] = weld[v]
        for a, b, c in weld[tt]:
            for x, y in ((a, b), (b, c)):
                rx, ry = f(x), f(y)
                if rx != ry: par[rx] = ry
        g = {}
        for v in sel: g.setdefault(f(weld[v]), []).append(v)
        return [np.array(x) for x in g.values() if len(np.unique(weld[np.array(x)])) >= cfg.get('min_branch_verts', 8)]

    # the hand's main direction: wrist -> farthest region (fingertips)
    tip_region = idx[t[idx] > np.percentile(t[idx], 97)]
    u = unit(V[tip_region].mean(0) - wrist)
    tu = (V - wrist) @ u
    L = tu[idx].max()
    # The five digits: going from the fingertips towards the wrist, the first cut with five separate branches names
    # them (the four with the farthest tips are the fingers, the other is the thumb). Each digit is then followed to
    # deeper cuts for as long as it stays a branch of its own, which gives its own web (the little finger's web is
    # usually deeper than the index's).
    cuts = np.linspace(0.96, 0.05, 140) * L
    seeds = None
    hint = cfg.get('thumb_tip')  # a short thumb lying close to the palm never stands alone: give its tip (left hand)
    if hint is not None:
        # the four fingers: the deepest cut that still shows four separate ones
        four = None
        for s in cuts:
            cs = [c for c in components(idx[tu[idx] > s]) if len(c) >= cfg.get('finger_min_verts', 20)]
            if len(cs) == 4: four = cs
            elif len(cs) < 4 and four is not None: break
        assert four is not None, f'{side}: never found four separate fingers'
        seeds = [c[np.argmax(tu[c])] for c in four]
    else:
        for s in cuts:
            cs = components(idx[tu[idx] > s])
            if len(cs) == 5:
                tips = [c[np.argmax(tu[c])] for c in cs]
                k_thumb = int(np.argmin([tu[t_] for t_ in tips]))
                seeds = [tips[k] for k in range(5) if k != k_thumb] + [tips[k_thumb]]
                break
        assert seeds is not None, f'{side}: never found five separate digits'
    nd = len(seeds)
    branch = [None] * nd; open_ = [True] * nd
    for s in cuts:
        cs = components(idx[tu[idx] > s])
        for k in range(nd):
            if not open_[k]: continue
            c = next((c for c in cs if seeds[k] in set(c.tolist())), None)
            if c is None: continue
            cset = set(c.tolist())
            if any(seeds[j] in cset for j in range(nd) if j != k) or len(c) > 0.45 * len(idx): open_[k] = False; continue
            branch[k] = c
        if not any(open_): break
    fcs = branch[:4]
    if hint is not None:
        # the thumb: the part of the hand outside the fingers that sticks out towards the hinted tip; swept from the
        # tip inwards along its own direction until it widens into the palm (its web)
        fin = np.zeros(len(V), bool)
        for c in fcs: fin[c] = True
        rest = idx[~fin[idx]]
        ht = np.array(hint, float) * np.array([sg, 1, 1])
        seed = rest[np.argmin(np.linalg.norm(V[rest] - ht, axis=1))]
        ut = unit(V[seed] - (wrist + u * cfg.get('thumb_base_along', 0.15) * L))
        pt = (V - wrist) @ ut
        thumb, prev = None, 0
        stop = pt[seed] - cfg['thumb_len'] * m.H / 1.36 if 'thumb_len' in cfg else pt[rest].min()  # where its web is, if known
        for s in np.linspace(pt[seed], stop, 200):
            cs = components(rest[pt[rest] > s])
            c = next((c for c in cs if seed in set(c.tolist())), None)
            if c is None: continue
            if len(c) > 30 and len(c) > cfg.get('thumb_growth', 1.5) * prev + 10: break
            thumb, prev = c, len(c)
        assert thumb is not None, f'{side}: thumb not found at the hinted tip'
    else:
        thumb = branch[4]
    sf = float(min(tu[c].min() for c in fcs))
    # lateral axis: from the little finger towards the index (thumb side)
    cen = [V[c].mean(0) for c in fcs]
    tc = V[thumb].mean(0)
    v_ax = unit((tc - wrist) - u * ((tc - wrist) @ u))
    order = sorted(range(4), key=lambda k: -((cen[k] - wrist) @ v_ax))  # index first
    names = ['Index', 'Middle', 'Ring', 'Little']
    # palm normal: n = u x v, flipped to point to the back of the hand (fingertips curl towards the palm)
    n = unit(np.cross(u, v_ax))
    curl = 0
    for c in fcs:
        P = V[c]; tp = P[np.argmax(P @ u)]; base = P[np.argmin(P @ u)]
        curl += (tp - base) @ n
    if curl > 0: n = -n  # tips bend towards the palm, so -n is palmar when curl < 0 ... make n dorsal
    report['hand_' + side] = {'u': u.round(3).tolist(), 'v': v_ax.round(3).tolist(), 'n_dorsal': n.round(3).tolist(), 'cut': round(float(sf / L), 3)}

    sl = Slicer(m, hand)
    J = {}
    knuckle_bias = cfg.get('knuckle_dorsal', 0.12)
    for k, nm in zip(order, names):
        c = fcs[k]; P = V[c]
        # centreline: slices perpendicular to the finger's base->tip direction, refined once with the local tangent
        tip = P[np.argmax(P @ u)]
        base_pts = P[(P @ u) < (P @ u).min() + 0.08 * ((P @ u).max() - (P @ u).min())]
        base = base_pts.mean(0)
        d0 = unit(tip - base)
        span = (tip - base) @ d0
        pts = []
        for f in np.linspace(0.04, 0.96, 24):
            q = base + d0 * span * f
            Ls = [Lp for Lp in sl.loops(q, d0) if np.linalg.norm(Lp - q, axis=1).min() < 0.25 * span]
            Ls = [Lp for Lp in Ls if len(set(map(tuple, Lp.round(6))) ) > 2]
            if not Ls: continue
            Lp = min(Ls, key=lambda Lq: np.linalg.norm(Lq.mean(0) - q))
            # middle of the extents in two in-plane axes
            e1 = unit(np.cross(d0, n)); e2 = np.cross(e1, d0)
            a1, a2 = (Lp - q) @ e1, (Lp - q) @ e2
            pts.append(q + e1 * (a1.min() + a1.max()) / 2 + e2 * (a2.min() + a2.max()) / 2)
        pts = np.array(pts)
        # the true fingertip along the curved centreline: extend the last tangent to the mesh's extreme
        tdir = unit(pts[-1] - pts[-3])
        tip_c = pts[-1] + tdir * max(0.0, ((P - pts[-1]) @ tdir).max())
        poly = np.vstack([pts, tip_c])
        seg = np.linalg.norm(np.diff(poly, axis=0), axis=1); cum = np.r_[0, np.cumsum(seg)]
        vis = cum[-1]  # visible length: web (cut) -> tip, along the curve
        p1, p2, p3 = PHALANX[nm]; tot = p1 + p2 + p3
        # MCP sits behind the web by ~40% of the proximal phalanx (palm skin covers it): total = vis / (1 - 0.4*p1/tot)
        behind = cfg.get('mcp_behind', 0.40)
        total = vis / (1 - behind * p1 / tot)
        back_len = total - vis
        bdir = unit(poly[0] - poly[2])  # continue the finger's line into the palm
        mcp = poly[0] + bdir * back_len
        def along(d):  # point at distance d (from the MCP) along MCP -> centreline
            if d <= back_len: return mcp + (poly[0] - mcp) * (d / back_len)
            d -= back_len; i = min(np.searchsorted(cum, d) - 1, len(poly) - 2); i = max(i, 0)
            r = (d - cum[i]) / max(seg[i], 1e-9); return poly[i] + (poly[i + 1] - poly[i]) * r
        pip = along(total * p1 / tot); dip = along(total * (p1 + p2) / tot)
        # the knuckle (MCP) inside the palm: middle of the palm's thickness there, nudged towards the back of the hand
        Lm = sl.section(mcp, u, 0.06 * m.H / 1.36)
        if Lm is not None:
            hn = (Lm - mcp) @ n
            mcp = mcp + n * ((hn.min() + hn.max()) / 2 + knuckle_bias * (hn.max() - hn.min()))
        J[side + nm + 'Proximal'] = mcp; J[side + nm + 'Intermediate'] = pip; J[side + nm + 'Distal'] = dip; J[side + nm + 'Tip'] = tip_c
        report[side + nm] = {'visible': round(float(vis), 4), 'total': round(float(total), 4)}
    # ---- thumb
    tj = cfg.get('thumb_joints')  # (left hand) given outright when the thumb is a short stub the sweep cannot follow
    if tj:
        sx = np.array([sg, 1, 1.0])
        for k, nm in (('cmc', 'Metacarpal'), ('mcp', 'Proximal'), ('ip', 'Distal'), ('tip', 'Tip')): J[side + 'Thumb' + nm] = np.array(tj[k], float) * sx
        report[side + 'Thumb'] = {'given': True}
        return J, (u, v_ax, n)
    P = V[thumb]
    dW = np.linalg.norm(P - wrist, axis=1)
    tip = P[np.argmax(dW)]
    base = P[dW < dW.min() + 0.1 * (dW.max() - dW.min())].mean(0)
    d0 = unit(tip - base); span = (tip - base) @ d0
    pts = []
    for f in np.linspace(0.05, 0.95, 20):
        q = base + d0 * span * f
        Ls = [Lp for Lp in sl.loops(q, d0) if np.linalg.norm(Lp - q, axis=1).min() < 0.3 * span]
        if not Ls: continue
        Lp = min(Ls, key=lambda Lq: np.linalg.norm(Lq.mean(0) - q))
        e1 = unit(np.cross(d0, n)); e2 = np.cross(e1, d0)
        a1, a2 = (Lp - q) @ e1, (Lp - q) @ e2
        pts.append(q + e1 * (a1.min() + a1.max()) / 2 + e2 * (a2.min() + a2.max()) / 2)
    pts = np.array(pts)
    tdir = unit(pts[-1] - pts[-3]); tip_c = pts[-1] + tdir * max(0.0, ((P - pts[-1]) @ tdir).max())
    poly = np.vstack([pts, tip_c]); seg = np.linalg.norm(np.diff(poly, axis=0), axis=1); cum = np.r_[0, np.cumsum(seg)]
    vis = cum[-1]
    # thumb: proximal phalanx ~31 mm, distal ~24 mm: IP at 56% of the free length; MCP where the thumb leaves the palm
    mcp = poly[0] + unit(poly[0] - poly[2]) * cfg.get('thumb_mcp_back', 0.08) * vis
    ip_d = cfg.get('thumb_ip', 0.56) * (vis + np.linalg.norm(mcp - poly[0]))
    def along_t(d):
        d0_ = np.linalg.norm(mcp - poly[0])
        if d <= d0_: return mcp + (poly[0] - mcp) * (d / max(d0_, 1e-9))
        d -= d0_; i = max(min(np.searchsorted(cum, d) - 1, len(poly) - 2), 0)
        return poly[i] + (poly[i + 1] - poly[i]) * ((d - cum[i]) / max(seg[i], 1e-9))
    ip = along_t(ip_d)
    # CMC (base of the thumb's metacarpal): in the thenar mass, ~1/4 of the way from the wrist to the index knuckle,
    # on the thumb side and towards the palm
    imcp = J[side + 'IndexProximal']
    cmc = wrist + (imcp - wrist) * cfg.get('thumb_cmc_along', 0.22)
    cmc = cmc + v_ax * cfg.get('thumb_cmc_side', 0.35) * np.linalg.norm(imcp - J[side + 'LittleProximal']) - n * cfg.get('thumb_cmc_palmar', 0.010) * m.H / 1.36
    J[side + 'ThumbMetacarpal'] = cmc; J[side + 'ThumbProximal'] = mcp; J[side + 'ThumbDistal'] = ip; J[side + 'ThumbTip'] = tip_c
    report[side + 'Thumb'] = {'visible': round(float(vis), 4)}
    return J, (u, v_ax, n)


# ------------------------------------------------------------------------------------------------------- main
def main(cfg_path, out_path):
    cfg = json.load(open(cfg_path))
    base = os.path.dirname(os.path.abspath(cfg_path))
    src = cfg['source'] if os.path.isabs(cfg['source']) else os.path.join(base, cfg['source'])
    m = Mesh(src, cfg['height'], cfg.get('flip_x', False))
    parts = cfg['parts']
    sel = {k: comps_by(m, r) for k, r in parts.items()}
    body = m.mask(sel['body'])
    limbs = m.mask(sel['body'] + sel.get('legs', []) + sel.get('feet', []))
    sl_body = Slicer(m, body); sl_limbs = Slicer(m, limbs)
    J = {k: np.array(v, float) for k, v in cfg['joints'].items()}
    report = {'parts': {k: v for k, v in sel.items()}}
    # mirror right from left where not given
    for k in list(J):
        if k.startswith('left') and 'right' + k[4:] not in J:
            J['right' + k[4:]] = J[k] * [-1, 1, 1]
    axes = {}
    if 'fit' in cfg:  # joints on the centre of mass of every cross-section (bodyfit.py)
        import bodyfit
        J, axes = bodyfit.fit(m, sel, J, cfg, report)
        report.pop('_points', None)
    for k, v in cfg.get('pin', {}).items():  # joints set by hand (left side; null keeps the fitted coordinate), mirrored to the right
        J[k] = np.array([J[k][i] if x is None else x for i, x in enumerate(v)], float)
        if k.startswith('left'): J['right' + k[4:]] = J[k] * np.array([-1, 1, 1.0])
        if k in axes: axes.pop(k); axes.pop('right' + k[4:], None)
    # centre joints in their limb cross-sections (older, per-joint rules)
    for k, rule in ({} if 'fit' in cfg else cfg.get('centre', {})).items():
        for side in ('left', 'right') if k.startswith('*') else ('',):
            name = side + k[1:] if side else k
            if name not in J: continue
            a, b = rule['axis']
            a = side + a[1:] if a.startswith('*') else a; b = side + b[1:] if b.startswith('*') else b
            axis = J[b] - J[a]
            sl = sl_limbs if rule.get('limbs') else sl_body
            new, info = centre_in_section(sl, J[name], axis, back=rule.get('back', 0.0), radius=rule.get('radius'), keep=rule.get('keep'))
            report['centre_' + name] = info
            J[name] = new
    # hands
    hmask = m.mask(sel['body'])
    for side in ('left', 'right'):
        if cfg.get('fingers', True):
            HJ, fr = hand_joints(m, hmask, J[side + 'Hand'], J[side + 'LowerArm'], side, cfg.get('hand', {}), report)
            J.update(HJ)
    # eyes
    for side, key in (('left', 'eye_left'), ('right', 'eye_right')):
        if key in sel and sel[key]:
            c, r = fit_sphere(m.V[m.mask(sel[key])])
            J[side + 'Eye'] = c; report[side + 'Eye_radius'] = round(float(r), 4)
    out = {k: [round(float(x), 5) for x in v] for k, v in J.items()}
    json.dump({'joints': out, 'axes': {k: [round(float(x), 6) for x in v] for k, v in axes.items()}, 'report': report},
              open(out_path, 'w'), indent=1, default=lambda o: o.tolist() if hasattr(o, 'tolist') else str(o))
    json.dump(out, open(out_path.replace('.json', '_flat.json'), 'w'))
    print('JOINTS_OK', len(out), 'joints')
    for k, v in report.items():
        if not k.startswith('centre_') and k != 'parts': print(' ', k, v)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
