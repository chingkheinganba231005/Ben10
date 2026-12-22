// node make.cjs <folder with the unpacked @fontsource packages> <out dir>: paints the city's signs (signs.webp, murals.webp, signs.json).
// Lettering: open fonts (SIL OFL) — Pacifico, Oswald, Alfa Slab One, Bungee, Playfair Display, Righteous, Abril Fatface,
// Bebas Neue, Lobster Two, Josefin Sans, Limelight, Fredoka, Rye.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const FACES = [['Pacifico', 'pacifico', 400], ['Oswald', 'oswald', 700], ['Alfa Slab One', 'alfa-slab-one', 400], ['Bungee', 'bungee', 400], ['Playfair Display', 'playfair-display', 800], ['Playfair Display', 'playfair-display', 700, 'italic'], ['Righteous', 'righteous', 400], ['Abril Fatface', 'abril-fatface', 400], ['Bebas Neue', 'bebas-neue', 400], ['Lobster Two', 'lobster-two', 700, 'italic'], ['Josefin Sans', 'josefin-sans', 700], ['Limelight', 'limelight', 400], ['Fredoka', 'fredoka', 600], ['Rye', 'rye', 400]];
(async () => {
  const [fonts, out] = process.argv.slice(2), css = FACES.map(([n, d, w, s = 'normal']) => `@font-face{font-family:"${n}";font-weight:${w};font-style:${s};src:url(data:font/woff2;base64,${fs.readFileSync(path.join(fonts, d, 'package/files', `${d}-latin-${w}-${s}.woff2`)).toString('base64')})}`).join('\n');
  const b = await chromium.launch(), p = await b.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('console', (m) => console.log(m.text()));
  await p.setContent(`<style>${css}</style><body></body>`); await p.addScriptTag({ content: fs.readFileSync(path.join(__dirname, 'page.js'), 'utf8') }); const r = await p.evaluate(() => window.make()); await b.close();
  for (const [n, d] of [['signs', r.png], ['murals', r.mural]]) fs.writeFileSync(path.join(out, n + '.png'), Buffer.from(d.split(',')[1], 'base64')); fs.writeFileSync(path.join(out, 'signs.json'), JSON.stringify(r.json)); console.log(r.json.size, r.json.cells.length, 'cells', r.json.murals.join(' '));
})();
