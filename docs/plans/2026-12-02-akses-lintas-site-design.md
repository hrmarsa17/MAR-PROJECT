# Desain Fitur Akses Lintas-Site (1 Token BUPR untuk BUPR + KMB Projek)

**Tanggal:** 2026-12-02
**Peminta:** Raka
**Status:** Disetujui untuk diimplementasikan

## Tujuan
Memungkinkan akun lintas-site (khususnya Pak Frans) masuk **cukup dengan 1 token BUPR** dari `abadiops.com` dan langsung melihat, memfilter, menyetujui, serta membuat Work Order maupun mencetak laporan Payroll untuk **BUPR (`kmbbupr`)** dan **KMB Projek (`kmbprojek`)** di **MAR Web** maupun **PWA**, tanpa memindahkan atau mengubah data WO di masing-masing database.

## Prinsip & Batasan
1. **Isolasi data tetap utuh:** Data WO, tim, poin, dan konfigurasi tetap berada di skema masing-masing (`kmbbupr` dan `kmb_projek`). Tidak ada migrasi/penggabungan tabel transaksi.
2. **Tanpa hardcode di kode (`AGENTS.md` §5):** Daftar akses lintas-site disimpan di tabel database `public.akses_lintas_rumah` (bukan daftar nama/token di JS).
3. **1 Token di perangkat pengguna:** Token `kmbprojek` (`SUPT-002`) tidak pernah dikirim ke browser/HP. Jembatan lintas-rumah hanya terjadi server-to-server melalui `abadiops-pintu` (`workers/pintu/`).
4. **Pengguna biasa tidak terdampak:** Pengguna dengan 1 site melihat tampilan Web & PWA yang 100% sama seperti sebelumnya.
5. **Tahan rebuild bundel GAS:** Penyesuaian Web dipasang di layer `workers/bersama/` dan `workers/pintu/`, bukan mengubah `workers/kmbbupr/gas/gas-kamar.js`.

## Arsitektur
1. **Database (`db/bersama/akses_lintas_rumah.sql`):**
   - Tabel `public.akses_lintas_rumah(id, rumah_asal, mechanic_id_asal, rumah_tujuan, mechanic_id_tujuan, aktif, catatan, dibuat_at)`.
   - Hanya dapat diakses `service_role`.
   - Seed awal: `('kmbbupr', 'SPT-001', 'kmbprojek', 'SUPT-002', true)`.
2. **Pintu (`workers/pintu/`):**
   - Service binding ke `abadiops-kmbbupr` dan `abadiops-porject-kmb`.
   - Rute internal (`url.hostname === 'pintu.internal'`):
     - `POST /internal/lintas-site/akses`: memverifikasi token pemanggil terhadap `rumah_asal`, lalu mengembalikan daftar site yang diizinkan (`[{ kode, label, utama }]`).
     - `POST /internal/lintas-site/panggil`: memverifikasi token pemanggil terhadap `rumah_asal`, memeriksa izin di `public.akses_lintas_rumah`, mengambil token aktif `mechanic_id_tujuan` dari `<skema_tujuan>.api_tokens` (via `cermin_baca`), dan meneruskan permintaan (`/api`, `/web`, `/web/run`) ke Worker tujuan.
3. **Worker Rumah (`workers/bersama/gas-rumah.js`, `gas-web.js`, `lintas-site-web.js`):**
   - **API PWA (`/api`):**
     - `ping` menyertakan `result.sites` bila > 1 site.
     - Aksi daftar WO (`pull_pending`, `pull_active`, `pull_approved`, `pull_rejected`, `pull_transfers`, `pull_my_wos`) mengambil paralel dari semua site yang diizinkan (bila `site` kosong/`'all'`), menyematkan `_site` dan `_site_label`, menggabungkan dan mengurutkan terbaru.
     - Aksi per-site (`pull_create_refs`, `pull_monitoring`, `generate_payroll_report`, dll) dan seluruh aksi tulis (`create_wo`, `approve_*`, `reject*`, `save_override`, `cancel_wo`, `*transfer`) dirutekan ke site target via `Pintu`.
   - **MAR Web (`/web` & `/web/run`):**
     - Halaman `approvals`: menggabungkan kartu WO dari kedua site di server (`lintas-site-web.js`), menyisipkan badge site (`📍 BUPR` / `📍 KMB Projek`) tepat di baris `.wo-row-badges` sejajar `[ Level 1 ] [ 👷 Mekanik ]`, menambahkan filter site (`Semua Site` / `BUPR` / `KMB Projek`), dan merutekan `google.script.run` tiap WO ke site asalnya (termasuk swap `allMechanics` saat Override).
     - Halaman `create`, `dashboard`, `reports`, `teknis`, `mechanic`, `hm`, `km`: menyisipkan pemilih site di atas halaman dan merutekan `GET /web?site=...` + `POST /web/run?site=...` ke site terpilih.
4. **PWA BUPR (`pwa/kmbbupr/`):**
   - Mendeteksi `S.me.sites.length > 1`.
   - Menambahkan badge site di setiap kartu WO + bar filter site (`Semua Site` / `BUPR` / `KMB Projek`) pada daftar Pending, Active, Approved, Transfers, Rejected.
   - Menambahkan pemilih site di form **Buat WO** (memuat ulang Unit/Mekanik/Joblist sesuai site terpilih) dan di **Reports** / **Monitoring**, serta menyimpan `site` tujuan pada Outbox antrean offline.
