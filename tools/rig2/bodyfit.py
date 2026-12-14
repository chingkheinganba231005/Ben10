"""Body joints fitted to the mesh's centrelines (centre of mass of every cross-section).

  - Arms and legs: the limb is traced from its root to its end; each bone is the least-squares line through the
    section centroids of its segment (skipping a margin at the joints, where the bend distorts the sections), and the
    middle joint (elbow, knee) is where the two bone lines pass the joint's section. So every bone runs through the
    middle of the limb's thickness along its whole length, and the limb is straight once straightened.
      shoulder (glenohumeral): where the ball of the upper-arm bone is: inside the shoulder at the station a little in
        from the armpit, and 40% of the shoulder's thickness down from its top (not on the arm's line, which runs
        lower, by the armpit). The T-pose then straightens the upper arm along its own centreline, not along the
        bone, so the arm comes out straight;
      hip: on the thigh line, at the hip joint's height (given per character, about 0.4 thigh radii above the crotch);
      wrist, ankle: on the forearm / shin line, at the given station.
  - Torso: hips, spine, chest, upper chest and neck are the centroids of horizontal sections of the torso (the arms
    clipped off where they join it); the head joint is the top of the neck's centreline, below the skull.
  - Clavicle (VRM 'shoulder'): where a real collarbone pivots, at the top of the breastbone beside the base of the
    neck (found where the front of the chest turns into the neck), towards the front of the chest. A shrug then lifts
    the shoulder about the base of the neck, and the bone's influence stays on the shoulder and the top of the chest.
Left and right are fitted separately and then averaged across the midline, so the skeleton is exactly symmetric;
their difference is reported.

Coordinates: VRM 1.0 space (metres, +Y up, +Z forward, +X the character's left)."""
import numpy as np
from centreline import Sections, trace, fit_line, section_at, area_centroid, unit, point_seg_dist, ray_hits

STEP = 0.004


def _line_at(c, d, p, n):
    """point where the line (c, d) crosses the plane (p, n)"""
    den = d @ n
    if abs(den) < 1e-9: return c
    return c + d * (((p - c) @ n) / den)


def _station(st, s):
    return min(st, key=lambda x: abs(x['s'] - s))


def _sweep(S, M, B, C, du, dl, step, blend, max_area):
    """sections along the polyline M -> B -> C, with planes perpendicular to the bone lines (blended across B)"""
    lab, lbc = np.linalg.norm(B - M), np.linalg.norm(C - B)
    out = []
    for s in np.arange(0, lab + lbc + 1e-9, step):
        if s <= lab: p = M + (B - M) * (s / lab)
        else: p = B + (C - B) * ((s - lab) / lbc)
        t = np.clip((s - (lab - blend)) / (2 * blend), 0, 1)
        n = unit(du * (1 - t) + dl * t)
        r = section_at(S, p, n, p)
        if r is None or (max_area is not None and r[0] > max_area): continue
        out.append({'s': float(s), 'c': r[1], 'A': r[0], 'r': r[2], 'n': n})
    return out


def _lines(st, sB, sC, lab, lbc, margin, end_margin, A0, B0, C0):
    up = np.array([x['c'] for x in st if x['s'] <= sB - margin * lab])
    lo = np.array([x['c'] for x in st if sB + margin * lbc <= x['s'] <= sC - end_margin * lbc])
    cu, du = fit_line(up); cl, dl = fit_line(lo)
    if du @ (B0 - A0) < 0: du = -du
    if dl @ (C0 - B0) < 0: dl = -dl
    return cu, du, cl, dl


def _limb_root(st, lab, merge_off, merge_area):
    """index of the limb's first own section: following the sections in from the middle of the upper segment, the
    first one pulled off the limb's line by more than merge_off of its radius, or merge_area times bigger than the
    typical one, has merged with the torso (armpit, crotch). A sleeve is wider than the bare arm but stays around it."""
    core = [k for k, x in enumerate(st) if 0.35 * lab <= x['s'] <= 0.8 * lab]
    Cc = np.array([st[k]['c'] for k in core]); Rc = np.array([st[k]['r'] for k in core])
    keep = np.ones(len(core), bool)
    for _ in range(3):  # a robust line through the core (pockets and folds off the line drop out)
        c0, d0 = fit_line(Cc[keep])
        k2 = np.linalg.norm(np.cross(Cc - c0, d0), axis=1) < merge_off * Rc
        if k2.sum() < 3: break
        keep = k2
    a_typ = float(np.median([st[k]['A'] for k in core]))
    for k in range(core[0] - 1, -1, -1):
        x = st[k]
        if np.linalg.norm(np.cross(x['c'] - c0, d0)) > merge_off * x['r'] or x['A'] > merge_area * a_typ:
            return k + 1
    return 0


