// Uji skema IDX putaran 1 — dua keluarga skema, dua jenis data.
//
// A. DAY TRADE (opening range): beli saat breakout pagi, jual di hari yang sama (akhir sesi 1 / akhir sesi 2).
//    Kandidat harian = 40 saham dengan opening range paling ramai (universe likuid runner, nilai transaksi ≥ Rp5 M).
//    Cara masuk: orb (bar tutup di atas OR high) · orb2 (2 bar berturut-turut) · reclaim (sempat jebol OR low lalu balik).
//    Stop: bawah OR / −2% / −3%. Target: +2% / +3% / +4% (minimal +2% — fee pulang-pergi ±0,4%).
// B. BSJP (beli sore jual pagi): beli di harga penutupan saham yang "trennya bagus hari itu", jual besok pagi —
//    TIDAK di detik pembukaan (30 menit awal sangat volatil), tapi 09:30 / 10:00 / TP selama pagi.
//    Kriteria (ditentukan di awal):
//      K1 naik kuat   : naik ≥3%, tutup di 25% teratas rentang hari itu, nilai transaksi ≥1,5× rata-rata 20 hari
//      K2 naik + tren : K1 + harga > MA20 dan MA5 > MA20
//      K3 naik tenang : naik 1–5%, tutup di 20% teratas rentang, harga > MA20 (tidak terlalu jauh terbang)
//    Saham yang ditutup di batas ARA dilewati (antrean beli tidak terisi). Maks 3 saham/hari (nilai transaksi relatif tertinggi).
//    Keluar besok: E1 jual 09:30 · E2 jual 10:00 · E3 TP +2% s.d. 10:00 lalu jual 10:00 · E4 TP +3% / SL −3% s.d. akhir sesi 1.
// Filter opsional: IHSG naik (day trade: IHSG di atas harga bukanya saat entry; BSJP: IHSG ditutup naik hari itu).
//
// Biaya: beli 0,15% + jual 0,25% (termasuk PPh 0,1%), entry +1 tick (selip). Hasil per trade = % bersih dari nilai beli
// (lot 100 lembar hanya memengaruhi jumlah rupiah, bukan persentase).
// Data: (1) 5 menit ±60 hari → 60% hari pertama untuk MEMILIH, 40% terakhir untuk MENGUJI;
//       (2) per jam ±2 tahun → bukti jangka panjang (per tahun & per kuartal).
// Lolos: rata-rata ≥ +0,30%/trade bersih, PF ≥ 1,2, positif di kedua bagian (dan ≥5/8 kuartal untuk data per jam).
// Universe = daftar saham likuid SAAT INI (bias bertahan hidup → hasil cenderung sedikit terlalu bagus).
import fs from "node:fs";
import { MARKETS, exitWindow, floorTick, ceilTick } from "../lib/markets.js";
import { parseChart } from "../lib/engine.js";
import { localParts } from "../lib/time.js";
import { yahooLive, yahooFixtures, mapLimit } from "../runner/sources.js";

const M = MARKETS.idx, tick = M.tick;
const BUY = 0.0015, SELL = 0.0025, PER_DAY = 3, TOPN = 40;
const Y = process.env.FIXTURES ? yahooFixtures(process.env.FIXTURES) : yahooLive();
const nowSec = Math.floor(Date.now() / 1000);
const uni = JSON.parse(fs.readFileSync("data/daytrade/universe-idx.json", "utf8")).rows.map(r => r.symbol);

