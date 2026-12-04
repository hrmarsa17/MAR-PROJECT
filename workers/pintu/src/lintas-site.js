/**
 * Jembatan Lintas-Site internal Pintu (`https://pintu.internal/internal/lintas-site/*`).
 *
 * Dipanggil antar-Worker melalui Cloudflare Service Binding (`env.PINTU`), TIDAK PERNAH terbuka ke internet publik.
 * Tugasnya:
 * 1. `/internal/lintas-site/akses`: memverifikasi token pemanggil di rumah asal lalu mengembalikan daftar rumah
 *    yang boleh diakses pengguna itu dari `public.akses_lintas_rumah` (tanpa mengirim token rumah tujuan).
 * 2. `/internal/lintas-site/panggil`: memverifikasi otorisasi lintas-site, mencari token aktif pengguna tujuan
 *    melalui `cermin_baca`, mengganti token pemanggil -> token tujuan di server-to-server, lalu meneruskan ke
 *    Worker rumah tujuan (`RUMAH_<KODE>` binding atau `alamat`).
 */

import PROFIL_RUMAH, { adalahLatihan } from '../../bersama/profil-rumah.js';

function bersihkanTokenDariTeks(teks, tokenRahasia, pengganti) {
  if (!tokenRahasia || !teks || !teks.includes(tokenRahasia)) return teks;
  return teks.split(tokenRahasia).join(pengganti);
}

function gantiTokenDalamArgumen(args, tokenAsal, tokenTujuan) {
  if (!Array.isArray(args)) return [];
  return args.map((item) => {
    if (typeof item === 'string') {
      return item === tokenAsal ? tokenTujuan : item;
    }
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      const salinan = { ...item };
      if ('token' in salinan && (!tokenAsal || salinan.token === tokenAsal || typeof salinan.token === 'string')) {
        salinan.token = tokenTujuan;
      }
      return salinan;
    }
    return item;
  });
}

async function ambilDaftarLintas(env, asal, mechanicIdAsal) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !mechanicIdAsal) return [];
  const u = `${env.SUPABASE_URL}/rest/v1/akses_lintas_rumah?select=rumah_tujuan,mechanic_id_tujuan`
    + `&rumah_asal=eq.${encodeURIComponent(asal)}`
    + `&mechanic_id_asal=eq.${encodeURIComponent(mechanicIdAsal)}`
    + `&aktif=eq.true`;
  try {
    const res = await fetch(u, {
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      },
    });
    if (!res.ok) return [];
    const rows = await res.json();
    return Array.isArray(rows) ? rows : [];
  } catch (_) {
    return [];
  }
}

