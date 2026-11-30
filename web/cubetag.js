// CubeTag: one EgCyclic (1023, 781) codeword drawn as a 34 x 34 grid of modules.
//
// Layout: a solid dark frame one module thick, around a 32 x 32 data area (1024 cells).
// Codeword bit j sits at data cell PERM[j]; the one spare cell is always light.
// PERM is a fixed pseudo-random shuffle, so a scratch or a smudge hits bits scattered all
// over the codeword instead of a run of neighbours.
//
// Shared by the web page and the Node benchmark: no DOM access in this file.

export const N = 1023;
export const DATA = 32;
export const SIZE = DATA + 2;

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export { mulberry32 };

export const PERM = (() => {
  const p = Array.from({ length: DATA * DATA }, (_, i) => i);
  const rnd = mulberry32(0xc0be7a6);
  for (let i = p.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  return p;
})();

/** Loads the WebAssembly codec from bytes (Node) or a URL (browser). */
export async function loadCodec(source) {
  const bytes = typeof source === "string" ? await (await fetch(source)).arrayBuffer() : source;
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const x = instance.exports;
  const mem = () => new Uint8Array(x.memory.buffer);
  const inPtr = x.ct_in_ptr(), outPtr = x.ct_out_ptr();
  return {
    capacity: x.ct_capacity(),
    /** payload bytes -> Uint8Array(1023) of 0/1, or null if too long */
    encode(payload) {
      mem().set(payload, inPtr);
      const n = x.ct_encode(payload.length);
      return n < 0 ? null : mem().slice(outPtr, outPtr + n);
    },
    /**
     * Reed–Solomon errors-and-erasures decoding of one QR block, by the Rust crate `reed-solomon`
     * 0.2.1. Returns { bytes, errors } or null when 2*errors + erasures > nsym - margin.
     */
    rsDecode(block, nsym, erasures = [], margin = 0) {
      const m = mem();
      m.set(block, inPtr);
      m.set(erasures, inPtr + block.length);
      const e = x.rs_decode(block.length, nsym, erasures.length, margin);
      return e < 0 ? null : { bytes: mem().slice(outPtr, outPtr + block.length), errors: e };
    },
    /** Reed–Solomon encoding (data then nsym parity bytes), for tests. */
    rsEncode(data, nsym) {
      mem().set(data, inPtr);
      const n = x.rs_encode(data.length, nsym);
      return n < 0 ? null : mem().slice(outPtr, outPtr + n);
    },
    /** Uint8Array(1023) of 0/1 -> { status: "ok" | "failed" | "rejected", payload?, flips? } */
    decode(bits) {
      mem().set(bits, inPtr);
      const n = x.ct_decode();
      if (n === -1) return { status: "failed" };
      if (n === -2) return { status: "rejected" };
      return { status: "ok", payload: mem().slice(outPtr, outPtr + n), flips: x.ct_flips() };
    },
  };
}

/** Codeword bits -> SIZE*SIZE modules (1 = dark), row-major. */
export function layout(bits) {
  const m = new Uint8Array(SIZE * SIZE);
  for (let r = 0; r < SIZE; r++)
    for (let c = 0; c < SIZE; c++)
      if (r === 0 || c === 0 || r === SIZE - 1 || c === SIZE - 1) m[r * SIZE + c] = 1;
  for (let j = 0; j < N; j++) {
    const cell = PERM[j];
    m[(1 + Math.floor(cell / DATA)) * SIZE + 1 + (cell % DATA)] = bits[j];
  }
  return m;
}

/** Modules that only help to find the symbol (the frame), for the "spare the finders" option. */
export function structural(r, c) {
  return r === 0 || c === 0 || r === SIZE - 1 || c === SIZE - 1;
}

export function otsu(gray) {
  const hist = new Float64Array(256);
  for (const v of gray) hist[v]++;
  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  // Every threshold in a run of equally good ones splits the pixels the same way (e.g. anything
  // between 0 and 255 on a pure black-and-white image), so return the middle of the run.
  let sumB = 0, wB = 0, best = 0, lo = 127, hi = 127;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best * (1 + 1e-12)) { best = between; lo = hi = i; }
    else if (between >= best * (1 - 1e-12)) hi = i;
  }
  return (lo + hi) / 2 + 0.5;
}

/** Two passes of a 3 x 3 mean: removes pixel noise before the frame is located. */
function smooth(src, w, h) {
  let a = Uint8ClampedArray.from(src), b = new Uint8ClampedArray(w * h);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let s = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < w && yy < h) { s += a[yy * w + xx]; n++; }
          }
        b[y * w + x] = s / n;
      }
    [a, b] = [b, a];
  }
  return a;
}

function median(a) {
  if (!a.length) return NaN;
  const s = Float64Array.from(a).sort();
  return s[s.length >> 1];
}

/**
 * Reads a CubeTag from a grayscale image (Uint8ClampedArray, w*h) that shows it upright.
 * Smooths away pixel noise, finds the frame from the median first/last dark pixel of every row and column, then samples
 * the centre of every data cell. Returns { bits, box } or null.
 */
export function read(gray0, w, h) {
  const sm = smooth(gray0, w, h); // used only to find the frame
  const thr = otsu(sm);
  const dark = (x, y) => sm[y * w + x] < thr;
  const gray = gray0;
  const lefts = [], rights = [], tops = [], bottoms = [];
  for (let y = 0; y < h; y++) {
    let a = -1, b = -1;
    for (let x = 0; x < w; x++) if (dark(x, y)) { if (a < 0) a = x; b = x; }
    if (a >= 0) { lefts.push(a); rights.push(b); }
  }
  for (let x = 0; x < w; x++) {
    let a = -1, b = -1;
    for (let y = 0; y < h; y++) if (dark(x, y)) { if (a < 0) a = y; b = y; }
    if (a >= 0) { tops.push(a); bottoms.push(b); }
  }
  const L = median(lefts), R = median(rights) + 1, T = median(tops), B = median(bottoms) + 1;
  if (!(R - L > SIZE && B - T > SIZE)) return null;
  const mx = (R - L) / SIZE, my = (B - T) / SIZE;
  const rad = Math.max(0, Math.floor(Math.min(mx, my) * 0.2));
  const bits = new Uint8Array(N);
  for (let j = 0; j < N; j++) {
    const cell = PERM[j];
    const r = 1 + Math.floor(cell / DATA), c = 1 + (cell % DATA);
    const cx = Math.round(L + (c + 0.5) * mx), cy = Math.round(T + (r + 0.5) * my);
    let s = 0, n = 0;
    for (let dy = -rad; dy <= rad; dy++)
      for (let dx = -rad; dx <= rad; dx++) {
        const x = cx + dx, y = cy + dy;
        if (x >= 0 && y >= 0 && x < w && y < h) { s += gray[y * w + x]; n++; }
      }
    bits[j] = n && s / n < thr ? 1 : 0;
  }
  return { bits, box: { L, R, T, B } };
}
