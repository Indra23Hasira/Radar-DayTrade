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
