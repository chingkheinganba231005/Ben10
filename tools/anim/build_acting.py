#!/usr/bin/env python3
"""Cut chosen stretches of motion-capture takes into one small pack the game loads at start:
public/assets/anim/acting.{bin,json}. The list of cuts is tools/anim/acting_cuts.json:

  { "name": ["source clip", from, to, "tags…", { options }] }      still, drift, loop, hold: [a, b, c, d], touch: true

Every cut is turned to face forward. Gestures ("up": upper body only) lose the performer's slow turning; full-body cuts
keep their weight shifts and small steps but not the drift across the floor. Run: python3 tools/anim/build_acting.py
"""
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gestures import load, rot, smooth, BASE, FPS

HERE = os.path.dirname(os.path.abspath(__file__))
BONES = ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head', 'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand',
         'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes',
         'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes']
PARENT = {'chest': 'spine', 'upperChest': 'chest', 'neck': 'upperChest', 'head': 'neck', 'leftShoulder': 'upperChest', 'rightShoulder': 'upperChest',
          'leftHand': 'leftLowerArm', 'rightHand': 'rightLowerArm', 'leftToes': 'leftFoot', 'rightToes': 'rightFoot', 'spine': 'hips'}


def qmul(a, b):
    ax, ay, az, aw = np.moveaxis(a, -1, 0); bx, by, bz, bw = np.moveaxis(b, -1, 0)
    return np.stack([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz], -1)


def yawq(a): return np.stack([np.zeros_like(a), np.sin(a / 2), np.zeros_like(a), np.cos(a / 2)], -1)


def cut(src, a, b, tags, opt):
    n, c, Q, h = load(src); T = len(h); i0, i1 = max(0, int(round(a * FPS))), min(T, int(round(b * FPS)) + 1)
    full = 'up' not in tags; q = {}
    for x in BONES:
        y = x
        while y not in Q: y = PARENT[y]
        q[x] = Q[y].astype(float)
    fw = rot(q['hips'], (0, 0, 1)); yaw = np.unwrap(np.arctan2(fw[:, 0], fw[:, 2])); H = h / 32767.0 * (c.get('hs') or 1)
    hh = h.astype(float)
    if full:                       # keep the sway, lose the facing and the drift
        w = max(3, int(FPS * opt.get('drift', 3.0))) | 1; seg = yaw[i0:i1]; base = smooth(np.pad(seg, w, 'edge'), w)[w:w + len(seg)] if len(seg) > 3 else seg
        base = np.full(len(seg), np.median(seg)) if opt.get('still') else base
    else: base = smooth(yaw, max(3, int(FPS * 0.9)) | 1)[i0:i1]
    Y = yawq(-base); out = np.zeros((i1 - i0, len(BONES), 4))
    for k, x in enumerate(BONES):
        r = qmul(Y, q[x][i0:i1]); r /= np.linalg.norm(r, axis=1, keepdims=True)
        s = np.sign(np.sum(r[1:] * r[:-1], 1)); s[s == 0] = 1; r[1:] *= np.cumprod(s)[:, None]; out[:, k] = r
    xz = hh[i0:i1][:, [0, 2]]; ca, sa = np.cos(-base), np.sin(-base)
    if full: w = max(3, int(FPS * opt.get('drift', 3.0))) | 1; m = np.stack([smooth(np.pad(xz[:, j], w, 'edge'), w)[w:w + len(xz)] for j in (0, 1)], 1); xz = xz - m
    else: xz = xz * 0
    X = np.stack([xz[:, 0] * ca + xz[:, 1] * sa, hh[i0:i1, 1], -xz[:, 0] * sa + xz[:, 1] * ca], 1)
    return n, c, out, X


UPPER = [b for b in BONES if not b.endswith(('Leg', 'Foot', 'Toes'))]


def slerp(a, b, t):
    d = np.sum(a * b, -1, keepdims=True); b = np.where(d < 0, -b, b); r = a + (b - a) * t; return r / np.linalg.norm(r, axis=-1, keepdims=True)


def held(q, h, win, n=9):
    """The part a pose stays in: the two moments that match best (pose and speed), the end blended into the run-up of the start."""
    a0, a1, b0, b1 = [int(round(x * FPS)) for x in win]; b1 = min(b1, len(q) - 2); best = None; v = np.gradient(q, axis=0)
    for a in range(max(a0, n), a1 + 1):
        for b in range(b0, b1 + 1):
            d = np.minimum(np.sum((q[a] - q[b]) ** 2, -1), np.sum((q[a] + q[b]) ** 2, -1)).sum() + 40 * np.minimum(np.sum((v[a] - v[b]) ** 2, -1), np.sum((v[a] + v[b]) ** 2, -1)).sum() + np.sum(((h[a] - h[b]) / 8192.0) ** 2) * 6
            if best is None or d < best[0]: best = (d, a, b)
    d, a, b = best; q, h = q.copy(), h.copy(); tail = (q[b:b + n + 1].copy(), h[b:b + n + 1].copy())
    for k in range(n + 1): t = k / n; t = t * t * (3 - 2 * t); q[b - n + k] = slerp(q[b - n + k], q[a - n + k], t); h[b - n + k] = h[b - n + k] * (1 - t) + h[a - n + k] * t
    for k in range(1, len(tail[0])): t = 1 - k / n; t = t * t * (3 - 2 * t); q[b + k] = slerp(tail[0][k], q[a + k], t); h[b + k] = tail[1][k] * (1 - t) + h[a + k] * t   # and out again into its own ending
    return q, h, [round(a / FPS, 4), round(b / FPS, 4)], d


