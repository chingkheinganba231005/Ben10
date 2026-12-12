# Add finger bones (VRM 1.0 humanoid: thumb metacarpal/proximal/distal, index/middle/ring/little proximal/
# intermediate/distal) to a T-posed VRM whose hands have modelled fingers but no finger joints.
# Fingers are found from mesh connectivity (the five branches past the palm), joints are placed along each
# branch, and only the finger (and knuckle) vertices are re-weighted. Everything else in the file is kept.
# usage: python3 addfingers.py in.vrm out.vrm [report.png] [--wrist=0.065]
#   --wrist=F  moves each hand joint back along the forearm by F x body height (for rigs whose hand joint sits at
#              the knuckles), and re-weights the palm to it, so the wrist bends at the wrist.
import sys, json, struct
import numpy as np

args = [a for a in sys.argv[1:] if not a.startswith('--')]
opts = dict(a[2:].split('=', 1) for a in sys.argv[1:] if a.startswith('--'))
src, dst = args[0], args[1]
plot = args[2] if len(args) > 2 else None
WRIST = float(opts.get('wrist', 0))
data = open(src, 'rb').read()
magic, ver, total = struct.unpack_from('<III', data, 0)
off = 12; chunks = []
while off < total:
    ln, typ = struct.unpack_from('<II', data, off); chunks.append([typ, bytearray(data[off + 8: off + 8 + ln])]); off += 8 + ln
js = json.loads(chunks[0][1].decode('utf-8')); BIN = chunks[1][1]

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

def acc_info(i):
    a = js['accessors'][i]; bv = js['bufferViews'][a['bufferView']]
    dt = np.dtype(CT[a['componentType']]); n = NC[a['type']]
    stride = bv.get('byteStride', dt.itemsize * n); start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    return a, dt, n, stride, start

def read(i):
    a, dt, n, stride, start = acc_info(i)
    out = np.empty((a['count'], n), dt)
    for k in range(a['count']): out[k] = np.frombuffer(BIN, dt, n, start + k * stride)
    return out

def write(i, arr):
    a, dt, n, stride, start = acc_info(i)
    arr = np.ascontiguousarray(arr, dt)
    if stride == dt.itemsize * n: BIN[start:start + arr.nbytes] = arr.tobytes()
    else:
        for k in range(a['count']): BIN[start + k * stride: start + k * stride + dt.itemsize * n] = arr[k].tobytes()

# ---- scene graph (bind pose)
nodes = js['nodes']; parent = {}
for i, n in enumerate(nodes):
    for c in n.get('children', []): parent[c] = i
