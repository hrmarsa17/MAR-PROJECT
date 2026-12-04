import { afterEach, describe, expect, it } from 'vitest';
import { daftarLogAktivitasMar, tanganiAdminCermin } from '../workers/pintu/src/admin-cermin.js';

const fetchAsli = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = fetchAsli;
});

describe('MAR activity log', () => {
  it('combines recent app and admin changes without including training houses or IP addresses', async () => {
    const calls: Array<{ url: URL; headers: Headers; body: string }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const headers = new Headers(init?.headers);
      calls.push({ url, headers, body: String(init?.body || '') });

      if (url.pathname.endsWith('/rpc/cermin_log_aktivitas')) {
        return Response.json([{
          baris: 2,
          data: {
            timestamp: '2026-12-04T16:00:00.000Z',
            action: 'create_wo',
            entity_type: 'work_order',
            entity_id: 'WO-TEST',
            user_email: 'mechanic@example.test',
            details: '{"component":"COMP-TEST"}',
          },
        }]);
      }

      return Response.json([{
        waktu: '2026-12-04T17:00:00.000Z',
        sheet: 'Config_Units',
        aksi: 'ubah',
        kunci: 'UNIT-TEST',
        oleh: 'admin-test',
        uang: false,
        sebelum: { unit_name: 'Old' },
        sesudah: { unit_name: 'New' },
        ip: '192.0.2.1',
      }]);
    }) as typeof fetch;

    const result = await daftarLogAktivitasMar({
      SUPABASE_URL: 'https://supabase.example.test',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
      RUMAH: [{ kode: 'sum' }, { kode: 'kmbtra' }, { kode: 'latihan_sum' }],
    }, 'semua');

    expect(result.log).toHaveLength(4);
    expect(result.log.map((entry) => entry.rumah)).not.toContain('latihan_sum');
    expect(result.log[0]).toMatchObject({
      rumah: 'sum',
      sumber: 'Pusat Admin',
      aksi: 'ubah',
      kunci: 'UNIT-TEST',
    });
    expect(result.log[1]).toMatchObject({
      rumah: 'kmbtra',
      sumber: 'Pusat Admin',
      aksi: 'ubah',
    });
    expect(result.log.find((entry) => entry.sumber === 'Aplikasi MAR')).toMatchObject({
      aksi: 'create_wo',
      label: 'WO dibuat',
      detail: { component: 'COMP-TEST' },
    });
    expect(JSON.stringify(result.log)).not.toContain('192.0.2.1');
    const logRpcCalls = calls.filter((call) => call.url.pathname.endsWith('/rpc/cermin_log_aktivitas'));
    expect(logRpcCalls).toHaveLength(2);
    expect(logRpcCalls.map((call) => JSON.parse(call.body).p_skema).sort()).toEqual(['kmb', 'sum']);
    expect(logRpcCalls.every((call) => !call.headers.has('Accept-Profile'))).toBe(true);
    expect(calls.find((call) => call.url.pathname.endsWith('/cermin_admin_log') && call.url.searchParams.get('skema') === 'eq.kmb')?.url.searchParams.get('order')).toBe('waktu.desc');
  });

  it('does not expose training-house logs', async () => {
    await expect(daftarLogAktivitasMar({
      RUMAH: [{ kode: 'latihan_sum' }],
    }, 'latihan_sum')).rejects.toThrow('tidak tersedia untuk log MAR');
  });

  it('requires an authenticated panel session before reading logs', async () => {
    const url = new URL('https://abadiops.example.test/saklar/api/admin/log-mar');
    const response = await tanganiAdminCermin(
      new Request(url, { method: 'POST', body: JSON.stringify({ rumah: 'sum' }) }),
      {},
      url,
      (body: unknown, status = 200) => Response.json(body, { status }),
      async () => ({}),
    );

    expect(response.status).toBe(401);
  });

  it('keeps admin activity visible and reports when application AuditLogs are unavailable', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/rpc/cermin_log_aktivitas')) {
        return new Response('schema is not exposed', { status: 406 });
      }

      return Response.json([{
        waktu: '2026-12-04T17:00:00.000Z',
        sheet: 'Config_Units',
        aksi: 'ubah',
        kunci: 'UNIT-TEST',
        oleh: 'admin-test',
      }]);
    }) as typeof fetch;

    const result = await daftarLogAktivitasMar({
      SUPABASE_URL: 'https://supabase.example.test',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
      RUMAH: [{ kode: 'sum' }],
    }, 'sum');

    expect(result.log).toHaveLength(1);
    expect(result.log[0]).toMatchObject({ sumber: 'Pusat Admin', kunci: 'UNIT-TEST' });
    expect(result.peringatan).toHaveLength(1);
    expect(result.peringatan[0]).toContain('cermin_log_aktivitas: HTTP 406 schema is not exposed');
  });
});
