// Uji skema US putaran 2: cari skema day trade (jual hari yang sama) yang tahan uji, bukan sekadar paling untung.
//
// Data: 5 menit Yahoo ±60 hari (S&P 500 + Nasdaq-100) + SPY sebagai penunjuk arah pasar.
// Kandidat harian sama dengan runner: 40 saham dengan opening range 15 menit paling ramai relatif rata-rata 20 hari.
// Setup (hanya beli — akun cash tidak bisa short):
//   orb      : bar tutup di atas OR high (batas kejar 1× lebar OR)          → stop tengah/bawah OR
//   orb2     : sama, tapi 2 bar berturut-turut tutup di atas OR high (konfirmasi)
//   reclaim  : harga sempat jebol di bawah OR low lalu bar tutup kembali di atas OR low (breakdown gagal)
//              → stop di bawah titik terendah hari itu
// Filter: arah pasar (SPY di atas harga buka hari itu), harga di atas VWAP, OR 15/30 menit, batas beli 23:00 WIB vs tanpa batas.
// Keluar: TP/SL (stop dicek duluan kalau satu bar kena dua-duanya) atau tutup 5 menit sebelum pasar tutup.
// Ukuran: rugi maks $50, posisi maks 60% dari $5.000, komisi IBKR Pro Fixed, slippage 0,05%. Maks 3 trade/hari.
//
// Anti "kebetulan": hari dibagi dua — 60% pertama untuk MEMILIH (in-sample), 40% terakhir untuk MENGUJI (out-of-sample).
// Skema dianggap lolos hanya kalau positif di kedua bagian dengan jumlah trade cukup.
// Log Actions publik → hanya statistik R. Jalankan lewat workflow "Uji skema US (manual)".
import fs from "node:fs";
import { MARKETS, exitWindow, orderFee } from "../lib/markets.js";
import { parseChart } from "../lib/engine.js";
import { DEFAULTS } from "../lib/defaults.js";
import { yahooLive, yahooFixtures, mapLimit } from "../runner/sources.js";

const M = MARKETS.us, S = DEFAULTS.us;
const FEES = { ...M.fees, perShare: S.perShare, minOrder: S.minOrder, maxPct: S.maxPct, buyPct: 0, sellPct: 0 };
const Y = process.env.FIXTURES ? yahooFixtures(process.env.FIXTURES) : yahooLive();
const nowSec = Math.floor(Date.now() / 1000);
const OPEN = 9 * 60 + 30, RISK = 50, MAXPOS = 3000, SLIP = 0.0005, PER_DAY = 3, TOPN = 40;

// ------------------------------------------------------------------ data
const syms = await Y.usUniverse();
const P = new Map();
let fail = 0;
await mapLimit(syms, 6, async (s) => { try { P.set(s, parseChart(await Y.chart(M.yahoo(s), "60d", "5m"), M, nowSec)); } catch { fail++; } });
let spy = null;
try { spy = parseChart(await Y.chart("SPY", "60d", "5m"), M, nowSec); } catch (e) { console.log("SPY gagal:", e.message); }
console.log(`data: ${P.size} saham (${fail} gagal), SPY ${spy ? "ada" : "TIDAK ada (filter pasar dilewati)"}`);

const val = new Map();
for (const [s, p] of P) { const m = new Map(); for (const [d, day] of Object.entries(p.days)) if (day.full) m.set(d, day.bars.reduce((a, b) => a + b.c * b.v, 0)); val.set(s, m); }
const dates = [...new Set([...P.values()].flatMap(p => Object.entries(p.days).filter(([, d]) => d.full).map(([d]) => d)))].sort();
const testDates = dates.slice(20);
const cut = Math.round(testDates.length * 0.6);
const isIn = new Set(testDates.slice(0, cut));

// kandidat per hari (OR 15 menit, seperti runner)
const candidates = {};
for (const d of testDates) {
  const rows = [];
  for (const [s, p] of P) {
    const day = p.days[d];
    if (!day?.full || day.bars.length < 6) continue;
    const prev = [...val.get(s).entries()].filter(([x]) => x < d).slice(-20).map(([, v]) => v);
    if (prev.length < 15) continue;
    const avg = prev.reduce((a, b) => a + b, 0) / prev.length;
    const or3 = day.bars.filter(b => b.min < OPEN + 15);
    if (or3.length < 3 || or3.at(-1).c < S.minPrice || !(avg > 0)) continue;
    rows.push({ s, rel: or3.reduce((a, b) => a + b.c * b.v, 0) / (avg * 3 / 78) });
  }
  candidates[d] = rows.sort((a, b) => b.rel - a.rel).slice(0, TOPN).map(r => r.s);
}

