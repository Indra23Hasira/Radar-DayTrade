// Saldo berjalan (paper): modal awal + untung/rugi trade OTOMATIS yang sudah selesai.
// Kalau aktif, runner menghitung ukuran posisi dari saldo ini — seperti akun sungguhan: setelah kena SL
// modal berkurang, trade berikutnya ikut mengecil (batas rugi per trade & harian diskalakan sebanding).
import { nextTradingDate } from "./markets.js";

export const balanceOn = (S) => !(S.compound === false || S.compound === "false");

export function paperBalance(S, trades) {
  const start = +S.equity || 0;
  const from = String(S.balanceFrom || "").trim();
  const closed = (trades || []).filter(t => t.auto && !t.replay && t.result?.status === "closed" && (!from || (t.result.exitDate || t.date) >= from));
  const realized = closed.reduce((a, t) => a + (Number(t.result.pnl) || 0), 0);
  return { on: balanceOn(S), start, realized, balance: start + realized, n: closed.length, pct: start ? realized / start : 0, from };
}

// Pengaturan efektif untuk sizing & risk check. Rasio yang Anda pilih (mis. rugi per trade 1% modal,
// harian 3%) dipertahankan terhadap saldo saat ini.
export function effectiveSettings(S, trades, round = (x) => x) {
  const b = paperBalance(S, trades);
  if (!b.on || !(b.start > 0)) return { S: { ...S }, b, factor: 1 };
  const factor = Math.max(0, b.balance) / b.start;
  return {
    b, factor,
    S: {
      ...S,
      equity: round(Math.max(0, b.balance)),
      cash: round(Math.max(0, (+S.cash || b.start) + b.realized)),
      maxLossPerTrade: round((+S.maxLossPerTrade || 0) * factor),
      dailyLossLimit: round((+S.dailyLossLimit || 0) * factor),
    },
  };
}

// Akun CASH (IBKR, US): uang hasil jual baru "cair" 1 hari bursa kemudian (T+1). Beli pakai uang yang belum cair lalu
// menjualnya = good faith violation → akun bisa dibatasi. Paper mengikuti aturan yang sama: entry hanya dari kas cair.
export const settlementOn = (S, market) => market?.id === "us" && !(S.settlement === false || S.settlement === "false");

// Kas cair pada tanggal `date` (zona bursa): kas awal + P/L trade yang uangnya sudah cair − nilai beli posisi yang masih
// dipegang / hasil jual yang belum cair. pending = hasil jual yang menunggu cair (paling cepat pendingDate).
export function settledCash(S, trades, market, date) {
  const on = settlementOn(S, market);
  const from = String(S.balanceFrom || "").trim();
  let settled = +S.cash || +S.equity || 0, pending = 0, pendingDate = null, tied = 0;
  for (const t of trades || []) {
    if (!t.auto || t.replay || (t.market && t.market !== market.id) || t.date > date) continue;
    const closed = t.result?.status === "closed";
    if (from && closed && (t.result.exitDate || t.date) < from) continue;
    if (from && !closed && t.date < from) continue;
    const cost = +t.value || 0;
    if (!closed) { settled -= cost; tied += cost; continue; }
    const pnl = +t.result.pnl || 0;
    const sd = nextTradingDate(market, t.result.exitDate || t.date);
    if (sd <= date) settled += pnl;
    else { settled -= cost; pending += cost + pnl; if (!pendingDate || sd < pendingDate) pendingDate = sd; }
  }
  return { on, settled, pending, pendingDate, tied };
}
