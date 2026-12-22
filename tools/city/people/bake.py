# CC0 VRoid sample people -> heads and bodies for the city's crowd: one atlas, neutral colours to tint, 22 bones.
# python3 -I bake.py outdir modelsdir   (writes raw.json/raw.bin for simplify.mjs and atlas.png; modelsdir holds the VRM files named in F)
import sys, io, os, re, json, struct, numpy as np; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from glb import GLB; from PIL import Image, ImageFilter
OUT = sys.argv[1]; SP = sys.argv[2].rstrip('/') + '/'
F = {'hm': 'HairSample_Male.vrm', 'sf': 'Sakurada Fumiriya.vrm', 'bm': 'Base_Male.vrm', 'd': 'AvatarSample_D.vrm', 'ss': 'Sendagaya Shino.vrm', 'bf': 'Base_Female.vrm', 'hf': 'HairSample_Female.vrm', 'e': 'AvatarSample_E.vrm'}
BONES = ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head'] + [s + b for s in ('left', 'right') for b in ('Shoulder', 'UpperArm', 'LowerArm', 'Hand', 'UpperLeg', 'LowerLeg', 'Foot', 'Toes')]; BI = {b: i for i, b in enumerate(BONES)}
SKIN, FACE, HAIR, TOP, BOT, SHOE = range(6); lum = lambda a: a[..., 0]*.299 + a[..., 1]*.587 + a[..., 2]*.114

class Model:
    def __init__(s, key):
        g = s.g = GLB(SP + F[key]); j = g.j; s.key = key; par = {c: i for i, n in enumerate(j['nodes']) for c in n.get('children', [])}
        W = {}
        def world(i):
            if i not in W: t = np.array(j['nodes'][i].get('translation', [0, 0, 0]), float); W[i] = t + (world(par[i]) if i in par else 0)
            return W[i]
        hum = {b['node']: b['bone'] for b in j['extensions']['VRM']['humanoid']['humanBones']}
        def red(i): # nearest of the 22 bones above a node
            while i is not None:
                b = hum.get(i)
                if b in BI: return BI[b]
                i = par.get(i)
            return 0
        s.joints = np.zeros((22, 3))
        for n, b in hum.items():
            if b in BI: s.joints[BI[b]] = world(n)
        for a, b in (('upperChest', 'chest'), ('leftToes', 'leftFoot'), ('rightToes', 'rightFoot')):
            if a not in hum.values(): s.joints[BI[a]] = s.joints[BI[b]]
        flip = s.joints[BI['leftToes']][2] < s.joints[BI['leftFoot']][2]; s.f = np.array([-1., 1, -1]) if flip else np.ones(3); s.joints *= s.f
        # relaxed hands: the T-pose has mannequin fingers, so they are curled here once and for all
        CURL = {'Index': (14, 20, 12), 'Middle': (20, 27, 15), 'Ring': (25, 31, 18), 'Little': (28, 34, 20), 'Thumb': (14, 16, 14)}; FM = {}; byName = {b: n for n, b in hum.items()}
        def rot(ax, a): x, y, z = ax; c, s_ = np.cos(a), np.sin(a); K = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]]); return np.eye(3) + s_*K + (1 - c)*K@K
        for sd in ('left', 'right'):
            for f_, an in CURL.items():
                ch = [byName.get(sd + f_ + q_) for q_ in ('Proximal', 'Intermediate', 'Distal')]
                if None in ch: continue
                R, T_ = np.eye(3), np.zeros(3); d = (world(ch[1]) - world(ch[0]))*s.f; d /= np.linalg.norm(d); ax = np.cross(d, [0, -1., 0]); ax /= np.linalg.norm(ax)
                for q_, node in enumerate(ch):
                    r_ = rot(ax, np.radians(an[q_]))
                    if f_ == 'Thumb' and q_ == 0: r_ = r_ @ rot((0, 1., 0), np.radians(16 if sd == 'left' else -16))
                    c_ = world(node)*s.f; R, T_ = R @ r_, R @ (c_ - r_ @ c_) + T_; FM[node] = (R, T_)
        s.parts = {}
        for ni, n in enumerate(j['nodes']):
            if 'mesh' not in n: continue
            jm = np.array([red(x) for x in j['skins'][n['skin']]['joints']]) if 'skin' in n else None
            for pr in j['meshes'][n['mesh']]['primitives']:
                m = j['materials'][pr['material']]; name = re.sub(r'^[A-Z]\d+_\d+_', '', m['name']); A = pr['attributes']; ix = g.acc(pr['indices']).ravel().astype(np.int64); u, inv = np.unique(ix, return_inverse=True)
                P = g.acc(A['POSITION'])[u].astype(float)*s.f; N = g.acc(A['NORMAL'])[u].astype(float)*s.f; U = g.acc(A['TEXCOORD_0'])[u].astype(float); J = jm[g.acc(A['JOINTS_0'])[u].astype(int)]; Wt = g.acc(A['WEIGHTS_0'])[u].astype(float)
                nodes_ = np.array(j['skins'][n['skin']]['joints']); jn = nodes_[g.acc(A['JOINTS_0'])[u].astype(int)]; hit = np.isin(jn, list(FM)) & (Wt > 0)
                if hit.any():
                    P0, N0 = P.copy(), N.copy(); w_ = Wt/(Wt.sum(1, keepdims=True) + 1e-9); P = P0*(w_*~hit).sum(1, keepdims=True); N = N0*(w_*~hit).sum(1, keepdims=True)
                    for node, (R, T_) in FM.items(): k_ = (w_*(jn == node)).sum(1, keepdims=True); P += k_*(P0 @ R.T + T_); N += k_*(N0 @ R.T)
                tx = j['textures'][m['pbrMetallicRoughness']['baseColorTexture']['index']]['source']; q = s.parts.setdefault(name, {'P': [], 'N': [], 'U': [], 'J': [], 'W': [], 'I': [], 'n': 0, 'tex': tx}); q['I'].append(inv.reshape(-1, 3) + q['n']); q['n'] += len(u)
                for k, v in zip('PNUJW', (P, N, U, J, Wt)): q[k].append(v)
        for q in s.parts.values():
            for k in 'PNUJWI': q[k] = np.concatenate(q[k])
        s.tex = {}
    def get(s, pat): # merged part by material name
        L = [q for n, q in s.parts.items() if re.search(pat, n)]; return L
    def img(s, i):
        if i not in s.tex: s.tex[i] = np.asarray(Image.open(io.BytesIO(s.g.image(i))).convert('RGBA')).astype(np.float32)/255
        return s.tex[i]

