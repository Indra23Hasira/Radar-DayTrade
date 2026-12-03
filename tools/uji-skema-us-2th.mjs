// Uji skema US putaran 3: data PER JAM ±2 tahun (Yahoo 730 hari) — bukan mencari kombinasi baru, tapi MEMBUKTIKAN
// beberapa skema yang ditentukan di awal (dari petunjuk putaran 1–2) di periode panjang: pasar naik, turun, dan datar.
//
// Opening range = bar jam pertama (09:30–10:30 ET). Entry di harga penutupan bar jam (10:30–11:30 atau 11:30–12:30 ET),
// keluar di TP/SL (stop dicek duluan kalau satu bar kena dua-duanya → konservatif) atau penutupan pasar.
// Skema:
//   orb60     : bar jam tutup di atas OR high (batas kejar 1× lebar OR) → stop tengah / bawah OR
//   reclaim60 : harga sempat di bawah OR low lalu bar jam tutup kembali di atasnya → stop di bawah low hari itu
//   × filter SPY (di atas harga buka hari itu pada jam yang sama) ya/tidak × target 1R / 2R
// Kandidat harian: 40 saham dengan nilai transaksi jam pertama paling ramai relatif rata-rata 20 hari. Maks 3 trade/hari.
// Ukuran: rugi maks $50, posisi maks $3.000, komisi IBKR Pro Fixed, slippage 0,05%.
// Lolos kalau: ≥150 trade, rata-rata ≥ +0,10R, positif di tahun pertama DAN kedua, positif di ≥5 dari 8 kuartal.
// Catatan: universe = anggota indeks SAAT INI (bias bertahan hidup → hasil cenderung sedikit terlalu bagus).
import fs from "node:fs";
import { MARKETS, orderFee } from "../lib/markets.js";
import { localParts } from "../lib/time.js";
import { DEFAULTS } from "../lib/defaults.js";
import { yahooLive, yahooFixtures, mapLimit } from "../runner/sources.js";

const M = MARKETS.us, S = DEFAULTS.us;
const FEES = { ...M.fees, perShare: S.perShare, minOrder: S.minOrder, maxPct: S.maxPct, buyPct: 0, sellPct: 0 };
const Y = process.env.FIXTURES ? yahooFixtures(process.env.FIXTURES) : yahooLive();
const OPEN = 570, RISK = 50, MAXPOS = 3000, SLIP = 0.0005, PER_DAY = 3, TOPN = 40, LAST_ENTRY_CLOSE = 12 * 60 + 30;

// ------------------------------------------------------------------ data per jam
function parseHourly(json) {
  const r = json?.chart?.result?.[0];
  if (!r) throw new Error("kosong");
  const ts = r.timestamp || [], q = r.indicators?.quote?.[0] || {};
  const days = {};
  ts.forEach((t, i) => {
    const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i], v = q.volume?.[i];
    if ([o, h, l, c].some(x => x == null)) return;
    const p = localParts(t, "America/New_York");
    if (p.min < OPEN || p.min >= 16 * 60) return;
    (days[p.date] ||= []).push({ min: p.min, o, h, l, c, v: v || 0 });
  });
  for (const d of Object.keys(days)) { days[d].sort((a, b) => a.min - b.min); if (days[d][0].min !== OPEN || days[d].length < 4) delete days[d]; }
  return days;
}
const syms = await Y.usUniverse();
const P = new Map();
let fail = 0;
await mapLimit(syms, 6, async (s) => { try { P.set(s, parseHourly(await Y.chart(M.yahoo(s), "730d", "1h"))); } catch { fail++; } });
let spy = {};
try { spy = parseHourly(await Y.chart("SPY", "730d", "1h")); } catch (e) { console.log("SPY gagal:", e.message); }
const dates = [...new Set([...P.values()].flatMap(d => Object.keys(d)))].sort().filter(d => spy[d] || !Object.keys(spy).length);
const testDates = dates.slice(20);
console.log(`data: ${P.size} saham (${fail} gagal), ${testDates.length} hari uji (${testDates[0]} … ${testDates.at(-1)})`);

// kandidat harian
const dayVal = new Map([...P].map(([s, d]) => [s, Object.fromEntries(Object.entries(d).map(([k, b]) => [k, b.reduce((a, x) => a + x.c * x.v, 0)]))]));
const candidates = {};
for (const d of testDates) {
  const rows = [];
  for (const [s, days] of P) {
    const b = days[d];
    if (!b) continue;
    const vals = dayVal.get(s), prev = [];
    for (const k of Object.keys(vals)) if (k < d) prev.push(vals[k]);
    const last20 = prev.slice(-20);
    if (last20.length < 15 || b[0].c < S.minPrice) continue;
    const avg = last20.reduce((a, x) => a + x, 0) / last20.length;
    if (avg > 0) rows.push({ s, rel: (b[0].c * b[0].v) / (avg / 6.5) });
  }
  candidates[d] = rows.sort((a, b) => b.rel - a.rel).slice(0, TOPN).map(r => r.s);
}

