import { afterEach, describe, expect, it, vi } from 'vitest';
import { buatWorkerRumah } from '../workers/bersama/gas-rumah.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('API lintas-site pada Worker rumah (gas-rumah.js)', () => {
  const bundel = {
    gasKamar: () => ({ doPost: () => ({ getContent: () => JSON.stringify({ success: true }) }) }),
    INFO: { versi: 49, zonaSkrip: 'Asia/Jakarta', fungsiWeb: [] },
    HTML: {},
  };
  const worker = buatWorkerRumah(bundel);

  function buatEnv() {
    const tokenFrans = 'tok-bupr-frans';
    const tokenBiasa = 'tok-bupr-biasa';
    const panggilanPintu: any[] = [];

    const env: any = {
      RUMAH: 'kmbbupr',
      GAS_URL: 'https://gas-bupr.uji/exec',
      PINTU: {
        fetch: async (req: Request) => {
          const u = new URL(req.url);
          if (u.pathname === '/api/saklar/status') {
            return new Response(JSON.stringify({ success: true, switches: { kmbbupr: 'gas' } }), { status: 200 });
          }
          const body = JSON.parse(await req.text());
          panggilanPintu.push({ path: u.pathname, body });

          if (u.pathname === '/internal/lintas-site/akses') {
            if (body.token === tokenFrans) {
              return new Response(JSON.stringify({
                success: true,
                sites: [
                  { kode: 'kmbbupr', nama: 'KMB Projek BUPR', label: 'BUPR', mechanic_id: 'SPT-001', utama: true },
                  { kode: 'kmbprojek', nama: 'KMB Projek', label: 'KMB Projek', mechanic_id: 'SUPT-002', utama: false },
                ],
              }), { status: 200 });
            }
            return new Response(JSON.stringify({
              success: true,
              sites: [{ kode: 'kmbbupr', nama: 'KMB Projek BUPR', label: 'BUPR', mechanic_id: 'MECH-001', utama: true }],
            }), { status: 200 });
          }

          if (u.pathname === '/internal/lintas-site/panggil') {
            const act = body.payload?.action;
            if (act === 'pull_pending') {
              return new Response(JSON.stringify({
                success: true,
                result: { pending: [{ wo_id: 'WO-KP-1', unit_id: 'UNIT-901', submitted_at: '2026-12-02T10:00:00Z' }] },
              }), { status: 200 });
            }
            if (act === 'pull_active') {
              return new Response(JSON.stringify({
                success: true,
                result: { active: [{ wo_id: 'WO-KP-2', created_at: '2026-12-01T08:00:00Z' }] },
              }), { status: 200 });
            }
            if (act === 'pull_create_refs') {
              return new Response(JSON.stringify({
                success: true,
                result: { refs: { units: [{ unit_id: 'KP-EX01' }] } },
              }), { status: 200 });
            }
            if (act === 'approve_l2' || act === 'create_wo') {
              return new Response(JSON.stringify({
                success: true,
                result: { wo_id: body.payload?.data?.wo_id || 'WO-KP-NEW', site: body.target },
              }), { status: 200 });
            }
          }
          return new Response(JSON.stringify({ success: false, error: 'Tak dikenal' }), { status: 404 });
        },
      },
      ASSETS: { fetch: async () => new Response('404', { status: 404 }) },
    };

    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url) !== 'https://gas-bupr.uji/exec') throw new Error('Fetch tak terduga: ' + url);
      const b = JSON.parse(String(init?.body || '{}'));
      if (b.action === 'ping') {
        const isFrans = b.token === tokenFrans;
        return new Response(JSON.stringify({
          success: true,
          result: { mechanic_id: isFrans ? 'SPT-001' : 'MECH-001', name: isFrans ? 'Frans' : 'Wawan', role: isFrans ? 'superintendent' : 'mechanic' },
        }), { status: 200 });
      }
      if (b.action === 'pull_pending') {
        return new Response(JSON.stringify({
          success: true,
          result: { pending: [{ wo_id: 'WO-BUPR-1', unit_id: 'UNIT-001', submitted_at: '2026-12-02T11:00:00Z' }] },
        }), { status: 200 });
      }
      if (b.action === 'pull_active') {
        return new Response(JSON.stringify({
          success: true,
          result: { active: [{ wo_id: 'WO-BUPR-2', created_at: '2026-12-02T09:00:00Z' }] },
        }), { status: 200 });
      }
      if (b.action === 'pull_create_refs') {
        return new Response(JSON.stringify({
          success: true,
          result: { refs: { units: [{ unit_id: 'BUPR-UNIT-01' }] } },
        }), { status: 200 });
      }
      if (b.action === 'create_wo') {
        return new Response(JSON.stringify({ success: true, result: { wo_id: 'WO-BUPR-NEW' } }), { status: 200 });
      }
      return new Response(JSON.stringify({ success: false, error: 'Aksi GAS tidak ada' }), { status: 200 });
    }));

    return { env, tokenFrans, tokenBiasa, panggilanPintu };
  }

  async function postApi(env: any, body: Record<string, any>) {
    const req = new Request('https://kmbbupr.abadiops.com/api', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
    });
    const res = await worker.fetch(req, env, {} as any);
    return res.json() as Promise<any>;
  }

  it('ping memperkaya result.sites untuk user lintas-site dan tetap standar untuk user 1-site', async () => {
    const { env, tokenFrans, tokenBiasa } = buatEnv();
    const dFrans = await postApi(env, { token: tokenFrans, action: 'ping', data: {} });
    expect(dFrans.success).toBe(true);
    expect(dFrans.result.sites.map((s: any) => s.kode)).toEqual(['kmbbupr', 'kmbprojek']);

    const dBiasa = await postApi(env, { token: tokenBiasa, action: 'ping', data: {} });
    expect(dBiasa.success).toBe(true);
    expect(dBiasa.result.sites).toBeUndefined();
  });

  it('pull_pending dan pull_active menggabungkan data BUPR + KMB Projek dengan _site dan _site_label untuk user lintas-site', async () => {
    const { env, tokenFrans, tokenBiasa } = buatEnv();
    const pendFrans = await postApi(env, { token: tokenFrans, action: 'pull_pending', data: {} });
    expect(pendFrans.success).toBe(true);
    expect(pendFrans.result.pending).toHaveLength(2);
    expect(pendFrans.result.pending.map((x: any) => [x.wo_id, x._site, x._site_label])).toEqual([
      ['WO-BUPR-1', 'kmbbupr', 'BUPR'],
      ['WO-KP-1', 'kmbprojek', 'KMB Projek'],
    ]);

    const actFrans = await postApi(env, { token: tokenFrans, action: 'pull_active', data: {} });
    expect(actFrans.result.active.map((x: any) => x.wo_id)).toEqual(['WO-BUPR-2', 'WO-KP-2']);

    const pendBiasa = await postApi(env, { token: tokenBiasa, action: 'pull_pending', data: {} });
    expect(pendBiasa.result.pending).toEqual([{ wo_id: 'WO-BUPR-1', unit_id: 'UNIT-001', submitted_at: '2026-12-02T11:00:00Z' }]);
  });

  it('pull_create_refs dan aksi tulis dengan target site kmbprojek diteruskan lewat Pintu', async () => {
    const { env, tokenFrans, panggilanPintu } = buatEnv();
    const refsKp = await postApi(env, { token: tokenFrans, action: 'pull_create_refs', site: 'kmbprojek', data: {} });
    expect(refsKp.result.refs.units[0].unit_id).toBe('KP-EX01');

    const refsBupr = await postApi(env, { token: tokenFrans, action: 'pull_create_refs', site: 'kmbbupr', data: {} });
    expect(refsBupr.result.refs.units[0].unit_id).toBe('BUPR-UNIT-01');

    const appKp = await postApi(env, { token: tokenFrans, action: 'approve_l2', site: 'kmbprojek', data: { wo_id: 'WO-KP-1' } });
    expect(appKp.success).toBe(true);
    expect(appKp.result.site).toBe('kmbprojek');
    expect(panggilanPintu.some((p) => p.path === '/internal/lintas-site/panggil' && p.body.target === 'kmbprojek' && p.body.payload.action === 'approve_l2')).toBe(true);
  });
});