def merge(L):
    o = 0; R = {k: [] for k in 'PNUJWI'}
    for q in L:
        for k in 'PNUJW': R[k].append(q[k])
        R['I'].append(q['I'] + o); o += len(q['P'])
    return {k: np.concatenate(v) for k, v in R.items()}
def compact(q, keep):
    I = q['I'][keep]; u, inv = np.unique(I.ravel(), return_inverse=True); return {**{k: q[k][u] for k in 'PNUJW'}, 'I': inv.reshape(-1, 3)}
def samp(T, uv):
    h, w = T.shape[:2]; x = np.clip((uv[..., 0] % 1.00001)*w, 0, w - 1).astype(int); y = np.clip((uv[..., 1] % 1.00001)*h, 0, h - 1).astype(int); return T[y, x]
def hidden(q, cover, reach=.05, back=.012, K=40): # skin triangles with cloth just above them (only the nearest cloth triangles are tested)
    from scipy.spatial import cKDTree
    T = cover['P'][cover['I']]; tree = cKDTree(T.mean(1)); a, e1, e2 = T[:, 0], T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]; hid = np.ones(len(q['I']), bool)
    P = q['P'][q['I']]; n = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
    for w in ((1/3, 1/3, 1/3), (.8, .1, .1), (.1, .8, .1), (.1, .1, .8)):
        c = P[:, 0]*w[0] + P[:, 1]*w[1] + P[:, 2]*w[2]; o = c - n*back; _, k = tree.query(c + n*.01, K); A, E1, E2 = a[k], e1[k], e2[k]; d = n[:, None]
        h = np.cross(d, E2); det = (h*E1).sum(2); ok = np.abs(det) > 1e-12; f = 1/np.where(ok, det, 1); t = o[:, None] - A; u = f*(t*h).sum(2); qv = np.cross(t, E1); v = f*(d*qv).sum(2); r = f*(E2*qv).sum(2)
        hid &= (ok & (u >= -.02) & (v >= -.02) & (u + v <= 1.02) & (r > 0) & (r < reach + back)).any(1)
    return hid

