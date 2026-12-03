// Uji BSJP IDX jangka panjang (data HARIAN ±10 tahun) — memeriksa kandidat dari putaran 1:
// "K1 naik kuat + IHSG naik, jual 09:30" (lolos di data 5 menit, tapi hanya 68 trade).
// Data harian tidak punya harga 09:30, jadi penguji terdekat = JUAL DI HARGA PEMBUKAAN besok (pra-pembukaan).
// Kalau keuntungannya memang terjadi di awal pagi, seharusnya terlihat juga di harga pembukaan selama bertahun-tahun.
//
// Hari D (saat penutupan): saham likuid hari itu (rata-rata nilai transaksi 20 hari ≥ Rp5 M — dihitung per tanggal,
// bukan pakai daftar sekarang saja), harga ≥ 50, tidak ditutup di batas ARA.
//   K1 naik kuat   : naik ≥3%, tutup di 25% teratas rentang, nilai transaksi ≥1,5× rata-rata 20 hari
//   K2 naik + tren : K1 + harga > MA20 dan MA5 > MA20
//   K3 naik tenang : naik 1–5%, tutup di 20% teratas rentang, harga > MA20
//   Filter IHSG naik (ditutup naik hari D): ya / tidak.  Maks 3 saham/hari (nilai transaksi relatif tertinggi).
// Beli = harga penutupan D (antre di pra-penutupan → terisi di harga lelang penutupan, tanpa selip tick);
// jual di pembukaan = harga lelang pra-pembukaan. (Versi pertama memakai +1 tick → terlalu berat untuk order lelang.)
// Keluar besok (D+1):
//   X1 jual di harga pembukaan · X2 antre jual TP +2%, kalau tidak kena jual di penutupan
//   X3 antre jual TP +3%, kalau tidak kena jual di penutupan · X4 jual di penutupan (acuan: tahan 1 hari)
// Biaya beli 0,15% + jual 0,25%. Simulasi modal: 3 slot sama besar, slot kosong = kas menganggur.
// Lolos: ≥ +0,30%/trade bersih, PF ≥ 1,2, untung di ≥7 dari ~10 tahun, dan 3 tahun terakhir untung semua.
// Bias: daftar saham = 134 saham likuid SAAT INI (saham yang dulu likuid lalu tenggelam/delisting tidak ikut) →
// hasil cenderung terlalu bagus, terutama di tahun-tahun awal.
import fs from "node:fs";
import { MARKETS, floorTick, ceilTick } from "../lib/markets.js";
import { localParts } from "../lib/time.js";
import { yahooLive, yahooFixtures, mapLimit } from "../runner/sources.js";

const M = MARKETS.idx, tick = M.tick, BUY = 0.0015, SELL = 0.0025, PER_DAY = 3, MIN_VAL = 5e9;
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
console.log(`data: ${data.size - 1} saham (${fail} gagal), IHSG ${ihsg.size} hari`);