def limb(S, guides, root, H, report, name, margin=0.2, end_margin=0.1, hip_y=None, root_k=0.75, end_point=None,
         merge_off=0.3, merge_area=4.0):
    """guides: [root, middle, end] approximate joints. Returns (root, middle, end) fitted, the stations and the
    upper bone's direction.
    end_point: a fixed position for the end joint (an ankle taken from the shoe), else the lower line at the end."""
    A0, B0, C0 = [np.asarray(g, float) for g in guides]
    lab, lbc = np.linalg.norm(B0 - A0), np.linalg.norm(C0 - B0)
    # round 1: every section along the guides; those merged with the torso (armpit, crotch) are cut off the root
    st = trace(S, [A0, B0, C0], STEP, iters=3)
    st = st[_limb_root(st, lab, merge_off, merge_area):]
    root_c = st[0]['c']  # the limb's first own section: the sweeps start here every round
    max_area = 1.5 * max(x['A'] for x in st)
    s0 = st[0]['s']
    st = [dict(x, s=x['s'] - s0) for x in st]
    sB, sC = lab - s0, lab + lbc - s0
    cu, du, cl, dl = _lines(st, sB, sC, lab - s0, lbc, margin, end_margin, A0, B0, C0)
    # rounds 2-3: sweep again with planes square to the fitted bones, then refit
    for _ in range(2):
        M = _line_at(cu, du, root_c, du)
        xb = _station(st, sB); nb = unit(du + dl)
        B = (_line_at(cu, du, xb['c'], nb) + _line_at(cl, dl, xb['c'], nb)) / 2
        C = _line_at(cl, dl, C0, dl)
        st = _sweep(S, M, B, C, du, dl, STEP, 0.15 * min(lab, lbc), max_area)
        lab2, lbc2 = np.linalg.norm(B - M), np.linalg.norm(C - B)
        sB, sC = lab2, lab2 + lbc2
        cu, du, cl, dl = _lines(st, sB, sC, lab2, lbc2, margin, end_margin, M, B, C)
    M = _line_at(cu, du, root_c, du)
    xb = _station(st, sB); nb = unit(du + dl)
    B = (_line_at(cu, du, xb['c'], nb) + _line_at(cl, dl, xb['c'], nb)) / 2
    C = _line_at(cl, dl, C0, dl) if end_point is None else np.asarray(end_point, float)
    first = st[0]
    if root == 'shoulder':  # into the shoulder ball, a fraction of the arm's radius in from the armpit
        A = M - du * root_k * first['r']
    else:  # hip: the thigh line at the hip joint's height
        A = cu + du * ((hip_y - cu[1]) / du[1])
    # how far the section centroids are from the fitted bones, from the limb's root to its end joint
    devs = []
    for x in st:
        if x['s'] > sC: continue
        d = min(point_seg_dist(x['c'], A, B), point_seg_dist(x['c'], B, C))
        devs.append((x['s'], d, d / x['r']))
    dv = np.array(devs)
    report.setdefault('_points', []).extend([x['c'].tolist() for x in st if x['s'] <= sC])
    report[name] = {'stations': len(devs), 'max_off_mm': round(float(dv[:, 1].max() * 1000), 1),
                    'mean_off_mm': round(float(dv[:, 1].mean() * 1000), 1), 'max_off_per_radius': round(float(dv[:, 2].max()), 3),
                    'upper_len': round(float(np.linalg.norm(B - A)), 4), 'lower_len': round(float(np.linalg.norm(C - B)), 4)}
    return A, B, C, st, du


def shoe_ankle(S_feet, ankle0, probe):
    """the centre of the shoe's opening: the centroid of its horizontal section a little above the ankle's height"""
    g = np.array([ankle0[0], ankle0[1] + probe, ankle0[2]])
    r = section_at(S_feet, g, [0, 1, 0], g)
    if r is None: return None
    return np.array([r[1][0], ankle0[1], r[1][2]])


