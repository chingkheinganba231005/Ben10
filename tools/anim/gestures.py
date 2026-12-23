#!/usr/bin/env python3
"""Find single gestures inside long motion-capture takes: the stretches where a hand leaves its rest beside the thigh
(or in the lap) and comes back.

  python3 tools/anim/gestures.py <clip name or prefix> […]      prints start/end seconds and what the hands do

Clips store world rotation deltas from the T-pose, so a limb's direction is delta * its T-pose axis.
"""
import json, sys, os
import numpy as np

BASE = os.path.join(os.path.dirname(__file__), '../../public/assets/anim/')
CAT = json.load(open(BASE + 'banks.json')); FPS = CAT['fps']


def load(name):
    for bn, b in CAT['banks'].items():
        for n, c in b['clips'].items():
            if n == name or n.startswith(name):
                raw = open(BASE + bn + '.bin', 'rb'); nb = len(b['bones'])
                raw.seek(c['q']); q = np.frombuffer(raw.read(c['frames'] * nb * 8), np.int16).reshape(c['frames'], nb, 4) / 32767.0
                raw.seek(c['h']); h = np.frombuffer(raw.read(c['frames'] * 6), np.int16).reshape(c['frames'], 3)
                return n, c, {x: q[:, i] for i, x in enumerate(b['bones'])}, h
    raise SystemExit('no clip ' + name)


def rot(q, v):
    q = q / np.linalg.norm(q, axis=1, keepdims=True); u = q[:, :3]; w = q[:, 3:4]; v = np.broadcast_to(np.asarray(v, float), u.shape)
    t = 2 * np.cross(u, v); return v + w * t + np.cross(u, t)


def inv(q): return q * np.array([-1, -1, -1, 1.0])


def hands(Q):
    """Wrist positions in the chest's own frame, in arm lengths, from the shoulder."""
    ch = Q.get('upperChest', Q.get('chest', Q['spine'])); out = {}
    for s, x in (('left', 1), ('right', -1)):
        p = rot(Q[s + 'UpperArm'], (x, 0, 0)) * 0.53 + rot(Q[s + 'LowerArm'], (x, 0, 0)) * 0.47; out[s] = rot(inv(ch), p)
    return out


def smooth(a, n):
    k = np.hanning(n + 2)[1:-1]; k /= k.sum(); pad = n // 2; b = np.pad(a, [(pad, pad)] + [(0, 0)] * (a.ndim - 1), 'edge')
    return np.stack([np.convolve(b[:, i], k, 'valid') for i in range(a.shape[1])], 1) if a.ndim > 1 else np.convolve(b, k, 'valid')


def segments(name, up=0.3, gap=0.25, least=0.7, most=6.0):
    n, c, Q, h = load(name); H = hands(Q); T = len(h); act = np.zeros(T, bool); lift = {}
    for s in H:
        p = smooth(H[s], 5); v = np.linalg.norm(np.gradient(p, axis=0), axis=1) * FPS
        lift[s] = 1 + p[:, 1]                       # 0: hanging straight down, 1: hand at shoulder height
        act |= (lift[s] > up) | (v > 0.55)
    # close small gaps, then read off the stretches
    g = int(gap * FPS); i = 0; out = []
    idx = np.flatnonzero(act)
    if len(idx) == 0: return n, c, []
    runs = np.split(idx, np.flatnonzero(np.diff(idx) > g) + 1)
    for r in runs:
        a, b = max(0, r[0] - 5), min(T - 1, r[-1] + 6); d = (b - a) / FPS
        if d < least: continue
        L, R = lift['left'][a:b].max(), lift['right'][a:b].max(); fl = H['left'][a:b, 2].max(); fr = H['right'][a:b, 2].max()
        sp = max(np.linalg.norm(np.gradient(H[s][a:b], axis=0), axis=1).max() * FPS for s in H)
        out.append((a / FPS, b / FPS, L, R, fl, fr, sp))
    return n, c, out


if __name__ == '__main__':
    for a in sys.argv[1:]:
        n, c, seg = segments(a); print(f'== {n} {c["dur"]:.1f}s, {len(seg)} gestures')
        for s in seg: print('   %5.2f-%5.2f (%.1fs)  lift L %.2f R %.2f  forward L %.2f R %.2f  speed %.1f' % (s[0], s[1], s[1] - s[0], *s[2:]))