def raster(layers, box, size): # flat front view (+z towards us), painted layer by layer with a depth test
    x0, x1, y0, y1 = box; W = H = size; C = np.zeros((H, W, 3), np.float32); A = np.zeros((H, W), np.float32); Z = np.full((H, W), -9., np.float32)
    for q, T, bias in layers:
        X = (q['P'][:, 0] - x0)/(x1 - x0)*W; Y = (y1 - q['P'][:, 1])/(y1 - y0)*H
        order = np.argsort(q['P'][q['I']][:, :, 2].mean(1))
        for t in q['I'][order]:
            xs, ys = X[t], Y[t]; a0, a1, b0, b1 = max(0, int(xs.min())), min(W - 1, int(xs.max()) + 1), max(0, int(ys.min())), min(H - 1, int(ys.max()) + 1)
            d = (ys[1] - ys[2])*(xs[0] - xs[2]) + (xs[2] - xs[1])*(ys[0] - ys[2])
            if a1 < a0 or b1 < b0 or abs(d) < 1e-9: continue
            gx, gy = np.meshgrid(np.arange(a0, a1 + 1) + .5, np.arange(b0, b1 + 1) + .5); l0 = ((ys[1] - ys[2])*(gx - xs[2]) + (xs[2] - xs[1])*(gy - ys[2]))/d; l1 = ((ys[2] - ys[0])*(gx - xs[2]) + (xs[0] - xs[2])*(gy - ys[2]))/d; l2 = 1 - l0 - l1; m = (l0 >= -1e-4) & (l1 >= -1e-4) & (l2 >= -1e-4)
            if not m.any(): continue
            z = l0*q['P'][t[0], 2] + l1*q['P'][t[1], 2] + l2*q['P'][t[2], 2] + bias; sl = (slice(b0, b1 + 1), slice(a0, a1 + 1)); m &= z >= Z[sl] - 1e-5
            if not m.any(): continue
            uv = l0[..., None]*q['U'][t[0]] + l1[..., None]*q['U'][t[1]] + l2[..., None]*q['U'][t[2]]; s = samp(T, uv); al = s[..., 3]*m; C[sl] = C[sl]*(1 - al[..., None]) + s[..., :3]*al[..., None]; A[sl] = np.maximum(A[sl], al); Zs = Z[sl]; Zs[(al > .5)] = z[al > .5]; Z[sl] = Zs
    return C, A

def fill(C, M, n=24): # let colours run out over the empty parts
    C = C.copy(); M = M.copy()
    for _ in range(n):
        if M.all(): break
        s = np.zeros_like(C); c = np.zeros(M.shape, np.float32)
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)): m = np.roll(M, (dy, dx), (0, 1)); s += np.roll(C, (dy, dx), (0, 1))*m[..., None]; c += m
        g = (~M) & (c > 0); C[g] = s[g]/c[g][:, None]; M |= g
    C[~M] = C[M].mean(0) if M.any() else .5; return C
def used(q, size): # texels a mesh really uses
    m = Image.new('L', (size, size)); from PIL import ImageDraw; d = ImageDraw.Draw(m)
    for t in (q['U'][q['I']] % 1.00001)*size: d.polygon([tuple(x) for x in t], fill=255, outline=255)
    return np.asarray(m) > 0
def neutral(T, mask, reg, base=.75, lo=.3, hi=1.33, power=1.): # each region divided by its own middle brightness
    L = lum(T); D = np.ones(L.shape, np.float32)*base
    for r in reg:
        m = r & mask
        if m.sum() < 20: m = r
        md = np.median(L[m]) if m.any() else .5; D = np.where(r, np.clip((L/(md + 1e-3))**power, lo, hi)*base, D)
    return D
