"""Swimming for everybody in the city: breaststroke and treading water.

The arms come from motion capture (CMU 79_03, an actor miming breaststroke on dry land); the legs and the lie of the body
in the water are worked out here. make(get) -> { 'swim': (q, h), 'tread': (q, h) } at 30 fps; q: world rotations relative
to the T-pose for the 22 bones, h: hips offset in hip heights * 8192. Used by tools/city/people/anims.py (the crowd) and,
run on its own, to write the small bank the player uses: python3 -I tools/anim/swim.py
"""
import json, os, sys
import numpy as np

UP = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 14, 15, 16, 17]; ARMS = [6, 7, 8, 9, 14, 15, 16, 17]


def norm(q): return q / np.linalg.norm(q, axis=-1, keepdims=True)
def mul(a, b):
    ax, ay, az, aw = np.moveaxis(a, -1, 0); bx, by, bz, bw = np.moveaxis(b, -1, 0)
    return np.stack([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz], -1)
def about(ax, deg):
    a = np.radians(np.asarray(deg, float)) / 2; return np.stack([np.sin(a) * ax[0], np.sin(a) * ax[1], np.sin(a) * ax[2], np.cos(a)], -1)
X = lambda d: about((1, 0, 0), d)
Z = lambda d: about((0, 0, 1), d)
def ease(u): u = np.clip(u, 0, 1); return u * u * (3 - 2 * u)
def slerp(a, b, t):
    d = (a * b).sum(-1, keepdims=True); b = np.where(d < 0, -b, b); return norm(a * (1 - t) + b * t)


def cycle(get, src='CMU_79_03_swimming', t0=4.2, t1=6.6):
    """One clean stroke, its end blended into its beginning."""
    q, _, _ = get(src, t0, t1); q = norm(q.astype(float)); n = len(q)
    for i in range(1, n): q[i] = np.where((q[i] * q[i - 1]).sum(-1, keepdims=True) < 0, -q[i], q[i])
    best = min(((np.abs(1 - np.abs((q[a][ARMS] * q[b][ARMS]).sum(-1))).sum() + np.abs(1 - np.abs((q[a + 1][ARMS] * q[b + 1][ARMS]).sum(-1))).sum(), a, b) for a in range(0, 8) for b in range(a + 56, min(n - 1, a + 72))), key=lambda v: v[0])
    _, a, b = best; c = q[a:b + 1].copy(); m = len(c) - 1
    for i in range(m + 1):  # the small rest of the difference is spread over the last third
        k = ease((i / m - .66) / .34)
        if k > 0: c[i] = slerp(c[i], q[a + i - m] if a + i - m >= 0 else slerp(c[i], c[0], 1), k * (1 if i == m else ease(i / m)))
    c[m] = c[0]; print('stroke: frames', a, b, 'seconds', round(m / 30, 2)); return c


def legs(q, i, side, pitch, flex, out, knee, foot):
    t = mul(X(pitch), mul(Z(side * out), X(-flex))); s = mul(t, X(knee)); f = mul(s, X(foot)); b = (10, 11, 12, 13) if side > 0 else (18, 19, 20, 21)
    q[i, b[0]] = t; q[i, b[1]] = s; q[i, b[2]] = f; q[i, b[3]] = f


