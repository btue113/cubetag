// A second QR reader for the comparison, whose Reed–Solomon decoding can use erasures.
//
// jsQR corrects errors only. The Reed–Solomon decoding here is the Rust crate `reed-solomon`
// 0.2.1 (https://github.com/mersinvald/reed-solomon-rs, MIT), compiled into cubetag.wasm and
// reached through `codec.rsDecode`. It uses QR's field (x^8 + x^4 + x^3 + x^2 + 1) and generator
// roots (alpha^0, alpha^1, ...). This file only finds the bytes and picks the erasures: it
// samples the grey level of every module, rates each byte by its least certain module, and decodes each Reed–Solomon block by Forney's generalized
// minimum distance (GMD) method: decode as usual, and if that fails, try again with the 2, 4, ...
// least reliable bytes erased, keeping GMD_MARGIN parity bytes unused, until one succeeds. A Reed–Solomon block with p parity bytes fixes e errors and
// f erasures whenever 2e + f <= p, so well-placed erasures double what it can repair.
//
// The reader is told the symbol's position, size, level and mask, so it does not have to find
// them: that favours the QR code.

/** Parity bytes per block the erasure decoder keeps in reserve to catch wrong decodes. */
export const GMD_MARGIN = 2;

// ---------- QR structure ----------
// [count, total, data, count, total, data] per level L, M, Q, H; versions 1-10 (qrcode-generator's table)
const RS_BLOCKS = [
  [[1, 26, 19], [1, 26, 16], [1, 26, 13], [1, 26, 9]], // 1
  [[1, 44, 34], [1, 44, 28], [1, 44, 22], [1, 44, 16]], // 2
  [[1, 70, 55], [1, 70, 44], [2, 35, 17], [2, 35, 13]], // 3
  [[1, 100, 80], [2, 50, 32], [2, 50, 24], [4, 25, 9]], // 4
  [[1, 134, 108], [2, 67, 43], [2, 33, 15, 2, 34, 16], [2, 33, 11, 2, 34, 12]], // 5
  [[2, 86, 68], [4, 43, 27], [4, 43, 19], [4, 43, 15]], // 6
  [[2, 98, 78], [4, 49, 31], [2, 32, 14, 4, 33, 15], [4, 39, 13, 1, 40, 14]], // 7
  [[2, 121, 97], [2, 60, 38, 2, 61, 39], [4, 40, 18, 2, 41, 19], [4, 40, 14, 2, 41, 15]], // 8
  [[2, 146, 116], [3, 58, 36, 2, 59, 37], [4, 36, 16, 4, 37, 17], [4, 36, 12, 4, 37, 13]], // 9
  [[2, 86, 68, 2, 87, 69], [4, 69, 43, 1, 70, 44], [6, 43, 19, 2, 44, 20], [6, 43, 15, 2, 44, 16]], // 10
];

function blocksFor(version, level) {
  const row = RS_BLOCKS[version - 1]["LMQH".indexOf(level)];
  const out = [];
  for (let i = 0; i < row.length; i += 3) for (let k = 0; k < row[i]; k++) out.push({ total: row[i + 1], data: row[i + 2] });
  return out;
}

