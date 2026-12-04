import { Window } from 'happy-dom';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { buatLayanan } from '../workers/bersama/gas-layanan.js';
import { bundelSumApproval } from '../workers/sum/src/index.js';
import { SUM_BULK_SCRIPT } from '../workers/sum/src/ui-approval-transform.js';

const windows: Window[] = [];
const sumPwaApp = readFileSync(new URL('../pwa/sum/app.js', import.meta.url), 'utf8');

function ambilBagian(source: string, awal: string, akhir: string) {
  const start = source.indexOf(awal);
  const end = source.indexOf(akhir, start + awal.length);
  if (start < 0 || end < 0) throw new Error('Bagian PWA SUM tidak ditemukan: ' + awal);
  return source.slice(start, end);
}

const sumPwaBulkCode = ambilBagian(
  sumPwaApp,
  'function sumCanBulkApprove(wo) {',
  'function renderPendingList(list, options) {',
);
const sumPwaListCode = ambilBagian(
  sumPwaApp,
  'function renderPendingList(list, options) {',
  'function renderActiveList(){',
);

afterEach(() => {
  for (const browser of windows) browser.close();
  windows.length = 0;
});

function buatJendela(html: string) {
  const browser = new Window();
  windows.push(browser);
  browser.document.body.innerHTML = html;
  return browser;
}

