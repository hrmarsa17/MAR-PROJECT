/**
 * Rumah SUM V2: Worker `abadiops-sum` (produksi, sum.abadiops.com) dan `abadiops-sum-staging`. Rumah: sum.
 *
 * GAS asli di Worker (keputusan Gabriel 14 Nov 2026, langkah (d)): kode GAS SUM V2 yang ASLI (gas/gas-kamar.js,
 * dibungkus tools/kembar/bundel-gas.mjs dari versi yang dipatok di config/rumah.json) dijalankan di atas cermin
 * Supabase. Selama saklar "gas", semua aksi diteruskan ke web app GAS dan /web diarahkan ke web GAS, sama dengan
 * sebelumnya. Semua logikanya ada di ../../bersama/gas-rumah.js. Penjelasan: ../README.md.
 */
import { buatWorkerRumah } from '../../bersama/gas-rumah.js';
import * as bundel from '../gas/gas-kamar.js';
import {
  APPROVAL_HTML,
  APPROVAL_TEMPLAT,
} from './ui-approval.js';
import { transformSumDashboard } from './ui-dashboard-transform.js';

export const bundelSumApproval = {
  ...bundel,
  HTML: {
    ...bundel.HTML,
    Approval: APPROVAL_HTML,
    Main: transformSumDashboard(bundel.HTML.Main),
  },
  gasKamar(L) {
    const wrapL = Object.create(L);
    wrapL.__pasangTemplat = (templatAsli, cariGlobalAsli) => (
      L.__pasangTemplat(
        {
          ...templatAsli,
          Approval: APPROVAL_TEMPLAT,
          Main: transformSumDashboard(templatAsli.Main),
        },
        cariGlobalAsli,
      )
    );
    return bundel.gasKamar(wrapL);
  },
};

export default buatWorkerRumah(bundelSumApproval);
