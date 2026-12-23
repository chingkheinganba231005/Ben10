"""Build one character's new rig from start to finish: joints, skin weights, export, game file.
usage: python3 run.py <name> [out.vrm]     (needs Blender 4 on the PATH; works in a scratch folder: RIG_TMP)"""
import sys, os, json, subprocess, zipfile
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.abspath(os.path.join(here, '..', '..')); name = sys.argv[1]
tmp = os.path.join(os.environ.get('RIG_TMP', '/tmp/rig2'), name); os.makedirs(tmp, exist_ok=True)
cfg = json.load(open(os.path.join(here, 'characters', name + '.json')))
if cfg.get('source_zip'):
    z = zipfile.ZipFile(os.path.join(root, cfg['source_zip'])); folder = os.path.dirname(cfg['source_member'])
    for m in z.namelist():
        if m.startswith(folder + '/') and not m.endswith('/') and m.rsplit('.', 1)[-1].lower() in ('obj', 'mtl', 'png'): z.extract(m, tmp)
    cfg['source'] = os.path.join(tmp, cfg['source_member'])
elif cfg.get('source_glb'):
    cfg['source'] = os.path.join(tmp, 'model.obj')
    if not os.path.exists(cfg['source']): subprocess.run(['blender', '-b', '--factory-startup', '-P', os.path.join(here, 'glb2obj.py'), '--', os.path.join(root, cfg['source_glb']), cfg['source']], check=True, stdout=subprocess.DEVNULL)
c2 = os.path.join(tmp, 'config.json'); json.dump(cfg, open(c2, 'w'))
J, B, G, R = (os.path.join(tmp, x) for x in ('joints.json', 'built.blend', 'built.glb', 'rig.json'))
def step(*a):
    r = subprocess.run(a, capture_output=True, text=True)
    lines = [l for l in (r.stdout + r.stderr).splitlines() if any(k in l for k in ('Error', 'error', 'assert', 'Traceback', '_OK', 'OK ', 'File "', 'Warning: heat', 'Bone Heat'))]
    print('\n'.join(l[:600] for l in lines))
    if r.returncode or 'Traceback' in r.stdout + r.stderr: print((r.stdout + r.stderr)[-1800:]); sys.exit(1)
def blender(script, *a): step('blender', '-b', '--factory-startup', '-P', os.path.join(here, 'inblender.py'), '--', os.path.join(here, script), *a)
if 'joints' not in os.environ.get('SKIP', ''): step(sys.executable, os.path.join(here, 'joints.py'), c2, J)
blender('build.py', c2, J, B); blender('export_glb.py', B, J, G, R)
out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(tmp, name + '.vrm')
step(sys.executable, os.path.join(here, 'make_vrm.py'), G, R, os.path.join(root, 'public/assets/characters', cfg['look']), out, cfg['name'], *[x for k, v in cfg.get('own', {}).items() for x in ('--own', f'{k}={v}')], *[x for k, v in cfg.get('materials', {}).items() for x in ('--mat', f'{k}={v}')])
