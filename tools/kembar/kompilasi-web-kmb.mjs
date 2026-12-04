/**
 * Rakit & kompilasi ulang UI Web KMB V2 (workers/kmb/web/ -> workers/kmb/src/ui-projek.js).
 * Dipanggil secara eksplisit oleh developer ketika menyunting workers/kmb/web/*.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kompilasiTemplat } from './templat-gas.mjs';

const AKAR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIR_WEB = path.join(AKAR, 'workers/kmb/web');
const JALUR_KELUAR = path.join(AKAR, 'workers/kmb/src/ui-projek.js');

const approvalHtml = fs.readFileSync(path.join(DIR_WEB, 'Approval.html'), 'utf8');
const stylesHtml = fs.readFileSync(path.join(DIR_WEB, 'Styles.html'), 'utf8');
const themeJs = fs.readFileSync(path.join(DIR_WEB, 'Theme.js'), 'utf8');

const mTheme = themeJs.match(/function\s+getThemeCSS\s*\(\)\s*\{([\s\S]*)\}\s*$/);
if (!mTheme) throw new Error('Gagal mengekstrak getThemeCSS dari workers/kmb/web/Theme.js');

const hasil = kompilasiTemplat(approvalHtml);

const isiModul = [
  '// DIBUAT OTOMATIS oleh tools/kembar/kompilasi-web-kmb.mjs dari workers/kmb/web/. Jangan disunting langsung.',
  `export const APPROVAL_HTML = ${JSON.stringify(approvalHtml)};`,
  `export const STYLES_HTML = ${JSON.stringify(stylesHtml)};`,
  'export function getThemeCSSProjek() {',
  mTheme[1],
  '}',
  `export const APPROVAL_TEMPLAT = ${hasil.sumber};`,
  `export const APPROVAL_BEBAS = ${JSON.stringify(hasil.bebas)};`,
  '',
].join('\n');

fs.writeFileSync(JALUR_KELUAR, isiModul);
console.log(`Tersimpan ${path.relative(AKAR, JALUR_KELUAR)} (${Math.round(isiModul.length / 1024)} KB), bebas=${hasil.bebas.length}`);