// ------------------------------------------------------------------ data
function parseDaily(json) {
  const r = json?.chart?.result?.[0]; if (!r) throw new Error("kosong");
  const q = r.indicators?.quote?.[0] || {}, m = new Map();
  (r.timestamp || []).forEach((t, i) => { const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i], v = q.volume?.[i]; if (o > 0 && c > 0 && h > 0 && l > 0) m.set(localParts(t, M.tz).date, { o, h, l, c, v: v || 0 }); });
  return m;
}
function parseHourly(json) {
  const r = json?.chart?.result?.[0]; if (!r) throw new Error("kosong");
  const q = r.indicators?.quote?.[0] || {}, days = {};
  (r.timestamp || []).forEach((t, i) => {
    const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i], v = q.volume?.[i];
    if (!(o > 0 && c > 0 && h > 0 && l > 0)) return;
    const p = localParts(t, M.tz);
    if (p.min < 540 || p.min >= 16 * 60) return;
    (days[p.date] ||= []).push({ min: p.min, o, h, l, c, v: v || 0, len: 60 });
  });
  for (const d of Object.keys(days)) { days[d].sort((a, b) => a.min - b.min); if (days[d][0].min !== 540) delete days[d]; }
  return days;
}
const five = new Map(), hour = new Map(), daily = new Map();
let fail = 0;
const all = [...uni, "^JKSE"];
await mapLimit(all, 4, async (s) => {
  const y = s.startsWith("^") ? s : M.yahoo(s);
  try { daily.set(s, parseDaily(await Y.chart(y, "3y", "1d"))); } catch { fail++; return; }
  try { const p = parseChart(await Y.chart(y, "60d", "5m"), M, nowSec); const d = {}; for (const [k, v] of Object.entries(p.days)) if (v.bars?.length) d[k] = v.bars.map(b => ({ ...b, len: 5 })); five.set(s, d); } catch {}
  try { hour.set(s, parseHourly(await Y.chart(y, "730d", "1h"))); } catch {}
});
console.log(`data: harian ${daily.size}, 5 menit ${five.size}, per jam ${hour.size} (gagal ${fail})`);
const ihIndex = (days) => Object.fromEntries(Object.entries(days || {}).map(([d, b]) => [d, { open: b[0]?.o, by: Object.fromEntries(b.map(x => [x.min, x.c])) }]));
const IHSG = { d: daily.get("^JKSE") || new Map(), five: ihIndex(five.get("^JKSE")), hour: ihIndex(hour.get("^JKSE")) };
const ihPrev = new Map(); { let prev = null; for (const k of [...IHSG.d.keys()].sort()) { ihPrev.set(k, prev); prev = k; } }
const stocks = uni.filter(s => daily.has(s));

// statistik harian per saham: perubahan, posisi tutup dalam rentang, nilai relatif, MA
const dayStat = new Map();
for (const s of stocks) {
  const m = daily.get(s), keys = [...m.keys()].sort(), out = new Map();
  keys.forEach((d, i) => {
    if (i < 21) return;
    const x = m.get(d), prev = m.get(keys[i - 1]);
    const last20 = keys.slice(i - 20, i).map(k => m.get(k));
    const avgVal = last20.reduce((a, b) => a + b.c * b.v, 0) / 20;
    const ma20 = keys.slice(i - 19, i + 1).reduce((a, k) => a + m.get(k).c, 0) / 20;
    const ma5 = keys.slice(i - 4, i + 1).reduce((a, k) => a + m.get(k).c, 0) / 5;
    out.set(d, { ...x, chg: x.c / prev.c - 1, pos: x.h > x.l ? (x.c - x.l) / (x.h - x.l) : 0.5, valR: avgVal > 0 ? (x.c * x.v) / avgVal : 0, avgVal, ma20, ma5, next: keys[i + 1] || null });
  });
  dayStat.set(s, out);
}

// ------------------------------------------------------------------ util
const net = (entry, exit) => (exit * (1 - SELL)) / (entry * (1 + BUY)) - 1;
function stats(list) {
  const rs = list.map(x => x.r), n = rs.length, sum = rs.reduce((a, b) => a + b, 0);
  const gw = rs.filter(r => r > 0).reduce((a, b) => a + b, 0), gl = -rs.filter(r => r < 0).reduce((a, b) => a + b, 0);
  let eq = 0, pk = 0, dd = 0; for (const r of rs) { eq += r; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); }
  return { n, avg: n ? sum / n : 0, total: sum, win: n ? rs.filter(r => r > 0).length / n : 0, pf: gl ? gw / gl : (gw ? 99 : 0), dd };
}
// keluar: periksa bar demi bar (stop dulu kalau satu bar kena dua-duanya → konservatif)
function walk(bars, from, until, entry, stop, target, fallbackMin) {
  let last = null;
  for (let j = from; j < bars.length; j++) {
    const b = bars[j];
    if (b.min > until) break;
    if (stop != null && b.l <= stop) return { exit: b.o < stop ? b.o : stop, out: "stop" };
    if (target != null && b.h >= target) return { exit: b.o > target ? b.o : target, out: "target" };
    last = b;
    if (fallbackMin != null && b.min + b.len >= fallbackMin) break;
  }
  return last ? { exit: last.c, out: "waktu" } : null;
}

