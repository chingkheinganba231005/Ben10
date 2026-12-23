"""Pose a finished character in many motion-capture frames and list what the skin does wrong.

usage: python3 skincheck.py model.vrm [more.vrm …] [--top 8]

tears   vertices that share a place in the model but drift apart when it moves (a crack in the surface)
spikes  edges that grow far longer than they were modelled (a stray vertex pulled away by the wrong bone)
"""
import json, os, struct, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); ANIM = os.path.join(HERE, '../../public/assets/anim/')
args = sys.argv[1:]; TOP = 8
if '--top' in args: i = args.index('--top'); TOP = int(args[i + 1]); del args[i:i + 2]
TY = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}; NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
CLIPS = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Crouch_Idle_Loop', 'Crouch_Fwd_Loop', 'Sitting_Idle_Loop', 'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Punch_Cross', 'Punch_Jab', 'OverhandThrow', 'Roll', 'Climb_Loop', 'Dance_Loop', 'Death01', 'Idle_TalkingPhone_Loop', 'Swim_Fwd_Loop']


def qmul(a, b): ax, ay, az, aw = np.moveaxis(a, -1, 0); bx, by, bz, bw = np.moveaxis(b, -1, 0); return np.stack([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz], -1)
def inv(q): return q * np.array([-1, -1, -1, 1.0])
def norm(q): return q / np.maximum(np.linalg.norm(q, axis=-1, keepdims=True), 1e-12)
def mat(q): x, y, z, w = np.moveaxis(q, -1, 0); return np.stack([np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], -1), np.stack([2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], -1), np.stack([2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1)], -2)
def half(q): q = np.where(q[..., 3:] < 0, -q, q); return norm(q + np.array([0, 0, 0, 1.0]))
def twist(q, ax): q = np.where(q[..., 3:] < 0, -q, q); d = (q[..., :3] * ax).sum(-1, keepdims=True); return norm(np.concatenate([ax * d, q[..., 3:]], -1))


def poses():
    U = json.load(open(ANIM + 'ual.json')); raw = open(ANIM + 'ual.bin', 'rb').read(); nb = len(U['bones']); out = []; tag = []
    for n in CLIPS:
        c = U['clips'].get(n)
        if not c: continue
        q = np.frombuffer(raw, np.int16, c['frames'] * nb * 4, c['q']).reshape(-1, nb, 4) / 32767
        for f in np.linspace(0, c['frames'] - 1, 5).astype(int): out.append(norm(q[f])); tag.append(f'{n}@{f}')
    return U['bones'], np.array(out), tag


