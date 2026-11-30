import { loadCodec, SIZE } from "./cubetag.js";
import { makeLab, SWEEPS } from "./lab.js";

const $ = (id) => document.getElementById(id);
const wasmUrl = "cubetag.wasm";
const codec = await loadCodec(wasmUrl);
const wasmBytes = (await (await fetch(wasmUrl)).arrayBuffer()).byteLength;
$("wasmSize").textContent = `${Math.round(wasmBytes / 1024)} KB`;
$("cap").textContent = codec.capacity;

let seed = 1;
let lab = null;

function rebuild() {
  const payload = new TextEncoder().encode($("text").value);
  $("bytes").textContent = payload.length;
  try {
    lab = makeLab({ codec, jsQR: window.jsQR, qrcode: window.qrcode, payload, level: $("level").value });
  } catch (e) {
    lab = null;
    $("qrVerdict").textContent = $("tagVerdict").textContent = e.message;
    return;
  }
  const { qr } = lab;
  $("qrSpec").textContent = `Version ${qr.version}-${qr.level}: ${qr.size} × ${qr.size} = ${qr.size * qr.size} modules`;
  $("tagSpec").textContent = `EgCyclic (1023, 781): ${SIZE} × ${SIZE} = ${SIZE * SIZE} modules`;
  update();
}

function damageOpts() {
  return {
    seed,
    speckle: +$("speckle").value, spot: 0.6,
    scratches: +$("scratches").value, scratchWidth: 0.4,
    blob: +$("blob").value,
    blur: +$("blur").value,
    spareFinders: $("spare").checked,
  };
}

function draw(canvas, img) {
  canvas.width = img.w; canvas.height = img.h;
  const ctx = canvas.getContext("2d");
  const data = ctx.createImageData(img.w, img.h);
  for (let i = 0; i < img.gray.length; i++) {
    data.data[4 * i] = data.data[4 * i + 1] = data.data[4 * i + 2] = img.gray[i];
    data.data[4 * i + 3] = 255;
  }
  ctx.putImageData(data, 0, 0);
}

const ms = (x) => (x < 1 ? `${(x * 1000).toFixed(0)} µs` : `${x.toFixed(1)} ms`);

function update() {
  for (const k of ["speckle", "blob"]) $(k + "Out").textContent = `${+($(k).value * 100).toFixed(1)}% of area`;
  $("scratchesOut").textContent = $("scratches").value;
  $("blurOut").textContent = `${$("blur").value} px`;
  $("seed").textContent = seed;
  if (!lab) return;
  const r = lab.run(damageOpts());
  draw($("qrCanvas"), r.qr.img);
  draw($("tagCanvas"), r.tag.img);
  $("qrVerdict").innerHTML = r.qr.ok
    ? `<span class="ok">✓ Read</span><small>${ms(r.qr.ms)} in jsQR</small>`
    : `<span class="bad">✗ ${r.qr.wrong ? "Wrong text" : "Not read"}</span><small>${ms(r.qr.ms)} in jsQR</small>`;
  $("qrVerdict").innerHTML += `<div class="sub">${r.qrGmd.ok ? '<span class="ok">✓</span>' : '<span class="bad">✗</span>'} Erasure decoder: ${r.qrGmd.ok ? "read" : r.qrGmd.wrong ? "wrong text" : "not read"} <small>${ms(r.qrGmd.ms)}</small></div>`;
  const errs = r.tag.bitErrors == null ? "" : `${r.tag.bitErrors} of 1023 bits read wrong; `;
  $("tagVerdict").innerHTML = r.tag.ok
    ? `<span class="ok">✓ Read</span><small>${errs}corrected in ${ms(r.tag.decodeMs)} (${ms(r.tag.ms)} with image)</small>`
    : `<span class="bad">✗ ${r.tag.status === "rejected" ? "Rejected by checksum" : "Not read"}</span><small>${errs}${ms(r.tag.ms)}</small>`;
}

for (const id of ["speckle", "scratches", "blob", "blur", "spare"]) $(id).addEventListener("input", update);
$("level").addEventListener("change", rebuild);
$("text").addEventListener("input", rebuild);
$("reroll").addEventListener("click", () => { seed++; update(); });