// ------------------------------------------------------------------ A. day trade opening range
function candidatesFor(src, d, orMin) {
  const rows = [];
  for (const s of stocks) {
    const b = src.get(s)?.[d], st = dayStat.get(s)?.get(d);
    if (!b?.length || !st || b[0].c < 50) continue;
    const orV = b.filter(x => x.min < 540 + orMin).reduce((a, x) => a + x.c * x.v, 0);
    rows.push({ s, rel: orV / st.avgVal });
  }
  return rows.sort((a, b) => b.rel - a.rel).slice(0, TOPN).map(r => r.s);
}
function orbSignal(bars, ih, cfg, w) {
  const orB = bars.filter(b => b.min < 540 + cfg.or);
  if (!orB.length) return null;
  const orH = Math.max(...orB.map(b => b.h)), orL = Math.min(...orB.map(b => b.l)), width = orH - orL;
  if (!(width > 0)) return null;
  const ihOpen = ih?.open;
  let above = 0, broke = false;
  for (let i = orB.length; i < bars.length; i++) {
    const b = bars[i];
    if (b.min + b.len > w.lastEntryMin + 5) return null;
    const ihc = ih?.by[b.min];
    const ok = !cfg.ihsg || (ihc != null && ihOpen && ihc > ihOpen);
    let go = false;
    if (cfg.setup === "reclaim") { if (b.l < orL) broke = true; go = broke && b.c > orL; }
    else { above = b.c > orH ? above + 1 : 0; go = above >= (cfg.setup === "orb2" ? 2 : 1); if (go && b.c > orH + width) return null; }
    if (!go) continue;
    if (!ok) { if (cfg.setup === "reclaim") return null; continue; }
    const entry = b.c + tick(b.c);
    const stop = cfg.stop === "or_low" ? floorTick(Math.min(orL, entry - tick(entry)), tick) : floorTick(entry * (1 - cfg.stop), tick);
    const target = ceilTick(entry * (1 + cfg.tgt), tick);
    const x = walk(bars, i + 1, w.flatMin, entry, stop, target);
    return x && { t: b.min, r: net(entry, x.exit), out: x.out };
  }
  return null;
}
function runOrb(src, dates, cfg, ihSrc) {
  const out = [];
  for (const d of dates) {
    const w = exitWindow(M, d, cfg.exit);
    if (!w) continue;
    const day = [];
    for (const s of cands[cfg.gran][cfg.or][d] || []) { const x = orbSignal(src.get(s)[d], ihSrc[d], cfg, w); if (x) day.push({ d, ...x }); }
    day.sort((a, b) => a.t - b.t);
    out.push(...day.slice(0, PER_DAY));
  }
  return out;
}

// ------------------------------------------------------------------ B. BSJP
const KRIT = {
  K1: (x) => x.chg >= 0.03 && x.pos >= 0.75 && x.valR >= 1.5,
  K2: (x) => x.chg >= 0.03 && x.pos >= 0.75 && x.valR >= 1.5 && x.c > x.ma20 && x.ma5 > x.ma20,
  K3: (x) => x.chg >= 0.01 && x.chg <= 0.05 && x.pos >= 0.8 && x.c > x.ma20,
};
const EXIT = {
  E1: { label: "jual 09:30", until: 570, fb: 570 },
  E2: { label: "jual 10:00", until: 600, fb: 600 },
  E3: { label: "TP +2% s.d. 10:00 lalu jual", until: 600, fb: 600, tp: 0.02 },
  E4: { label: "TP +3% / SL −3% s.d. akhir sesi 1", until: null, tp: 0.03, sl: 0.03 },
};
function runBsjp(src, dates, cfg) {
  const out = [];
  for (const d of dates) {
    const ihD = IHSG.d.get(d), ihP = ihPrev.get(d);
    if (cfg.ihsg && !(ihD && ihP && ihD.c > IHSG.d.get(ihP).c)) continue;
    const picks = [];
    for (const s of stocks) {
      const x = dayStat.get(s)?.get(d);
      if (!x || !x.next || x.c < 50) continue;
      if (x.chg >= 0.19 && x.c >= x.h) continue;                         // ditutup di ARA → tidak bisa beli
      if (!KRIT[cfg.k](x)) continue;
      picks.push({ s, x });
    }
    picks.sort((a, b) => b.x.valR - a.x.valR);
    for (const { s, x } of picks.slice(0, PER_DAY)) {
      const bars = src.get(s)?.[x.next];
      if (!bars?.length) continue;
      const e = EXIT[cfg.exit];
      const entry = x.c + tick(x.c);
      const ss = M.sessions(x.next);
      const until = e.until ?? flatSesi1(ss);
      const x2 = walk(bars, 0, until, entry, e.sl ? floorTick(entry * (1 - e.sl), tick) : null, e.tp ? ceilTick(entry * (1 + e.tp), tick) : null, e.fb);
      if (x2) out.push({ d, r: net(entry, x2.exit), out: x2.out });
    }
  }
  return out;
}
const flatSesi1 = (ss) => ss[0][1] - 5;

