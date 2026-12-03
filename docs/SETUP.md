# Panduan Setup & Rilis Produksi — Finance Gen Z&M

Panduan langkah demi langkah bagi pemilik proyek untuk menyiapkan layanan eksternal, rahasia, domain kustom, email anti-spam, dan deploy pertama ke Cloudflare Workers + D1 (`docs/PRD.md` §19).

---

## Prasyarat

- Node.js 22+, `pnpm` 10+, dan `openssl` (atau Git Bash di Windows).
- Akun GitHub (repo `Finance Gen Z&M`), Cloudflare (paket Free, tanpa kartu), Firebase (`finance-gen-z`), dan Google AI Studio.
- Jangan pernah menyimpan file `.dev.vars`, `.env.local`, `.env.production.local`, atau token/kunci privat ke Git.

---

## 1. Login Cloudflare & Buat 9 Database D1 + Preview

1. Buat akun Cloudflare gratis (tanpa kartu kredit), lalu login lewat CLI:
   ```bash
   pnpm dlx wrangler login
   ```
2. Jalankan skrip pembuat 9 database produksi (`fgzm-core`, `fgzm-data-0..3`, `fgzm-media-0..3`) serta `fgzm-preview`:
   ```bash
   bash scripts/d1-create.sh
   ```
3. Salin setiap `database_id` yang muncul dari output skrip ke `apps/api/wrangler.jsonc` pada blok `d1_databases` yang sesuai (`CORE`, `DATA_0`–`DATA_3`, `MEDIA_0`–`MEDIA_3`).
4. Jalankan migrasi SQL awal ke seluruh database remote:
   ```bash
   bash scripts/d1-migrate-all.sh --remote
   ```

---

## 2. Aktifkan Workers AI & Setujui Lisensi Model

1. Buka Cloudflare Dashboard → **AI** → **Workers AI** (paket Free).
2. Jika diminta persetujuan lisensi model (terutama `@cf/meta/llama-4-scout-17b-16e-instruct` dan `@cf/meta/llama-3.3-70b-instruct-fp8-fast`), setujui agar binding `AI` pada Worker aktif saat fallback OCR, Tanya Z&M, dan Whisper STT (`@cf/openai/whisper-large-v3-turbo`).

---

## 3. Set Rahasia Worker (Gemini & Enkripsi Struk)

> **Peringatan Keamanan:** Gunakan **hanya satu** API key Gemini di Google AI Studio. Jika key lama pernah terlihat di screenshot/log, **regenerate** terlebih dahulu sebelum dipakai.

1. Siapkan satu `GEMINI_API_KEY` baru dari Google AI Studio:
   ```bash
   pnpm --filter api exec wrangler secret put GEMINI_API_KEY
   ```
2. Buat kunci enkripsi AES-256-GCM 32-byte (hex 64 karakter) untuk foto struk (`receipt_blobs`):
   ```bash
   openssl rand -hex 32
   ```
3. Simpan nilai dengan format `v1:<hex64>` ke password manager pemilik proyek (jangan hilang; jika hilang, foto struk lama tidak dapat didekripsi), lalu unggah ke Cloudflare Secrets:
   ```bash
   pnpm --filter api exec wrangler secret put RECEIPT_ENC_KEYS
   # masukkan: v1:<hasil_openssl_rand_hex_32>

   pnpm --filter api exec wrangler secret put RECEIPT_ENC_ACTIVE
   # masukkan: v1
   ```
4. Untuk pengembangan lokal, salin `apps/api/.dev.vars.example` → `apps/api/.dev.vars` (sudah masuk `.gitignore`) dan isi nilai lokal.

---

## 4. Konfigurasi Firebase Authentication (`finance-gen-z`)

1. Buka **Firebase Console** → project `finance-gen-z` → **Authentication** → **Settings**:
   - **Public-facing name**: isi `Finance Gen Z&M`.
   - **Authorized domains**: tambahkan:
     - `finance-gen-zm.<subdomain-akun>.workers.dev` (untuk uji coba awal)
     - Domain kustom produksi (mis. `financegenzm.id` & `www.financegenzm.id` saat sudah dibeli).
2. Pastikan metode login yang aktif hanyalah **Email/Password** dan **Google**. (Apple Sign-In dimatikan lewat flag `VITE_ENABLE_APPLE_SIGNIN=false`).

---

## 5. Domain Kustom (Boleh Menyusul Setelah Uji Coba di `workers.dev`)

> **Catatan Penting PWA & Data Offline:** Uji coba awal boleh berjalan di `finance-gen-zm.<akun>.workers.dev`. Namun **jangan sebarkan aplikasi ke pengguna umum sebelum domain kustom aktif**, karena penyimpanan offline (`IndexedDB`/`Dexie`) dan PWA terikat ke origin alamat. Pindah domain setelah ada pengguna nyata akan membuat antrean lokal lama tidak terbawa otomatis.

Saat membeli domain (misal di Hostinger, contoh `financegenzm.id`):

1. Cloudflare Dashboard → **Add a site** → masukkan domain → pilih paket **Free**.
2. Salin kedua **nameserver Cloudflare** lalu tempel di panel DNS Hostinger. Tunggu propagasi NS aktif.
3. Di Cloudflare Workers & Pages → Worker `finance-gen-zm` → **Settings** → **Domains & Routes** → **Add** → **Custom Domain** (`financegenzm.id`).
4. Buat Redirect Rule (301 Permanent) dari `finance-gen-zm.<akun>.workers.dev/*` ke `https://financegenzm.id/$1` setelah domain aktif penuh.

