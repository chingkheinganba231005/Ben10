"""Convert the downloaded mocap libraries (tools/anim/fetch_sources.py) into the game's animation banks.

    python3 tools/anim/build_banks.py [anim_src] [public/assets/anim]

Writes public/assets/anim/<bank>.bin (same layout as ual.bin, but storing only the 22 body bones: fingers are rebuilt
at runtime from the relaxed Quaternius hand) and banks.json, the index the game and the animation browser read
(clip metadata and byte offsets: the game fetches single clips by HTTP range). Clip names:  BN1_<Content>_<Style>[_n]  (Bandai Namco 1),  BN2_<Content>_<Style>_<n>  (Bandai
Namco 2),  CMU_<subject>_<trial>_<description>  (CMU).
Locomotion trials become seamless in-place loops with a stride speed and foot phase, like the Quaternius loops.
"""
import glob, json, os, re, sys
from collections import defaultdict
import numpy as np
from mocap import load_bvh, load_asf, load_amc, qmul, qinv, qnorm, qyaw, qrot
from to_vrm import BONES, FINGER, PARENT, Skeleton, retarget, calibrate_posture, BANDAI, BANDAI_LANDMARKS, CMU, CMU_LANDMARKS, facing

SRC = sys.argv[1] if len(sys.argv) > 1 else 'anim_src'
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'assets', 'anim')
FPS = 30
BODY = [b for b in BONES if not FINGER(b)]
BI = [BONES.index(b) for b in BODY]

# ------------------------------------------------------------------------------------------------------- categories
CATS = [  # (category, regex on the description), first match wins
    ('swim', r'swim|stroke'),
    ('climb', r'climb|ladder|hang|ledge|monkey bar|swing'),
    ('fall', r'fall|faint|collapse|die|death|dead'),
    ('hurt', r'hurt|limp|injur|stagger|stumble|slip|wounded|hit'),
    ('fight', r'boxing|boxer|punch|kick|fight|martial|block|sword|strike|karate|slash|jab|uppercut'),
    ('dodge', r'dodge|evasive|duck|feint|avoid'),
    ('acrobatics', r'flip|cartwheel|roll|dive|vault|handspring|somersault'),
    ('jump', r'jump|hop|leap'),
    ('floor', r'sit|stand up|get up|getting up|lie|lay|laying|kneel|crouch|crawl|squat'),
    ('sneak', r'sneak|creep|tiptoe|stealth'),
    ('interact', r'push|pull|throw|catch|carry|pick|lift|reach|open|clos|grab|heavy box'),
    ('gesture', r'wave|bye|bow|point|gesture|convers|talk|shrug|laugh|yawn|stretch|look|search|cheer|celebrat|clap|salute|'
                r'signal|traffic|guide|respond|call|raise|thumb|yes|no\b|nod|shake'),
    ('emotion', r'scared|cower|angry|sad|happy|excited|wait|bored|drunk|zombie|tired|exhaust|proud|confident'),
    ('dance', r'dance'),
    ('locomotion', r'walk|run|jog|sprint|dash|turn|stop|start|march|stairs|step|backward|sideways|stride|navigate|veer'),
]
def bank_of(c):
    """Banks group clips by source and use; the game fetches single clips by byte range, so a bank's size only
    matters when a whole bank is loaded at once."""
    if c['loop']: return 'loops'
    if c['src'].startswith('bandai'):
        return 'bn_moves' if c['cat'] in ('locomotion', 'fight') else 'bn_acting'
    return 'cmu_' + {'locomotion': 'locomotion', 'sneak': 'locomotion', 'climb': 'climb', 'swim': 'traversal',
                     'acrobatics': 'traversal', 'other': 'traversal', 'jump': 'jump', 'floor': 'reactions', 'hurt': 'reactions',
                     'fall': 'reactions', 'dodge': 'fight', 'fight': 'fight', 'gesture': 'acting', 'emotion': 'acting',
                     'dance': 'acting', 'interact': 'interact'}.get(c['cat'], 'traversal')


def category(desc):
    d = desc.lower()
    for c, rx in CATS:
        if re.search(r'\b(?:' + rx + ')', d): return c  # keywords match at word starts ("footfalls" is not a fall)
    return 'other'


PURE_GAIT = re.compile(r'^(?:(?:slow|fast|normal|quick|brisk|casual|leisurely|forward|straight|regular|medium|'
                       r'walk|walking|run|running|jog|jogging|sprint|march|marching|sneak|sneaking|creep|limp|limping|'
                       r'stride|backwards?|sideways|in|place|and|/|,|-|\d+|x|steps?)\s*)+$', re.I)
