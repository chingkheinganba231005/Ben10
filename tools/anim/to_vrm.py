"""Retarget a Motion (tools/anim/mocap.py) to the game's VRM humanoid clip format.

The game stores, per frame and humanoid bone, the WORLD rotation delta from the VRM T-pose (D, VRM1 frame: +Y up,
+Z forward, +X = character's left) and the hips offset as a fraction of hip height (see src/characters/anim.js).

The source skeleton's own T-pose is solved automatically: find the frame where the actor stands most neutrally
(legs and spine vertical, arms hanging), turn it to face +Z, then swing every bone by the shortest arc onto the
T-pose direction of the same bone in Ben's model. The shortest arc keeps each bone's real twist (knees forward,
palms in -> palms down once the arm is raised), so no per-skeleton hand tuning is needed.
"""
import json, os
import numpy as np
from mocap import qmul, qinv, qrot, qnorm, qfrom_to, qyaw, GLB

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))

BONES = json.load(open(os.path.join(ROOT, 'public/assets/anim/ual.json')))['bones']
PARENT = {'hips': None, 'spine': 'hips', 'chest': 'spine', 'upperChest': 'chest', 'neck': 'upperChest', 'head': 'neck'}
for s in ('left', 'right'):
    PARENT.update({s + 'UpperLeg': 'hips', s + 'LowerLeg': s + 'UpperLeg', s + 'Foot': s + 'LowerLeg', s + 'Toes': s + 'Foot',
                   s + 'Shoulder': 'upperChest', s + 'UpperArm': s + 'Shoulder', s + 'LowerArm': s + 'UpperArm', s + 'Hand': s + 'LowerArm',
                   s + 'ThumbMetacarpal': s + 'Hand', s + 'ThumbProximal': s + 'ThumbMetacarpal', s + 'ThumbDistal': s + 'ThumbProximal'})
    for f in ('Index', 'Middle', 'Ring', 'Little'):
        PARENT.update({s + f + 'Proximal': s + 'Hand', s + f + 'Intermediate': s + f + 'Proximal', s + f + 'Distal': s + f + 'Intermediate'})
FINGER = lambda b: any(k in b for k in ('Thumb', 'Index', 'Middle', 'Ring', 'Little'))


# ------------------------------------------------------------------------------------------ target T-pose (Ben's VRM)
def _vrm_rest(path):
    g = GLB(path)
    T, R, S = g.rest()
    WP, _ = g.world(T[None], R[None], S)
    hb = g.j['extensions']['VRMC_vrm']['humanoid']['humanBones']
    return {b: WP[0, v['node']] for b, v in hb.items()}


REST = _vrm_rest(os.path.join(ROOT, 'public/assets/characters/ben_tennyson.vrm'))
CHILD = {'hips': 'spine', 'spine': 'chest', 'chest': 'upperChest', 'upperChest': 'neck', 'neck': 'head'}
for s in ('left', 'right'):
    CHILD.update({s + 'Shoulder': s + 'UpperArm', s + 'UpperArm': s + 'LowerArm', s + 'LowerArm': s + 'Hand', s + 'Hand': s + 'MiddleProximal',
                  s + 'UpperLeg': s + 'LowerLeg', s + 'LowerLeg': s + 'Foot', s + 'Foot': s + 'Toes'})
CANON = {b: (REST[c] - REST[b]) / np.linalg.norm(REST[c] - REST[b]) for b, c in CHILD.items()}
CANON['head'] = np.array([0, 1.0, 0]); CANON['leftToes'] = CANON['rightToes'] = np.array([0, 0, 1.0])
BEN_HIP = REST['hips'][1]
ANKLE_FRAC = REST['leftFoot'][1] / BEN_HIP          # ankle height / hip height (~0.14)
LEG_FRAC = (REST['hips'][1] - REST['leftFoot'][1]) / BEN_HIP


