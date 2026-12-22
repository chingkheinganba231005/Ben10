// node tools/city/impostors.cjs <outdir>  (dev server running on :5180) → raw pictures; pack_impostors.py makes the atlas
const { chromium } = require('playwright'), fs = require('fs');
(async () => {
  const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('console', (m) => { if (m.type() === 'error') console.log(m.text().slice(0, 300)); });
  await p.goto('http://127.0.0.1:5180/tools/city/impostors.html'); await p.waitForFunction(() => window.ready, null, { timeout: 60000 });
  const n = await p.evaluate(() => count), info = [];
  for (let i = 0; i < n; i++) { const r = await p.evaluate((k) => shoot(k), i); for (const k of ['d', 'n']) fs.writeFileSync(`${out}/${i}_${k}.png`, Buffer.from(r[k].split(',')[1], 'base64')); delete r.d; delete r.n; info.push(r); console.log(i, JSON.stringify(r)); }
  fs.writeFileSync(`${out}/info.json`, JSON.stringify(info)); await b.close();
})();