class Atlas:
    def __init__(s, W, H): s.a = np.zeros((H, W, 4), np.float32); s.a[..., :3] = .75; s.W, s.H = W, H; s.x = s.y = s.h = 0
    def add(s, im): # RGBA float; returns the rectangle in uv (with a 2-texel rim)
        h, w = im.shape[:2]; p = np.pad(im, ((3, 3), (3, 3), (0, 0)), 'edge')
        if s.x + w + 6 > s.W: s.x = 0; s.y += s.h; s.h = 0
        assert s.y + h + 6 <= s.H, 'atlas full'; s.a[s.y:s.y+h+6, s.x:s.x+w+6] = p; r = ((s.x + 3)/s.W, (s.y + 3)/s.H, w/s.W, h/s.H); s.x += w + 6; s.h = max(s.h, h + 6); return r
def put(q, r): q = dict(q); q['U'] = np.stack([r[0] + (q['U'][:, 0] % 1.00001)*r[2], r[1] + (q['U'][:, 1] % 1.00001)*r[3]], 1); return q
def rs(im, w, h=None): return np.stack([np.asarray(Image.fromarray(im[..., c]).resize((w, h or w), Image.LANCZOS)) for c in range(im.shape[2])], 2).clip(0, 1)
def topw(q): # weights: merge equal bones, keep four
    n = len(q['P']); W = np.zeros((n, 22)); np.add.at(W, (np.repeat(np.arange(n), 4), q['J'].astype(int).ravel()), q['W'].ravel()); J = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, J, 1); w /= w.sum(1, keepdims=True) + 1e-9; return J, w

class Local:
    def __init__(s): s.im = []
    def add(s, im): s.im.append(im); return (10*(len(s.im) - 1), 0, 1, 1)
