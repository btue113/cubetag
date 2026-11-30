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
     * Uint8Array(1023) of 0/1, and optionally Uint8Array(1023) of erasure flags (1 = unknown)
     * -> { status: "ok" | "failed" | "rejected", payload?, flips? }
     */
    decode(bits, erased) {
      const m = mem();
      m.set(bits, inPtr);
      if (erased) m.set(erased, inPtr + N);
      else m.fill(0, inPtr + N, inPtr + 2 * N);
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

function otsu(gray) {
  const hist = new Float64Array(256);
  for (const v of gray) hist[v]++;
  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, thr = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; thr = i; }
  }
  return thr + 0.5;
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
 * Smooths away pixel noise, finds the frame from the median first/last dark pixel of every row
 * and column, then samples the centre of every data cell, and marks smudged cells.
 * Returns { bits, erased, box } or null.
 */
export function read(gray, w, h) {
  const rc = readCells(gray, w, h);
  return rc && { ...cellsToBits(rc.cells, 0), box: rc.box };
}

/**
 * Cells (1 = dark) of the 32 x 32 data area turned by `rotation` quarter turns, as codeword bits
 * and smudge erasures. Lets a scanner try all four orientations from one reading.
 */
export function cellsToBits(cells, rotation) {
  let g = cells;
  for (let k = 0; k < rotation; k++) {
    const t = new Uint8Array(DATA * DATA);
    for (let r = 0; r < DATA; r++) for (let c = 0; c < DATA; c++) t[c * DATA + (DATA - 1 - r)] = g[r * DATA + c];
    g = t;
  }
  const smudged = findSmudges(g);
  const bits = new Uint8Array(N), erased = new Uint8Array(N);
  for (let j = 0; j < N; j++) {
    bits[j] = g[PERM[j]];
    erased[j] = smudged[PERM[j]];
  }
  return { bits, erased };
}

/** The sampling half of `read`: returns { cells, box } or null. */
export function readCells(gray0, w, h) {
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
  const cells = new Uint8Array(DATA * DATA); // data area, row-major: 1 = dark
  for (let cell = 0; cell < DATA * DATA; cell++) {
    const r = 1 + Math.floor(cell / DATA), c = 1 + (cell % DATA);
    const cx = Math.round(L + (c + 0.5) * mx), cy = Math.round(T + (r + 0.5) * my);
    let s = 0, n = 0;
    for (let dy = -rad; dy <= rad; dy++)
      for (let dx = -rad; dx <= rad; dx++) {
        const x = cx + dx, y = cy + dy;
        if (x >= 0 && y >= 0 && x < w && y < h) { s += gray[y * w + x]; n++; }
      }
    cells[cell] = n && s / n < thr ? 1 : 0;
  }
  return { cells, box: { L, R, T, B } };
}

/**
 * Decodes what `read` returned: first as plain bits, and only if that fails, again with the
 * smudged cells as erasures. Solid blocks also occur by chance in undamaged data, and marking
 * those cells unknown would waste correction power, so the erasures are a second attempt. The
 * CRC-16 rejects a wrong answer from either attempt.
 */
export function decodeRead(codec, rd) {
  const plain = codec.decode(rd.bits);
  if (plain.status === "ok" || !rd.erased.some((v) => v)) return { ...plain, usedErasures: false };
  const second = codec.decode(rd.bits, rd.erased);
  return second.status === "ok" ? { ...second, usedErasures: true } : { ...plain, usedErasures: false };
}

/** Side of the solid square that marks a smudge, in modules. */
export const SMUDGE_BLOCK = 4;

/**
 * Marks data cells covered by a solid SMUDGE_BLOCK x SMUDGE_BLOCK block of one colour. The data
 * is a shuffled codeword, so such blocks are rare (a 4 x 4 window is solid with probability
 * 2/65536), while a smudge or a patch of glare is made of them. Marked cells are passed to the
 * decoder as erasures: unknown, rather than guessed.
 */
export function findSmudges(cells) {
  const k = SMUDGE_BLOCK, out = new Uint8Array(DATA * DATA);
  for (let r0 = 0; r0 + k <= DATA; r0++)
    for (let c0 = 0; c0 + k <= DATA; c0++) {
      const v = cells[r0 * DATA + c0];
      let solid = true;
      for (let r = r0; r < r0 + k && solid; r++)
        for (let c = c0; c < c0 + k; c++) if (cells[r * DATA + c] !== v) { solid = false; break; }
      if (solid) for (let r = r0; r < r0 + k; r++) out.fill(1, r * DATA + c0, r * DATA + c0 + k);
    }
  return out;
}
