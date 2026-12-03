// Uji BSJP IDX dengan TARGET PERSEN (bukan jam) — data harian ±10 tahun.
// Usul Indra (3 Des 2026): keluar berdasarkan target %, bukan jam; IDX sering lanjut naik sampai 5%.
//   Skema A "target hari itu" : besok antre jual di TP; kalau sampai penutupan besok belum kena → jual di penutupan.
//   Skema B "tahan sampai kena": antre jual di TP + SL; kalau belum kena dua-duanya, posisi DITAHAN ke hari berikutnya
//                                (maks 10 hari bursa, lalu jual di penutupan hari ke-10 supaya modal tidak nyangkut).
// TP +2% / +3% / +5%. SL −3% / −5% (skema A juga diuji tanpa SL).
// Beli = harga penutupan hari D (antre pra-penutupan) untuk saham K1/K2 (lihat uji-bsjp-idx.mjs), maks 3 sinyal/hari.
// Data harian tidak tahu urutan di dalam hari: kalau di hari yang sama harga menyentuh TP DAN SL, versi KONSERVATIF
// menganggap SL dulu, versi OPTIMIS menganggap TP dulu. Hasil sebenarnya ada di antara keduanya.
// Gap: buka di atas TP → terjual di harga pembukaan; buka di bawah SL → terjual di harga pembukaan.
// Simulasi modal: maks 5 posisi bersamaan (20% ekuitas per posisi); sinyal saat slot penuh dilewati.
// Fee beli 0,15% + jual 0,25%, harga lelang tanpa selip. Universe = 134 saham likuid SAAT INI (likuiditas dicek per tanggal).
import fs from "node:fs";
import { MARKETS, floorTick, ceilTick } from "../lib/markets.js";
import { localParts } from "../lib/time.js";
import { yahooLive, yahooFixtures, mapLimit } from "../runner/sources.js";

const M = MARKETS.idx, tick = M.tick, BUY = 0.0015, SELL = 0.0025, PER_DAY = 3, MIN_VAL = 5e9, SLOTS = 5, MAX_HOLD = 10;
const Y = process.env.FIXTURES ? yahooFixtures(process.env.FIXTURES) : yahooLive();
const uni = JSON.parse(fs.readFileSync("data/daytrade/universe-idx.json", "utf8")).rows.map(r => r.symbol);

function parseDaily(json) {
  const r = json?.chart?.result?.[0]; if (!r) throw new Error("kosong");
  const q = r.indicators?.quote?.[0] || {}, rows = [];
  (r.timestamp || []).forEach((t, i) => { const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i], v = q.volume?.[i]; if (o > 0 && c > 0 && h > 0 && l > 0 && v > 0) rows.push({ d: localParts(t, M.tz).date, o, h, l, c, v }); });
  return rows.sort((a, b) => (a.d < b.d ? -1 : 1));
}
const data = new Map();
let fail = 0;
await mapLimit([...uni, "^JKSE"], 6, async (s) => { try { data.set(s, parseDaily(await Y.chart(s.startsWith("^") ? s : M.yahoo(s), "10y", "1d"))); } catch { fail++; } });
const ihsg = new Map((data.get("^JKSE") || []).map((x, i, a) => [x.d, i ? x.c / a[i - 1].c - 1 : 0]));
console.log(`data: ${data.size - 1} saham (${fail} gagal)`);

