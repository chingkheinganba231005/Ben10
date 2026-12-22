"""Joins the baked vehicles (bake_cars.py) into one mesh file and two texture strips for the game.
usage: python3 -I pack_cars.py <bake dir> <out dir>   ->  cars.bin, cars_c.webp (colour), cars_m.webp (roughness, metal, paint)"""
import sys, json, re, struct
import numpy as np
from scipy.ndimage import uniform_filter
from PIL import Image, ImageFilter

src, out = sys.argv[1], sys.argv[2]; RES = 1024; ORDER = ['taxi', 'police', 'classic', 'sports', 'van', 'bus', 'sedan', 'suv']
# material name -> kind, first match wins; None = keep the baked colour as body paint that is not tinted
KIND = {
    'taxi': [('glass_window', 'glass'), ('glass', 'lampglass'), ('wheels', 'wheel'), ('interior', 'black'), ('.', 'livery')],
    'police': [('roof_lights', 'siren'), ('roof_light_bar', 'black'), ('glass', 'glass'), ('interior', 'black'), ('brake', 'metal'), ('wheel', 'wheel'), ('.', 'livery')],
    'classic': [('Badge|License', 'chrome'), ('Chrome', 'chrome'), ('Black', 'black'), ('Paint', 'paint'), ('Glass', 'glass'), ('Lights', 'lamp'), ('Wheel', 'wheel')],
    'sports': [('^Body_1', 'paint'), ('^Glass', 'glass'), ('HeadLights_[2G]', 'lamp'), ('TailLights', 'lamp'), ('Indicator', 'keep'), ('Rims', 'rim'), ('Tire', 'tyre'), ('Grills|Interior|Steering|Speed|Exhaust', 'black'), ('.', 'gloss')],
    'van': [('metal_blanc', 'paint'), ('metal_gris', 'rim'), ('phare', 'lamp'), ('plastique', 'black'), ('pneu', 'tyre'), ('verre|mirroir', 'glass')],
    'sedan': [('glass_window', 'glass'), ('glass', 'lampglass'), ('wheels', 'wheel'), ('interior', 'black'), ('plate', 'livery'), ('.', 'plain')],
    'suv': [('CARPAINT', 'paint'), ('GLASS_RED|LIGHT', 'lamp'), ('GLASS', 'glass'), ('CHROME', 'chrome'), ('TIRES', 'tyre'), ('WHITE', 'keep'), ('.', 'black')],
    'bus': [('BusWheel', 'wheel'), ('Mirrors', 'black'), ('.', 'bus')],
}
srgb = lambda v: np.where(v <= .0031308, v * 12.92, 1.055 * np.clip(v, 0, None) ** (1 / 2.4) - .055)
pages_c, pages_m, types, vb, ib, voff, ioff = [], [], [], [], [], 0, 0
for li, name in enumerate(ORDER):
    z = np.load(f'{src}/{name}.npz'); g = np.load(f'{src}/{name}_geo.npz'); j = json.load(open(f'{src}/{name}.json'))
    c = z['c'].astype(np.float32).copy(); op = z['o'].astype(np.float32); ao = np.clip(z['a'].astype(np.float32), 0, 1); P = (z['p'].astype(np.float32) - .5) * 14; ids = np.rint(z['m'][..., 2] * 64 - 1).astype(int)
    lo, hi = np.array(j['box'][0]), np.array(j['box'][1]); front = P[..., 1] < lo[1] + .75; rear = P[..., 1] > hi[1] - .75
    rough = np.clip(z['m'][..., 0], .06, 1).astype(np.float32); metal = np.zeros((RES, RES), np.float32); paint = np.zeros((RES, RES), np.float32); lamp = np.zeros((RES, RES), np.uint8); lum = c @ np.array([.3, .59, .11], np.float32)
    if name in ('taxi', 'police'): c, op = c, op
    for i, m in enumerate(j['mats']):
        k = next((v for r, v in KIND[name] if re.search(r, m)), 'black'); q = ids == i
        if not q.any(): continue
        if k == 'glass': c[q] = (.012, .017, .022); rough[q] = .05; paint[q] = .5
        elif k in ('lamp', 'lampglass'):
            f, r = q & front, q & rear; o = q & ~front & ~rear; c[f] = np.clip(.2 + .5 * lum[f, None], 0, .7) * np.array([1, 1, .97]); c[r] = np.array([.42, .012, .01]) * (.55 + .9 * np.clip(lum[r, None] * 2, 0, 1)); rough[q] = .12; lamp[f] = 1; lamp[r] = 2
            if k == 'lampglass': c[o] = (.35, .36, .36)
        elif k == 'siren': s = q & (P[..., 0] > 0); c[q] = (.03, .07, .5); c[s] = (.5, .02, .02); lamp[q] = 4; lamp[s] = 3; rough[q] = .15
        elif k == 'paint': base = np.median(lum[q]); c[q] = np.clip(lum[q, None] / max(base, 1e-3), .25, 1.35) * .8; rough[q] = .3; paint[q] = 1
        elif k == 'livery':
            rough[q] = np.clip(rough[q], .3, .75); red = q & rear & (c[..., 0] > .12) & (c[..., 1] < c[..., 0] * .3) & (c[..., 2] < c[..., 0] * .3) & (P[..., 2] > .45); lamp[red] = 2
            if name == 'police': wh = q & front & (lum > .3) & (P[..., 2] > .5) & (P[..., 2] < .92) & (np.abs(P[..., 0]) > .45); lamp[wh] = 1; rough[q] = .33
            if name == 'taxi': c[q] *= np.array([.95, .93, 1.0])
        elif k == 'plain':  # the taxi's body in any colour: yellow paint and the lettering on it become plain paint
            yel = q & (c[..., 0] > .12) & (c[..., 2] < c[..., 0] * .45) & (c[..., 1] > c[..., 0] * .35); im = Image.fromarray((yel * 255).astype(np.uint8)); im = im.filter(ImageFilter.MaxFilter(27)).filter(ImageFilter.MinFilter(27)); body = q & (((np.asarray(im) > 128) & (P[..., 2] > .32)) | yel)
            base = np.median(lum[yel]); soft = lambda a, r=19: uniform_filter(uniform_filter(a.astype(np.float32), r), r); w = soft(body.astype(np.float32)); dirt = soft(np.where(yel & body, np.clip(lum / base, .75, 1.1), 1.0) * body) / np.maximum(w, 1e-3); c[body] = np.clip(1 + (dirt[body] - 1) * .6, .8, 1.08)[:, None] * .8; rough[q] = np.clip(rough[q], .3, .75); rough[body] = .3; paint[body] = 1; red = q & rear & (c[..., 0] > .12) & (c[..., 1] < c[..., 0] * .3) & (P[..., 2] > .45) & ~body; lamp[red] = 2
        elif k == 'bus':
            body = q & (op > .75); soft = np.asarray(Image.fromarray(((op > .75) * 255).astype(np.uint8)).resize((RES, RES)).filter(ImageFilter.MinFilter(7))) < 128; frame = body & soft; c[body] = np.clip(c[body] / np.array([.18, .11, .08], np.float32), 0, 1); win = q & (op <= .75); c[win] = (.012, .017, .022); rough[win] = .05; paint[win] = .5; rough[body] = .42
            L = c @ np.array([.3, .59, .11], np.float32); tint = body & ~frame & (L > .3); c[frame] = .02; paint[tint] = 1; c[tint] = np.clip(.45 + .55 * L[tint, None] / .62, .3, 1.04) * .78; lamp[q & rear & (c[..., 0] > .15) & (c[..., 1] < .4 * c[..., 0])] = 2
        elif k == 'chrome': c[q] = np.clip(.5 + .35 * lum[q, None], 0, .8) * np.array([.97, .99, 1.02]); rough[q] = np.clip(rough[q], .1, .3); metal[q] = 1
        elif k == 'rim': c[q] = np.clip(.3 + .5 * lum[q, None], 0, .6); rough[q] = .32; metal[q] = .85
        elif k == 'metal': c[q] = .3; rough[q] = .4; metal[q] = .8
        elif k == 'wheel': t = q & (lum < .09); c[t] = np.clip(c[t], .014, .035); rough[t] = .9; b = q & ~t; c[b] = np.clip(c[b], 0, .55); rough[b] = .34; metal[b] = .7
        elif k == 'tyre': c[q] = np.clip(c[q], .012, .035); rough[q] = .92
        elif k == 'gloss': c[q] = np.clip(c[q], 0, .06) + .006; rough[q] = .3
        elif k == 'black': c[q] = np.clip(c[q], .004, .05); rough[q] = np.clip(rough[q], .55, .95)
    if name == 'suv':  # the model's plates spell a word in raised letters: plain plates with a number painted straight through both layers instead
        FONT = {'4': '101101111001001', '7': '111001010010010', 'K': '101110100110101', 'R': '110101110101101', '2': '110001010100111', '9': '111101111001110', ' ': '0' * 15}
        for q, z0, z1, side in ((P[..., 1] > 2.195, 1.005, 1.118, 1), (P[..., 1] < -2.28, .52, .67, -1)):
            hit = q & (np.abs(P[..., 0]) < .272) & (h_ := (P[..., 2] > z0) & (P[..., 2] < z1)) & (ids >= 4) & (np.array([not re.search('CARPAINT|TIRES', m) for m in j['mats']])[np.clip(ids, 0, None)]); zc = (z0 + z1) / 2
            u = (P[..., 0] * side + .20) / .40 * 7; n = np.floor(u).astype(int); fx = np.floor((u - n) * 4).astype(int); fy = np.floor((zc + .036 - P[..., 2]) / .0144).astype(int); ok = hit & (n >= 0) & (n < 7) & (fx < 3) & (fy >= 0) & (fy < 5)
            c[hit] = (.62, .62, .58); rough[hit] = .45; paint[hit] = 0; lamp[hit] = 0; metal[hit] = 0; ink = np.zeros_like(hit); bits = np.array([[int(b) for b in FONT[ch]] for ch in 'KR4 729']); ink[ok] = bits[n[ok], fy[ok] * 3 + fx[ok]] > 0; c[ink] = (.03, .05, .16)
    grow = np.asarray(Image.fromarray(((paint > .9) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(9))) > 128; paint[grow] = 1  # the tint reaches past the edge, so no pale fringe
    h = P[..., 2]; dust = np.clip((.62 - h) / .5, 0, 1) * (np.where(paint == .5, 0, 1)) * (ids >= 0) * .3; c = c * (1 - dust[..., None]) + np.array([.17, .145, .115], np.float32) * dust[..., None] * .7; rough = rough * (1 - dust * .8) + .85 * dust * .8  # road dust low down
    c *= (.3 + .7 * ao)[..., None]; pages_c.append((np.clip(srgb(c), 0, 1) * 255 + .5).astype(np.uint8))
    m = np.stack([rough, metal, paint], -1); m = m.reshape(RES // 2, 2, RES // 2, 2, 3).mean((1, 3)); pages_m.append((np.rint(m * 24) / 24 * 255 + .5).astype(np.uint8))
    T = dict(name=name, R=j['R'], tx=j['tx'], ty=j['ty'], w=j['w'], box=[[float(lo[0]), float(lo[2]), float(-hi[1])], [float(hi[0]), float(hi[2]), float(-lo[1])]], lod={})
    px = lambda u: (np.clip((u[:, 0] % 1) * RES, 0, RES - 1).astype(int), np.clip((1 - u[:, 1] % 1) * RES, 0, RES - 1).astype(int))
    for part in ('near', 'wheel', 'far'):
        p, n, u = (g[f'{part}_{k}'] for k in 'pnu')
        if name == 'suv' and part == 'near':  # without the raised word on the plates
            C = p.reshape(-1, 3, 3).mean(1); uu = u.reshape(-1, 3, 2).mean(1); xx, yy = px(uu); grey = np.array(['GREY' in m for m in j['mats']])[np.clip(ids[yy, xx], 0, None)] & (np.abs(C[:, 0]) < .275) & (((C[:, 1] > 2.2) & (C[:, 2] > 1.0) & (C[:, 2] < 1.12)) | ((C[:, 1] < -2.28) & (C[:, 2] > .51) & (C[:, 2] < .68)))
            keep = np.repeat(~grey, 3); print('  letters out:', int(grey.sum()), 'triangles'); p, n, u = p[keep], n[keep], u[keep]
        if part == 'far' and name == 'bus':  # light enough already: the near body with its wheels in place
            a = [[p_, n_, u_] for p_, n_, u_ in [(g['near_p'], g['near_n'], g['near_u'])]]
            for sx in (1, -1):
                for y0 in (-j['ty'][0], -j['ty'][1]): r = np.array([sx, sx, 1]); a.append([g['wheel_p'] * r + np.array([sx * j['tx'], y0, j['R']]), g['wheel_n'] * r, g['wheel_u']])
            p, n, u = (np.concatenate([q[k] for q in a]) for k in range(3))
        t = len(p) // 3; tu = u.reshape(t, 3, 2); cu = tu.mean(1); x, y = px(cu); lid = lamp[y, x]
        if part == 'far' and name != 'bus':  # one flat colour per triangle: no texture shimmer in the distance
            S = g['far_s']; col = np.stack([c[px(S[:, k])[1], px(S[:, k])[0]] for k in range(4)], 1); best = np.argmin(np.abs(col - np.median(col, 1, keepdims=True)).sum(2), 1); u = np.repeat(S[np.arange(t), best], 3, 0); x, y = px(S[np.arange(t), best]); lid = lamp[y, x]
        q = np.zeros((len(p), 20), np.uint8); pos = np.stack([p[:, 0], p[:, 2], -p[:, 1], 0 * p[:, 0]], 1); nor = np.stack([n[:, 0], n[:, 2], -n[:, 1], 0 * n[:, 0]], 1)
        q[:, 0:8] = np.rint(pos * 4000).astype('<i2').view(np.uint8).reshape(-1, 8); q[:, 8:12] = np.rint(np.clip(nor, -1, 1) * 127).astype('i1').view(np.uint8); q[:, 12:16] = np.rint(np.stack([u[:, 0] % 1, u[:, 1] % 1], 1) * 65535).astype('<u2').view(np.uint8).reshape(-1, 4)
        q[:, 16] = np.repeat(lid, 3); q[:, 17] = part == 'wheel'; q[:, 18] = li
        uq, inv = np.unique(q, axis=0, return_inverse=True); inv = inv.reshape(-1); first = np.full(len(uq), 1 << 40); np.minimum.at(first, inv, np.arange(len(inv))); order = np.argsort(first); rank = np.empty(len(uq), int); rank[order] = np.arange(len(uq)); uq, inv = uq[order], rank[inv]
        assert len(uq) < 65536; vb.append(uq.tobytes()); ib.append(inv.astype('<u2').tobytes()); T['lod'][part] = [voff, len(uq), ioff, len(inv)]; voff += len(uq); ioff += len(inv)
    types.append(T); print(name, {k: (v[1], v[3] // 3) for k, v in T['lod'].items()}, 'lamps', np.bincount(lamp.ravel(), minlength=5)[1:].tolist())
head = json.dumps(dict(types=types, verts=voff, idx=ioff, scale=4000), separators=(',', ':')).encode(); head += b' ' * (-len(head) % 4)
ibs = b''.join(ib); open(f'{out}/cars.bin', 'wb').write(struct.pack('<I', len(head)) + head + b''.join(vb) + ibs)
Image.fromarray(np.concatenate(pages_c)).save(f'{out}/cars_c.webp', quality=86, method=6); Image.fromarray(np.concatenate(pages_m)).save(f'{out}/cars_m.webp', lossless=True, method=6)
import os; print({f: os.path.getsize(f'{out}/{f}') // 1024 for f in ('cars.bin', 'cars_c.webp', 'cars_m.webp')}, 'KB')