def local(n):
    t = np.array(n.get('translation', [0, 0, 0]), float); q = np.array(n.get('rotation', [0, 0, 0, 1]), float); s = np.array(n.get('scale', [1, 1, 1]), float)
    x, y, z, w = q
    R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                  [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                  [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    M = np.eye(4); M[:3, :3] = R * s; M[:3, 3] = t
    return M
def world(i):
    M = local(nodes[i])
    while i in parent: i = parent[i]; M = local(nodes[i]) @ M
    return M

skin = js['skins'][0]; joints = skin['joints']
hb = js['extensions']['VRMC_vrm']['humanoid']['humanBones']
assert 'leftIndexProximal' not in hb, 'already has finger bones'

# ---- gather the skinned body primitives (welded by position for connectivity)
prims = []
for ni, n in enumerate(nodes):
    if 'mesh' not in n or n.get('skin') is None: continue
    for p in js['meshes'][n['mesh']]['primitives']:
        a = p['attributes']
        prims.append({'pos': read(a['POSITION']).astype(float), 'j': read(a['JOINTS_0']).astype(int), 'w': read(a['WEIGHTS_0']).astype(float),
                      'idx': read(p['indices']).reshape(-1).astype(int) if 'indices' in p else None, 'ja': a['JOINTS_0'], 'wa': a['WEIGHTS_0']})
P = np.concatenate([p['pos'] for p in prims]); J = np.concatenate([p['j'] for p in prims]); Wt = np.concatenate([p['w'] for p in prims])
base = np.cumsum([0] + [len(p['pos']) for p in prims])
tris = np.concatenate([p['idx'].reshape(-1, 3) + base[k] for k, p in enumerate(prims) if p['idx'] is not None])
H = P[:, 1].max() - P[:, 1].min()
q = np.round(P / (H * 2e-4)).astype(np.int64)
_, weld = np.unique(q, axis=0, return_inverse=True); weld = weld.reshape(-1)

def comps(mask):
    """Connected components (over welded vertices) of the vertex subset `mask`."""
    par = {}
    def f(a):
        while par[a] != a: par[a] = par[par[a]]; a = par[a]
        return a
    ids = np.where(mask)[0]
    for v in ids: par[weld[v]] = weld[v]
    t = tris[mask[tris].all(1)]
    for a, b, c in weld[t]:
        for x, y in ((a, b), (b, c)):
            rx, ry = f(x), f(y)
            if rx != ry: par[rx] = ry
    groups = {}
    for v in ids: groups.setdefault(f(weld[v]), []).append(v)
    return [np.array(g) for g in groups.values()]

new_nodes = []; report = {}
newW = {}  # vertex -> {joint: weight}
wristW = {}  # vertex -> {joint: weight}, from moving the wrist (used where the fingers don't override)
moved = set()  # joints whose bind pose changed
def jidx(node): return joints.index(node)

def move_wrist(side, sg):
    hn = hb[side + 'Hand']['node']; ln = hb[side + 'LowerArm']['node']
    Wp = world(hn)[:3, 3]; E = world(ln)[:3, 3]
    ax = (Wp - E) / np.linalg.norm(Wp - E); d = WRIST * H
    nW = Wp - ax * d
    Mp = world(ln); loc = np.linalg.inv(Mp) @ np.append(nW, 1)
    oldT = np.array(nodes[hn].get('translation', [0, 0, 0]), float)
    nodes[hn]['translation'] = [float(x) for x in loc[:3]]
    # children of the hand keep their world place
    Rh = world(hn)[:3, :3]
    for c in nodes[hn].get('children', []):
        t = np.array(nodes[c].get('translation', [0, 0, 0]), float)
        nodes[c]['translation'] = [float(x) for x in t + np.linalg.solve(Rh, ax * d)]
    moved.add(hn)
    jh, jl = jidx(hn), jidx(ln)
    # palm verts: weight that was on the forearm or hand moves to the hand past the new wrist (soft over ±1.4% H)
    t = (P - nW) @ ax; r = np.linalg.norm((P - nW) - np.outer(t, ax), axis=1)
    near = (t > -0.05 * H) & (t < 0.12 * H) & (r < 0.07 * H)
    for v in np.where(near)[0]:
        w = {}
        for c2 in range(4):
            if Wt[v, c2] > 0: w[int(J[v, c2])] = w.get(int(J[v, c2]), 0) + float(Wt[v, c2])
        sarm = w.get(jl, 0) + w.get(jh, 0)
        if sarm <= 0: continue
        a = float(np.clip((t[v] + 0.014 * H) / (0.028 * H), 0, 1)); a = a * a * (3 - 2 * a)
        a = max(a, w.get(jh, 0) / sarm) if t[v] > 0 else a
        w[jh] = sarm * a; w[jl] = sarm * (1 - a)
        wristW[v] = {k: x for k, x in w.items() if x > 1e-4}
    return d

for side, sg in (('left', 1), ('right', -1)):
    if WRIST: move_wrist(side, sg)
    hn = hb[side + 'Hand']['node']; jh = jidx(hn)
    Mh = world(hn); Wp = Mh[:3, 3]
    wh = np.where(J == jh, Wt, 0).sum(1)
    u = sg * (P[:, 0] - Wp[0])
    # the hand by geometry (past the wrist, near the arm's line): skin weights can leave fingers on the forearm
    hand = (u > -0.005 * H) & (np.abs(P[:, 1] - Wp[1]) < 0.07 * H) & (np.abs(P[:, 2] - Wp[2]) < 0.08 * H)
    L = u[hand].max()
    big = lambda cs: [c for c in cs if len(np.unique(weld[c])) >= 6]
    # the four fingers: the deepest cut that still leaves exactly four separate branches
    sf = None
    for s in np.linspace(0.85, 0.3, 56) * L:
        cs = big(comps(hand & (u > s)))
        if len(cs) == 4: sf, fcs = s, cs
        elif sf is not None: break
    assert sf is not None, f'{side}: could not find 4 finger branches'
    fset = set(np.concatenate(fcs).tolist())
    # the thumb: a separate branch (no finger vertices) at a lower cut, taken at its largest before it joins the palm
    thumb = None
    for s in np.linspace(sf / L, 0.15, 60) * L:
        cs = [c for c in big(comps(hand & (u > s))) if not (set(c.tolist()) & fset)]
        cs = [c for c in cs if len(c) < 0.5 * hand.sum()]
        if cs:
            c = max(cs, key=len)
            if thumb is None or len(c) >= len(thumb): thumb = c
            else: break
        elif thumb is not None: break
    assert thumb is not None, f'{side}: could not find the thumb'
    s = sf
    cs = fcs + [thumb]
    cen = [P[c].mean(0) for c in cs]
    ti = 4
    fingers = sorted(range(4), key=lambda k: -cen[k][2])  # index is nearest the thumb (front)
    rep = {'cut': round(float(s / L), 3), 'thumbVerts': int(len(thumb))}
    def add_chain(names, pts, parent_node):
        out = []; par = parent_node; Mp = world(par)
        for nm, p in zip(names, pts):
            loc = np.linalg.inv(Mp) @ np.append(p, 1)
            ni = len(nodes); nodes.append({'name': nm, 'translation': [float(x) for x in loc[:3]]})
            nodes[par].setdefault('children', []).append(ni); parent[ni] = par
            Mp = world(ni); joints.append(ni); hb[nm] = {'node': ni}; out.append((ni, len(joints) - 1, p)); par = ni
        return out
    def chain_weights(verts, pts, jids, blend_hand_until=None):
        # project each vertex on the polyline pts[0..n]; piecewise linear blend between consecutive bones near joints
        seg = [(pts[i], pts[i + 1]) for i in range(len(pts) - 1)]
        lens = [np.linalg.norm(b - a) for a, b in seg]; cum = np.concatenate([[0], np.cumsum(lens)]); FL = cum[-1]
        z = 0.1 * FL
        for v in verts:
            best_d = 1e9; tv = 0
            for i, (a, b) in enumerate(seg):
                ab = b - a; t = np.clip(np.dot(P[v] - a, ab) / max(np.dot(ab, ab), 1e-12), 0, 1)
                d = np.linalg.norm(a + ab * t - P[v])
                if d < best_d: best_d = d; tv = cum[i] + t * lens[i]
            w = {}
            k = int(np.searchsorted(cum, tv, side='right') - 1); k = min(max(k, 0), len(jids) - 1)
            w[jids[k]] = 1.0
            for jn in range(1, len(jids)):  # soften each joint
                dj = tv - cum[jn]
                if abs(dj) < z:
                    a = 0.5 + 0.5 * dj / z
                    w = {jids[jn - 1]: 1 - a, jids[jn]: a}
            if blend_hand_until is not None and tv < blend_hand_until:
                a = np.clip(tv / blend_hand_until, 0, 1) * 0.5 + 0.5
                w = {k2: v2 * a for k2, v2 in w.items()}; w[jh] = w.get(jh, 0) + (1 - a)
            for wv in np.where(weld == weld[v])[0]: newW[wv] = w
    knuckles = []
    for name, k in zip(('Index', 'Middle', 'Ring', 'Little'), fingers):
        c = cs[k]; uc = u[c]; FLc = uc.max() - s
        tip = P[c[uc >= uc.max() - 0.04 * FLc]].mean(0)
        b0 = P[c[uc <= s + 0.12 * FLc]].mean(0)
        d = (tip - b0) / np.linalg.norm(tip - b0)
        K = b0 - d * 0.28 * np.linalg.norm(tip - b0)
        FL = np.linalg.norm(tip - K)
        pts = [K, K + (tip - K) * 0.45, K + (tip - K) * 0.74]
        ch = add_chain([side + name + 'Proximal', side + name + 'Intermediate', side + name + 'Distal'], pts, hn)
        chain_weights(c, pts + [tip], [x[1] for x in ch], blend_hand_until=(np.linalg.norm(b0 - K) + 0.08 * FL))
        knuckles.append((K, ch[0][1], np.linalg.norm(b0 - K)))
        rep[name] = [round(float(FL / H), 4)]
    # thumb
    c = cs[ti]; dW = np.linalg.norm(P[c] - Wp, axis=1)
    tip = P[c[dW >= dW.max() - 0.04 * (dW.max() - dW.min())]].mean(0)
    b0 = P[c[dW <= dW.min() + 0.12 * (dW.max() - dW.min())]].mean(0)
    cmc = Wp + (b0 - Wp) * 0.35 + np.array([0, (b0[1] - Wp[1]) * 0.2, 0])
    mcp = b0 + (b0 - cmc) * -0.05
    ip = mcp + (tip - mcp) * 0.5
    ch = add_chain([side + 'ThumbMetacarpal', side + 'ThumbProximal', side + 'ThumbDistal'], [cmc, mcp, ip], hn)
    chain_weights(c, [cmc, mcp, ip, tip], [x[1] for x in ch], blend_hand_until=None)
    rep['Thumb'] = [round(float(np.linalg.norm(tip - mcp) / H), 4)]
    # knuckles and the thumb's base: palm vertices near them follow a little, so the bend isn't a crease
    palm = np.where(hand & (u <= s))[0]
    for v in palm:
        if v in newW: continue
        w = {}
        for K, jn, r in knuckles:
            d = np.linalg.norm(P[v] - K)
            if d < r * 1.6: w[jn] = max(w.get(jn, 0), 0.45 * (1 - d / (r * 1.6)))
        thumbSeg = (cmc, mcp); ab = mcp - cmc; t = np.clip(np.dot(P[v] - cmc, ab) / np.dot(ab, ab), 0, 1)
        d = np.linalg.norm(cmc + ab * t - P[v]); rT = np.linalg.norm(mcp - cmc) * 0.55
        if d < rT: w[ch[0][1]] = 0.7 * (1 - d / rT) * (0.3 + 0.7 * t)
        if w:
            tot = sum(w.values()); w = {k2: v2 / max(1, tot) for k2, v2 in w.items()}
            rest = 1 - sum(w.values()); bw = wristW.get(v, {jh: 1.0}); bt = sum(bw.values()) or 1
            for k2, v2 in bw.items(): w[k2] = w.get(k2, 0) + rest * v2 / bt
            for wv in np.where(weld == weld[v])[0]: newW[wv] = w
    report[side] = rep

# ---- write the new weights back (top 4, normalised)
for k, p in enumerate(prims):
    j, w = p['j'].copy(), p['w'].copy()
    for gi in range(base[k], base[k + 1]):
        if gi not in newW and gi not in wristW: continue
        items = sorted((newW[gi] if gi in newW else wristW[gi]).items(), key=lambda x: -x[1])[:4]
        tot = sum(x[1] for x in items) or 1
        li = gi - base[k]; j[li] = 0; w[li] = 0
        for c2, (jn, wv) in enumerate(items): j[li, c2] = jn; w[li, c2] = wv / tot
    write(p['ja'], j); write(p['wa'], w)

# ---- inverse bind matrices for the grown skin (new buffer view at the end of the binary chunk)
ibm = np.stack([np.linalg.inv(world(n)).T.reshape(-1) for n in joints]).astype(np.float32)  # column-major
old = read(skin['inverseBindMatrices']).reshape(-1, 16)
keep = np.array([n not in moved for n in joints[:len(old)]])
assert np.allclose(old[keep], ibm[:len(old)][keep], atol=1e-3), 'bind pose is not the rest pose'
ibm[:len(old)][keep] = old[keep]
while len(BIN) % 16: BIN.append(0)
bvi = len(js['bufferViews']); js['bufferViews'].append({'buffer': 0, 'byteOffset': len(BIN), 'byteLength': ibm.nbytes})
BIN.extend(ibm.tobytes())
ai = len(js['accessors']); js['accessors'].append({'bufferView': bvi, 'componentType': 5126, 'count': len(joints), 'type': 'MAT4'})
skin['inverseBindMatrices'] = ai
js['buffers'][0]['byteLength'] = len(BIN)

j = json.dumps(js, separators=(',', ':')).encode(); j += b' ' * ((4 - len(j) % 4) % 4)
while len(BIN) % 4: BIN.append(0)
chunks[0][1] = j; chunks[1][1] = BIN
body = b''.join(struct.pack('<II', len(c), t) + bytes(c) for t, c in chunks)
open(dst, 'wb').write(struct.pack('<III', magic, ver, 12 + len(body)) + body)
print('FINGERS_OK', json.dumps(report))

if plot:
    import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
    fig, ax = plt.subplots(2, 2, figsize=(12, 9))
    for r, (side, sg) in enumerate((('left', 1), ('right', -1))):
        Wp = world(hb[side + 'Hand']['node'])[:3, 3]
        m = (sg * (P[:, 0] - Wp[0]) > -0.02 * H) & (np.abs(P[:, 1] - Wp[1]) < 0.1 * H) & (np.abs(P[:, 2] - Wp[2]) < 0.1 * H)
        for c, (a, b) in enumerate(((0, 2), (0, 1))):
            A = ax[r][c]
            cols = np.array([max(newW.get(v, {0: 0}).items(), key=lambda x: x[1])[0] if v in newW else 0 for v in np.where(m)[0]])
            A.scatter(P[m, a], P[m, b], s=1, c=cols % 20, cmap='tab20')
            for nm in ('ThumbMetacarpal', 'ThumbProximal', 'ThumbDistal', 'IndexProximal', 'IndexIntermediate', 'IndexDistal', 'MiddleProximal', 'MiddleIntermediate', 'MiddleDistal', 'RingProximal', 'RingIntermediate', 'RingDistal', 'LittleProximal', 'LittleIntermediate', 'LittleDistal'):
                p = world(hb[side + nm]['node'])[:3, 3]; A.plot(p[a], p[b], 'k.', ms=6)
            A.set_aspect('equal'); A.set_title(f'{side} {"top x-z" if c == 0 else "front x-y"}')
    plt.tight_layout(); plt.savefig(plot, dpi=80)
