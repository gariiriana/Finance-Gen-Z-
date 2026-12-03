# Finance Gen Z&M

Aplikasi pencatatan dan pengaturan keuangan pribadi (PWA, local-first) untuk Gen Z dan milenial Indonesia.

## Stack

- **Frontend:** React + Vite + TypeScript (strict), PWA, Dexie (IndexedDB), Firebase Auth
- **Backend:** Cloudflare Workers (Hono, TypeScript), Cloudflare D1 (CORE + 4 DATA shards + 4 MEDIA shards), Workers AI, Gemini API
- **Monorepo:** `pnpm` workspaces (`apps/web`, `apps/api`, `packages/shared`)

## Menjalankan secara lokal

1. Pasang dependensi:

   ```bash
   pnpm install
   ```

2. Salin env contoh:
   - `apps/web/.env.example` → `apps/web/.env`
   - `apps/api/.dev.vars.example` → `apps/api/.dev.vars` (isi rahasia lokal; file ini di-gitignore)

3. Terapkan migrasi D1 lokal:

   ```bash
   pnpm d1:migrate:local
   ```

4. Jalankan server pengembangan (Vite + Wrangler D1 lokal + Firebase Auth Emulator):

   ```bash
   pnpm dev
   ```

   Atau tanpa Firebase Auth Emulator:

   ```bash
   pnpm dev:no-auth
   ```

5. Jalankan verifikasi:

   ```bash
   pnpm lint
   pnpm format:check
   pnpm typecheck
   pnpm test
   ```

## Rilis & Setup Produksi

Lihat panduan lengkap langkah manual pemilik proyek (Cloudflare D1, Workers AI, rahasia, Firebase Auth, domain kustom, email anti-spam, dan smoke test) di [`docs/SETUP.md`](docs/SETUP.md).
