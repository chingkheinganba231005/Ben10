"""The canonical T-pose of a character, computed from its joints in the modelled (bind) pose.

For every bone: R[b] = the world rotation (VRM space) that takes the bone from the bind pose to the T-pose, and P[b] =
its head position in the T-pose. Rules:
  - spine, neck, head, eyes, jaw, shoulders, feet, toes: kept as modelled (R = identity), so each character keeps its own
    posture and foot set;
  - upper and lower legs: straight down;
  - upper and lower arms: straight out along +X (left) / -X (right), by the shortest swing (no twist, so the elbow is
    never wrung); the upper arm by its own centreline (axes), as its joint sits up in the ball of the shoulder;
  - hand: straight along the arm with the palm down (this is where any forearm roll of the model is taken up; at run
    time a twist helper spreads it along the forearm);
  - fingers: straight, in the plane of the palm, keeping each finger's natural spread; thumb: its metacarpal stays as
    modelled relative to the hand, the other two segments straighten along it.
The animation data stores world rotations relative to this pose, so every character built this way shares it."""
import numpy as np

FINGERS = ('Index', 'Middle', 'Ring', 'Little')


def unit(v): return v / np.linalg.norm(v)


def swing(a, b):
    """rotation matrix taking direction a to direction b by the shortest arc"""
    a, b = unit(a), unit(b); v = np.cross(a, b); c = a @ b
    if c < -0.999999:
        p = unit(np.cross(a, [1, 0, 0] if abs(a[0]) < 0.9 else [0, 1, 0])); return 2 * np.outer(p, p) - np.eye(3)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1 + c)


def frame_align(u0, n0, u1, n1):
    """rotation taking the frame (u0, n0) to (u1, n1) (u exact, n as close as possible)"""
    def basis(u, n):
        u = unit(u); n = unit(n - u * (n @ u)); return np.stack([u, n, np.cross(u, n)], 1)
    return basis(u1, n1) @ basis(u0, n0).T


def parents():
    P = {'spine': 'hips', 'chest': 'spine', 'upperChest': 'chest', 'neck': 'upperChest', 'head': 'neck',
         'leftEye': 'head', 'rightEye': 'head', 'jaw': 'head'}
    for s in ('left', 'right'):
        P.update({s + 'Shoulder': 'upperChest', s + 'UpperArm': s + 'Shoulder', s + 'LowerArm': s + 'UpperArm', s + 'Hand': s + 'LowerArm',
                  s + 'LowerArmTwist': s + 'LowerArm', s + 'UpperLeg': 'hips', s + 'UpperLegHalf': 'hips', s + 'LowerLeg': s + 'UpperLeg', s + 'Foot': s + 'LowerLeg',
                  s + 'Toes': s + 'Foot', s + 'ThumbMetacarpal': s + 'Hand', s + 'ThumbProximal': s + 'ThumbMetacarpal', s + 'ThumbDistal': s + 'ThumbProximal'})
        for f in FINGERS:
            P.update({s + f + 'Proximal': s + 'Hand', s + f + 'Intermediate': s + f + 'Proximal', s + f + 'Distal': s + f + 'Intermediate'})
    return P


def hand_frame(J, s):
    """(u, n): the hand's long axis (wrist -> middle knuckle) and the normal of the back of the hand"""
    w = np.array(J[s + 'Hand']); mid = np.array(J[s + 'MiddleProximal'])
    u = unit(mid - w)
    across = np.array(J[s + 'IndexProximal']) - np.array(J[s + 'LittleProximal'])  # towards the thumb side
    n = unit(np.cross(across, u)) if s == 'left' else unit(np.cross(u, across))
    return u, n


def compute(J, axes=None):
    """axes: optional bone -> direction of the limb segment itself (its centreline), used instead of the
    joint-to-joint direction where the joint is deliberately off the centreline (the shoulder joint sits up in the ball
    of the shoulder, above the arm's line); the segment is then straight in the T-pose."""
    J = {k: np.array(v, float) for k, v in J.items()}
    axes = {k: np.array(v, float) for k, v in (axes or {}).items()}
    PAR = parents()
    bones = ['hips'] + [b for b in PAR if b in J]
    order = ['hips']
    while len(order) < len(bones):
        for b in bones:
            if b not in order and PAR[b] in order: order.append(b)
    R = {b: np.eye(3) for b in bones}
    for s, sx in (('left', 1.0), ('right', -1.0)):
        X = np.array([sx, 0, 0]); DOWN = np.array([0, -1.0, 0])
        R[s + 'UpperArm'] = swing(axes.get(s + 'UpperArm', J[s + 'LowerArm'] - J[s + 'UpperArm']), X)
        R[s + 'LowerArm'] = swing(R[s + 'UpperArm'] @ (J[s + 'Hand'] - J[s + 'LowerArm']), X) @ R[s + 'UpperArm']
        R[s + 'LowerArmTwist'] = R[s + 'LowerArm']
        u, n = hand_frame(J, s)
        R[s + 'Hand'] = frame_align(u, n, X, np.array([0, 1.0, 0]))
        Rh = R[s + 'Hand']
        for f in FINGERS:
            chain = [s + f + k for k in ('Proximal', 'Intermediate', 'Distal')]
            if chain[0] not in J: continue
            d = Rh @ (J[chain[1]] - J[chain[0]])
            d = d - np.array([0, d[1], 0])  # into the palm plane (palm is horizontal in the T-pose): no curl, keep spread
            target = unit(d)
            Rp = Rh
            for i, b in enumerate(chain):
                tail = J[chain[i + 1]] if i < 2 else J[s + f + 'Tip'] if s + f + 'Tip' in J else J[b] + (J[b] - J[chain[i - 1]])
                R[b] = swing(Rp @ (tail - J[b]), target) @ Rp; Rp = R[b]
        if s + 'ThumbMetacarpal' in J:
            R[s + 'ThumbMetacarpal'] = Rh
            target = unit(Rh @ (J[s + 'ThumbProximal'] - J[s + 'ThumbMetacarpal']))
            Rp = Rh
            for b, t in ((s + 'ThumbProximal', s + 'ThumbDistal'), (s + 'ThumbDistal', s + 'ThumbTip')):
                tail = J[t] if t in J else J[b] + (J[b] - J[PAR[b]])
                R[b] = swing(Rp @ (tail - J[b]), target) @ Rp; Rp = R[b]
        R[s + 'UpperLeg'] = swing(J[s + 'LowerLeg'] - J[s + 'UpperLeg'], DOWN)
        R[s + 'LowerLeg'] = swing(R[s + 'UpperLeg'] @ (J[s + 'Foot'] - J[s + 'LowerLeg']), DOWN) @ R[s + 'UpperLeg']
        R[s + 'UpperLegHalf'] = R[s + 'UpperLeg']
    P = {'hips': J['hips']}
    for b in order[1:]:
        p = PAR[b]; P[b] = P[p] + R[p] @ (J[b] - J[p])
    return R, P, order, PAR