// ------------------------------------------------------------------ simulasi
const cents = (x) => Math.floor(x * 100 + 1e-9) / 100;
function trade(bars, i, raw, stop, k) {
  const entry = Math.round(raw * (1 + SLIP) * 100) / 100;
  stop = cents(stop);
  const risk = entry - stop;
  if (!(risk > 0) || risk < entry * 0.0015) return null;
  const target = Math.round((entry + k * risk) * 100) / 100;
  const sh = Math.min(Math.floor(RISK / risk), Math.floor(MAXPOS / entry));
  if (sh < 1) return null;
  const feeB = orderFee(FEES, entry, sh, "buy");
  const maxLoss = sh * risk + feeB + orderFee(FEES, stop, sh, "sell");
  if ((sh * (target - entry) - feeB - orderFee(FEES, target, sh, "sell")) / maxLoss < 0.8) return null;
  let exit = bars.at(-1).c, out = "close";
  for (let j = i + 1; j < bars.length; j++) {
    const b = bars[j];
    if (b.l <= stop) { exit = b.o < stop ? b.o : stop; out = "stop"; break; }
    if (b.h >= target) { exit = b.o > target ? b.o : target; out = "target"; break; }
  }
  if (i === bars.length - 1) exit = entry;
  const pnl = sh * (exit - entry) - feeB - orderFee(FEES, exit, sh, "sell");
  return { out, R: pnl / maxLoss };
}
function signal(bars, d, cfg) {
  const or = bars[0], orH = or.h, orL = or.l, width = orH - orL;
  if (!(width > 0)) return null;
  let low = or.l, broke = false;
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    if (b.min + 60 > LAST_ENTRY_CLOSE) return null;
    const lowBefore = low;
    low = Math.min(low, b.l);
    const sb = spy[d]?.find(x => x.min === b.min);
    const mktOk = !cfg.mkt || (sb && sb.c > spy[d][0].o);
    if (cfg.setup === "reclaim60") {
      if (b.l < orL) broke = true;
      if (broke && b.c > orL) return mktOk ? { t: b.min, r: trade(bars, i, b.c, Math.min(low, lowBefore) - 0.01, cfg.k) } : null;
      continue;
    }
    if (b.c <= orH) continue;
    if (b.c > orH + width) return null;
    return mktOk ? { t: b.min, r: trade(bars, i, b.c, cfg.stop === "or_low" ? orL : (orH + orL) / 2, cfg.k) } : null;
  }
  return null;
}
function stats(list) {
  const rs = list.map(x => x.R), n = rs.length, sum = rs.reduce((a, b) => a + b, 0);
  const gw = rs.filter(r => r > 0).reduce((a, b) => a + b, 0), gl = -rs.filter(r => r < 0).reduce((a, b) => a + b, 0);
  let eq = 0, pk = 0, dd = 0; for (const r of rs) { eq += r; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); }
  return { n, avgR: n ? sum / n : 0, totalR: sum, win: n ? rs.filter(r => r > 0).length / n : 0, pf: gl ? gw / gl : 0, dd };
}
const half = testDates[Math.floor(testDates.length / 2)];
const quarters = Array.from({ length: 8 }, (_, q) => testDates[Math.floor(testDates.length * q / 8)]);
function run(cfg) {
  const all = [];
  for (const d of testDates) {
    const day = [];
    for (const s of candidates[d]) { const b = P.get(s)[d]; const x = b && signal(b, d, cfg); if (x?.r) day.push({ d, t: x.t, ...x.r }); }
    day.sort((a, b) => a.t - b.t);
    all.push(...day.slice(0, PER_DAY));
  }
  const q = quarters.map((from, i) => stats(all.filter(x => x.d >= from && (i === 7 || x.d < quarters[i + 1]))));
  const r = { cfg, all: stats(all), y1: stats(all.filter(x => x.d < half)), y2: stats(all.filter(x => x.d >= half)), q, qPos: q.filter(x => x.n && x.avgR > 0).length };
  r.pass = r.all.n >= 150 && r.all.avgR >= 0.10 && r.y1.avgR > 0 && r.y2.avgR > 0 && r.qPos >= 5;
  return r;
}
const res = [];
for (const mkt of [false, true]) for (const k of [1, 2]) {
  for (const stop of ["or_mid", "or_low"]) res.push(run({ setup: "orb60", stop, mkt, k }));
  res.push(run({ setup: "reclaim60", stop: "low_hari", mkt, k }));
}
const fR = (x) => `${x >= 0 ? "+" : ""}${x.toFixed(2)}`;
const name = (c) => `${c.setup} · ${c.stop} · ${c.k}R${c.mkt ? " · SPY naik" : ""}`;
const md = [
  `## Uji skema US putaran 3 (data per jam) — ${testDates[0]} s.d. ${testDates.at(-1)} (${testDates.length} hari, ${P.size} saham)`,
  `Tahun 1: s.d. ${half} · Tahun 2: mulai ${half}. Lolos: ≥150 trade, ≥ +0,10R/trade, positif di kedua tahun, ≥5/8 kuartal positif.`, "",
  "| skema | trade | R/trade | menang | PF | DD R | tahun 1 | tahun 2 | kuartal + | LOLOS |", "|---|---|---|---|---|---|---|---|---|---|",
  ...res.map(r => `| ${name(r.cfg)} | ${r.all.n} | ${fR(r.all.avgR)} | ${(r.all.win * 100).toFixed(0)}% | ${r.all.pf.toFixed(2)} | ${r.all.dd.toFixed(1)} | ${fR(r.y1.avgR)} (${r.y1.n}) | ${fR(r.y2.avgR)} (${r.y2.n}) | ${r.qPos}/8 | ${r.pass ? "✅" : "—"} |`),
  "", "R/trade per kuartal:", ...res.map(r => `- ${name(r.cfg)}: ${r.q.map(x => x.n ? fR(x.avgR) : "·").join("  ")}`),
].join("\n");
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
fs.mkdirSync("data/daytrade", { recursive: true });
fs.writeFileSync("data/daytrade/uji-skema-us-2th.json", JSON.stringify({ at: new Date().toISOString(), from: testDates[0], to: testDates.at(-1), days: testDates.length, symbols: P.size, half, quarters, results: res }));
