import { loadCodec } from "./cubetag.js";
import { readyOpenCV, makeScanner } from "./scanner.js";

const $ = (id) => document.getElementById(id);
const WINDOW = 60; // frames in the rolling success rate
const MAX_W = 960; // frames are scaled down to at most this width before reading

const codec = await loadCodec("cubetag.wasm");
$("status").textContent = "Loading OpenCV.js (about 3 MB compressed, once)…";
while (!window.cv) await new Promise((r) => setTimeout(r, 50));
const { cv } = await readyOpenCV(window.cv);
const scanner = makeScanner(cv, codec);
$("start").disabled = false;
$("start").textContent = "Start camera";
$("status").textContent = "";

const video = $("video"), overlay = $("overlay");
const work = document.createElement("canvas");
const wctx = work.getContext("2d", { willReadFrequently: true });
const history = [];
let frames = 0, fpsStart = performance.now();
const decoder = new TextDecoder();

$("start").addEventListener("click", async () => {
  $("start").disabled = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    video.srcObject = stream;
    await video.play();
    $("msg").hidden = true;
    $("start").textContent = "Camera on";
    requestAnimationFrame(tick);
  } catch (e) {
    $("msg").textContent = `No camera: ${e.message}. The page needs HTTPS (or localhost) and camera permission.`;
    $("start").disabled = false;
  }
});

function tick() {
  if (video.readyState >= 2 && video.videoWidth) processFrame();
  requestAnimationFrame(tick);
}

function processFrame() {
  const scale = Math.min(1, MAX_W / video.videoWidth);
  const w = Math.round(video.videoWidth * scale), h = Math.round(video.videoHeight * scale);
  if (work.width !== w) { work.width = w; work.height = h; overlay.width = w; overlay.height = h; }
  wctx.drawImage(video, 0, 0, w, h);
  const frame = wctx.getImageData(0, 0, w, h);

  let t = performance.now();
  const tag = scanner.scan(frame);
  const tagMs = performance.now() - t;
  t = performance.now();
  const qr = window.jsQR(frame.data, w, h, { inversionAttempts: "dontInvert" });
  const qrMs = performance.now() - t;

  history.push({ tag: !!tag.hit, qr: !!qr });
  if (history.length > WINDOW) history.shift();
  frames++;
  draw(tag, qr);
  report(tag, tagMs, qr, qrMs);
}

function poly(ctx, pts, color, width) {
  ctx.strokeStyle = color; ctx.lineWidth = width;
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath(); ctx.stroke();
}

function draw(tag, qr) {
  const ctx = overlay.getContext("2d");
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  for (const q of tag.found) poly(ctx, q.pts, "rgba(255,255,255,0.35)", 1);
  if (tag.hit) poly(ctx, tag.hit.quad.pts, "#e0559a", 4);
  if (qr) {
    const l = qr.location;
    poly(ctx, [l.topLeftCorner, l.topRightCorner, l.bottomRightCorner, l.bottomLeftCorner].map((p) => [p.x, p.y]), "#5592e6", 4);
  }
  if (tag.hit) {
    const s = tag.hit.side, c = $("straight").getContext("2d"), img = c.createImageData(s, s);
    for (let i = 0; i < s * s; i++) { img.data[4 * i] = img.data[4 * i + 1] = img.data[4 * i + 2] = tag.hit.straightened[i]; img.data[4 * i + 3] = 255; }
    c.putImageData(img, 0, 0);
  }
}

const pct = (key) => `${Math.round((100 * history.filter((h) => h[key]).length) / history.length)}%`;

function report(tag, tagMs, qr, qrMs) {
  for (const el of document.querySelectorAll(".win")) el.textContent = history.length;
  $("tagRate").textContent = pct("tag");
  $("qrRate").textContent = pct("qr");
  if (tag.hit) {
    $("tagText").textContent = decoder.decode(tag.hit.payload);
    $("tagMeta").textContent = `${tag.hit.flips} bits corrected${tag.hit.usedErasures ? ", smudge read as unknown" : ""}; ${tagMs.toFixed(0)} ms this frame`;
  } else $("tagMeta").textContent = `not read this frame; ${tagMs.toFixed(0)} ms`;
  if (qr) {
    $("qrText").textContent = qr.data;
    $("qrMeta").textContent = `${qrMs.toFixed(0)} ms this frame`;
  } else $("qrMeta").textContent = `not read this frame; ${qrMs.toFixed(0)} ms`;
  const now = performance.now();
  if (now - fpsStart > 1000) {
    $("fps").textContent = ((frames * 1000) / (now - fpsStart)).toFixed(1);
    frames = 0; fpsStart = now;
  }
}