// ------------------------------------------------------------------ jalankan
const datesOf = (src) => [...new Set([...src.values()].flatMap(d => Object.keys(d)))].sort().filter(d => M.sessions(d));
const D5 = datesOf(five).filter(d => [...dayStat.values()].some(m => m.has(d))).slice(-60);
const DH = datesOf(hour).filter(d => [...dayStat.values()].some(m => m.has(d)));
const cut5 = Math.round(D5.length * 0.6), in5 = new Set(D5.slice(0, cut5));
const half = DH[Math.floor(DH.length / 2)], Q = Array.from({ length: 8 }, (_, q) => DH[Math.floor(DH.length * q / 8)]);
const cands = { five: { 15: {}, 30: {} }, hour: { 60: {} } };
for (const d of D5) { cands.five[15][d] = candidatesFor(five, d, 15); cands.five[30][d] = candidatesFor(five, d, 30); }
for (const d of DH) cands.hour[60][d] = candidatesFor(hour, d, 60);
console.log(`hari: 5 menit ${D5.length} (${D5[0]} … ${D5.at(-1)}), per jam ${DH.length} (${DH[0]} … ${DH.at(-1)})`);

function judge5(list) {
  const r = { all: stats(list), ins: stats(list.filter(x => in5.has(x.d))), oos: stats(list.filter(x => !in5.has(x.d))) };
  r.pass = r.ins.n >= 30 && r.oos.n >= 15 && r.ins.avg > 0 && r.oos.avg > 0 && r.all.avg >= 0.003 && r.all.pf >= 1.2;
  return r;
}
function judgeH(list) {
  const q = Q.map((from, i) => stats(list.filter(x => x.d >= from && (i === 7 || x.d < Q[i + 1]))));
  const r = { all: stats(list), y1: stats(list.filter(x => x.d < half)), y2: stats(list.filter(x => x.d >= half)), q, qPos: q.filter(x => x.n && x.avg > 0).length };
  r.pass = r.all.n >= 150 && r.all.avg >= 0.003 && r.all.pf >= 1.2 && r.y1.avg > 0 && r.y2.avg > 0 && r.qPos >= 5;
  return r;
}
const res = { orb5: [], orbH: [], bsjp5: [], bsjpH: [] };
for (const setup of ["orb", "orb2", "reclaim"]) for (const or of [15, 30]) for (const ihsg of [false, true]) for (const stop of ["or_low", 0.02, 0.03]) for (const tgt of [0.02, 0.03, 0.04]) for (const exit of ["sesi1", "close"]) {
  const cfg = { gran: "five", setup, or, ihsg, stop, tgt, exit };
  res.orb5.push({ cfg, ...judge5(runOrb(five, D5, cfg, IHSG.five)) });
}
for (const setup of ["orb", "reclaim"]) for (const ihsg of [false, true]) for (const stop of ["or_low", 0.02, 0.03]) for (const tgt of [0.02, 0.03, 0.04]) for (const exit of ["sesi1", "close"]) {
  const cfg = { gran: "hour", setup, or: 60, ihsg, stop, tgt, exit };
  res.orbH.push({ cfg, ...judgeH(runOrb(hour, DH, cfg, IHSG.hour)) });
}
for (const k of ["K1", "K2", "K3"]) for (const ihsg of [false, true]) for (const exit of ["E1", "E2", "E3", "E4"]) {
  res.bsjp5.push({ cfg: { k, ihsg, exit }, ...judge5(runBsjp(five, D5.slice(0, -1), { k, ihsg, exit })) });
  if (exit !== "E1") res.bsjpH.push({ cfg: { k, ihsg, exit }, ...judgeH(runBsjp(hour, DH.slice(0, -1), { k, ihsg, exit })) });
}