# ---------------------------------------------------------- relaxed fingers (from the Quaternius idle, for sources without hands)
def _relaxed_fingers():
    h = json.load(open(os.path.join(ROOT, 'public/assets/anim/ual.json')))
    buf = open(os.path.join(ROOT, 'public/assets/anim/ual.bin'), 'rb').read()
    c = h['clips']['Idle_Loop']; nb = len(h['bones'])
    q = np.frombuffer(buf, '<i2', nb * 4, c['q']).reshape(nb, 4) / 32767.0
    q = qnorm(q); D = {b: q[i] for i, b in enumerate(h['bones'])}
    return {b: qmul(qinv(D[PARENT[b]]), D[b]) for b in h['bones'] if FINGER(b)}


RELAXED = _relaxed_fingers()


# ----------------------------------------------------------------------------------------------- source skeleton maps
def _side(m, L, R):
    out = {}
    for s, x in (('left', L), ('right', R)):
        for k, v in m.items():
            out[s + k] = tuple(None if e is None else ([t.format(x) for t in e] if isinstance(e, list) else e.format(x)) for e in v)
    return out


# vrm bone: (joint whose rotation drives it, direction from, direction to)   to=None -> no direction, follows its parent
BANDAI = {'hips': ('Hips', 'Hips', 'Spine'), 'spine': ('Spine', 'Spine', 'Chest'), 'chest': ('Chest', 'Chest', 'Neck'),
          'neck': ('Neck', 'Neck', 'Head'), 'head': ('Head', None, None)}
BANDAI.update(_side({'Shoulder': ('Shoulder_{}', 'Shoulder_{}', 'UpperArm_{}'), 'UpperArm': ('UpperArm_{}', 'UpperArm_{}', 'LowerArm_{}'),
                     'LowerArm': ('LowerArm_{}', 'LowerArm_{}', 'Hand_{}'), 'Hand': ('Hand_{}', None, None),
                     'UpperLeg': ('UpperLeg_{}', 'UpperLeg_{}', 'LowerLeg_{}'), 'LowerLeg': ('LowerLeg_{}', 'LowerLeg_{}', 'Foot_{}'),
                     'Foot': ('Foot_{}', 'Foot_{}', 'Toes_{}'), 'Toes': ('Toes_{}', None, None)}, 'L', 'R'))
BANDAI_LANDMARKS = {'hips': 'Hips', 'legL': 'UpperLeg_L', 'legR': 'UpperLeg_R', 'armL': 'UpperArm_L', 'armR': 'UpperArm_R',
                    'ankleL': 'Foot_L', 'ankleR': 'Foot_R', 'handL': 'Hand_L', 'handR': 'Hand_R', 'head': 'Head'}

# CMU's pelvis direction: hip joints to the base of the neck (the root sits behind the hip joints, so femurs -> root
# tilts the pelvis back about 20 degrees in every clip)
CMU = {'hips': ('root', ['lfemur', 'rfemur'], 'lowerneck'), 'spine': ('lowerback', 'lowerback', 'lowerback_end'),
       'chest': ('upperback', 'upperback', 'upperback_end'), 'upperChest': ('thorax', 'thorax', 'thorax_end'),
       'neck': ('lowerneck', 'lowerneck', 'upperneck_end'), 'head': ('head', 'head', 'head_end')}
CMU.update(_side({'Shoulder': ('{}clavicle', '{}clavicle', '{}clavicle_end'), 'UpperArm': ('{}humerus', '{}humerus', '{}humerus_end'),
                  'LowerArm': ('{}radius', '{}radius', '{}radius_end'), 'Hand': ('{}hand', '{}hand', '{}hand_end'),
                  'UpperLeg': ('{}femur', '{}femur', '{}femur_end'), 'LowerLeg': ('{}tibia', '{}tibia', '{}tibia_end'),
                  'Foot': ('{}foot', '{}foot', '{}foot_end'), 'Toes': ('{}toes', '{}toes', '{}toes_end')}, 'l', 'r'))
CMU_LANDMARKS = {'hips': 'root', 'legL': 'lfemur', 'legR': 'rfemur', 'armL': 'lhumerus', 'armR': 'rhumerus',
                 'ankleL': 'lfoot', 'ankleR': 'rfoot', 'handL': 'lhand', 'handR': 'rhand', 'head': 'head'}