AT = None; GEO = []; M = {}
# ---------------- heads
FACEPX = 288
def headTask(k):
    m = Model(k)
    neck, head = m.joints[BI['neck']], m.joints[BI['head']]; face = merge(m.get('Face_00_SKIN')); white_ = merge(m.get('EyeWhite')); ft = m.img(m.get('Face_00_SKIN')[0]['tex'])
    keepz = face; fr = compact(face, face['N'][face['I']][:, :, 2].mean(1) > .02); x0, x1 = face['P'][:, 0].min(), face['P'][:, 0].max(); y0, y1 = face['P'][:, 1].min(), face['P'][:, 1].max(); s = max(x1 - x0, y1 - y0)*1.01; cx, cy = (x0 + x1)/2, (y0 + y1)/2; box = (cx - s/2, cx + s/2, cy - s/2, cy + s/2)
    lay = [(white_, m.img(m.get('EyeWhite')[0]['tex']), 0)] + [(q, m.img(q['tex']), .002) for q in m.get('EyeIris')] + [(q, m.img(q['tex']), .004) for q in m.get('EyeHighlight')] + [(fr, ft, .001)] + [(q, m.img(q['tex']), .02) for pat in ('EyeExtra', 'FaceEyeline', 'FaceEyelash', 'FaceBrow') for q in m.get(pat)]
    C, A = raster(lay, box, FACEPX*2); sk, _ = raster([(fr, ft, 0)], box, FACEPX*2); C = fill(C, A > .5, 40); skm = np.median(ft[used(face, 1024)][:, :3], 0); d = np.abs(C - skm).sum(2); raw = np.clip((np.abs(C - fill(sk, _ > .5, 60)).sum(2) - .10)/.16, 0, 1) # what isn't skin: eyes, brows, lashes keep their own colours
    # the painted mouth and nose lines stay as darker skin; make the mouth a little redder so it reads
    rgb = np.where(raw[..., None] > 0, C*raw[..., None] + np.clip(C/skm*.75, 0, 1)*(1 - raw[..., None]), np.clip(C/skm*.75, 0, 1)); im = np.concatenate([rgb, 1 - raw[..., None]], 2).astype(np.float32); r = AT.add(rs(im, FACEPX))
    f2 = {**face, 'I': np.concatenate([face['I']])}; f2 = merge([f2, white_]); planar = np.stack([(f2['P'][:, 0] - box[0])/s, (box[3] - f2['P'][:, 1])/s], 1); fn = f2['N'][f2['I']][:, :, 2].mean(1); front = fn > -.12
    A_, B_ = compact({**f2, 'U': planar}, front), compact({**f2, 'U': np.tile([[.5, .12]], (len(planar), 1))}, ~front); fac = put(merge([A_, B_]), r)
    # hair: strands plus the painted-on back of the head, cut to its outline
    hs = [q for q in m.get(r'^00_000_Hair|Hair_00_HAIR|^Hair')]; cells = []
    for q in m.get('Hair_00_HAIR'):
        if k == 'hf' and False: continue
        T = m.img(q['tex']); L = lum(T); md = np.median(L); g = np.clip((L/(md + 1e-3))**(.55 if md < .25 else 1), .55, 1.3)*.75; c = np.repeat(rs(np.repeat(g[..., None], 3, 2), 72, 144)[..., :1], 3, 2); tipA = np.linspace(1, .35 if k in ('e', 'g') else .8, 144)[:, None, None]*np.ones((144, 72, 1)); cells.append(put(q, AT.add(np.concatenate([c, tipA], 2).astype(np.float32))))
    for q in m.get('HairBack'):
        T = m.img(q['tex']); q = {a: q[a] for a in 'PNUJWI'}
        for _ in range(2): # split every triangle in four
            I = q['I']; e = {}; new = {a: [q[a]] for a in 'PNUJW'}; n = len(q['P']); a, b, c = I[:, 0], I[:, 1], I[:, 2]; E = np.concatenate([np.stack([a, b], 1), np.stack([b, c], 1), np.stack([c, a], 1)]); Es = np.sort(E, 1); u, inv = np.unique(Es, axis=0, return_inverse=True); inv = inv.ravel()
            for a_ in 'PNU': new[a_].append((q[a_][u[:, 0]] + q[a_][u[:, 1]])/2)
            for a_ in 'JW': new[a_].append(q[a_][u[:, 0]])
            t = len(I); ab, bc, ca = n + inv[:t], n + inv[t:2*t], n + inv[2*t:]; q = {a_: np.concatenate(v) for a_, v in new.items()}; q['I'] = np.concatenate([np.stack([a, ab, ca], 1), np.stack([ab, b, bc], 1), np.stack([ca, bc, c], 1), np.stack([ab, bc, ca], 1)])
        al = samp(T, q['U'][q['I']].mean(1))[:, 3]; q = compact(q, al > .5); q['P'] = q['P'] + q['N']*(.006 if k in ('bm', 'bf') else .001)
        g = np.clip(lum(T)/max(.2, np.median(lum(T)[T[..., 3] > .5])), .6, 1.3)*.75; g = fill(g[..., None]*np.ones(3), T[..., 3] > .5, 30); cells.append(put(q, AT.add(np.concatenate([rs(g.astype(np.float32), 112), np.ones((112, 112, 1))], 2).astype(np.float32))))
    hair = merge(cells)
    if k == 'hf': # no cat ears
        c_ = head + np.array([0, .105, -.004]); r_ = np.array([.106, .108, .114])*1.09; d_ = (hair['P'] - c_)/r_; l_ = np.linalg.norm(d_, axis=1); up_ = (d_[:, 1] > .34*l_) & (l_ > 1); hair['P'] = np.where(up_[:, None], c_ + d_/l_[:, None]*r_, hair['P']); hair['N'] = np.where(up_[:, None], d_/l_[:, None], hair['N']); print('hf: ear points pulled in', up_.sum())
    g = []
    for q, part in ((fac, FACE), (hair, HAIR)): q = dict(q); q['P'] = q['P'] - neck; q['part'] = np.full(len(q['P']), part); g.append(q)
    sc = face['P'][face['P'][:, 1] > y0 + (y1 - y0)*.55]; c = (sc.min(0) + sc.max(0))/2; GEO.append({'name': 'head_' + k, 'kind': 'head', 'parts': g, 'neckHead': (head - neck).tolist(), 'skull': (c - head).tolist(), 'skullR': ((sc.max(0) - sc.min(0))/2).tolist(), 'top': float(max(hair['P'][:, 1].max(), y1) - head[1]), 'faceY': [float(y0 - head[1]), float(y1 - head[1])], 'faceZ': float(face['P'][:, 2].max() - head[2]), 'eye': [float(v) for v in (lambda q: ((np.abs(q[:, 0] - cx)).mean(), (q[:, 1].min() + q[:, 1].max())/2 - head[1], q[:, 2].max() - head[2]))(merge(m.get('EyeIris'))['P'])]})

