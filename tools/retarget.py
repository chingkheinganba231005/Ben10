"""Retarget Quaternius Universal Animation Library (CC0) clips to VRM humanoid bones.

Output (public/anim/ual.bin + ual.json): for every clip and frame, the WORLD-space rotation delta of each
humanoid bone relative to the T-pose (D = W(t) * W_T^-1), in the VRM1 normalized frame (+Z forward, +X = character's
left). At runtime each character converts these to local rotations for its own bone hierarchy:
    local(bone) = D(parent)^-1 * D(bone)
because VRM normalized bones have identity rotation in T-pose. Hips translation is stored as a fraction of hip height.

usage: python3 tools/retarget.py <UAL1_Standard.glb> <UAL2_Standard.glb> <outdir>
"""
import sys, json
import numpy as np
from gltf_anim import GLB, qmul, qinv

MAP = {'hips': 'pelvis', 'spine': 'spine_01', 'chest': 'spine_02', 'upperChest': 'spine_03', 'neck': 'neck_01', 'head': 'Head'}
for s, x in (('left', 'l'), ('right', 'r')):
    MAP.update({s + 'Shoulder': 'clavicle_' + x, s + 'UpperArm': 'upperarm_' + x, s + 'LowerArm': 'lowerarm_' + x, s + 'Hand': 'hand_' + x,
                s + 'UpperLeg': 'thigh_' + x, s + 'LowerLeg': 'calf_' + x, s + 'Foot': 'foot_' + x, s + 'Toes': 'ball_' + x,
                s + 'ThumbMetacarpal': 'thumb_01_' + x, s + 'ThumbProximal': 'thumb_02_' + x, s + 'ThumbDistal': 'thumb_03_' + x})
    for F, f in (('Index', 'index'), ('Middle', 'middle'), ('Ring', 'ring'), ('Little', 'pinky')):
        for k, seg in enumerate(('Proximal', 'Intermediate', 'Distal')):
            MAP[s + F + seg] = f'{f}_0{k + 1}_{x}'
BONES = list(MAP.keys())

CLIPS = {
    0: ['Idle_Loop', 'Idle_Talking_Loop', 'Walk_Loop', 'Walk_Formal_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop',
        'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Sitting_Idle_Loop', 'Sitting_Talking_Loop', 'Sitting_Enter', 'Sitting_Exit',
        'Crouch_Idle_Loop', 'Crouch_Fwd_Loop', 'Interact', 'PickUp_Table', 'Dance_Loop', 'Fixing_Kneeling', 'Hit_Chest', 'Roll',
        'Spell_Simple_Shoot', 'Spell_Simple_Idle_Loop', 'Spell_Simple_Enter', 'Punch_Jab', 'Punch_Cross', 'Idle_Torch_Loop', 'Push_Loop'],
    1: ['Idle_FoldArms_Loop', 'Idle_No_Loop', 'Yes', 'Consume', 'OverhandThrow', 'Hit_Knockback', 'LayToIdle',
        'Idle_TalkingPhone_Loop', 'Idle_Lantern_Loop', 'Chest_Open', 'Zombie_Scratch', 'Walk_Carry_Loop', 'NinjaJump_Land'],
}
FPS = 30

def main():
    srcs = [GLB(sys.argv[1]), GLB(sys.argv[2])]
    out = sys.argv[3]
    header = {'fps': FPS, 'bones': BONES, 'clips': {}}
    blobs = []; offset = 0
    rm = GLB(sys.argv[1].replace('.glb', '_RM.glb')) if len(sys.argv) < 5 else None
    for si, names in CLIPS.items():
        g = srcs[si]
        t, T, R, S = g.sample('A_TPose'); WPt, WRt = g.world(T[:1], R[:1], S)
        hipH = WPt[0, g.byname['pelvis'], 1]
        for name in names:
            t, T, R, S = g.sample(name, FPS)
            WP, WR = g.world(T, R, S)
            Fn = len(t)
            Q = np.zeros((Fn, len(BONES), 4))
            for bi, b in enumerate(BONES):
                n = g.byname[MAP[b]]
                d = qmul(WR[:, n], qinv(WRt[0, n])[None])
                # hemisphere continuity
                for k in range(1, Fn):
                    if np.dot(d[k], d[k - 1]) < 0: d[k] = -d[k]
                Q[:, bi] = d
            hp = (WP[:, g.byname['pelvis']] - WPt[0, g.byname['pelvis']]) / hipH
            # native forward speed (m/s per metre of hip height) from the root-motion export, when available
            speed = 0.0
            if si == 0 and rm is not None and name in rm.anim_names():
                t2, T2, R2, S2 = rm.sample(name, FPS); WP2, _ = rm.world(T2, R2, S2)
                p = WP2[:, rm.byname['pelvis']]
                speed = float(np.linalg.norm(p[-1, [0, 2]] - p[0, [0, 2]]) / max(t2[-1], 1e-3) / hipH)
            # normalized time at which the left foot is furthest forward (for phase-syncing locomotion blends)
            dz = WP[:, g.byname['foot_l'], 2] - WP[:, g.byname['foot_r'], 2]
            lfoot = float(np.argmax(dz[:-1]) / max(1, Fn - 1))
            q16 = np.clip(np.round(Q * 32767), -32767, 32767).astype('<i2')
            h16 = np.clip(np.round(hp * 8192), -32767, 32767).astype('<i2')
            blobs += [q16.tobytes(), h16.tobytes()]
            header['clips'][name] = {'frames': Fn, 'dur': round(float(t[-1]), 4), 'q': offset, 'h': offset + q16.nbytes, 'speed': round(speed, 4), 'lfoot': round(lfoot, 4)}
            offset += q16.nbytes + h16.nbytes
            # 4-byte alignment for Int16Array views
            if offset % 4: blobs.append(b'\0' * (4 - offset % 4)); offset += 4 - offset % 4
            print(f'{name:26s} {t[-1]:5.2f}s  speed {speed:.3f} hipH/s  lfoot {lfoot:.2f}')
    open(f'{out}/ual.bin', 'wb').write(b''.join(blobs))
    json.dump(header, open(f'{out}/ual.json', 'w'))
    print('bytes', offset)

main()
