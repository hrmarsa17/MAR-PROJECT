-- =============================================================================
-- Pembacaan SQL native untuk SUM V2 (web:approvals, pull_pending, web:dashboard).
-- Menghindari pemuatan penuh WorkOrders_Archive, WorkOrderTeam, dan MechanicPoints
-- yang besar di skema `sum`.
--
-- Aman dijalankan ulang (CREATE OR REPLACE). Hanya service_role yang boleh memanggil.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.sum_baca_pending_sql(
  p_hanya text[] DEFAULT NULL,
  p_arsip_limit integer DEFAULT 300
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
  v_wo_ids  text[];
  r         record;
BEGIN
  SELECT coalesce(jsonb_object_agg(kunci, nilai), '{}'::jsonb)::text INTO v_meta FROM sum.cermin_meta;
  SELECT coalesce(jsonb_agg(sheet ORDER BY sheet), '[]'::jsonb)::text INTO v_semua FROM sum.cermin_header;
  SELECT coalesce(jsonb_object_agg(sheet, sinkron_at::text), '{}'::jsonb)::text INTO v_versi FROM sum.cermin_header;

  SELECT array_agg(id) INTO v_wo_ids FROM (
    SELECT data ->> 'id' AS id FROM sum.work_orders WHERE data ->> 'id' IS NOT NULL
    UNION
    SELECT id FROM (
      SELECT data ->> 'id' AS id FROM sum.work_orders_archive ORDER BY baris DESC LIMIT greatest(coalesce(p_arsip_limit, 300), 1)
    ) a WHERE id IS NOT NULL
  ) u;

  FOR r IN SELECT sheet, tabel, headers, tipe, sinkron_at::text AS versi FROM sum.cermin_header ORDER BY sheet LOOP
    IF p_hanya IS NOT NULL AND NOT (r.sheet = ANY (p_hanya)) THEN
      CONTINUE;
    END IF;
    v_tanggal := (SELECT coalesce(jsonb_agg(coalesce(r.tipe ->> u.h, '') LIKE '%tanggal%' ORDER BY u.i), '[]'::jsonb)::text
                    FROM unnest(r.headers) WITH ORDINALITY AS u(h, i));

    IF r.sheet = 'WorkOrders_Archive' THEN
      SELECT '[' || coalesce(string_agg(nilai::text, ',' ORDER BY baris), '') || ']'
        INTO v_rows
        FROM (SELECT baris, nilai FROM sum.work_orders_archive ORDER BY baris DESC LIMIT greatest(coalesce(p_arsip_limit, 300), 1)) sub;
    ELSIF r.sheet = 'WorkOrderTeam' THEN
      SELECT '[' || coalesce(string_agg(nilai::text, ',' ORDER BY baris), '') || ']'
        INTO v_rows
        FROM sum.work_order_team
       WHERE data ->> 'wo_id' = ANY (coalesce(v_wo_ids, '{}'::text[]));
    ELSE
      EXECUTE format('SELECT ''['' || coalesce(string_agg(nilai::text, '','' ORDER BY baris), '''') || '']'' FROM sum.%I', r.tabel)
         INTO v_rows;
    END IF;

    v_bagian := v_bagian || (to_jsonb(r.sheet)::text || ':{"headers":' || to_jsonb(r.headers)::text
      || ',"tanggal":' || v_tanggal || ',"rows":' || v_rows || ',"sinkron_at":' || to_jsonb(r.versi)::text || '}');
  END LOOP;

  RETURN ('{"meta":' || v_meta || ',"semua_sheet":' || v_semua || ',"versi_sheet":' || v_versi || ',"sheets":{' || array_to_string(v_bagian, ',') || '}}')::json;
END;
$$;

REVOKE ALL ON FUNCTION public.sum_baca_pending_sql(text[], integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sum_baca_pending_sql(text[], integer) TO service_role;

CREATE OR REPLACE FUNCTION public.sum_baca_dashboard_sql(
  p_hanya text[] DEFAULT NULL,
  p_arsip_limit integer DEFAULT 45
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
  v_batas   text;
  v_wo_ids  text[];
  r         record;
BEGIN
  SELECT coalesce(jsonb_object_agg(kunci, nilai), '{}'::jsonb)::text INTO v_meta FROM sum.cermin_meta;
  SELECT coalesce(jsonb_agg(sheet ORDER BY sheet), '[]'::jsonb)::text INTO v_semua FROM sum.cermin_header;
  SELECT coalesce(jsonb_object_agg(sheet, sinkron_at::text), '{}'::jsonb)::text INTO v_versi FROM sum.cermin_header;

  v_batas := to_char((now() - make_interval(days => greatest(coalesce(p_arsip_limit, 45), 35))) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');

  SELECT array_agg(id) INTO v_wo_ids FROM (
    SELECT data ->> 'id' AS id FROM sum.work_orders WHERE data ->> 'id' IS NOT NULL
    UNION
    SELECT data ->> 'id' AS id FROM sum.work_orders_archive
     WHERE data ->> 'id' IS NOT NULL
       AND coalesce(nullif(data ->> 'created_at', ''), nullif(data ->> 'superintendent_approved_at', ''), '') >= v_batas
  ) u;

  FOR r IN SELECT sheet, tabel, headers, tipe, sinkron_at::text AS versi FROM sum.cermin_header ORDER BY sheet LOOP
    IF p_hanya IS NOT NULL AND NOT (r.sheet = ANY (p_hanya)) AND r.sheet <> 'AuditLogs' THEN
      CONTINUE;
    END IF;
    v_tanggal := (SELECT coalesce(jsonb_agg(coalesce(r.tipe ->> u.h, '') LIKE '%tanggal%' ORDER BY u.i), '[]'::jsonb)::text
                    FROM unnest(r.headers) WITH ORDINALITY AS u(h, i));

    IF r.sheet = 'WorkOrders_Archive' THEN
      SELECT '[' || coalesce(string_agg(nilai::text, ',' ORDER BY baris), '') || ']'
        INTO v_rows
        FROM sum.work_orders_archive
       WHERE coalesce(nullif(data ->> 'created_at', ''), nullif(data ->> 'superintendent_approved_at', ''), '') >= v_batas;
    ELSIF r.sheet = 'WorkOrderTeam' THEN
      SELECT '[' || coalesce(string_agg(nilai::text, ',' ORDER BY baris), '') || ']'
        INTO v_rows
        FROM sum.work_order_team
       WHERE data ->> 'wo_id' = ANY (coalesce(v_wo_ids, '{}'::text[]));
    ELSIF r.sheet = 'MechanicPoints' THEN
      SELECT '[' || coalesce(string_agg(nilai::text, ',' ORDER BY baris), '') || ']'
        INTO v_rows
        FROM sum.mechanic_points
       WHERE coalesce(data ->> 'awarded_at', '') >= v_batas;
    ELSIF r.sheet = 'Approvals' THEN
      SELECT '[' || coalesce(string_agg(nilai::text, ',' ORDER BY baris), '') || ']'
        INTO v_rows
        FROM sum.approvals
       WHERE data ->> 'wo_id' = ANY (coalesce(v_wo_ids, '{}'::text[]));
    ELSIF r.sheet = 'ScoringSnapshots' THEN
      SELECT '[' || coalesce(string_agg(nilai::text, ',' ORDER BY baris), '') || ']'
        INTO v_rows
        FROM sum.scoring_snapshots
       WHERE data ->> 'wo_id' = ANY (coalesce(v_wo_ids, '{}'::text[]));
    ELSIF r.sheet = 'AuditLogs' THEN
      SELECT '[' || coalesce(string_agg(nilai::text, ',' ORDER BY baris), '') || ']'
        INTO v_rows
        FROM (SELECT baris, nilai FROM sum.audit_logs ORDER BY baris DESC LIMIT 50) sub;
    ELSE
      EXECUTE format('SELECT ''['' || coalesce(string_agg(nilai::text, '','' ORDER BY baris), '''') || '']'' FROM sum.%I', r.tabel)
         INTO v_rows;
    END IF;

    v_bagian := v_bagian || (to_jsonb(r.sheet)::text || ':{"headers":' || to_jsonb(r.headers)::text
      || ',"tanggal":' || v_tanggal || ',"rows":' || v_rows || ',"sinkron_at":' || to_jsonb(r.versi)::text || '}');
  END LOOP;

  RETURN ('{"meta":' || v_meta || ',"semua_sheet":' || v_semua || ',"versi_sheet":' || v_versi || ',"sheets":{' || array_to_string(v_bagian, ',') || '}}')::json;
END;
$$;

REVOKE ALL ON FUNCTION public.sum_baca_dashboard_sql(text[], integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sum_baca_dashboard_sql(text[], integer) TO service_role;