# ------------------------------------------------------------------------------------------------------------ helpers
def facing(m, lm, frames):
    """Yaw (radians) of the body's forward direction (+Z after correction) at the given frames."""
    L = (m.pos(lm['legL'], frames) - m.pos(lm['legR'], frames)) + (m.pos(lm['armL'], frames) - m.pos(lm['armR'], frames))
    fwd = np.stack([-L[..., 2], np.zeros_like(L[..., 0]), L[..., 0]], -1)
    return np.arctan2(fwd[..., 0], fwd[..., 2])


def _unit(v): return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def neutral_cost(m, mp, lm, frames):
    """How far each frame is from standing still with arms hanging (sum of bone angles, radians)."""
    up = np.array([0, 1.0, 0]); c = 0
    def seg(b):
        rot, a, z = mp[b]
        return _unit(m.pos(z, frames) - m.pos(a, frames))
    for b in ('hips', 'spine', 'chest', 'neck'):
        if b in mp and mp[b][2]: c = c + np.arccos(np.clip(seg(b) @ up, -1, 1))
    for b in ('leftUpperLeg', 'rightUpperLeg', 'leftLowerLeg', 'rightLowerLeg'):
        c = c + 1.5 * np.arccos(np.clip(-seg(b) @ up, -1, 1))
    ang = lambda a, b: np.arccos(np.clip(np.sum(a * b, -1), -1, 1))
    across = _unit(m.pos(lm['armL'], frames) - m.pos(lm['armR'], frames))
    for s, out in (('left', across), ('right', -across)):
        u, l = seg(s + 'UpperArm'), seg(s + 'LowerArm')
        # arms hanging or held out in a T: both make the shortest-arc swing keep the arm's true twist;
        # a bent elbow (e.g. a boxing guard) would not, so it costs the most
        hang = ang(u, -up) + ang(l, -up)
        tee = ang(u, out) + ang(l, out)
        c = c + 0.7 * np.minimum(hang, tee) + 2.0 * ang(u, l)
    return c