# ---------------- bodies
def region_vest(T): L = lum(T); sat = T[..., :3].max(2) - T[..., :3].min(2); return (L < .34) & (T[..., 2] < .5)
def cloth(m, pat, px, part, regA, power=1., keep=None, extra=None):
    q = merge(m.get(pat)); T = rs(m.img(m.get(pat)[0]['tex']), px*2); mk = used(q, T.shape[0]); A = regA(T) if regA else np.ones(T.shape[:2], bool); T3 = fill(T[..., :3], mk, 20); A = (A & mk) | (np.asarray(Image.fromarray((A & mk).astype(np.uint8)*255).filter(ImageFilter.MaxFilter(9))) > 0) & ~mk; D = neutral(T3, mk, [A, ~A], power=power); im = np.concatenate([np.repeat(D[..., None], 3, 2), A[..., None].astype(np.float32)], 2).astype(np.float32); return put(q, AT.add(rs(im, px))), q
def skinpart(m, px, cover, bare=False):
    q = merge(m.get('Body_00_SKIN')); T = m.img(m.get('Body_00_SKIN')[0]['tex']); T = T[::2, ::2]; L = lum(T); md = np.median(T[(L > .6) & (T[..., 3] > .5)][:, :3], 0); sock = (L < .36) | ((T[..., 2] > T[..., 0] - .02) & (L > .6)); sock = np.asarray(Image.fromarray(sock.astype(np.uint8)*255).filter(ImageFilter.MedianFilter(5))) > 0
    if m.key == 'e': sock = sock | (np.abs(T[..., 0] - .47) < .16) & (T[..., 1] < .52) & (T[..., 2] < .42)
    if bare: T = T.copy(); T[..., :3] = np.where(sock[..., None], md*np.clip((L/max(.08, np.median(L[sock])))**.25, .9, 1.06)[..., None], T[..., :3]); sock = np.zeros_like(sock)
    rgb = np.clip(T[..., :3]/md*.75, 0, 1); rgb = np.where(sock[..., None], np.clip(L/max(.08, np.median(L[sock]) if sock.any() else .2), .5, 1.3)[..., None]*.75, rgb); im = np.concatenate([rgb, 1 - sock[..., None]], 2).astype(np.float32); hid = hidden(q, cover); a = samp(T, q['U'][q['I']].mean(1))[:, 3]; q = compact(q, ~hid & (a > .3)); print(m.key, 'skin kept', len(q['I']), 'of', len(hid)); return put(q, AT.add(rs(im, px)))
def body(name, m, parts, note=None):
    g = []
    for q, part in parts: q = dict(q); q['part'] = np.full(len(q['P']), part); g.append(q)
    GEO.append({'name': name, 'kind': 'body', 'parts': g, 'joints': m.joints.tolist()})
def bodyTask(k):
    m = Model(k); nk = m.joints[BI['neck']]
    if k == 'hm':
        top, t0 = cloth(m, 'Tops', 448, TOP, lambda T: ~((T[..., 0] - T[..., 2] > -.02) & (lum(T) < .55))); bot, b0 = cloth(m, 'Bottoms', 224, BOT, None, .5); sho, s0 = cloth(m, 'Shoes', 112, SHOE, None, .6); sk = skinpart(m, 160, merge([t0, b0, s0])); body('hoodie', m, [(top, TOP), (bot, BOT), (sho, SHOE), (sk, SKIN)])
    elif k == 'bm':
        top, t1 = cloth(m, 'Tops', 448, TOP, region_vest, .8); bot, b1 = cloth(m, 'Bottoms', 224, BOT, None, .5); tie, _ = cloth(m, 'Accessory', 48, TOP, None); sho, s1 = cloth(m, 'Shoes', 112, SHOE, None, .6); sk = skinpart(m, 160, merge([t1, b1, s1])); body('vest', m, [(top, TOP), (bot, BOT), (sho, SHOE), (sk, SKIN)]); body('tie', m, [(tie, TOP)])
        knee = m.joints[BI['leftLowerLeg']][1]; up = lambda q: compact(q, q['P'][q['I']][:, :, 1].min(1) > knee + .045); sk = skinpart(m, 160, merge([t1, up(b1), s1])); body('shorts', m, [(top, TOP), (up(bot), BOT), (sho, SHOE), (sk, SKIN)])
    elif k == 'd':
        top, t2 = cloth(m, 'Tops', 448, TOP, region_vest, .8); bot, b2 = cloth(m, 'Bottoms', 224, BOT, None, .6); sho, s2 = cloth(m, 'Shoes', 112, SHOE, None, .6)
        knee, hip = m.joints[BI['leftLowerLeg']][1], m.joints[BI['leftUpperLeg']][1]
        for q in (bot, b2): P = q['P'] = q['P'].copy(); y0, y1 = P[:, 1].min(), hip; t = np.clip((y1 - P[:, 1])/(y1 - y0), 0, 1); P[:, 1] -= t*(y0 - knee + .05); c = P[:, [0, 2]] - m.joints[BI['hips']][[0, 2]]; P[:, [0, 2]] = m.joints[BI['hips']][[0, 2]] + c*(1 - .16*t)[:, None] # a longer skirt, to the knee
        sk = skinpart(m, 176, merge([t2, b2, s2]), True); body('skirt', m, [(top, TOP), (bot, BOT), (sho, SHOE), (sk, SKIN)])
    elif k == 'hf':
        top, t3 = cloth(m, 'Tops', 448, TOP, None); sho, s3 = cloth(m, 'Shoes', 112, SHOE, None); sk = skinpart(m, 176, merge([t3, s3])); body('dress', m, [(top, TOP), (sho, SHOE), (sk, SKIN)])