def make(get):
    C = cycle(get); m = len(C) - 1; up = C[:, 0].mean(0); up /= np.linalg.norm(up); out = {}
    # ---- breaststroke: the body lies at a slant, the face forward and out of the water
    q = np.zeros_like(C); h = np.zeros((m + 1, 3))
    for i in range(m + 1):
        u = (i % m) / m; pull = np.exp(-((((u - .78 + .5) % 1) - .5) / .13) ** 2); P = 47 - 13 * pull
        for b in UP: q[i, b] = C[i, b]
        spine = {0: P, 1: P - 1, 2: P - 5, 3: P - 10, 4: P - 26 + 3 * pull, 5: P - 41 + 5 * pull}
        for b, d in spine.items(): q[i, b] = mul(X(d), slerp(C[i, b], np.array([0, 0, 0, 1.]), .75))
        for b in ARMS: q[i, b] = mul(X((P - 10) * .62), C[i, b])
        b_ = ease((u - .60) / .34) if u > .5 else 1 - ease((u - .02) / .22); kick = np.exp(-((u - .13) / .07) ** 2)
        for s in (1, -1): legs(q, i, s, P + 6, 4 + 58 * b_, 5 + 24 * b_ + 13 * kick, 10 + 98 * b_, 46 - 62 * b_)
        h[i] = (0, .165 + .035 * pull - .02 * np.exp(-((u - .35) / .16) ** 2), 0)
    out['swim'] = (norm(q), h * 8192)
    # ---- treading water: upright, the hands sculling in front, the legs going round one after the other
    mean = C[0].copy(); T = 2 * m; q = np.zeros((T + 1, 22, 4)); h = np.zeros((T + 1, 3))
    for i in range(T + 1):
        w = 2 * np.pi * i / T; P = 9 + 1.5 * np.sin(w)
        for b in UP: q[i, b] = C[0, b]
        for b, d in {0: P, 1: P, 2: P - 2, 3: P - 4, 4: P - 5, 5: P - 11}.items(): q[i, b] = mul(X(d), slerp(C[i % m, b], np.array([0, 0, 0, 1.]), .85))
        u = (.80 + .115 * np.sin(2 * w)) * m; j = int(u); s_ = u - j  # hands out and in with bent elbows: the last part of the stroke, to and fro
        for b in ARMS: q[i, b] = mul(X(P * .4 + 4), slerp(C[j % m, b], C[(j + 1) % m, b], s_))
        for s in (1, -1):
            e = .5 + .5 * np.sin(2 * w + (0 if s > 0 else np.pi)); f = .5 + .5 * np.cos(2 * w + (0 if s > 0 else np.pi)); legs(q, i, s, P, 26 + 20 * e, 14 + 9 * f, 40 + 44 * e, 26 - 14 * e)
        h[i] = (.012 * np.sin(w), .02 * np.sin(2 * w), 0)
    out['tread'] = (norm(q), h * 8192); return out


if __name__ == '__main__':
    A = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/assets/anim/'); J = json.load(open(A + 'banks.json')); B = J['banks']['cmu_traversal']; raw = open(A + B.get('file', 'cmu_traversal.bin'), 'rb').read()
    def get(n, t0=0, t1=None):
        c = B['clips'][n]; nb = len(B['bones']); q = np.frombuffer(raw, '<i2', c['frames'] * nb * 4, c['q']).reshape(c['frames'], nb, 4); h = np.frombuffer(raw, '<i2', c['frames'] * 3, c['h']).reshape(c['frames'], 3); a = int(t0 * 30); b = c['frames'] if t1 is None else min(c['frames'], int(t1 * 30) + 1); return q[a:b], h[a:b], c
    clips = {}; out = b''
    for n, (q, h) in make(get).items():
        k = {'swim': 'Swim_Loop', 'tread': 'Tread_Loop'}[n]; clips[k] = dict(frames=len(q), dur=round((len(q) - 1) / 30, 4), speed=0, q=len(out)); out += np.round(q * 32767).astype('<i2').tobytes(); clips[k]['h'] = len(out); out += np.round(h).astype('<i2').tobytes(); out += b'\0' * (-len(out) % 4)
    print({k: v for k, v in B.items() if k != 'clips'}); print(next(iter(B['clips'].items())))
    if '--write' in sys.argv:
        J['banks']['swim'] = {**{k: v for k, v in B.items() if k not in ('clips', 'file', 'bytes', 'size')}, **({'file': 'swim.bin'} if 'file' in B else {}), 'clips': clips}; open(A + 'swim.bin', 'wb').write(out); json.dump(J, open(A + 'banks.json', 'w'), separators=(',', ':')); print('bank swim', len(out) // 1024, 'KB')