// SPY: apakah di atas harga buka hari itu pada menit tertentu
const spyUp = {};
if (spy) for (const d of testDates) { const b = spy.days[d]?.bars; if (b?.length) { const o = b[0].o, m = {}; for (const x of b) m[x.min] = x.c > o; spyUp[d] = m; } }

// ------------------------------------------------------------------ simulasi
const cents = (x) => Math.floor(x * 100 + 1e-9) / 100;
function trade(bars, i, entryRaw, stop, k, flatMin) {
  const entry = Math.round(entryRaw * (1 + SLIP) * 100) / 100;
  stop = cents(stop);
  const risk = entry - stop;
  if (!(risk > 0) || risk < entry * 0.0015) return null;                 // stop terlalu dekat → komisi mendominasi
  const target = Math.round((entry + k * risk) * 100) / 100;
  let sh = Math.floor(RISK / risk);
  sh = Math.min(sh, Math.floor(MAXPOS / entry));
  if (sh < 1) return null;
  const feeB = orderFee(FEES, entry, sh, "buy");
  const maxLoss = sh * risk + feeB + orderFee(FEES, stop, sh, "sell");
  const rNet = (sh * (target - entry) - feeB - orderFee(FEES, target, sh, "sell")) / maxLoss;
  if (rNet < 0.8) return null;
  let exit = null, out = "flat";
  for (let j = i + 1; j < bars.length && bars[j].min <= flatMin; j++) {
    const b = bars[j];
    if (b.l <= stop) { exit = b.o < stop ? b.o : stop; out = "stop"; break; }
    if (b.h >= target) { exit = b.o > target ? b.o : target; out = "target"; break; }
    exit = b.c;
  }
  if (exit == null) exit = entry;
  const pnl = sh * (exit - entry) - feeB - orderFee(FEES, exit, sh, "sell");
  return { out, R: pnl / maxLoss };
}

function signal(p, d, cfg, w) {
  const bars = p.days[d]?.bars;
  if (!bars?.length) return null;
  const orB = bars.filter(b => b.min < OPEN + cfg.or);
  if (orB.length < cfg.or / 5) return null;
  const orH = Math.max(...orB.map(b => b.h)), orL = Math.min(...orB.map(b => b.l)), width = orH - orL;
  if (!(width > 0)) return null;
  let pv = 0, vv = 0, low = Infinity, broke = false, above = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    pv += ((b.h + b.l + b.c) / 3) * b.v; vv += b.v;
    const vwap = vv ? pv / vv : b.c;
    low = Math.min(low, b.l);
    if (b.min < OPEN + cfg.or) continue;
    if (b.min > w.lastEntryMin) return null;
    const mktOk = !cfg.mkt || !spy || spyUp[d]?.[b.min] === true;
    const vwapOk = !cfg.vwap || b.c > vwap;
    if (cfg.setup === "reclaim") {
      if (b.l < orL) broke = true;
      if (broke && b.c > orL) {
        if (!(mktOk && vwapOk)) continue;
        return { i, t: b.min, r: trade(bars, i, b.c, low - 0.01, cfg.k, w.flatMin) };
      }
      continue;
    }
    if (b.c > orH) above++; else above = 0;
    const need = cfg.setup === "orb2" ? 2 : 1;
    if (above < need) continue;
    if (b.c > orH + width) return null;                                   // terlalu jauh, tidak dikejar
    if (!(mktOk && vwapOk)) continue;
    const stop = cfg.stop === "or_low" ? orL : (orH + orL) / 2;
    return { i, t: b.min, r: trade(bars, i, b.c, stop, cfg.k, w.flatMin) };
  }
  return null;
}

function stats(list) {
  const rs = list.map(x => x.R), n = rs.length, sum = rs.reduce((a, b) => a + b, 0);
  const gw = rs.filter(r => r > 0).reduce((a, b) => a + b, 0), gl = -rs.filter(r => r < 0).reduce((a, b) => a + b, 0);
  let eq = 0, pk = 0, dd = 0; for (const r of rs) { eq += r; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); }
  return { n, avgR: n ? sum / n : 0, totalR: sum, win: n ? rs.filter(r => r > 0).length / n : 0, pf: gl ? gw / gl : (gw ? 99 : 0), dd,
    tp: list.filter(x => x.out === "target").length, sl: list.filter(x => x.out === "stop").length };
}