const araPct = (p) => (p <= 200 ? 0.35 : p <= 5000 ? 0.25 : 0.20);
const byDate = new Map();
for (const s of uni) {
  const a = data.get(s); if (!a) continue;
  for (let i = 21; i < a.length - 1; i++) {
    const x = a[i], p = a[i - 1];
    const avgVal = a.slice(i - 20, i).reduce((t, y) => t + y.c * y.v, 0) / 20;
    if (avgVal < MIN_VAL || x.c < 50) continue;
    const chg = x.c / p.c - 1;
    if (x.c >= x.h && chg >= araPct(p.c) - 0.01) continue;
    const ma20 = a.slice(i - 19, i + 1).reduce((t, y) => t + y.c, 0) / 20, ma5 = a.slice(i - 4, i + 1).reduce((t, y) => t + y.c, 0) / 5;
    (byDate.get(x.d) || byDate.set(x.d, []).get(x.d)).push({ s, i, d: x.d, c: x.c, chg, pos: x.h > x.l ? (x.c - x.l) / (x.h - x.l) : 0.5, valR: (x.c * x.v) / avgVal, ma20, ma5 });
  }
}
const KRIT = {
  K1: (x) => x.chg >= 0.03 && x.pos >= 0.75 && x.valR >= 1.5,
  K2: (x) => x.chg >= 0.03 && x.pos >= 0.75 && x.valR >= 1.5 && x.c > x.ma20 && x.ma5 > x.ma20,
};
const net = (e, x) => (x * (1 - SELL)) / (e * (1 + BUY)) - 1;

// hasil satu posisi: {exit, days, out, exitIdx}
function exitOf(a, i, e, cfg, optimistic) {
  const tp = ceilTick(e * (1 + cfg.tp), tick), sl = cfg.sl ? floorTick(e * (1 - cfg.sl), tick) : null;
  const last = cfg.scheme === "A" ? i + 1 : Math.min(i + MAX_HOLD, a.length - 1);
  for (let j = i + 1; j <= last && j < a.length; j++) {
    const b = a[j];
    if (b.o >= tp) return { exit: b.o, out: "tp", days: j - i, j };
    if (sl != null && b.o <= sl) return { exit: b.o, out: "sl", days: j - i, j };
    const hT = b.h >= tp, hS = sl != null && b.l <= sl;
    if (hT && hS) return optimistic ? { exit: tp, out: "tp", days: j - i, j } : { exit: sl, out: "sl", days: j - i, j };
    if (hT) return { exit: tp, out: "tp", days: j - i, j };
    if (hS) return { exit: sl, out: "sl", days: j - i, j };
  }
  const j = Math.min(last, a.length - 1);
  return j > i ? { exit: a[j].c, out: "waktu", days: j - i, j } : null;
}

const dates = [...byDate.keys()].sort();
const dateIdx = new Map(dates.map((d, k) => [d, k]));
function run(cfg) {
  const sig = [];
  for (const d of dates) {
    if (cfg.ihsg && !(ihsg.get(d) > 0)) continue;
    for (const x of byDate.get(d).filter(KRIT[cfg.k]).sort((p, q) => q.valR - p.valR).slice(0, PER_DAY)) {
      const a = data.get(x.s), e = x.c;
      const c = exitOf(a, x.i, e, cfg, false), o = exitOf(a, x.i, e, cfg, true);
      if (!c || !o) continue;
      sig.push({ d, r: net(e, c.exit), ro: net(e, o.exit), out: c.out, days: c.days, endD: a[c.j].d });
    }
  }
  // modal: maks SLOTS posisi bersamaan, 1/SLOTS ekuitas per posisi saat masuk (hasil versi konservatif)
  let cash = 1, open = [], pk = 1, dd = 0;
  const bySig = new Map(); for (const s of sig) (bySig.get(s.d) || bySig.set(s.d, []).get(s.d)).push(s);
  for (const d of dates) {
    for (const p of open.filter(p => p.endD <= d)) cash += p.amt * (1 + p.r);
    open = open.filter(p => p.endD > d);
    const eqNow = cash + open.reduce((t, p) => t + p.amt, 0);
    for (const s of bySig.get(d) || []) { if (open.length >= SLOTS) break; const amt = Math.min(cash, eqNow / SLOTS); if (amt <= 0) break; cash -= amt; open.push({ ...s, amt }); }
    const eq = cash + open.reduce((t, p) => t + p.amt, 0); pk = Math.max(pk, eq); dd = Math.max(dd, 1 - eq / pk);
  }
  const eqEnd = cash + open.reduce((t, p) => t + p.amt * (1 + p.r), 0);
  const nYears = (Date.parse(dates.at(-1)) - Date.parse(dates[0])) / (365.25 * 864e5);
  const st = (k) => { const rs = sig.map(s => s[k]); const n = rs.length, gw = rs.filter(r => r > 0).reduce((a, b) => a + b, 0), gl = -rs.filter(r => r < 0).reduce((a, b) => a + b, 0); return { n, avg: n ? rs.reduce((a, b) => a + b, 0) / n : 0, win: n ? rs.filter(r => r > 0).length / n : 0, pf: gl ? gw / gl : 0 }; };
  const yr = {}; for (const s of sig) (yr[s.d.slice(0, 4)] ||= []).push(s.r);
  const yrs = Object.fromEntries(Object.entries(yr).map(([y, a]) => [y, a.reduce((t, x) => t + x, 0) / a.length]));
  const ys = Object.keys(yrs).sort();
  const r = { cfg, kons: st("r"), opt: st("ro"), tp: sig.filter(s => s.out === "tp").length / (sig.length || 1), sl: sig.filter(s => s.out === "sl").length / (sig.length || 1),
    days: sig.reduce((t, s) => t + s.days, 0) / (sig.length || 1), cagr: eqEnd ** (1 / nYears) - 1, dd, yrs, yPos: ys.filter(y => yrs[y] > 0).length, nY: ys.length };
  r.pass = r.kons.n >= 200 && r.kons.avg >= 0.003 && r.kons.pf >= 1.2 && r.yPos >= Math.ceil(r.nY * 0.7) && ys.slice(-3).every(y => yrs[y] > 0);
  return r;
}
const res = [];
for (const scheme of ["A", "B"]) for (const k of ["K1", "K2"]) for (const ihsgF of [false, true]) for (const tp of [0.02, 0.03, 0.05]) for (const sl of scheme === "A" ? [null, 0.03] : [0.03, 0.05])
  res.push(run({ scheme, k, ihsg: ihsgF, tp, sl }));

