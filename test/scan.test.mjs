// node test/scan.test.mjs — runs the camera scanner on synthetic photos of a CubeTag:
// perspective tilt, any of 4 rotations, uneven light, blur, sensor noise, and optionally a smudge.
import fs from "node:fs";
import assert from "node:assert/strict";
import cvModule from "@techstark/opencv-js";
import { loadCodec, layout, SIZE, mulberry32 } from "../web/cubetag.js";
import { render, damage } from "../web/damage.js";
import { readyOpenCV, makeScanner } from "../web/scanner.js";

const { cv } = await readyOpenCV(cvModule);
const codec = await loadCodec(fs.readFileSync(new URL("../web/cubetag.wasm", import.meta.url)));
const scanner = makeScanner(cv, codec);
const payload = new TextEncoder().encode("https://tuebui.com/intuitive-information/ — error correction on the hypercube");
const modules = layout(codec.encode(payload));
const same = (a, b) => a && a.length === b.length && a.every((v, i) => v === b[i]);

/** A W x H "photo" of the symbol. */
function photo(seed, { W = 960, H = 720, tilt = 0.18, smudge = 0 } = {}) {
  const rnd = mulberry32(seed);
  const px = 6;
  const sym = render(modules, SIZE, px); // includes a 4-module white quiet zone
  if (smudge) damage(sym, SIZE, px, { seed, blob: smudge });
  const src = cv.matFromArray(sym.h, sym.w, cv.CV_8UC1, Array.from(sym.gray));
  // destination: a square of side s centred in the frame, corners jittered (tilt), rotated by k*90
  const s = Math.min(W, H) * (0.45 + 0.3 * rnd());
  const cx = W / 2 + (rnd() - 0.5) * (W - s) * 0.6, cy = H / 2 + (rnd() - 0.5) * (H - s) * 0.6;
  let corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [cx + (x * s) / 2 + (rnd() - 0.5) * tilt * s, cy + (y * s) / 2 + (rnd() - 0.5) * tilt * s]);
  const k = Math.floor(rnd() * 4);
  corners = [0, 1, 2, 3].map((i) => corners[(i + k) % 4]);
  const M = cv.getPerspectiveTransform(
    cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, sym.w, 0, sym.w, sym.h, 0, sym.h]),
    cv.matFromArray(4, 1, cv.CV_32FC2, corners.flat()));
  const out = new cv.Mat();
  cv.warpPerspective(src, out, M, new cv.Size(W, H), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(150));
  cv.GaussianBlur(out, out, new cv.Size(3, 3), 0);
  // uneven light: a gradient from 55% to 100% brightness, plus sensor noise
  const a = rnd() * 2 * Math.PI, data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const light = 0.55 + 0.45 * (0.5 + 0.5 * Math.cos(a) * (x / W - 0.5) * 2 * 0.5 + 0.5 * Math.sin(a) * (y / H - 0.5));
      const g = Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd()) * 8;
      const v = out.data[y * W + x] * light + g;
      data[4 * (y * W + x)] = data[4 * (y * W + x) + 1] = data[4 * (y * W + x) + 2] = v;
      data[4 * (y * W + x) + 3] = 255;
    }
  src.delete(); M.delete(); out.delete();
  return { data, width: W, height: H };
}

for (const [label, opts, need] of [["tilted, rotated, uneven light", {}, 0.95], ["plus a 6% smudge", { smudge: 0.06 }, 0.9]]) {
  let ok = 0;
  const trials = 40, times = [];
  for (let seed = 1; seed <= trials; seed++) {
    const frame = photo(seed, opts);
    const t = performance.now();
    const { hit } = scanner.scan(frame);
    times.push(performance.now() - t);
    if (hit && same(hit.payload, payload)) ok++;
  }
  times.sort((a, b) => a - b);
  console.log(`${label}: ${ok}/${trials} read; scan time median ${times[trials >> 1].toFixed(1)} ms, slowest ${times[trials - 1].toFixed(1)} ms`);
  assert.ok(ok >= need * trials, `${label}: only ${ok}/${trials}`);
}
process.exit(0); // OpenCV.js keeps the event loop alive
