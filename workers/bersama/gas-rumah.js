/**
 * Worker rumah "GAS asli di Worker" (keputusan Gabriel 14 Nov 2026), dipakai bersama semua rumah yang profilnya punya
 * bagian gas di config/rumah.json. Kode GAS rumah yang ASLI (gas/gas-kamar.js milik Worker rumah, dibungkus
 * tools/kembar/bundel-gas.mjs dari versi yang dipatok) dijalankan di atas cermin Supabase.
 *
 *   POST ./api      kontrak API PWA, sama dengan web app GAS: text/plain berisi {token, action, op_id, data}.
 *                   aksi_worker (baca) dan aksi_tulis_worker (tulis) dijawab di sini; aksi lain diteruskan ke GAS.
 *   GET  /web       MAR Web: doGet GAS beserta template HtmlService-nya (?token=…&page=…).
 *   POST /web/run   google.script.run dari halaman web, hanya untuk fungsi di INFO.fungsiWeb.
 *
 * Tulisan kode GAS disimpan lewat public.cermin_tulis dalam satu transaksi (konkurensi optimistis), dan hanya
 * bila Supabase sumber datanya: saklar `supabase`, atau lingkungan tanpa GAS.
 *
 * Notifikasi push (PushService.gs): kunci VAPID rahasia Worker (VAPID_PRIVATE_PEM, VAPID_PUBLIC_B64URL) menjadi Script
 * Properties GAS. Web push yang diminta kode GAS dicatat shim dan dikirim SESUDAH tulisannya tersimpan (ctx.waitUntil),
 * hanya ke layanan push yang dikenal; jawaban 404/410 mematikan langganan persis seperti GAS (PushSubs kolom
 * is_active). Ruang uji (SKEMA_AWALAN): PushSubs salinan berisi langganan HP sungguhan, jadi tidak ada yang dikirim
 * kecuali ke penerima uji sendiri (PUSH_UJI_AWALAN).
 *
 * Pemakaian di Worker rumah:  import * as bundel from '../gas/gas-kamar.js';
 *                             export default buatWorkerRumah(bundel);
 * Penjelasan lengkap: workers/kmbbupr/README.md.
 */
import PROFIL_RUMAH from './profil-rumah.js';
import { buatLayanan, buatPermintaanPost, buatPermintaanGet, hasilRun, dataDariCermin } from './gas-layanan.js';
import { buatHost } from './gas-host.js';
import { bacaStatusSaklar } from './saklar.js';
import { susunPerubahan } from './gas-simpan.js';
import { skripGoogleScript, sisipkanKeHtml } from './gas-web.js';
import { prosesApiLintasSite, ambilAksesLintas, panggilRumahLain } from './lintas-site-api.js';
import { gabungHtmlApproval, sisipkanPemilihSiteWeb } from './lintas-site-web.js';
// Bundel GAS rumah (gas/gas-kamar.js milik Worker rumah) dipasang lewat buatWorkerRumah.
let gasKamar, INFO_GAS, HTML_GAS;

// Jawaban GAS saat kunci operasi tidak didapat (ApiService.js). PWA menahannya di antrean dan mengirim ulang.
const JAWABAN_RAMAI = { success: false, retry_later: true, error: 'Sistem sedang ramai — operasi ini tetap di antrean dan akan dikirim ulang otomatis.' };
const COBA_TULIS = 3;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export function buatWorkerRumah(bundel) {
  ({ gasKamar, INFO: INFO_GAS, HTML: HTML_GAS } = bundel);
  if (typeof gasKamar !== 'function' || !INFO_GAS) throw new Error('bundel GAS rumah tidak lengkap');
  return { fetch: layani, scheduled: terjadwal };
}

async function layani(request, env, ctx) {
  const url = new URL(request.url);
  if (url.pathname.endsWith('/api/sehat')) return sehat(env);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  // API: PWA memanggil ./api; POST ke akar juga dilayani, sama dengan web app GAS.
  if (/\/api\/?$/.test(url.pathname) || (url.pathname === '/' && request.method === 'POST')) {
    if (request.method !== 'POST') return new Response('Hanya POST', { status: 405, headers: { ...CORS, 'Content-Type': 'text/plain; charset=utf-8' } });
    return tanganiApi(request, env, url, ctx);
  }
  if (url.pathname === '/api/uji-pemicu' && request.method === 'POST') return tanganiUjiPemicu(request, env, ctx);
  if (url.pathname === '/gas-tiruan' && (PROFIL_RUMAH[env.RUMAH] || {}).latihan) return gasTiruanLatihan(request, env);
  if (url.pathname === '/web/run') return tanganiRun(request, env, url, ctx);
  if (url.pathname === '/web' || url.pathname === '/web/') return tanganiWeb(request, env, url, ctx);
  // File PWA rumah ([assets] Worker rumah). Akar folder → index.html, disajikan langsung tanpa redirect.
  if (url.pathname.endsWith('/')) return env.ASSETS.fetch(new Request(new URL(url.pathname + 'index.html', url), request));
  return env.ASSETS.fetch(request);
}

function profil(env) {
  const p = PROFIL_RUMAH[env.RUMAH];
  if (!p || !p.gas) throw new Error(`profil rumah ${env.RUMAH} tanpa bagian gas di config/rumah.json`);
  // Ruang uji (docs/SAKLAR.md): Worker uji memakai SKEMA_AWALAN = "uji_", jadi membaca dan menulis uji_<skema> di
  // Gedung 1. Objek profil bersama tidak diubah; salinan dangkal per panggilan. Tanpa SKEMA_AWALAN: skema asli.
  return env.SKEMA_AWALAN ? { ...p, skema: String(env.SKEMA_AWALAN) + p.skema } : p;
}

const tanpaGas = (env) => !env.GAS_URL || String(env.GAS_URL).trim() === '';
// Tulis hanya bila Supabase memang sumber datanya. ?uji=supabase sengaja tidak berlaku untuk tulis: tulisan ke
// cermin yang masih disinkron dari spreadsheet akan tertimpa, dan kedua sumber berselisih.
const bolehTulis = (saklar, env) => saklar === 'supabase' || tanpaGas(env);

// Posisi peralihan (docs/SAKLAR.md): saat `menutup` (gas → supabase) dan `membuka` (supabase → gas) TIDAK ADA
// penulis. Bacaan tetap dilayani dari cermin; kiriman PWA dijawab dengan protokol yang membuat PWA MENYIMPAN
// kiriman di HP dan mengirim ulang otomatis. Jangan galat biasa: galat biasa membuang kiriman di HP pemiliknya
// (479 approval KMB hilang pada malam 16 Sep 2026; lihat Maintenance.js GAS SUM/KMB V2).
//   gas.peralihan = "maintenance"  → teks "MAINTENANCE|<sampai ISO>|<pesan>" (PWA SUM, KMB V2)
//   gas.peralihan = "retry_later"  → JSON { success:false, retry_later:true } (PWA KMB Projek, BUPR, KMB V2)
const POSISI_PERALIHAN = new Set(['menutup', 'membuka']);
const MENIT_PERALIHAN = 15;
const PESAN_PERALIHAN_WEB = 'Sistem sedang pindah jalur. Tidak ada yang tersimpan; coba lagi beberapa menit lagi.';