GAIT_WORD = re.compile(r'walk|run|jog|sprint|march|sneak|creep|limp|stride', re.I)


def slug(s):
    return re.sub(r'[^A-Za-z0-9]+', '_', s).strip('_')[:40]


# --------------------------------------------------------------------------------------------------- clip shaping
def yaw_of(Q):
    """Yaw of the hips' forward axis for each frame (D applied to +Z)."""
    f = qrot(Q[:, 0], np.repeat([[0, 0, 1.0]], Q.shape[0], 0))
    return np.arctan2(f[:, 0], f[:, 2])


def foot_phase(m, sk, Q):
    """Forward offset of the left ankle over the right, in each frame's own body frame (for gait phase)."""
    lm = sk.lm
    d = m.pos(lm['ankleL']) - m.pos(lm['ankleR'])
    yaw = facing(m, lm, np.arange(m.F))
    return d[:, 0] * np.sin(yaw) + d[:, 2] * np.cos(yaw)


def local_pose(Q):
    """Yaw-free pose descriptor: local rotations of every body bone + the hips' tilt."""
    out = []
    for b in BODY:
        i = BONES.index(b); p = PARENT[b]
        out.append(Q[:, i] if p is None else qmul(qinv(Q[:, BONES.index(p)]), Q[:, i]))
    L = np.stack(out, 1)
    yaw = yaw_of(Q)
    L[:, 0] = qmul(qyaw(-yaw), Q[:, 0])
    return L


def pose_dist(A, B):
    return np.sum(1 - np.abs(np.sum(A * B, -1)), -1)


def make_loop(m, sk):
    """Cut one gait cycle (left foot forward to left foot forward) out of a locomotion trial and make it seamless and in place."""
    if m.F < 20: return None
    Q0, h0, _ = retarget(m, sk)
    s = foot_phase(m, sk, Q0)
    s = np.convolve(s, np.ones(3) / 3, 'same')
    amp = np.percentile(s, 95) - np.percentile(s, 5)
    if amp < 1e-6: return None
    L = local_pose(Q0)
    pk = [k for k in range(2, m.F - 2) if s[k] == s[k - 2:k + 3].max() and s[k] > np.percentile(s, 70)]
    per = np.diff(pk)
    med = np.median(per) if len(per) else 0
    good = [(abs(per[k] - med), k) for k in range(len(per)) if 0.6 * med < per[k] < 1.5 * med]
    if good:
        # prefer cycles in the middle of the trial (steady speed), with a regular period
        mid = (m.F - 1) / 2
        k = min(good, key=lambda g: g[0] / med + abs((pk[g[1]] + pk[g[1] + 1]) / 2 - mid) / m.F)[1]
        i, j = pk[k], pk[k + 1]
        cand = [jj for jj in range(max(i + 8, j - 3), min(m.F - 1, j + 3) + 1)]
        j = min(cand, key=lambda jj: pose_dist(L[i:i + 1], L[jj:jj + 1])[0])
    else:  # some takes were already cut to exactly one cycle
        i, j = 0, m.F - 1
        if pose_dist(L[:1], L[-1:])[0] > 0.6: return None
    err = pose_dist(L[i:i + 1], L[j:j + 1])[0]
    Q, h, _ = retarget(m, sk, face_frames=np.arange(i, j + 1))
    Q, h = Q[i:j + 1].copy(), h[i:j + 1].copy()
    n = j - i
    u = np.linspace(0, 1, n + 1)
    # travel: straight-line drift removed (in place); speed in hip heights per second
    travel = h[-1] - h[0]
    h[:, [0, 2]] -= (h[:1, [0, 2]] + u[:, None] * travel[None, [0, 2]])
    h[:, 1] -= u * (h[-1, 1] - h[0, 1])
    # heading drift over the cycle (a slightly curved path) is spread out so the loop ends facing where it began
    dyaw = np.angle(np.exp(1j * (yaw_of(Q[-1:])[0] - yaw_of(Q[:1])[0])))
    Q = qmul(qyaw(-dyaw * u)[:, None], Q)
    # per-bone residual between the last and first frame, spread over the cycle
    r = qmul(qinv(Q[-1]), Q[0])  # Q[-1] * r = Q[0]  (applied on the right: local frame)
    r[r[:, 3] < 0] *= -1
    for t in range(n + 1):
        rt = qnorm(np.concatenate([r[:, :3] * u[t], 1 - u[t] + u[t] * r[:, 3:4]], -1))
        Q[t] = qmul(Q[t], rt)
    # the last frame now equals the first and stays: the runtime samples [0, dur) and interpolates into it
    dur = n / FPS
    speed = float(np.hypot(travel[0], travel[2]) / dur)
    dirn = float(np.degrees(np.arctan2(travel[0], travel[2])))
    lf = s[i:j]; lfoot = float(np.argmax(lf) / n)
    return {'Q': Q, 'h': h, 'loop': True, 'speed': speed, 'dir': round(dirn, 1), 'lfoot': lfoot, 'seam': round(float(err), 3)}


