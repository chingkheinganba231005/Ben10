"""Boats for the bay: packs the credited boat models into one mesh file and one texture, and adds sailing boats and buoys.
usage: python3 -I pack_boats.py <folder with the .glb files> <out dir> <folder with glbread.py>   ->  boats.bin, boats.webp"""
import json, os, struct, subprocess, sys, tempfile
import numpy as np
from PIL import Image
SRC, OUT, LIB = sys.argv[1:4]; sys.path.insert(0, LIB); HERE = os.path.dirname(os.path.abspath(__file__))
import glbread
T = 504; atlas = Image.new('RGB', (1024, 1024), (255, 255, 255)); tile = [(4, 4), (516, 4), (4, 516), (516, 516)]; WHITE = (512 / 1024, 512 / 1024) # the white cross between the tiles
def place(im, k, ao=None):
    im = im.convert('RGB').resize((T, T), Image.LANCZOS)
    if ao is not None: a = np.asarray(ao.convert('RGB').resize((T, T), Image.LANCZOS), float)[..., :1] / 255; im = Image.fromarray(np.clip(np.asarray(im, float) * (.45 + .55 * a) * 1.04, 0, 255).astype(np.uint8))
    atlas.paste(im, tile[k])
def simplify(P, N, U, I, want):
    with tempfile.TemporaryDirectory() as d:
        P.astype('<f4').tofile(d + '/p'); np.concatenate([N, U], 1).astype('<f4').tofile(d + '/a'); I.astype('<u4').tofile(d + '/i')
        js = "import{MeshoptSimplifier as S}from'%s';import fs from'fs';await S.ready;S.useExperimentalFeatures=true;const f=(n,T)=>{const b=fs.readFileSync('%s/'+n);return new T(b.buffer.slice(b.byteOffset,b.byteOffset+b.length));};const[i]=S.simplifyWithAttributes(f('i',Uint32Array),f('p',Float32Array),3,f('a',Float32Array),5,[.4,.4,.4,1.2,1.2],null,%d,.03,['LockBorder']);fs.writeFileSync('%s/o',Buffer.from(i.buffer,i.byteOffset,i.byteLength));" % (os.path.abspath(HERE + '/../../node_modules/meshoptimizer/index.js'), d, want * 3, d)
        open(d + '/s.mjs', 'w').write(js); subprocess.run(['node', d + '/s.mjs'], check=True); return np.fromfile(d + '/o', '<u4').astype(int)
def weld(P, N, U, I): # shared corners become one vertex, so the simplifier sees a connected surface
    K = np.concatenate([np.round(P, 4), np.round(N, 2), np.round(U, 4)], 1); _, f, inv = np.unique(K, axis=0, return_index=True, return_inverse=True); return P[f], N[f], U[f], inv.ravel()[I]
types = []
def add(name, P, N, U, C, I, **kw):
    N = np.where((np.linalg.norm(N, axis=1) > .5)[:, None], N, [0, 1, 0]) # no empty normals: they turn into black pixels
    used = np.unique(I); m = np.full(len(P), -1); m[used] = np.arange(len(used)); types.append(dict(name=name, P=P[used], N=N[used], U=U[used], C=C[used], I=m[I], **kw)); print(name, 'verts', len(used), 'tris', len(I) // 3, 'size', (P.max(0) - P.min(0)).round(2))
def model(name, file, tiles, ao, turn, scale, draught, want, keep=lambda n: True, open_=False):
    M, j, img = glbread.load(f'{SRC}/{file}.glb'); Ps, Ns, Us, Is, v = [], [], [], [], 0
    for P, N, U, I, mi, nm in M:
        if not keep(nm): continue
        x, y = tile[tiles[mi]]; U = np.clip(U, 0, 1); U = np.stack([(x + 2 + U[:, 0] * (T - 4)) / 1024, (y + 2 + U[:, 1] * (T - 4)) / 1024], 1); Ps.append(P); Ns.append(N); Us.append(U); Is.append(I.ravel() + v); v += len(P)
    for mi, m in enumerate(j['materials']):
        e = m.get('extensions', {}).get('KHR_materials_pbrSpecularGlossiness'); place(img(e['diffuseTexture']['index'] if e else m['pbrMetallicRoughness']['baseColorTexture']['index']), tiles[mi], img(m['occlusionTexture']['index']) if ao else None)
    P, N, U, I = np.concatenate(Ps), np.concatenate(Ns), np.concatenate(Us), np.concatenate(Is); c, s = np.cos(turn), np.sin(turn); R = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]); P = P @ R.T; N = N @ R.T; lo, hi = P.min(0), P.max(0); P = (P - [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2]) * scale; P[:, 1] -= draught; N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9
    P, N, U, I = weld(P, N, U, I); I = simplify(P, N, U, I, want) if want * 3 < len(I) else I; lid = None
    if open_: # the outline of the inside at the waterline: a lid drawn there keeps the sea out of the boat
        zs = np.linspace(P[:, 2].min() + .12, P[:, 2].max() - .16, 13); rs = np.random.RandomState(1); t = P[I.reshape(-1, 3)]; ar = np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1); k = rs.choice(len(t), 60000, p=ar / ar.sum()); b = rs.dirichlet([1, 1, 1], 60000); S = (t[k] * b[..., None]).sum(1); S = S[(S[:, 1] > -.03) & (S[:, 1] < .1)]; w = [np.abs(S[np.abs(S[:, 2] - z) < .15, 0]).max(initial=.05) * .96 for z in zs]; lid = [[round(float(a), 3), round(float(z), 3)] for a, z in zip(w, zs)]
    add(name, P, N, U, np.full((len(P), 3), 255), I, lid=lid)