function run(cfg) {
  const all = [];
  for (const d of testDates) {
    const w = exitWindow(M, d, "close", cfg.cutoff);
    const day = [];
    for (const s of candidates[d]) { const x = signal(P.get(s), d, cfg, w); if (x?.r) day.push({ d, ...x.r, t: x.t }); }
    day.sort((a, b) => a.t - b.t);
    all.push(...day.slice(0, PER_DAY));
  }
  return { cfg, all: stats(all), ins: stats(all.filter(x => isIn.has(x.d))), oos: stats(all.filter(x => !isIn.has(x.d))) };
}

// ------------------------------------------------------------------ grid
const res = [];
for (const setup of ["orb", "orb2", "reclaim"]) for (const or of [15, 30]) for (const mkt of [false, true]) for (const vwap of [false, true])
  for (const stop of setup === "reclaim" ? ["day_low"] : ["or_mid", "or_low"]) for (const k of [1, 1.5, 2, 3]) for (const cutoff of ["23:00", ""])
    res.push(run({ setup, or, mkt, vwap, stop, k, cutoff }));

const name = (c) => `${c.setup} · OR${c.or} · ${c.stop} · ${c.k}R${c.mkt ? " · SPY naik" : ""}${c.vwap ? " · >VWAP" : ""} · beli s.d. ${c.cutoff || "15:25 ET"}`;
const MIN_IN = 40, MIN_OOS = 20;
const robust = res.filter(r => r.ins.n >= MIN_IN && r.oos.n >= MIN_OOS && r.ins.avgR > 0 && r.oos.avgR > 0)
  .sort((a, b) => Math.min(b.ins.avgR, b.oos.avgR) - Math.min(a.ins.avgR, a.oos.avgR));
const byIn = res.filter(r => r.ins.n >= MIN_IN).sort((a, b) => b.ins.avgR - a.ins.avgR).slice(0, 15);
const fR = (x) => `${x >= 0 ? "+" : ""}${x.toFixed(2)}`;
const row = (r) => `| ${name(r.cfg)} | ${r.ins.n} | ${fR(r.ins.avgR)} | ${(r.ins.win * 100).toFixed(0)}% | ${r.oos.n} | ${fR(r.oos.avgR)} | ${(r.oos.win * 100).toFixed(0)}% | ${r.all.pf.toFixed(2)} | ${r.all.dd.toFixed(1)} |`;
const head = "| skema | trade (pilih) | R/trade | menang | trade (uji) | R/trade | menang | PF total | DD R |\n|---|---|---|---|---|---|---|---|---|";
const base = res.find(r => r.cfg.setup === "orb" && r.cfg.or === 15 && !r.cfg.mkt && !r.cfg.vwap && r.cfg.stop === "or_mid" && r.cfg.k === 1.5 && r.cfg.cutoff === "23:00");
const md = [
  `## Uji skema US putaran 2 — ${testDates[0]} s.d. ${testDates.at(-1)} (${testDates.length} hari, ${P.size} saham, ${res.length} skema)`,
  `Bagian PILIH: ${testDates[0]}…${testDates[cut - 1]} (${cut} hari) · Bagian UJI: ${testDates[cut]}…${testDates.at(-1)} (${testDates.length - cut} hari)`,
  "", `Pembanding (setelan sekarang): ${base ? `pilih ${fR(base.ins.avgR)}R (${base.ins.n}) · uji ${fR(base.oos.avgR)}R (${base.oos.n})` : "-"}`, "",
  `### Lolos di kedua bagian (min ${MIN_IN} trade pilih, ${MIN_OOS} trade uji, R/trade positif di keduanya): ${robust.length}`,
  head, ...robust.slice(0, 20).map(row), "",
  "### 15 terbaik di bagian PILIH (lihat apakah bertahan di bagian UJI)", head, ...byIn.map(row),
].join("\n");
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
fs.mkdirSync("data/daytrade", { recursive: true });
fs.writeFileSync("data/daytrade/uji-skema-us.json", JSON.stringify({
  at: new Date().toISOString(), from: testDates[0], to: testDates.at(-1), days: testDates.length, splitAt: testDates[cut], symbols: P.size, spy: !!spy,
  results: res.map(r => ({ ...r.cfg, all: r.all, ins: r.ins, oos: r.oos })),
}));
