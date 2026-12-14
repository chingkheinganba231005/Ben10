"""Download the open motion-capture libraries used by tools/anim/convert.py (raw files are NOT committed).

    python3 tools/anim/fetch_sources.py [outdir]          # default: anim_src/ (git-ignored)

Sources and licenses (see CREDITS.md):
  bandai1/  Bandai Namco Research Motion Dataset 1  - CC BY-NC 4.0 (175 clips: walks/runs in 15 acting styles, bow,
            wave, guide, respond, call, punch, kick, slash, dance)
  bandai2/  Bandai Namco Research Motion Dataset 2  - CC BY-NC 4.0 (subset: walk turns, waves, raised hands in 7 styles)
  cmu/      CMU Graphics Lab Motion Capture Database - free for any use; please credit mocap.cs.cmu.edu
            (subset picked by keyword from the CMU index: locomotion, climbing, swimming, fighting, falls, gestures ...)
"""
import json, os, re, sys, time, html, urllib.request, concurrent.futures as cf

OUT = sys.argv[1] if len(sys.argv) > 1 else 'anim_src'
BANDAI = 'https://raw.githubusercontent.com/BandaiNamcoResearchInc/Bandai-Namco-Research-Motiondataset/master/dataset'
CMU = 'http://mocap.cs.cmu.edu'
UA = {'User-Agent': 'anim-fetch/1.0'}


def get(url, path=None, tries=4):
    if path and os.path.exists(path) and os.path.getsize(path) > 0:
        return True
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                data = r.read()
            if path:
                os.makedirs(os.path.dirname(path), exist_ok=True)
                open(path + '.part', 'wb').write(data); os.replace(path + '.part', path)
                return True
            return data
        except urllib.error.HTTPError as e:
            if e.code == 404: return False
            time.sleep(2 * (k + 1))
        except Exception:
            time.sleep(2 * (k + 1))
    return False


def labels(ds):
    base = f'{BANDAI}/Bandai-Namco-Research-Motiondataset-{ds}/cfg'
    c = get(f'{base}/content_label.txt').decode().split()
    s = get(f'{base}/style_label.txt').decode().split()
    pre = f'dataset-{ds}_'
    return [x[len(pre):] for x in c], [x[len(pre):] for x in s]


def bandai(ds, contents=None, max_id=40):
    cs, ss = labels(ds)
    if contents: cs = [c for c in cs if c in contents]
    out = os.path.join(OUT, f'bandai{ds}')
    os.makedirs(out, exist_ok=True)
    get(f'{BANDAI}/Bandai-Namco-Research-Motiondataset-{ds}/LICENSE', os.path.join(out, 'LICENSE'))

    def combo(cs_):
        c, s = cs_; n = 0
        for i in range(1, max_id + 1):
            name = f'dataset-{ds}_{c}_{s}_{i:03d}.bvh'
            if not get(f'{BANDAI}/Bandai-Namco-Research-Motiondataset-{ds}/data/{name}', os.path.join(out, name)): break
            n += 1
        return n
    with cf.ThreadPoolExecutor(4) as ex:
        n = sum(ex.map(combo, [(c, s) for c in cs for s in ss]))
    print(f'bandai{ds}: {n} files')


# CMU: keep trials whose description names something a character in this game does
CMU_KEEP = re.compile(r'\b(?:walk|run|jog|sprint|turn|stop|start|jump|hop|leap|climb|ladder|swim|stroke|box|punch|kick|fight|martial|'
                      r'block|dodge|evasive|duck|fall|hurt|limp|injur|stagger|collapse|sneak|creep|tiptoe|crouch|crawl|kneel|'
                      r'sit|stand up|get up|getting up|lie|lay|laying|roll|flip|cartwheel|dive|hang|ledge|swing|vault|push|pull|'
                      r'throw|catch|carry|pick|lift|reach|wave|point|gesture|convers|shrug|laugh|yawn|stretch|look|search|'
                      r'cheer|celebrat|exhaust|tired|drunk|zombie|march|stairs|step|balance|bend|range of motion|sword|'
                      r'shake|clap|salute|signal|direct traffic|scared|cower|angry|sad|happy|excited|wait|bored|stumble|slip)',
                      re.I)
CMU_SKIP = re.compile(r'\b(?:basketball|salsa|charleston|indian|motorcycle|golf|soccer|dribble|nursery|teapot|mickey|'
                      r'vignettes|calibration|alaskan|chicken|prairie|bear|elephant|snake|mouse|monkey|cat|dog|duck walk|'
                      r'football|tai chi|yoga|ballet|arabesque|jete|tourant|pirouette|lindy|dance|wash|window|'
                      r'suitcase|coffee|mug|soda|bottle|teacup|chopping|sweep|broom|range of motion)\b', re.I)


def cmu_index():
    path = os.path.join(OUT, 'cmu', 'index.json')
    if os.path.exists(path): return json.load(open(path))
    s = get(f'{CMU}/search.php?subjectnumber=%&motion=%').decode('latin1')
    subj = {int(m.group(1)): m.group(2) for m in re.finditer(r'Subject #(\d+) \(([^)]*)\)', s)}
    rows = re.findall(r'<TD></TD><TD>(\d+)</TD><TD>(.*?)</TD><TD>.*?HREF="/subjects/(\d+)/(\d+_\d+)\.amc".*?<TD>(\d+)</TD>', s, re.S)
    idx = [{'id': r[3], 'subject': int(r[2]), 'desc': html.unescape(r[1]).strip().replace('\n', ' '), 'fps': int(r[4]),
            'subjdesc': subj.get(int(r[2]), '')} for r in rows]
    os.makedirs(os.path.dirname(path), exist_ok=True)
    json.dump(idx, open(path, 'w'), indent=0)
    return idx


def cmu():
    idx = cmu_index()
    pick = [o for o in idx if CMU_KEEP.search(o['desc']) and not CMU_SKIP.search(o['desc'] + ' ' + o['subjdesc'])]
    subjects = sorted({o['subject'] for o in pick})
    out = os.path.join(OUT, 'cmu')
    jobs = [(f'{CMU}/subjects/{s:02d}/{s:02d}.asf', os.path.join(out, f'{s:02d}.asf')) for s in subjects]
    jobs += [(f'{CMU}/subjects/{o["subject"]:02d}/{o["id"]}.amc', os.path.join(out, o['id'] + '.amc')) for o in pick]
    with cf.ThreadPoolExecutor(4) as ex:
        ok = sum(ex.map(lambda j: bool(get(*j)), jobs))
    json.dump(pick, open(os.path.join(out, 'picked.json'), 'w'), indent=0)
    print(f'cmu: {len(pick)} trials from {len(subjects)} subjects, {ok}/{len(jobs)} files')



if __name__ == '__main__':
    which = sys.argv[2:] or ['bandai1', 'bandai2', 'cmu']
    if 'bandai1' in which: bandai(1)
    if 'bandai2' in which:  # the full set is 3.5 hours; the walks/runs are covered by dataset 1, so keep turns and hand acting
        bandai(2, ['walk-turn-left', 'walk-turn-right', 'wave-both-hands', 'wave-left-hand', 'wave-right-hand',
                   'raise-up-both-hands', 'raise-up-left-hand', 'raise-up-right-hand', 'walk', 'run'], max_id=3)
    if 'cmu' in which: cmu()