def run(t):
    global AT, GEO
    import time; t0 = time.time(); AT = Local(); GEO = []; (headTask if t[0] == 'h' else bodyTask)(t[1]); print(t, '%.1f s' % (time.time() - t0), flush=True); return AT.im, GEO
def main():
    from multiprocessing import Pool
    with Pool(4) as P: R = P.map(run, [('b', k) for k in ('hm', 'bm', 'd', 'hf')] + [('h', k) for k in ('hm', 'sf', 'bm', 'd', 'ss', 'bf', 'hf')], chunksize=1)
    AT = Atlas(2048, 1280); white = AT.add(np.ones((12, 12, 4), np.float32)); GEO = []; jobs = sorted(((im.shape[0], im.shape[1], i, n) for i, (ims, _) in enumerate(R) for n, im in enumerate(ims)), reverse=True); rect = {}
    for _, _, i, n in jobs: rect[i, n] = AT.add(R[i][0][n].astype(np.float32))
    for i, (ims, geo) in enumerate(R):
        for G in geo:
            for q in G['parts']:
                k = np.floor(q['U'][:, 0]/10 + 1e-6).astype(int); r = np.array([rect[i, n] for n in range(len(ims))])[k]; q['U'] = np.stack([r[:, 0] + (q['U'][:, 0] - 10*k)*r[:, 2], r[:, 1] + q['U'][:, 1]*r[:, 3]], 1)
            GEO.append(G)
    AT.y += AT.h; print('atlas used', AT.y, 'of', AT.H); H2 = AT.H; Image.fromarray((AT.a.clip(0, 1)*255 + .5).astype(np.uint8), 'RGBA').save(OUT + '/atlas.png'); pv = AT.a.clip(0, 1); Image.fromarray(np.concatenate([(pv[..., :3]*255).astype(np.uint8), np.repeat((pv[..., 3:]*255).astype(np.uint8), 3, 2)], 0)).resize((1024, 1280)).save(OUT + '/atlas_view.jpg', quality=85)

    B = b''; J = {'bones': BONES, 'white': [white[0] + white[2]/2, white[1] + white[3]/2], 'geo': []}
    for G in GEO:
        h = {k: v for k, v in G.items() if k != 'parts'}; h['parts'] = []
        for q in G['parts']:
            jt, w = topw(q); n = len(q['P']); rec = {'part': int(q['part'][0]), 'verts': n, 'tris': len(q['I']), 'at': len(B)}
            for a in (q['P'].astype('<f4'), q['N'].astype('<f4'), q['U'].astype('<f4'), w.astype('<f4'), jt.astype('<u4'), q['I'].astype('<u4')): B += a.tobytes()
            h['parts'].append(rec)
        J['geo'].append(h); print(G['name'], [(p['part'], p['tris']) for p in h['parts']])
    open(OUT + '/raw.bin', 'wb').write(B); json.dump(J, open(OUT + '/raw.json', 'w')); print('raw', len(B)/1e6, 'MB')
if __name__ == '__main__': main()