def trim(Q, h, keep=0.25):
    """Cut the T-pose calibration that many CMU takes start/end with, and long motionless stretches at either end."""
    F = Q.shape[0]
    # upper arms held out horizontally (a T): D applied to the arm's T direction stays horizontal
    li, ri = BONES.index('leftUpperArm'), BONES.index('rightUpperArm')
    la = qrot(Q[:, li], np.repeat([[1.0, 0, 0]], F, 0)); ra = qrot(Q[:, ri], np.repeat([[-1.0, 0, 0]], F, 0))
    tee = (np.abs(la[:, 1]) < 0.35) & (np.abs(ra[:, 1]) < 0.35)
    v = np.zeros(F)
    v[1:] = np.sum(1 - np.abs(np.sum(Q[1:] * Q[:-1], -1)), -1) + np.linalg.norm(np.diff(h, axis=0), axis=-1)
    v = np.convolve(v, np.ones(5) / 5, 'same')
    act = v > max(np.percentile(v, 20) * 1.5, 1e-5)
    a = 0
    lim = min(F // 2, 5 * FPS)
    while a < lim and (tee[a] or not act[a]): a += 1
    b = F - 1
    while b > F - 1 - lim and (tee[b] or not act[b]): b -= 1
    a = max(0, a - int(keep * FPS)); b = min(F - 1, b + int(keep * FPS))
    if b - a < 10: return Q, h, 0
    hh = h[a:b + 1].copy(); hh[:, [0, 2]] -= hh[:1, [0, 2]]
    return Q[a:b + 1], hh, a


def oneshot(m, sk, do_trim=False):
    Q, h, _ = retarget(m, sk)
    start = 0
    if do_trim:
        Q, h, start = trim(Q, h)
        if start:  # re-face the clip at its new first frame
            yaw = yaw_of(Q[:3]).mean()
            rq = qyaw(-yaw)
            Q = qmul(rq[None, None], Q); h = qrot(np.repeat(rq[None], len(h), 0), h)
    return {'Q': Q, 'h': h, 'loop': False, 'speed': 0.0, 'lfoot': 0.0}


# -------------------------------------------------------------------------------------------------------- sources
def bandai(ds):
    files = sorted(glob.glob(os.path.join(SRC, f'bandai{ds}', '*.bvh')))
    if not files: return []
    motions = {f: load_bvh(f) for f in files}
    sk = Skeleton(BANDAI, BANDAI_LANDMARKS, [m for f, m in motions.items() if '_normal_' in f][:12])
    print(f'bandai{ds}: T-pose from {os.path.basename(sk.ref[0])} frame {sk.ref[1]} (cost {sk.cost:.2f})')
    out = []
    for f, m in motions.items():
        _, content, style, n = os.path.basename(f)[:-4].split('_')
        n = int(n)
        cap = lambda s: '_'.join(w.capitalize() for w in re.split(r'[-_]', s))
        name = f'BN{ds}_{cap(content)}_{cap(style)}' + (f'_{n}' if (ds == 2 or n > 1) else '')
        desc = f'{content.replace("-", " ")} ({style.replace("-", " ")})'
        if content in ('walk', 'run', 'dash', 'walk-back', 'walk-left', 'walk-right'):
            c = make_loop(m, sk)
            if c is None: c = oneshot(m, sk)
            cat = 'locomotion'
        else:
            c = oneshot(m, sk, do_trim=False)
            cat = {'punch': 'fight', 'kick': 'fight', 'slash': 'fight', 'dance-long': 'dance', 'dance-short': 'dance',
                   'walk-turn-left': 'locomotion', 'walk-turn-right': 'locomotion'}.get(content, 'gesture')
        c.update(name=name, desc=desc, cat=cat, src=f'bandai{ds}', style=style)
        out.append(c)
    return out


def cmu():
    pick = json.load(open(os.path.join(SRC, 'cmu', 'picked.json')))
    by_subj = defaultdict(list)
    seen = defaultdict(int)
    for o in pick:  # at most 3 takes of the same thing by the same performer
        key = (o['subject'], re.sub(r'[^a-z]', '', o['desc'].lower()))
        seen[key] += 1
        if seen[key] <= 3: by_subj[o['subject']].append(o)
    out = []
    for s, trials in sorted(by_subj.items()):
        asf_p = os.path.join(SRC, 'cmu', f'{s:02d}.asf')
        if not os.path.exists(asf_p): continue
        asf = load_asf(asf_p)
        ms = {}
        for o in trials:
            p = os.path.join(SRC, 'cmu', o['id'] + '.amc')
            if os.path.exists(p):
                try: ms[o['id']] = load_amc(asf, p, o['fps']).resample(FPS)
                except Exception as e: print('  skip', o['id'], e)
        if not ms: continue
        sk = Skeleton(CMU, CMU_LANDMARKS, list(ms.values()))
        calibrate_posture(sk, list(ms.values())[:20])  # level the spine from the upright frames (see to_vrm)
        print(f'cmu {s:3d}: {len(ms):3d} takes, T-pose from {os.path.basename(sk.ref[0])} f{sk.ref[1]} (cost {sk.cost:.2f})')
        for o in trials:
            m = ms.get(o['id'])
            if m is None: continue
            desc = o['desc'].strip()
            cat = category(desc)
            c = None
            if cat in ('locomotion', 'sneak', 'hurt') and PURE_GAIT.match(desc) and GAIT_WORD.search(desc):
                c = make_loop(m, sk)
                if c is not None and c['seam'] > 0.6: c = None  # no clean cycle: keep the whole take instead
            if c is None: c = oneshot(m, sk, do_trim=True)
            c.update(name=f'CMU_{o["id"]}_{slug(desc)}', desc=desc, cat=cat, src='cmu', subject=s, subjdesc=o['subjdesc'])
            out.append(c)
    return out



# -------------------------------------------------------------------------------------------------------- writing
def write(clips):
    """public/assets/anim/<bank>.bin (int16 quaternions of the 22 body bones + int16 hips offsets, per frame) and
    banks.json: for every bank its bone list, and for every clip its byte offsets and metadata."""
    os.makedirs(OUT, exist_ok=True)
    banks = defaultdict(list)
    for c in clips:
        banks[bank_of(c)].append(c)
    index = {'fps': FPS, 'banks': {}}
    for bank, cs in sorted(banks.items()):
        meta_all, blobs, off = {}, [], 0
        for c in sorted(cs, key=lambda c: c['name']):
            Q = c['Q'][:, BI] if c['Q'].shape[1] == len(BONES) else c['Q']; h = c['h']
            q16 = np.clip(np.round(Q * 32767), -32767, 32767).astype('<i2')
            h16 = np.clip(np.round(h * 8192), -32767, 32767).astype('<i2')
            F = Q.shape[0]
            meta = {'frames': F, 'dur': round((F - 1) / FPS, 4), 'q': off, 'h': off + q16.nbytes,
                    'speed': round(c['speed'], 4), 'lfoot': round(c['lfoot'], 4), 'loop': c['loop'], 'cat': c['cat'],
                    'src': c['src'], 'desc': c['desc']}
            for k in ('dir', 'style', 'subject'):
                if k in c: meta[k] = c[k]
            meta_all[c['name']] = meta
            blobs += [q16.tobytes(), h16.tobytes()]; off += q16.nbytes + h16.nbytes
            if off % 4: blobs.append(b'\0' * (4 - off % 4)); off += 4 - off % 4
        open(os.path.join(OUT, f'{bank}.bin'), 'wb').write(b''.join(blobs))
        index['banks'][bank] = {'bones': BODY, 'bytes': off, 'clips': meta_all}
        print(f'bank {bank:15s} {len(cs):4d} clips {off / 1e6:6.1f} MB')
    json.dump(index, open(os.path.join(OUT, 'banks.json'), 'w'), separators=(',', ':'))


if __name__ == '__main__':
    which = sys.argv[3:] or ['bandai1', 'bandai2', 'cmu']
    clips = []
    if 'bandai1' in which: clips += bandai(1)
    if 'bandai2' in which: clips += bandai(2)
    if 'cmu' in which: clips += cmu()
    tot = sum(c['Q'].shape[0] for c in clips)
    print(f'{len(clips)} clips, {tot} frames ({tot / FPS / 60:.1f} min)')
    write(clips)
