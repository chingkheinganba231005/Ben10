"""Movement sets for the motion-matching engine (src/characters/motion.js): public/assets/anim/moves_<set>.bin + .json

    python3 tools/anim/build_moves.py <accad folder> [set …]

A set is a handful of continuous takes by one performer (standing, starting, walking, running, turning, stopping), stored
relative to a smoothed path on the ground:
  per frame   22 body bones as world rotations from the T-pose, turned to the path's heading   (int16 x, y, z; w >= 0)
              hips offset from the path point, in hip heights                                  (int16 / 8192)
              step along the path since the previous frame: sideways, forward (hip heights) and turn (radians)
              ground contact of the left and right foot                                        (bits 1, 2)
Steady gaits become seamless loops. Everything is normalised by hip height, so one set drives a body of any size.
"""
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
A = sys.argv[:]; sys.argv = sys.argv[:1]
import build_banks as bb
sys.argv = A
import accad
from mocap import qmul, qinv, qrot, qnorm, qyaw
from to_vrm import BONES, retarget, fk_points, BEN_HIP

FPS = 30
W45 = [f'{g}Turn{s}{a}' for g in ('Walk', 'Run') for s in ('Left', 'Right') for a in (45, 90, 135)]
SETS = {
    'm1': ('Male1', ['StandToWalk', 'WalkToStand', 'StandToRun', 'RunToStand', 'RunToWalk', 'WalkToRun', 'WalkTurnAround', 'WalkTurnChange', 'WalkToTurnLeft90', 'RunTurnAround', 'RunTurnChangeDirection'] + W45, ['Walk', 'Run'], ['Stand', 'Sway']),
    'm2': ('Male2', ['StandToWalk', 'WalkToStand', 'StandToRun', 'RunToStand', 'RunToWalk', 'WalkToRun', 'WalkTurnAround', 'WalkTurnChange', 'RunTurnAround', 'RunChangeDirection'] + W45, ['Walk', 'Run'], ['Stand', 'Sway']),
    'f1': ('Female1', ['StandToWalk', 'WalkToStand', 'WalkToStandT2', 'RunToStand', 'RunToWalk1', 'WalkToRun', 'WalkTurnAround180', 'WalkTurnChangeDirection', 'RunTurnAround', 'RunChangeDirection'] + W45, ['Walk1', 'Run'], ['Stand', 'Sway']),
}


def gauss(x, sigma):
    """gaussian smoothing over time with straight-line extrapolation at the ends"""
    n = int(np.ceil(sigma * 3)); k = np.exp(-0.5 * (np.arange(-n, n + 1) / sigma) ** 2); k /= k.sum()
    x = np.asarray(x, float); one = x.ndim == 1; x = x[:, None] if one else x
    m = min(6, len(x) - 1); a = (x[m] - x[0]) / m; b = (x[-1] - x[-1 - m]) / m
    y = np.concatenate([x[0] + a * np.arange(-n, 0)[:, None], x, x[-1] + b * np.arange(1, n + 1)[:, None]])
    y = np.stack([np.convolve(y[:, i], k, 'valid') for i in range(y.shape[1])], 1); return y[:, 0] if one else y


def heading(Q):
    """body heading: pelvis and chest averaged"""
    f = sum(qrot(Q[:, BONES.index(b)], np.repeat([[0, 0, 1.0]], len(Q), 0)) for b in ('hips', 'upperChest')); return np.unwrap(np.arctan2(f[:, 0], f[:, 2]))


def feet(Q, h):
    """toe joints in the world, in hip heights, of the canonical body"""
    P = fk_points(Q); return [(P[s + 'Toes'] - P['hips']) / BEN_HIP + h + np.array([0, 1.0, 0]) for s in ('left', 'right')], [(P[s + 'Foot'] - P['hips']) / BEN_HIP + h + np.array([0, 1.0, 0]) for s in ('left', 'right')]


def contacts(Q, h, loop=False):
    toe, ank = feet(Q, h); out = np.zeros((len(Q), 2), bool)
    for k in range(2):
        p = toe[k]; v = np.gradient(p, axis=0) * FPS; sp = np.linalg.norm(v[:, [0, 2]], axis=1); lo = np.percentile(p[:, 1], 4)
        on = (p[:, 1] < lo + 0.06) & (sp < 1.15) & (np.abs(v[:, 1]) < 0.9)
        for _ in range(2):  # close one-frame gaps, drop one-frame blips
            pr = np.roll(on, 1) if loop else np.r_[on[:1], on[:-1]]; nx = np.roll(on, -1) if loop else np.r_[on[1:], on[-1:]]
            on = (on & (pr | nx)) | (pr & nx)
        out[:, k] = on
    return out


