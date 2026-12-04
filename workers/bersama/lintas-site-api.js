/**
 * Pembantu Lintas-Site untuk API Worker rumah (`POST /api`) dan MAR Web (`GET /web`, `POST /web/run`).
 * Semua komunikasi lintas-rumah WAJIB melalui `env.PINTU` (`https://pintu.internal/internal/lintas-site/*`).
 * Pengguna 1-site tidak terdampak: jawaban lokal dikembalikan utuh apa adanya.
 */

export const KUNCI_DAFTAR_API = {
  pull_pending: 'pending',
  pull_active: 'active',
  pull_approved: 'approved',
  pull_rejected: 'rejected',
  pull_transfers: 'transfers',
  pull_my_wos: 'wos',
};

export async function ambilAksesLintas(env, token) {
  if (!env || !env.PINTU || typeof env.PINTU.fetch !== 'function' || !token) return null;
  try {
    const res = await env.PINTU.fetch(new Request('https://pintu.internal/internal/lintas-site/akses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ asal: env.RUMAH, token }),
    }));
    if (!res.ok) return null;
    const d = await res.json();
    if (!d || !d.success || !Array.isArray(d.sites)) return null;
    return d.sites;
  } catch (_) {
    return null;
  }
}

export async function panggilRumahLain(env, token, target, mode, payload) {
  return env.PINTU.fetch(new Request('https://pintu.internal/internal/lintas-site/panggil', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      asal: env.RUMAH,
      token,
      target,
      mode,
      payload,
    }),
  }));
}

function waktuUrut(item) {
  if (!item || typeof item !== 'object') return 0;
  const s = item.submitted_at || item.approved_at || item.rejected_at || item.transferred_at || item.completed_at || item.created_at || '';
  if (!s) return 0;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : 0;
}

export function tandaiItemSite(list, site) {
  const kode = site.kode;
  const label = site.label || site.nama || kode;
  return (Array.isArray(list) ? list : []).map((x) => (
    x && typeof x === 'object' ? { ...x, _site: kode, _site_label: label } : x
  ));
}

function gabungkanMonitoring(lokalRes, sites, remoteResults) {
  const meksLokal = tandaiItemSite(lokalRes?.result?.mechanics, sites.find((s) => s.kode === lokalRes._kode) || sites[0]);
  const meksGabung = [...meksLokal];
  const overallBySite = { [sites[0].kode]: lokalRes?.result?.overall || {} };
  const overallTotal = { ...(lokalRes?.result?.overall || {}) };

  for (const { site, json } of remoteResults) {
    if (!json || !json.success || !json.result) continue;
    meksGabung.push(...tandaiItemSite(json.result.mechanics, site));
    overallBySite[site.kode] = json.result.overall || {};
    for (const [k, v] of Object.entries(json.result.overall || {})) {
      if (typeof v === 'number' && typeof overallTotal[k] === 'number') {
        overallTotal[k] += v;
      }
    }
  }

  return {
    success: true,
    result: {
      ...(lokalRes.result || {}),
      mechanics: meksGabung,
      overall: overallTotal,
      _overall_by_site: overallBySite,
      _sites: sites,
    },
  };
}

export async function prosesApiLintasSite(request, env, isi, jalankanLokal, corsHeaders, jawabFn) {
  const aksi = String(isi.action || '');
  const token = String(isi.token || '').trim();
  const skip = !env.PINTU || typeof env.PINTU.fetch !== 'function'
    || request.headers.get('X-Tanpa-Lintas') === '1'
    || !token;
  if (skip) return jalankanLokal();

  const targetSite = String(isi.site || (isi.data && isi.data.site) || '').trim().toLowerCase();
  if (targetSite && targetSite !== env.RUMAH) {
    const r = await panggilRumahLain(env, token, targetSite, 'api', isi);
    const bodyTeks = await r.text();
    return new Response(bodyTeks, {
      status: r.status,
      headers: {
        ...corsHeaders,
        'Content-Type': r.headers.get('Content-Type') || 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Abadi-Rumah': targetSite,
        'X-Abadi-Jalur': 'lintas-site',
      },
    });
  }

  if (aksi === 'ping') {
    const resLokal = await jalankanLokal();
    if (!resLokal.ok) return resLokal;
    let dLokal = null;
    try { dLokal = JSON.parse(await resLokal.clone().text()); } catch (_) {}
    if (!dLokal || dLokal.success !== true || !dLokal.result) return resLokal;
    const sites = await ambilAksesLintas(env, token);
    if (!sites || sites.length <= 1) return resLokal;
    dLokal.result.sites = sites;
    dLokal.result.active_site = env.RUMAH;
    return jawabFn(dLokal, resLokal.headers.get('X-Abadi-Jalur') || 'gas-lintas', env);
  }

  const kunciDaftar = KUNCI_DAFTAR_API[aksi];
  if (!kunciDaftar && aksi !== 'pull_monitoring') {
    return jalankanLokal();
  }

  const [sites, resLokal] = await Promise.all([
    ambilAksesLintas(env, token),
    jalankanLokal(),
  ]);
  if (!sites || sites.length <= 1 || !resLokal.ok) return resLokal;

  let dLokal = null;
  try { dLokal = JSON.parse(await resLokal.clone().text()); } catch (_) {}
  if (!dLokal || dLokal.success !== true || !dLokal.result) return resLokal;

  const siteUtama = sites.find((s) => s.kode === env.RUMAH) || sites[0];
  const siteLain = sites.filter((s) => s.kode !== env.RUMAH);

  const remoteResults = await Promise.all(siteLain.map(async (site) => {
    try {
      const r = await panggilRumahLain(env, token, site.kode, 'api', isi);
      const j = r.ok ? await r.json() : null;
      return { site, json: j, error: r.ok ? null : `HTTP ${r.status}` };
    } catch (e) {
      return { site, json: null, error: String((e && e.message) || e) };
    }
  }));

  if (aksi === 'pull_monitoring') {
    dLokal._kode = siteUtama.kode;
    return jawabFn(gabungkanMonitoring(dLokal, [siteUtama, ...siteLain], remoteResults), 'lintas-site', env);
  }

  const gabungan = tandaiItemSite(dLokal.result[kunciDaftar], siteUtama);
  const warnings = [];
  for (const { site, json, error } of remoteResults) {
    if (json && json.success && json.result) {
      gabungan.push(...tandaiItemSite(json.result[kunciDaftar], site));
    } else if (error || (json && json.error)) {
      warnings.push({ site: site.kode, error: error || json.error });
    }
  }

  gabungan.sort((a, b) => waktuUrut(b) - waktuUrut(a));

  const out = {
    ...dLokal,
    result: {
      ...dLokal.result,
      [kunciDaftar]: gabungan,
      _sites: sites,
      ...(warnings.length ? { _lintas_warnings: warnings } : {}),
    },
  };
  return jawabFn(out, 'lintas-site', env);
}
