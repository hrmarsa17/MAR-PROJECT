/**
 * Rakit dan kompilasi override Approval SUM dari template GAS yang dipatok di Worker.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { kompilasiTemplat } from './templat-gas.mjs';
import { transformSumApproval } from '../../workers/sum/src/ui-approval-transform.js';

const AKAR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const JALUR_GAS = path.join(AKAR, 'workers/sum/gas/gas-kamar.js');
const JALUR_KELUAR = path.join(AKAR, 'workers/sum/src/ui-approval.js');
const bundel = await import(pathToFileURL(JALUR_GAS).href);
const approvalHtml = transformSumApproval(bundel.HTML.Approval);
const hasil = kompilasiTemplat(approvalHtml);

const isiModul = [
  '// DIBUAT OTOMATIS oleh tools/kembar/kompilasi-web-sum.mjs dari template GAS SUM. Jangan disunting langsung.',
  `export const APPROVAL_HTML = ${JSON.stringify(approvalHtml)};`,
  `export const APPROVAL_TEMPLAT = ${hasil.sumber};`,
  `export const APPROVAL_BEBAS = ${JSON.stringify(hasil.bebas)};`,
  '',
].join('\n');

fs.writeFileSync(JALUR_KELUAR, isiModul);
console.log(`Tersimpan ${path.relative(AKAR, JALUR_KELUAR)} (${Math.round(isiModul.length / 1024)} KB), bebas=${hasil.bebas.length}`);