const MASKS = [
  (i, j) => (i + j) % 2 === 0,
  (i) => i % 2 === 0,
  (i, j) => j % 3 === 0,
  (i, j) => (i + j) % 3 === 0,
  (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0,
  (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
  (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0,
  (i, j) => (((i * j) % 3) + ((i + j) % 2)) % 2 === 0,
];

/** Data-module coordinates in reading order. */
function readingOrder(size, isFunction) {
  const order = [];
  let up = true;
  for (let j = size - 1; j > 0; j -= 2) {
    if (j === 6) j--;
    for (let count = 0; count < size; count++) {
      const i = up ? size - 1 - count : count;
      for (let col = 0; col < 2; col++) if (!isFunction(i, j - col)) order.push([i, j - col]);
    }
    up = !up;
  }
  return order;
}

/** Per-module (dark 0/1, reliability) -> blocks of { bytes, rel } (high-first, data then parity). */
function extractBlocks(sym, dark, rel, mask) {
  const { size, version, level, structural } = sym;
  const blocks = blocksFor(version, level);
  const total = blocks.reduce((s, b) => s + b.total, 0);
  const order = readingOrder(size, structural);
  const bytes = new Uint8Array(total), brel = new Float32Array(total).fill(Infinity);
  for (let k = 0; k < total * 8; k++) {
    const [i, j] = order[k];
    const bit = dark[i * size + j] ^ (MASKS[mask](i, j) ? 1 : 0);
    bytes[k >> 3] |= bit << (7 - (k & 7));
    brel[k >> 3] = Math.min(brel[k >> 3], rel[i * size + j]);
  }
  // de-interleave
  const out = blocks.map((b) => ({ ...b, bytes: new Uint8Array(b.total), rel: new Float32Array(b.total) }));
  let k = 0;
  const maxData = Math.max(...blocks.map((b) => b.data));
  for (let i = 0; i < maxData; i++) for (const b of out) if (i < b.data) { b.bytes[i] = bytes[k]; b.rel[i] = brel[k]; k++; }
  const ec = blocks[0].total - blocks[0].data;
  for (let i = 0; i < ec; i++) for (const b of out) { b.bytes[b.data + i] = bytes[k]; b.rel[b.data + i] = brel[k]; k++; }
  return out;
}

/** Byte-mode payload from the corrected data bytes. */
function parsePayload(data, version) {
  let pos = 0;
  const bits = (n) => { let v = 0; for (let i = 0; i < n; i++, pos++) v = (v << 1) | ((data[pos >> 3] >> (7 - (pos & 7))) & 1); return v; };
  if (bits(4) !== 0b0100) return null;
  const len = bits(version <= 9 ? 8 : 16);
  if (pos + 8 * len > data.length * 8) return null;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) out[i] = bits(8);
  return out;
}

/** Finds the mask of a clean symbol: the one whose blocks are all valid codewords. */
export function findMask(codec, sym) {
  const ones = new Float32Array(sym.size * sym.size).fill(1);
  for (let m = 0; m < 8; m++) {
    const blocks = extractBlocks(sym, sym.modules, ones, m);
    if (blocks.every((b) => codec.rsDecode(b.bytes, b.total - b.data)?.errors === 0)) return m;
  }
  throw new Error("no QR mask gives valid codewords");
}

/**
 * Reads a QR symbol drawn at a known place (quiet zone `quiet` modules, `px` pixels per module).
 * mode "errors": plain Reed–Solomon. mode "gmd": erasures of the least reliable bytes.
 * Returns the payload bytes or null.
 */
export function readQRWithErasures(codec, gray, w, sym, mask, { px, quiet, thr, mode, margin = GMD_MARGIN }) {
  const { size } = sym;
  const dark = new Uint8Array(size * size), rel = new Float32Array(size * size);
  const rad = Math.max(0, Math.floor(px * 0.2));
  for (let r = 0; r < size; r++)
    for (let c = 0; c < size; c++) {
      const cx = Math.round((quiet + c + 0.5) * px), cy = Math.round((quiet + r + 0.5) * px);
      let s = 0, n = 0;
      for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) { s += gray[(cy + dy) * w + cx + dx]; n++; }
      const v = s / n;
      dark[r * size + c] = v < thr ? 1 : 0;
      rel[r * size + c] = Math.abs(v - thr);
    }
  const blocks = extractBlocks(sym, dark, rel, mask);
  const data = [];
  for (const b of blocks) {
    const nsym = b.total - b.data;
    let fixed = null;
    if (mode === "gmd") {
      const order = Array.from(b.rel.keys()).sort((x, y) => b.rel[x] - b.rel[y]);
      // f = 0 is a plain decode at full strength, as any QR reader does; the margin applies only
      // when erasures are guessed, since that is where wrong decodes come from.
      fixed = codec.rsDecode(b.bytes, nsym);
      for (let f = 2; f <= nsym - margin && !fixed; f += 2) fixed = codec.rsDecode(b.bytes, nsym, order.slice(0, f), margin);
    } else fixed = codec.rsDecode(b.bytes, nsym);
    if (!fixed) return null;
    data.push(...fixed.bytes.subarray(0, b.data));
  }
  return parsePayload(Uint8Array.from(data), sym.version);
}
