import { afterEach, describe, expect, it, vi } from 'vitest';
import { buatWorkerRumah } from '../workers/bersama/gas-rumah.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('gas-rumah: pemulihan RPC cermin sementara', () => {
  it('mengulang cermin_baca saat HTTP 520 dan melanjutkan setelah RPC pulih', async () => {
    const calls: any[] = [];
    const allSheets = ['ApiTokens', 'Config_Mechanics'];
    const bundel = {
      gasKamar: () => ({
        doPost: () => ({ getContent: () => JSON.stringify({ success: true }) }),
      }),
      INFO: { versi: 201, zonaSkrip: 'Asia/Makassar', fungsiWeb: [] },
      HTML: {},
    };
    const worker = buatWorkerRumah(bundel);
    const env: any = {
      RUMAH: 'sum',
      SKEMA_AWALAN: 'uji_retry_',
      GAS_URL: '',
      SUPABASE_URL: 'https://supa.uji',
      SUPABASE_SERVICE_ROLE_KEY: 'svc-uji',
      PINTU: { fetch: async () => new Response(JSON.stringify({ success: true, switches: { sum: 'supabase' } })) },
      ASSETS: { fetch: async () => new Response('404', { status: 404 }) },
    };

    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (!String(url).includes('/rpc/cermin_baca')) throw new Error('Fetch tak terduga: ' + url);
      const body = JSON.parse(String(init?.body || '{}'));
      calls.push(body);
      if (calls.length === 1) {
        return new Response('error code: 520', { status: 520, headers: { 'cf-ray': 'uji-ray' } });
      }

      const requested = Array.isArray(body.p_hanya) ? body.p_hanya : allSheets;
      const sheets: any = {};
      for (const sheet of requested) {
        sheets[sheet] = {
          headers: ['id'],
          tanggal: [false],
          rows: [],
          sinkron_at: '2026-12-04T00:00:00Z',
        };
      }
      const versi_sheet = Object.fromEntries(allSheets.map((sheet) => [sheet, '2026-12-04T00:00:00Z']));
      return new Response(JSON.stringify({ meta: {}, semua_sheet: allSheets, versi_sheet, sheets }), { status: 200 });
    }));

    const res = await worker.fetch(new Request('https://sum.abadiops.com/api', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ token: 'token-uji-palsu', action: 'ping', data: {} }),
    }), env, {} as any);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(calls.length).toBeGreaterThanOrEqual(3);
    expect(calls[0].p_hanya).toEqual([]);
    expect(calls[1].p_hanya).toEqual([]);
  });
});
