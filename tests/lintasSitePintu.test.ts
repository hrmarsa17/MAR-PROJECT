import { afterEach, describe, expect, it, vi } from 'vitest';
import pintu from '../workers/pintu/src/index.js';

afterEach(() => { vi.unstubAllGlobals(); });

describe('pintu: jembatan lintas-site (/internal/lintas-site/*)', () => {
  const RUMAH = [
    { kode: 'kmbbupr', nama: 'KMB Projek BUPR', alamat: 'https://kmbbupr.uji/', gas: 'https://gas-bupr.uji/exec' },
    { kode: 'kmbprojek', nama: 'KMB Projek', alamat: 'https://kmbprojek.uji/', gas: 'https://gas-projek.uji/exec' },
  ];

  function buatEnv(ops = {}) {
    const tokenBupr = 'tok-bupr-frans';
    const tokenBiasa = 'tok-bupr-biasa';
    const tokenProjek = 'tok-kmbprojek-rahasia';

    const panggilanTujuan: any[] = [];
    const env: any = {
      SUPABASE_URL: 'https://supa.uji',
      SUPABASE_SERVICE_ROLE_KEY: 'svc-kunci',
      RUMAH,
      RUMAH_KMBBUPR: {
        fetch: async (_req: Request) => new Response(JSON.stringify({ success: true })),
      },
      RUMAH_KMBPROJEK: {
        fetch: async (req: Request) => {
          const u = new URL(req.url);
          const body = req.method === 'POST' ? await req.text() : '';
          panggilanTujuan.push({ path: u.pathname + u.search, method: req.method, body });
          if (u.pathname === '/api') {
            return new Response(JSON.stringify({ success: true, result: { pending: [{ id: 'WO-KP-1' }] } }));
          }
          if (u.pathname === '/web/run') {
            return new Response(JSON.stringify({ ok: true, hasil: { success: true } }));
          }
          return new Response('<html>KP</html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
        },
      },
      ...ops,
    };

    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (u === 'https://gas-bupr.uji/exec') {
        const b = JSON.parse(String(init?.body || '{}'));
        if (b.token === tokenBupr) {
          return new Response(JSON.stringify({ success: true, result: { mechanic_id: 'SPT-001', name: 'Frans', role: 'superintendent' } }));
        }
        if (b.token === tokenBiasa) {
          return new Response(JSON.stringify({ success: true, result: { mechanic_id: 'MECH-001', name: 'Wawan', role: 'mechanic' } }));
        }
        return new Response(JSON.stringify({ success: false, error: 'Token tidak dikenal' }));
      }
      if (u.startsWith('https://supa.uji/rest/v1/akses_lintas_rumah')) {
        if (u.includes('mechanic_id_asal=eq.SPT-001')) {
          return new Response(JSON.stringify([{ rumah_tujuan: 'kmbprojek', mechanic_id_tujuan: 'SUPT-002' }]), { status: 200 });
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (u === 'https://supa.uji/rest/v1/rpc/cermin_baca') {
        const b = JSON.parse(String(init?.body || '{}'));
        if (b.p_skema === 'kmb_projek') {
          return new Response(JSON.stringify({
            sheets: {
              ApiTokens: {
                headers: ['token', 'mechanic_id', 'email', 'is_active'],
                rows: [[tokenProjek, 'SUPT-002', 'supt-002@kmb.local', true]],
              },
            },
          }), { status: 200 });
        }
      }
      throw new Error('Fetch tak terduga: ' + u);
    }));

    return { env, tokenBupr, tokenBiasa, tokenProjek, panggilanTujuan };
  }

  it('menolak permintaan rute internal dari domain publik (bukan pintu.internal)', async () => {
    const { env, tokenBupr } = buatEnv();
    const res = await pintu.fetch(new Request('https://abadiops.com/internal/lintas-site/akses', {
      method: 'POST',
      body: JSON.stringify({ asal: 'kmbbupr', token: tokenBupr }),
    }), env);
    expect(res.status).toBe(403);
  });

  it('user 1-site hanya menerima site utamanya dan ditolak saat memanggil site lain', async () => {
    const { env, tokenBiasa } = buatEnv();
    const rAkses = await pintu.fetch(new Request('https://pintu.internal/internal/lintas-site/akses', {
      method: 'POST',
      body: JSON.stringify({ asal: 'kmbbupr', token: tokenBiasa }),
    }), env);
    expect(rAkses.status).toBe(200);
    const dAkses: any = await rAkses.json();
    expect(dAkses.sites.map((s: any) => s.kode)).toEqual(['kmbbupr']);

    const rPanggil = await pintu.fetch(new Request('https://pintu.internal/internal/lintas-site/panggil', {
      method: 'POST',
      body: JSON.stringify({ asal: 'kmbbupr', token: tokenBiasa, target: 'kmbprojek', mode: 'api', payload: { action: 'pull_pending' } }),
    }), env);
    expect(rPanggil.status).toBe(403);
  });

  it('user lintas-site menerima 2 site tanpa bocor token tujuan dan dapat meneruskan api + web_run dengan token SUPT-002', async () => {
    const { env, tokenBupr, tokenProjek, panggilanTujuan } = buatEnv();
    const rAkses = await pintu.fetch(new Request('https://pintu.internal/internal/lintas-site/akses', {
      method: 'POST',
      body: JSON.stringify({ asal: 'kmbbupr', token: tokenBupr }),
    }), env);
    const dAkses: any = await rAkses.json();
    expect(rAkses.status).toBe(200);
    expect(dAkses.sites.map((s: any) => s.kode)).toEqual(['kmbbupr', 'kmbprojek']);
    expect(JSON.stringify(dAkses)).not.toContain(tokenProjek);

    // Panggil API tujuan
    const rApi = await pintu.fetch(new Request('https://pintu.internal/internal/lintas-site/panggil', {
      method: 'POST',
      body: JSON.stringify({
        asal: 'kmbbupr', token: tokenBupr, target: 'kmbprojek',
        mode: 'api', payload: { action: 'pull_pending', data: {} },
      }),
    }), env);
    expect(rApi.status).toBe(200);
    const dApi: any = await rApi.json();
    expect(dApi.success).toBe(true);
    expect(JSON.parse(panggilanTujuan[0].body).token).toBe(tokenProjek);

    // Panggil web_run tujuan: token di argumen objek maupun string diganti menjadi tokenProjek
    const rRun = await pintu.fetch(new Request('https://pintu.internal/internal/lintas-site/panggil', {
      method: 'POST',
      body: JSON.stringify({
        asal: 'kmbbupr', token: tokenBupr, target: 'kmbprojek',
        mode: 'web_run', payload: { fn: 'handleSuperintendentApprove', args: [{ token: tokenBupr, wo_id: 'WO-KP-1' }] },
      }),
    }), env);
    expect(rRun.status).toBe(200);
    const sentRun = JSON.parse(panggilanTujuan[1].body);
    expect(sentRun.args[0].token).toBe(tokenProjek);
  });
});