# where a grown-up's joints sit (metres, T-pose): enough to tell where the performer's hands rest
OFF = {'spine': ('hips', (0, .10, 0)), 'chest': ('spine', (0, .13, 0)), 'upperChest': ('chest', (0, .13, 0)),
       'leftShoulder': ('upperChest', (.03, .11, 0)), 'leftUpperArm': ('leftShoulder', (.145, 0, 0)), 'leftLowerArm': ('leftUpperArm', (.28, 0, 0)), 'leftHand': ('leftLowerArm', (.255, 0, 0)), 'leftPalm': ('leftHand', (.08, 0, 0)),
       'leftUpperLeg': ('hips', (.095, -.04, 0)), 'leftLowerLeg': ('leftUpperLeg', (0, -.43, 0))}
OFF.update({k.replace('left', 'right'): (p.replace('left', 'right'), (-o[0], o[1], o[2])) for k, (p, o) in list(OFF.items()) if k.startswith('left')})


def touches(q):
    """When a hand rests on the hip or on a knee: { side: [[from, to, 'hip' | 'knee'], …] } in seconds."""
    ix = {b: i for i, b in enumerate(BONES)}; T = len(q); P = {'hips': np.zeros((T, 3))}
    for k, (pa, o) in OFF.items(): P[k] = P[pa] + rot(q[:, ix[pa]], o)
    out = {}
    for side, sg in (('left', 1), ('right', -1)):
        palm = smooth(P[side + 'Palm'], 5); hq = q[:, ix['hips']]; L = rot(hq * np.array([-1, -1, -1, 1.0]), palm); v = np.linalg.norm(np.gradient(L, axis=0), axis=1) * FPS
        up, lo = rot(q[:, ix[side + 'UpperArm']], (sg, 0, 0)), rot(q[:, ix[side + 'LowerArm']], (sg, 0, 0)); bend = np.degrees(np.arccos(np.clip(np.sum(up * lo, 1), -1, 1)))
        hip = (L[:, 0] * sg > .06) & (L[:, 0] * sg < .34) & (L[:, 1] > -.06) & (L[:, 1] < .3) & (np.abs(L[:, 2]) < .24) & (bend > 48) & (v < .4)
        kn = np.min([np.linalg.norm(palm - P[s + 'LowerLeg'], axis=1) for s in ('left', 'right')], axis=0); low = P[side + 'UpperArm'][:, 1] < .42
        res = []
        for what, m in (('hip', hip), ('knee', (kn < .2) & low & (v < .5))):
            i = np.flatnonzero(m)
            if len(i) == 0: continue
            for r in np.split(i, np.flatnonzero(np.diff(i) > 6) + 1):
                if len(r) >= 14: res.append([round(r[0] / FPS, 3), round(r[-1] / FPS, 3), what])
        if res: out[side] = res
    return out


def main():
    cuts = json.load(open(HERE + '/acting_cuts.json')); blob = bytearray(); banks = {'gestures': {'bones': UPPER, 'clips': {}}, 'acting': {'bones': BONES, 'clips': {}}}
    for name, v in cuts.items():
        if name.startswith('_'): continue
        src, a, b, tags = v[:4]; opt = v[4] if len(v) > 4 else {}; n, c, q, h = cut(src, a, b, tags.split(), opt); up = 'up' in tags.split(); B = banks['gestures' if up else 'acting']
        hold = None
        if opt.get('hold'): q, h, hold, d = held(q, h, opt['hold']); print(f'   {name}: held {hold[0]:.2f}-{hold[1]:.2f} s, mismatch {d:.3f}')
        tc = touches(q) if opt.get('touch') else {}
        if tc: print(f'   {name}: resting hands', {k: ' '.join(f'{a:.1f}-{b:.1f}{w[0]}' for a, b, w in x) for k, x in tc.items()})
        if up: q = q[:, [BONES.index(x) for x in UPPER]]
        e = {'frames': len(h), 'dur': round((len(h) - 1) / FPS, 4), 'q': len(blob), 'speed': 0, 'lfoot': 0, 'loop': bool(opt.get('loop')), 'src': c['src'], 'tags': tags, 'from': n}
        if hold: e['hold'] = hold
        if tc: e['touch'] = tc
        blob += np.round(q * 32767).astype(np.int16).tobytes(); e['h'] = len(blob); blob += np.round(np.clip(h, -32767, 32767)).astype(np.int16).tobytes()
        while len(blob) % 8: blob.append(0)
        B['clips'][name] = e
    open(BASE + 'acting.bin', 'wb').write(bytes(blob)); json.dump({'fps': FPS, 'banks': banks}, open(BASE + 'acting.json', 'w'), separators=(',', ':'))
    print({k: len(b['clips']) for k, b in banks.items()}, round(len(blob) / 1024), 'KB,', round(sum(c['dur'] for b in banks.values() for c in b['clips'].values())), 's')


if __name__ == '__main__': main()
