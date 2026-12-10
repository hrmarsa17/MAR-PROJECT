-- =============================================================================
-- Pembacaan SQL native untuk `pull_my_wos` (PWA mekanik) — KMB TRA / V2.
--
-- MASALAH YANG DIATASI
--   Setiap kali mekanik membuka daftar WO-nya di HP, Worker membaca SELURUH
--   riwayat: WorkOrderTeam 59.374 baris dan WorkOrders_Archive 18.803 baris
--   (≈ 12 MB JSON per tarikan), lalu mencocokkannya satu per satu. Makin banyak
--   data, lambatnya berlipat. Tarikan biasa ± 7 detik, 1 dari 10 melewati
--   18 detik, dan ± 1 dari 4 gagal (batas 30 detik / putus di tengah).
--
-- YANG BERUBAH
--   Baris yang dimuat DIBATAS ke milik mekanik itu saja:
--     · WorkOrderTeam      → baris tim WO milik mekanik ini (indeks mechanic_id)
--     · WorkOrders         → WO aktif milik mekanik ini        (indeks id)
--     · WorkOrders_Archive → WO arsip milik mekanik ini        (indeks id)
--   Sheet lain (Config_*, ApiTokens, WoDetailTyre*) tetap utuh — kecil.
--
-- ATURAN YANG DITIRU PERSIS (GAS: _resolveToken + pull_my_wos)
--   · Token dicocok PERSIS (tanpa trim), dan `is_active` aktif kecuali bernilai
--     'false' — sama seperti _resolveToken GAS. Baris token pertama yang cocok
--     yang dipakai (ORDER BY baris), seperti GAS yang memakai baris pertama.
--   · "WO milik mekanik" = WO yang ia barui baris timnya, dicocok PERSIS
--     (tanpa trim, huruf besar-kecil dibedakan) seperti `pullTeam[ti].mechanic_id
--     === who.mechanic_id` di GAS.
--   · Kartu yang dikirim tetap sama: GAS tetap memfilter ulang daftar WO-nya
--     sendiri dengan who.mechanic_id, jadi filtap SQL yang terlalu longgar
--     hanya menghasilkan daftar kosong — bukan data yang salah.
--
-- Aman dijalankan ulang (CREATE OR REPLACE). Hanya service_role yang boleh memanggil.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.kmb_baca_my_wos_sql(
  p_hanya text[],
  p_token text
)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_meta    text;
  v_semua   text;
  v_versi   text;
  v_bagian  text[] := '{}';
  v_rows    text;
  v_tanggal text;
  v_mid     text;
  v_wo_ids  text[];
  r         record;
BEGIN
  SELECT coalesce(jsonb_object_agg(kunci, nilai), '{}'::jsonb)::text INTO v_meta FROM kmb.cermin_meta;
  SELECT coalesce(jsonb_agg(sheet ORDER BY sheet), '[]'::jsonb)::text INTO v_semua FROM kmb.cermin_header;
  SELECT coalesce(jsonb_object_agg(sheet, sinkron_at::text), '{}'::jsonb)::text INTO v_versi FROM kmb.cermin_header;

  -- Token → mechanic_id. Persis aturan GAS _resolveToken.
  SELECT t.data ->> 'mechanic_id' INTO v_mid
    FROM kmb.api_tokens t
   WHERE t.data ->> 'token' = p_token
     AND lower(coalesce(t.data ->> 'is_active', '')) <> 'false'
   ORDER BY t.baris
   LIMIT 1;

  -- WO milik mekanik ini = WO yang ia barui baris timnya.
  SELECT array_agg(DISTINCT d.data ->> 'wo_id') INTO v_wo_ids
    FROM kmb.work_order_team d
   WHERE d.data ->> 'mechanic_id' = v_mid
     AND d.data ->> 'wo_id' IS NOT NULL;
  v_wo_ids := coalesce(v_wo_ids, '{}'::text[]);

  FOR r IN SELECT sheet, tabel, headers, tipe, sinkron_at::text AS versi FROM kmb.cermin_header ORDER BY sheet LOOP
    IF p_hanya IS NOT NULL AND NOT (r.sheet = ANY (p_hanya)) THEN
      CONTINUE;
    END IF;
    v_tanggal := (SELECT coalesce(jsonb_agg(coalesce(r.tipe ->> u.h, '') LIKE '%tanggal%' ORDER BY u.i), '[]'::jsonb)::text
                    FROM unnest(r.headers) WITH ORDINALITY AS u(h, i));

    IF r.sheet = 'WorkOrderTeam' THEN
      SELECT '[' || coalesce(string_agg(nilai::text, ',' ORDER BY baris), '') || ']'
        INTO v_rows
        FROM kmb.work_order_team
       WHERE data ->> 'wo_id' = ANY (v_wo_ids);
    ELSIF r.sheet = 'WorkOrders' THEN
      SELECT '[' || coalesce(string_agg(nilai::text, ',' ORDER BY baris), '') || ']'
        INTO v_rows
        FROM kmb.work_orders
       WHERE data ->> 'id' = ANY (v_wo_ids);
    ELSIF r.sheet = 'WorkOrders_Archive' THEN
      SELECT '[' || coalesce(string_agg(nilai::text, ',' ORDER BY baris), '') || ']'
        INTO v_rows
        FROM kmb.work_orders_archive
       WHERE data ->> 'id' = ANY (v_wo_ids);
    ELSE
      EXECUTE format('SELECT ''['' || coalesce(string_agg(nilai::text, '','' ORDER BY baris), '''') || '']'' FROM kmb.%I', r.tabel)
         INTO v_rows;
    END IF;

    v_bagian := v_bagian || (to_jsonb(r.sheet)::text || ':{"headers":' || to_jsonb(r.headers)::text
      || ',"tanggal":' || v_tanggal || ',"rows":' || v_rows || ',"sinkron_at":' || to_jsonb(r.versi)::text || '}');
  END LOOP;

  RETURN ('{"meta":' || v_meta || ',"semua_sheet":' || v_semua || ',"versi_sheet":' || v_versi || ',"sheets":{' || array_to_string(v_bagian, ',') || '}}')::json;
END;
$$;

REVOKE ALL ON FUNCTION public.kmb_baca_my_wos_sql(text[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kmb_baca_my_wos_sql(text[], text) TO service_role;