// ------------------------------------------------------------------ laporan
const P = (x) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(2)}%`;
const pct = (x) => (typeof x === "number" ? `${Math.round(x * 100)}%` : x);
const nOrb = (c) => `${c.setup}${c.gran === "five" ? " OR" + c.or : " OR60"} · stop ${c.stop === "or_low" ? "bawah OR" : "−" + pct(c.stop)} · TP +${pct(c.tgt)} · jual ${c.exit === "sesi1" ? "akhir sesi 1" : "akhir sesi 2"}${c.ihsg ? " · IHSG naik" : ""}`;
const nB = (c) => `BSJP ${c.k} · ${EXIT[c.exit].label}${c.ihsg ? " · IHSG naik" : ""}`;
const row5 = (r, nm) => `| ${nm} | ${r.ins.n} | ${P(r.ins.avg)} | ${r.oos.n} | ${P(r.oos.avg)} | ${pct(r.all.win)} | ${r.all.pf.toFixed(2)} | ${r.pass ? "✅" : "—"} |`;
const rowH = (r, nm) => `| ${nm} | ${r.all.n} | ${P(r.all.avg)} | ${pct(r.all.win)} | ${r.all.pf.toFixed(2)} | ${P(r.y1.avg)} | ${P(r.y2.avg)} | ${r.qPos}/8 | ${r.pass ? "✅" : "—"} |`;
const h5 = "| skema | trade pilih | %/trade | trade uji | %/trade | menang | PF | lolos |\n|---|---|---|---|---|---|---|---|";
const hH = "| skema | trade | %/trade | menang | PF | tahun 1 | tahun 2 | kuartal + | lolos |\n|---|---|---|---|---|---|---|---|---|";
const by5 = (a) => [...a].filter(r => r.ins.n >= 20).sort((x, y) => Math.min(y.ins.avg, y.oos.avg) - Math.min(x.ins.avg, x.oos.avg));
const byH = (a) => [...a].filter(r => r.all.n >= 50).sort((x, y) => y.all.avg - x.all.avg);
const md = [
  `## Uji skema IDX putaran 1`,
  `5 menit: ${D5[0]} … ${D5.at(-1)} (${D5.length} hari; pilih s.d. ${D5[cut5 - 1]}, uji mulai ${D5[cut5]}) · per jam: ${DH[0]} … ${DH.at(-1)} (${DH.length} hari) · ${stocks.length} saham`,
  `Hasil = % bersih per trade setelah fee beli 0,15% + jual 0,25% dan selip 1 tick. Lolos: ≥ +0,30%/trade, PF ≥ 1,2, positif di semua bagian.`, "",
  `### A. Day trade opening range — data 5 menit (${res.orb5.filter(r => r.pass).length} lolos dari ${res.orb5.length})`, h5, ...by5(res.orb5).slice(0, 12).map(r => row5(r, nOrb(r.cfg))), "",
  `### A. Day trade opening range — data per jam ±2 tahun (${res.orbH.filter(r => r.pass).length} lolos dari ${res.orbH.length})`, hH, ...byH(res.orbH).slice(0, 12).map(r => rowH(r, nOrb(r.cfg))), "",
  `### B. BSJP — data 5 menit (${res.bsjp5.filter(r => r.pass).length} lolos dari ${res.bsjp5.length})`, h5, ...by5(res.bsjp5).map(r => row5(r, nB(r.cfg))), "",
  `### B. BSJP — data per jam ±2 tahun (${res.bsjpH.filter(r => r.pass).length} lolos dari ${res.bsjpH.length})`, hH, ...byH(res.bsjpH).map(r => rowH(r, nB(r.cfg))),
].join("\n");
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
fs.mkdirSync("data/daytrade", { recursive: true });
fs.writeFileSync("data/daytrade/uji-idx.json", JSON.stringify({ at: new Date().toISOString(), D5: [D5[0], D5.at(-1), D5[cut5]], DH: [DH[0], DH.at(-1), half], Q, stocks: stocks.length, res }));
