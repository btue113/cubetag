// node test/qrrs.test.mjs — checks the Reed–Solomon crate through the WebAssembly module, and the
// QR reader that feeds it.
import fs from "node:fs";
import assert from "node:assert/strict";
import qrcode from "qrcode-generator";
import { findMask, readQRWithErasures } from "../web/qrrs.js";
import { loadCodec, mulberry32, otsu } from "../web/cubetag.js";
import { makeQR } from "../web/qr.js";
import { render, QUIET } from "../web/damage.js";

const codec = await loadCodec(fs.readFileSync(new URL("../web/cubetag.wasm", import.meta.url)));
const rnd = mulberry32(7);
let ok = 0, failed = 0, miscorrected = 0;
for (let t = 0; t < 3000; t++) {
  const k = 10 + Math.floor(rnd() * 100), nsym = 2 + Math.floor(rnd() * 30);
  const data = Uint8Array.from({ length: k }, () => Math.floor(rnd() * 256));
  const cw = codec.rsEncode(data, nsym), n = cw.length;
  const f = Math.floor(rnd() * (nsym + 1)), e = Math.floor(rnd() * (Math.floor((nsym - f) / 2) + 1));
  const idx = Array.from({ length: n }, (_, i) => i).sort(() => rnd() - 0.5);
  const rx = Uint8Array.from(cw);
  const er = idx.slice(0, f);
  for (const i of er) if (rnd() < 0.7) rx[i] ^= 1 + Math.floor(rnd() * 255);
  for (const i of idx.slice(f, f + e)) rx[i] ^= 1 + Math.floor(rnd() * 255);
  const out = codec.rsDecode(rx, nsym, er);
  assert.ok(out, `decode failed: n=${n} nsym=${nsym} f=${f} e=${e}`);
  assert.deepEqual(out.bytes, cw);
  assert.equal(out.errors, e);
  ok++;
  // past the bound with no erasures: must fail or miscorrect, never crash
  const rx2 = Uint8Array.from(cw);
  for (const i of idx.slice(0, Math.floor(nsym / 2) + 1)) rx2[i] ^= 1 + Math.floor(rnd() * 255);
  const out2 = codec.rsDecode(rx2, nsym);
  if (out2) { miscorrected++; assert.notDeepEqual(out2.bytes, cw); } else failed++;
}
console.log(`reed-solomon crate: ${ok} decodes with 2e+f <= nsym all correct; past the bound ${failed} failed, ${miscorrected} miscorrected`);

const payload = new TextEncoder().encode("https://tuebui.com/intuitive-information/ — error correction on the hypercube");
for (const level of ["L", "M", "Q", "H"]) {
  const sym = makeQR(qrcode, payload, level);
  const mask = findMask(codec, sym);
  const img = render(sym.modules, sym.size, 6);
  for (const mode of ["errors", "gmd"]) {
    const got = readQRWithErasures(codec, img.gray, img.w, sym, mask, { px: 6, quiet: QUIET, thr: otsu(img.gray), mode });
    assert.deepEqual(got, payload, `clean read v${sym.version}-${level} ${mode}`);
  }
  console.log(`QR v${sym.version}-${level}: mask ${mask}, clean read ok`);
}
