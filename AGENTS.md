# AGENTS.md — Aturan kerja agen coding untuk Finance Gen Z&M

File ini berlaku untuk agen AI apa pun yang bekerja di repo ini (Antigravity, Gemini, Claude, Codex, dll.). Baca seluruhnya sebelum menulis kode.

## 1. Sumber kebenaran

1. `docs/PRD.md` adalah spesifikasi produk. Baca **seluruhnya** sebelum mulai, lalu baca ulang bagian yang relevan sebelum mengerjakan setiap milestone.
2. Bagian bertanda **WAJIB** tidak boleh diubah. Kalau menurutmu ada yang salah, berhenti dan tanya pemilik proyek dengan alasan teknis yang jelas.
3. Keputusan kecil yang tidak diatur PRD: **ambil keputusan sendiri**, jalankan, lalu catat satu baris di `docs/DECISIONS.md` (tanggal, keputusan, alasan, alternatif yang ditolak). Jangan berhenti untuk hal yang bisa kamu putuskan sendiri dengan wajar.

## 2. Cara kerja

- Kerjakan milestone **berurutan** sesuai PRD §18. Jangan lompat ke fitur berikutnya sebelum kriteria penerimaan milestone sekarang lulus.
- Di awal setiap milestone, tulis rencana singkat (file yang disentuh, urutan langkah, test yang akan ditulis) di `docs/progress/M<nomor>.md`. Di akhir milestone, tambahkan hasilnya: apa yang selesai, bukti test, dan sisa masalah.
- **Test dulu untuk logika inti**: uang & periode (`packages/shared`), pembulatan bagi dana, ledger (saldo + ringkasan, property test), sync push/pull, parser struk, enkripsi, aturan @ID, isolasi data antar user & pasangan, tools AI + validator angka + set evaluasi topik.
- **Verifikasi sebelum bilang selesai.** Jalankan lint, typecheck, unit test, dan test rules. Untuk UI, buka aplikasi di browser, cek lebar 375 px dan 1280 px di tema terang **dan** gelap, lalu lampirkan screenshot di file progress. "Seharusnya jalan" bukan bukti.
- Jangan tinggalkan `TODO`, placeholder, data dummy di jalur produksi, atau fungsi kosong. Kalau sesuatu sengaja ditunda, catat di `docs/progress` beserta alasannya.
- Kalau test gagal, cari akar masalahnya. Jangan melemahkan test atau menambah `skip` supaya hijau.
- Berinisiatif: kalau menemukan bug, celah keamanan, atau masalah UX di luar tugas saat ini, perbaiki kalau kecil dan aman, atau catat di `docs/progress/BACKLOG.md` kalau besar.

## 3. Aturan keras

- **Stack terkunci:** Cloudflare Workers (Hono, TypeScript) + D1 + Workers AI, Firebase **Auth saja**. **Tidak** memakai Firestore, Firebase Hosting, Vercel, Go, Upstash, atau R2. Jangan menambah layanan yang butuh kartu/biaya tanpa izin pemilik.
- **Rahasia tidak pernah masuk repo** (repo ini publik): `GEMINI_API_KEY`, `RECEIPT_ENC_KEYS`, token Cloudflare, `.dev.vars`. Hanya file contoh dengan nilai kosong. `gitleaks` wajib jalan di CI dan sebelum commit.
- Uang = **integer Rupiah**. Tidak ada float untuk nilai uang.
- Tidak ada base64 untuk gambar di alur data. Gunakan `Blob`/`ArrayBuffer`/`Uint8Array` dan kolom `BLOB` D1.
- Satu API key Gemini. **Dilarang** membuat pool/rotasi beberapa key dari project atau akun berbeda untuk mengakali kuota. Cadangan yang sah: Workers AI, lalu Tesseract (OCR).
- `uid` selalu dari ID token yang sudah diverifikasi, tidak pernah dari body, query, atau output model. Setiap query D1 wajib memfilter `user_id`.
- Akses database hanya lewat shard router (`db/shard.ts`). Semua tulis transaksi hanya lewat `services/ledger.ts` dalam satu `batch()`.
- Hemat kuota gratis: setiap query harus memakai index (cek dengan `EXPLAIN QUERY PLAN` di test), tanpa polling, tanpa N+1, dan memakai `batch()`. Kalau sebuah endpoint butuh > 10 panggilan D1, desainnya salah.

## 4. Kualitas UI (anti "AI slop")

Ikuti PRD §10 secara ketat, terutama daftar larangan di §10.6. Ringkasnya:

- Palet dari logo: satu warna brand (`--brand`, merah Rupiah), latar putih gading hangat, tinta hangat, garis tipis alih-alih kartu bertumpuk. Status bahaya selalu dengan ikon + teks, supaya tidak tertukar dengan warna brand.
- Tanpa gradient dekoratif, glassmorphism, glow, emoji di UI, ikon sparkle, atau hero marketing.
- Angka besar, tabular, rata kanan; format `Rp1.250.000`; pengeluaran tidak merah.
- Copy Bahasa Indonesia yang singkat dan manusiawi.
- Sebelum menutup milestone UI, bandingkan hasilnya dengan sketsa di PRD §10.5 dan daftar larangan §10.6, lalu perbaiki yang melenceng.
- Ingat pengguna yang kurang paham teknologi: label teks selalu ada, maks 2 kalimat per penjelasan, target sentuh ≥ 44 px.

## 5. Konvensi

- Kode, nama, dan commit dalam bahasa Inggris; teks UI dalam Bahasa Indonesia (disimpan di `web/src/i18n/id.ts`, tidak di-hardcode di komponen).
- Commit kecil dan bermakna (Conventional Commits: `feat:`, `fix:`, `test:`, `chore:`, `docs:`), push ke `main` di akhir setiap milestone kecuali pemilik minta PR.
- TypeScript `strict` di semua paket, tanpa `any` kecuali di batas library dengan komentar alasan. Schema & util yang dipakai web dan api tinggal di `packages/shared`.
- Nama aplikasi hanya diambil dari `packages/shared/src/brand.ts`: `APP_NAME = "Finance Gen Z&M"`, `AI_NAME = "Tanya Z&M"`, `PARTNER_FEATURE = "Mode Berdua"`.
- Dependensi: pilih yang aktif dirawat, sematkan versinya, dan jelaskan di `DECISIONS.md` kalau menambah dependensi besar.

## 6. Kapan bertanya ke pemilik proyek

Hanya kalau:

- ada bentrokan dengan bagian WAJIB di PRD,
- butuh akses/kredensial yang belum ada (lihat PRD §19),
- butuh biaya, atau
- ada keputusan produk yang mengubah apa yang dilihat/dialami user secara signifikan.

Selain itu, putuskan sendiri, catat, dan lanjutkan.
