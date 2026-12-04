# Akses Lintas-Site Implementation Plan

> **For Antigravity:** REQUIRED WORKFLOW: Use `.agent/workflows/execute-plan.md` to execute this plan in single-flow mode.

**Goal:** Membangun dukungan akses lintas-site (`kmbbupr` + `kmbprojek`) dengan 1 token BUPR di `abadiops-pintu`, `workers/bersama/`, dan `pwa/kmbbupr/` untuk seluruh layar operasional (Approval, Create WO, Active/Approved/Rejected/Transfers, Monitoring, Reports).

**Architecture:** Konfigurasi izin disimpan di tabel database `public.akses_lintas_rumah` (tanpa hardcode). `workers/pintu` bertindak sebagai satu-satunya jembatan lintas-rumah via service binding internal (`pintu.internal`). Worker rumah (`workers/bersama/gas-rumah.js`, `gas-web.js`, `lintas-site-web.js`) dan `pwa/kmbbupr/` menggabungkan tampilan saat `sites.length > 1` dan merutekan setiap aksi tulis ke site pemilik WO.

**Tech Stack:** Cloudflare Workers, Durable Objects, PostgreSQL (Supabase `postgres` npm), Vanilla JS (PWA), Vitest.

---

### Task 1: Tabel Supabase `public.akses_lintas_rumah`

**Files:**
- Create: `db/bersama/akses_lintas_rumah.sql`

**Step 1:** Tulis migrasi idempoten `db/bersama/akses_lintas_rumah.sql` beserta seed awal `('kmbbupr', 'SPT-001', 'kmbprojek', 'SUPT-002', true)` dan pembatasan izin `REVOKE ALL ... FROM PUBLIC, anon, authenticated; GRANT ALL ... TO service_role;`.
**Step 2:** Jalankan file SQL di Gedung 1 (`DATABASE_URL_GEDUNG1_POOLER`) dan verifikasi tabel + baris seed terbaca.

### Task 2: Jembatan Lintas-Site di `workers/pintu/`

**Files:**
- Modify: `workers/pintu/wrangler.toml`
- Create: `workers/pintu/src/lintas-site.js`
- Modify: `workers/pintu/src/index.js`
- Create: `tests/lintasSitePintu.test.ts`

**Step 1:** Tulis uji gagal `tests/lintasSitePintu.test.ts` yang menguji:
- Akses ditolak jika dipanggil dari host publik (`abadiops.com`, bukan `pintu.internal`).
- User 1-site hanya menerima 1 site (`utama: true`) dan ditolak mengakses site lain (HTTP 403).
- User lintas-site menerima 2 site (`kmbbupr`, `kmbprojek`) tanpa token tujuan di respons, dan `/internal/lintas-site/panggil` meneruskan permintaan ke `RUMAH_KMBPROJEK` dengan token aktif `SUPT-002` dari cermin.
**Step 2:** Jalankan `npx vitest run tests/lintasSitePintu.test.ts` dan pastikan gagal sebelum implementasi.
**Step 3:** Implementasikan `workers/pintu/src/lintas-site.js`, tambahkan service bindings `RUMAH_KMBBUPR` dan `RUMAH_KMBPROJEK` di `workers/pintu/wrangler.toml`, serta sambungkan rute internal di `workers/pintu/src/index.js`.
**Step 4:** Jalankan `npx vitest run tests/lintasSitePintu.test.ts` hingga lulus semua.

### Task 3: Dukungan API Lintas-Site di `workers/bersama/gas-rumah.js`

**Files:**
- Modify: `workers/bersama/gas-rumah.js`
- Create: `tests/lintasSiteApi.test.ts`

**Step 1:** Tulis uji gagal `tests/lintasSiteApi.test.ts` yang menguji:
- `ping` menyisipkan `result.sites` untuk user lintas-site dan tidak mengubah `ping` user biasa.
- `pull_pending` menggabungkan WO dari `kmbbupr` dan `kmbprojek`, memberi tag `_site` dan `_site_label`, serta mengurutkan terbaru.
- `pull_create_refs` dengan `data.site = 'kmbprojek'` dirutekan ke `Pintu`.
- Aksi tulis `approve_l2` dan `create_wo` dengan `data.site = 'kmbprojek'` dirutekan ke `Pintu` (tidak menulis ke skema lokal).
**Step 2:** Jalankan `npx vitest run tests/lintasSiteApi.test.ts` dan pastikan gagal sebelum implementasi.
**Step 3:** Implementasikan helper akses & rute lintas-site di `workers/bersama/gas-rumah.js`.
**Step 4:** Jalankan `npx vitest run tests/lintasSiteApi.test.ts` hingga lulus semua.

