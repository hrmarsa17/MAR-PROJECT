import { afterEach, describe, expect, it, vi } from 'vitest';
import { buatLayanan } from '../workers/bersama/gas-layanan.js';
import worker, { bundelKmbProjek } from '../workers/kmb/src/index.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('KMB V2 Web UI: parity KMB Projek + Bulk Approve + fitur KMB V2', () => {
  it('merender Approval.html dengan tema olive (#4F633F), compact list, bulk approve, spanduk kadaluwarsa, dan detail tyre', () => {
    const L = buatLayanan({
      zonaSkrip: 'Asia/Jakarta',
      html: bundelKmbProjek.HTML,
      sheets: {
        ApiTokens: {
          headers: ['token', 'email', 'active', 'created_at', 'mechanic_id'],
          tanggal: [false, false, false, true, false],
          rows: [['tok-uji', 'supt@kmb.test', true, '2026-12-01T00:00:00Z', 'SUPT-01']],
        },
        Config_Mechanics: {
          headers: ['mechanic_id', 'mechanic_name', 'email', 'role', 'section', 'active'],
          tanggal: [false, false, false, false, false, false],
          rows: [
            ['SUPT-01', 'SPT Uji', 'supt@kmb.test', 'superintendent', '', true],
            ['MECH-1', 'Budi', 'budi@kmb.test', 'mechanic', 'tyreman', true],
          ],
        },
      },
    });
    const gas = bundelKmbProjek.gasKamar(L);
    // Set token context sah lewat Router (sama persis dengan jalur produksi)
    gas.doGet({ parameter: { page: 'approvals', token: 'tok-uji' } });

    const t = L.HtmlService.createTemplateFromFile('Approval');
    t.user = {
      email: 'supt@kmb.test',
      mechanic_id: 'SUPT-01',
      mechanic_name: 'SPT Uji',
      role: 'superintendent',
    };
    t.currentView = 'pending';
    t.pendingTotal = 1;
    t.pendingDipotong = false;
    t.batasKartu = 100;
    t.pendingCount = 1;
    t.expiredDilaporkan = 3;
    t.token = 'tok-uji';
    t.baseUrl = 'https://kmbtra.abadiops.com/web';
    t.allMechanics = [{ mechanic_id: 'MECH-1', mechanic_name: 'Budi' }];
    t.activeWos = [];
    t.approvedWos = [];
    t.pendingTransfers = [];
    t.rejectedWos = [];
    t.pendingApprovals = [
      {
        id: 'wo-tyre-1',
        wo_number: 'WO-20261203-001',
        status: 'pending_superintendent',
        created_at_str: '03 Dec 2026 10:00',
        submitted_at_str: '03 Dec 2026 10:45',
        created_by_is_mechanic: false,
        wo_group_id: null,
        putaran: 2,
        alasan_kembali: 'Periksa pressure FR',
        dikembalikan_oleh_nama: 'SPV Uji',
        kembar: [{ wo_number: 'WO-20261203-000', selisih_menit: 10, orang_sama: 1, status: 'approved' }],
        unit: { unit_id: 'DT-01', unit_name: 'HD 785', unit_factor: 1 },
        location: 'field',
        section: 'tyreman',
        component: { component_no: 'TYRE-01', component_name: 'Inspeksi Ban', category: 'Tyre', base_points: 10, target_hours: 1 },
        work_condition: 'normal',
        actual_hours: 0.75,
        effective_target_hours: 1,
        effective_base_points: 10,
        timeliness: { status: 'on_time', label: 'ON TIME', actual_hours: 0.75, target_hours: 1, ratio_percent: 75, factor: 1.2 },
        effective_team: [{ mechanic_id: 'MECH-1', mechanic_name: 'Budi', percentage: 100 }],
        tyre: {
          before: { FR: { pressure: 95, rtd: 30, suhu: 40 } },
          isian: {
            inspeksi: [{ pos: 'FR', pressure_after: 105, rtd_after: 30, suhu_after: 42 }],
            remove_instal: [],
            repair: null,
          },
        },
        safety_incident: false,
        mtbf_redo_status: 'first_time',
        override_summary: [],
        keterangan: 'Ban FR dicek',
      },
    ];

    const html = t.evaluate().getContent();

    // Tema KMB Projek (olive #4F633F, bukan biru #2563EB)
    expect(html).toContain('--primary:#4F633F');
    expect(html).toContain('--tertiary-40:#4F633F');
    expect(html).not.toContain('--primary:#2563EB');

    // UI list ringkas & Bulk Approve dari KMB Projek
    expect(html).toContain('class="wo-list-layout" id="pendingGrid"');
    expect(html).toContain('wo-list-item');
    expect(html).toContain('wo-select-chk');
    expect(html).toContain('Buka Semua Detail');
    expect(html).toContain('Pilih Semua di Halaman Ini');
    expect(html).toContain('id="bulkActionBar"');
    expect(html).toContain('id="bulkApproveModal"');
    expect(html).toContain('id="bulkProgressModal"');
    expect(html).toContain('function startBulkApproveProcess()');
    expect(html).toContain('function openBulkApproveModal()');
    expect(html).toContain('woSuccessBadgePop');
    expect(html).toContain('woSuccessStroke');
    expect(html).not.toContain('Lihat Hasil');
    expect(html).toContain('}, 3000);');

    // Fitur khusus KMB V2 tetap utuh
    expect(html).toContain('id="kdlSpanduk"');
    expect(html).toContain('3 WO kadaluwarsa dilaporkan mekanik');
    expect(html).toContain('Detail Tyre');
    expect(html).toContain('<td class="pos">FR</td>');
    expect(html).toContain("var USER_ROLE = 'superintendent'");
    expect(html).toContain('id="modalOvMundurNote"');
    expect(html).toContain('WO-20261203-001');
  });

  it('melayani GET /web?page=approvals lewat Worker KMB dengan tema olive & bulk approve', async () => {
    const env: any = {
      RUMAH: 'kmbtra',
      GAS_URL: '',
      SUPABASE_URL: 'https://supa.uji',
      SUPABASE_SERVICE_ROLE_KEY: 'svc-uji',
      KMB_KADALUWARSA_SEJAK: '1791649282675',
      PINTU: { fetch: async () => new Response(JSON.stringify({ success: true, switches: { kmbtra: 'supabase' } })) },
      ASSETS: { fetch: async () => new Response('404', { status: 404 }) },
    };

    const sheetsData: Record<string, { headers: string[]; rows: any[][] }> = {
      ApiTokens: {
        headers: ['token', 'email', 'active', 'created_at', 'mechanic_id'],
        rows: [['tok-supt', 'supt@kmb.test', true, '2026-12-01T00:00:00Z', 'SUPT-01']],
      },
      Config_Mechanics: {
        headers: ['mechanic_id', 'mechanic_name', 'email', 'role', 'section', 'active'],
        rows: [['SUPT-01', 'Pak Supt', 'supt@kmb.test', 'superintendent', '', true]],
      },
      WorkOrders: { headers: ['id', 'wo_number', 'status'], rows: [] },
      WorkOrderTeam: { headers: ['id', 'wo_id', 'mechanic_id', 'percentage'], rows: [] },
      Approvals: { headers: ['id', 'wo_id', 'stage', 'decision'], rows: [] },
      Overrides: { headers: ['id', 'wo_id'], rows: [] },
      Config_Units: { headers: ['unit_id', 'unit_name', 'unit_factor', 'active'], rows: [] },
      Config_Components: { headers: ['component_no', 'component_name', 'category', 'base_points', 'target_hours'], rows: [] },
      PointLedger: { headers: ['id', 'wo_id'], rows: [] },
      Sessions: { headers: ['id', 'wo_id'], rows: [] },
      Kadaluwarsa_Laporan: { headers: ['id', 'wo_id', 'status'], rows: [] },
    };
    const allSheets = Object.keys(sheetsData);

    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes('/rpc/cermin_tulis')) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (!String(url).includes('/rpc/cermin_baca')) throw new Error('Fetch tak terduga: ' + url);
      const body = JSON.parse(String(init?.body || '{}'));
      const sheets: any = {};
      const reqList = Array.isArray(body.p_hanya)
        ? body.p_hanya
        : allSheets.filter((n) => !(body.p_tidak_dimuat || []).includes(n));
      for (const s of reqList) {
        const d = sheetsData[s] || { headers: ['id'], rows: [] };
        sheets[s] = { headers: d.headers, tanggal: d.headers.map(() => false), rows: d.rows, sinkron_at: '2026-12-03T10:00:00Z' };
      }
      if (!Array.isArray(body.p_hanya)) {
        for (const t of body.p_tidak_dimuat || []) sheets[t] = { tidak_dimuat: true };
      }
      return new Response(JSON.stringify({ meta: {}, semua_sheet: allSheets, sheets }), { status: 200 });
    }));

    const res = await worker.fetch(
      new Request('https://kmbtra.abadiops.com/web?page=approvals&token=tok-supt'),
      env,
      {} as any,
    );
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('--primary:#4F633F');
    expect(html).toContain('WO Approval');
    expect(html).toContain('startBulkApproveProcess');
  });
});
