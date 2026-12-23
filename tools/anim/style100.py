"""100STYLE (Mason, Starke, Komura 2022, CC BY 4.0) -> the game's motion format.

Loads a take, trims it with the dataset's own cut list, brings it to 30 fps and retargets it to the shared humanoid
(world rotations relative to the T-pose, hips offset as a fraction of hip height). See to_vrm.py for the retarget.
"""
import csv, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mocap import load_bvh, Motion, qmul, qinv, qrot, qnorm, qyaw
from to_vrm import Skeleton, calibrate_posture, retarget, facing, BONES, _side

MAP = {'hips': ('Hips', ['LeftHip', 'RightHip'], 'Chest'), 'spine': ('Chest', 'Chest', 'Chest2'), 'chest': ('Chest2', 'Chest2', 'Chest4'),
       'upperChest': ('Chest4', 'Chest4', 'Neck'), 'neck': ('Neck', 'Neck', 'Head'), 'head': ('Head', None, None)}
MAP.update(_side({'Shoulder': ('{}Collar', '{}Collar', '{}Shoulder'), 'UpperArm': ('{}Shoulder', '{}Shoulder', '{}Elbow'),
                  'LowerArm': ('{}Elbow', '{}Elbow', '{}Wrist'), 'Hand': ('{}Wrist', '{}Wrist', '{}Wrist_end'),
                  'UpperLeg': ('{}Hip', '{}Hip', '{}Knee'), 'LowerLeg': ('{}Knee', '{}Knee', '{}Ankle'),
                  'Foot': ('{}Ankle', '{}Ankle', '{}Toe'), 'Toes': ('{}Toe', None, None)}, 'Left', 'Right'))
LM = {'hips': 'Hips', 'legL': 'LeftHip', 'legR': 'RightHip', 'armL': 'LeftShoulder', 'armR': 'RightShoulder',
      'ankleL': 'LeftAnkle', 'ankleR': 'RightAnkle', 'handL': 'LeftWrist', 'handR': 'RightWrist', 'head': 'Head'}


def cuts(folder):
    out = {}
    for r in csv.DictReader(open(os.path.join(folder, 'Frame_Cuts.csv'))):
        for k in r:
            if k.endswith('_START') and r[k] not in ('N/A', '', None): out[r['STYLE_NAME'], k[:-6]] = (int(r[k]), int(r[k[:-6] + '_STOP']))
    return out


def smooth(x, n):
    """moving average with reflected ends"""
    if n < 2: return x
    k = np.hanning(n + 2)[1:-1]; k /= k.sum(); p = n // 2
    y = np.pad(x, ((p, n - 1 - p),) + ((0, 0),) * (x.ndim - 1), 'edge')
    return np.stack([np.convolve(y[:, i], k, 'valid') for i in range(x.shape[1])], 1) if x.ndim == 2 else np.convolve(y, k, 'valid')


def load(folder, style, take, C, fps=30):
    m = load_bvh(os.path.join(folder, f'{style}_{take}.bvh')); a, b = C.get((style, take), (0, m.F))
    b = min(b, m.F); m = Motion(m.names, m.parent, m.G[a:b], m.P[a:b], round(m.fps), m.meta)
    return m.resample(fps)


def skeleton(folder, style='Neutral', C=None):
    C = C or cuts(folder); ref = [load(folder, 'Neutral', 'ID', C)]
    sk = Skeleton(MAP, LM, ref, 'style100'); calibrate_posture(sk, ref + [load(folder, 'Neutral', 'FW', C)]); return sk


def feet(m, hipH):
    """contact (F,2) from ankle and toe height and speed"""
    out = []
    for s in ('Left', 'Right'):
        a, t = m.pos(s + 'Ankle'), m.pos(s + 'Toe'); fl = np.percentile(np.minimum(a[:, 1], 1e9), 2), np.percentile(t[:, 1], 2)
        v = np.linalg.norm(np.gradient(t, axis=0) * m.fps, axis=1) / hipH; out.append((t[:, 1] - fl[1] < 0.05 * hipH) & (v < 0.55))
    return np.stack(out, 1)


if __name__ == '__main__':
    folder, style = sys.argv[1], sys.argv[2]; C = cuts(folder); sk = skeleton(folder, C=C); print('hip height', round(sk.hipH, 1), 'ref', sk.ref, 'cost', round(sk.cost, 2))
    for take in sys.argv[3].split(','):
        m = load(folder, style, take, C); h = m.pos('Hips'); v = smooth(np.gradient(h[:, [0, 2]], axis=0) * m.fps, 25) / sk.hipH; sp = np.linalg.norm(v, axis=1)
        yaw = np.unwrap(facing(m, LM, slice(None))); w = smooth(np.gradient(yaw) * m.fps, 25)
        ct = feet(m, sk.hipH); sl = []
        for k, s in enumerate(('Left', 'Right')):
            t = m.pos(s + 'Toe'); d = np.linalg.norm(np.diff(t[:, [0, 2]], axis=0), axis=1) * m.fps / sk.hipH; on = ct[1:, k] & ct[:-1, k]; sl.append(d[on].mean() if on.any() else 0)
        print(f"{style}_{take}: {m.F / m.fps:.1f}s speed hh/s p5 {np.percentile(sp, 5):.2f} median {np.median(sp):.2f} p95 {np.percentile(sp, 95):.2f} max {sp.max():.2f} | turn deg/s p50 {np.degrees(np.median(abs(w))):.0f} p95 {np.degrees(np.percentile(abs(w), 95)):.0f} | contact {ct.mean(0).round(2)} slide hh/s {np.round(sl, 3)} | still {np.mean(sp < .15):.2f}")
