| Task | Description | Status | Verification |
|---|---|---|---|
| 1 | Buat & terapkan tabel `public.akses_lintas_rumah` di Supabase | done | Query `public.akses_lintas_rumah` di Gedung 1: 1 baris aktif |
| 2 | Implementasi jembatan lintas-site di `workers/pintu/` | done | `vitest run tests/lintasSitePintu.test.ts` (3/3 lulus) |
| 3 | Implementasi routing & penggabungan API di `workers/bersama/gas-rumah.js` | done | `vitest run tests/lintasSiteApi.test.ts` (3/3 lulus) |
| 4 | Implementasi penggabungan MAR Web & badge/filter site (`lintas-site-web.js`, `gas-web.js`) | done | `vitest run tests/lintasSiteWeb.test.ts` (4/4 lulus) |
| 5 | Implementasi filter, badge, & Create WO site switcher di `pwa/kmbbupr/` | done | `node --check` & `uji-serahan-token.mjs` (32/32 lulus) |
| 6 | Deploy `abadiops-pintu` & `abadiops-kmbbupr`, verifikasi live, update `docs/PROGRES.md` | done | Deploy & verifikasi live read-only (`verify_live_lintas.mjs`) & 26/26 vitest lulus |
