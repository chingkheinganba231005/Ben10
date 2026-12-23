"""List or fetch single files out of a zip on a web server, by range requests (no need to download the whole archive).

    python3 -I remote_zip.py list <url> [text]
    python3 -I remote_zip.py get <url> <folder> <name> [<name> …]      names may use * and ?
"""
import concurrent.futures as cf, fnmatch, os, struct, sys, time, urllib.request, zlib

UA = {'User-Agent': 'Mozilla/5.0 (motion import script)'}


def grab(url, a, b, tries=6):
    for k in range(tries):
        try:
            r = urllib.request.urlopen(urllib.request.Request(url, headers={**UA, 'Range': f'bytes={a}-{b}'}), timeout=60); d = r.read()
            if r.status != 206: raise OSError(f'no range support ({r.status})')
            if len(d) == b - a + 1: return d
        except Exception as e:
            err = e
        time.sleep(1.5 * (k + 1))
    raise OSError(f'{url} {a}-{b}: {err}')


def size(url):
    r = urllib.request.urlopen(urllib.request.Request(url, headers={**UA, 'Range': 'bytes=0-0'}), timeout=60)
    return int(r.headers['Content-Range'].split('/')[1])


def directory(url):
    n = size(url); tail = grab(url, max(0, n - 70000), n - 1); i = tail.rfind(b'PK\5\6')
    cnt, cs, co = struct.unpack('<H', tail[i + 10:i + 12])[0], *struct.unpack('<II', tail[i + 12:i + 20])
    j = tail.rfind(b'PK\6\6')
    if co == 0xffffffff or cnt == 0xffff: cnt, cs, co = struct.unpack('<Q', tail[j + 32:j + 40])[0], *struct.unpack('<QQ', tail[j + 40:j + 56])
    d = grab(url, co, co + cs - 1); out, p = {}, 0
    while d[p:p + 4] == b'PK\1\2':
        m, = struct.unpack('<H', d[p + 10:p + 12]); csz, usz = struct.unpack('<II', d[p + 20:p + 28]); nl, xl, cl = struct.unpack('<HHH', d[p + 28:p + 34]); off, = struct.unpack('<I', d[p + 42:p + 46])
        name = d[p + 46:p + 46 + nl].decode('utf8', 'replace'); ex = d[p + 46 + nl:p + 46 + nl + xl]; q = 0
        while q + 4 <= len(ex):
            t, l = struct.unpack('<HH', ex[q:q + 4]); v = ex[q + 4:q + 4 + l]; q += 4 + l
            if t == 1:
                w = 0
                if usz == 0xffffffff: usz, = struct.unpack('<Q', v[w:w + 8]); w += 8
                if csz == 0xffffffff: csz, = struct.unpack('<Q', v[w:w + 8]); w += 8
                if off == 0xffffffff: off, = struct.unpack('<Q', v[w:w + 8])
        out[name] = (m, csz, usz, off); p += 46 + nl + xl + cl
    return out


def fetch(url, entry, dst):
    m, csz, usz, off = entry
    if os.path.exists(dst) and os.path.getsize(dst) == usz: return 'have'
    h = grab(url, off, off + 29); nl, xl = struct.unpack('<HH', h[26:30]); a = off + 30 + nl + xl
    parts = [grab(url, s, min(s + 8_000_000, a + csz) - 1) for s in range(a, a + csz, 8_000_000)]; d = b''.join(parts)
    d = zlib.decompress(d, -15) if m == 8 else d
    os.makedirs(os.path.dirname(dst), exist_ok=True); open(dst + '.part', 'wb').write(d); os.replace(dst + '.part', dst); return 'ok'


if __name__ == '__main__':
    cmd, url = sys.argv[1], sys.argv[2]; D = directory(url)
    if cmd == 'list':
        t = sys.argv[3].lower() if len(sys.argv) > 3 else ''
        for n, e in D.items():
            if t in n.lower(): print(f'{e[2] / 1e6:9.2f} MB  {e[1] / 1e6:8.2f} MB  {n}')
    else:
        folder, want = sys.argv[3], sys.argv[4:]; names = [n for n in D if not n.endswith('/') and any(fnmatch.fnmatch(n, w) or fnmatch.fnmatch(os.path.basename(n), w) for w in want)]
        with cf.ThreadPoolExecutor(6) as ex:
            for n, r in zip(names, ex.map(lambda n: fetch(url, D[n], os.path.join(folder, os.path.basename(n))), names)): print(r, n)
