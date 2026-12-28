# Radar DayTrade — catatan proyek (untuk chat berikutnya)

Repo: github.com/Indra23Hasira/Radar-DayTrade (publik) · App: https://indra23hasira.github.io/Radar-DayTrade/
Lokal: ~/apk-radar/Radar-DayTrade (laptop kantor "ddp"; rencana pindah ±Sep 2027 → PINDAH-LAPTOP.md).
Firebase: menumpang project `radar-idx-hasira` (login sama dengan Radar IDX). Koleksi `daytrade*` milik app ini.

## Keputusan Indra
- Project terpisah dari Radar IDX/US (itu untuk swing/jangka panjang); app ini khusus day trade, tab IDX + US.
- IDX: gaya "beli pagi jual siang" (mode default jual akhir sesi 1). Universe otomatis: nilai transaksi rata-rata ≥ Rp5 miliar.
- IDX mulai 4 Des 2026: **uji BSJP paper 1 bulan** (permintaan Indra, ingin lihat hasil aktual walau backtest ±0 bersih):
  15:35 pilih saham K2 (naik ≥3%, tutup di 25% teratas rentang, transaksi ≥1,5× rata-rata 20 hari, harga > MA20, MA5 > MA20,
  bukan ARA), maks 3/hari, beli di harga penutupan (pra-penutupan), TP +3% / SL −2%, ditahan s.d. kena (maks 10 hari bursa),
  maks 5 posisi, 20% modal per posisi; saldo paper IDX dihitung ulang mulai 4 Des. Evaluasi ±4 Jan 2027.
- US (mulai 3 Des 2026): skema **harian** — beli s.d. 23:00 WIB, bracket TP/SL (stop tengah OR, target 1,5R sementara),
  yang belum kena ditutup otomatis 5 menit sebelum tutup; tujuannya bisa dipakai sungguhan tanpa begadang. Alasan: banyak
  kena SL + risiko gap semalam di skema lama "jual besok" (beli s.d. 23:30, jual 23:30 WIB besok; jurnalnya tetap disimpan).
  Akun IBKR **cash** → paper mengikuti aturan **T+1**: hasil jual baru cair 1 hari bursa kemudian, entry hanya dari kas
  cair (hindari good faith violation) — supaya kelihatan pertumbuhan kas yang realistis. Paket IBKR Pro (Fixed: $0,005/lembar,
  min $1, maks 1%). Universe: S&P 500 + Nasdaq-100.
- Eksekusi **manual** (tidak ada API broker). Sistem otomatis hanya paper + Telegram (bot sama dengan Radar BTC/XAU).
- Evaluasi = forward test jurnal otomatis tanpa pilih-pilih; kriteria lulus: ≥60 trade, avg R ≥ +0,10 setelah fee,
  PF ≥ 1,2, DD ≤ 10R, paruh awal & akhir positif.

## Versi
- v0.1 app + mesin (ORB, Time Machine, sizing lot/fraksi/ARA-ARB, risk gate, jurnal) + 11 skill asli + skill radar-daytrade.
- v0.2 filter "terlalu jauh", mode di samping Scan, keterangan breakout di luar jendela.
- v0.2.1 pindah-laptop.sh + PINDAH-LAPTOP.md.
- v0.3 US "jual besok" (gap semalam di Time Machine, komisi IBKR, cek laporan keuangan, bracket GTC).
- v0.4 runner otomatis GitHub Actions (runner/, .github/workflows/), dashboard Mode otomatis + rapor kelayakan,
  arsip bar harian di data/bars/. Setup: SETUP-OTOMATIS.md.
- v0.4.1 (9 Nov 2026) runner tahan kuota Firestore habis: salinan jurnal terenkripsi data/daytrade/state-<pasar>.enc
  (kunci dari secret service account) + outbox sinkron otomatis; app hemat baca. Mulai v0.4.1 saya (Claude) bisa push
  langsung ke repo kalau diminta; lokal Indra perlu `git pull` / installer (pull --rebase) untuk ikut terbaru.
