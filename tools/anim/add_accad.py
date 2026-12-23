"""Add the ACCAD takes to public/assets/anim as banks 'accad_male1', 'accad_male2', 'accad_female1' (other banks stay as they are).

    python3 tools/anim/add_accad.py <folder with Male1/ Male2/ Female1/>
"""
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
A = sys.argv[:]; sys.argv = sys.argv[:1]
import build_banks as bb
sys.argv = A
from accad import takes, load, level, skeleton, PERF
from to_vrm import BONES, retarget

SRC = A[1]; OUT = bb.OUT
idx = json.load(open(os.path.join(OUT, 'banks.json')))
for who, tag in PERF.items():
    sk = skeleton(SRC, who); T = takes(SRC, who); meta_all, blobs, off = {}, [], 0
    for name, path in sorted(T.items()):
        m = load(path)
        if m.F < 8: continue
        Q, h, _ = retarget(m, sk); Q = level(Q, sk); Q, h, a = bb.trim(Q, h, 0.1) if m.F > 60 and name not in ('Stand', 'Sway', 'Wait') else (Q, h, 0)
        q16 = np.clip(np.round(Q[:, bb.BI] * 32767), -32767, 32767).astype('<i2'); h16 = np.clip(np.round(h * 8192), -32767, 32767).astype('<i2')
        cat = 'fight' if who == 'Male2' and any(k in name for k in ('Jab', 'Cross', 'Hook', 'Uppercut', 'kick', 'Kick', 'Block', 'Dodge', 'Duck', 'Backfist', 'Crescent', 'Roundhouse', 'Ready', 'Advance', 'Retreat', 'Form', 'Extended', 'Bounce', 'Capoeira')) else 'gesture' if any(k in name for k in ('Gesture', 'Look', 'Wait', 'Stand', 'Sway', 'Swing')) and 'To' not in name else 'locomotion'
        meta_all[f'{tag}_{name}'] = {'frames': len(q16), 'dur': round((len(q16) - 1) / 30, 4), 'q': off, 'h': off + q16.nbytes, 'speed': 0.0, 'lfoot': 0.0, 'loop': False, 'cat': cat, 'src': 'accad', 'desc': name}
        blobs += [q16.tobytes(), h16.tobytes()]; off += q16.nbytes + h16.nbytes
        if off % 4: blobs.append(b'\0' * (4 - off % 4)); off += 4 - off % 4
    bank = 'accad_' + who.lower(); open(os.path.join(OUT, bank + '.bin'), 'wb').write(b''.join(blobs)); idx['banks'][bank] = {'bones': bb.BODY, 'bytes': off, 'clips': meta_all}
    print(bank, len(meta_all), 'clips', round(off / 1e6, 2), 'MB', 'ref', os.path.basename(sk.ref[0]))
json.dump(idx, open(os.path.join(OUT, 'banks.json'), 'w'), separators=(',', ':'))
