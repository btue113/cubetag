// Prints the README result tables from bench/results/*.csv.  Usage: node bench/tables.mjs
import fs from "node:fs";

const dir = new URL("./results/", import.meta.url);
const load = (kind, level, spare) =>
  fs.readFileSync(new URL(`${kind}-${level}-${spare}.csv`, dir), "utf8").trim().split("\n").slice(2)
    .map((l) => { const c = l.split(","); return { x: +c[1], qr: +c[2], tag: +c[3] }; });
const pct = (v) => `${Math.round(v * 100)}%`;
const fmt = { speckle: (x) => `${+(x * 100).toFixed(1)}%`, scratches: (x) => `${x}`, blob: (x) => `${+(x * 100).toFixed(1)}%` };
const name = { speckle: "Spots", scratches: "Scratches", blob: "One smudge" };
const unit = { speckle: "% of the area", scratches: "", blob: "% of the area" };
const table = (head, rows) => [`| ${head.join(" | ")} |`, `| ${head.map((_, i) => (i ? "---:" : "---")).join(" | ")} |`,
  ...rows.map((r) => `| ${r.map((v, i) => (i ? pct(v) : v)).join(" | ")} |`)].join("\n");

const pick = { speckle: [0.04, 0.05, 0.06, 0.08], scratches: [6, 8, 10, 12], blob: [0.08, 0.1, 0.12, 0.15] };
const head = [];
for (const kind of ["speckle", "scratches", "blob"]) {
  const M = load(kind, "M", "spare"), Q = load(kind, "Q", "spare");
  for (const x of pick[kind]) {
    const m = M.find((r) => r.x === x), q = Q.find((r) => r.x === x);
    head.push([`${name[kind]}, ${fmt[kind](x)}`, m.tag, m.qr, q.qr]);
  }
}
console.log("<!-- headline -->\n" + table(["Damage", "CubeTag", "QR-M, finders spared", "QR-Q, finders spared"], head));
for (const kind of ["speckle", "scratches", "blob"]) {
  const d = Object.fromEntries(["L", "M", "Q"].flatMap((l) => ["full", "spare"].map((s) => [`${l}-${s}`, load(kind, l, s)])));
  const rows = d["M-full"].map((r, i) => [fmt[kind](r.x), r.tag, ...["L", "M", "Q"].flatMap((l) => [d[`${l}-full`][i].qr, d[`${l}-spare`][i].qr])]);
  console.log(`\n**${name[kind]}**${unit[kind] ? ` (${unit[kind]})` : ""}\n`);
  console.log(table([name[kind], "CubeTag", "QR-L", "QR-L spared", "QR-M", "QR-M spared", "QR-Q", "QR-Q spared"], rows));
}
