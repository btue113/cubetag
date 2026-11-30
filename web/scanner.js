// Finds and reads a CubeTag in a camera frame, with OpenCV.js doing the image work.
//
// 1. Grey, blur, adaptive threshold (copes with uneven light).
// 2. Contours -> convex quadrilaterals, largest first: the CubeTag's solid frame is one.
// 3. For each candidate: warp the quadrilateral to a square with a white margin and read its
//    cells with the ordinary CubeTag reader (cubetag.js). Then decode the cells in each of the 4
//    orientations (smudge marking included); the CRC-16 inside the payload picks the right one.
//
// No DOM access: `cv` (OpenCV.js) and `codec` (cubetag.wasm) are passed in, so this also runs in
// Node for the tests.

import { SIZE, readCells, cellsToBits, decodeRead } from "./cubetag.js";

const PX = 8; // pixels per module in the straightened image
const MARGIN = 2 * PX;
const SIDE = SIZE * PX + 2 * MARGIN;
const MAX_DETECT_WIDTH = 960;
const MAX_CANDIDATES = 6;

/**
 * Waits until OpenCV.js has finished loading and returns { cv }. The Emscripten module is
 * "thenable", so it must never be awaited or returned from an async function directly: the
 * Promise machinery would keep adopting it and never settle. Instead, wait for `cv.Mat` to exist.
 */
export async function readyOpenCV(mod, timeoutMs = 60000) {
  const start = Date.now();
  while (!mod.Mat) {
    if (Date.now() - start > timeoutMs) throw new Error("OpenCV.js did not load");
    await new Promise((r) => setTimeout(r, 30));
  }
  return { cv: mod };
}

/** Orders 4 points clockwise from the top-left corner (smallest x + y). */
function orderCorners(pts) {
  const cx = pts.reduce((s, p) => s + p[0], 0) / 4, cy = pts.reduce((s, p) => s + p[1], 0) / 4;
  const byAngle = pts.slice().sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let start = 0;
  byAngle.forEach((p, i) => { if (p[0] + p[1] < byAngle[start][0] + byAngle[start][1]) start = i; });
  return [0, 1, 2, 3].map((k) => byAngle[(start + k) % 4]);
}

export function makeScanner(cv, codec) {
  /** Convex quadrilaterals in a greyscale Mat, largest first, in that Mat's pixel coordinates. */
  function findQuads(gray) {
    const blur = new cv.Mat(), bin = new cv.Mat(), contours = new cv.MatVector(), hier = new cv.Mat();
    const quads = [];
    try {
      cv.GaussianBlur(gray, blur, new cv.Size(5, 5), 0);
      const block = Math.max(11, (Math.round(Math.min(gray.cols, gray.rows) / 16) | 1));
      cv.adaptiveThreshold(blur, bin, 255, cv.ADAPTIVE_THRESH_MEAN_C, cv.THRESH_BINARY_INV, block, 7);
      cv.findContours(bin, contours, hier, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
      const minArea = 0.01 * gray.cols * gray.rows;
      for (let i = 0; i < contours.size(); i++) {
        const c = contours.get(i);
        const area = cv.contourArea(c);
        if (area >= minArea) {
          const approx = new cv.Mat();
          cv.approxPolyDP(c, approx, 0.03 * cv.arcLength(c, true), true);
          if (approx.rows === 4 && cv.isContourConvex(approx)) {
            const d = approx.data32S;
            quads.push({ area, pts: orderCorners([[d[0], d[1]], [d[2], d[3]], [d[4], d[5]], [d[6], d[7]]]) });
          }
          approx.delete();
        }
        c.delete();
      }
    } finally {
      blur.delete(); bin.delete(); contours.delete(); hier.delete();
    }
    return quads.sort((a, b) => b.area - a.area).slice(0, MAX_CANDIDATES);
  }

  /** Warps the quadrilateral `pts` (clockwise from the symbol's top-left) to an upright square. */
  function straighten(gray, pts) {
    const o = MARGIN, e = MARGIN + SIZE * PX;
    const src = cv.matFromArray(4, 1, cv.CV_32FC2, pts.flat());
    const dst = cv.matFromArray(4, 1, cv.CV_32FC2, [o, o, e, o, e, e, o, e]);
    const M = cv.getPerspectiveTransform(src, dst);
    const out = new cv.Mat();
    cv.warpPerspective(gray, out, M, new cv.Size(SIDE, SIDE), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(255));
    const pixels = Uint8ClampedArray.from(out.data);
    src.delete(); dst.delete(); M.delete(); out.delete();
    return pixels;
  }

  /**
   * Scans one RGBA frame ({ data, width, height }, e.g. ImageData).
   * Returns { found: [quads tried], hit: { payload, quad, rotation, flips, usedErasures, straightened } | null }.
   */
  function scan(frame) {
    const rgba = cv.matFromImageData(frame);
    const gray = new cv.Mat();
    cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY);
    rgba.delete();
    try {
      const scale = Math.min(1, MAX_DETECT_WIDTH / gray.cols);
      let quads;
      if (scale < 1) {
        const small = new cv.Mat();
        cv.resize(gray, small, new cv.Size(Math.round(gray.cols * scale), Math.round(gray.rows * scale)), 0, 0, cv.INTER_AREA);
        quads = findQuads(small).map((q) => ({ ...q, pts: q.pts.map(([x, y]) => [x / scale, y / scale]) }));
        small.delete();
      } else quads = findQuads(gray);

      let tried = 0;
      for (const quad of quads) {
        tried++;
        const straightened = straighten(gray, quad.pts);
        const rc = readCells(straightened, SIDE, SIDE);
        if (!rc) continue;
        for (let rotation = 0; rotation < 4; rotation++) {
          const dec = decodeRead(codec, cellsToBits(rc.cells, rotation));
          if (dec.status === "ok")
            return { found: quads, tried, hit: { payload: dec.payload, quad, rotation, flips: dec.flips, usedErasures: dec.usedErasures, straightened, side: SIDE } };
        }
      }
      return { found: quads, tried, hit: null };
    } finally {
      gray.delete();
    }
  }

  return { scan };
}