model('fishing', 'fishing_boat', [0, 1], False, -np.pi / 2, 8.2, .62, 5200)
model('rowing', 'rowing_boat', [2], True, 0, 3.9 / 1090, .17, 2200, open_=True)
model('dinghy', 'wooden_boat', [3], True, np.pi / 2, 2.2, .15, 1538, open_=True)
# ---- made here: a sailing boat and two buoys, plain coloured
class Made:
    def __init__(s): s.P, s.N, s.C, s.I = [], [], [], []
    def quad(s, a, b, c, d, col, n=None): v = len(s.P); a, b, c, d = map(np.array, (a, b, c, d)); n = np.cross(b - a, d - a) if n is None else np.array(n, float); n = n / (np.linalg.norm(n) + 1e-9); s.P += [a, b, c, d]; s.N += [n] * 4; s.C += [col] * 4; s.I += [v, v + 1, v + 2, v, v + 2, v + 3]
    def grid(s, G, col): # G[i][j] points -> smooth surface; col by row or one colour
        G = np.array(G, float); a, b = G.shape[:2]; du = np.gradient(G, axis=0); dv = np.gradient(G, axis=1); n = np.cross(dv, du); n /= np.linalg.norm(n, axis=2, keepdims=True) + 1e-9; v = len(s.P)
        for i in range(a):
            for j in range(b): s.P.append(G[i, j]); s.N.append(n[i, j]); s.C.append(col[j] if isinstance(col[0], (list, tuple)) else col)
        for i in range(a - 1):
            for j in range(b - 1): q = v + i * b + j; s.I += [q, q + 1, q + b + 1, q, q + b + 1, q + b]
    def rod(s, a, b, r, col, seg=6): a, b = np.array(a, float), np.array(b, float); d = (b - a) / np.linalg.norm(b - a); u = np.cross(d, [0, 0, 1] if abs(d[2]) < .9 else [1, 0, 0]); u /= np.linalg.norm(u); w = np.cross(d, u); s.grid([[p + (u * np.cos(t) + w * np.sin(t)) * q for t in np.linspace(0, 2 * np.pi, seg + 1)] for p, q in ((a, r), (b, r * .8))], col)
    def lathe(s, prof, col, seg=12): s.grid([[[np.cos(t) * r, y, np.sin(t) * r] for r, y in prof] for t in np.linspace(0, 2 * np.pi, seg + 1)], col)
    def done(s, name): P = np.array(s.P, float); c = np.array(s.C, float) / 255; c = np.where(c < .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4) * 255 * .8; add(name, P, np.array(s.N, float), np.tile(WHITE, (len(P), 1)), c, np.array(s.I)) # (vertex colours are linear)
