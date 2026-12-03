// Uji varian skema US "harian" (jual hari yang sama) pada data 5 menit Yahoo ±60 hari terakhir.
// Meniru runner: universe S&P 500 + Nasdaq-100 → tiap hari 40 saham dengan opening range paling ramai (relatif rata-rata
// nilai transaksi 20 hari) → breakout ORB 15 menit → rencana stop/target → maks 3 trade/hari (urutan waktu) → min R:R
// bersih 1,2 → keluar di TP/SL atau 5 menit sebelum tutup. Ukuran posisi tetap ($5.000, rugi maks $50) supaya varian adil.
// Hanya statistik R (tanpa uang) — log Actions publik. Jalankan lewat workflow "Uji varian US" (tombol Run workflow).
import fs from "node:fs";
import { MARKETS, exitWindow } from "../lib/markets.js";
import { parseChart, evaluateEntry, planExit, sizeOrder, evaluateTrade, prevCloseOf } from "../lib/engine.js";
import { DEFAULTS, feesFrom } from "../lib/defaults.js";
import { yahooLive, yahooFixtures, mapLimit } from "../runner/sources.js";

const M = MARKETS.us, S = DEFAULTS.us, fees = feesFrom(S), Y = process.env.FIXTURES ? yahooFixtures(process.env.FIXTURES) : yahooLive();
const nowSec = Math.floor(Date.now() / 1000);
const syms = await Y.usUniverse();
console.log(`universe ${syms.length} saham — mengambil data 5 menit 60 hari…`);
const P = new Map();
let fail = 0;
await mapLimit(syms, 6, async (s) => {
  try { const p = parseChart(await Y.chart(M.yahoo(s), "60d", "5m"), M, nowSec); P.set(s, p); } catch { fail++; }
});
console.log(`data: ${P.size} saham (${fail} gagal)`);

// nilai transaksi harian per saham per tanggal
const val = new Map();
for (const [s, p] of P) {
  const m = new Map();
  for (const [d, day] of Object.entries(p.days)) if (day.full) m.set(d, day.bars.reduce((a, b) => a + b.c * b.v, 0));
  val.set(s, m);
}
const dates = [...new Set([...P.values()].flatMap(p => Object.entries(p.days).filter(([, d]) => d.full).map(([d]) => d)))].sort();
const testDates = dates.slice(20); // butuh 20 hari sebelumnya untuk rata-rata
const BARS_PER_DAY = 78, OR_BARS = 3;

// kandidat per hari (sama untuk semua varian)
const candidates = {};
for (const d of testDates) {
  const rows = [];
  for (const [s, p] of P) {
    const day = p.days[d];
    if (!day?.full || day.bars.length < OR_BARS) continue;
    const prev = [...val.get(s).entries()].filter(([x]) => x < d).slice(-20).map(([, v]) => v);
    if (prev.length < 15) continue;
    const avg = prev.reduce((a, b) => a + b, 0) / prev.length;
    const orV = day.bars.slice(0, OR_BARS).reduce((a, b) => a + b.c * b.v, 0);
    if (day.bars[OR_BARS - 1].c < S.minPrice || !(avg > 0)) continue;
    rows.push({ s, rel: orV / (avg * OR_BARS / BARS_PER_DAY) });
  }
  candidates[d] = rows.sort((a, b) => b.rel - a.rel).slice(0, S.autoTopN).map(r => r.s);
}