- v0.4.2 (10 Nov 2026) universe IDX dibaca dari "arsip hemat" Radar IDX (`radarBundles/rolling`, ±4 baca per run,
  dulu ±200); jatuh balik ke query lama kalau arsip tidak ada/usang. Bagian dari penghematan kuota semua app
  (radar-bundle.js di repo Radar-IDX-Hasira, lihat ARSIP-HEMAT.md di sana).
- v0.5 (12 Nov 2026) tab **Gabungan**: IDX vs US vs total (trade, % menang, R, profit factor, drawdown R, P/L asli & Rupiah),
  kurva P/L Rupiah kumulatif, tabel per minggu/bulan. P/L US → Rupiah pakai kurs USD/IDR harian Yahoo (IDR=X) pada tanggal
  tutup trade (cache localStorage 6 jam). Runner: kandidat IDX dipilih ulang tiap siklus kalau data Yahoo belum masuk (11 Nov).
- v0.6 (19 Nov 2026) **saldo berjalan** (lib/balance.js, default nyala per pasar): saldo paper = modal awal (setelan "Modal
  total") + P/L trade otomatis selesai (opsional mulai tanggal `balanceFrom`). Runner menskalakan modal, kas, rugi maks per
  trade & batas harian dengan saldo/modal awal → setelah SL trade berikutnya mengecil. Saldo tampil di kartu Mode otomatis,
  Pengaturan, tab Gabungan (total Rupiah), dan ringkasan Telegram. Trade manual tidak memengaruhi saldo.
- v0.7 (26 Nov 2026) tombol **"Coba demo tanpa login"** di layar masuk: data contoh dari lib/demo.js (acak ber-seed,
  ±16 hari bursa per pasar, sinyal hari ini, runner contoh), banner "Mode demo", tidak membaca/menulis Firestore dan tidak
  menyentuh localStorage (kecuali cache kurs). Scanner/rencana tetap pakai harga Yahoo asli. Data asli tetap terkunci rules.
- v0.7.1 (3 Des 2026) perbaikan "sinyal kadang hilang / tab US menampilkan data IDX": (1) loadAuto memakai
  getDocFromServer/getDocsFromServer — getDocs biasa diam-diam memberi cache KOSONG saat koneksi Firestore putus (HP);
  (2) hasil muat yang sudah usang (tab pindah / muat baru) dibuang, cache per pasar; (3) koneksi putus → data terakhir tetap
  tampil + coba ulang otomatis; (4) cek ulang saat aplikasi kembali dibuka; (5) remoteWarn hanya mematikan sinkron kalau ditolak rules.
- v0.7.2 (3 Des 2026) perbaikan "IDX 2 Des tidak dipantau sama sekali": (1) jadwal GitHub memanggil runner dengan
  `--part auto` → bagian dipilih dari jam saat run benar-benar mulai (IDX: sebelum akhir sesi 1 = bagian 1; US: sebelum
  12:00 ET = bagian 1); (2) run yang mulai terlalu awal (jendelanya di luar batas 340 menit) keluar TANPA menandai bagian
  "done"; (3) concurrency dipisah per pemicu (`daytrade-<pasar>-<event>`) → dispatch cron-job.org tidak lagi dibatalkan oleh
  cron GitHub yang antre; kunci dua run = heartbeat + cek ulang 8 detik ("runner lain mengambil alih"); (4) bagian 2 IDX
  kirim peringatan Telegram kalau sesi 1 hari itu tidak terpantau; (5) commit arsip `git pull --rebase -X theirs`.
- v0.7.3 (3 Des 2026) kunci runner saat tidur: tidur >200 dtk mencatat `wakeAt` di daytradeRunner; run lain menganggapnya
  hidup s.d. wakeAt+4 menit (dulu heartbeat basi 4 menit → run cron GitHub 05:42 yang tidur s.d. 08:59 bisa "diambil alih"
  dispatch 08:15 dan keduanya jalan paralel = Telegram dobel; jurnal aman karena id trade/sinyal = pasar_tanggal_saham).
  Tiap siklus cek `runId` masih miliknya; kalau tidak → mundur tanpa menandai selesai. Biaya ±80 baca + ±80 tulis/hari/pasar.

- v0.8 (3 Des 2026) **US harian + kas cair T+1**: preset "close" US memakai `nextExit` sebagai batas jam BELI (WIB);
  setelan tersimpan lama dimigrasi sekali (penanda `v8`: flat close, nextExit 23:00, or_mid, 1.5R, settlement on) di app &
  runner. lib/balance.js `settledCash()` (kas awal + P/L yang sudah cair − nilai posisi terbuka − hasil jual belum cair);
  runner membatasi kas sizing ke kas cair (alasan blok menyebut T+1), ringkasan Telegram + kartu Mode otomatis + Pengaturan
  menampilkan kas cair. Sinyal US: "Pasang bracket (TP + SL) lalu boleh tidur — tutup otomatis 03:55/04:55 WIB".
  tools/uji-varian-us.mjs + workflow manual "Uji varian US harian" (Yahoo 60 hari, meniru pemilihan kandidat runner,
  varian stop or_mid/or_low × target 1/1,5/2/3R × beli s.d. 22:30/23:00/23:30) → ringkasan run + data/daytrade/uji-varian-us.json.
  Arsip data/bars/us hanya berisi bar s.d. ±11:30 ET (kandidat berhenti di-refresh) → tidak cukup untuk uji keluar sore.
  Butuh job cron-job.org ke-4 "DayTrade US sesi 2" `30 1 * * 2-6` (01:30 WIB Selasa–Sabtu, body part "2") karena bagian 1
  (19:45) habis 01:25 WIB sedangkan posisi harian dipantau s.d. 03:55 WIB.
  Rapor kelayakan (app + Telegram) kini hanya menghitung trade dengan mode jual = setelan sekarang (`sameScheme`); saldo &
  kas cair tetap dari semua trade.
- v0.9 (3 Des 2026) **IDX strategi BSJP** (S.strategy "bsjp"; runner bsjpRun/bsjpPick/bsjpEval): bagian 1 hanya memantau
  posisi terbuka (keluar langsung kalau tidak ada), bagian 2 memantau 13:30–15:50, 15:35 pilih (sinyal "pending" +
  Telegram "antre beli"), ≥16:03 ambil harga penutupan resmi (meta.regularMarketPrice) → trade paper + Telegram TP/SL/lot.
  Gap pembukaan ≥TP / ≤SL terjual di pembukaan; bar yang kena TP & SL dianggap SL dulu. Setelan tersimpan lama dimigrasi
  sekali (penanda v9: strategy bsjp, TP 3, SL 2, maks tahan 10, maks posisi 5, 3/hari, 20%/posisi, balanceFrom 2026-12-04).
  Rapor kelayakan dipisah per strategi (`sameScheme`: t.strategy === "bsjp"). Setelan BSJP ada di Pengaturan IDX.
  Cron-job.org IDX sesi 1 (08:15) & sesi 2 (12:45) tetap dipakai. `--bsjp-k1` hanya untuk uji (kriteria tanpa MA).
- v0.9.1 (3 Des 2026) **US dimatikan** (permintaan Indra: fokus IDX, hemat Firestore): daytrade-us.yml tanpa jadwal cron
  & job hanya jalan kalau variabel repo DAYTRADE_US = on; app `US_AKTIF = false` → tab US & Gabungan disembunyikan, setelan
  US tidak dibaca. Job cron-job.org "DayTrade US sesi 1/2" diminta dinonaktifkan Indra. Jurnal US tetap tersimpan.
- v0.9.2 (8 Des 2026) BSJP: pilih saham 15:45 (dulu 15:35; data Yahoo IDX terlambat → FUTR 8 Des tertulis ±218 padahal
  sudah 224–226) + **batas maks antre beli** = harga terakhir +3% (setelan bsjpMaxChase, di bawah batas ARA, fraksi). Pesan
  Telegram: "antre beli maks X · terakhir Y (data HH:MM, terlambat ±N mnt)" + cara pasang order di pra-penutupan. Paper
  meniru order limit lelang: penutupan > batas → tidak terisi, sinyal BLOCK "di atas batas antre".
- v0.9.3 (28 Des 2026) jurnal di app diurutkan terbaru di atas (tanggal masuk, lalu createdAt) — permintaan Indra.
- v0.9.4 (28 Des 2026) **rangkuman mingguan BSJP** (lib/report.js `weeklyRecap`): per minggu (Senin–Jumat, tanggal tutup),
  total sejak balanceFrom, PF, penyumbang terbesar + hasil TANPA saham itu (cek apakah aturan untung atau terbawa satu
  saham), kelayakan & posisi terbuka. Telegram otomatis di hari bursa terakhir tiap minggu (setelah ringkasan harian,
  penanda runner.recapWeek); manual: Actions → DayTrade IDX → Run workflow, part = `rekap`. App: tabel "Rangkuman per minggu"
  di kartu Mode otomatis. Status 28 Des (dari jurnal): 12 trade BSJP, 6 menang, +0,68R, +Rp55rb; RATU 5 trade +3,32R,
  tanpa RATU 7 trade −2,64R.

## Temuan
- 9 Nov 2026: kuota harian Firestore Spark project radar-idx-hasira HABIS (RESOURCE_EXHAUSTED). Penyebab: Radar IDX
  membaca histori per saham (Step 4 ±17rb, Backtest ±30rb, Diagnosa 120 hari >80rb baca). Kuota dipakai bersama,
  reset tengah malam waktu Pasifik = 14:00 WIB (Mar–Nov) / 15:00 WIB (Nov–Mar). Diperbaiki 10 Nov dengan arsip hemat.
- 9–10 Nov 2026: jadwal cron GitHub Actions terlambat berjam-jam (US bagian 1 jalan 05:41 WIB; IDX 08:15 belum jalan
  09:14 WIB) → hari itu IDX dijalankan manual (workflow_dispatch).
- 10 Nov 2026: pemicu utama dipindah ke **cron-job.org** (akun Indra, zona Asia/Jakarta, notifikasi email kalau gagal):
  "DayTrade IDX sesi 1" `15 8 * * 1-5` dan "DayTrade US sesi 1" `45 19 * * 1-5`, POST ke
  api.github.com/repos/Indra23Hasira/Radar-DayTrade/actions/workflows/<daytrade-idx|daytrade-us>.yml/dispatches,
  body {"ref":"main","inputs":{"part":"1","dry_run":"false"}}, header Authorization: Bearer <fine-grained token
  "cron-job daytrade", hanya repo Radar-DayTrade, Actions read/write, tanpa kedaluwarsa>. Cron GitHub tetap sebagai
  cadangan (runner idempoten). Bagian 2 tidak dijadwalkan di cron-job.org (mode sesi1 / jual besok tidak butuh).
  Respons GitHub menyebut API versi 2022-11-28 "sunset" 10 Mar 2028 → sebelum itu cek/ubah header versi API.
- 2 Des 2026: IDX tidak dipantau seharian. Cron GitHub milik 1 Des jalan telat dan terhitung untuk 2 Des: "bagian 1" mulai
  00:22 WIB, menunggu sampai batas 340 menit (06:02, sekalian menilai WIFI flat −0,54R) lalu menandai p1 "done"; "bagian 2"
  mulai 07:24, habis batas 13:04 sebelum sesi 2 lalu menandai p2 "done". Dispatch
  cron-job.org 08:15 menunggu di antrean concurrency yang sama dan DIBATALKAN GitHub saat cron cadangan ikut antre (hanya 1
  run pending per grup). Firestore normal (run sempat baca/tulis). Diperbaiki di v0.7.2. Karena mode IDX kini "akhir sesi 2",
  dibuat job cron-job.org ke-3 (3 Des, uji coba 204): "DayTrade IDX sesi 2" `45 12 * * 1-5`, body part "2".
- 3 Des 2026 hasil uji varian US harian (Yahoo 7 Okt–2 Des 2026, 40 hari, 517 saham, 120 trade per varian): SEMUA varian
  rugi. or_mid: 1R −0,27R/trade (menang 37%, TP 30 / SL 59), 1,5R −0,34R, 2R −0,35R, 3R −0,31R; or_low: 1R −0,27R,
  1,5R −0,25R, 2R −0,24R, 3R −0,23R (DD ±30R). Batas jam beli 22:30/23:00/23:30 tidak berpengaruh (jatah 3 trade/hari
  sudah habis sebelum 22:30). Kesimpulan: breakout ORB long pada saham OR teramai cenderung gagal di periode ini →
  jangan uang sungguhan; skema tetap jalan paper.
- 3 Des 2026 uji skema US putaran 2 (tools/uji-skema-us.mjs, 320 skema: orb/orb2/reclaim × SPY naik × >VWAP × OR15/30 ×
  stop × target 1–3R × beli s.d. 23:00/tanpa batas; pilih 7 Okt–9 Nov, uji 10 Nov–2 Des): **0 lolos**. Terbaik di bagian
  pilih "reclaim OR15, stop low hari itu, 2R, SPY naik" +0,43R (61 trade) → bagian uji −0,50R (39) = kebetulan/overfit.
  Rata-rata per dimensi (semua negatif): reclaim −0,10 > orb2 −0,14 > orb −0,21; filter SPY −0,12 vs −0,20; OR30 sedikit
  lebih baik; VWAP & batas jam beli tidak berpengaruh. Setelan sekarang (orb OR15 or_mid 1,5R): pilih −0,43R, uji −0,24R.
- 3 Des 2026 uji skema US putaran 3 (tools/uji-skema-us-2th.mjs, bar per jam 5 Feb 2024–2 Des 2026, 708 hari, 513 saham,
  12 skema ditentukan di awal: orb60 or_mid/or_low, reclaim60 × SPY naik × 1R/2R): **0 lolos, SEMUA negatif di SEMUA
  kuartal** (−0,07 s.d. −0,15R/trade, 1.000–2.000 trade; terbaik orb60 or_low ±SPY −0,07R). Biaya (komisi min $1 per order
  pada risiko $50 ≈ 0,04R + slippage 0,05% ≈ 0,03R) ≈ 0,07R/trade → sebelum biaya edge ≈ nol. Kesimpulan: keluarga skema
  ORB/reclaim long di saham besar AS tidak punya edge; berhenti mencari varian di keluarga ini.
- 3 Des 2026 uji putaran 4 "beli saat tutup, jual saat buka" (tools/uji-overnight-us.mjs, harian 5 Des 2016–2 Des 2026,
  MOC/MOO, dividen ikut, komisi IBKR Fixed + selip 0,01%/sisi, akun cash T+1 = modal dibagi dua bergantian). Efek malam
  NYATA (SPY malam tanpa biaya +11,4%/th vs jam bursa +2,9%) tapi kalah dari SPY beli-tahan +14,7%/th. Bersih di akun cash:
  SPY $5rb −13%/th (komisi min $1), $25rb +0,9%, $100rb +2,5%; QQQ $25rb +2,3%, $100rb +3,6%; akun margin SPY $25rb +4,2%;
  Top 10 malam 20 hari $25rb −31%/th, $100rb +2,9% (DD 29%). 2022 semua minus (−9 s.d. −14%). Kesimpulan: tidak layak —
  lebih rendah dari sekadar menahan ETF.
- 3 Des 2026 uji skema IDX putaran 1 (tools/uji-idx.mjs, 134 saham likuid; 5 menit 11 Sep–3 Des 2026 pilih/uji 60/40;
  per jam 5 Jan 2024–3 Des 2026). DAY TRADE opening range (orb/orb2/reclaim × OR15/30 × stop OR/−2%/−3% × TP +2/3/4% ×
  jual sesi1/sesi2 × IHSG): 0/216 & 0/72 lolos, rata-rata −1,1 s.d. −1,3%/trade bersih, SEMUA kuartal 2 tahun negatif
  (terbaik −0,81%) → mati. BSJP (beli penutupan, jual besok pagi): 5 menit hanya "K1 naik kuat + IHSG naik, jual 09:30"
  lolos (pilih +0,54% n33, uji +0,68% n35, menang 37%, PF 1,39); versi jual 10:00 hampir nol (+0,10/+0,15%) dan per jam
  2 tahun (jual 10:00) −0,45%/trade, 1/8 kuartal → kalau ada edge, hanya di 30 menit pertama; sampel 68 trade = lemah.
- 3 Des 2026 uji BSJP IDX 10 tahun (tools/uji-bsjp-idx.mjs, harian 2017–Des 2026, likuiditas dicek per tanggal, harga lelang
  tanpa selip): pola kenaikan malam saham "naik kuat" NYATA (kotor +0,39–0,45%/trade untuk K1/K2, jual di pembukaan) tapi
  fee 0,4% memakannya → bersih −0,01 s.d. +0,05%/trade (terbaik K2 tanpa IHSG: +0,05%, PF 1,12, +4,6%/th, DD 39%, untung
  3/10 tahun; untungnya terkumpul di 2020 & 2025). Ditahan s.d. penutupan lebih buruk (kenaikan hilang siang). Filter
  IHSG tidak membantu jangka panjang. K3 (naik tenang) minus semua. 0 lolos. Versi pertama (+1 tick) −0,45…−0,9% → terlalu berat.
  Varian "jual 09:30" tidak bisa diuji jangka panjang (Yahoo 5 menit hanya 60 hari).
- 3 Des 2026 uji BSJP target persen (tools/uji-bsjp-target.mjs, usul Indra: keluar di target %, bukan jam). A = TP besok,
  kalau tidak kena jual penutupan (±SL 3%); B = TP + SL, tahan s.d. kena (maks 10 hari). TP 2/3/5%, SL 3/5%, K1/K2 ±IHSG,
  2017–2026: 0/48 lolos, SEMUA negatif bahkan versi optimis (TP dianggap kena dulu). Terbaik: A K2 TP2% tanpa SL ±0,00%
  (menang 59%); B K2 TP2%/SL5% menang 67% tapi −0,50%/trade (rugi di SL jauh lebih besar dari untung di TP + fee 0,4%).
  KESIMPULAN IDX: tidak ada skema jangka pendek (day trade/BSJP) yang lolos setelah fee → sesuai rencana Indra, aplikasi
  akan dialihkan ke keperluan lain.
- Fee IDX (0,15% + 0,25%) menggerus R: 2R kotor bisa jadi ±1,2R bersih → stop sempit sering tidak layak.
- Contoh nyata: TSLA 4→5 Nov 2026 gap di bawah stop → −2,47R (stop tidak melindungi dari gap).
- Data Yahoo IDX intraday tampak terlambat beberapa menit; runner mencatat keterlambatan per sinyal.
- Aturan BEI ARB 7% sementara s.d. 31 Des 2026; rencana 2027 simetris — perbarui IDX_LIMIT_RULES bila BEI mengumumkan.
