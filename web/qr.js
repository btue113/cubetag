// Standard QR codes for comparison, made with qrcode-generator and read with jsQR.
// Both libraries are passed in, so this file runs in the browser and in Node.

const ALIGN = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

/** Smallest QR (byte mode) holding `payload` at error-correction `level` ("L", "M", "Q", "H"). */
export function makeQR(qrcode, payload, level) {
  const q = qrcode(0, level);
  q.addData(String.fromCharCode(...payload), "Byte"); // one char per byte: no re-encoding
  q.make();
  const size = q.getModuleCount();
  const m = new Uint8Array(size * size);
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) m[r * size + c] = q.isDark(r, c) ? 1 : 0;
  const version = (size - 17) / 4;
  return { size, version, level, modules: m, structural: qrStructural(version) };
}

/** Function patterns: finders with separators, timing, alignment, format and version areas. */
export function qrStructural(version) {
  const size = 17 + 4 * version;
  const pos = version <= 10 ? ALIGN[version] : [];
  return (r, c) => {
    const inFinder = (r0, c0) => r >= r0 && r < r0 + 8 && c >= c0 && c < c0 + 8;
    if (inFinder(0, 0) || inFinder(0, size - 8) || inFinder(size - 8, 0)) return true;
    if (r === 6 || c === 6) return true;
    if ((r === 8 && (c <= 8 || c >= size - 8)) || (c === 8 && (r <= 8 || r >= size - 8))) return true;
    if (version >= 7 && ((r < 6 && c >= size - 11) || (c < 6 && r >= size - 11))) return true;
    for (const ar of pos) for (const ac of pos) {
      if ((ar === 6 && ac === 6) || (ar === 6 && ac === size - 7) || (ar === size - 7 && ac === 6)) continue;
      if (Math.abs(r - ar) <= 2 && Math.abs(c - ac) <= 2) return true;
    }
    return false;
  };
}

/** Runs jsQR on a grayscale image; returns the payload bytes or null. */
export function readQR(jsQR, gray, w, h) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[4 * i] = rgba[4 * i + 1] = rgba[4 * i + 2] = gray[i];
    rgba[4 * i + 3] = 255;
  }
  const res = jsQR(rgba, w, h, { inversionAttempts: "dontInvert" });
  return res ? Uint8Array.from(res.binaryData) : null;
}
