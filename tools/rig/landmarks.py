# Estimate humanoid joint positions from an OBJ vertex cloud (OBJ space: y up, +z forward, +x = character's left).
# Output in metres after scaling to `height`, feet at y=0, centred on x/z.
import sys, json, numpy as np
path, height, pose, out = sys.argv[1], float(sys.argv[2]), sys.argv[3], sys.argv[4]
over = json.loads(sys.argv[5]) if len(sys.argv) > 5 else {}
V = np.array([[float(t) for t in l.split()[1:4]] for l in open(path) if l.startswith('v ')])
mn, mx = V.min(0), V.max(0)
V = (V - [(mn[0] + mx[0]) / 2, mn[1], (mn[2] + mx[2]) / 2]) / (mx[1] - mn[1])  # height 1
CX = over.get('cx', 0.0)  # body centre when the bounding box is off-centre (e.g. one arm longer)
V[:, 0] -= CX
X, Y, Z = V[:, 0], V[:, 1], V[:, 2]
def near(p, r):
    d = np.linalg.norm(V - p, axis=1); return V[d < r]
def centre(p, r=0.035, axes=(2,)):
    q = np.array(p, float); pts = near(q, r)
    if len(pts) > 5:
        for a in axes: q[a] = (pts[:, a].min() + pts[:, a].max()) / 2
    return q
def slab(p, hx=0.03, hy=0.012):
    q = np.array(p, float); pts = V[(np.abs(Y - q[1]) < hy) & (np.abs(X - q[0]) < hx)]
    if len(pts) > 5: q[2] = (pts[:, 2].min() + pts[:, 2].max()) / 2
    return q
J = {}
# ---- legs
ys = np.arange(0.05, 0.7, 0.005)
crotch = over.get('crotch') or next(y for y in ys if np.any((np.abs(X) < 0.01) & (np.abs(Y - y) < 0.004)))
leg = (Y > crotch - 0.07) & (Y < crotch - 0.02)
lx = over.get('legX') or (np.abs(X[leg]).mean() if leg.any() else 0.06)
hipY = crotch + 0.03
ankY = over.get('ankleY', 0.05)
for s, side in ((1, 'left'), (-1, 'right')):
    J[side + 'UpperLeg'] = slab([s * lx, hipY, 0], 0.03)
    J[side + 'LowerLeg'] = centre([s * lx * 0.95, (hipY + ankY) / 2 + 0.01, 0], axes=(0, 2))
    J[side + 'Foot'] = centre([s * lx * 0.95, ankY, 0], 0.03, axes=(0, 2))
    foot = V[(Y < 0.035) & (np.sign(X) == s)]
    tip = foot[:, 2].max(); ax = J[side + 'Foot']
    J[side + 'Toes'] = np.array([ax[0], 0.025, ax[2] + 0.62 * (tip - ax[2])])
    J[side + 'ToeTip'] = np.array([ax[0], 0.02, tip])
# ---- arms
if pose == 'T':
    span = np.abs(X).max()
    armpts = V[np.abs(X) > 0.6 * span]; armY = np.median(armpts[:, 1])
    below = V[(np.abs(Y - (armY - 0.09)) < 0.01)]; torso = np.abs(below[:, 0]).max()
    xs = np.linspace(torso, span, 80); th = []
    for x in xs:
        sl = V[(np.abs(np.abs(X) - x) < 0.006) & (np.abs(Y - armY) < 0.08)]
        th.append(np.ptp(sl[:, 1]) if len(sl) > 3 else 1)
    th = np.array(th); i0 = int(len(xs) * 0.6); i1 = int(len(xs) * 0.93)
    wristX = over.get('wristX') or xs[i0 + int(np.argmin(th[i0:i1]))]
    shX = over.get('shX') or torso * over.get('shoulderK', 0.82)
    for s, side in ((1, 'left'), (-1, 'right')):
        sh = centre([s * shX, armY, 0], 0.05, axes=(1, 2)); wr = centre([s * wristX, armY, 0], 0.03, axes=(1, 2))
        el = centre(sh + (wr - sh) * over.get('elbowK', 0.5), 0.04, axes=(1, 2))
        tipPts = V[np.sign(X) * s > 0]; tipx = tipPts[np.argmax(np.abs(tipPts[:, 0]))]
        J[side + 'UpperArm'] = sh; J[side + 'LowerArm'] = el; J[side + 'Hand'] = wr; J[side + 'HandTip'] = np.array([tipx[0], wr[1], wr[2]])
    shY = armY
