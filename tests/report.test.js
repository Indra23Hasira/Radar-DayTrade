import test from "node:test";
import assert from "node:assert/strict";
import { weeklyRecap, mondayOf } from "../lib/report.js";

const mk = (s, d, ed, R, pnl) => ({ symbol: s, date: d, auto: true, strategy: "bsjp", result: { status: "closed", exitDate: ed, R, pnl, time: "09:00" } });

test("rangkuman mingguan: per minggu (tanggal tutup), total, penyumbang terbesar & hasil tanpa dia", () => {
  const T = [mk("FUTR", "2026-12-08", "2026-12-09", -1, -121246), mk("RATU", "2026-12-16", "2026-12-17", 1.18, 112384),
    mk("RATU", "2026-12-17", "2026-12-18", 1, 104520), mk("BREN", "2026-12-21", "2026-12-22", -1, -92677),
    { symbol: "ASPR", date: "2026-12-28", result: { status: "open" } }];
  const r = weeklyRecap(T);
  assert.equal(mondayOf("2026-12-18"), "2026-12-14");
  assert.deepEqual(r.weeks.map(w => [w.monday, w.n]), [["2026-12-07", 1], ["2026-12-14", 2], ["2026-12-21", 1]]);
  assert.equal(r.total.n, 4); assert.equal(r.total.wins, 2); assert.equal(r.open, 1);
  assert.equal(r.top.symbol, "RATU");
  assert.equal(r.without.n, 2); assert.equal(r.without.R, -2);
  assert.equal(weeklyRecap(T, { from: "2026-12-15" }).total.n, 3);
});
