// KTX2 encoder. encode([{data,width,height}], opts) -> Uint8Array; opts: uastc, srgb, normal, flip, array, q (etc1s 1-255), rdo, level
import { nodeEncoder } from './node_modules/ktx2-encoder/dist/node/NodeBasisEncoder.js'; import sharp from 'sharp';
export const read = async (src, { w, h, alpha = true, premul = false } = {}) => { let s = sharp(src); if (w) s = s.resize(w, h || w, { kernel: 'lanczos3', fit: 'fill' }); const { data, info } = await s.ensureAlpha().raw().toBuffer({ resolveWithObject: true }); if (premul) for (let i = 0; i < data.length; i += 4) { const a = data[i + 3] / 255; data[i] *= a; data[i + 1] *= a; data[i + 2] *= a; } if (!alpha) for (let i = 3; i < data.length; i += 4) data[i] = 255; return { data: new Uint8Array(data), width: info.width, height: info.height }; };
export async function encode(slices, o = {}) {
  const M = await nodeEncoder.init(), e = new M.BasisEncoder(), has = (n) => typeof e[n] === 'function';
  try {
    e.setCreateKTX2File(true); e.setUASTC(!!o.uastc); (has('setKTX2AndBasisSRGBTransferFunc') ? e.setKTX2AndBasisSRGBTransferFunc(!!o.srgb) : e.setKTX2SRGBTransferFunc(!!o.srgb)); e.setPerceptual(!!o.srgb); e.setMipGen(o.mips !== false); if (has('setMipSRGB')) e.setMipSRGB(!!o.srgb); if (has('setMipWrapping')) e.setMipWrapping(o.wrap !== false); e.setYFlip(!!o.flip);
    if (o.uastc) { e.setKTX2UASTCSupercompression(true); e.setPackUASTCFlags(o.level ?? 2); if (o.rdo) { e.setRDOUASTC(true); e.setRDOUASTCQualityScalar(o.rdo); } }
    else { e.setQualityLevel(o.q ?? 230); (has('setETC1SCompressionLevel') ? e.setETC1SCompressionLevel(o.level ?? 3) : e.setCompressionLevel(o.level ?? 3)); if (o.normal) (has('setNormalMapPreset') ? e.setNormalMapPreset() : e.setNormalMap()); }
    e.setTexType(o.array ? 1 : 0); let px = 0; slices.forEach((s, i) => { px += s.width * s.height; if (e.setSliceSourceImage(i, s.data, s.width, s.height, 0) === false) throw new Error('slice ' + i); });
    const out = new Uint8Array(px * 6 + 1e6), n = e.encode(out); if (!n) throw new Error('encode failed'); return out.slice(0, n);
  } finally { e.delete(); }
}
