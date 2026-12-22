"""Pack the raw tree pictures into one atlas: colour + alpha (PNG, 4x2 tiles of 256) and rounded normals (JPG)."""
import sys, json, numpy as np
from PIL import Image
from scipy import ndimage
src, out = sys.argv[1:3]; info = json.load(open(src + '/info.json')); T, W, H = 256, 4, 2
D = np.zeros((H * T, W * T, 4), np.float32); N = np.zeros((H * T, W * T, 3), np.float32)
for i, k in enumerate(info):
    d = np.asarray(Image.open(f'{src}/{i}_d.png').convert('RGBA')).astype(np.float32) / 255; n = np.asarray(Image.open(f'{src}/{i}_n.png').convert('RGBA')).astype(np.float32)[..., :3] / 255
    a = (d[..., 3:] > .5).astype(np.float32); c = np.where(a > 0, d[..., :3], 0) ** 2.2
    # canopy: darker towards the inside and the underside
    ys, xs = np.nonzero(a[..., 0]); S = d.shape[0]; cx, cy = xs.mean(), ys.min() * .55 + ys.max() * .45 if k['name'] != 'bush' else ys.mean(); rx = max(60, np.percentile(abs(xs - cx), 97)); ry = max(60, (cy - ys.min()))
    yy, xx = np.mgrid[0:S, 0:S]; nx, ny = (xx - cx) / rx, (cy - yy) / ry; rr = np.sqrt(nx ** 2 + ny ** 2)
    dens = ndimage.gaussian_filter(a[..., 0], S * .03); c *= (1 - .42 * np.clip(dens, 0, 1) * np.clip(1.15 - rr, 0, 1) * np.clip(.9 - ny, 0, 1))[..., None]
    nz = np.sqrt(np.clip(1 - np.clip(rr, 0, .96) ** 2, .05, 1)); sph = np.stack([np.clip(nx, -1, 1), np.clip(ny, -1, 1), nz], -1); m = sph * .72 + (n * 2 - 1) * .42; m /= np.linalg.norm(m, axis=-1, keepdims=True) + 1e-6
    q = S // T; red = lambda v: v.reshape(T, q, T, q, -1).mean((1, 3)); A = red(a); C = red(c * a) / np.maximum(A, 1e-4); M = red(m * a) / np.maximum(A, 1e-4)
    hole = A[..., 0] < .02; idx = ndimage.distance_transform_edt(hole, return_distances=False, return_indices=True); C = C[idx[0], idx[1]]; M = M[idx[0], idx[1]]
    y, x = (i // W) * T, (i % W) * T; D[y:y + T, x:x + T, :3] = np.clip(C, 0, 1) ** (1 / 2.2); D[y:y + T, x:x + T, 3:] = np.clip(A * 1.25, 0, 1); N[y:y + T, x:x + T] = M * .5 + .5
Image.fromarray((D * 255 + .5).astype(np.uint8)).save(out + '/trees_d.webp', quality=88, method=6, exact=True, alpha_quality=90); Image.fromarray((N * 255 + .5).clip(0, 255).astype(np.uint8)).save(out + '/trees_n.jpg', quality=88)
bg = Image.new('RGBA', (W * T, H * T), (120, 140, 170, 255)); bg.alpha_composite(Image.fromarray((D * 255).astype(np.uint8))); bg.convert('RGB').save(src + '/preview.jpg')
print([(k['name'], round(k['size'], 2), round(k['h'], 2), round(k['w'], 2), k['tris']) for k in info])