function jawabPeralihanApi(env, p) {
  const sampai = new Date(Date.now() + MENIT_PERALIHAN * 60000);
  if (p.gas.peralihan === 'maintenance') {
    const jam = sampai.toLocaleTimeString('id-ID', { timeZone: p.zona_waktu || 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false });
    const isi = `MAINTENANCE|${sampai.toISOString()}|Sistem sedang pindah jalur sampai sekitar pukul ${jam}. `
      + 'Kiriman Anda tersimpan dan akan terkirim otomatis setelah selesai.';
    return new Response(isi, {
      status: 200,
      headers: { ...CORS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Abadi-Rumah': env.RUMAH, 'X-Abadi-Jalur': 'peralihan' },
    });
  }
  return jawab({ success: false, retry_later: true, error: 'Sistem sedang pindah jalur — operasi ini tetap di antrean dan akan dikirim ulang otomatis.' },
    'peralihan', env);
}

function halamanPeralihan(env) {
  return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MAR</title>`
    + `<p style="font:16px system-ui;margin:2em">${PESAN_PERALIHAN_WEB}</p>`, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '120', 'X-Abadi-Rumah': env.RUMAH, 'X-Abadi-Jalur': 'peralihan' },
  });
}

// ── GAS tiruan rumah latihan (uji kering di produksi, keputusan Gabriel 15 Nov) ─────
// "GAS" rumah latihan (workers/bersama/profil-rumah.js) adalah titik ini: meniru jawaban tambalan tutup GAS
// (tools/kembar/tambal-tutup-gas.mjs pesanTutupGas_) menurut saklar rumah latihan di pintu. Selama `gas` menjawab
// seperti GAS untuk token yang tidak sah; posisi lain → "sudah pindah ke abadiops", yang ditunggu langkah cek_gas
// prosedur Mulai. Tidak ada kiriman yang diproses: data GAS rumah latihan = salinan spreadsheet, yang hanya ditulis
// lewat sinkron/cermin balik. Hanya aktif bila profil rumah Worker ini `latihan`.
export const PESAN_TUTUP_GAS = 'Sistem MAR rumah ini sudah pindah ke abadiops. Buka https://abadiops.com dan masuk dengan token Anda.';
// Push hanya dicatat (tidak dikirim) di ruang uji (SKEMA_AWALAN) dan di rumah latihan: keduanya memakai salinan
// PushSubs yang berisi langganan HP mekanik sungguhan.
export const pushHanyaDicatat = (env) => Boolean(env.SKEMA_AWALAN) || Boolean((PROFIL_RUMAH[env.RUMAH] || {}).latihan);

async function gasTiruanLatihan(request, env) {
  const tertutup = (await bacaStatusSaklar(env)) !== 'gas';
  const headers = { ...CORS, 'Cache-Control': 'no-store', 'X-Abadi-Rumah': env.RUMAH, 'X-Abadi-Jalur': 'gas-tiruan-latihan' };
  if (request.method === 'GET') {
    const isi = tertutup ? PESAN_TUTUP_GAS : 'GAS tiruan rumah latihan (uji kering prosedur migrasi). Tidak melayani pengguna.';
    return new Response(`<!doctype html><meta charset="utf-8"><title>MAR latihan</title><p style="font:16px system-ui;margin:2em">${isi}</p>`,
      { status: 200, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
  }
  const isi = tertutup ? { success: false, error: PESAN_TUTUP_GAS } : { success: false, error: 'Token tidak dikenal / nonaktif' };
  return new Response(JSON.stringify(isi), { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } });
}

// ── Pemicu terjadwal (cron Worker) ──────────────────────────────────────────
// Setelah migrasi, pemicu terjadwal GAS ikut tertutup (tools/kembar/tambal-tutup-gas.mjs). Worker menjalankan fungsi
// GAS yang SAMA (config/rumah.json gas.pemicu; jam dalam zona skrip, seperti atHour GAS) lewat cron, hanya bila saklar
// rumah ini `supabase`. Sebelum migrasi pemicu GAS yang berjalan, jadi tidak pernah dobel. Penjaga GAS menerima
// e.triggerUid yang cocok dengan pemicu terpasang tiruan. Cron: [triggers] di wrangler.toml rumah (staging kosong;
// di ruang uji dijalankan lewat POST /api/uji-pemicu).
const SELISIH_ZONA = { 'Asia/Jakarta': 7, 'Asia/Makassar': 8, 'Asia/Jayapura': 9, 'Etc/UTC': 0, UTC: 0 };
const MENIT_PEMICU = 7;

export function cronPemicu(jam, zona) {
  const s = SELISIH_ZONA[zona];
  if (s === undefined) throw new Error(`zona skrip ${zona} belum dikenal untuk pemicu`);
  return `${MENIT_PEMICU} ${(((Number(jam) - s) % 24) + 24) % 24} * * *`;
}

async function jalankanPemicu(env, fn) {
  const p = profil(env);
  const uid = `worker-${env.RUMAH}-${fn}`;
  return jalankanDanSimpan(env, p, new URL('https://pemicu.internal/'), `pemicu:${fn}`, { jarang: sheetJarang(p, ''), pemicu: [{ uid, fungsi: fn }] }, (G) => {
    const f = G.fungsiPemicu && G.fungsiPemicu[fn];
    if (typeof f !== 'function') throw new Error(`fungsi pemicu ${fn} tidak ada di bundel GAS`);
    return hasilRun(f({ triggerUid: uid, authMode: 'FULL' }));
  });
}

async function terjadwal(event, env, ctx) {
  const p = profil(env);
  const daftar = (p.gas.pemicu || []).filter((x) => cronPemicu(x.jam, INFO_GAS.zonaSkrip) === event.cron);
  if (!daftar.length) return;
  const saklar = await bacaStatusSaklar(env);
  if (saklar !== 'supabase') {
    console.log(JSON.stringify({ pemicu: event.cron, rumah: env.RUMAH, dilewati: `saklar ${saklar}: pemicu GAS yang berjalan` }));
    return;
  }
  for (const x of daftar) {
    const h = await jalankanPemicu(env, x.fungsi);
    console.log(JSON.stringify({ pemicu: x.fungsi, rumah: env.RUMAH, ok: h.ok, tulis: h.ringkas || '-', alasan: h.alasan || null, galat: (h.nilai && h.nilai.galat) || null }));
    if (h.ok) kirimPushSesudah(env, p, new URL('https://pemicu.internal/'), h.keluar, ctx);
  }
}

// Ruang uji saja (Worker uji: tanpa GAS dan ber-SKEMA_AWALAN): jalankan satu fungsi pemicu sekarang, untuk uji kembar.
async function tanganiUjiPemicu(request, env, ctx) {
  if (!tanpaGas(env) || !env.SKEMA_AWALAN) return new Response('Tidak ditemukan', { status: 404 });
  let isi = {};
  try { isi = JSON.parse(await request.text()); } catch (_) {}
  const fn = String(isi.fungsi || '');
  if (!(profil(env).gas.pemicu || []).some((x) => x.fungsi === fn)) return jawab({ ok: false, error: `bukan fungsi pemicu rumah ini: ${fn}` }, 'uji-pemicu', env);
  const h = await jalankanPemicu(env, fn);
  if (h.ok) kirimPushSesudah(env, profil(env), new URL('https://pemicu.internal/'), h.keluar, ctx);
  return jawab({ ok: h.ok, hasil: h.ok ? h.nilai : null, alasan: h.alasan || null, tulis: h.ringkas || '-', coba: h.coba || 0, push: (h.keluar || []).length }, 'uji-pemicu', env);
}

function jawab(isi, jalur, env, tambahan = {}) {
  return new Response(typeof isi === 'string' ? isi : JSON.stringify(isi), {
    status: 200,
    headers: {
      ...CORS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Abadi-Rumah': env.RUMAH,
      'X-Abadi-Jalur': jalur,
      ...tambahan,
    },
  });
}

// ── API PWA ────────────────────────────────────────────────────────────────
async function jalankanApiLokal(env, url, ctx, teks, isi, aksi, p, saklar) {
  // Peralihan: selain aksi baca (dilayani dari cermin di bawah), semua kiriman ditahan di HP.
  if (POSISI_PERALIHAN.has(saklar) && !p.gas.aksi_worker.includes(aksi)) return jawabPeralihanApi(env, p);
  const diWorker = p.gas.aksi_worker.includes(aksi)
    && (saklar !== 'gas' || tanpaGas(env) || url.searchParams.get('uji') === 'supabase');
  const tulisDiWorker = (p.gas.aksi_tulis_worker || []).includes(aksi) && bolehTulis(saklar, env);

  if (tulisDiWorker) {
    // ── TEMPAT wo_id ──────────────────────────────────────────────────────
    // Bentuk kiriman PWA yang SEBENARNYA dikirim service worker:
    //   { token, action, data: <payload>, op_id }        (pwa/*/sw.js)
    // Jadi wo_id ada di `data.wo_id` — bukan di `wo_id` tingkat atas, dan
    // bukan di `payload.wo_id` (payload sudah jadi `data` sebelum dikirim).
    //
    // SEBELUM perbaikan ini, wo_id selalu kosong untuk approve yang dikirim
    // dari aplikasi HP → `sheet_jarang_wo` tak pernah aktif → approve memuat
    // SELURUH Approvals, MechanicPoints, ScoringSnapshots, dan WorkOrderTeam
    // (SUM ±98 ribu baris, KMB TRA ±193 ribu baris) → memori habis. Tekanan
    // approve borongan pun menumpuk di situ.
    //
    // `isi.wo_id` dan `isi.payload.wo_id` tetap dibaca: bentuk itu dipakai
    // pemanggil lain (uji, alat), dan urutannya tidak boleh mengubah
    // jawaban mana pun.
    const woId = String((isi && (isi.data && isi.data.wo_id) || isi.wo_id || (isi.payload && isi.payload.wo_id)) || '').trim();
    const h = await jalankanDanSimpan(env, p, url, `tulis:${aksi}`, { jarang: sheetJarang(p, String(isi.op_id || ''), `api:${aksi}`, woId) }, (G) => {
      const keluar = G.doPost(buatPermintaanPost(teks));
      return keluar && keluar.getContent ? keluar.getContent() : '';
    });
    const info = { 'X-Abadi-Gas-Versi': String(INFO_GAS.versi), 'X-Abadi-Tulis': h.ringkas || '-', 'X-Abadi-Coba': String(h.coba || 0), 'X-Abadi-Muat': h.muat || '-', 'X-Abadi-Push': String((h.keluar || []).length) };
    if (h.ok) {
      kirimPushSesudah(env, p, url, h.keluar, ctx);
      return jawab(h.nilai, 'gas-worker-tulis', env, info);
    }
    if (h.ramai) return jawab(JAWABAN_RAMAI, 'gas-worker-ramai', env, info);
    return jawab({ success: false, error: `Aksi ${aksi} tidak bisa disimpan ke Supabase: ${h.alasan}` }, 'gas-worker-ditolak', env, info);
  }
  if (diWorker) {
    const h = await jalankanBaca(env, p, url, `api:${aksi}`, (G) => {
      const keluar = G.doPost(buatPermintaanPost(teks));
      return keluar && keluar.getContent ? keluar.getContent() : '';
    }, String((isi && isi.token) || ''));
    const info = { 'X-Abadi-Gas-Versi': String(INFO_GAS.versi), 'X-Abadi-Ms': `cermin=${h.msCermin};gas=${h.msGas}`, 'X-Abadi-Muat': h.muat || '-' };
    if (h.ok) return jawab(h.nilai, 'gas-worker', env, info);
    // Gagal tertutup: jawaban yang mungkin salah tidak pernah dikirim.
    return jawab({ success: false, error: `Aksi ${aksi} tidak bisa dijawab dari Supabase: ${h.alasan}` }, 'gas-worker-ditolak', env, info);
  }
  if (!tanpaGas(env)) return teruskanKeGas(teks, env);
  return jawab({ success: false, error: `Aksi ${aksi || '?'} belum berjalan di Worker, dan lingkungan ini tidak punya GAS.` }, 'tidak-ada', env);
}

async function tanganiApi(request, env, url, ctx) {
  const teks = await request.text();
  let isi = {};
  try { isi = JSON.parse(teks); } catch (_) {}
  const aksi = String(isi.action || '');
  const p = profil(env);
  const saklar = await bacaStatusSaklar(env);
  return prosesApiLintasSite(
    request,
    env,
    isi,
    () => jalankanApiLokal(env, url, ctx, teks, isi, aksi, p, saklar),
    CORS,
    jawab
  );
}

// ── MAR Web ────────────────────────────────────────────────────────────────
// Halaman web GAS asli: doGet beserta templatenya. Disajikan di sini hanya bila Supabase sumber datanya
// (halaman web juga menulis, misalnya kolom yang ditambahkan doGet); selain itu diarahkan ke web app GAS.
async function tanganiWeb(request, env, url, ctx) {
  if (request.method !== 'GET') return new Response('Hanya GET', { status: 405 });
  const p = profil(env);
  const saklar = await bacaStatusSaklar(env);
  if (POSISI_PERALIHAN.has(saklar)) return halamanPeralihan(env);
  if (!bolehTulis(saklar, env)) return Response.redirect(String(env.GAS_URL) + url.search, 302);

  // Ambil token dari URL atau Cookie abadiops_token
  const cookieHeader = request.headers.get('Cookie') || '';
  const cm = /(?:^|;\s*)abadiops_token=([^;]+)/.exec(cookieHeader);
  const cookieToken = cm ? decodeURIComponent(cm[1]) : '';
  const paramToken = url.searchParams.get('token');
  const tokenAktif = paramToken || cookieToken;

  let querySearch = url.search;
  if (!paramToken && cookieToken) {
    const sp = new URLSearchParams(url.search);
    sp.set('token', cookieToken);
    querySearch = '?' + sp.toString();
  }

  const labelSite = p.label_site || p.nama || env.RUMAH;
  const pageReq = String(url.searchParams.get('page') || '').trim().toLowerCase();
  const siteReq = String(url.searchParams.get('site') || '').trim().toLowerCase();
  const skipLintas = !env.PINTU || typeof env.PINTU.fetch !== 'function'
    || request.headers.get('X-Tanpa-Lintas') === '1'
    || !tokenAktif;

  const sitesLintas = skipLintas ? null : await ambilAksesLintas(env, tokenAktif);
  const multiSite = Array.isArray(sitesLintas) && sitesLintas.length > 1;

  // Jika user lintas-site memilih site lain pada halaman selain approvals (mis. create, reports, dashboard, dll.)
  if (multiSite && siteReq && siteReq !== env.RUMAH && pageReq !== 'approvals') {
    const tujuanSah = sitesLintas.some((s) => s.kode === siteReq);
    if (tujuanSah) {
      const spLain = new URLSearchParams(querySearch);
      spLain.delete('site');
      spLain.delete('token');
      const rRemote = await panggilRumahLain(env, tokenAktif, siteReq, 'web_get', { query: Object.fromEntries(spLain.entries()) });
      if (rRemote.ok) {
        let htmlRemote = await rRemote.text();
        htmlRemote = htmlRemote.split('https://rumah.internal').join(url.origin);
        htmlRemote = sisipkanPemilihSiteWeb(htmlRemote, { sites: sitesLintas, activeSite: siteReq, page: pageReq || 'dashboard', token: tokenAktif });
        return new Response(htmlRemote, {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'Referrer-Policy': 'no-referrer',
            'X-Abadi-Rumah': siteReq,
            'X-Abadi-Jalur': 'lintas-site-web',
            'Set-Cookie': `abadiops_token=${encodeURIComponent(tokenAktif)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`,
          },
        });
      }
    }
  }

  const h = await jalankanDanSimpan(env, p, url, `web:${pageReq}`, { jarang: sheetJarang(p, '') }, (G) => {
    const k = G.doGet(buatPermintaanGet(querySearch));
    if (!k || typeof k.getContent !== 'function') throw new Error('doGet tidak mengembalikan halaman');
    return { isi: k.getContent(), judul: k.getTitle(), meta: k.getMetaTags(), favicon: k.getFaviconUrl() };
  });
  if (!h.ok) {
    const pesan = h.ramai ? 'Sistem sedang ramai. Muat ulang halaman sebentar lagi.' : `Halaman tidak bisa dibuka: ${h.alasan}`;
    return new Response(`<!doctype html><meta charset="utf-8"><title>MAR</title><p>${pesan.replace(/</g, '&lt;')}</p>`,
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
  kirimPushSesudah(env, p, url, h.keluar, ctx);
  const v = h.nilai.galat ? null : h.nilai.nilai;
  if (!v) {
    return new Response(`<!doctype html><meta charset="utf-8"><title>MAR</title><p>${String(h.nilai.galat).replace(/</g, '&lt;')}</p>`,
      { status: 500, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
  const judulLengkap = v.judul ? `${v.judul} · ${labelSite}` : `MAR · ${labelSite}`;
  let html = sisipkanKeHtml(v.isi, {
    judul: judulLengkap,
    meta: v.meta,
    favicon: v.favicon,
    skrip: skripGoogleScript(`${url.origin}/web/run`, labelSite, { activeSite: multiSite ? env.RUMAH : '' }),
    labelSite,
  });
  const gasUrlRumah = String(env.GAS_URL || p.gas_url || '').trim();
  if (gasUrlRumah) html = html.split(gasUrlRumah).join(`${url.origin}/web`);
  const valid = v.isi && v.isi.indexOf('Masuk dengan Token') === -1;

  if (multiSite && valid) {
    const adalahApproval = pageReq === 'approvals'
      || (!pageReq && (html.includes('id="pendingGrid"') || html.includes('class="sub-nav"')));
    if (adalahApproval) {
      const currentView = String(url.searchParams.get('view') || 'pending').toLowerCase();
      const spRemote = new URLSearchParams(querySearch);
      spRemote.set('page', 'approvals');
      spRemote.delete('site');
      spRemote.delete('token');
      const queryObj = Object.fromEntries(spRemote.entries());
      const siteUtama = sitesLintas.find((s) => s.kode === env.RUMAH) || { kode: env.RUMAH, label: labelSite };
      const remoteEntries = await Promise.all(
        sitesLintas.filter((s) => s.kode !== env.RUMAH).map(async (s) => {
          try {
            const rr = await panggilRumahLain(env, tokenAktif, s.kode, 'web_get', { query: queryObj });
            if (!rr.ok) return null;
            let rh = await rr.text();
            rh = rh.split('https://rumah.internal').join(url.origin);
            return { kode: s.kode, label: s.label || s.nama || s.kode, html: rh };
          } catch (_) {
            return null;
          }
        })
      );
      html = gabungHtmlApproval(html, { kode: siteUtama.kode, label: siteUtama.label || labelSite }, remoteEntries.filter(Boolean), sitesLintas, currentView);
    } else {
      html = sisipkanPemilihSiteWeb(html, { sites: sitesLintas, activeSite: env.RUMAH, page: pageReq || 'dashboard', token: tokenAktif });
    }
  }

  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    // Halaman memuat token pengguna: jangan disimpan cache, jangan bocor lewat Referer.
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Abadi-Rumah': env.RUMAH,
    'X-Abadi-Gas-Versi': String(INFO_GAS.versi),
    'X-Abadi-Tulis': h.ringkas || '-',
  };
  if (valid && tokenAktif) {
    headers['Set-Cookie'] = `abadiops_token=${encodeURIComponent(tokenAktif)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`;
  } else if (!valid && paramToken) {
    headers['Set-Cookie'] = 'abadiops_token=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax';
  }
  return new Response(html, {
    status: 200,
    headers,
  });
}

// google.script.run.<fn>(...args). Hanya fungsi yang disebut halaman web (INFO.fungsiWeb); di GAS semua fungsi
// publik bisa dipanggil, termasuk alat perawatan, dan Worker tidak meniru celah itu. Identitas tetap dari token
// yang dibawa argumen (fungsi GAS memeriksanya sendiri, misalnya applyTokenString(data.token)).
function tokenDariPermintaanRun(request, args) {
  for (const a of args) {
    if (a && typeof a === 'object' && !Array.isArray(a) && typeof a.token === 'string' && a.token.trim()) {
      return a.token.trim();
    }
  }
  const cookieHeader = request.headers.get('Cookie') || '';
  const cm = /(?:^|;\s*)abadiops_token=([^;]+)/.exec(cookieHeader);
  if (cm) return decodeURIComponent(cm[1]);
  for (let i = args.length - 1; i >= 0; i--) {
    if (typeof args[i] === 'string' && args[i].trim().length >= 8) return args[i].trim();
  }
  return '';
}

async function tanganiRun(request, env, url, ctx) {
  if (request.method !== 'POST') return new Response('Hanya POST', { status: 405 });
  const p = profil(env);
  const saklar = await bacaStatusSaklar(env);
  let isi = {};
  try { isi = JSON.parse(await request.text()); } catch (_) {}
  const fn = String(isi.fn || '');
  const args = Array.isArray(isi.args) ? isi.args : [];
  const siteReq = String(isi.site || '').trim().toLowerCase();
  const kirim = (o, tulis) => jawab(o, 'gas-worker-web', env, { 'X-Abadi-Tulis': tulis || '-' });
  if (!INFO_GAS.fungsiWeb.includes(fn)) return kirim({ ok: false, error: `Script function not found: ${fn}` });

  if (env.PINTU && typeof env.PINTU.fetch === 'function'
      && request.headers.get('X-Tanpa-Lintas') !== '1'
      && siteReq && siteReq !== env.RUMAH) {
    const tokenAsal = tokenDariPermintaanRun(request, args);
    if (!tokenAsal) return kirim({ ok: false, error: 'Token sesi lintas-site tidak ditemukan.' });
    const rRemote = await panggilRumahLain(env, tokenAsal, siteReq, 'web_run', { fn, args });
    return new Response(await rRemote.text(), {
      status: rRemote.status,
      headers: {
        ...CORS,
        'Content-Type': rRemote.headers.get('Content-Type') || 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Abadi-Rumah': siteReq,
        'X-Abadi-Jalur': 'lintas-site-web',
      },
    });
  }

  if (POSISI_PERALIHAN.has(saklar)) return kirim({ ok: false, error: PESAN_PERALIHAN_WEB });
  if (!bolehTulis(saklar, env)) return kirim({ ok: false, error: 'MAR Web rumah ini masih dilayani GAS.' });
  const arg0 = args[0];
  const woId = (arg0 && typeof arg0 === 'object' && arg0.wo_id) ? String(arg0.wo_id).trim() : '';
  const h = await jalankanDanSimpan(env, p, url, `run:${fn}`, { jarang: sheetJarang(p, '', `run:${fn}`, woId) }, (G) => {
    const f = G.fungsiWeb[fn];
    if (typeof f !== 'function') throw new Error(`Script function not found: ${fn}`);
    return hasilRun(f.apply(null, args));
  });
  if (!h.ok) return kirim({ ok: false, error: h.ramai ? 'Sistem sedang ramai, coba lagi sebentar.' : h.alasan }, h.ringkas);
  // Tulisan sebelum galat GAS tetap tersimpan (seperti GAS), jadi push yang diminta sebelumnya juga dikirim.
  kirimPushSesudah(env, p, url, h.keluar, ctx);
  if (h.nilai.galat) return kirim({ ok: false, error: h.nilai.galat }, h.ringkas);
  return kirim({ ok: true, hasil: h.nilai.nilai === undefined ? null : h.nilai.nilai }, h.ringkas);
}

// ── Menjalankan GAS ────────────────────────────────────────────────────────
// Sheet jarang untuk pekerjaan yang menulis (gas.sheet_jarang_tulis): "<sheet>": "<kolom>" memuat baris yang kolomnya
// sama dengan op_id kiriman ini (ProcessedOps); "<sheet>": { kolom, nilai } memuat baris dengan nilai tetap itu,
// misalnya nilai yang tidak pernah ada untuk AuditLogs: hanya jumlah barisnya yang dimuat, cukup untuk menambah baris.
function sheetJarang(p, opId, kunciAksi = '', woId = '') {
  const hasil = Object.fromEntries(Object.entries(p.gas.sheet_jarang_tulis || {})
    .map(([sheet, k]) => [sheet, typeof k === 'string' ? { kolom: k, nilai: opId } : { kolom: k.kolom, nilai: k.nilai }]));
  const jw = p.gas.sheet_jarang_wo;
  if (woId && jw && Array.isArray(jw.aksi) && jw.aksi.includes(kunciAksi) && jw.sheet) {
    for (const [sheet, kolom] of Object.entries(jw.sheet)) {
      hasil[sheet] = { kolom, nilai: woId };
    }
  }
  return hasil;
}

function siapkanGas(cermin, url, pemicu, env) {
  const D = dataDariCermin(cermin, INFO_GAS.zonaSkrip);
  D.html = HTML_GAS;
  D.urlWeb = `${url.origin}/web`;
  // Pemicu terpasang tiruan ([{ uid, fungsi }]): penjaga GAS menerima e.triggerUid yang cocok (ScriptApp.getProjectTriggers).
  if (pemicu && pemicu.length) D.pemicu = pemicu;
  D.properti = propertiGas(env);
  const L = buatLayanan(D, buatHost());
  return { L, G: gasKamar(L) };
}

// ── Memuat sheet sesuai kebutuhan ──────────────────────────────────────────
// Worker tidak memuat seluruh cermin (KMB V2 ±18 MB, SUM ±20 MB per permintaan: CPU Worker dan egress Supabase,
// BUG-DICATAT #40). Untuk setiap jenis pekerjaan (kunci: aksi API, halaman web, fungsi google.script.run) disimpan
// daftar sheet yang ternyata dibaca kode GAS, mulai dari gas.sheet_dasar. Sheet lain dikirim sebagai "tidak_dimuat":
// tetap dikenal kode GAS, tetapi membacanya tercatat (CATAT.baca_dilewati) dan hasilnya dibuang. Sheet itu lalu
// ditambahkan ke daftar dan pekerjaan diulang, sebelum apa pun disimpan. Hasil akhirnya selalu sama dengan memuat
// seluruh cermin; sesudah pekerjaan pertama di sebuah isolate, biasanya cukup sekali baca.
// Sheet jarang (gas.sheet_jarang_tulis) yang ternyata dibaca di luar baris yang dimuat (CATAT.tidak_aman) dipelajari
// juga: untuk kunci itu dimuat utuh.
const ULANG_MUAT = 10;
const PERLU = new Map();   // kunci → Set sheet yang dimuat utuh
const PENUH = new Map();   // kunci → Set sheet jarang yang harus dimuat utuh
const SHEET_CACHE = new Map(); // `${skema}:${sheet}` → { sinkron_at, sheetObj }
let DAFTAR_SHEET = { skema: '', daftar: null, dukungVersi: false, sampai: 0 };

// Nama semua sheet cermin rumah ini (dari cermin_baca semua_sheet), disimpan 5 menit per isolate bila
// cermin_baca belum mengembalikan versi_sheet. Jika versi_sheet tersedia, dipanggil sekali per permintaan
// (atau saat konflik tulis) agar cache sheet selalu 100% sinkron dengan sinkron_at di cermin_header.
async function infoCermin(env, skema, { segar = false } = {}) {
  const t = Date.now();
  if (!segar && DAFTAR_SHEET.skema === skema && !DAFTAR_SHEET.dukungVersi && DAFTAR_SHEET.sampai > t) {
    return { semua: DAFTAR_SHEET.daftar, versiSheet: null, meta: null };
  }
  const c = await bacaCermin(env, skema, { hanya: [] });
  const semua = Array.isArray(c.semua_sheet) ? c.semua_sheet : null;
  const versiSheet = (c && c.versi_sheet && typeof c.versi_sheet === 'object' && !Array.isArray(c.versi_sheet)) ? c.versi_sheet : null;
  DAFTAR_SHEET = { skema, daftar: semua, dukungVersi: Boolean(versiSheet), sampai: t + 5 * 60 * 1000 };
  return { semua, versiSheet, meta: c.meta || null };
}

function himpunan(peta, kunci, awal = []) {
  if (!peta.has(kunci)) peta.set(kunci, new Set(awal));
  return peta.get(kunci);
}

// Sheet yang namanya disebut pesan CATAT.tidak_aman ("<sheet>.<cara> mengenai…", "<sheet> dibaca di…").
function sheetTidakAman(pesan) {
  return [...new Set(pesan.map((m) => String(m).split(/[ .]/)[0]).filter(Boolean))];
}

async function bacaCerminRpcKhusus(env, namaRpc, { semua = null, tidakDimuat = [], p_token = null } = {}) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum diisi');
  const p_hanya = Array.isArray(semua) ? semua.filter((n) => !tidakDimuat.includes(n)) : null;
  // p_token hanya dikirim ke RPC yang memang menerima parameternya
  // (config/rumah.json rpc_baca_per_aksi: { rpc, token: true }). RPC yang
  // tidak punya parameter itu akan menolak body's field tak dikenal, jadi
  // bentuk rpc_baca_per_aksi menentukan apa yang boleh dikirim.
  const body = { p_hanya };
  if (p_token) body.p_token = p_token;
  let r;
  try {
    r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${namaRpc}`, {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  } catch (_) {
    return null;
  }
  if (!r || !r.ok) return null;
  const j = await r.json();
  const sheets = { ...(j?.sheets || {}) };
  for (const t of tidakDimuat) if (!(t in sheets)) sheets[t] = { tidak_dimuat: true };
  return { meta: j?.meta || {}, semua_sheet: j?.semua_sheet || semua || [], sheets };
}

// Satu putaran: muat cermin sesuai daftar, siapkan GAS, jalankan kerja. Kembalikan { L, cermin, nilai } atau
// { belajar: true } bila sheet baru harus dimuat dulu.
async function putaran(env, p, url, kunci, { jarang = {}, tanpaMuat = [], pemicu = null, info = null, token = '' }, kerja) {
  const { semua, versiSheet, meta } = info || await infoCermin(env, p.skema);
  const perAksi = (p.gas.sheet_per_aksi && Array.isArray(p.gas.sheet_per_aksi[kunci])) ? p.gas.sheet_per_aksi[kunci] : [];
  const perlu = himpunan(PERLU, kunci, [...(p.gas.sheet_dasar || []), ...perAksi]);
  const penuh = himpunan(PENUH, kunci);
  const jarangKini = Object.fromEntries(Object.entries(jarang).filter(([s]) => !penuh.has(s)));
  const tidakDimuat = semua
    ? semua.filter((n) => tanpaMuat.includes(n) || (!perlu.has(n) && !penuh.has(n) && !(n in jarangKini)))
    : tanpaMuat.slice();
  const t0 = Date.now();
  // rpc_baca_per_aksi: nama RPC ("nama") atau { rpc, token: true } kalau RPC itu
  // juga menerima token (untuk menyaring baris per mekanik).
  const aturRpc = (p.gas.rpc_baca_per_aksi && p.gas.rpc_baca_per_aksi[kunci]) || null;
  const rpcKhusus = aturRpc ? (typeof aturRpc === 'string' ? aturRpc : aturRpc.rpc) : null;
  const rpcMintaToken = Boolean(aturRpc && typeof aturRpc === 'object' && aturRpc.token);
  const tidakDimuatRpc = [...new Set([...tidakDimuat, ...(p.gas.sheet_tidak_dimuat || [])])];
  const cermin = (rpcKhusus && await bacaCerminRpcKhusus(env, rpcKhusus, {
    semua,
    tidakDimuat: tidakDimuatRpc,
    p_token: rpcMintaToken ? token : null,
  }))
    || await bacaCermin(env, p.skema, { tidakDimuat, jarang: jarangKini, semua, versiSheet, meta });
  const t1 = Date.now();
  const { L, G } = siapkanGas(cermin, url, pemicu, env);
  let nilai;
  try { nilai = { nilai: kerja(G, L) }; } catch (e) { nilai = { galat: String((e && e.message) || e) }; }
  const C = L.__CATAT;
  const baru = C.baca_dilewati.filter((n) => !tanpaMuat.includes(n) && !perlu.has(n));
  if (baru.length && semua) { baru.forEach((n) => perlu.add(n)); return { belajar: true }; }
  const jarangTerbaca = sheetTidakAman(C.tidak_aman).filter((n) => n in jarangKini);
  if (jarangTerbaca.length) { jarangTerbaca.forEach((n) => penuh.add(n)); return { belajar: true }; }
  const muat = `sheet=${semua ? semua.length - tidakDimuat.length : 'semua'}`;
  if (semua && !nilai.galat && typeof L.__commitScriptCache === 'function') L.__commitScriptCache();
  return { L, cermin, nilai, C, muat, msCermin: t1 - t0, msGas: Date.now() - t1 };
}

// Aksi baca: tanpa penyimpanan. Gagal tertutup bila GAS membaca sheet yang tidak boleh dimuat
// (gas.sheet_tidak_dimuat) atau menulis.
async function jalankanBaca(env, p, url, kunci, kerja, token = '') {
  let info;
  try {
    info = await infoCermin(env, p.skema);
  } catch (e) {
    return { ok: false, alasan: `cermin tidak terbaca atau GAS gagal disiapkan (${e && e.message})`, msCermin: 0, msGas: 0 };
  }
  for (let ulang = 1; ulang <= ULANG_MUAT; ulang++) {
    let h;
    try {
      h = await putaran(env, p, url, kunci, { tanpaMuat: p.gas.sheet_tidak_dimuat || [], info, token }, kerja);
    } catch (e) {
      return { ok: false, alasan: `cermin tidak terbaca atau GAS gagal disiapkan (${e && e.message})`, msCermin: 0, msGas: 0 };
    }
    if (h.belajar) continue;
    const ms = { msCermin: h.msCermin, msGas: h.msGas, muat: `${h.muat};ulang=${ulang}` };
    if (h.C.baca_dilewati.length) return { ok: false, alasan: `membaca sheet yang tidak dimuat (${h.C.baca_dilewati.join(', ')})`, ...ms };
    if (h.C.tidak_aman.length) return { ok: false, alasan: `memakai baris yang tidak dimuat (${h.C.tidak_aman.join('; ')})`, ...ms };
    if (h.C.tulis.length) return { ok: false, alasan: 'aksi baca ini menulis; tulisan hanya disimpan lewat aksi_tulis_worker', ...ms };
    if (h.nilai.galat !== undefined) return { ok: false, alasan: `galat GAS di Worker (${h.nilai.galat})`, ...ms };
    return { ok: true, nilai: h.nilai.nilai, ...ms };
  }
  return { ok: false, alasan: 'terlalu banyak sheet yang harus dipelajari untuk aksi ini', msCermin: 0, msGas: 0 };
}

// Jalankan kode GAS, lalu simpan tulisannya dalam satu transaksi (public.cermin_tulis). Konkurensi optimistis:
// bila sheet yang ditulis berubah sejak dibaca, baca ulang dan jalankan ulang, paling banyak COBA_TULIS kali.
// Seperti di GAS (Sheets tidak transaksional), tulisan tetap disimpan walaupun fungsi kemudian melempar galat;
// galatnya dikembalikan di nilai.galat. Hasil hanya dikirim bila tulisannya benar-benar tersimpan.
async function jalankanDanSimpan(env, p, url, kunci, { jarang = {}, pemicu = null }, kerja) {
  let info;
  try {
    info = await infoCermin(env, p.skema, { segar: true });
  } catch (e) {
    return { ok: false, alasan: `cermin tidak terbaca atau GAS gagal disiapkan (${e && e.message})`, coba: 1 };
  }
  let konflik = 0;
  for (let ulang = 1; ulang <= ULANG_MUAT + COBA_TULIS; ulang++) {
    let h;
    try {
      h = await putaran(env, p, url, kunci, { jarang, pemicu, info }, kerja);
    } catch (e) {
      return { ok: false, alasan: `cermin tidak terbaca atau GAS gagal disiapkan (${e && e.message})`, coba: ulang };
    }
    if (h.belajar) continue;
    const C = h.C;
    if (C.baca_dilewati.length) return { ok: false, alasan: `membaca sheet yang tidak dimuat (${C.baca_dilewati.join(', ')})`, coba: ulang };
    if (C.tidak_aman.length) return { ok: false, alasan: `memakai baris yang tidak dimuat (${C.tidak_aman.join('; ')})`, coba: ulang };
    const ekspor = h.L.__ekspor();
    // keluar: web push dari putaran INI (yang tersimpan); putaran yang kalah konflik dibuang beserta push-nya.
    if (!Object.keys(ekspor).length) return { ok: true, nilai: perlu(h.nilai), ringkas: 'tanpa-tulisan', coba: ulang, muat: h.muat, keluar: C.keluar || [] };
    let perubahan;
    try {
      perubahan = susunPerubahan(h.cermin, ekspor);
    } catch (e) {
      return { ok: false, alasan: e.message, coba: ulang };
    }
    const ringkas = Object.entries(perubahan).map(([s, x]) => `${s}:${x.tulis.length}`).join(',');
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/cermin_tulis`, {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_skema: p.skema, p_perubahan: perubahan }),
    });
    const hapusCacheSheet = (nama) => {
      SHEET_CACHE.delete(`${p.skema}:${nama}`);
      for (const k of SHEET_CACHE.keys()) if (k.startsWith(`${p.skema}:jarang:${nama}:`)) SHEET_CACHE.delete(k);
    };
    if (r.ok) {
      for (const s of Object.keys(perubahan)) hapusCacheSheet(s);
      return { ok: true, nilai: perlu(h.nilai), ringkas, coba: ulang, muat: h.muat, keluar: C.keluar || [] };
    }
    const galat = await r.text();
    if (!/KONFLIK/.test(galat)) return { ok: false, alasan: `penyimpanan gagal (HTTP ${r.status}: ${galat.slice(0, 160)})`, ringkas, coba: ulang };
    for (const s of Object.keys(perubahan)) hapusCacheSheet(s);
    info = await infoCermin(env, p.skema, { segar: true });
    if (++konflik >= COBA_TULIS) return { ok: false, ramai: true, coba: ulang };
  }
  return { ok: false, alasan: 'terlalu banyak sheet yang harus dipelajari untuk pekerjaan ini', coba: ULANG_MUAT + COBA_TULIS };
}
// Jalur API mengembalikan teks jawaban GAS apa adanya; jalur web mengembalikan {nilai} atau {galat}.
function perlu(n) { return n && Object.prototype.hasOwnProperty.call(n, 'nilai') && typeof n.nilai === 'string' ? n.nilai : n; }

const SHEET_BERAT_CERMIN = new Set(['WorkOrders_Archive', 'AuditLogs', 'Approvals', 'MechanicPoints', 'WorkOrderTeam', 'ScoringSnapshots']);
const CERMIN_RETRYABLE_STATUS = new Set([502, 503, 504, 520]);
const CERMIN_RETRY_DELAY_MS = [120, 300];

async function panggilRpcCermin(env, bodyObj) {
  for (let percobaan = 0; ; percobaan++) {
    let r;
    try {
      r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/cermin_baca`, {
        method: 'POST',
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(bodyObj),
      });
    } catch (e) {
      if (percobaan >= CERMIN_RETRY_DELAY_MS.length) throw e;
      console.warn(JSON.stringify({ event: 'cermin_baca_retry', rumah: env.RUMAH, status: 'network', percobaan: percobaan + 1 }));
      await new Promise((resolve) => setTimeout(resolve, CERMIN_RETRY_DELAY_MS[percobaan]));
      continue;
    }

    if (r.ok) return r.json();

    const detail = (await r.text()).slice(0, 160);
    const cfRay = r.headers.get('cf-ray');
    const error = new Error(`HTTP ${r.status}${cfRay ? ` (cf-ray ${cfRay})` : ''}: ${detail}`);
    if (!CERMIN_RETRYABLE_STATUS.has(r.status) || percobaan >= CERMIN_RETRY_DELAY_MS.length) throw error;

    console.warn(JSON.stringify({
      event: 'cermin_baca_retry',
      rumah: env.RUMAH,
      status: r.status,
      percobaan: percobaan + 1,
      cf_ray: cfRay || null,
    }));
    await new Promise((resolve) => setTimeout(resolve, CERMIN_RETRY_DELAY_MS[percobaan]));
  }
}

async function bacaCerminTerpecah(env, skema, { semua, tidakDimuat = [], jarang = {} }) {
  const jarangKunci = Object.keys(jarang);
  const dimuat = semua.filter((n) => !tidakDimuat.includes(n) && !(n in jarang));
  const berat = dimuat.filter((n) => SHEET_BERAT_CERMIN.has(n));
  const ringan = dimuat.filter((n) => !SHEET_BERAT_CERMIN.has(n));

  const batches = [];
  for (const b of berat) batches.push({ hanya: [b], jarang: {} });
  for (let i = 0; i < ringan.length; i += 8) {
    batches.push({ hanya: ringan.slice(i, i + 8), jarang: {} });
  }
  if (jarangKunci.length) batches.push({ hanya: jarangKunci, jarang });
  if (!batches.length) batches.push({ hanya: [], jarang: {} });

  const hasil = await Promise.all(
    batches.map((b) => panggilRpcCermin(env, { p_skema: skema, p_tidak_dimuat: [], p_jarang: b.jarang, p_hanya: b.hanya }))
  );

  const gabungan = { meta: hasil[0]?.meta || {}, semua_sheet: hasil[0]?.semua_sheet || semua, sheets: {} };
  for (const t of tidakDimuat) gabungan.sheets[t] = { tidak_dimuat: true };
  for (const h of hasil) Object.assign(gabungan.sheets, h?.sheets || {});
  return gabungan;
}

async function bacaCermin(env, skema, { tidakDimuat = [], jarang = {}, hanya, semua = null, versiSheet = null, meta = null } = {}) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum diisi');
  if (!hanya && Array.isArray(semua) && semua.length) {
    const dimuat = semua.filter((n) => !tidakDimuat.includes(n) && !(n in jarang));
    if (versiSheet) {
      const dariCache = {};
      const perluAmbil = [];
      for (const s of dimuat) {
        const c = SHEET_CACHE.get(`${skema}:${s}`);
        if (c && c.sinkron_at && versiSheet[s] && c.sinkron_at === versiSheet[s]) {
          dariCache[s] = c.sheetObj;
        } else {
          perluAmbil.push(s);
        }
      }
      const jarangPerluAmbil = [];
      const jarangKirim = {};
      for (const s of Object.keys(jarang)) {
        const kJarang = `${skema}:jarang:${s}:${JSON.stringify(jarang[s])}`;
        const c = SHEET_CACHE.get(kJarang);
        if (c && c.sinkron_at && versiSheet[s] && c.sinkron_at === versiSheet[s]) {
          dariCache[s] = c.sheetObj;
        } else {
          jarangPerluAmbil.push(s);
          jarangKirim[s] = jarang[s];
        }
      }
      if (!perluAmbil.length && !jarangPerluAmbil.length) {
        const sheets = { ...dariCache };
        for (const t of tidakDimuat) sheets[t] = { tidak_dimuat: true };
        return { meta: meta || {}, semua_sheet: semua, sheets };
      }
      const ambilSet = new Set([...perluAmbil, ...jarangPerluAmbil]);
      const tidakDimuatFakt = semua.filter((n) => !ambilSet.has(n));
      const jumlahBerat = perluAmbil.filter((n) => SHEET_BERAT_CERMIN.has(n)).length;
      let diambil;
      if (jumlahBerat >= 2 || perluAmbil.length >= 8) {
        diambil = await bacaCerminTerpecah(env, skema, { semua, tidakDimuat: tidakDimuatFakt, jarang: jarangKirim });
      } else {
        try {
          diambil = await panggilRpcCermin(env, { p_skema: skema, p_tidak_dimuat: [], p_jarang: jarangKirim, p_hanya: [...perluAmbil, ...jarangPerluAmbil] });
        } catch (e) {
          if (String(e?.message || '').includes('57014')) {
            diambil = await bacaCerminTerpecah(env, skema, { semua, tidakDimuat: tidakDimuatFakt, jarang: jarangKirim });
          } else {
            throw e;
          }
        }
      }
      for (const s of perluAmbil) {
        const obj = diambil?.sheets?.[s];
        if (obj && !obj.tidak_dimuat && obj.sinkron_at) {
          SHEET_CACHE.set(`${skema}:${s}`, { sinkron_at: obj.sinkron_at, sheetObj: obj });
        }
      }
      for (const s of jarangPerluAmbil) {
        const obj = diambil?.sheets?.[s];
        if (obj && !obj.tidak_dimuat && obj.sinkron_at) {
          SHEET_CACHE.set(`${skema}:jarang:${s}:${JSON.stringify(jarang[s])}`, { sinkron_at: obj.sinkron_at, sheetObj: obj });
        }
      }
      const sheets = { ...dariCache, ...(diambil?.sheets || {}) };
      for (const t of tidakDimuat) sheets[t] = { tidak_dimuat: true };
      for (const s of Object.keys(dariCache)) sheets[s] = dariCache[s];
      return { meta: diambil?.meta || meta || {}, semua_sheet: diambil?.semua_sheet || semua, sheets };
    }
    const jumlahBerat = dimuat.filter((n) => SHEET_BERAT_CERMIN.has(n)).length;
    if (jumlahBerat >= 2 || dimuat.length >= 8) {
      return bacaCerminTerpecah(env, skema, { semua, tidakDimuat, jarang });
    }
  }
  try {
    return await panggilRpcCermin(env, { p_skema: skema, p_tidak_dimuat: tidakDimuat, p_jarang: jarang, ...(hanya ? { p_hanya: hanya } : {}) });
  } catch (e) {
    if (!hanya && Array.isArray(semua) && semua.length && String(e?.message || '').includes('57014')) {
      return bacaCerminTerpecah(env, skema, { semua, tidakDimuat, jarang });
    }
    throw e;
  }
}

