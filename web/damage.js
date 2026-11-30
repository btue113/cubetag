// Renders a grid of modules to a grayscale image and damages it.
// Damage is measured in module units, so a QR code and a CubeTag drawn with the same module
// size get physically the same spots, scratches and smudges for the same seed.

import { mulberry32 } from "./cubetag.js";

export const QUIET = 4; // modules of white margin, as the QR standard asks

export function render(modules, size, px) {
  const w = (size + 2 * QUIET) * px;
  const gray = new Uint8ClampedArray(w * w).fill(255);
  for (let r = 0; r < size; r++)
    for (let c = 0; c < size; c++)
      if (modules[r * size + c])
        for (let y = 0; y < px; y++)
          gray.fill(0, ((QUIET + r) * px + y) * w + (QUIET + c) * px, ((QUIET + r) * px + y) * w + (QUIET + c + 1) * px);
  return { gray, w, h: w };
}

/**
 * Damages `img` in place.
 * opts: { seed, speckle (fraction of the symbol area hit by spots), spot (spot diameter, modules),
 *         scratches (count), scratchWidth (modules), blob (fraction of the symbol area),
 *         noise (gray-level sigma), blur (pixels), spare: (r, c) => bool }
 * `spare` marks modules (finders, timing, frame) that damage must leave alone.
 */
export function damage(img, size, px, opts) {
  const { gray, w, h } = img;
  const rnd = mulberry32(opts.seed ?? 1);
  const o = QUIET * px, side = size * px;
  const spare = opts.spare;
  const paint = (x, y, v) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    if (spare) {
      const r = Math.floor((y - o) / px), c = Math.floor((x - o) / px);
      if (r >= 0 && c >= 0 && r < size && c < size && spare(r, c)) return;
    }
    gray[y * w + x] = v;
  };
  const disk = (cx, cy, rad, v) => {
    for (let y = Math.floor(cy - rad); y <= Math.ceil(cy + rad); y++)
      for (let x = Math.floor(cx - rad); x <= Math.ceil(cx + rad); x++)
        if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= rad * rad) paint(x, y, v);
  };
  const ink = () => (rnd() < 0.5 ? 0 : 255);

  if (opts.speckle > 0) {
    const rad = ((opts.spot ?? 0.6) * px) / 2;
    const count = Math.round((opts.speckle * side * side) / (Math.PI * rad * rad));
    for (let i = 0; i < count; i++) disk(o + rnd() * side, o + rnd() * side, rad, ink());
  }
  for (let i = 0; i < (opts.scratches ?? 0); i++) {
    const a = rnd() * Math.PI, cx = o + rnd() * side, cy = o + rnd() * side;
    const len = side * (0.3 + 0.5 * rnd()), half = ((opts.scratchWidth ?? 0.4) * px) / 2, v = ink();
    const dx = Math.cos(a), dy = Math.sin(a);
    for (let t = -len / 2; t <= len / 2; t += 0.5) disk(cx + t * dx, cy + t * dy, Math.max(half, 0.5), v);
  }
  if (opts.blob > 0) {
    const rad = Math.sqrt((opts.blob * side * side) / Math.PI);
    disk(o + rad + rnd() * Math.max(0, side - 2 * rad), o + rad + rnd() * Math.max(0, side - 2 * rad), rad, opts.blobInk === false ? 255 : 0);
  }
  if (opts.blur > 0) boxBlur(gray, w, h, Math.round(opts.blur));
  if (opts.noise > 0)
    for (let i = 0; i < gray.length; i++) {
      const g = Math.sqrt(-2 * Math.log(rnd() || 1e-12)) * Math.cos(2 * Math.PI * rnd());
      gray[i] = gray[i] + g * opts.noise;
    }
  return img;
}

function boxBlur(gray, w, h, r) {
  const tmp = new Float32Array(w * h);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let s = 0, n = 0;
        for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w) { s += gray[y * w + xx]; n++; } }
        tmp[y * w + x] = s / n;
      }
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let s = 0, n = 0;
        for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < h) { s += tmp[yy * w + x]; n++; } }
        gray[y * w + x] = s / n;
      }
  }
}