const araPct = (p) => (p <= 200 ? 0.35 : p <= 5000 ? 0.25 : 0.20);
// kandidat per tanggal
const byDate = new Map();
for (const s of uni) {
  const a = data.get(s); if (!a) continue;
  for (let i = 21; i < a.length - 1; i++) {
    const x = a[i], p = a[i - 1], n = a[i + 1];
    const avgVal = a.slice(i - 20, i).reduce((t, y) => t + y.c * y.v, 0) / 20;
    if (avgVal < MIN_VAL || x.c < 50) continue;
    const chg = x.c / p.c - 1;
    if (x.c >= x.h && chg >= araPct(p.c) - 0.01) continue;              // ditutup di ARA → antre beli tidak terisi
    const ma20 = a.slice(i - 19, i + 1).reduce((t, y) => t + y.c, 0) / 20, ma5 = a.slice(i - 4, i + 1).reduce((t, y) => t + y.c, 0) / 5;
    const st = { s, d: x.d, c: x.c, chg, pos: x.h > x.l ? (x.c - x.l) / (x.h - x.l) : 0.5, valR: (x.c * x.v) / avgVal, ma20, ma5, n };
    (byDate.get(x.d) || byDate.set(x.d, []).get(x.d)).push(st);
  }
}
const KRIT = {
  K1: (x) => x.chg >= 0.03 && x.pos >= 0.75 && x.valR >= 1.5,
  K2: (x) => x.chg >= 0.03 && x.pos >= 0.75 && x.valR >= 1.5 && x.c > x.ma20 && x.ma5 > x.ma20,
  K3: (x) => x.chg >= 0.01 && x.chg <= 0.05 && x.pos >= 0.8 && x.c > x.ma20,
};
const EXIT = {
  X1: { label: "jual di harga pembukaan", fn: (e, n) => n.o },
  X2: { label: "TP +2%, kalau tidak kena jual di penutupan", fn: (e, n) => { const t = ceilTick(e * 1.02, tick); return n.o >= t ? n.o : n.h >= t ? t : n.c; } },
  X3: { label: "TP +3%, kalau tidak kena jual di penutupan", fn: (e, n) => { const t = ceilTick(e * 1.03, tick); return n.o >= t ? n.o : n.h >= t ? t : n.c; } },
  X4: { label: "jual di penutupan (tahan 1 hari, acuan)", fn: (e, n) => n.c },
};
const net = (e, x) => (x * (1 - SELL)) / (e * (1 + BUY)) - 1;
const dates = [...byDate.keys()].sort();
function run(cfg) {
  const trades = [];
  let eq = 1, pk = 1, dd = 0;
  for (const d of dates) {
    if (cfg.ihsg && !(ihsg.get(d) > 0)) continue;
    const picks = byDate.get(d).filter(KRIT[cfg.k]).sort((a, b) => b.valR - a.valR).slice(0, PER_DAY);
    if (!picks.length) continue;
    let dayR = 0;
    for (const x of picks) { const e = x.c, ex = EXIT[cfg.x].fn(e, x.n); const r = net(e, ex); trades.push({ d, r, g: ex / e - 1 }); dayR += r / PER_DAY; }
    eq *= 1 + dayR; pk = Math.max(pk, eq); dd = Math.max(dd, 1 - eq / pk);
  }
  const rs = trades.map(t => t.r), n = rs.length, sum = rs.reduce((a, b) => a + b, 0);
  const gw = rs.filter(r => r > 0).reduce((a, b) => a + b, 0), gl = -rs.filter(r => r < 0).reduce((a, b) => a + b, 0);
  const years = {};
  for (const t of trades) { const y = t.d.slice(0, 4); (years[y] ||= []).push(t.r); }
  const yr = Object.fromEntries(Object.entries(years).map(([y, a]) => [y, { n: a.length, avg: a.reduce((s, x) => s + x, 0) / a.length }]));
  const ys = Object.keys(yr).sort(), yPos = ys.filter(y => yr[y].avg > 0).length, last3 = ys.slice(-3).every(y => yr[y].avg > 0);
  const nYears = (Date.parse(dates.at(-1)) - Date.parse(dates[0])) / (365.25 * 864e5);
  const gross = n ? trades.reduce((a, t) => a + t.g, 0) / n : 0;
  const r = { cfg, n, avg: n ? sum / n : 0, gross, win: n ? rs.filter(x => x > 0).length / n : 0, pf: gl ? gw / gl : 0, cagr: eq ** (1 / nYears) - 1, dd, yr, yPos, nY: ys.length, last3 };
  r.pass = n >= 200 && r.avg >= 0.003 && r.pf >= 1.2 && yPos >= Math.ceil(ys.length * 0.7) && last3;
  return r;
}
const res = [];
for (const k of ["K1", "K2", "K3"]) for (const ihsgF of [true, false]) for (const x of ["X1", "X2", "X3", "X4"]) res.push(run({ k, ihsg: ihsgF, x }));

const P = (x) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(2)}%`;
const name = (c) => `${c.k}${c.ihsg ? " + IHSG naik" : ""} · ${EXIT[c.x].label}`;
const years = [...new Set(res.flatMap(r => Object.keys(r.yr)))].sort();
const md = [
  `## Uji BSJP IDX — data harian ${dates[0]} s.d. ${dates.at(-1)} (${data.size - 1} saham)`, "",
  "% bersih per trade setelah fee beli 0,15% + jual 0,25% (harga lelang, tanpa selip). Kolom kotor = sebelum fee. Modal: 3 slot sama besar.", "",
  `| skema | trade | kotor | %/trade | menang | PF | per tahun (modal) | drawdown | tahun untung | lolos |`, "|---|---|---|---|---|---|---|---|---|---|",
  ...res.map(r => `| ${name(r.cfg)} | ${r.n} | ${P(r.gross)} | ${P(r.avg)} | ${Math.round(r.win * 100)}% | ${r.pf.toFixed(2)} | ${P(r.cagr)} | -${(r.dd * 100).toFixed(0)}% | ${r.yPos}/${r.nY} | ${r.pass ? "✅" : "—"} |`),
  "", "### %/trade per tahun", "", `| skema | ${years.join(" | ")} |`, `|---|${years.map(() => "---").join("|")}|`,
  ...res.map(r => `| ${name(r.cfg)} | ${years.map(y => r.yr[y] ? `${P(r.yr[y].avg)} (${r.yr[y].n})` : "·").join(" | ")} |`),
].join("\n");
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
fs.mkdirSync("data/daytrade", { recursive: true });
fs.writeFileSync("data/daytrade/uji-bsjp-idx.json", JSON.stringify({ at: new Date().toISOString(), from: dates[0], to: dates.at(-1), res }));