else:
    for s, side in ((1, 'left'), (-1, 'right')):
        for k, name in (('sh', 'UpperArm'), ('el', 'LowerArm'), ('wr', 'Hand'), ('tip', 'HandTip')):
            x, y = over[k]; J[side + name] = centre([s * x, y, 0], 0.035)
    shY = over['sh'][1]
# ---- spine / neck / head
best = None
for y in np.arange(shY + 0.01, shY + 0.2, 0.004):
    sl = V[(np.abs(Y - y) < 0.004) & (np.abs(X) < 0.15)]
    if len(sl) < 4: continue
    w = np.ptp(sl[:, 0])
    if best is None or w < best[1]: best = (y, w)
neckY = over.get('neckY', best[0] - 0.01)
headY = over.get('headY', neckY + 0.045)
hc = (hipY + 0.02)
J['hips'] = slab([0, hc, 0], 0.06)
for name, k in (('spine', 0.18), ('chest', 0.45), ('upperChest', 0.72)):
    J[name] = slab([0, hc + (neckY - hc) * k, 0], 0.06)
J['neck'] = slab([0, neckY, 0], 0.02)
J['head'] = slab([0, headY, 0], 0.02)
J['headTop'] = np.array([0, 1.0, J['head'][2]])
for s, side in ((1, 'left'), (-1, 'right')):
    J[side + 'Shoulder'] = slab([s * 0.025, J['upperChest'][1] + (shY - J['upperChest'][1]) * 0.6 + 0.01, 0], 0.02)
res = {k: ((np.array(v) + [CX, 0, 0]) * height).round(4).tolist() for k, v in J.items()}
res['_crotch'] = crotch * height
json.dump(res, open(out, 'w'), indent=1)
# ---- check plot
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
f, axs = plt.subplots(1, 2, figsize=(14, 9), gridspec_kw={'width_ratios': [max(1, np.ptp(X)), max(0.4, np.ptp(Z))]})
sub = V[::max(1, len(V) // 40000)]
axs[0].scatter(sub[:, 0], sub[:, 1], s=0.2, c='#888'); axs[1].scatter(sub[:, 2], sub[:, 1], s=0.2, c='#888')
bonesP = [('hips','spine'),('spine','chest'),('chest','upperChest'),('upperChest','neck'),('neck','head'),('head','headTop')]
for side in ('left','right'):
    bonesP += [(side+'Shoulder', side+'UpperArm'),(side+'UpperArm',side+'LowerArm'),(side+'LowerArm',side+'Hand'),(side+'Hand',side+'HandTip'),
               ('hips',side+'UpperLeg'),(side+'UpperLeg',side+'LowerLeg'),(side+'LowerLeg',side+'Foot'),(side+'Foot',side+'Toes'),(side+'Toes',side+'ToeTip'),('upperChest',side+'Shoulder')]
for a, b in bonesP:
    pa, pb = J[a], J[b]
    axs[0].plot([pa[0], pb[0]], [pa[1], pb[1]], 'r-o', ms=3, lw=1.5); axs[1].plot([pa[2], pb[2]], [pa[1], pb[1]], 'r-o', ms=3, lw=1.5)
for a in axs: a.set_aspect('equal'); a.grid(True, lw=0.3)
plt.tight_layout(); plt.savefig(out.replace('.json', '.png'), dpi=80)
print('crotch', round(crotch, 3), 'neckY', round(neckY, 3))