class Vrm:
    def __init__(s, p):
        b = open(p, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; s.js = json.loads(b[20:20 + n]); o = 20 + n; s.bn = b[o + 8:o + 8 + struct.unpack('<I', b[o:o + 4])[0]]
        s.nodes = s.js['nodes']; s.par = {}
        for i, nd in enumerate(s.nodes):
            for c in nd.get('children', []): s.par[c] = i
        e = s.js['extensions']; hb = (e.get('VRMC_vrm') or {}).get('humanoid', {}).get('humanBones'); s.human = {k: v['node'] for k, v in hb.items()} if hb else {h['bone']: h['node'] for h in e['VRM']['humanoid']['humanBones']}

    def acc(s, i):
        a = s.js['accessors'][i]; v = s.js['bufferViews'][a['bufferView']]; t = TY[a['componentType']]; n = NC[a['type']]; o = v.get('byteOffset', 0) + a.get('byteOffset', 0); w = n * np.dtype(t).itemsize; st = v.get('byteStride') or w
        raw = np.frombuffer(s.bn, np.uint8, st * (a['count'] - 1) + w, o); r = np.lib.stride_tricks.as_strided(raw, (a['count'], w), (st, 1)).copy().view(t).reshape(a['count'], n)
        return r / np.iinfo(t).max if a.get('normalized') else r


def check(path):
    V = Vrm(path); names, D, tag = poses(); N = V.nodes; order = []; seen = set()
    def visit(i):
        if i in seen: return
        if i in V.par: visit(V.par[i])
        seen.add(i); order.append(i)
    for i in range(len(N)): visit(i)
    G = {}; T = {}
    for i in order:  # rest pose in the model's space
        q = np.array(N[i].get('rotation', [0, 0, 0, 1.0])); t = np.array(N[i].get('translation', [0, 0, 0.0])); p = V.par.get(i)
        if p is None: G[i], T[i] = q, t
        else: G[i] = qmul(G[p], q); T[i] = T[p] + mat(G[p]) @ t
    lib = {b: k for k, b in enumerate(names)}; F = len(D); hum = {n: b for b, n in V.human.items()}; Gp = {}; Tp = {}
    byname = {n.get('name'): i for i, n in enumerate(N)}
    for i in order:
        p = V.par.get(i); b = hum.get(i)
        if b in lib: Gp[i] = qmul(D[:, lib[b]], np.repeat(G[i][None], F, 0))
        elif p is None: Gp[i] = np.repeat(G[i][None], F, 0)
        else: Gp[i] = qmul(Gp[p], np.repeat(qmul(inv(G[p]), G[i])[None], F, 0))
        Tp[i] = np.repeat(T[i][None], F, 0) if p is None else Tp[p] + np.einsum('fij,j->fi', mat(Gp[p]), mat(inv(G[p])) @ (T[i] - T[p]))
    for s_ in ('left', 'right'):  # helper joints as rigdrive.js moves them
        for h, par, child, ax in ((s_ + 'UpperLegHalf', 'hips', s_ + 'UpperLeg', None), (s_ + 'LowerArmTwist', s_ + 'LowerArm', s_ + 'Hand', np.array([1.0, 0, 0]))):
            i = byname.get(h)
            if i is None: continue
            a = D[:, lib[par]]; r = qmul(inv(a), D[:, lib[child]]); r = half(r) if ax is None else half(twist(r, ax)); Gp[i] = qmul(qmul(a, r), np.repeat(G[i][None], F, 0))
    tears = []; spikes = []; H = max(T[i][1] for i in V.human.values()) * 1.12
    for ni, nd in enumerate(N):
        if 'mesh' not in nd or 'skin' not in nd: continue
        sk = V.js['skins'][nd['skin']]; ib = V.acc(sk['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1).astype(float); jj = sk['joints']; P = []; W = []; J = []; I = []; M = []; o = 0; done = {}
        for q in V.js['meshes'][nd['mesh']]['primitives']:
            at = q['attributes']; k = at['POSITION']
            if k not in done: p = V.acc(k).astype(float); w = V.acc(at['WEIGHTS_0']).astype(float); done[k] = o; P.append(p); W.append(w / np.maximum(w.sum(1, keepdims=True), 1e-9)); J.append(V.acc(at['JOINTS_0']).astype(int)); M += [V.js['materials'][q['material']].get('name', '?')] * len(p); o += len(p)
            I.append(V.acc(q['indices']).reshape(-1, 3).astype(int) + done[k])
        P, W, J, I = np.concatenate(P), np.concatenate(W), np.concatenate(J), np.concatenate(I); A = np.stack([np.concatenate([mat(Gp[j]), Tp[j][:, :, None]], 2) for j in jj], 1)  # frame, joint, 3x4
        A = np.einsum('fjab,jbc->fjac', A, ib); bind = np.einsum('vk,vkab,vb->va', W, np.concatenate([np.stack([mat(G[j]) for j in jj]), np.stack([T[j] for j in jj])[:, :, None]], 2)[J] @ ib[J], np.c_[P, np.ones(len(P))]) if False else P
        X = np.empty((F, len(P), 3))
        for f in range(F): X[f] = np.einsum('vk,vkab,vb->va', W, A[f][J], np.c_[P, np.ones(len(P))])
        key = np.round(P / (H * 2e-4)).astype(np.int64); _, u = np.unique(key, axis=0, return_inverse=True); u = u.ravel(); first = np.zeros(u.max() + 1, int); first[u[::-1]] = np.arange(len(u))[::-1]; d = np.linalg.norm(X - X[:, first[u]], axis=2); m = d.max(0)
        for v in np.where(m > 0.0035 * H)[0]: tears.append((m[v] / H, P[v], M[v], M[first[v] if False else first[u[v]]], tag[int(d[:, v].argmax())], [N[jj[j]]['name'] for j in J[v][W[v] > .05]], [N[jj[j]]['name'] for j in J[first[u[v]]][W[first[u[v]]] > .05]]))
        E = np.unique(np.sort(np.concatenate([I[:, [0, 1]], I[:, [1, 2]], I[:, [2, 0]]]), 1), axis=0); l0 = np.linalg.norm(P[E[:, 0]] - P[E[:, 1]], axis=1); L = np.linalg.norm(X[:, E[:, 0]] - X[:, E[:, 1]], axis=2); g = (L - 2.2 * l0).max(0)
        for e in np.where(g > 0.018 * H)[0]: a, b = E[e]; f = int((L[:, e]).argmax()); spikes.append((g[e] / H, P[a], P[b], M[a], tag[f], sorted({N[jj[j]]['name'] for j in J[a][W[a] > .05]}), sorted({N[jj[j]]['name'] for j in J[b][W[b] > .05]}), L[f, e] / max(l0[e], 1e-6)))
    print(f'== {os.path.basename(path)}  height {H:.2f}  frames {F}  tears {len(tears)}  spikes {len(spikes)}')
    def far(sel, lst, k):
        return all(np.linalg.norm(x[k] - y[k]) > 0.05 * H for y in sel)
    for name, lst in (('tear', tears), ('spike', spikes)):
        sel = []
        for x in sorted(lst, key=lambda x: -x[0]):
            if len(sel) < TOP and all(np.linalg.norm(x[1] - y[1]) > 0.05 * H for y in sel): sel.append(x)
        for x in sel:
            if name == 'tear': print(f'  tear  {x[0]*100:5.1f}% at {np.round(x[1],3)} {x[2]}/{x[3]} in {x[4]}  {x[5]} | {x[6]}')
            else: print(f'  spike {x[0]*100:5.1f}% x{x[7]:.1f} at {np.round(x[1],3)} -> {np.round(x[2],3)} {x[3]} in {x[4]}  {x[5]} | {x[6]}')


for p in args: check(p)
