// Remembers which heavy step is running. If the browser tab dies in the middle of one (a tablet out of memory), the note is
// still there on the next visit: the city then loads in light mode, and the title screen says where it stopped.
const NOTE = 'ben10.loading', LITE = 'ben10.lite';
const ls = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } } };

export const guard = {
  /** The step the last visit died in, if it did. */
  stopped: ls.get(NOTE),
  /** Smaller textures, fewer cars and people, no edge smoothing. */
  lite: false,
  step(label) { ls.set(NOTE, label); },
  /** It's running: forget the note (after a few seconds of play, when the last uploads are through). */
  done(after = 5000) { this.onDone?.(); clearTimeout(this._t); this._t = setTimeout(() => ls.set(NOTE, null), after); },
  setLite(on) { this.lite = on; ls.set(LITE, on ? '1' : null); },
};
ls.set(NOTE, null);
guard.lite = !!guard.stopped || ls.get(LITE) === '1' || /[?&]lite\b/.test(location.search);
if (guard.stopped) ls.set(LITE, '1');
// closing the tab or reloading while it loads isn't a crash
addEventListener('pagehide', () => ls.set(NOTE, null));

/** If the graphics chip drops everything, nothing can be drawn any more: start again, lighter if it happened while playing. */
export function watchContext(canvas) {
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault(); if (watchContext.off) return; const seen = document.visibilityState === 'visible'; if (seen) ls.set(LITE, '1');
    const go = () => location.reload(); if (seen) setTimeout(go, 400); else document.addEventListener('visibilitychange', go, { once: true });
  });
}
