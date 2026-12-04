import { afterEach, describe, expect, it, vi } from 'vitest';
import { gabungHtmlApproval, sisipkanPemilihSiteWeb } from '../workers/bersama/lintas-site-web.js';
import { skripGoogleScript } from '../workers/bersama/gas-web.js';
import { buatWorkerRumah } from '../workers/bersama/gas-rumah.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

const CONTOH_APPROVAL_HTML = (kode: string, woId: string, woNum: string, mechName: string) => `<!doctype html>
<html><head><title>Approvals</title></head><body>
<nav class="navbar"><div class="nav-brand">⚙️ Mechanic Activity Report</div></nav>
<div class="container">
  <div class="sub-nav">
    <a href="?page=approvals&view=pending" class="sub-nav-tab active">✅ WO Approval <span style="margin-left:4px;">1</span></a>
    <a href="?page=approvals&view=active" class="sub-nav-tab">⏳ WO Aktif</a>
  </div>
  <div class="section-header">
    <span class="section-title">✅ Pending Approvals</span>
    <span class="section-count">1</span>
  </div>
  <div class="wo-list-layout" id="pendingGrid">
    <div class="wo-card wo-list-item" data-wo-id="${woId}" id="wo_card_${woId}">
      <div class="wo-list-main-row">
        <div class="wo-col-id">
          <div class="wo-row-badges">
            <span class="status-badge status-pending-superintendent">Level 2</span>
            <span class="badge-mini-purple">👷 Mekanik</span>
          </div>
        </div>
        <button onclick="approveWO('${woId}')">${woNum}</button>
      </div>
    </div>
  </div>
</div>
<script>
var allMechanics = [{"mechanic_id":"M-${kode}","mechanic_name":${JSON.stringify(mechName)}}];
var pendingApprovalsData = [{"id":${JSON.stringify(woId)},"wo_number":${JSON.stringify(woNum)}}];
var BASE_URL = 'https://rumah.internal/web';
</script>
</body></html>`;

