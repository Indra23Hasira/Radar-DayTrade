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
    // strategi otomatis: "orb" (day trade opening range) atau "bsjp" (beli sore jual pagi: pilih 15:35, beli di
    // pra-penutupan, TP/SL persen, ditahan s.d. kena atau maks bsjpMaxHold hari bursa)
    strategy: "orb", bsjpTP: 3, bsjpSL: 2, bsjpMaxHold: 10, bsjpMaxOpen: 5, bsjpPerDay: 3, bsjpPosPct: 20,
    bsjpMaxChase: 3, // batas maks antre beli = harga terakhir saat dipilih (15:45) + 3%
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
// IDX uji BSJP 1 bulan (3 Des 2026, permintaan Indra): K2 naik + tren, TP +3%, SL −2%. Saldo dihitung ulang mulai 4 Des.
export const IDX_BSJP = { strategy: "bsjp", bsjpTP: 3, bsjpSL: 2, bsjpMaxHold: 10, bsjpMaxOpen: 5, bsjpPerDay: 3, bsjpPosPct: 20, balanceFrom: "2026-12-04", v9: true };
export const migrateSettings = (m, st) => {
  if (!st) return st;
  if (m === "us" && !st.v8) return { ...st, ...US_HARIAN };
  if (m === "idx" && !st.v9) return { ...st, ...IDX_BSJP };
  return st;
};