def path(Q, h, sigma=5.0):
    """split a take into a smoothed ground path (x, z, yaw) and the pose relative to it"""
    yaw = gauss(heading(Q), sigma); xz = gauss(h[:, [0, 2]], sigma); return xz, yaw


def relative(Q, h, xz, yaw):
    r = qyaw(-yaw); Qr = qnorm(qmul(r[:, None], Q)); d = np.stack([h[:, 0] - xz[:, 0], h[:, 1], h[:, 2] - xz[:, 1]], -1); return Qr, qrot(r, d)


def steps(xz, yaw):
    """per-frame step in the previous frame's heading"""
    d = np.diff(xz, axis=0); d = np.concatenate([d[:1], d]); y = np.concatenate([yaw[:1], yaw[:-1]]); c, s = np.cos(y), np.sin(y)
    dy = np.diff(yaw); return np.stack([c * d[:, 0] - s * d[:, 1], s * d[:, 0] + c * d[:, 1], np.concatenate([dy[:1], dy])], -1)


def loop(Q, h, cycles):
    """the stretch of whole gait cycles that closes best, straightened and made seamless; None if there is no clean one"""
    toe, _ = feet(Q, h); yaw = heading(Q); y0 = gauss(yaw, 6); s = (toe[0] - toe[1]); s = s[:, 0] * np.sin(y0) + s[:, 2] * np.cos(y0)
    L = bb.local_pose(Q); V = np.concatenate([np.diff(h, axis=0), np.diff(h, axis=0)[-1:]]); best = None
    pk = [k for k in range(1, len(s) - 1) if s[k] >= s[max(0, k - 4):k + 5].max() and s[k] > np.percentile(s, 65)]; per = np.median(np.diff(pk)) if len(pk) > 1 else None
    if not per: return None
    for i in range(0, len(Q) - int(per * cycles) + 2):
        for j in range(i + int(per * cycles) - 2, min(len(Q) - 1, i + int(per * cycles) + 3)):
            e = bb.pose_dist(L[i:i + 1], L[j:j + 1])[0] * 4 + abs(h[i, 1] - h[j, 1]) * 3 + np.linalg.norm(V[i] - V[j]) * 6
            if best is None or e < best[0]: best = (e, i, j)
    e, i, j = best; n = j - i; Q, h = Q[i:j + 1].copy(), h[i:j + 1].copy(); u = np.linspace(0, 1, n + 1); y = heading(Q); turn = y[-1] - y[0]
    # straighten: take out the slow turn of the path, then face along it
    Q = qmul(qyaw(-turn * u)[:, None], Q); d = np.diff(h, axis=0); r = qyaw(-turn * (u[:-1] + u[1:]) / 2); h = np.concatenate([h[:1], h[:1] + np.cumsum(qrot(r, d), 0)])
    tr = h[-1] - h[0]; a = np.arctan2(tr[0], tr[2]); Q = qmul(qyaw(np.full(n + 1, -a))[:, None], Q); h = qrot(qyaw(np.full(n + 1, -a)), h - h[:1] * [1, 0, 1])
    # close the seam: the leftover difference is spread over the whole loop
    h[:, 1] -= u * (h[-1, 1] - h[0, 1]); r = qmul(qinv(Q[-1]), Q[0]); r[r[:, 3] < 0] *= -1
    for t in range(n + 1): Q[t] = qmul(Q[t], qnorm(np.concatenate([r[:, :3] * u[t], 1 - u[t] + u[t] * r[:, 3:4]], -1)))
    sp = np.hypot(*(h[-1] - h[0])[[0, 2]]) / n; hr = h[:-1].copy(); hr[:, 2] -= hr[:, 2].mean() - np.mean(sp * np.arange(n)) + sp * np.arange(n); hr[:, 0] -= hr[:, 0].mean()
    mean_yaw = np.mean(heading(Q[:-1])); Qr = Q[:-1]
    ct = contacts(np.concatenate([Q[:-1]] * 3), np.concatenate([h[:-1] + [0, 0, 0], h[:-1] + (h[-1] - h[0]) * [1, 0, 1], h[:-1] + 2 * (h[-1] - h[0]) * [1, 0, 1]]))[n:2 * n]
    return dict(Q=Qr, h=hr, st=np.tile([0, sp, 0], (n, 1)), ct=ct, loop=True, err=e, body_yaw=mean_yaw)