---

## 6. Proxy Auth Google OAuth, Build Frontend Produksi & Web Analytics

Setelah domain kustom aktif:

1. **Google Cloud Console** → APIs & Services → Credentials → OAuth 2.0 Client IDs (Web client untuk `finance-gen-z`) → **Authorized redirect URIs**, tambahkan:
   - `https://financegenzm.id/__/auth/handler`
     (Endpoint `/__/auth/*` sudah diproksikan otomatis oleh `apps/api/src/index.ts` ke `finance-gen-z.firebaseapp.com` agar login redirect Safari stabil dan layar consent menampilkan domain aplikasi).
2. Konfigurasikan variabel build web produksi (`apps/web/.env.production` atau environment build CI):
   ```dotenv
   VITE_FIREBASE_API_KEY=<kunci_publik_web_firebase>
   VITE_FIREBASE_AUTH_DOMAIN=financegenzm.id
   VITE_FIREBASE_PROJECT_ID=finance-gen-z
   VITE_FIREBASE_APP_ID=<app_id_web_firebase>
   VITE_FIREBASE_MESSAGING_SENDER_ID=<sender_id_firebase>
   VITE_USE_AUTH_EMULATOR=false
   VITE_ENABLE_APPLE_SIGNIN=false
   ```
3. Aktifkan **Cloudflare Web Analytics** untuk domain kustom (CSP di Worker sudah mengizinkan `static.cloudflareinsights.com` dan `cloudflareinsights.com`).

---

## 7. Email Transaksional Anti-Spam (SPF, DKIM, DMARC & `/auth/aksi`)

1. Buka **Firebase Console** → **Authentication** → **Templates**.
2. Klik ikon pensil → **Customize domain** → masukkan `financegenzm.id`.
3. Salin seluruh record DNS verifikasi (**TXT / SPF** dan **CNAME / DKIM**) yang diberikan Firebase ke Cloudflare DNS (proxy dimatikan / _DNS only_ untuk record CNAME DKIM) → klik **Verify** hingga status menjadi _Verified_.
4. Tambahkan record **DMARC** di Cloudflare DNS:
   - Tipe: `TXT`, Name: `_dmarc`, Content: `v=DMARC1; p=quarantine; rua=mailto:postmaster@financegenzm.id` (setelah terverifikasi stabil beberapa hari, dapat ditingkatkan ke `p=reject`).
5. Pada ketiga template (**Password reset**, **Email address verification**, **Email address change**):
   - **Sender name**: `Finance Gen Z&M`
   - **Subject & body**: gunakan Bahasa Indonesia yang singkat dan sopan tanpa kata promosi/spam.
   - **Customize action URL**: arahkan ke `https://financegenzm.id/auth/aksi`.
6. **Uji deliverability:** Kirim tes Reset Password dan Verifikasi Email ke **Gmail**, **Yahoo**, dan **Outlook**. Pastikan masuk kotak masuk utama (_Primary Inbox_), bukan Spam, dan tautan membuka halaman `/auth/aksi`.

---

## 8. CI/CD GitHub Actions Secrets & Alert Kuota Cloudflare

1. Buat Cloudflare API Token dengan izin template **Edit Cloudflare Workers** + **D1:Edit**.
2. Di GitHub repository → **Settings** → **Secrets and variables** → **Actions**, tambahkan:
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
3. Setiap push ke `main` akan menjalankan `.github/workflows/ci.yml` (`gitleaks`, lint, format, typecheck, build, Vitest, migrasi lokal, Playwright E2E) dan `.github/workflows/deploy.yml` (migrasi D1 remote + `wrangler deploy`).
4. Di Cloudflare Dashboard → **Notifications**, pasang alert pemakaian **Workers** dan **D1** (mis. 80% kuota gratis harian) agar peringatan diterima sebelum menyentuh batas gratis.

---

## 9. Opsional & Aset Merek

1. **Apple Sign-In (opsional):** Daftar Apple Developer Program → siapkan Services ID & Key di Apple + Firebase → set `VITE_ENABLE_APPLE_SIGNIN=true`.
2. **Aset Ikon & Logo Final (`apps/web/src/assets/brand/`):**
   - Sediakan ikon ringkas (bentuk "Z" + panah, 1–2 warna dari palet `--brand` merah Rupiah tanpa tekstur dan teks nominal) di `apps/web/src/assets/brand/icon-source.svg` (atau PNG 1024 px transparan), serta generate ulang ikon PWA di `apps/web/public/icons/`.

---

## 10. Checklist Smoke Test Produksi

Setelah `wrangler deploy` selesai di domain produksi:

1. `GET https://financegenzm.id/api/health` mengembalikan `{"ok":true,"db":"ok"}` disertai header `Content-Security-Policy` (pada HTML), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, dan `Strict-Transport-Security`.
2. Buka `https://financegenzm.id` di browser desktop & ponsel → daftar/masuk (Email + Google via `/__/auth/handler`) → cek bootstrap awal membuat 3 dompet (`Tunai`, `Rekening Bank`, `E-Wallet`).
3. Uji tutorial 9 langkah (atau lewati), tambah transaksi offline lalu nyalakan jaringan → pastikan sync mendorong transaksi dan muncul di Beranda.
4. Uji upload struk terkompresi + OCR, kirim 1 pertanyaan di Tanya Z&M + rekam suara singkat, ekspor laporan, serta uji `/pengaturan` (ubah tema, pasang ke layar utama PWA).
5. Cek **Lighthouse** (Performance, Accessibility, Best Practices, PWA) di Chrome DevTools.
