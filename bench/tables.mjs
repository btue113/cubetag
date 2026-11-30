// Prints the README result tables from bench/results/*.csv.  Usage: node bench/tables.mjs
import fs from "node:fs";

const dir = new URL("./results/", import.meta.url);
const load = (kind, level, spare) =>
  fs.readFileSync(new URL(`${kind}-${level}-${spare}.csv`, dir), "utf8").trim().split("\n").slice(2).map((l) => {
    const c = l.split(",");
    return { x: +c[1], jsqr: +c[2], rs: +c[3], eras: +c[4], erasWrong: +c[5], tag: +c[6] };
  });
const pct = (v) => `${Math.round(v * 100)}%`;
const fmt = { speckle: (x) => `${+(x * 100).toFixed(1)}%`, scratches: (x) => `${x}`, blob: (x) => `${+(x * 100).toFixed(1)}%` };
const name = { speckle: "Spots (% of area)", scratches: "Scratches", blob: "One smudge (% of area)" };

function table(head, rows) {
  const lines = [`| ${head.join(" | ")} |`, `| ${head.map((_, i) => (i ? "---:" : "---")).join(" | ")} |`];
  for (const r of rows) lines.push(`| ${r.map((v, i) => (i === 0 ? v : pct(v))).join(" | ")} |`);
  return lines.join("\n");
}

const pick = { speckle: [0.04, 0.05, 0.06, 0.08], scratches: [8, 10, 12, 15], blob: [0.04, 0.06, 0.1, 0.15] };

console.log("### Headline\n");
const rows = [];
for (const kind of ["speckle", "scratches", "blob"]) {
  const M = load(kind, "M", "spare"), Q = load(kind, "Q", "spare");
  for (const x of pick[kind]) {
    const m = M.find((r) => r.x === x), q = Q.find((r) => r.x === x);
    rows.push([`${name[kind].split(" (")[0]}, ${fmt[kind](x)}`, m.tag, m.jsqr, m.eras, q.eras]);
  }
}
console.log(table(["Damage", "CubeTag", "QR-M, jsQR", "QR-M, erasure decoder", "QR-Q, erasure decoder"], rows));

for (const kind of ["speckle", "scratches", "blob"]) {
  console.log(`\n**${name[kind]}**\n`);
  const d = Object.fromEntries(["L", "M", "Q"].flatMap((l) => ["full", "spare"].map((s) => [`${l}-${s}`, load(kind, l, s)])));
  const rows = d["M-full"].map((r, i) => [fmt[kind](r.x), r.tag,
    ...["L", "M", "Q"].flatMap((l) => [d[`${l}-full`][i].jsqr, d[`${l}-spare`][i].jsqr, d[`${l}-spare`][i].eras])]);
  console.log(table([name[kind].split(" (")[0], "CubeTag", ...["L", "M", "Q"].flatMap((l) => [`QR-${l} jsQR`, `QR-${l} jsQR, spared`, `QR-${l} erasures, spared`])], rows));
}
const wrong = fs.readdirSync(dir).reduce((s, f) => s + load(...f.replace(".csv", "").split("-")).reduce((t, r) => t + r.erasWrong, 0), 0);
console.log(`\nWrong text returned by the erasure decoder across all runs: ${wrong}`);