def settle(Q, h, roll=5.0, lean=3.0):
    """a sway no bigger than somebody makes while waiting: every joint keeps its rhythm but stays closer to its mean"""
    s = np.sign(np.sum(Q * Q[len(Q) // 2:len(Q) // 2 + 1], -1, keepdims=True)); s[s == 0] = 1; m = qnorm((Q * s).mean(0, keepdims=True)); up = lambda b: qrot(Q[:, bb.BONES.index(b)] if b in bb.BONES else Q[:, 0], np.tile([0., 1, 0], (len(Q), 1)))
    side = lambda v: np.degrees(np.arctan2(v[:, 0], v[:, 1])); a, b = side(up('head')), side(up('upperChest')); k = min(1, roll / max(1e-3, np.abs(a - np.median(a)).max()), lean / max(1e-3, np.abs(b - np.median(b)).max()))
    r = qmul(qinv(m), Q * s); r *= np.where(r[..., 3:] < 0, -1, 1); th = np.arccos(np.clip(r[..., 3:], -1, 1)); sn = np.where(th > 1e-4, np.sin(th * k) / np.maximum(np.sin(th), 1e-6), k)
    hm = h.mean(0, keepdims=True); print(f'   sway kept at {k:.2f}'); return qmul(m, qnorm(np.concatenate([r[..., :3] * sn, np.cos(th * k)], -1))), hm + (h - hm) * k


def build(folder, name):
    who, shots, loops, idles = SETS[name]; T = accad.takes(folder, who); sk = accad.skeleton(folder, who); out = []
    for t in loops:
        Q, h, _ = retarget(accad.load(T[t]), sk); Q = accad.level(Q, sk); ok = False
        for cyc in ((2, 1) if t.startswith('Walk') else (1,)):
            c = loop(Q, h, cyc)
            if c is None or (c['err'] > 1.2 and cyc > 1): continue
            c.update(name=t, tag='loop'); out.append(c); ok = True
        if not ok: print('   no loop in', t)
    for t in shots + idles:
        if t not in T: print('   missing', t); continue
        m = accad.load(T[t]); Q, h, _ = retarget(m, sk); Q = accad.level(Q, sk)
        if t not in idles: Q, h, _ = bb.trim(Q, h, 0.5 if t.startswith('Stand') else 0.25)
        elif t == 'Stand': k = int(len(Q) * 0.78); Q, h = Q[:k], h[:k]  # (the end already walks off)
        xz, yaw = path(Q, h); Qr, hr = relative(Q, h, xz, yaw)
        if t == 'Sway': Qr, hr = settle(Qr, hr); yaw = yaw * 0; xz = xz * 0
        out.append(dict(Q=Qr, h=hr, st=steps(xz, yaw), ct=np.ones_like(contacts(Q, h)) if t in idles else contacts(Q, h), loop=False, name=t, tag='idle' if t in idles else 'move'))
    meta, q, hh, st, ct, off = [], [], [], [], [], 0
    for c in out:
        Q = c['Q'][:, bb.BI]; Q = Q * np.where(Q[..., 3:] < 0, -1, 1); n = len(Q)
        q.append(np.round(Q[..., :3] * 32767).astype('<i2')); hh.append(np.round(np.clip(c['h'], -3.9, 3.9) * 8192).astype('<i2'))
        st.append(np.round(np.clip(c['st'], -.99, .99) * 32767).astype('<i2')); ct.append((c['ct'] * [1, 2]).sum(1).astype('u1')); sp = np.linalg.norm(c['st'][:, :2], axis=1) * FPS
        meta.append({'name': c['name'], 'tag': c['tag'], 'start': off, 'n': n, 'loop': c['loop']}); off += n
        print(f"   {c['name']:26s} {n / FPS:5.2f}s {c['tag']:5s} speed {np.median(sp):.2f} max {sp.max():.2f} contact {c['ct'].mean(0).round(2)}" + (f" seam {c['err']:.2f}" if c['loop'] else ''))
    q, hh, st, ct = (np.concatenate(x) for x in (q, hh, st, ct)); base = os.path.join(bb.OUT, f'moves_{name}')
    blob = q.tobytes() + hh.tobytes() + st.tobytes() + ct.tobytes(); open(base + '.bin', 'wb').write(blob)
    json.dump({'fps': FPS, 'frames': off, 'bones': bb.BODY, 'takes': meta}, open(base + '.json', 'w'), separators=(',', ':')); print(name, off, 'frames', round(off / FPS), 's', round(len(blob) / 1e3), 'KB')


if __name__ == '__main__':
    for s in sys.argv[2:] or SETS: build(sys.argv[1], s)