def sail(name, hull, stripe, cloth, furled=False):
    m = Made(); L, B, F, D = 4.4, 1.42, .95, .5; st = np.linspace(-1, 1, 13); half = lambda z: B * (1 - max(0, z) ** 2.3) ** .8 * (1 - .28 * max(0, -z) ** 2); deck = lambda z: F + .28 * max(0, z) ** 2
    for s in (-1, 1):
        G = []
        for z in st: # section from the keel up to the deck's edge
            w, h, r = half(z) + .02, deck(z), []; 
            for y, k in ((-D * (1 - .55 * abs(z) ** 3), 0), (-D * .55, .55), (0, .86), (h * .35, .95), (h * .42, .96), (h * .72, .985), (h * .8, .99), (h, 1)): r.append([s * w * k, y, z * L + .25 * max(0, z) ** 4 * (y + D)])
            G.append(r if s > 0 else r[::-1])
        c = [[60, 66, 72], [60, 66, 72], hull, hull, stripe, stripe, hull, hull]; m.grid(G, c if s > 0 else c[::-1])
    wood = [176, 132, 84]; m.grid([[[x * half(z), deck(z) - .03, z * L] for x in (-1, 0, 1)] for z in st], wood); m.quad([half(-1), deck(-1), -L], [-half(-1), deck(-1), -L], [-half(-1) * .8, -.2, -L], [half(-1) * .8, -.2, -L], hull, [0, 0, -1])
    cab = lambda z0, z1, w, y0, y1, col: [m.quad([w, y0, z1], [-w, y0, z1], [-w * .85, y1, z1 - .35], [w * .85, y1, z1 - .35], col), m.quad([-w, y0, z0], [w, y0, z0], [w * .85, y1, z0], [-w * .85, y1, z0], col), m.quad([w, y0, z0], [w, y0, z1], [w * .85, y1, z1 - .35], [w * .85, y1, z0], col), m.quad([-w, y0, z1], [-w, y0, z0], [-w * .85, y1, z0], [-w * .85, y1, z1 - .35], col), m.quad([-w * .85, y1, z0], [w * .85, y1, z0], [w * .85, y1, z1 - .35], [-w * .85, y1, z1 - .35], hull)]
    cab(-.6, 2.2, .8, .9, 1.42, [236, 234, 226]); 
    for s in (-1, 1): m.quad([s * .775, 1.08, -.3], [s * .775, 1.08, 1.4], [s * .74, 1.28, 1.4], [s * .74, 1.28, -.3], [46, 60, 72], [s, .2, 0])
    alu = [196, 200, 204]; top = 11.6; m.rod([0, .9, .9], [0, top, .72], .07, alu); m.rod([0, 1.95, .85], [.75, 1.9, -3.3], .05, alu)
    for a in ([1.3, .9, .6], [-1.3, .9, .6], [0, 1.2, 4.35], [0, .95, -4.3]): m.rod(a, [0, top - .2, .74], .012, [120, 122, 126], 3)
    if furled: m.rod([.02, 2.16, .7], [.7, 2.1, -3.1], .17, cloth, 7); m.rod([0, 1.2, 4.25], [0, top - 1.2, .95], .06, cloth, 5); m.done(name); return # in harbour: the main rolled on the boom, the jib round its stay
    # mainsail and jib, bellied out to one side by the wind
    G = []
    for u in np.linspace(0, 1, 8): y = 2.1 + u * (top - 2.5); w = 4.0 * (1 - u) ** .85 + .06; G.append([[.75 * v * (1 - u) + np.sin(v * np.pi) * .42 * (1 - u * .6), y, .82 - w * v - .04] for v in np.linspace(0, 1, 6)])
    m.grid(G, cloth); G = []
    for u in np.linspace(0, 1, 7): a = np.array([0, 1.35, 4.2]) * (1 - u) + np.array([0, top * .84, .95]) * u; b = np.array([.95, 1.5, .55]) * (1 - u) + np.array([.02, top * .84, .9]) * u; G.append([a * (1 - v) + b * v + np.array([np.sin(v * np.pi) * .34 * (1 - u), 0, 0]) for v in np.linspace(0, 1, 5)])
    m.grid(G, cloth); m.done(name)
sail('sailA', [244, 243, 238], [38, 78, 128], [246, 244, 236]); sail('sailB', [32, 56, 82], [214, 178, 96], [240, 226, 200]); sail('sailC', [240, 238, 230], [170, 52, 42], [244, 240, 232])
sail('yachtA', [244, 243, 238], [38, 78, 128], [52, 84, 130], True); sail('yachtB', [36, 60, 72], [230, 226, 214], [150, 48, 40], True)
for name, col in (('buoyR', [186, 44, 34]), ('buoyG', [40, 122, 74])): m = Made(); m.lathe([(0, -.5), (1.05, -.45), (1.15, .25), (1.0, .42), (.62, .55), (.42, 2.1), (.3, 2.6), (0, 2.6)], col); m.lathe([(0, 2.6), (.16, 2.62), (.2, 2.85), (.1, 3.0), (0, 3.02)], [250, 240, 200]); m.done(name)
# ---- write
blob, head, off = [], [], 0
def put(a): global off; b = a.tobytes(); b += b'\0' * (-len(b) % 4); blob.append(b); o = off; off += len(b); return o
for t in types:
    n = len(t['P']); N = np.zeros((n, 4), np.int8); N[:, :3] = np.rint(np.clip(t['N'], -1, 1) * 127); C = np.full((n, 4), 255, np.uint8); C[:, :3] = np.clip(t['C'], 0, 255)
    head.append(dict(name=t['name'], nv=n, ni=len(t['I']), p=put(t['P'].astype('<f4')), n=put(N), u=put(np.rint(np.clip(t['U'], 0, 1) * 65535).astype('<u2')), c=put(C), i=put(t['I'].astype('<u2')), lid=t.get('lid'), lo=t['P'].min(0).round(3).tolist(), hi=t['P'].max(0).round(3).tolist()))
h = json.dumps(dict(types=head)).encode(); h += b' ' * (-(len(h) + 4) % 4); open(f'{OUT}/boats.bin', 'wb').write(struct.pack('<I', len(h)) + h + b''.join(blob)); atlas.save(f'{OUT}/boats.webp', quality=88, method=6)
print('boats.bin', os.path.getsize(f'{OUT}/boats.bin') // 1024, 'KB, boats.webp', os.path.getsize(f'{OUT}/boats.webp') // 1024, 'KB')