// Diteruskan apa adanya: status dan jenis isi jawaban GAS tidak diubah. Bila GAS tidak terjangkau, jawabannya
// teks GAS_TIDAK_TERJANGKAU (502, bukan JSON): sw.js PWA gagal membaca JSON-nya, sehingga kiriman tetap di antrean
// dan dikirim ulang otomatis (BUG-DICATAT #20).
// ── Notifikasi push ───────────────────────────────────────────────────────
// Layanan push web tempat endpoint langganan PushSubs berada (Chrome/Android FCM, Firefox, Safari/Apple, Edge/WNS).
// Endpoint lain tidak pernah dikirimi dari produksi.
export const LAYANAN_PUSH = /^https:\/\/([a-z0-9-]+\.)*(fcm\.googleapis\.com|android\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)\//i;

// PEM yang tersimpan di rahasia Worker mungkin satu baris (disalin dari tabel Script Properties): susun ulang
// menjadi PEM baku (baris 64 karakter) seperti yang dibuat setupPushNotif GAS.
export function rapikanPem(x) {
  const s = String(x || '').replace(/\\n/g, '\n').trim();
  const m = s.match(/-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END \1-----/);
  if (!m) return s;
  const isi = m[2].replace(/\s+/g, '');
  return `-----BEGIN ${m[1]}-----\r\n${isi.match(/.{1,64}/g).join('\r\n')}\r\n-----END ${m[1]}-----\r\n`;
}