describe('SUM Approval compact UI and bulk queue', () => {
  it('renders SUM-specific approval details inside the compact list', () => {
    const layanan = buatLayanan({
      zonaSkrip: 'Asia/Makassar',
      html: bundelSumApproval.HTML,
      sheets: {
        ApiTokens: {
          headers: ['token', 'email', 'active', 'created_at', 'mechanic_id'],
          tanggal: [false, false, false, true, false],
          rows: [['token-uji', 'supt@sum.test', true, '2026-12-01T00:00:00Z', 'SUPT-UJI']],
        },
        Config_Mechanics: {
          headers: ['mechanic_id', 'mechanic_name', 'email', 'role', 'section', 'active'],
          tanggal: [false, false, false, false, false, false],
          rows: [['SUPT-UJI', 'Supt Uji', 'supt@sum.test', 'superintendent', '', true]],
        },
      },
    });
    const gas = bundelSumApproval.gasKamar(layanan);
    gas.doGet({ parameter: { page: 'approvals', token: 'token-uji' } });

    const template = layanan.HtmlService.createTemplateFromFile('Approval');
    template.user = {
      email: 'supt@sum.test',
      mechanic_id: 'SUPT-UJI',
      mechanic_name: 'Supt Uji',
      role: 'superintendent',
    };
    template.currentView = 'pending';
    template.pendingTotal = 1;
    template.pendingDipotong = false;
    template.batasKartu = 100;
    template.pendingCount = 1;
    template.token = 'token-uji';
    template.baseUrl = 'https://sum.abadiops.com/web';
    template.allMechanics = [];
    template.activeWos = [];
    template.approvedWos = [];
    template.pendingTransfers = [];
    template.rejectedWos = [];
    template.pendingApprovals = [{
      id: 'wo-sum-uji-1',
      wo_number: 'WO-UJI-001',
      status: 'pending_superintendent',
      timeliness: { status: 'on_time', label: 'ON TIME', actual_hours: 0.5, target_hours: 1, ratio_percent: 50, factor: 1 },
      unit: { unit_id: 'UNIT-UJI', unit_name: 'Unit Uji', unit_factor: 1 },
      location: 'field',
      component: { component_no: 'COMP-UJI', component_name: 'Komponen Uji', category: 'Uji' },
      work_condition: 'normal',
      actual_hours: 0.5,
      effective_target_hours: 1,
      effective_base_points: 10,
      effective_team: [{ mechanic_id: 'MECH-UJI', mechanic_name: 'Mekanik Uji' }],
      created_by: 'MECH-UJI',
      created_by_name: 'Mekanik Uji',
      submitted_by: 'MECH-UJI',
      submitted_by_name: 'Mekanik Uji',
      created_at: '2026-12-03T02:00:00Z',
      hour_meter: 100,
      kilometers: null,
      part_type: 'baru',
      safety_incident: false,
      override_summary: [],
    }];

    const html = template.evaluate().getContent();
    expect(html).toContain('id="pendingGrid"');
    expect(html).toContain('class="wo-card sum-compact-card"');
    expect(html).toContain('--primary:#4F633F');
    expect(html).toContain('Unit Uji');
    expect(html).toContain('Komponen Uji');
    expect(html).toContain('Mekanik Uji');
    expect(html).toContain('sumBulkBar');
    expect(html).toContain('function confirmApproveWO()');
    expect(html).toContain('sumAfterBulkApprove(woId)');
    expect(html).toContain('if (!sumBulkRunning)');
    expect(html).toContain('Safety Incident tiap WO mengikuti tanda yang sudah tercatat.');
    expect(html).toContain('sumSuccessBadge');
    expect(html).toContain('}, 3000);');
    expect(html).not.toContain('Lihat Hasil');
    const browser = buatJendela(html);
    expect(browser.document.querySelectorAll('#pendingGrid .sum-compact-card')).toHaveLength(1);
    expect(browser.document.getElementById('approveModal')?.closest('#pendingGrid')).toBeNull();
  });

  it('confirms bulk once, preserves each WO safety flag, and approves the selected queue', () => {
    const cards = Array.from({ length: 52 }, (_, index) => (
      `<article class="sum-compact-card" data-wo-id="wo-${index}">` +
      `<input class="sum-wo-check" data-wo-id="wo-${index}" type="checkbox">` +
      '<button class="btn-approve"></button></article>'
    )).join('');
    const browser = buatJendela(
      `<button id="sumSelectAll"></button><button id="sumExpandAll"></button>` +
      `<div id="sumBulkBar"><span id="sumBulkCount"></span><button id="sumBulkApprove"></button></div>` +
      '<input type="checkbox" id="approveSafetyCheck">' +
      `<div id="pendingGrid">${cards}</div>`,
    );
    browser.eval(`
      window.pendingApprovalsData = Array.from({ length: 52 }, function(_, index) {
        return { id: 'wo-' + index, status: 'pending_supervisor', safety_incident: index === 0 };
      });
      window.approveCalls = [];
      window.approveModalCalls = 0;
      window.confirmCalls = [];
      window.alertMessages = [];
      window.approveWO = function() { window.approveModalCalls++; };
      var processedApproveWoIds = {};
      var currentApproveWoId = null;
      var currentApproveStatus = null;
      var currentApproveCard = null;
      function confirmApproveWO() {
        window.approveCalls.push([
          currentApproveWoId,
          currentApproveStatus,
          document.getElementById('approveSafetyCheck').checked
        ]);
        sumAfterBulkApprove(currentApproveWoId);
      }
      window.confirm = function(message) { window.confirmCalls.push(message); return window.shouldConfirm; };
      window.alert = function(message) { window.alertMessages.push(message); };
      window.shouldConfirm = false;
      window.pendingTimers = [];
      window.setTimeout = function(callback) { window.pendingTimers.push(callback); };
    `);
    browser.eval(SUM_BULK_SCRIPT);

    browser.eval('sumToggleAllWoSelection()');
    expect(browser.document.querySelectorAll('.sum-wo-check:checked')).toHaveLength(50);
    expect(browser.document.getElementById('sumBulkCount')?.textContent).toBe('50');

    browser.eval('sumClearWoSelection()');
    const lastCheck = browser.document.querySelectorAll('.sum-wo-check')[51] as HTMLInputElement;
    lastCheck.checked = true;
    browser.eval('sumToggleWoSelection(document.querySelectorAll(".sum-wo-check")[51])');
    browser.eval('sumToggleAllWoSelection()');
    expect(browser.document.querySelectorAll('.sum-wo-check:checked')).toHaveLength(50);
    expect((browser.document.querySelectorAll('.sum-wo-check')[51] as HTMLInputElement).checked).toBe(false);

    browser.eval('sumStartBulkApproval()');
    expect(browser.eval('window.approveCalls.length')).toBe(0);
    expect(browser.eval('window.confirmCalls.length')).toBe(1);
    browser.eval('window.shouldConfirm = true');
    browser.eval('sumStartBulkApproval()');
    expect(browser.eval('window.confirmCalls.length')).toBe(2);
    expect(browser.eval('window.approveCalls[0][0]')).toBe('wo-0');
    expect(browser.eval('window.approveCalls[0][1]')).toBe('pending_supervisor');
    expect(browser.eval('window.approveCalls[0][2]')).toBe(true);
    expect((browser.document.getElementById('pendingGrid') as HTMLElement).style.pointerEvents).toBe('none');

    while (browser.eval('window.pendingTimers.length')) browser.eval('window.pendingTimers.shift()()');
    expect(browser.eval('window.approveCalls.length')).toBe(50);
    expect(browser.eval('window.approveCalls[1][0]')).toBe('wo-1');
    expect(browser.eval('window.approveCalls[1][2]')).toBe(false);
    expect(browser.eval('window.approveModalCalls')).toBe(0);
    expect(browser.eval('window.confirmCalls.length')).toBe(2);
    expect(browser.eval('window.alertMessages.length')).toBe(1);
    expect(browser.eval('window.alertMessages[0]')).toContain('50 dari 50');
    expect((browser.document.getElementById('pendingGrid') as HTMLElement).style.pointerEvents).toBe('');

    browser.eval('sumStopBulkApproval()');
  });

  it('keeps the expand-all control label in sync with individual detail toggles', () => {
    const browser = buatJendela(
      '<button id="sumExpandAll"></button><div id="sumBulkBar"><span id="sumBulkCount"></span></div>' +
      '<div id="pendingGrid"><article class="sum-compact-card">' +
      '<button class="sum-detail-toggle">Lihat Detail</button></article></div>',
    );
    browser.eval(SUM_BULK_SCRIPT);

    browser.eval("sumToggleWoDetail(document.querySelector('.sum-detail-toggle'))");
    expect(browser.document.getElementById('sumExpandAll')?.textContent).toBe('Tutup Semua Detail');

    browser.eval('sumToggleAllWoDetails()');
    expect(browser.document.getElementById('sumExpandAll')?.textContent).toBe('Buka Semua Detail');
  });

  it('renders compact expandable PWA approval cards and excludes expired reports from bulk', () => {
    const browser = buatJendela('');
    browser.eval(`
      var S = {pending: [], outbox: []};
      var sumSelectedApprovalIds = {};
      var sumExpandedApprovalIds = {};
      var sumBulkApprovalQueue = [];
      var sumBulkApprovalRunning = false;
      var sumBulkApprovalClosingProgrammatically = false;
      var sumBulkApprovalTotal = 0;
      var activeApproval = null;
      function queuedOpFor() { return null; }
      function esc(v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
      function fmtJamMenit(v) { return String(v || 0) + ' jam'; }
      function locLabel(v) { return v || '-'; }
      function wcLabel(v) { return v || '-'; }
      function partLabel(v) { return v || '-'; }
      function teamStr(v) { return (v || []).map(function(x) { return esc(x.name || x); }).join(', '); }
      function ovBadges() { return ''; }
      function queuedNote() { return ''; }
      function cancelBtn() { return ''; }
      function namaOrang(n, e) { return n || e || '-'; }
      function toast() {}
      function renderAll() {}
    `);
    browser.eval(`${sumPwaBulkCode}\n${sumPwaListCode}`);
    const html = browser.eval(`renderPendingList([
      {id:'wo-uji-1',wo_number:'WO-UJI-001',status:'pending_supervisor',component_name:'Komponen Uji',unit_name:'Unit Uji',location:'field',work_condition:'normal',actual_hours:1,target_hours:2,base_points:10,unit_factor:1,team:[{name:'Mekanik Uji'}]},
      {id:'wo-uji-2',wo_number:'WO-UJI-002',status:'pending_supervisor',is_reported_expired:true,component_name:'Expired Uji',team:[]}
    ])`);
    browser.document.body.innerHTML = html;

    expect(browser.document.querySelectorAll('#pendingGrid .sum-pending-card')).toHaveLength(2);
    expect(browser.document.querySelectorAll('#pendingGrid .sum-wo-check:not(:disabled)')).toHaveLength(1);
    expect(browser.document.querySelector('#pendingGrid .sum-pending-card')?.classList.contains('sum-expanded')).toBe(false);
    expect(browser.document.querySelector('#pendingGrid .sum-compact-field strong')?.textContent).toBe('Unit Uji');

    browser.eval('sumToggleWoDetail(document.querySelector(".sum-detail-toggle"))');
    expect(browser.document.querySelector('#pendingGrid .sum-pending-card')?.classList.contains('sum-expanded')).toBe(true);
    expect(browser.document.querySelector('#pendingGrid .sum-detail-toggle')?.getAttribute('aria-expanded')).toBe('true');
  });

  it('limits PWA bulk selection to 50 and opens each existing approval form in sequence', () => {
    const cards = Array.from({ length: 52 }, (_, index) => (
      `<article class="sum-pending-card" data-wo-id="wo-${index}">` +
      `<input class="sum-wo-check" data-wo-id="wo-${index}" type="checkbox">` +
      '</article>'
    )).join('');
    const browser = buatJendela(
      '<button id="sumSelectAll"></button><button id="sumExpandAll"></button>' +
      '<div id="sumBulkBar"><span id="sumBulkCount"></span><button id="sumBulkApprove"></button></div>' +
      `<div id="pendingGrid">${cards}</div>`,
    );
    browser.eval(`
      var S = {pending: Array.from({length:52}, function(_, i) { return {id:'wo-' + i,status:'pending_supervisor'}; }), outbox:[]};
      var sumSelectedApprovalIds = {};
      var sumExpandedApprovalIds = {};
      var sumBulkApprovalQueue = [];
      var sumBulkApprovalRunning = false;
      var sumBulkApprovalClosingProgrammatically = false;
      var sumBulkApprovalTotal = 0;
      var activeApproval = null;
      window.openedApprovals = [];
      window.pendingTimers = [];
      window.shouldConfirm = false;
      window.setTimeout = function(callback) { window.pendingTimers.push(callback); };
      window.confirm = function() { return window.shouldConfirm; };
      function queuedOpFor() { return null; }
      function toast() {}
      function renderAll() {
        document.querySelectorAll('#pendingGrid .sum-wo-check').forEach(function(check) {
          check.checked = !!sumSelectedApprovalIds[String(check.getAttribute('data-wo-id'))];
        });
        sumRefreshBulkBar();
      }
      function openApproveForm(id) {
        activeApproval = S.pending.filter(function(wo) { return String(wo.id) === String(id); })[0] || null;
        window.openedApprovals.push(String(id));
      }
    `);
    browser.eval(sumPwaBulkCode);

    browser.eval('sumToggleAllWoSelection()');
    expect(browser.document.querySelectorAll('.sum-wo-check:checked')).toHaveLength(50);
    expect(browser.document.getElementById('sumBulkCount')?.textContent).toBe('50');

    browser.eval('sumStartBulkApproval()');
    expect(browser.eval('window.openedApprovals.length')).toBe(0);
    browser.eval('window.shouldConfirm = true; sumStartBulkApproval()');
    expect(browser.eval('window.openedApprovals[0]')).toBe('wo-0');
    browser.eval("sumAfterBulkApprove('wo-0'); window.pendingTimers.shift()()");
    expect(browser.eval('window.openedApprovals[1]')).toBe('wo-1');

    browser.eval('sumStopBulkApproval(true)');
    expect(browser.eval('sumBulkApprovalRunning')).toBe(false);
  });
});
