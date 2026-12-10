import { afterEach, describe, expect, it, vi } from 'vitest';
import { buatLayanan } from '../workers/bersama/gas-layanan.js';
import { buatHost } from '../workers/bersama/gas-host.js';

function layanan() {
  return buatLayanan({ zonaSkrip: 'Asia/Jakarta', sheets: {}, dilewati: [] }, buatHost());
}

describe('Worker dashboard cache', () => {
  afterEach(() => {
    vi.useRealTimers();
    const L = layanan();
    L.CacheService.getScriptCache().remove('dash1_uji_cache_persistence');
    L.__commitScriptCache();
    L.PropertiesService.getScriptProperties().deleteProperty('DASH_GEN');
  });

  it('only shares dashboard cache after a complete cermin read and honors its TTL', () => {
    vi.useFakeTimers();
    const key = 'dash1_uji_cache_persistence';
    const awal = layanan();
    awal.CacheService.getScriptCache().put(key, 'hasil', 30);

    expect(layanan().CacheService.getScriptCache().get(key)).toBeNull();
    awal.__commitScriptCache();
    expect(layanan().CacheService.getScriptCache().get(key)).toBe('hasil');

    vi.advanceTimersByTime(30_001);
    expect(layanan().CacheService.getScriptCache().get(key)).toBeNull();
  });

  it('persists only the dashboard generation between Worker invocations', () => {
    const awal = layanan().PropertiesService.getScriptProperties();
    awal.deleteProperty('DASH_GEN');
    awal.setProperty('DASH_GEN', '7');
    awal.setProperty('HANYA_PERMINTAAN_INI', 'nilai');

    const berikutnya = layanan().PropertiesService.getScriptProperties();
    expect(berikutnya.getProperty('DASH_GEN')).toBe('7');
    expect(berikutnya.getProperty('HANYA_PERMINTAAN_INI')).toBeNull();
  });
});
