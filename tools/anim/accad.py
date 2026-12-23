"""Open Motion Project by ACCAD / The Ohio State University (CC BY 3.0) -> the game's motion format.

    https://accad.osu.edu/research/motion-lab/mocap-system-and-data   (Male1_bvh.zip, Male2_bvh.zip, Female1_bvh.zip)

Three performers, each with standing, walking, running, every start / stop / turn between them, jumps, floor work;
Male2 also has a full set of strikes, blocks, dodges and kicks. Clip names: AM1_…, AM2_…, AF1_….
"""
import glob, os, re, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mocap import load_bvh
from to_vrm import Skeleton, calibrate_posture, _side

MAP = {'hips': ('Hips', ['LeftUpLeg', 'RightUpLeg'], 'Spine'), 'spine': ('ToSpine', 'ToSpine', 'Spine'), 'chest': ('Spine', 'Spine', 'Spine1'),
       'upperChest': ('Spine1', 'Spine1', 'Neck'), 'neck': ('Neck', 'Neck', 'Head'), 'head': ('Head', None, None)}
MAP.update(_side({'Shoulder': ('{}Shoulder', '{}Shoulder', '{}Arm'), 'UpperArm': ('{}Arm', '{}Arm', '{}ForeArm'), 'LowerArm': ('{}ForeArm', '{}ForeArm', '{}Hand'),
                  'Hand': ('{}Hand', '{}Hand', '{}Hand_end'), 'UpperLeg': ('{}UpLeg', '{}UpLeg', '{}Leg'), 'LowerLeg': ('{}Leg', '{}Leg', '{}Foot'),
                  'Foot': ('{}Foot', '{}Foot', '{}ToeBase'), 'Toes': ('{}ToeBase', None, None)}, 'Left', 'Right'))
LM = {'hips': 'Hips', 'legL': 'LeftUpLeg', 'legR': 'RightUpLeg', 'armL': 'LeftArm', 'armR': 'RightArm', 'ankleL': 'LeftFoot', 'ankleR': 'RightFoot',
      'handL': 'LeftHand', 'handR': 'RightHand', 'head': 'Head'}
PERF = {'Male1': 'AM1', 'Male2': 'AM2', 'Female1': 'AF1'}


def takes(folder, who):
    """{clean name: path}"""
    out = {}
    for f in sorted(glob.glob(os.path.join(folder, who, '*.bvh'))):
        n = re.sub(r'^[A-Za-z0-9]+_[A-Z]\d+_', '', os.path.basename(f)[:-4]).replace('_Working', '').replace('_Take_001', '').replace('Trun', 'Turn')
        while n in out: n += '_b'  # two different moves share a name (e.g. running and walking side steps)
        out[n] = f
    return out


def load(path, fps=30):
    m = load_bvh(path); m.fps = float(round(m.fps))
    if 'ToSpine' not in m.idx:  # three of Male2's takes lack this (motionless) joint: it turns with the hips
        m.idx['ToSpine'] = len(m.names); m.names = m.names + ['ToSpine']; m.parent = list(m.parent) + [m.idx['Hips']]
        m.G = np.concatenate([m.G, m.G[:, [m.idx['Hips']]]], 1); m.P = np.concatenate([m.P, m.P[:, [m.idx['Hips']]]], 1)
    return m.resample(fps)


def _between(a, b):
    """quaternion taking unit vector a to unit vector b"""
    q = np.r_[np.cross(a, b), 1 + a @ b]; return q / np.linalg.norm(q)


def level(Q, sk):
    """Collarbones back to neutral: the suit's shoulder markers put this performer's far too low and forward. The arms
    keep their direction, only the collarbone under them moves."""
    from mocap import qmul, qinv, qrot, qnorm
    from to_vrm import BONES
    u = BONES.index('upperChest'); Q = np.array(Q)
    if getattr(sk, 'clav', None) is None: return Q
    from mocap import qyaw
    f = qrot(Q[:, 0], np.repeat([[0, 0, 1.0]], len(Q), 0)); y = np.arctan2(f[:, 0], f[:, 2]); a = np.radians(sk.pelvis) / 2; rx = np.repeat([[np.sin(a), 0, 0, np.cos(a)]], len(Q), 0)
    Q[:, 0] = qnorm(qmul(qmul(qmul(qyaw(y), rx), qyaw(-y)), Q[:, 0]))  # the pelvis of these suits sits tipped back
    for s in ('left', 'right'): k = BONES.index(s + 'Shoulder'); Q[:, k] = qnorm(qmul(qmul(Q[:, u], np.repeat(sk.clav[s][None], len(Q), 0)), qmul(qinv(Q[:, u]), Q[:, k])))
    return Q


def _collarbones(sk, ms):
    from mocap import qmul, qinv, qrot
    from to_vrm import BONES, retarget
    sk.clav = None; Q = np.concatenate([retarget(m, sk)[0] for m in ms]); u = BONES.index('upperChest'); out = {}
    for s, x in (('left', 1.0), ('right', -1.0)):
        X = np.array([x, 0, 0]); T = np.repeat(X[None], len(Q), 0); iu = qinv(Q[:, u]); arm = qrot(qmul(iu, Q[:, BONES.index(s + 'UpperArm')]), T); c = qrot(qmul(iu, Q[:, BONES.index(s + 'Shoulder')]), T)[arm[:, 1] < -0.8]
        d = np.median(c, 0); out[s] = _between(d / np.linalg.norm(d), X)
    up = qrot(Q[:, 0], np.repeat([[0, 1.0, 0]], len(Q), 0)); f = qrot(Q[:, 0], np.repeat([[0, 0, 1.0]], len(Q), 0)); f[:, 1] = 0; f /= np.linalg.norm(f, axis=1, keepdims=True)
    tilt = np.degrees(np.arctan2((up * f).sum(1), up[:, 1])); sk.pelvis = float(np.clip(1.5 - np.median(tilt), 0, 9)); print('pelvis tilt', round(float(np.median(tilt)), 1), '-> corrected by', round(sk.pelvis, 1))
    sk.clav = out; return sk


def skeleton(folder, who):
    T = takes(folder, who); ref = [load(T[k]) for k in T if k in ('Stand', 'Sway')]; walk = [load(T[k]) for k in T if k in ('Walk', 'Walk1')]
    sk = Skeleton(MAP, LM, ref, who); calibrate_posture(sk, ref + walk); return _collarbones(sk, ref + walk)


if __name__ == '__main__':
    folder = sys.argv[1]
    for who in PERF:
        T = takes(folder, who); sk = skeleton(folder, who); print(who, len(T), 'hip', round(sk.hipH, 1), 'ref', os.path.basename(sk.ref[0]), sk.ref[1], 'cost', round(sk.cost, 2))
        m = load(T.get('Walk') or T.get('Walk1')); L = {}
        for j in ('ToSpine', 'Spine', 'Spine1', 'Neck', 'Head', 'LeftShoulder', 'LeftToeBase', 'LeftHand'):
            from mocap import qmul, qinv
            p = m.parent[m.idx[j]]; q = qmul(qinv(m.G[:, p]), m.G[:, m.idx[j]]); d = np.degrees(2 * np.arccos(np.clip(np.abs(np.sum(q * q[:1], -1)), 0, 1))); L[j] = round(float(d.max()), 1)
        print('  local motion range deg in walk:', L)
        for k in ('LeftFoot', 'LeftToeBase'): print('  ', k, 'height cm p2/p50/p98', np.round(np.percentile(m.pos(k)[:, 1], [2, 50, 98]), 1))
