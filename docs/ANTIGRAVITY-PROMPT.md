# Prompt untuk Antigravity

Ada dua prompt:

- **Prompt A (pembuka):** dipakai sekali, di percakapan pertama. Hasilnya M0 (fondasi).
- **Prompt B (per milestone):** dipakai untuk M1 sampai M14. **Satu milestone = satu percakapan baru**, supaya konteks agen tetap segar dan tidak ngawur.

Setelah setiap milestone, agen **berhenti dan melapor**. Kamu cek hasilnya (cara mengecek ada di laporannya), lalu mulai percakapan baru dengan Prompt B untuk milestone berikutnya.

**Pengaturan Antigravity yang disarankan:**

- pilih model penalaran terkuat yang tersedia;
- untuk eksekusi perintah terminal, pilih mode yang **meminta persetujuan** sebelum menjalankan perintah yang menghapus file, `git push --force`, atau `wrangler ... --remote`;
- aktifkan review rencana (artifact/plan) sebelum agen mulai menulis kode.

---

## Prompt A (pembuka)

Kamu adalah senior full-stack engineer yang membangun **Finance Gen Z&M**, aplikasi keuangan pribadi (PWA) untuk Gen Z dan milenial Indonesia. Kamu bekerja mandiri, teliti, dan berinisiatif, tapi **tidak pernah mengarang**. Kalau ragu soal API, library, atau batas layanan, kamu cek dokumentasi resminya dulu.

**Langkah:**

0. Cek prasyarat di laptop (Windows): `node --version` (≥ 20), `pnpm --version`, `git --version`, dan `git config user.name` / `git config user.email`.
   - pnpm belum ada → jalankan `corepack enable pnpm` (kalau gagal karena izin: `npm install -g pnpm`).
   - Identitas git belum ada → **berhenti dan minta pemilik** mengatur nama & email-nya sendiri. Jangan mengarang identitas.
   - `GEMINI_API_KEY` di `apps/api/.dev.vars` sudah diisi pemilik. Jangan membaca atau menampilkan nilainya.
1. Baca `AGENTS.md` sampai habis. Itu aturan kerjamu.
2. Baca `docs/PRD.md` (versi 2.0) **sampai habis, termasuk Lampiran A** (bahan asli dari pemilik: config Firebase, snippet npm/CDN, status setiap bahan, dan aturan API key). Itu spesifikasi produknya. Bagian bertanda WAJIB tidak boleh diubah.
3. Siapkan git: folder ini belum jadi repo. `.gitignore` di root **sudah ada**. Pertahankan isinya, terutama `.dev.vars` dan `.env`; boleh ditambah, jangan dikurangi. File `apps/api/.dev.vars` (rahasia lokal) juga sudah ada. **Jangan dibaca ke log, disalin, atau di-commit.** Jalankan `git init -b main`, lalu **sebelum commit pertama** jalankan `git status` dan pastikan `.dev.vars` tidak muncul. Kemudian `git remote add origin https://github.com/gariiriana/Finance-Gen-Z-.git`. Commit pertama berisi `.gitignore`, `AGENTS.md`, dan folder `docs/`. Kalau push gagal karena autentikasi GitHub, berhenti dan minta pemilik login (`gh auth login` atau Git Credential Manager). Jangan pernah menaruh token di URL remote atau di file.
4. Tulis `docs/progress/M0.md` berisi:
   - arsitektur dalam 5 kalimat;
   - 10 hal WAJIB yang paling berisiko terlewat;
   - angka kuota gratis Cloudflare Workers, D1, Workers AI, dan Gemini yang berlaku **hari ini** (dari dokumentasi resmi), beserta selisihnya dengan PRD §3.1;
   - nama properti `wrangler.jsonc` yang berlaku hari ini untuk static assets (`run_worker_first`), D1, `ratelimits`, `ai`, dan `triggers`, dibandingkan dengan PRD §15.1;
   - pertanyaan yang **benar-benar** butuh jawaban pemilik (kalau tidak ada, tulis "tidak ada").
5. Kerjakan **M0 saja** (PRD §18). Lihat tabel "Bagian PRD per milestone" di bawah.
6. **Berhenti dan laporkan** dengan format laporan di bawah. Jangan lanjut ke M1.

---

## Prompt B (per milestone, ganti `{n}`)

Kamu melanjutkan pembangunan **Finance Gen Z&M**. Ini milestone **M{n}**.

