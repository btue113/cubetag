// One damage trial: the same payload as a QR code and as a CubeTag, the same damage, two readers.
// Used by the web page and by bench/sweep.mjs, so the page and the published numbers agree.

import { layout, SIZE, read, structural, otsu } from "./cubetag.js";
import { findMask, readQRWithErasures } from "./qrrs.js";
import { makeQR, readQR } from "./qr.js";
import { render, damage, QUIET } from "./damage.js";

export const PX = 6; // pixels per module, for both symbols

const same = (a, b) => !!a && a.length === b.length && a.every((v, i) => v === b[i]);

export function makeLab({ codec, jsQR, qrcode, payload, level }) {
  const qr = makeQR(qrcode, payload, level);
  const tagBits = codec.encode(payload);
  if (!tagBits) throw new Error(`CubeTag holds at most ${codec.capacity} bytes`);
  const tag = layout(tagBits);
  const mask = findMask(codec, qr); // the reader is told the mask, as if the format bits read perfectly

  /** opts: damage options (see damage.js) plus { spareFinders } */
  function run(opts) {
    const qImg = damage(render(qr.modules, qr.size, PX), qr.size, PX, { ...opts, spare: opts.spareFinders ? qr.structural : null });
    let t0 = performance.now();
    const qOut = readQR(jsQR, qImg.gray, qImg.w, qImg.h);
    const qMs = performance.now() - t0;
    const qrOwn = (mode) => {
      const t = performance.now();
      const out = readQRWithErasures(codec, qImg.gray, qImg.w, qr, mask, { px: PX, quiet: QUIET, thr: otsu(qImg.gray), mode });
      return { ok: same(out, payload), wrong: !!out && !same(out, payload), ms: performance.now() - t };
    };
    const qrErrors = qrOwn("errors"), qrGmd = qrOwn("gmd");

    const tImg = damage(render(tag, SIZE, PX), SIZE, PX, { ...opts, spare: opts.spareFinders ? structural : null });
    t0 = performance.now();
    const rd = read(tImg.gray, tImg.w, tImg.h);
    const t1 = performance.now();
    const dec = rd ? codec.decode(rd.bits) : { status: "failed" };
    const t2 = performance.now();
    return {
      qr: { ok: same(qOut, payload), wrong: !!qOut && !same(qOut, payload), ms: qMs, img: qImg },
      qrErrors,
      qrGmd,
      tag: {
        ok: dec.status === "ok" && same(dec.payload, payload),
        status: dec.status,
        flips: dec.flips ?? 0,
        bitErrors: rd ? rd.bits.reduce((s, v, i) => s + (v !== tagBits[i]), 0) : null,
        ms: t2 - t0,
        decodeMs: t2 - t1,
        img: tImg,
      },
    };
  }
  return { qr, tag, tagBits, run };
}

/** Damage sweeps shown on the page and in the README. */
export const SWEEPS = {
  speckle: { label: "Spots (% of area)", fmt: (x) => `${+(x * 100).toFixed(1)}%`, levels: [0, 0.01, 0.02, 0.03, 0.04, 0.05, 0.06, 0.08], opts: (x) => ({ speckle: x, spot: 0.6 }) },
  scratches: { label: "Scratches", fmt: (x) => `${x}`, levels: [0, 2, 4, 6, 8, 10, 12, 15], opts: (x) => ({ scratches: x, scratchWidth: 0.4 }) },
  blob: { label: "One smudge (% of area)", fmt: (x) => `${+(x * 100).toFixed(1)}%`, levels: [0, 0.02, 0.04, 0.06, 0.08, 0.1, 0.12, 0.15], opts: (x) => ({ blob: x }) },
};
