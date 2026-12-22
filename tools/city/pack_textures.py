#!/usr/bin/env python3
"""Packs CC0 Poly Haven textures into the city's texture arrays (vertical strips of square layers).
usage: pack_textures.py <dir with NAME_diff.jpg NAME_nor.jpg NAME_arm.jpg> <out dir>
facade_d / ground_d : colour. facade_n / ground_n : normal x, normal y, roughness."""
import sys, os
import numpy as np
from PIL import Image

src, out = sys.argv[1], sys.argv[2]
S = 512

def rd(n, k):
    p = f'{src}/{n}_{k}.jpg'
    return np.asarray(Image.open(p).convert('RGB').resize((S, S), Image.LANCZOS)).astype(np.float32) / 255 if os.path.exists(p) else None

def flat(c, keep=0.0, to=0.80):
    """tintable layer: remove the hue (keep a little), bring the mean to `to`, drop slow gradients that would tile visibly"""
    l = c.mean(2, keepdims=True); c = l + (c - l) * keep
    return np.clip(c * (to / c.mean()), 0, 1)

def detile(c, amt=0.7):
    """flatten large-scale brightness blotches so a repeated layer doesn't show its grid"""
    f = np.fft.rfft2(c.mean(2)); ky = np.fft.fftfreq(S)[:, None] * S; kx = np.fft.rfftfreq(S)[None] * S
    lo = np.fft.irfft2(f * np.exp(-(kx * kx + ky * ky) / (2 * 2.2 ** 2)), s=(S, S)); m = lo.mean()
    return np.clip(c * (m / np.maximum(lo, 0.02))[..., None] ** amt, 0, 1)

def layer(name, *, tint=None, neutral=None, gain=1.0, rough=None, nrm=1.0, dt=0.6, ao=0.5, soft=1.0):
    c = detile(rd(name, 'diff'), dt); n = rd(name, 'nor'); a = rd(name, 'arm')
    if a is not None: c = c * (1 - ao + ao * a[..., :1])
    if neutral is not None: c = flat(c, to=neutral)
    if tint is not None: c = c * np.array(tint, np.float32)
    if soft < 1: c = c.mean((0, 1)) + (c - c.mean((0, 1))) * soft
    c = np.clip(c * gain, 0, 1)
    if n is None: n = np.full((S, S, 3), .5, np.float32)
    xy = np.clip((n[..., :2] - .5) * nrm + .5, 0, 1)
    r = a[..., 1:2] if a is not None else np.full((S, S, 1), .85, np.float32)
    if rough is not None: r = np.clip((r - r.mean()) * .7 + rough, .05, 1)
    return c, np.concatenate([xy, r], 2)

def noise(beta, seed):
    r = np.random.default_rng(seed); f = np.fft.rfft2(r.standard_normal((S, S))); ky = np.fft.fftfreq(S)[:, None] * S; kx = np.fft.rfftfreq(S)[None] * S
    k = np.sqrt(kx * kx + ky * ky); k[0, 0] = 1; g = np.fft.irfft2(f / k ** beta, s=(S, S)); return (g - g.mean()) / g.std()

def bumps(h, k):
    gx = (np.roll(h, 1, 1) - np.roll(h, -1, 1)) * k; gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k; return np.clip(np.stack([gx, gy], -1) * .5 + .5, 0, 1)

def paint():
    """clean painted metal: nearly even, slight orange peel, a few chips and scuffs, some dust"""
    a, b, c = noise(1.6, 1), noise(.9, 2), noise(1.2, 3); chips = np.clip((c - 2.35) * 3, 0, 1); v = .90 + .018 * a + .010 * b; col = np.repeat(v[..., None], 3, 2) * (1 - .45 * chips[..., None])
    return np.clip(col, 0, 1).astype(np.float32), np.concatenate([bumps(b * .35 - chips * 1.5, .10), np.clip(.46 + .05 * a + .25 * chips, 0, 1)[..., None]], 2).astype(np.float32)

def fabric():
    y, x = np.mgrid[0:S, 0:S] / S * 2 * np.pi; w = np.sin(x * 64) * np.sin(y * 64) + .5 * np.sin(x * 64 + np.pi * np.round(y / 2 / np.pi * 64)); a = noise(1.8, 5); h = w + .4 * noise(.5, 6); v = .86 + .03 * w + .03 * a
    return np.clip(np.repeat(v[..., None], 3, 2), 0, 1).astype(np.float32), np.concatenate([bumps(h, .16), np.full((S, S, 1), .92)], 2).astype(np.float32)

FACADE = [
    ('red_brick_03', dict(gain=1.05)), ('red_brick', dict(gain=.92, tint=(1, .95, .92))), ('factory_brick', dict(gain=1.0)),
    ('whitewashed_brick', dict(gain=1.05)), ('brick_wall_10', dict(gain=1.25)), ('painted_brick', dict(neutral=.80)),
    ('plastered_wall_04', dict(neutral=.84, rough=.82, dt=.9)), ('grey_plaster', dict(neutral=.78, rough=.9, dt=.9, soft=.5)), ('concrete_wall_008', dict(neutral=.76, dt=.8)),
    ('marble', dict(neutral=.82, rough=.75, nrm=1.3)), ('corrugated_iron', dict(neutral=.80, rough=.5)), ('weathered_planks', dict(neutral=.70, rough=.8)),
    ('asphalt_04', dict(neutral=.55, rough=.95)), ('roof_slates_02', dict(gain=.62)), ('clay_roof_tiles_02', dict(gain=.8)), ('rusty_painted_metal', dict(neutral=.72, rough=.6)), (paint, {}), (fabric, {}),
]
GROUND = [
    ('forrest_ground_01', dict(tint=(.80, 1.02, .62), gain=.92, dt=.9)), ('leafy_grass', dict(tint=(.74, .98, .58), gain=.86, dt=.9)),
    ('forest_leaves_04', dict(gain=.8, dt=.8)), ('rock_face_03', dict(tint=(.92, .98, 1.06), gain=.95, dt=.5, nrm=1.2)),
    ('coast_sand_01', dict(gain=1.25, dt=.8)), ('sandy_gravel', dict(gain=.95, dt=.8)), ('patterned_paving', dict(gain=1.25)), ('granite_tile', dict(gain=1.5, rough=.6)),
    ('herringbone_pavement', dict(gain=1.25)), ('asphalt_04', dict(gain=.72, dt=.9)), ('hangar_concrete_floor', dict(neutral=.55, rough=.85, soft=.42, dt=.9)), ('weathered_planks', dict(gain=1.35)),
]

def build(name, layers):
    d = np.zeros((S * len(layers), S, 3), np.uint8); n = d.copy()
    for i, (t, kw) in enumerate(layers):
        c, x = t() if callable(t) else layer(t, **kw); d[i * S:(i + 1) * S] = (c * 255 + .5).astype(np.uint8); n[i * S:(i + 1) * S] = (x * 255 + .5).astype(np.uint8)
    Image.fromarray(d).save(f'{out}/{name}_d.jpg', quality=86, subsampling=1)
    Image.fromarray(n).save(f'{out}/{name}_n.jpg', quality=86, subsampling=0)
    print(name, len(layers), 'layers', [os.path.getsize(f'{out}/{name}_{k}.jpg') // 1024 for k in 'dn'], 'KB')

build('facade', FACADE); build('ground', GROUND)
