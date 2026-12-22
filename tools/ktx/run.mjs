// run.mjs jobs.json k n: every n-th job
import { encode, read } from './encode.mjs'; import fs from 'fs'; import path from 'path';
const [file, k, n] = process.argv.slice(2), J = JSON.parse(fs.readFileSync(file)); console.log = () => {};
for (let i = +k; i < J.length; i += +n) { const o = J[i]; if (fs.existsSync(o.out)) continue; const t = Date.now(); try { let S = [await read(o.src, { w: o.w, h: o.h, alpha: o.alpha !== false, premul: o.premul })];
  if (o.layers) { const s = S[0], c = s.height / o.layers, b = s.width * o.layers * 4; S = Array.from({ length: c }, (_, i) => ({ data: s.data.slice(i * b, (i + 1) * b), width: s.width, height: o.layers })); o.array = true; }
  const b = await encode(S, o); fs.writeFileSync(o.out, b); fs.appendFileSync('job.log', `${path.basename(o.out)} ${S.length} x ${S[0].width}x${S[0].height}  ${(fs.statSync(o.src).size / 1024) | 0} -> ${(b.length / 1024) | 0} KB  ${((Date.now() - t) / 1000).toFixed(0)} s\n`); } catch (e) { fs.appendFileSync('job.log', `FAIL ${o.out} ${e.message}\n`); } }