async function cariTokenTujuan(env, kodeTarget, mechanicIdTujuan) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return '';
  const prof = PROFIL_RUMAH[kodeTarget];
  if (!prof || !prof.skema) return '';
  const adm = prof.admin || {};
  const sheetToken = adm.sheet_token || 'ApiTokens';
  const kol = adm.kolom || {};
  const colToken = kol.token || 'token';
  const colMek = kol.token_mekanik || 'mechanic_id';
  const colAktif = kol.token_aktif || 'is_active';

  try {
    const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/cermin_baca`, {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_skema: prof.skema, p_hanya: [sheetToken] }),
    });
    if (!res.ok) return '';
    const data = await res.json();
    const sh = data && data.sheets && data.sheets[sheetToken];
    if (!sh || !Array.isArray(sh.headers) || !Array.isArray(sh.rows)) return '';
    const iTok = sh.headers.indexOf(colToken);
    const iMek = sh.headers.indexOf(colMek);
    const iAkt = sh.headers.indexOf(colAktif);
    if (iTok < 0 || iMek < 0) return '';

    const baris = sh.rows.find((r) => {
      if (String(r[iMek] || '').trim() !== mechanicIdTujuan) return false;
      if (iAkt >= 0) {
        const v = r[iAkt];
        if (v === false || String(v).toLowerCase() === 'false' || String(v) === '0' || String(v) === '') {
          return false;
        }
      }
      return !!String(r[iTok] || '').trim();
    });
    return baris ? String(baris[iTok]).trim() : '';
  } catch (_) {
    return '';
  }
}

async function cariMekanikDariCermin(env, kodeAsal, token) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  const prof = PROFIL_RUMAH[kodeAsal];
  if (!prof || !prof.skema) return null;
  const adm = prof.admin || {};
  const sheetToken = adm.sheet_token || 'ApiTokens';
  const sheetMek = adm.sheet_pengguna || 'Config_Mechanics';
  const kol = adm.kolom || {};
  const colToken = kol.token || 'token';
  const colMek = kol.token_mekanik || 'mechanic_id';
  const colAktif = kol.token_aktif || 'is_active';
  const colPenggunaKey = kol.pengguna_kunci || 'mechanic_id';
  const colPenggunaAktif = kol.pengguna_aktif || 'is_active';

  try {
    const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/cermin_baca`, {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_skema: prof.skema, p_hanya: [sheetToken, sheetMek] }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const shTok = data && data.sheets && data.sheets[sheetToken];
    if (!shTok || !Array.isArray(shTok.headers) || !Array.isArray(shTok.rows)) return null;
    const iTok = shTok.headers.indexOf(colToken);
    const iMek = shTok.headers.indexOf(colMek);
    const iAkt = shTok.headers.indexOf(colAktif);
    if (iTok < 0 || iMek < 0) return null;

    const baris = shTok.rows.find((r) => {
      if (String(r[iTok] || '').trim() !== token) return false;
      if (iAkt >= 0) {
        const v = r[iAkt];
        if (v === false || String(v).toLowerCase() === 'false' || String(v) === '0' || String(v) === '') return false;
      }
      return true;
    });
    if (!baris) return null;

    const mechanicId = String(baris[iMek] || '').trim();
    let name = '';
    let role = '';
    const shMek = data && data.sheets && data.sheets[sheetMek];
    if (shMek && Array.isArray(shMek.headers) && Array.isArray(shMek.rows)) {
      const iMK = shMek.headers.indexOf(colPenggunaKey);
      const iMA = shMek.headers.indexOf(colPenggunaAktif);
      const iNama = shMek.headers.indexOf('mechanic_name') >= 0 ? shMek.headers.indexOf('mechanic_name') : shMek.headers.indexOf('name');
      const iRole = shMek.headers.indexOf('role');
      const mRow = shMek.rows.find((r) => String(r[iMK] || '').trim() === mechanicId);
      if (mRow) {
        if (iMA >= 0 && (mRow[iMA] === false || String(mRow[iMA]).toLowerCase() === 'false' || String(mRow[iMA]) === '0')) {
          return null;
        }
        if (iNama >= 0) name = String(mRow[iNama] || '').trim();
        if (iRole >= 0) role = String(mRow[iRole] || '').trim();
      }
    }
    return { mechanic_id: mechanicId, name, role };
  } catch (_) {
    return null;
  }
}

async function panggilWorkerRumah(env, rumahTujuan, pathAndQuery, init) {
  const bindingKey = `RUMAH_${String(rumahTujuan.kode || '').toUpperCase()}`;
  const binding = env && env[bindingKey];
  if (binding && typeof binding.fetch === 'function') {
    return binding.fetch(new Request(`https://rumah.internal${pathAndQuery}`, init));
  }
  const base = String(rumahTujuan.alamat || '').replace(/\/$/, '');
  if (!base) throw new Error(`Alamat dan service binding rumah ${rumahTujuan.kode} belum tersedia`);
  return fetch(`${base}${pathAndQuery}`, init);
}