class Skeleton:
    """The solved T-pose of one source skeleton (one BVH rig / one CMU subject)."""

    def __init__(self, mp, lm, ref_motions, label=''):
        self.mp, self.lm, self.label = mp, lm, label
        best = (1e9, None, 0)
        for m in ref_motions:
            fr = np.arange(0, m.F, max(1, m.F // 200))
            cst = neutral_cost(m, mp, lm, fr)
            k = int(np.argmin(cst))
            if cst[k] < best[0]: best = (float(cst[k]), m, int(fr[k]))
        self.cost, m, f = best
        self.ref = (m.meta.get('path'), f)
        ry = qyaw(-facing(m, lm, np.array([f]))[0])
        Gy = qmul(ry[None], m.G[f])
        S, self.WT = {}, {}
        for b in BONES:
            if b not in mp or FINGER(b): continue
            rot, a, z = mp[b]
            if z is not None:
                d = qrot(ry[None], (m.pos(z, f) - m.pos(a, f))[None])[0]
                S[b] = qfrom_to(d[None], CANON[b][None])[0]
            else:
                p = PARENT[b]
                while p not in S: p = PARENT[p]
                S[b] = S[p]
            self.WT[b] = qmul(S[b][None], Gy[m.idx[rot]][None])[0]
        # hip height: hips-to-ankle drop when standing straight, scaled by the target's proportions
        drop = m.pos(lm['hips'], f)[1] - 0.5 * (m.pos(lm['ankleL'], f)[1] + m.pos(lm['ankleR'], f)[1])
        self.hipH = drop / LEG_FRAC
        self.ankleH = ANKLE_FRAC * self.hipH


# Natural upright posture (sagittal pitch in degrees, + forward), measured on the Bandai Namco and Quaternius clips:
# pelvis tilt, then each spine link relative to the one below it
POSTURE = {'hips': -5.0, 'spine': 8.0, 'chest': 4.0, 'upperChest': 0.0, 'neck': -5.0, 'head': -6.0}
X_AXIS = np.array([1.0, 0, 0])


def _pitch(Q, b):
    """Forward lean (degrees) of bone b: the pelvis against the vertical, a spine bone against its parent."""
    D = Q[:, BONES.index(b)]
    if PARENT[b] is None:
        up, f = qrot(D, np.array([0, 1.0, 0])), qrot(D, np.array([0, 0, 1.0]))
        f[:, 1] = 0; f = _unit(f)
        return np.degrees(np.arctan2(np.sum(up * f, -1), up[:, 1]))
    v = qrot(qmul(qinv(Q[:, BONES.index(PARENT[b])]), D), np.array([0, 1.0, 0]))
    return np.degrees(np.arctan2(v[:, 2], v[:, 1]))


def calibrate_posture(sk, motions, target=POSTURE):
    """Re-level the spine from the performer's typical upright frames instead of the single neutral frame.

    The neutral frame is often a T-pose stance with the chest pushed out; taken as straight, every other frame then
    shows the pelvis tipped back and the belly caved in. For each spine bone in turn, the median forward lean over
    upright frames (torso within 25 degrees of vertical) is moved onto the natural posture above."""
    for b in ('hips', 'spine', 'chest', 'upperChest', 'neck', 'head'):
        if b not in sk.WT: continue
        vals = []
        for m in motions:
            Q = retarget(m, sk)[0]
            up = qrot(Q[:, BONES.index('upperChest')], np.array([0, 1.0, 0]))
            ok = up[:, 1] > np.cos(np.radians(25))
            if ok.sum() > 5: vals.append(_pitch(Q, b)[ok])
        if not vals: continue
        d = np.radians(float(np.median(np.concatenate(vals))) - target[b])
        sk.WT[b] = qmul(np.concatenate([np.sin(d / 2) * X_AXIS, [np.cos(d / 2)]]), sk.WT[b])


def retarget(m, sk, face_frames=None):
    """Returns D [F, nb, 4] (world deltas from the VRM T-pose), h [F,3] (hips offset / hip height), the yaw correction."""
    mp, lm = sk.mp, sk.lm
    F = m.F
    ff = face_frames if face_frames is not None else np.arange(min(F, 6))
    yaw = facing(m, lm, ff)
    yaw = np.arctan2(np.mean(np.sin(yaw)), np.mean(np.cos(yaw)))
    ry = qyaw(-yaw)
    Gy = qmul(ry[None, None], m.G)
    D = {}
    for b in BONES:  # BONES is parents-first
        if b in sk.WT:
            D[b] = qnorm(qmul(Gy[:, m.idx[mp[b][0]]], qinv(sk.WT[b])[None]))
        elif FINGER(b):
            D[b] = qnorm(qmul(D[PARENT[b]], RELAXED[b][None]))
        else:
            D[b] = D[PARENT[b]]
    Q = np.stack([D[b] for b in BONES], 1)
    for k in range(1, F):  # hemisphere continuity per bone
        flip = np.sum(Q[k] * Q[k - 1], -1) < 0
        Q[k, flip] *= -1
    hips = m.pos(lm['hips'])
    rel = hips - hips[0] * np.array([1, 0, 1])
    rel = qrot(np.repeat(ry[None], F, 0), rel)
    # floor: where the ankles sit while standing (frames with the hips high above them); else the lowest ankle
    ank = np.minimum(m.pos(lm['ankleL'])[:, 1], m.pos(lm['ankleR'])[:, 1])
    standing = (hips[:, 1] - ank) > 0.8 * LEG_FRAC * sk.hipH
    floor = (np.median(ank[standing]) if standing.sum() > 3 else ank.min() + 0.06 * sk.hipH) - sk.ankleH
    h = np.stack([rel[:, 0], rel[:, 1] - floor - sk.hipH, rel[:, 2]], -1) / sk.hipH
    return Q, h, ry


def fk_points(Q):
    """Joint positions of Ben's T-pose skeleton driven by D (for checks/plots): {bone: [F,3]}."""
    P = {}
    for i, b in enumerate(BONES):
        p = PARENT[b]
        if p is None: P[b] = np.repeat(REST[b][None], Q.shape[0], 0); continue
        j = BONES.index(p)
        P[b] = P[p] + qrot(Q[:, j], np.repeat((REST[b] - REST[p])[None], Q.shape[0], 0))
    return P