// Script Properties GAS yang disediakan Worker: kunci VAPID push + cap waktu konfigurasi (jika ada).
function propertiGas(env) {
  const out = {};
  if (env && env.VAPID_PRIVATE_PEM && env.VAPID_PUBLIC_B64URL) {
    out.VAPID_PRIVATE_PEM = rapikanPem(env.VAPID_PRIVATE_PEM);
    out.VAPID_PUBLIC_B64URL = String(env.VAPID_PUBLIC_B64URL).trim();
  }
  if (env && env.KMB_KADALUWARSA_SEJAK) {
    out.KMB_KADALUWARSA_SEJAK = String(env.KMB_KADALUWARSA_SEJAK).trim();
  }
  return out;
}

const asalUrl = (u) => { try { return new URL(u).host; } catch (_) { return '?'; } };

function kirimPushSesudah(env, p, url, keluar, ctx) {
  if (!keluar || !keluar.length) return;
  const kerja = kirimPush(env, p, url, keluar).catch((e) => console.log(JSON.stringify({ rumah: env.RUMAH, push_galat: String((e && e.message) || e) })));
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(kerja);
}

// Kirim web push yang dicatat kode GAS. Jawaban 404/410 = langganan mati: PushSubs is_active → false, seperti
// sendPushToEmails GAS. Endpoint langganan tidak pernah dicatat utuh (hanya host-nya).
export async function kirimPush(env, p, url, keluar, { ambil = fetch, matikan = null } = {}) {
  // Ruang uji dan rumah latihan: PushSubs-nya salinan berisi langganan HP sungguhan → hanya dicatat.
  const uji = pushHanyaDicatat(env);
  const hasil = [];
  const mati = [];
  for (const k of keluar) {
    const keUji = Boolean(env.PUSH_UJI_AWALAN) && k.url.startsWith(String(env.PUSH_UJI_AWALAN));
    if (uji ? !keUji : !LAYANAN_PUSH.test(k.url)) {
      hasil.push({ tujuan: asalUrl(k.url), dilewati: uji ? 'ruang uji: hanya dicatat' : 'bukan layanan push' });
      continue;
    }
    try {
      const r = await ambil(k.url, { method: 'POST', headers: k.headers, body: k.payload || '' });
      hasil.push({ tujuan: asalUrl(k.url), status: r.status });
      if (r.status === 404 || r.status === 410) mati.push(k.url);
    } catch (e) {
      hasil.push({ tujuan: asalUrl(k.url), galat: String((e && e.message) || e).slice(0, 80) });
    }
  }
  let matikanHasil = null;
  if (mati.length) {
    const jalan = matikan || ((daftar) => jalankanDanSimpan(env, p, url, 'push:langganan-mati', {}, (G, L) => matikanLangganan(L, daftar)));
    const h = await jalan(mati);
    matikanHasil = { ok: h.ok, tulis: h.ringkas || '-', alasan: h.alasan || null };
  }
  console.log(JSON.stringify({ rumah: env.RUMAH, push: hasil, langganan_mati: mati.length, matikan: matikanHasil }));
  return { hasil, mati, matikan: matikanHasil };
}