// ---------- sweep chart ----------
const W = 900, H = 320, M = { l: 52, r: 120, t: 16, b: 44 };
const svgNS = "http://www.w3.org/2000/svg";
function el(name, attrs, parent) {
  const e = document.createElementNS(svgNS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent?.appendChild(e);
  return e;
}

function drawChart(sw, rows) {
  const svg = $("chart");
  svg.replaceChildren();
  const xs = sw.levels, n = xs.length;
  const X = (i) => M.l + (i / (n - 1)) * (W - M.l - M.r);
  const Y = (v) => M.t + (1 - v) * (H - M.t - M.b);
  for (const v of [0, 0.25, 0.5, 0.75, 1]) {
    el("line", { x1: M.l, x2: W - M.r, y1: Y(v), y2: Y(v), stroke: "var(--grid)" }, svg);
    el("text", { x: M.l - 8, y: Y(v) + 4, "text-anchor": "end" }, svg).textContent = `${v * 100}%`;
  }
  xs.forEach((x, i) => { el("text", { x: X(i), y: H - M.b + 18, "text-anchor": "middle" }, svg).textContent = sw.fmt(x); });
  el("text", { x: (M.l + W - M.r) / 2, y: H - 6, "text-anchor": "middle" }, svg).textContent = sw.label;
  const series = [["qr", "var(--qr)", "QR, jsQR", ""], ["gmd", "var(--qr)", "QR, erasures", "6 4"], ["tag", "var(--tag)", "CubeTag", ""]];
  for (const [key, color, name, dash] of series) {
    const pts = rows.map((r, i) => [X(i), Y(r[key])]);
    if (!pts.length) continue;
    el("polyline", { points: pts.map((p) => p.join(",")).join(" "), fill: "none", stroke: color, "stroke-width": 2, "stroke-dasharray": dash }, svg);
    pts.forEach(([x, y], i) => {
      const c = el("circle", { cx: x, cy: y, r: 5, fill: dash ? "var(--card)" : color, stroke: dash ? color : "var(--card)", "stroke-width": 2 }, svg);
      const hit = el("circle", { cx: x, cy: y, r: 14, fill: "transparent" }, svg);
      hit.addEventListener("mousemove", (ev) => {
        const tip = $("tip");
        tip.style.display = "block"; tip.style.left = ev.clientX + 12 + "px"; tip.style.top = ev.clientY + 12 + "px";
        tip.textContent = `${name}: ${(rows[i][key] * 100).toFixed(0)}% read at ${sw.fmt(xs[i])}`;
      });
      hit.addEventListener("mouseleave", () => { $("tip").style.display = "none"; });
      void c;
    });
    const [lx, ly] = pts[pts.length - 1];
    el("text", { x: lx + 10, y: ly + { qr: 16, gmd: 2, tag: -12 }[key], class: "lbl" }, svg).textContent = name;
  }
  const t = $("sweepTable");
  t.innerHTML = `<tr><th>${sw.label}</th><th>QR, jsQR</th><th>QR, erasures</th><th>CubeTag</th><th>CubeTag bits wrong (mean)</th></tr>` +
    rows.map((r, i) => `<tr><td>${sw.fmt(xs[i])}</td><td>${(r.qr * 100).toFixed(0)}%</td><td>${(r.gmd * 100).toFixed(0)}%</td><td>${(r.tag * 100).toFixed(0)}%</td><td>${r.bits.toFixed(1)}</td></tr>`).join("");
}

$("runSweep").addEventListener("click", async () => {
  if (!lab) return;
  const sw = SWEEPS[$("kind").value], trials = +$("trials").value, spare = $("spare").checked;
  const rows = [];
  $("runSweep").disabled = true;
  for (const [i, x] of sw.levels.entries()) {
    $("sweepStatus").textContent = `Level ${i + 1} of ${sw.levels.length}…`;
    await new Promise((r) => setTimeout(r));
    let q = 0, g = 0, t = 0, bits = 0;
    for (let s = 1; s <= trials; s++) {
      const r = lab.run({ seed: 1000 + s, ...sw.opts(x), spareFinders: spare });
      q += r.qr.ok; g += r.qrGmd.ok; t += r.tag.ok; bits += r.tag.bitErrors ?? 0;
    }
    rows.push({ qr: q / trials, gmd: g / trials, tag: t / trials, bits: bits / trials });
    drawChart(sw, rows.concat());
  }
  $("sweepStatus").textContent = `${trials} damage patterns per level.`;
  $("runSweep").disabled = false;
});

drawChart(SWEEPS.speckle, []);
rebuild();
