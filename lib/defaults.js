// Pengaturan bawaan, dipakai bersama oleh app, cli.js dan runner otomatis.
// Nilai yang disimpan user di Firestore (daytradeSettings/{idx|us}) menimpa nilai ini.
export const DEFAULTS = {
  idx: {
    equity: 10000000, cash: 10000000, maxLossPerTrade: 100000, dailyLossLimit: 300000, maxTradesPerDay: 3, minRR: 1.2,
    maxPositionPct: 50, cashBufferPct: 10, orMinutes: 15, maxExtension: 1,
    buyPct: 0.15, sellPct: 0.25, perShare: 0, minOrder: 0, maxPct: 0,
    flat: "sesi1", blocked: "", watchlist: ["BBRI", "BBCA", "TPIA", "EMAS", "ADRO"],
    // mode otomatis (runner GitHub Actions)
    autoEnabled: true, autoTopN: 40, minAvgValue: 5e9, minPrice: 50, slippage: 1, // slippage IDX = tick
    autoStopRule: "or_mid", autoTargetRule: "2R",
    compound: true, balanceFrom: "", // saldo berjalan: modal ikut untung/rugi trade otomatis
  },
  us: {
    equity: 5000, cash: 5000, maxLossPerTrade: 50, dailyLossLimit: 150, maxTradesPerDay: 3, minRR: 1.2,
    maxPositionPct: 60, cashBufferPct: 10, orMinutes: 15, maxExtension: 1,
    buyPct: 0, sellPct: 0, perShare: 0.005, minOrder: 1, maxPct: 1,
    flat: "close", nextExit: "23:00", blocked: "", watchlist: ["TSLA", "NVDA", "AMD"],
    autoEnabled: true, autoTopN: 40, minAvgValue: 0, minPrice: 5, slippage: 0.05, // slippage US = %
    autoStopRule: "or_mid", autoTargetRule: "1.5R",
    compound: true, balanceFrom: "",
    settlement: true, // akun cash: entry hanya dari uang yang sudah cair (T+1)
    v8: true,         // skema "harian" (3 Des 2026): jual hari yang sama, beli s.d. 23:00 WIB, target 1,5R
  },
};

export const feesFrom = (s) => ({
  buyPct: +s.buyPct || 0, sellPct: +s.sellPct || 0, perShare: +s.perShare || 0, minOrder: +s.minOrder || 0, maxPct: +s.maxPct || 0,
});

// Skema US "harian" (3 Des 2026): dipasang sekali ke setelan tersimpan yang masih skema lama (jual besok).
// Setelah itu perubahan Indra di Pengaturan dihormati (penanda v8).
export const US_HARIAN = { flat: "close", nextExit: "23:00", autoStopRule: "or_mid", autoTargetRule: "1.5R", settlement: true, v8: true };
export const migrateSettings = (m, st) => (m === "us" && st && !st.v8 ? { ...st, ...US_HARIAN } : st);
