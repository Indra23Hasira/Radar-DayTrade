// Uji putaran 4: "beli saat tutup, jual saat buka" (efek malam / overnight drift) pada data HARIAN ±10 tahun.
//
// Eksekusi yang ditiru: order Market-on-Close (beli di harga lelang penutupan) lalu Market-on-Open besoknya (jual di harga
// lelang pembukaan) — bisa dipasang tanpa begadang. Harga disesuaikan dividen (faktor adjclose/close), karena pemegang
// saham semalam menjelang tanggal ex-dividen memang menerima dividennya.
// Biaya: komisi IBKR Pro Fixed ($0,005/lembar, min $1, maks 1% nilai) per order + selip lelang 0,01% per sisi.
// Akun CASH T+1: hasil jual di pembukaan baru cair lusa → modal dibagi dua dan dipakai bergantian (satu bagian per hari).
// Skema ditentukan di awal:
//   SPY malam, QQQ malam, 10 saham dengan rata-rata kenaikan malam 20 hari terakhir tertinggi (daftar dari data s.d.
//   pembukaan hari itu → bisa disusun sebelum pasar tutup), dan semua saham bobot sama (teoretis, tanpa komisi minimum).
// Acuan: SPY beli-tahan dan SPY jam bursa (buka→tutup), tanpa biaya.
// Universe = anggota indeks SAAT INI (bias bertahan hidup → strategi saham individual tampak sedikit terlalu bagus).
import fs from "node:fs";
import { localParts } from "../lib/time.js";
import { yahooLive, yahooFixtures, mapLimit } from "../runner/sources.js";

const Y = process.env.FIXTURES ? yahooFixtures(process.env.FIXTURES) : yahooLive();
const SLIP = 0.0001, CAPS = [5000, 25000, 100000];

function parseDaily(json) {
  const r = json?.chart?.result?.[0];
  if (!r) throw new Error("kosong");
  const ts = r.timestamp || [], q = r.indicators?.quote?.[0] || {}, adj = r.indicators?.adjclose?.[0]?.adjclose || [];
  const m = new Map();
  ts.forEach((t, i) => {
    const o = q.open?.[i], c = q.close?.[i];
    if (!(o > 0 && c > 0)) return;
    const f = adj[i] > 0 ? adj[i] / c : 1;
    m.set(localParts(t, "America/New_York").date, { o, c, f });
  });
  return m;
}
const get = async (s) => parseDaily(await Y.chart(s, "10y", "1d"));
const SPY = await get("SPY"), QQQ = await get("QQQ");
const syms = await Y.usUniverse();
const P = new Map();
let fail = 0;
await mapLimit(syms, 6, async (s) => { try { P.set(s, await get(s)); } catch { fail++; } });
const D = [...SPY.keys()].sort();
console.log(`data: ${P.size} saham (${fail} gagal), ${D.length} hari (${D[0]} … ${D.at(-1)})`);

// kenaikan malam: beli tutup D[i], jual buka D[i+1]
const night = (m, i) => { const a = m.get(D[i]), b = m.get(D[i + 1]); return a && b ? (b.o * b.f) / (a.c * a.f) - 1 : null; };
const fee = (sh, px) => Math.min(Math.max(1, 0.005 * sh), 0.01 * sh * px);

// posisi: [{m, w}] bobot dari dana bagian hari itu. Mengembalikan kurva ekuitas harian & daftar per tahun.
function simulate(pick, capital, { t1 = true, minFee = true } = {}) {
  const buckets = t1 ? [capital / 2, capital / 2] : [capital];
  const eq = [];
  for (let i = 0; i < D.length - 1; i++) {
    const k = t1 ? i % 2 : 0;
    const pos = pick(i);
    let pnl = 0;
    for (const { m, w } of pos) {
      const r = night(m, i);
      if (r == null) continue;
      const v = buckets[k] * w, px = m.get(D[i]).c;
      const sh = Math.floor(v / px);
      if (sh < 1) continue;
      const val = sh * px;
      const cost = (minFee ? fee(sh, px) + fee(sh, px * (1 + r)) : 0.005 * sh * 2) + val * SLIP * 2;
      pnl += val * r - cost;
    }
    buckets[k] += pnl;
    eq.push({ d: D[i + 1], v: buckets.reduce((a, b) => a + b, 0) });
  }
  return eq;
}
function summary(eq, capital) {
  const years = {};
  let prev = capital, pk = capital, dd = 0;
  for (const x of eq) {
    const y = x.d.slice(0, 4);
    years[y] ||= { start: prev };
    years[y].end = x.v;
    prev = x.v; pk = Math.max(pk, x.v); dd = Math.max(dd, 1 - x.v / pk);
  }
  const yrs = Object.fromEntries(Object.entries(years).map(([y, o]) => [y, o.end / o.start - 1]));
  const n = eq.length / 252, end = eq.at(-1)?.v ?? capital;
  return { end, cagr: end > 0 ? (end / capital) ** (1 / n) - 1 : -1, dd, yrs };
}