const P = (x) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(2)}%`, pc = (x) => `${Math.round(x * 100)}%`;
const name = (c) => `${c.scheme === "A" ? "A hari itu" : "B tahan ≤10 hari"} · ${c.k}${c.ihsg ? "+IHSG" : ""} · TP +${pc(c.tp)}${c.sl ? " · SL −" + pc(c.sl) : " · tanpa SL"}`;
const years = [...new Set(res.flatMap(r => Object.keys(r.yrs)))].sort();
const md = [
  `## Uji BSJP IDX dengan target persen — data harian ${dates[0]} s.d. ${dates.at(-1)}`, "",
  "% bersih per trade (fee 0,15% + 0,25%). Konservatif = kalau TP & SL tersentuh di hari yang sama dianggap SL dulu; optimis = TP dulu.", "",
  "| skema | trade | %/trade konservatif | %/trade optimis | menang | kena TP | kena SL | rata-rata tahan | PF | per tahun (modal, 5 slot) | drawdown | tahun untung | lolos |",
  "|---|---|---|---|---|---|---|---|---|---|---|---|---|",
  ...res.map(r => `| ${name(r.cfg)} | ${r.kons.n} | ${P(r.kons.avg)} | ${P(r.opt.avg)} | ${pc(r.kons.win)} | ${pc(r.tp)} | ${pc(r.sl)} | ${r.days.toFixed(1)} hari | ${r.kons.pf.toFixed(2)} | ${P(r.cagr)} | -${pc(r.dd)} | ${r.yPos}/${r.nY} | ${r.pass ? "✅" : "—"} |`),
  "", "### %/trade per tahun (konservatif)", "", `| skema | ${years.join(" | ")} |`, `|---|${years.map(() => "---").join("|")}|`,
  ...res.map(r => `| ${name(r.cfg)} | ${years.map(y => r.yrs[y] == null ? "·" : P(r.yrs[y])).join(" | ")} |`),
].join("\n");
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
fs.mkdirSync("data/daytrade", { recursive: true });
fs.writeFileSync("data/daytrade/uji-bsjp-target.json", JSON.stringify({ at: new Date().toISOString(), from: dates[0], to: dates.at(-1), res }));