// Sama dengan sendPushToEmails GAS untuk jawaban 404/410: PushSubs kolom 9 (is_active) baris endpoint itu → false.
export function matikanLangganan(L, mati) {
  const sh = L.SpreadsheetApp.getActiveSpreadsheet().getSheetByName('PushSubs');
  if (!sh) return 0;
  const d = sh.getDataRange().getValues();
  let n = 0;
  for (let i = 1; i < d.length; i++) {
    if (mati.includes(String(d[i][3]))) { sh.getRange(i + 1, 9).setValue(false); n++; }
  }
  return n;
}

async function teruskanKeGas(teks, env) {
  // Rumah latihan: "GAS"-nya titik /gas-tiruan di Worker ini sendiri. Cloudflare tidak mengizinkan Worker memanggil
  // domainnya sendiri (522), jadi dijawab langsung, sama seperti bila dipanggil dari luar.
  if ((PROFIL_RUMAH[env.RUMAH] || {}).latihan) {
    return gasTiruanLatihan(new Request('https://latihan.internal/gas-tiruan', { method: 'POST', body: teks }), env);
  }
  const mulai = Date.now();
  let aksi = '';
  try { aksi = String(JSON.parse(teks).action || ''); } catch (_) {}
  try {
    const r = await fetch(env.GAS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: teks,
      redirect: 'follow',
    });
    const isi = await r.text();
    console.log(JSON.stringify({ rumah: env.RUMAH, aksi, status: r.status, ms: Date.now() - mulai, jalur: 'gas' }));
    return new Response(isi, {
      status: r.status,
      headers: {
        ...CORS,
        'Content-Type': r.headers.get('content-type') || 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Abadi-Rumah': env.RUMAH,
        'X-Abadi-Jalur': 'gas',
      },
    });
  } catch (e) {
    console.log(JSON.stringify({ rumah: env.RUMAH, aksi, galat: String((e && e.message) || e), ms: Date.now() - mulai, jalur: 'gas' }));
    return new Response('GAS_TIDAK_TERJANGKAU', {
      status: 502,
      headers: { ...CORS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
}

async function sehat(env) {
  const p = profil(env);
  const saklar = await bacaStatusSaklar(env);
  return new Response(JSON.stringify({
    ok: true,
    rumah: env.RUMAH,
    saklar,
    gas_tersedia: !tanpaGas(env),
    gas_di_worker: {
      versi: INFO_GAS.versi, berkas: INFO_GAS.berkas, sidik: INFO_GAS.sidik.slice(0, 12), aksi: p.gas.aksi_worker,
      aksi_tulis: p.gas.aksi_tulis_worker || [], templat_web: INFO_GAS.templat, fungsi_web: INFO_GAS.fungsiWeb.length,
    },
    supabase_configured: !!(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY),
    // Hanya ada/tidaknya kunci, tidak pernah nilainya.
    push: { kunci_vapid: !!(env.VAPID_PRIVATE_PEM && env.VAPID_PUBLIC_B64URL), kirim: pushHanyaDicatat(env) ? (env.PUSH_UJI_AWALAN ? 'ruang uji: hanya ke penerima uji' : 'ruang uji: hanya dicatat') : 'ke layanan push' },
  }), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}
