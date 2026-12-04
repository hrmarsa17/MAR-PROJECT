/**
 * Rumah KMB TRA / V2: Worker `abadiops-kmb` (produksi, kmbtra.abadiops.com) dan `abadiops-kmb-staging`. Rumah: kmbtra.
 *
 * GAS asli di Worker (keputusan Gabriel 14 Nov 2026, langkah (d)): kode GAS KMB TRA / V2 yang ASLI (gas/gas-kamar.js,
 * dibungkus tools/kembar/bundel-gas.mjs dari versi yang dipatok di config/rumah.json) dijalankan di atas cermin
 * Supabase. Selama saklar "gas", semua aksi diteruskan ke web app GAS dan /web diarahkan ke web GAS, sama dengan
 * sebelumnya. Semua logikanya ada di ../../bersama/gas-rumah.js. Penjelasan: ../README.md.
 */
import { buatWorkerRumah } from '../../bersama/gas-rumah.js';
import * as bundel from '../gas/gas-kamar.js';
import {
  APPROVAL_HTML,
  STYLES_HTML,
  getThemeCSSProjek,
  APPROVAL_TEMPLAT,
} from './ui-projek.js';

export const bundelKmbProjek = {
  ...bundel,
  HTML: {
    ...bundel.HTML,
    Approval: APPROVAL_HTML,
    Styles: STYLES_HTML,
  },
  gasKamar(L) {
    const wrapL = Object.create(L);
    wrapL.__pasangTemplat = (templatAsli, cariGlobalAsli) => {
      const cariGlobal = (nama) => (
        nama === 'getThemeCSS' ? getThemeCSSProjek : cariGlobalAsli(nama)
      );
      return L.__pasangTemplat(
        { ...templatAsli, Approval: APPROVAL_TEMPLAT },
        cariGlobal,
      );
    };
    return bundel.gasKamar(wrapL);
  },
};

export default buatWorkerRumah(bundelKmbProjek);
