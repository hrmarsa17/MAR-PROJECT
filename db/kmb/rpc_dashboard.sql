-- ==============================================================================
-- RPC Dashboard Performa KMB V2 (skema `kmb`)
-- Read-only: menghitung stats, recentWOs, leaderboard, charts.pointsTrend,
-- serta mengembalikan shift_wos/shift_tim/shift_poin_final untuk leaderboardHarian
-- agar Worker tidak perlu mengunduh WorkOrders_Archive, MechanicPoints,
-- maupun WorkOrderTeam (~20 MB).
-- ==============================================================================

CREATE INDEX IF NOT EXISTS idx_kmb_wot_wo_id ON kmb.work_order_team ((data->>'wo_id'));
CREATE INDEX IF NOT EXISTS idx_kmb_mp_wo_id ON kmb.mechanic_points ((data->>'wo_id'));

CREATE OR REPLACE FUNCTION kmb._parse_ts_wib(p_val text)
RETURNS timestamptz
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p_val IS NULL OR btrim(p_val) = '' THEN
    RETURN NULL;
  END IF;
  RETURN p_val::timestamptz;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION kmb._scope_allows(p_scope text[], p_section text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_sec text;
  v_part text;
BEGIN
  IF p_scope IS NULL OR array_length(p_scope, 1) IS NULL THEN
    RETURN true;
  END IF;
  v_sec := lower(btrim(coalesce(p_section, '')));
  IF v_sec = '' THEN
    RETURN true;
  END IF;
  FOREACH v_part IN ARRAY string_to_array(v_sec, ',') LOOP
    IF btrim(v_part) <> '' AND btrim(v_part) = ANY(p_scope) THEN
      RETURN true;
    END IF;
  END LOOP;
  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION kmb._orang_nonaktif(p_val text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT lower(btrim(coalesce(p_val, ''))) IN ('false', '0', 'tidak', 'no', 'nonaktif');
$$;

CREATE OR REPLACE FUNCTION kmb._fmt_periode_label(p_mulai timestamp, p_akhir timestamp, p_pendek boolean)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_bln text[] := ARRAY['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agt','Sep','Okt','Nov','Des'];
  v_same_year boolean := (EXTRACT(YEAR FROM p_mulai) = EXTRACT(YEAR FROM p_akhir));
  v_m_str text;
  v_a_str text;
BEGIN
  v_m_str := EXTRACT(DAY FROM p_mulai)::int || ' ' || v_bln[EXTRACT(MONTH FROM p_mulai)::int];
  v_a_str := EXTRACT(DAY FROM p_akhir)::int || ' ' || v_bln[EXTRACT(MONTH FROM p_akhir)::int];
  IF p_pendek THEN
    RETURN v_m_str || ' – ' || v_a_str || CASE WHEN v_same_year THEN '' ELSE ' ''' || right(EXTRACT(YEAR FROM p_akhir)::int::text, 2) END;
  ELSE
    RETURN v_m_str || CASE WHEN v_same_year THEN '' ELSE ' ' || EXTRACT(YEAR FROM p_mulai)::int::text END || ' – ' || v_a_str || ' ' || EXTRACT(YEAR FROM p_akhir)::int::text;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.kmbtra_dashboard_ringkas(
  p_scope text[] DEFAULT NULL,
  p_uji_ids text[] DEFAULT '{}'::text[]
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, kmb, pg_temp
AS $$
DECLARE
  v_now_wib      timestamp := timezone('Asia/Jakarta', now());
  v_mulai_berlaku timestamptz := timestamptz '2026-08-16 00:00:00+07';
  v_cutoff       int := 16;
  v_close_month  date;
  v_p0_mulai_wib timestamp;
  v_p0_akhir_wib timestamp;
  v_p0_mulai     timestamptz;
  v_p0_akhir     timestamptz;
  v_p1_mulai_wib timestamp;
  v_p1_akhir_wib timestamp;
  v_p1_mulai     timestamptz;
  v_p1_akhir     timestamptz;
  v_p2_mulai_wib timestamp;
  v_p2_akhir_wib timestamp;
  v_p2_mulai     timestamptz;
  v_p2_akhir     timestamptz;
  v_recent_start timestamptz;
  v_recent_end   timestamptz;
  v_shift_start  timestamptz;
  v_shift_end    timestamptz;
  v_jam          int;
  v_ambang_ids   text[];
  v_stats        jsonb;
  v_recent       jsonb;
  v_lb           jsonb;
  v_tren         jsonb;
  v_shift_wos    jsonb;
  v_shift_tim    jsonb;
  v_shift_poin   jsonb;
BEGIN
  IF EXTRACT(DAY FROM v_now_wib) >= v_cutoff THEN
    v_close_month := (date_trunc('month', v_now_wib)::date + interval '1 month')::date;
  ELSE
    v_close_month := date_trunc('month', v_now_wib)::date;
  END IF;

  v_p0_mulai_wib := ((v_close_month - interval '1 month')::date + (v_cutoff - 1))::timestamp;
  v_p0_akhir_wib := (v_close_month + (v_cutoff - 2))::timestamp + interval '23 hours 59 minutes 59.999 seconds';
  v_p1_mulai_wib := ((v_close_month - interval '2 months')::date + (v_cutoff - 1))::timestamp;
  v_p1_akhir_wib := ((v_close_month - interval '1 month')::date + (v_cutoff - 2))::timestamp + interval '23 hours 59 minutes 59.999 seconds';
  v_p2_mulai_wib := ((v_close_month - interval '3 months')::date + (v_cutoff - 1))::timestamp;
  v_p2_akhir_wib := ((v_close_month - interval '2 months')::date + (v_cutoff - 2))::timestamp + interval '23 hours 59 minutes 59.999 seconds';

  v_p0_mulai := v_p0_mulai_wib AT TIME ZONE 'Asia/Jakarta';
  v_p0_akhir := v_p0_akhir_wib AT TIME ZONE 'Asia/Jakarta';
  v_p1_mulai := v_p1_mulai_wib AT TIME ZONE 'Asia/Jakarta';
  v_p1_akhir := v_p1_akhir_wib AT TIME ZONE 'Asia/Jakarta';
  v_p2_mulai := v_p2_mulai_wib AT TIME ZONE 'Asia/Jakarta';
  v_p2_akhir := v_p2_akhir_wib AT TIME ZONE 'Asia/Jakarta';

  v_recent_start := (v_now_wib::date::timestamp + interval '6 hours') AT TIME ZONE 'Asia/Jakarta';
  v_recent_end   := ((v_now_wib::date + 1)::timestamp + interval '18 hours') AT TIME ZONE 'Asia/Jakarta';

  v_jam := EXTRACT(HOUR FROM v_now_wib)::int;
  IF v_jam < 6 THEN
    v_shift_start := ((v_now_wib::date - 1)::timestamp + interval '18 hours') AT TIME ZONE 'Asia/Jakarta';
    v_shift_end   := (v_now_wib::date::timestamp + interval '6 hours' - interval '1 millisecond') AT TIME ZONE 'Asia/Jakarta';
  ELSIF v_jam < 18 THEN
    v_shift_start := (v_now_wib::date::timestamp + interval '6 hours') AT TIME ZONE 'Asia/Jakarta';
    v_shift_end   := (v_now_wib::date::timestamp + interval '18 hours' - interval '1 millisecond') AT TIME ZONE 'Asia/Jakarta';
  ELSE
    v_shift_start := (v_now_wib::date::timestamp + interval '18 hours') AT TIME ZONE 'Asia/Jakarta';
    v_shift_end   := ((v_now_wib::date + 1)::timestamp + interval '6 hours' - interval '1 millisecond') AT TIME ZONE 'Asia/Jakarta';
  END IF;

  -- 1. Satu kali pindai work_orders + work_orders_archive
  WITH all_wo AS MATERIALIZED (
    SELECT data,
           kmb._parse_ts_wib(data->>'submitted_at') AS sub_ts,
           kmb._parse_ts_wib(data->>'created_at') AS cre_ts,
           kmb._parse_ts_wib(data->>'superintendent_approved_at') AS supa_ts
    FROM kmb.work_orders
    UNION ALL
    SELECT data,
           kmb._parse_ts_wib(data->>'submitted_at') AS sub_ts,
           kmb._parse_ts_wib(data->>'created_at') AS cre_ts,
           kmb._parse_ts_wib(data->>'superintendent_approved_at') AS supa_ts
    FROM kmb.work_orders_archive
  ),
  ambang AS (
    SELECT array_agg(data->>'id') AS ids
    FROM all_wo
    WHERE coalesce(sub_ts, cre_ts) IS NOT NULL
      AND coalesce(sub_ts, cre_ts) < v_mulai_berlaku
  ),
  scoped_wo AS (
    SELECT data, sub_ts, cre_ts, supa_ts
    FROM all_wo
    WHERE (coalesce(sub_ts, cre_ts) IS NULL OR coalesce(sub_ts, cre_ts) >= v_mulai_berlaku)
      AND kmb._scope_allows(p_scope, data->>'section')
  ),
  wo_agg AS (
    SELECT
      count(*)::int AS total_wos,
      count(*) FILTER (
        WHERE (data->>'status') = 'approved'
          AND supa_ts IS NOT NULL
          AND supa_ts >= v_p0_mulai
          AND supa_ts <= v_p0_akhir
      )::int AS approved,
      count(*) FILTER (
        WHERE (data->>'status') IN ('pending_supervisor', 'pending_superintendent', 'pending_mechanic_work')
      )::int AS pending,
      coalesce(sum(
        CASE WHEN (data->>'status') = 'approved'
              AND supa_ts IS NOT NULL
              AND supa_ts >= v_p0_mulai
              AND supa_ts <= v_p0_akhir
             THEN coalesce(nullif(btrim(data->>'final_points'), '')::numeric, 0)
             ELSE 0 END
      ), 0) AS total_points,
      count(*) FILTER (
        WHERE (data->>'status') <> 'cancelled'
          AND cre_ts IS NOT NULL
          AND cre_ts >= v_p0_mulai
      )::int AS this_month,
      coalesce(sum(
        CASE WHEN (data->>'status') = 'approved'
              AND supa_ts IS NOT NULL
              AND supa_ts >= v_p0_mulai
              AND supa_ts <= v_p0_akhir
              AND coalesce(nullif(btrim(data->>'actual_hours'), '')::numeric, 0) > 0
             THEN nullif(btrim(data->>'actual_hours'), '')::numeric
             ELSE 0 END
      ), 0) AS sum_hours,
      count(*) FILTER (
        WHERE (data->>'status') = 'approved'
          AND supa_ts IS NOT NULL
          AND supa_ts >= v_p0_mulai
          AND supa_ts <= v_p0_akhir
          AND coalesce(nullif(btrim(data->>'actual_hours'), '')::numeric, 0) > 0
      )::int AS cnt_hours
    FROM scoped_wo
  ),
  mech_aktif AS (
    SELECT
      coalesce(nullif(btrim(data->>'grade'), ''), '(tanpa jabatan)') AS jabatan
    FROM kmb.config_mechanics
    WHERE (data->>'role') = 'mechanic'
      AND NOT kmb._orang_nonaktif(data->>'is_active')
      AND kmb._scope_allows(p_scope, data->>'section')
      AND NOT ((data->>'mechanic_id') = ANY(p_uji_ids))
  ),
  mech_grade AS (
    SELECT jabatan, count(*)::int AS jumlah
    FROM mech_aktif
    GROUP BY jabatan
    ORDER BY count(*) DESC, jabatan ASC
  ),
  rec AS (
    SELECT data, cre_ts
    FROM scoped_wo
    WHERE cre_ts IS NOT NULL
      AND cre_ts >= v_recent_start
      AND cre_ts <= v_recent_end
    ORDER BY cre_ts DESC
    LIMIT 50
  ),
  jobs AS (
    SELECT data->>'job_id' AS job_id, data->>'job_description' AS job_description,
           data->>'component' AS component, data->>'sub_component' AS sub_component
    FROM kmb.config_jobs_field
    UNION ALL
    SELECT data->>'job_id' AS job_id, data->>'job_description' AS job_description,
           data->>'component' AS component, data->>'sub_component' AS sub_component
    FROM kmb.config_jobs_workshop
  ),
  mechs AS (
    SELECT data->>'mechanic_id' AS mechanic_id, data->>'mechanic_name' AS mechanic_name,
           lower(coalesce(data->>'email', '')) AS email_l
    FROM kmb.config_mechanics
  ),
  comps AS (
    SELECT data->>'component_no' AS component_no, data->>'component_name' AS component_name
    FROM kmb.config_components
  ),
  rec_json AS (
    SELECT coalesce(jsonb_agg(
      r.data || jsonb_build_object(
        'component_name', CASE
          WHEN (r.data->>'component_id') = 'COM-OTHERS' THEN 'Others — ' || coalesce(nullif(r.data->>'others_description', ''), 'Custom Job')
          WHEN nullif(r.data->>'job_id', '') IS NOT NULL THEN coalesce(
            (SELECT j.job_description || ' — ' || j.component || ' / ' || j.sub_component FROM jobs j WHERE j.job_id = r.data->>'job_id' LIMIT 1),
            r.data->>'job_id'
          )
          ELSE coalesce(
            (SELECT c.component_name FROM comps c WHERE c.component_no = r.data->>'component_id' LIMIT 1),
            nullif(r.data->>'component_id', ''),
            'N/A'
          )
        END,
        'mechanics', coalesce((
          SELECT string_agg(coalesce(m.mechanic_name, t.data->>'mechanic_id'), ', ' ORDER BY t.baris)
          FROM kmb.work_order_team t
          LEFT JOIN mechs m ON m.mechanic_id = t.data->>'mechanic_id'
          WHERE t.data->>'wo_id' = r.data->>'id'
        ), ''),
        'created_by_name', coalesce(
          (SELECT m.mechanic_name FROM mechs m WHERE m.email_l = lower(coalesce(r.data->>'created_by', '')) LIMIT 1),
          nullif(r.data->>'created_by', ''),
          'N/A'
        ),
        'judgment', CASE
          WHEN btrim(coalesce(r.data->>'judgment_at_superintendent', '')) <> '' THEN coalesce(r.data->>'judgment_superintendent', '')
          WHEN btrim(coalesce(r.data->>'judgment_at_supervisor', '')) <> '' THEN coalesce(r.data->>'judgment_supervisor', '')
          WHEN btrim(coalesce(r.data->>'judgment_superintendent', '')) <> '' THEN r.data->>'judgment_superintendent'
          WHEN btrim(coalesce(r.data->>'judgment_supervisor', '')) <> '' THEN r.data->>'judgment_supervisor'
          ELSE ''
        END,
        'judgment_source', CASE
          WHEN btrim(coalesce(r.data->>'judgment_at_superintendent', '')) <> '' THEN 'superintendent'
          WHEN btrim(coalesce(r.data->>'judgment_at_supervisor', '')) <> '' THEN 'supervisor'
          WHEN btrim(coalesce(r.data->>'judgment_superintendent', '')) <> '' THEN 'superintendent'
          WHEN btrim(coalesce(r.data->>'judgment_supervisor', '')) <> '' THEN 'supervisor'
          ELSE 'none'
        END
      )
      ORDER BY r.cre_ts DESC
    ), '[]'::jsonb) AS val
    FROM rec r
  ),
  sw AS MATERIALIZED (
    SELECT data
    FROM all_wo
    WHERE coalesce(data->>'status', '') NOT IN ('cancelled', 'rejected')
      AND kmb._scope_allows(p_scope, data->>'section')
      AND sub_ts IS NOT NULL
      AND sub_ts >= v_shift_start
      AND sub_ts <= v_shift_end
  )
  SELECT
    coalesce((SELECT ids FROM ambang), '{}'::text[]),
    jsonb_build_object(
      'totalWOs', a.total_wos,
      'approved', a.approved,
      'pending', a.pending,
      'totalPoints', round(a.total_points::numeric, 2),
      'activeMechanics', (SELECT count(*)::int FROM mech_aktif),
      'mechanicsByGrade', coalesce((SELECT jsonb_agg(jsonb_build_object('jabatan', jabatan, 'jumlah', jumlah)) FROM mech_grade), '[]'::jsonb),
      'thisMonth', a.this_month,
      'periode', kmb._fmt_periode_label(v_p0_mulai_wib, v_p0_akhir_wib, false),
      'avgCompletion', CASE WHEN a.cnt_hours > 0 THEN round((a.sum_hours / a.cnt_hours)::numeric, 1) ELSE 0 END
    ),
    (SELECT val FROM rec_json),
    coalesce((SELECT jsonb_agg(data) FROM sw), '[]'::jsonb),
    coalesce((SELECT jsonb_agg(t.data) FROM kmb.work_order_team t WHERE (t.data->>'wo_id') IN (SELECT data->>'id' FROM sw)), '[]'::jsonb),
    coalesce((SELECT jsonb_agg(mp.data) FROM kmb.mechanic_points mp WHERE (mp.data->>'wo_id') IN (SELECT data->>'id' FROM sw)), '[]'::jsonb)
  INTO v_ambang_ids, v_stats, v_recent, v_shift_wos, v_shift_tim, v_shift_poin
  FROM wo_agg a;

  -- 2. Satu kali pindai MechanicPoints untuk leaderboard & pointsTrend
  WITH pts_base AS MATERIALIZED (
    SELECT
      mp.data->>'mechanic_id' AS mechanic_id,
      coalesce(nullif(btrim(mp.data->>'points'), '')::numeric, 0) AS pts,
      coalesce(nullif(btrim(mp.data->>'idr_value'), '')::numeric, 0) AS idr,
      kmb._parse_ts_wib(mp.data->>'awarded_at') AS aw_ts,
      coalesce(kmb._parse_ts_wib(mp.data->>'awarded_at'), kmb._parse_ts_wib(mp.data->>'created_at')) AS dt
    FROM kmb.mechanic_points mp
    WHERE coalesce(nullif(btrim(mp.data->>'points'), '')::numeric, 0) > 0
      AND kmb._scope_allows(p_scope, mp.data->>'section')
      AND NOT ((mp.data->>'mechanic_id') = ANY(p_uji_ids))
      AND NOT ((mp.data->>'wo_id') = ANY(v_ambang_ids))
  ),
  mechs AS (
    SELECT DISTINCT ON (data->>'mechanic_id')
           data->>'mechanic_id' AS mechanic_id,
           data->>'mechanic_name' AS mechanic_name,
           coalesce(data->>'grade', '') AS grade,
           data->>'is_active' AS is_active
    FROM kmb.config_mechanics
    WHERE (data->>'role') = 'mechanic'
    ORDER BY data->>'mechanic_id', baris
  ),
  lb_agg AS (
    SELECT
      mechanic_id,
      sum(pts) AS total_points,
      sum(idr) AS total_idr,
      count(*)::int AS wo_count
    FROM pts_base
    WHERE aw_ts >= v_p0_mulai AND aw_ts <= v_p0_akhir
    GROUP BY mechanic_id
  ),
  lb_ranked AS (
    SELECT
      l.mechanic_id,
      coalesce(m.mechanic_name, l.mechanic_id) AS mechanic_name,
      coalesce(m.grade, '') AS grade,
      round(l.total_points::numeric, 2) AS total_points,
      round(l.total_idr::numeric, 0)::bigint AS total_idr,
      l.wo_count
    FROM lb_agg l
    LEFT JOIN mechs m ON m.mechanic_id = l.mechanic_id
    WHERE m.mechanic_id IS NULL OR NOT kmb._orang_nonaktif(m.is_active)
    ORDER BY round(l.total_points::numeric, 2) DESC
    LIMIT 100
  ),
  lb_with_rank AS (
    SELECT *, row_number() OVER () AS rank FROM lb_ranked
  ),
  tren AS (
    SELECT
      round(coalesce(sum(pts) FILTER (WHERE dt >= v_p2_mulai AND dt <= v_p2_akhir), 0)::numeric, 2) AS p2,
      round(coalesce(sum(pts) FILTER (WHERE dt >= v_p1_mulai AND dt <= v_p1_akhir), 0)::numeric, 2) AS p1,
      round(coalesce(sum(pts) FILTER (WHERE dt >= v_p0_mulai AND dt <= v_p0_akhir), 0)::numeric, 2) AS p0
    FROM pts_base
    WHERE dt >= v_p2_mulai AND dt <= v_p0_akhir
  )
  SELECT
    coalesce((SELECT jsonb_agg(jsonb_build_object(
      'mechanic_id', mechanic_id,
      'mechanic_name', mechanic_name,
      'grade', grade,
      'total_points', total_points,
      'total_idr', total_idr,
      'wo_count', wo_count,
      'rank', rank
    )) FROM lb_with_rank), '[]'::jsonb),
    jsonb_build_object(
      'pointsTrend', jsonb_build_object(
        'labels', jsonb_build_array(
          kmb._fmt_periode_label(v_p2_mulai_wib, v_p2_akhir_wib, true),
          kmb._fmt_periode_label(v_p1_mulai_wib, v_p1_akhir_wib, true),
          kmb._fmt_periode_label(v_p0_mulai_wib, v_p0_akhir_wib, true)
        ),
        'label_penuh', jsonb_build_array(
          kmb._fmt_periode_label(v_p2_mulai_wib, v_p2_akhir_wib, false),
          kmb._fmt_periode_label(v_p1_mulai_wib, v_p1_akhir_wib, false),
          kmb._fmt_periode_label(v_p0_mulai_wib, v_p0_akhir_wib, false)
        ),
        'jumlah_periode', 3,
        'data', jsonb_build_array(t.p2, t.p1, t.p0)
      ),
      'statusDistribution', '{}'::jsonb
    )
  INTO v_lb, v_tren
  FROM tren t;

  RETURN jsonb_build_object(
    'stats', v_stats,
    'recentWOs', v_recent,
    'recentActivity', '[]'::jsonb,
    'pendingItems', '[]'::jsonb,
    'leaderboard', v_lb,
    'periodeLabel', kmb._fmt_periode_label(v_p0_mulai_wib, v_p0_akhir_wib, false),
    'charts', v_tren,
    'shift_wos', v_shift_wos,
    'shift_tim', v_shift_tim,
    'shift_poin', v_shift_poin
  );
END;
$$;

REVOKE ALL ON FUNCTION public.kmbtra_dashboard_ringkas(text[], text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kmbtra_dashboard_ringkas(text[], text[]) TO service_role;
