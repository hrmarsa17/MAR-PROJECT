-- Pemetaan akses lintas-rumah (1 token utama bisa melihat & memproses site lain yang diizinkan).
-- Hanya dapat diakses service_role (Pintu Worker), tidak pernah dibuka ke anon/authenticated.
-- Tidak memuat token mentah: saat meneruskan aksi, Pintu mengambil token aktif akun tujuan
-- langsung dari <skema_tujuan>.api_tokens di server.

CREATE TABLE IF NOT EXISTS public.akses_lintas_rumah (
  id                 serial PRIMARY KEY,
  rumah_asal         text NOT NULL,
  mechanic_id_asal   text NOT NULL,
  rumah_tujuan       text NOT NULL,
  mechanic_id_tujuan text NOT NULL,
  aktif              boolean NOT NULL DEFAULT true,
  catatan            text NOT NULL DEFAULT '',
  dibuat_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rumah_asal, mechanic_id_asal, rumah_tujuan)
);

CREATE INDEX IF NOT EXISTS akses_lintas_rumah_asal_idx
  ON public.akses_lintas_rumah (rumah_asal, mechanic_id_asal)
  WHERE aktif;

REVOKE ALL ON TABLE public.akses_lintas_rumah FROM PUBLIC, anon, authenticated;
ALTER TABLE public.akses_lintas_rumah ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON SEQUENCE public.akses_lintas_rumah_id_seq FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.akses_lintas_rumah TO service_role;
GRANT ALL ON SEQUENCE public.akses_lintas_rumah_id_seq TO service_role;

INSERT INTO public.akses_lintas_rumah (rumah_asal, mechanic_id_asal, rumah_tujuan, mechanic_id_tujuan, aktif, catatan)
VALUES ('kmbbupr', 'SPT-001', 'kmbprojek', 'SUPT-002', true, 'Pak Frans: 1 token BUPR akses BUPR + KMB Projek')
ON CONFLICT (rumah_asal, mechanic_id_asal, rumah_tujuan) DO UPDATE
  SET mechanic_id_tujuan = EXCLUDED.mechanic_id_tujuan,
      aktif              = EXCLUDED.aktif,
      catatan            = EXCLUDED.catatan;