def torso(S, J, report, H, armpit=None):
    """centroids of horizontal torso sections; arms clipped off above the armpit"""
    ys = np.arange(J['hips'][1] - 0.02 * H, J['neck'][1] + 0.08 * H, 0.0025 * H)
    rows = []; half = None; clip = None; armpit_y = None
    if armpit is not None: clip, armpit_y = armpit  # given by the config when a wide shirt hides the armpit from the rule below
    for y in ys:
        g = np.array([0, y, (J['spine'][2] + J['chest'][2]) / 2])
        slab = None if clip is None else (np.array([1.0, 0, 0]), -clip, clip)
        r = section_at(S, g, [0, 1, 0], g, slab=slab)
        if r is None: rows.append((y, None, None)); continue
        A, c, rr, P = r
        hw = np.abs(P[:, 0]).max()
        if clip is None and half is not None and hw > half * 1.3 and y > J['spine'][1]:
            # the arms joined the section: clip from here on at the torso's width just below
            clip = half; armpit_y = y
            r = section_at(S, g, [0, 1, 0], g, slab=(np.array([1.0, 0, 0]), -clip, clip))
            if r is None: rows.append((y, None, None)); continue
            A, c, rr, P = r
        else:
            half = hw if clip is None else half
        rows.append((y, A, c))
        report.setdefault('_points', []).append(c.tolist())
    report['torso_clip_halfwidth'] = None if clip is None else round(float(clip), 4)
    report['armpit_y'] = None if armpit_y is None else round(float(armpit_y), 4)

    def at(y):
        best = min((abs(r[0] - y), r) for r in rows if r[1] is not None)[1]
        return best
    report['_torso_z'] = lambda y: float(at(y)[2][2])
    out = {}
    for b in ('hips', 'spine', 'chest', 'upperChest'):
        y, A, c = at(J[b][1]); out[b] = np.array([0.0, J[b][1], c[2]])
    # neck: from the neck joint up to just below the chin (where the section jumps forward)
    neck = [r for r in rows if r[1] is not None and r[0] >= J['neck'][1] - 1e-9]
    pure = []
    for k, r in enumerate(neck):
        if k and r[1] > neck[k - 1][1] * 1.6: break
        pure.append(r)
    chin_y = pure[-1][0] if pure else J['neck'][1]
    report['chin_y'] = round(float(chin_y), 4)
    N = np.array([[r[0], r[2][2]] for r in pure])
    out['neck'] = np.array([0.0, J['neck'][1], N[0, 1]])
    # the head joint: the neck's centreline (fitted on its upper part) continued to the head joint's height
    top = N[N[:, 0] >= N[0, 0] + 0.3 * (N[-1, 0] - N[0, 0])]
    k, b = np.polyfit(top[:, 0], top[:, 1], 1) if len(top) >= 2 else (0.0, N[-1, 1])
    out['head'] = np.array([0.0, J['head'][1], k * J['head'][1] + b])
    return out


def fit(m, sel, J, cfg, report):
    H = cfg['height']
    body = m.mask(sel['body'])
    limbs = m.mask(sel['body'] + sel.get('legs', []) + sel.get('feet', []))
    S_body = Sections(m.V, m.F, m.weld, body)
    S_all = Sections(m.V, m.F, m.weld, limbs)
    S_legs = Sections(m.V, m.F, m.weld, m.mask(sel['body'] + sel.get('legs', [])))  # the shoes belong to the foot
    fc = cfg.get('fit', {})
    T = torso(S_all, J, report, H, (fc['armpit_x'], fc['armpit_y']) if 'armpit_x' in fc else None)
    J.update(T)
    res = {}; dirs = {}
    S_feet = Sections(m.V, m.F, m.weld, m.mask(sel['feet'])) if sel.get('feet') else None
    for s, sg in (('left', 1), ('right', -1)):
        a = limb(S_body, [J[s + 'UpperArm'], J[s + 'LowerArm'], J[s + 'Hand']], 'shoulder', H, report, s + '_arm')
        ank = shoe_ankle(S_feet, J[s + 'Foot'], fc.get('ankle_probe', 0.022 * H)) if S_feet is not None and fc.get('ankle_from_shoe', True) else None
        l = limb(S_legs, [J[s + 'UpperLeg'], J[s + 'LowerLeg'], J[s + 'Foot']], 'hip', H, report, s + '_leg',
                 hip_y=fc.get('hip_y', J[s + 'UpperLeg'][1]), end_point=ank)
        res[s] = {'UpperArm': a[0], 'LowerArm': a[1], 'Hand': a[2], 'UpperLeg': l[0], 'LowerLeg': l[1], 'Foot': l[2]}
        dirs[s] = a[4]
    # symmetric: average each joint with its mirror image
    M = np.array([-1, 1, 1.0])
    asym = {}
    for k in res['left']:
        L, R = res['left'][k], res['right'][k] * M
        asym[k] = round(float(np.linalg.norm(L - R) * 1000), 1)
        avg = (L + R) / 2
        J['left' + k] = avg; J['right' + k] = avg * M
    report['left_right_difference_mm'] = asym
    Vb, Fb = m.V, m.F[body[m.F].all(1)]
    # the upper arm's own direction (its centreline): the shoulder joint is placed along it, and the T-pose
    # straightens the arm along it
    du = unit(dirs['left'] + dirs['right'] * M)
    axes = {'leftUpperArm': du, 'rightUpperArm': du * M}
    ua = shoulder_joint(Vb, Fb, J['leftUpperArm'], du, report, H, fc.get('shoulder_from_top', 0.4))
    J['leftUpperArm'] = ua; J['rightUpperArm'] = ua * M
    J['leftShoulder'] = clavicle(Vb, Fb, ua, J['neck'], report, H, fc)
    J['rightShoulder'] = J['leftShoulder'] * M
    report.pop('_torso_z', None)
    return J, axes