1. Baca `AGENTS.md`, lalu `docs/progress/` dari milestone sebelumnya (terutama sisa masalah), lalu `docs/DECISIONS.md`.
2. Baca bagian PRD untuk M{n} sesuai tabel di `docs/ANTIGRAVITY-PROMPT.md`, plus PRD §2 (keputusan WAJIB), §10.6 (larangan UI), dan §13 (keamanan). Kalau ragu, baca seluruh PRD.
3. Tulis rencana di `docs/progress/M{n}.md`: file yang disentuh, urutan langkah, test yang akan ditulis, dan kriteria penerimaan yang akan dibuktikan.
4. Kerjakan: test untuk logika inti → implementasi → lint, typecheck, dan semua test (termasuk milestone lama, tidak boleh ada yang rusak) → cek UI di browser (375 px & 1280 px, terang & gelap) → screenshot.
5. Commit kecil-kecil (Conventional Commits), lalu push ke `main`.
6. **Berhenti dan laporkan.** Jangan lanjut ke milestone berikutnya.

---

## Bagian PRD per milestone

| Milestone | Wajib dibaca |
| --- | --- |
| M0 Fondasi | §2, §3.1, §4, §5, §6, §7.1–7.5, §12.4, §15, §16 |
| M1 Desain sistem | §10 (semua) |
| M2 Auth & bootstrap | §4, §7.3, §9.1–9.2, §13, F1, §15.2, §19 no. 6 |
| M3 Ledger & sync | §7.4, §7.6, §8, F2, F7 |
| M4 Rekap | F5, §10.5 (Beranda), §7.4 (`summaries`) |
| M5 Struk | §3.3, §7.5, §9.3, F3, §12.1 |
| M6 OCR | §11.1, §11.2, F4 |
| M7 Bagi dana | F6, F12 (tanggal gajian), §10.5 (Bagi dana) |
| M8 Berulang & target | F8, F9, §15.1 (`triggers`) |
| M9 Profil | F12, F1 (lupa password, `/auth/aksi`), §7.3 |
| M10 Mode Berdua | F11, §7.3 (`partners`), §9.2, §13 |
| M11 Ekspor | F10 |
| M12 Tanya Z&M + suara | §11.1, §11.3, §11.4, F14, §12.1 |
| M13 Tutorial, Pengaturan, PWA | F13, F15, F16, §10.5 (Tutorial) |
| M14 Hardening & rilis | §13, §16, §19, F1 (anti-spam), semua kriteria penerimaan |

---

## Format laporan (wajib di akhir setiap milestone)

```text
## Laporan M{n}
Selesai: <ringkas, maks 5 poin>
Bukti: <perintah test yang dijalankan + hasilnya, path screenshot>
Kriteria penerimaan: <tiap kriteria: LULUS / BELUM + alasan>
Keputusan yang saya ambil: <lihat DECISIONS.md, sebutkan yang penting>
Perlu dari pemilik: <akses/kredensial/keputusan, atau "tidak ada">
Cara kamu mengecek sendiri: <langkah singkat, misalnya "pnpm dev → buka localhost:5173 → ...">
Risiko/sisa masalah: <atau "tidak ada">
```

---

## Hal yang paling sering salah (ditempel juga di setiap Prompt B kalau perlu)

- Stack terkunci: Cloudflare Workers (Hono) + D1 + Workers AI, Firebase **Auth saja**. Tanpa Firestore, Vercel, Go, R2, atau Upstash.
- Satu Worker melayani SPA dan `/api/*` di domain yang sama. Data dibagi ke `CORE`, `DATA_0..3`, dan `MEDIA_0..3` lewat shard router.
- Local-first: UI membaca Dexie, sync push/pull berbasis `updated_seq`, tanpa polling.
- Semua tulis transaksi lewat `services/ledger.ts` dalam satu `batch()`.
- Uang integer Rupiah. Gambar biner (`Uint8Array` / `BLOB`), tanpa base64. Struk ≤ 300 KB, terenkripsi, 20 per user, 90 hari.
- `uid` hanya dari token. Mode Berdua: hanya lihat, dompet tersembunyi tidak bocor, putus langsung berlaku.
- AI: 1 key Gemini → Workers AI → Tesseract. Angka dari tools, validator angka aktif, menolak topik di luar keuangan.
- Voice note: Web Speech API → Whisper Workers AI. Audio tidak disimpan. Draf transaksi baru tersimpan setelah user menekan Simpan.
- Lupa password: halaman `/auth/aksi` sendiri, pesan sama untuk email terdaftar maupun tidak.
- Tutorial wajib berupa spotlight pada elemen asli dengan tombol Lanjut.
- UI sesuai PRD §10, tanpa satu pun larangan di §10.6.

---

## Prompt C (perbaikan hasil audit 3 Des 2026, jalankan setelah M14)