function run({ stopRule, targetRule, cutoff, minRR = 1.2, maxPerDay = 3 }) {
  const out = [];
  for (const d of testDates) {
    const w = exitWindow(M, d, "close", cutoff);
    const day = [];
    for (const s of candidates[d]) {
      const p = P.get(s);
      let ev;
      try { ev = evaluateEntry(p, M, d, { orMinutes: 15, lastEntryMin: w.lastEntryMin, maxExtension: +S.maxExtension }); } catch { continue; }
      if (ev.status !== "triggered") continue;
      // runner melihat breakout setelah bar tutup → beli di harga penutupan bar itu + slippage
      const bar = p.days[d].bars.find(b => b.min === ev.barMin);
      if (!bar || (ev.maxPrice != null && bar.c > ev.maxPrice)) continue;
      const entry = Math.round(bar.c * (1 + S.slippage / 100) * 100) / 100;
      let plan;
      try { plan = planExit({ market: M, date: d, entry, or: ev.or, stopRule, targetRule, prevClose: prevCloseOf(p, d), fees, maxLossPerTrade: S.maxLossPerTrade }); } catch { continue; }
      const order = sizeOrder({ market: M, symbol: s, plan, account: { ...S }, fees });
      if (!order.ok) continue;
      const rNet = order.rNet ?? plan.rNet;
      if (rNet < minRR) continue;
      day.push({ s, t: ev.barMin, trade: { date: d, entry: plan.entry, stop: plan.stop, target: plan.target, shares: order.shares, maxLoss: order.maxLoss, entryMin: ev.barMin, flatMin: w.flatMin, flatDate: d, overnight: false } });
    }
    day.sort((a, b) => a.t - b.t);
    for (const x of day.slice(0, maxPerDay)) {
      const r = evaluateTrade({ market: M, parsed: P.get(x.s), trade: x.trade, fees });
      if (r?.status === "closed") out.push({ d, s: x.s, out: r.outcome, R: r.R });
    }
  }
  const rs = out.map(x => x.R), n = rs.length, sum = rs.reduce((a, b) => a + b, 0);
  const gw = rs.filter(r => r > 0).reduce((a, b) => a + b, 0), gl = -rs.filter(r => r < 0).reduce((a, b) => a + b, 0);
  let eq = 0, pk = 0, dd = 0; for (const r of rs) { eq += r; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); }
  const h = Math.floor(n / 2), avg = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
  return { stopRule, targetRule, cutoff, minRR, n, tp: out.filter(x => x.out === "target").length, sl: out.filter(x => x.out === "stop").length,
    flat: out.filter(x => x.out === "flat").length, win: n ? rs.filter(r => r > 0).length / n : 0, avgR: n ? sum / n : 0, totalR: sum,
    pf: gl ? gw / gl : null, dd, h1: avg(rs.slice(0, h)), h2: avg(rs.slice(h)) };
}

const res = [];
for (const stopRule of ["or_mid", "or_low"]) for (const targetRule of ["1R", "1.5R", "2R", "3R"]) for (const cutoff of ["22:30", "23:00", "23:30"])
  res.push(run({ stopRule, targetRule, cutoff, minRR: targetRule === "1R" ? 0.8 : 1.2 }));
const f2 = (x) => x == null ? "∞" : x.toFixed(2);
const md = [
  `## Uji varian US harian — ${testDates[0]} s.d. ${testDates.at(-1)} (${testDates.length} hari bursa, ${P.size} saham)`,
  "", "Keluar di TP/SL atau 5 menit sebelum tutup. Maks 3 trade/hari. Varian 1R memakai min R:R 0,8 (setelan 1,2 akan menolak semuanya).", "",
  "| stop | target | beli s.d. (WIB) | trade | TP | SL | tutup sore | menang | rata-rata R | total R | PF | DD R | paruh 1 | paruh 2 |",
  "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
  ...res.map(r => `| ${r.stopRule} | ${r.targetRule} | ${r.cutoff} | ${r.n} | ${r.tp} | ${r.sl} | ${r.flat} | ${(r.win * 100).toFixed(0)}% | ${r.avgR >= 0 ? "+" : ""}${r.avgR.toFixed(3)} | ${r.totalR.toFixed(1)} | ${f2(r.pf)} | ${r.dd.toFixed(1)} | ${r.h1.toFixed(2)} | ${r.h2.toFixed(2)} |`),
].join("\n");
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
fs.mkdirSync("data/daytrade", { recursive: true });
fs.writeFileSync("data/daytrade/uji-varian-us.json", JSON.stringify({ at: new Date().toISOString(), from: testDates[0], to: testDates.at(-1), days: testDates.length, symbols: P.size, results: res }, null, 1));