// pemilihan saham
const memo = new Map();
const top10 = (i) => memo.get(i) ?? memo.set(i, top10Raw(i)).get(i);
const top10Raw = (i) => {
  if (i < 21) return [];
  const rows = [];
  for (const [, m] of P) {
    const cur = m.get(D[i]);
    if (!cur || cur.c < 5) continue;
    let s = 0, n = 0;
    for (let j = i - 20; j < i; j++) { const r = night(m, j); if (r != null) { s += r; n++; } }
    if (n >= 18) rows.push({ m, s: s / n });
  }
  return rows.sort((a, b) => b.s - a.s).slice(0, 10).map(r => ({ m: r.m, w: 0.1 }));
};
const allEW = (i) => { const l = [...P.values()].filter(m => m.has(D[i]) && m.has(D[i + 1])); return l.map(m => ({ m, w: 1 / l.length })); };

const STRATS = [
  { id: "spy", name: "SPY malam", pick: () => [{ m: SPY, w: 1 }] },
  { id: "qqq", name: "QQQ malam", pick: () => [{ m: QQQ, w: 1 }] },
  { id: "top10", name: "Top 10 saham (kenaikan malam 20 hari)", pick: top10 },
];
const out = { strats: [], bench: {} };
for (const s of STRATS) for (const cap of CAPS) {
  const r = summary(simulate(s.pick, cap), cap);
  out.strats.push({ id: s.id, name: s.name, cap, t1: true, ...r });
}
out.strats.push({ id: "spy", name: "SPY malam — akun margin (tanpa T+1)", cap: 25000, t1: false, ...summary(simulate(STRATS[0].pick, 25000, { t1: false }), 25000) });
out.strats.push({ id: "all", name: "Semua saham bobot sama (teoretis, tanpa komisi minimum)", cap: 1e9, t1: true, ...summary(simulate(allEW, 1e9, { minFee: false }), 1e9) });

// acuan tanpa biaya: SPY beli-tahan & SPY jam bursa (buka→tutup), modal penuh
function bench(fn) {
  let v = 1; const eq = [];
  for (let i = 0; i < D.length - 1; i++) { const r = fn(i); if (r != null) v *= 1 + r; eq.push({ d: D[i + 1], v }); }
  return summary(eq, 1);
}
out.bench.hold = bench((i) => { const a = SPY.get(D[i]), b = SPY.get(D[i + 1]); return (b.c * b.f) / (a.c * a.f) - 1; });
out.bench.day = bench((i) => { const b = SPY.get(D[i + 1]); return b.c / b.o - 1; });
out.bench.night = bench((i) => night(SPY, i));

const pct = (x) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;
const years = Object.keys(out.bench.hold.yrs);
const md = [
  `## Uji putaran 4 — beli saat tutup, jual saat buka (${D[0]} s.d. ${D.at(-1)}, ${P.size} saham)`, "",
  "Sudah termasuk komisi IBKR Pro Fixed + selip 0,01%/sisi; akun cash T+1 (modal dibagi dua, bergantian).", "",
  "| skema | modal | per tahun (CAGR) | drawdown terdalam | modal akhir |", "|---|---|---|---|---|",
  ...out.strats.map(s => `| ${s.name} | ${s.cap === 1e9 ? "-" : "$" + s.cap.toLocaleString("en-US")} | ${pct(s.cagr)} | -${(s.dd * 100).toFixed(1)}% | ${s.cap === 1e9 ? "-" : "$" + Math.round(s.end).toLocaleString("en-US")} |`),
  `| Acuan: SPY beli-tahan (tanpa biaya) | - | ${pct(out.bench.hold.cagr)} | -${(out.bench.hold.dd * 100).toFixed(1)}% | - |`,
  `| Acuan: SPY malam penuh (tanpa biaya, tanpa T+1) | - | ${pct(out.bench.night.cagr)} | -${(out.bench.night.dd * 100).toFixed(1)}% | - |`,
  `| Acuan: SPY jam bursa buka→tutup (tanpa biaya) | - | ${pct(out.bench.day.cagr)} | -${(out.bench.day.dd * 100).toFixed(1)}% | - |`,
  "", "### Per tahun (modal $25.000; semua saham & acuan = teoretis)", "",
  `| skema | ${years.join(" | ")} |`, `|---|${years.map(() => "---").join("|")}|`,
  ...out.strats.filter(s => s.cap === 25000 || s.cap === 1e9).map(s => `| ${s.name} | ${years.map(y => s.yrs[y] == null ? "·" : pct(s.yrs[y])).join(" | ")} |`),
  ...[["SPY beli-tahan", out.bench.hold], ["SPY malam penuh (tanpa biaya)", out.bench.night], ["SPY jam bursa (tanpa biaya)", out.bench.day]]
    .map(([n, b]) => `| Acuan: ${n} | ${years.map(y => b.yrs[y] == null ? "·" : pct(b.yrs[y])).join(" | ")} |`),
].join("\n");
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
fs.mkdirSync("data/daytrade", { recursive: true });
fs.writeFileSync("data/daytrade/uji-overnight-us.json", JSON.stringify({ at: new Date().toISOString(), from: D[0], to: D.at(-1), symbols: P.size, ...out }));