def _layer(hits, first, gap):
    """the outermost of the surfaces bunched with the first one (a shirt over the skin): hits sorted from the first"""
    out = first
    for h in hits:
        if abs(h - out) > gap: break
        out = h
    return out


def shoulder_joint(V, F, on_line, du, report, H, from_top):
    """The glenohumeral joint (the ball of the upper-arm bone): directly above the top of the armpit, in the shoulder.
      1. the top of the armpit: the highest point of the gap between the torso's side and the arm, in the arm's plane;
      2. the arm's centre line continued in to above that point (for the depth);
      3. up to `from_top` of the shoulder's vertical thickness there (armpit to the top of the shoulder) below its top.
    Falls back to the arm line's root when the armpit is not found (arms held away from the body)."""
    ua = np.asarray(on_line, float).copy()
    y_ax, x_in = report.get('armpit_y'), report.get('torso_clip_halfwidth')
    if y_ax is not None and x_in is not None:
        best = None; y0 = y_ax - 0.05 * H
        for x in np.arange(x_in - 0.01 * H, x_in + 0.05 * H, 0.001 * H):
            t = ray_hits(V, F, [x, y0, ua[2]], [0, 1, 0]); t = t[t > 0]
            if len(t) == 0 or len(t) % 2: continue  # the start is inside the body
            if best is None or y0 + t[0] > best[1]: best = (x, y0 + t[0])
        if best is not None:
            vault = np.array([best[0], best[1], ua[2]])
            ua = ua + du * ((vault[0] - ua[0]) / du[0])
            report['armpit_top'] = [round(float(v), 4) for v in vault]
    report['shoulder_on_arm_line'] = [round(float(v), 4) for v in ua]
    y0 = ua[1] - 0.1 * H
    t = np.sort(ray_hits(V, F, [ua[0], y0, ua[2]], [0, 1, 0]) + y0)
    below, above = t[t < ua[1]][::-1], t[(t > ua[1]) & (t < ua[1] + 0.12 * H)]
    if len(below) and len(above):
        top = _layer(above, above[0], 0.011 * H); bot = _layer(below, below[0], 0.011 * H)
        report['shoulder_thickness'] = {'top': round(float(top), 4), 'armpit': round(float(bot), 4)}
        ua[1] = top - from_top * (top - bot)
    return ua


def clavicle(V, F, ua, neck, report, H, fc):
    """The clavicle's pivot (VRM 'shoulder'): the top of the breastbone at the base of the neck, beside the midline.
    Following the front of the body up from the shoulder joint's height, the base of the neck is where it has sloped
    `clavicle_neck` of the way from the front of the chest to the front of the neck; the joint sits `clavicle_depth`
    of the body's depth behind the front there, `clavicle_x` of the shoulder joint's distance out from the midline."""
    cx = fc.get('clavicle_x', 0.18) * ua[0]

    def front_back(y):
        h = ray_hits(V, F, [cx, y, 1.0], [0, 0, -1])
        return (1.0 - h.min(), 1.0 - h.max()) if len(h) else (None, None)
    zc, _ = front_back(ua[1]); zn, _ = front_back(neck[1])
    level = zc - fc.get('clavicle_neck', 0.5) * (zc - zn)
    notch = None
    for y in np.arange(ua[1], neck[1], 0.001 * H):
        zf, zb = front_back(y)
        if zf is not None and zf <= level: notch = y; break
    if notch is None: notch = (ua[1] + neck[1]) / 2
    zf, zb = front_back(notch)
    report['clavicle'] = {'base_of_neck_y': round(float(notch), 4), 'chest_front_z': round(float(zc), 4),
                          'neck_front_z': round(float(zn), 4)}
    return np.array([cx, notch, zf - fc.get('clavicle_depth', 0.35) * (zf - zb)])