export async function tanganiLintasSite(request, env, url, json, deps) {
  if (url.hostname !== 'pintu.internal') {
    return json({ success: false, error: 'Terlarang' }, 403);
  }
  if (request.method !== 'POST') {
    return json({ success: false, error: 'Metode tidak didukung' }, 405);
  }

  let body = {};
  try {
    body = await request.json();
  } catch (_) {
    return json({ success: false, error: 'Format JSON salah' }, 400);
  }

  const asal = String(body.asal || '').trim().toLowerCase();
  const token = String(body.token || '').trim();
  if (!asal || !token) {
    return json({ success: false, error: 'Parameter asal dan token wajib diisi' }, 400);
  }

  const { daftarRumah, bacaPetaSaklar, periksaSatuRumah } = deps;
  const rumahList = daftarRumah(env);
  const rumahMap = new Map(rumahList.map((r) => [r.kode, r]));
  const rumahAsal = rumahMap.get(asal);
  if (!rumahAsal || adalahLatihan(asal)) {
    return json({ success: false, error: 'Rumah asal tidak dikenal' }, 400);
  }

  const petaSaklar = await bacaPetaSaklar(env);
  const modeAsal = petaSaklar[asal] || 'gas';
  let infoAsal = null;
  if (modeAsal !== 'gas' && env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    infoAsal = await cariMekanikDariCermin(env, asal, token);
  }
  if (!infoAsal) {
    const hasilAsal = await periksaSatuRumah(rumahAsal, token, modeAsal, env, { tanpaLintas: true });
    if (hasilAsal && hasilAsal.cocok) {
      infoAsal = hasilAsal.d && hasilAsal.d.result ? hasilAsal.d.result : {};
    }
  }
  if (!infoAsal || !infoAsal.mechanic_id) {
    return json({ success: false, error: 'Token asal tidak sah atau nonaktif' }, 401);
  }
  const mechanicIdAsal = String(infoAsal.mechanic_id || '').trim();
  const daftarLintas = await ambilDaftarLintas(env, asal, mechanicIdAsal);

  if (url.pathname === '/internal/lintas-site/akses') {
    const profAsal = PROFIL_RUMAH[asal] || {};
    const sites = [{
      kode: rumahAsal.kode,
      nama: rumahAsal.nama || profAsal.nama || rumahAsal.kode,
      label: profAsal.label_site || rumahAsal.nama || rumahAsal.kode,
      mechanic_id: mechanicIdAsal,
      role: infoAsal.role || '',
      name: infoAsal.name || infoAsal.nama || '',
      utama: true,
    }];
    const sudah = new Set([asal]);
    for (const row of daftarLintas) {
      const kodeT = String(row.rumah_tujuan || '').trim().toLowerCase();
      if (!kodeT || sudah.has(kodeT) || !rumahMap.has(kodeT) || adalahLatihan(kodeT)) continue;
      sudah.add(kodeT);
      const rT = rumahMap.get(kodeT);
      const profT = PROFIL_RUMAH[kodeT] || {};
      sites.push({
        kode: kodeT,
        nama: rT.nama || profT.nama || kodeT,
        label: profT.label_site || rT.nama || kodeT,
        mechanic_id: String(row.mechanic_id_tujuan || '').trim(),
        utama: false,
      });
    }
    return json({ success: true, sites });
  }

  if (url.pathname === '/internal/lintas-site/panggil') {
    const target = String(body.target || '').trim().toLowerCase();
    const mode = String(body.mode || '').trim();
    const payload = body.payload || {};
    if (!target || !mode) {
      return json({ success: false, error: 'Parameter target dan mode wajib diisi' }, 400);
    }

    const izin = daftarLintas.find((r) => String(r.rumah_tujuan || '').trim().toLowerCase() === target);
    const rumahTujuan = rumahMap.get(target);
    if (!izin || !rumahTujuan || adalahLatihan(target)) {
      return json({ success: false, error: 'Tidak memiliki akses lintas-site ke rumah tujuan' }, 403);
    }

    const tokenTujuan = await cariTokenTujuan(env, target, String(izin.mechanic_id_tujuan || '').trim());
    if (!tokenTujuan) {
      return json({ success: false, error: 'Token aktif pengguna di rumah tujuan tidak ditemukan' }, 403);
    }

    try {
      let pathAndQuery = '';
      let init = {};
      if (mode === 'api') {
        pathAndQuery = '/api';
        init = {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Tanpa-Lintas': '1' },
          body: JSON.stringify({ ...payload, token: tokenTujuan }),
        };
      } else if (mode === 'web_run') {
        pathAndQuery = '/web/run';
        init = {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Tanpa-Lintas': '1' },
          body: JSON.stringify({
            fn: payload.fn,
            args: gantiTokenDalamArgumen(payload.args, token, tokenTujuan),
          }),
        };
      } else if (mode === 'web_get') {
        const qs = new URLSearchParams(payload.query || {});
        qs.set('token', tokenTujuan);
        pathAndQuery = `/web?${qs.toString()}`;
        init = {
          method: 'GET',
          headers: { 'X-Tanpa-Lintas': '1' },
        };
      } else {
        return json({ success: false, error: 'Mode lintas-site tidak dikenal' }, 400);
      }

      const resp = await panggilWorkerRumah(env, rumahTujuan, pathAndQuery, init);
      const ct = resp.headers.get('Content-Type') || 'application/json; charset=utf-8';
      const teks = await resp.text();
      const bersih = bersihkanTokenDariTeks(teks, tokenTujuan, token);
      return new Response(bersih, {
        status: resp.status,
        headers: { 'Content-Type': ct, 'Cache-Control': 'no-store' },
      });
    } catch (err) {
      return json({ success: false, error: String((err && err.message) || err) }, 502);
    }
  }

  return json({ success: false, error: 'Rute lintas-site tidak dikenal' }, 404);
}