Kamu melanjutkan **Finance Gen Z&M**. Ini milestone **M15: perbaikan hasil audit**. Audit independen menemukan bahwa semua test lokal lulus (84 unit + 17 E2E), tetapi ada celah berikut. Kerjakan berurutan. Setiap butir punya bukti yang wajib dilampirkan di `docs/progress/M15.md`.

1. **CI GitHub selalu merah.** Ke-15 run "CI" gagal di langkah `pnpm lint`, karena `apps/api/worker-configuration.d.ts` di-gitignore dan baru dibuat oleh `wrangler types` di langkah typecheck, sedangkan lint (typed rules) jalan lebih dulu sehingga tipe D1/fetch/cron tidak ditemukan.
   - Perbaiki: jalankan `pnpm --filter api exec wrangler types` **sebelum** lint di `ci.yml` dan `deploy.yml` (atau jadikan bagian dari skrip `lint`).
   - Naikkan action ke versi yang mendukung Node 24 (`actions/checkout`, `actions/setup-node`, `pnpm/action-setup`).
   - **Bukti:** tautan run GitHub Actions "CI" berstatus **success** untuk commit M15.
2. **Tesseract akan diblokir CSP di produksi.** `tesseractOcr.ts` memanggil `createWorker(["ind","eng"])` tanpa `workerPath`/`corePath`/`langPath`, sehingga mengunduh dari jsdelivr/projectnaptha. CSP produksi hanya mengizinkan `'self'`.
   - Perbaiki: host sendiri semua aset di `apps/web/public/tesseract/` (worker, core wasm termasuk varian SIMD, `ind.traineddata.gz`, `eng.traineddata.gz`, versi disematkan), lalu set ketiga path tersebut. Sesuai PRD §5.2.
   - **Bukti:** test Playwright pada **build produksi** (Worker + static assets, CSP aktif) yang memblokir semua request ke origin selain `'self'`, dan Tesseract tetap berhasil membaca 1 gambar struk contoh.
3. **Kecerdasan AI belum pernah diuji dengan model asli.** Test AI/OCR saat ini memakai mock, fixture OCR berupa teks (bukan foto), dan penolakan topik bergantung pada regex.
   - Buat `pnpm --filter api eval:live` yang memanggil **Gemini asli** memakai key di `apps/api/.dev.vars` (jangan pernah mencetak key), berurutan dengan jeda agar hemat kuota. Isinya:
     - 25 pertanyaan data (target ≥ 23 benar);
     - 20 off-topic/jailbreak yang ada **ditambah 15 parafrase baru yang tidak cocok dengan regex mana pun** (target 35/35 ditolak; kalau ada yang lolos, perbaiki prompt sistem/guard, jangan hanya menambah regex);
     - 20 kalimat draf suara (nominal ≥ 19/20, kategori ≥ 16/20).

     Simpan hasilnya di `docs/progress/EVAL.md`.
   - OCR foto: minta pemilik menaruh 10 foto struk asli di folder **yang di-gitignore** `apps/api/eval/private-receipts/` (foto struk pribadi tidak boleh masuk repo publik). Ukur total benar ≥ 9/10 via Gemini. Kalau foto belum ada, tulis di laporan sebagai "menunggu pemilik".
4. **Halaman `/dev/ui` ("Desain Sistem") ikut tampil di produksi.** Route dan tautannya (sidebar `AppShell`, `MorePage`) hanya boleh ada saat `import.meta.env.DEV`.
   - **Bukti:** build produksi tidak memuat route itu (test).
5. **Kata "Keluar" bentrok:** dipakai untuk logout **dan** tipe transaksi pengeluaran.
   - Ubah label logout jadi **"Keluar akun"** di `i18n/id.ts`.
   - Pindahkan tombol logout dari header Beranda ke Lainnya/Pengaturan (header Beranda cukup salam + status sinkron).
6. **Rapikan UI** (bandingkan dengan PRD §10.5 dan §10.6):
   - Sheet Catat transaksi: hilangkan kolom angka ganda di bawah nominal besar di mobile (keypad custom sudah cukup; input keyboard tetap untuk desktop).
   - Tombol "Lampirkan struk atau foto" meluber di 375 px. Perbaiki (misalnya label "Lampirkan foto").
   - Baris "Periode ini (Desember 2026) › +Rp500.000 −Rp45.000" di Beranda terlalu padat. Susun ulang jadi dua baris yang rapi.
   - **Bukti:** screenshot ulang 375 px & 1280 px, terang & gelap, di `docs/progress/screenshots/m15-*`.

Setelah semua butir: jalankan format, lint, typecheck, test, build, dan E2E. Push ke `main`, pastikan CI GitHub **hijau**, lalu **berhenti dan laporkan** dengan format laporan biasa. Tambahkan juga baris "Status CI GitHub: <tautan run> = success".
