// Simulasi runner otomatis secara offline (data Yahoo asli yang disimpan di tests/fixtures).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
function sim(market, date, state, extra = []) {
  return execFileSync("node", ["runner/run.js", "--market", market, "--simulate", date, "--fixtures", "tests/fixtures", "--state", state, "--no-archive", ...extra], { cwd: root, encoding: "utf8" });
}

test("runner IDX 6 Nov: DEFI terlalu jauh, jurnal & ringkasan", () => {
  const st = path.join(os.tmpdir(), `dt-idx-${Date.now()}.json`);
  const out = sim("idx", "2026-11-06", st);
  const s = JSON.parse(fs.readFileSync(st, "utf8"));
  const sig = Object.values(s.signals);
  const defi = sig.find(x => x.symbol === "DEFI");
  assert.equal(defi?.status, "extended");
  assert.ok(out.includes("Ringkasan Jum 6/11"));
  for (const t of s.trades) {
    assert.equal(t.auto, true);
    assert.equal(t.result?.status, "closed");       // mode jual siang: semua selesai hari itu
    assert.ok(t.entryMin <= 10 * 60 + 55);          // Jumat: entry paling lambat bar 10:55
  }
  assert.equal(s.runner.idx.parts["2026-11-06"].p1, "done");
  // jalan ulang (jadwal cadangan) tidak menggandakan apa pun
  sim("idx", "2026-11-06", st);
  const s2 = JSON.parse(fs.readFileSync(st, "utf8"));
  assert.equal(s2.trades.length, s.trades.length);
});

test("runner US 4→5 Nov: posisi semalam dinilai di malam berikutnya", () => {
  const st = path.join(os.tmpdir(), `dt-us-${Date.now()}.json`);
  // skema lama "jual besok" (sebelum 3 Des 2026) — setelan tersimpan tanpa penanda v8 → harus DIUBAH ke skema harian,
  // jadi tes ini memakai setelan v8 yang sengaja memilih jual besok
  fs.writeFileSync(st, JSON.stringify({ settings: { us: { v8: true, flat: "next", nextExit: "23:30", autoTargetRule: "2R", settlement: false } }, runner: {}, trades: [], signals: {} }));
  sim("us", "2026-11-04", st, ["--start", "08:45"]);
  let s = JSON.parse(fs.readFileSync(st, "utf8"));
  const t = s.trades.find(x => x.symbol === "TSLA");
  assert.ok(t, "TSLA harus tercatat");
  assert.equal(t.overnight, true);
  assert.equal(t.flatDate, "2026-11-05");
  assert.notEqual(t.result?.status, "closed");
  sim("us", "2026-11-05", st, ["--start", "08:45"]);
  s = JSON.parse(fs.readFileSync(st, "utf8"));
  const r = s.trades.find(x => x.symbol === "TSLA").result;
  assert.equal(r.status, "closed");
  assert.equal(r.outcome, "stop");
  assert.equal(r.gap, true);                         // 5 Nov dibuka di bawah stop
});

test("--part auto: bagian dipilih dari jam mulai (cron GitHub bisa telat berjam-jam)", () => {
  const a = path.join(os.tmpdir(), `dt-auto1-${Date.now()}.json`);
  const o1 = sim("idx", "2026-11-06", a, ["--part", "auto", "--start", "07:24"]);
  assert.ok(o1.includes("bagian dipilih otomatis dari jam sekarang: 1"));
  assert.equal(JSON.parse(fs.readFileSync(a, "utf8")).runner.idx.parts["2026-11-06"].p1, "done");
  const b = path.join(os.tmpdir(), `dt-auto2-${Date.now()}.json`);
  const o2 = sim("idx", "2026-11-05", b, ["--part", "auto", "--start", "13:05"]);
  assert.ok(o2.includes("bagian dipilih otomatis dari jam sekarang: 2"));
});

test("US skema harian: setelan lama dimigrasi, beli s.d. 23:00 WIB, jual hari yang sama, kas cair T+1", () => {
  const st = path.join(os.tmpdir(), `dt-us-h-${Date.now()}.json`);
  fs.writeFileSync(st, JSON.stringify({ settings: { us: { flat: "next", nextExit: "23:30", autoTargetRule: "2R", v3: true } }, runner: {}, trades: [], signals: {} }));
  const out = sim("us", "2026-11-04", st, ["--start", "08:45"]);
  assert.ok(out.includes("entry s.d. 11:00, jual 15:55"), out.split("\n").find(l => l.includes("mulai bagian")));
  const s = JSON.parse(fs.readFileSync(st, "utf8"));
  for (const t of s.trades) { assert.equal(t.overnight, false); assert.equal(t.flatDate, "2026-11-04"); assert.equal(t.result?.status, "closed"); assert.equal(t.targetRule, "1.5R"); }
});

test("IDX BSJP: pilih 15:35, beli di harga penutupan, TP +3% / SL −2%, dinilai hari berikutnya; setelan lama dimigrasi", () => {
  const st = path.join(os.tmpdir(), `dt-bsjp-${Date.now()}.json`);
  // setelan tersimpan lama (tanpa v9) → otomatis jadi BSJP
  fs.writeFileSync(st, JSON.stringify({ settings: { idx: { flat: "close", equity: 10000000, cash: 10000000 } }, runner: {}, trades: [], signals: {} }));
  const o = sim("idx", "2026-10-20", st, ["--part", "2", "--start", "12:45", "--bsjp-k1"]);
  assert.ok(o.includes("(BSJP)"));
  let s = JSON.parse(fs.readFileSync(st, "utf8"));
  const t = s.trades[0];
  assert.equal(t.strategy, "bsjp"); assert.equal(t.symbol, "BBRI");
  assert.equal(t.target, 2880); assert.equal(t.stop, 2730);                 // 2.790 +3% / −2% ke fraksi
  assert.equal(t.units, 7);                                                // 20% dari Rp10 jt
  assert.equal(s.signals[`idx_2026-10-20_BBRI`].status, "pass");
  sim("idx", "2026-10-21", st, ["--part", "1", "--start", "08:15", "--bsjp-k1"]);
  s = JSON.parse(fs.readFileSync(st, "utf8"));
  assert.equal(s.trades[0].result.status, "closed");
  assert.equal(s.trades[0].result.outcome, "stop");
  assert.equal(s.trades[0].result.R, -1);
});

test("IDX BSJP: penutupan di atas batas maks antre → tidak terisi (paper ikut dilewati)", () => {
  const st = path.join(os.tmpdir(), `dt-bsjp-max-${Date.now()}.json`);
  fs.writeFileSync(st, JSON.stringify({ settings: { idx: { v9: true, strategy: "bsjp", bsjpMaxChase: 0.1, equity: 10000000, cash: 10000000 } }, runner: {}, trades: [], signals: {} }));
  const o = sim("idx", "2026-10-20", st, ["--part", "2", "--start", "12:45", "--bsjp-k1"]);
  assert.ok(o.includes("antre beli maks"));
  const s = JSON.parse(fs.readFileSync(st, "utf8"));
  assert.equal(s.trades.length, 0);
  assert.equal(s.signals["idx_2026-10-20_BBRI"].status, "block");
  assert.match(s.signals["idx_2026-10-20_BBRI"].reasons[0], /di atas batas antre/);
});
