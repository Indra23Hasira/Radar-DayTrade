// Saldo berjalan: modal awal ± hasil trade otomatis, batas rugi ikut diskalakan.
import test from "node:test";
import assert from "node:assert/strict";
import { paperBalance, effectiveSettings } from "../lib/balance.js";

const T = (pnl, date = "2026-11-12", extra = {}) => ({ auto: true, date, result: { status: "closed", pnl, R: pnl < 0 ? -1 : 2 }, ...extra });
const S = { equity: 20_000_000, cash: 20_000_000, maxLossPerTrade: 200_000, dailyLossLimit: 600_000 };

test("saldo turun setelah SL, ukuran trade berikutnya ikut mengecil", () => {
  const trades = [T(-200_000), T(-200_000), T(-200_000), T(400_000, "2026-11-13"), { auto: true, result: { status: "open" } }, T(-999, "2026-11-13", { replay: true }), { ...T(-5000), auto: false }];
  const b = paperBalance(S, trades);
  assert.equal(b.balance, 19_800_000);
  assert.equal(b.n, 4);
  const { S: eff, factor } = effectiveSettings(S, trades, Math.floor);
  assert.equal(factor, 0.99);
  assert.equal(eff.equity, 19_800_000);
  assert.equal(eff.cash, 19_800_000);
  assert.equal(eff.maxLossPerTrade, 198_000);
  assert.equal(eff.dailyLossLimit, 594_000);
});

test("bisa dimatikan, dan dihitung mulai tanggal tertentu", () => {
  const trades = [T(-200_000, "2026-11-10"), T(-200_000, "2026-11-14")];
  assert.equal(effectiveSettings({ ...S, compound: false }, trades).S.maxLossPerTrade, 200_000);
  assert.equal(paperBalance({ ...S, balanceFrom: "2026-11-13" }, trades).balance, 19_800_000);
  // saldo habis → tidak ada ukuran posisi
  assert.equal(effectiveSettings(S, [T(-25_000_000)]).S.maxLossPerTrade, 0);
});

test("kas cair T+1 (akun cash US): hasil jual baru bisa dipakai 1 hari bursa kemudian", async () => {
  const { settledCash } = await import("../lib/balance.js");
  const { MARKETS } = await import("../lib/markets.js");
  const us = MARKETS.us, S = { cash: 5000, equity: 5000 };
  const t1 = { auto: true, market: "us", date: "2026-11-04", value: 3000, result: { status: "closed", pnl: -50, exitDate: "2026-11-04" } };
  // hari yang sama: 3000 terpakai, hasil jual 2950 belum cair
  let c = settledCash(S, [t1], us, "2026-11-04");
  assert.equal(c.settled, 2000); assert.equal(c.pending, 2950); assert.equal(c.pendingDate, "2026-11-05");
  // besok: sudah cair → 5000 − 50
  c = settledCash(S, [t1], us, "2026-11-05");
  assert.equal(c.settled, 4950); assert.equal(c.pending, 0);
  // Jumat → cair Senin (akhir pekan bukan hari bursa)
  const t2 = { ...t1, date: "2026-11-06", result: { status: "closed", pnl: 30, exitDate: "2026-11-06" } };
  c = settledCash(S, [t2], us, "2026-11-08");
  assert.equal(c.pendingDate, "2026-11-09"); assert.equal(c.settled, 2000);
  // posisi masih terbuka mengikat kas; IDX tidak memakai aturan ini
  c = settledCash(S, [{ auto: true, market: "us", date: "2026-11-04", value: 1000, result: null }], us, "2026-11-04");
  assert.equal(c.settled, 4000); assert.equal(c.tied, 1000);
  assert.equal(settledCash({ cash: 1e8 }, [], MARKETS.idx, "2026-11-04").on, false);
  assert.equal(settledCash({ ...S, settlement: false }, [], us, "2026-11-04").on, false);
});
