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