### Task 4: Dukungan MAR Web Lintas-Site (`lintas-site-web.js`, `gas-web.js`, `gas-rumah.js`)

**Files:**
- Create: `workers/bersama/lintas-site-web.js`
- Modify: `workers/bersama/gas-web.js`
- Modify: `workers/bersama/gas-rumah.js`
- Create: `tests/lintasSiteWeb.test.ts`

**Step 1:** Tulis uji gagal `tests/lintasSiteWeb.test.ts` untuk `gabungHtmlApproval` dan `skripGoogleScript`:
- Badge site (`📍 BUPR`, `📍 KMB Projek`) disisipkan di `.wo-row-badges` sejajar badge status & mekanik.
- Kartu di `#pendingGrid`, `#activeGrid`, `#approvedGrid`, `#transfersGrid`, `#rejectedGrid` digabung dan diberi `data-site`.
- Angka counter tab (`WO Approval`, `WO Aktif`, `WO Approved`, `Transfer WO`, `Ditolak`) diperbarui sesuai jumlah gabungan.
- `ABADI_WO_SITES` dan `ABADI_MECHANICS_BY_SITE` disematkan agar `google.script.run` merutekan aksi per `wo_id` ke `/web/run?site=...`.
**Step 2:** Jalankan `npx vitest run tests/lintasSiteWeb.test.ts` dan pastikan gagal.
**Step 3:** Implementasikan `workers/bersama/lintas-site-web.js`, perbarui `gas-web.js` (`skripGoogleScript` & Site Switcher Bar), dan integrasikan di `tanganiWeb` + `tanganiRun` dalam `gas-rumah.js`.
**Step 4:** Jalankan `npx vitest run tests/lintasSiteWeb.test.ts` hingga lulus.

### Task 5: Dukungan PWA BUPR (`pwa/kmbbupr/app.js`, `pwa/kmbbupr/index.html`, `pwa/kmbbupr/sw.js`)

**Files:**
- Modify: `pwa/kmbbupr/app.js`
- Modify: `pwa/kmbbupr/index.html`
- Modify: `pwa/kmbbupr/sw.js`

**Step 1:** Perbarui `pwa/kmbbupr/app.js`:
- Simpan `S.sites` saat login/ping/offline.
- Tambahkan helper badge & filter site (`Semua Site` / `BUPR` / `KMB Projek`) di daftar WO (`Pending`, `Active`, `Approved`, `Transfers`, `Rejected`) dan Monitoring.
- Tambahkan pemilih Site di **Buat WO** (`openCreateForm`) yang memuat ulang `pull_create_refs` untuk site terpilih dan menyertakan `site` di payload `create_wo` & Outbox.
- Sertakan `site` asal WO di semua aksi tulis Approval / Override / Transfer / Cancel (baik langsung maupun lewat Outbox).
- Tambahkan pemilih Site di Reports PWA (jika ada).
- Naikkan versi `CACHE` di `pwa/kmbbupr/sw.js`.
**Step 2:** Jalankan `node --check pwa/kmbbupr/app.js` dan `node scripts/uji-serahan-token.mjs` (pastikan 32/32 lulus).

### Task 6: Verifikasi End-to-End, Deploy & Dokumentasi

**Step 1:** Jalankan seluruh uji (`vitest`, `uji-serahan-token.mjs`, `wrangler deploy --dry-run` di `workers/pintu` dan `workers/kmbbupr`).
**Step 2:** Deploy `abadiops-pintu` dan `abadiops-kmbbupr` ke Cloudflare.
**Step 3:** Verifikasi live terhadap `https://kmbbupr.abadiops.com/api` & `/web` (read-only) untuk token Pak Frans dan token biasa (memastikan isolasi user biasa tetap 100%).
**Step 4:** Catat entri di bagian atas `docs/PROGRES.md` dan perbarui `docs/plans/task.md`.