describe('MAR Web lintas-site (lintas-site-web.js & gas-web.js)', () => {
  it('gabungHtmlApproval menempatkan badge site sejajar di dalam .wo-row-badges dan menggabung kartu + mekanik kedua site', () => {
    const buprHtml = CONTOH_APPROVAL_HTML('B', 'wo-b-1', 'WO-BUPR-10', 'Wawan');
    const kpHtml = CONTOH_APPROVAL_HTML('KP', 'wo-kp-1', 'WO-KP-20', 'Budi KP');
    const sites = [
      { kode: 'kmbbupr', label: 'BUPR', utama: true },
      { kode: 'kmbprojek', label: 'KMB Projek', utama: false },
    ];

    const hasil = gabungHtmlApproval(
      buprHtml,
      { kode: 'kmbbupr', label: 'BUPR' },
      [{ kode: 'kmbprojek', label: 'KMB Projek', html: kpHtml }],
      sites,
      'pending'
    );

    expect(hasil).toContain('data-wo-id="wo-b-1"');
    expect(hasil).toContain('data-wo-id="wo-kp-1"');
    expect(hasil).toContain('data-site="kmbbupr"');
    expect(hasil).toContain('data-site="kmbprojek"');
    // Badge site harus berada DI DALAM .wo-row-badges sejajar dengan Level 2 dan Mekanik
    expect(hasil).toMatch(/<div class="wo-row-badges">[\s\S]*?👷 Mekanik[\s\S]*?<span class="badge-site badge-site-kmbbupr"[^>]*>📍 BUPR<\/span>[\s\S]*?<\/div>/);
    expect(hasil).toMatch(/<div class="wo-row-badges">[\s\S]*?👷 Mekanik[\s\S]*?<span class="badge-site badge-site-kmbprojek"[^>]*>📍 KMB Projek<\/span>[\s\S]*?<\/div>/);
    expect(hasil).toContain('<span class="section-count">2</span>');
    expect(hasil).toContain('ABADI_WO_SITES');
    expect(hasil).toContain('"wo-kp-1":"kmbprojek"');
    expect(hasil).toContain('ABADI_MECHANICS_BY_SITE');
    expect(hasil).toContain('Budi KP');
    expect(hasil).toContain('abadi-site-filter-bar');
  });

  it('gabungHtmlApproval tetap menampilkan kartu site lain walau site utama sedang kosong (.empty-state-small)', () => {
    const buprKosong = `<!doctype html><html><body>
      <div class="section-header"><span class="section-count">0</span></div>
      <div class="empty-state-small">✅ Tidak ada WO yang menunggu persetujuan.</div>
      <script>var allMechanics = []; var pendingApprovalsData = [];</script>
    </body></html>`;
    const kpHtml = CONTOH_APPROVAL_HTML('KP', 'wo-kp-2', 'WO-KP-99', 'Budi KP');
    const sites = [
      { kode: 'kmbbupr', label: 'BUPR', utama: true },
      { kode: 'kmbprojek', label: 'KMB Projek', utama: false },
    ];

    const hasil = gabungHtmlApproval(buprKosong, { kode: 'kmbbupr', label: 'BUPR' }, [{ kode: 'kmbprojek', label: 'KMB Projek', html: kpHtml }], sites, 'pending');
    expect(hasil).toContain('id="pendingGrid"');
    expect(hasil).toContain('data-wo-id="wo-kp-2"');
    expect(hasil).toContain('<span class="section-count">1</span>');
    expect(hasil).not.toContain('Tidak ada WO yang menunggu persetujuan.');
  });

  it('menyediakan aksi tampilkan semua saat antrean lebih besar daripada kartu yang dimuat', () => {
    const html = CONTOH_APPROVAL_HTML('KP', 'wo-kp-1', 'WO-KP-20', 'Budi KP')
      .replace('<span class="section-count">1</span>', '<span class="section-count">142</span>');
    const hasil = gabungHtmlApproval(
      html,
      { kode: 'kmbprojek', label: 'KMB Projek' },
      [],
      [{ kode: 'kmbprojek', label: 'KMB Projek' }],
      'pending'
    );

    expect(hasil).toContain('Menampilkan <b>1</b> dari <b>142</b> WO');
    expect(hasil).toContain('Tampilkan semua 142 WO');
    expect(hasil).toContain("u.searchParams.set('semua','1')");
  });

  it('skripGoogleScript mendukung pemilihan site via ABADI_WO_SITES dan ABADI_ACTIVE_SITE', () => {
    const s = skripGoogleScript('https://kmbbupr.abadiops.com/web/run', 'BUPR');
    expect(s).toContain('ABADI_WO_SITES');
    expect(s).toContain('ABADI_ACTIVE_SITE');
  });

  it('tanganiWeb dan tanganiRun di gas-rumah.js menggabung approval dan merutekan Reports & /web/run ke kmbprojek', async () => {
    const tokenFrans = 'tok-bupr-frans';
    const tokenBiasa = 'tok-bupr-biasa';
    const kpRunCalls: any[] = [];
    const querySemuaLokal: string[] = [];
    const querySemuaRemote: string[] = [];

    const bundel = {
      gasKamar: () => ({
        doGet: (e: any) => {
          if (e.parameter.semua) querySemuaLokal.push(e.parameter.semua);
          return {
            getContent: () => e.parameter.page === 'reports'
              ? `<html><head></head><body><nav class="navbar"><div class="nav-brand">⚙️ MAR</div></nav><div class="container"><h1>Reports BUPR</h1></div><script>var PAGE_TOKEN = "${e.parameter.token}";</script></body></html>`
              : CONTOH_APPROVAL_HTML('B', 'wo-b-1', 'WO-BUPR-10', 'Wawan'),
            getTitle: () => 'Approvals',
            getMetaTags: () => [],
            getFaviconUrl: () => '',
          };
        },
        fungsiWeb: {
          handleSuperintendentApprove: (arg: any) => ({ success: true, lokal: arg.wo_id }),
        },
      }),
      INFO: { versi: 49, zonaSkrip: 'Asia/Jakarta', fungsiWeb: ['handleSuperintendentApprove', 'generatePayrollReport'] },
      HTML: {},
    };
    const worker = buatWorkerRumah(bundel);

    const env: any = {
      RUMAH: 'kmbbupr',
      GAS_URL: '',
      SUPABASE_URL: 'https://supa.uji',
      SUPABASE_SERVICE_ROLE_KEY: 'svc-uji',
      PINTU: {
        fetch: async (req: Request) => {
          const u = new URL(req.url);
          if (u.pathname === '/api/saklar/status') {
            return new Response(JSON.stringify({ success: true, switches: { kmbbupr: 'supabase' } }));
          }
          const body = JSON.parse(await req.text());
          if (u.pathname === '/internal/lintas-site/akses') {
            if (body.token === tokenFrans) {
              return new Response(JSON.stringify({
                success: true,
                sites: [
                  { kode: 'kmbbupr', nama: 'KMB Projek BUPR', label: 'BUPR', utama: true },
                  { kode: 'kmbprojek', nama: 'KMB Projek', label: 'KMB Projek', utama: false },
                ],
              }));
            }
            return new Response(JSON.stringify({
              success: true,
              sites: [{ kode: 'kmbbupr', nama: 'KMB Projek BUPR', label: 'BUPR', utama: true }],
            }));
          }
          if (u.pathname === '/internal/lintas-site/panggil') {
            if (body.mode === 'web_get') {
              if (body.payload?.query?.semua) querySemuaRemote.push(body.payload.query.semua);
              const p = body.payload?.query?.page;
              if (p === 'reports') {
                return new Response(`<html><head></head><body><nav class="navbar"><div class="nav-brand">⚙️ MAR</div></nav><div class="container"><h1>Reports KMB Projek</h1></div><script>var BASE_URL='https://rumah.internal/web';</script></body></html>`, {
                  headers: { 'Content-Type': 'text/html' },
                });
              }
              return new Response(CONTOH_APPROVAL_HTML('KP', 'wo-kp-1', 'WO-KP-20', 'Budi KP'), {
                headers: { 'Content-Type': 'text/html' },
              });
            }
            if (body.mode === 'web_run') {
              kpRunCalls.push(body);
              return new Response(JSON.stringify({ ok: true, hasil: { success: true, remote: true } }), {
                headers: { 'Content-Type': 'application/json' },
              });
            }
          }
          return new Response('{}', { status: 404 });
        },
      },
      ASSETS: { fetch: async () => new Response('404', { status: 404 }) },
    };

    // Mock Supabase RPC for local putaran/cermin_baca
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).includes('/rpc/cermin_baca')) {
        return new Response(JSON.stringify({ semua_sheet: [], sheets: {} }), { status: 200 });
      }
      throw new Error('Fetch tak terduga: ' + url);
    }));

    // 1. Multi-site user gets merged Approvals page
    const resApp = await worker.fetch(new Request(`https://kmbbupr.abadiops.com/web?page=approvals&token=${tokenFrans}`), env, {} as any);
    expect(resApp.status).toBe(200);
    const htmlApp = await resApp.text();
    expect(htmlApp).toContain('wo-b-1');
    expect(htmlApp).toContain('wo-kp-1');
    expect(htmlApp).toContain('abadi-site-filter-bar');

    const resAll = await worker.fetch(new Request(`https://kmbbupr.abadiops.com/web?page=approvals&semua=1&token=${tokenFrans}`), env, {} as any);
    expect(resAll.status).toBe(200);
    expect(querySemuaLokal).toContain('1');
    expect(querySemuaRemote).toContain('1');

    // 2. Single-site user gets plain Approval page without cross-site UI
    const resSingle = await worker.fetch(new Request(`https://kmbbupr.abadiops.com/web?page=approvals&token=${tokenBiasa}`), env, {} as any);
    expect(resSingle.status).toBe(200);
    const htmlSingle = await resSingle.text();
    expect(htmlSingle).toContain('wo-b-1');
    expect(htmlSingle).not.toContain('wo-kp-1');
    expect(htmlSingle).not.toContain('abadi-site-filter-bar');

    // 3. Multi-site user opens Reports for kmbprojek -> proxied and origin fixed
    const resRep = await worker.fetch(new Request(`https://kmbbupr.abadiops.com/web?page=reports&site=kmbprojek&token=${tokenFrans}`), env, {} as any);
    expect(resRep.status).toBe(200);
    const htmlRep = await resRep.text();
    expect(htmlRep).toContain('Reports KMB Projek');
    expect(htmlRep).toContain('https://kmbbupr.abadiops.com/web');
    expect(htmlRep).not.toContain('https://rumah.internal');
    expect(htmlRep).toContain('abadi-site-switcher');

    // 4. POST /web/run with site: 'kmbprojek' routes to Pintu web_run
    const resRun = await worker.fetch(new Request('https://kmbbupr.abadiops.com/web/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fn: 'generatePayrollReport', args: ['month', 2026, 12, null, null, '', tokenFrans], site: 'kmbprojek' }),
    }), env, {} as any);
    const dRun: any = await resRun.json();
    expect(dRun.ok).toBe(true);
    expect(dRun.hasil.remote).toBe(true);
    expect(kpRunCalls[0].target).toBe('kmbprojek');
  });
});
