// Success rate of QR (jsQR) and CubeTag (EgCyclic) under the same damage, as CSV.
// Usage: node bench/sweep.mjs <speckle|scratches|blob> [trials=200] [QR level=M] [spare]
//   spare: leave finder patterns / timing / frame undamaged on both symbols, so only the
//          error-correcting codes are tested.
import fs from "node:fs";
import jsQR from "jsqr";
import qrcode from "qrcode-generator";
import { loadCodec } from "../web/cubetag.js";
import { makeLab, SWEEPS } from "../web/lab.js";

const [kind = "speckle", trials = "200", level = "M", spare = ""] = process.argv.slice(2);
const codec = await loadCodec(fs.readFileSync(new URL("../web/cubetag.wasm", import.meta.url)));
const payload = new TextEncoder().encode("https://tuebui.com/intuitive-information/ — error correction on the hypercube");
const lab = makeLab({ codec, jsQR, qrcode, payload, level });
const sw = SWEEPS[kind];
console.log(`# ${payload.length}-byte payload; QR v${lab.qr.version}-${level} ${lab.qr.size}x${lab.qr.size} (jsQR 1.4.0); CubeTag 34x34 (EgCyclic 1023,781); ${trials} trials; spareFinders=${spare === "spare"}`);
console.log("kind,level,qr_ok,qr_rs_ok,qr_erasures_ok,qr_erasures_wrong,cubetag_ok,cubetag_bit_errors_mean,cubetag_rejected,qr_wrong,qr_ms,cubetag_ms,cubetag_decode_ms");
for (const x of sw.levels) {
  const a = { qr: 0, rs: 0, gmd: 0, gwrong: 0, tag: 0, bits: 0, rej: 0, qwrong: 0, qms: 0, tms: 0, dms: 0 };
  for (let seed = 1; seed <= +trials; seed++) {
    const r = lab.run({ seed, ...sw.opts(x), spareFinders: spare === "spare" });
    a.qr += r.qr.ok; a.rs += r.qrErrors.ok; a.gmd += r.qrGmd.ok; a.gwrong += r.qrGmd.wrong; a.tag += r.tag.ok; a.bits += r.tag.bitErrors ?? 0; a.rej += r.tag.status === "rejected";
    a.qwrong += r.qr.wrong; a.qms += r.qr.ms; a.tms += r.tag.ms; a.dms += r.tag.decodeMs;
  }
  const t = +trials;
  console.log([kind, x, a.qr / t, a.rs / t, a.gmd / t, a.gwrong, a.tag / t, (a.bits / t).toFixed(1), a.rej, a.qwrong, (a.qms / t).toFixed(3), (a.tms / t).toFixed(3), (a.dms / t).toFixed(4)].join(","));
}
