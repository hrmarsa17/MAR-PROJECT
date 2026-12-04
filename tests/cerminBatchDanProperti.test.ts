import { afterEach, describe, expect, it, vi } from 'vitest';
import { buatWorkerRumah } from '../workers/bersama/gas-rumah.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('gas-rumah: batch cermin_baca anti-timeout & KMB_KADALUWARSA_SEJAK', () => {
  it('meneruskan KMB_KADALUWARSA_SEJAK ke ScriptProperties GAS dan memecah cermin_baca saat ada >= 2 sheet berat', async () => {
    const pHanyaCalls: any[] = [];
    let propsTerlihat: any = null;

    const bundel = {
      gasKamar: (L: any) => ({
        doPost: () => {
          propsTerlihat = L.PropertiesService.getScriptProperties().getProperty('KMB_KADALUWARSA_SEJAK');
          const ss = L.SpreadsheetApp.getActiveSpreadsheet();
          ss.getSheetByName('WorkOrders_Archive').getDataRange().getValues();
          ss.getSheetByName('WorkOrderTeam').getDataRange().getValues();
          return { getContent: () => JSON.stringify({ success: true, result: { sejak: propsTerlihat } }) };
        },
      }),
      INFO: { versi: 301, zonaSkrip: 'Asia/Jakarta', fungsiWeb: [] },
      HTML: {},
    };

    const worker = buatWorkerRumah(bundel);
    const env: any = {
      RUMAH: 'kmbtra',
      GAS_URL: '',
      SUPABASE_URL: 'https://supa.uji',
      SUPABASE_SERVICE_ROLE_KEY: 'svc-uji',
      KMB_KADALUWARSA_SEJAK: '1791649282675',
      PINTU: { fetch: async () => new Response(JSON.stringify({ success: true, switches: { kmbtra: 'supabase' } })) },
      ASSETS: { fetch: async () => new Response('404', { status: 404 }) },
    };

    const allSheets = ['ApiTokens', 'Config_Mechanics', 'WorkOrders_Archive', 'WorkOrderTeam'];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (!String(url).includes('/rpc/cermin_baca')) throw new Error('Fetch tak terduga: ' + url);
      const body = JSON.parse(String(init?.body || '{}'));
      pHanyaCalls.push(body.p_hanya || null);
      const sheets: any = {};
      const requested = Array.isArray(body.p_hanya)
        ? body.p_hanya
        : allSheets.filter((n) => !(body.p_tidak_dimuat || []).includes(n));
      for (const s of requested) {
        sheets[s] = { headers: ['id'], tanggal: [false], rows: [['1']], sinkron_at: '2026-12-03T10:00:00Z' };
      }
      if (!Array.isArray(body.p_hanya)) {
        for (const t of body.p_tidak_dimuat || []) sheets[t] = { tidak_dimuat: true };
      }
      return new Response(JSON.stringify({ meta: {}, semua_sheet: allSheets, sheets }), { status: 200 });
    }));

    const res = await worker.fetch(new Request('https://kmbtra.abadiops.com/api', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ token: 'tok', action: 'pull_monitoring', data: {} }),
    }), env, {} as any);

    const d: any = await res.json();
    expect(d.success).toBe(true);
    expect(d.result.sejak).toBe('1791649282675');
    expect(propsTerlihat).toBe('1791649282675');
    // Pada ulang ke-2 sesudah belajar WorkOrders_Archive + WorkOrderTeam (>= 2 sheet berat),
    // bacaCermin harus memecah WorkOrders_Archive dan WorkOrderTeam ke panggilan p_hanya terpisah.
    expect(pHanyaCalls.some((x) => Array.isArray(x) && x.length === 1 && x[0] === 'WorkOrders_Archive')).toBe(true);
    expect(pHanyaCalls.some((x) => Array.isArray(x) && x.length === 1 && x[0] === 'WorkOrderTeam')).toBe(true);
  });

  it('memakai sheet_per_aksi dan cache berbasis versi_sheet tanpa kehilangan data saat sinkron_at berubah', async () => {
    const calls: Array<{ p_hanya: any }> = [];
    let versiWo = '2026-12-03T10:00:00Z';
    let isiWo = [['WO-1']];

    const bundel = {
      gasKamar: (L: any) => ({
        doPost: () => {
          const ss = L.SpreadsheetApp.getActiveSpreadsheet();
          const woRows = ss.getSheetByName('WorkOrders').getDataRange().getValues();
          const archRows = ss.getSheetByName('WorkOrders_Archive').getDataRange().getValues();
          return { getContent: () => JSON.stringify({ success: true, result: { wo: woRows.length - 1, arch: archRows.length - 1 } }) };
        },
      }),
      INFO: { versi: 301, zonaSkrip: 'Asia/Jakarta', fungsiWeb: [] },
      HTML: {},
    };

    const worker = buatWorkerRumah(bundel);
    const env: any = {
      RUMAH: 'kmbtra',
      SKEMA_AWALAN: 'uji_cache_',
      GAS_URL: '',
      SUPABASE_URL: 'https://supa.uji',
      SUPABASE_SERVICE_ROLE_KEY: 'svc-uji',
      PINTU: { fetch: async () => new Response(JSON.stringify({ success: true, switches: { kmbtra: 'supabase' } })) },
      ASSETS: { fetch: async () => new Response('404', { status: 404 }) },
    };

    const allSheets = ['ApiTokens', 'Config_Mechanics', 'WorkOrders', 'WorkOrders_Archive'];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (!String(url).includes('/rpc/cermin_baca')) throw new Error('Fetch tak terduga: ' + url);
      const body = JSON.parse(String(init?.body || '{}'));
      calls.push({ p_hanya: body.p_hanya || null });
      const versi_sheet: Record<string, string> = {
        ApiTokens: '2026-12-03T09:00:00Z',
        Config_Mechanics: '2026-12-03T09:00:00Z',
        WorkOrders: versiWo,
        WorkOrders_Archive: '2026-12-03T09:00:00Z',
      };
      const sheets: any = {};
      const requested = Array.isArray(body.p_hanya) ? body.p_hanya : allSheets;
      for (const s of requested) {
        sheets[s] = {
          headers: ['id'],
          tanggal: [false],
          rows: s === 'WorkOrders' ? isiWo : [['A-1']],
          sinkron_at: versi_sheet[s],
        };
      }
      return new Response(JSON.stringify({ meta: {}, semua_sheet: allSheets, versi_sheet, sheets }), { status: 200 });
    }));

    const req = () => worker.fetch(new Request('https://kmbtra.abadiops.com/api', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ token: 'tok', action: 'pull_pending', data: {} }),
    }), env, {} as any);

    // Panggilan 1: muat semua sheet yang diperlukan aksi sekali jalan (tanpa loop ulang-belajar).
    const d1: any = await (await req()).json();
    expect(d1.success).toBe(true);
    expect(d1.result).toEqual({ wo: 1, arch: 1 });
    const jumlahCall1 = calls.length;

    // Panggilan 2: versi_sheet sama -> hanya 1 RPC ringan (p_hanya: []), 0 pengambilan sheet penuh.
    const d2: any = await (await req()).json();
    expect(d2.result).toEqual({ wo: 1, arch: 1 });
    expect(calls.slice(jumlahCall1).map((c) => c.p_hanya)).toEqual([[]]);

    // Panggilan 3: hanya WorkOrders berubah -> hanya WorkOrders yang diambil ulang, data baru terbaca penuh.
    versiWo = '2026-12-03T10:05:00Z';
    isiWo = [['WO-1'], ['WO-2']];
    const d3: any = await (await req()).json();
    expect(d3.result).toEqual({ wo: 2, arch: 1 });
    expect(calls.slice(jumlahCall1 + 1).map((c) => c.p_hanya)).toEqual([[], ['WorkOrders']]);
  });
});
