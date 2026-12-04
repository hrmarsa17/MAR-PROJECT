export const SUM_BULK_SCRIPT = `
var sumBulkQueue = [];
var sumBulkRunning = false;
var sumBulkAwaitingConsent = false;
var sumBulkClosingProgrammatically = false;
var sumBulkTotal = 0;
var sumBulkSucceeded = 0;
var sumBulkSafetyIncident = false;

function sumRefreshBulkBar() {
  var checks = document.querySelectorAll('#pendingGrid .sum-wo-check');
  var selected = 0;
  for (var i = 0; i < checks.length; i++) {
    if (checks[i].checked) selected++;
    checks[i].disabled = sumBulkRunning;
  }
  var bar = document.getElementById('sumBulkBar');
  var count = document.getElementById('sumBulkCount');
  var approve = document.getElementById('sumBulkApprove');
  var selectAll = document.getElementById('sumSelectAll');
  var expandAll = document.getElementById('sumExpandAll');
  if (count) count.textContent = String(selected);
  if (bar) bar.classList.toggle('show', selected > 0);
  if (approve) approve.disabled = sumBulkRunning || selected === 0;
  if (selectAll) {
    selectAll.disabled = sumBulkRunning || checks.length === 0;
    var limit = Math.min(checks.length, 50);
    var allSelected = selected > 0 && selected >= limit;
    selectAll.textContent = allSelected ? 'Batal Pilih Semua' :
      (checks.length > 50 ? 'Pilih 50 WO Pertama' : 'Pilih Semua di Halaman Ini');
  }
  if (expandAll) expandAll.disabled = sumBulkRunning || checks.length === 0;
}

function sumToggleWoSelection(input) {
  if (sumBulkRunning) return;
  var card = input.closest('.sum-compact-card');
  if (card) card.classList.toggle('sum-selected', input.checked);
  sumRefreshBulkBar();
}

function sumToggleAllWoSelection() {
  if (sumBulkRunning) return;
  var checks = document.querySelectorAll('#pendingGrid .sum-wo-check');
  var limit = Math.min(checks.length, 50);
  var selected = 0;
  for (var i = 0; i < checks.length; i++) if (checks[i].checked) selected++;
  var shouldSelect = selected < limit;
  for (var j = 0; j < checks.length; j++) {
    checks[j].checked = shouldSelect && j < limit;
    var card = checks[j].closest('.sum-compact-card');
    if (card) card.classList.toggle('sum-selected', checks[j].checked);
  }
  sumRefreshBulkBar();
}

function sumClearWoSelection() {
  if (sumBulkRunning) return;
  var checks = document.querySelectorAll('#pendingGrid .sum-wo-check');
  for (var i = 0; i < checks.length; i++) {
    checks[i].checked = false;
    var card = checks[i].closest('.sum-compact-card');
    if (card) card.classList.remove('sum-selected');
  }
  sumRefreshBulkBar();
}

function sumToggleWoDetail(button) {
  var card = button.closest('.sum-compact-card');
  if (!card) return;
  var expanded = card.classList.toggle('sum-expanded');
  button.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  button.textContent = expanded ? 'Tutup Detail' : 'Lihat Detail';
  sumRefreshExpandAllButton();
}

function sumRefreshExpandAllButton() {
  var cards = document.querySelectorAll('#pendingGrid .sum-compact-card');
  var allExpanded = cards.length > 0;
  for (var i = 0; i < cards.length; i++) {
    if (!cards[i].classList.contains('sum-expanded')) { allExpanded = false; break; }
  }
  var button = document.getElementById('sumExpandAll');
  if (button) button.textContent = allExpanded ? 'Tutup Semua Detail' : 'Buka Semua Detail';
}

function sumToggleAllWoDetails() {
  if (sumBulkRunning) return;
  var cards = document.querySelectorAll('#pendingGrid .sum-compact-card');
  var expand = false;
  for (var i = 0; i < cards.length; i++) {
    if (!cards[i].classList.contains('sum-expanded')) { expand = true; break; }
  }
  for (var j = 0; j < cards.length; j++) {
    cards[j].classList.toggle('sum-expanded', expand);
    var button = cards[j].querySelector('.sum-detail-toggle');
    if (button) {
      button.setAttribute('aria-expanded', expand ? 'true' : 'false');
      button.textContent = expand ? 'Tutup Detail' : 'Lihat Detail';
    }
  }
  sumRefreshExpandAllButton();
}

function sumStopBulkApproval() {
  sumBulkQueue = [];
  sumBulkRunning = false;
  sumBulkAwaitingConsent = false;
  sumBulkSafetyIncident = false;
  var grid = document.getElementById('pendingGrid');
  if (grid) grid.style.pointerEvents = '';
  sumRefreshBulkBar();
}

function sumApproveNext() {
  if (!sumBulkRunning) return;
  if (!sumBulkQueue.length) {
    var succeeded = sumBulkSucceeded;
    var total = sumBulkTotal;
    sumBulkRunning = false;
    var grid = document.getElementById('pendingGrid');
    if (grid) grid.style.pointerEvents = '';
    sumRefreshBulkBar();
    if (total) alert('✅ Bulk approval selesai: ' + succeeded + ' dari ' + total + ' WO berhasil disetujui.');
    return;
  }
  var woId = String(sumBulkQueue[0]);
  var wo = null;
  var data = typeof pendingApprovalsData === 'undefined' ? [] : pendingApprovalsData;
  for (var i = 0; i < data.length; i++) {
    if (String(data[i].id) === woId) { wo = data[i]; break; }
  }
  var cards = document.querySelectorAll('#pendingGrid .sum-compact-card');
  var card = null;
  for (var j = 0; j < cards.length; j++) {
    if (String(cards[j].getAttribute('data-wo-id')) === woId) { card = cards[j]; break; }
  }
  var button = card ? card.querySelector('.btn-approve') : null;
  if (!wo || !button) {
    sumStopBulkApproval();
    alert('Bulk approval dihentikan: WO berikutnya tidak ditemukan. Muat ulang halaman sebelum melanjutkan.');
    return;
  }
  if (processedApproveWoIds[woId]) {
    sumStopBulkApproval();
    alert('Bulk approval dihentikan: WO sudah/sedang diproses di sesi ini. Muat ulang halaman sebelum melanjutkan.');
    return;
  }
  currentApproveWoId = woId;
  currentApproveStatus = wo.status;
  currentApproveCard = card;
  var safetyCheck = document.getElementById('approveSafetyCheck');
  if (safetyCheck) safetyCheck.checked = sumBulkSafetyIncident;
  confirmApproveWO();
}

function sumAfterBulkApprove(woId) {
  if (!sumBulkRunning) return;
  if (sumBulkQueue.length && String(sumBulkQueue[0]) === String(woId)) {
    sumBulkQueue.shift();
    sumBulkSucceeded++;
  }
  setTimeout(function() {
    sumRefreshBulkBar();
    sumApproveNext();
  }, 450);
}

function sumUpdateBulkSafetyHint() {
  if (!sumBulkAwaitingConsent) return;
  var check = document.getElementById('approveSafetyCheck');
  var hint = document.getElementById('approveSafetyHint');
  if (!check || !hint) return;
  if (check.indeterminate) {
    hint.textContent = 'Tanda Safety Incident pada pilihan ini bercampur. Pilih satu nilai untuk diterapkan ke semua WO terpilih.';
    return;
  }
  var changed = 0;
  var data = typeof pendingApprovalsData === 'undefined' ? [] : pendingApprovalsData;
  for (var i = 0; i < sumBulkQueue.length; i++) {
    for (var j = 0; j < data.length; j++) {
      if (String(data[j].id) === String(sumBulkQueue[i])) {
        if ((data[j].safety_incident === true) !== check.checked) changed++;
        break;
      }
    }
  }
  var text = 'Pilihan Safety Incident berlaku untuk semua WO terpilih. Pada Approval Final, WO dengan insiden mendapat 0 poin.';
  if (changed) text += ' Pilihan ini mengubah tanda Safety Incident pada ' + changed + ' WO.';
  hint.textContent = text;
}

function sumHandleApproveConfirm() {
  if (!sumBulkAwaitingConsent) {
    confirmApproveWO();
    return;
  }
  var safetyCheck = document.getElementById('approveSafetyCheck');
  if (!safetyCheck || safetyCheck.indeterminate) {
    alert('Pilih satu nilai Safety Incident untuk semua WO sebelum melanjutkan.');
    return;
  }
  sumBulkSafetyIncident = safetyCheck.checked;
  sumBulkAwaitingConsent = false;
  sumBulkRunning = true;
  sumBulkClosingProgrammatically = true;
  closeApproveModal();
  sumBulkClosingProgrammatically = false;
  sumRefreshBulkBar();
  sumApproveNext();
}

function sumStartBulkApproval() {
  if (sumBulkRunning || sumBulkAwaitingConsent) return;
  var checks = document.querySelectorAll('#pendingGrid .sum-wo-check');
  var selected = [];
  for (var i = 0; i < checks.length && selected.length < 50; i++) {
    if (checks[i].checked) selected.push(String(checks[i].getAttribute('data-wo-id')));
  }
  if (!selected.length) return;
  var modal = document.getElementById('approveModal');
  var number = document.getElementById('approveWoNumber');
  var level = document.getElementById('approveLevelText');
  var safetyCheck = document.getElementById('approveSafetyCheck');
  var confirmButton = document.getElementById('approveConfirmBtn');
  if (!modal || !number || !level || !safetyCheck || !confirmButton) {
    alert('Form konfirmasi bulk approval tidak tersedia. Muat ulang halaman sebelum melanjutkan.');
    return;
  }
  sumBulkQueue = selected;
  sumBulkTotal = selected.length;
  sumBulkSucceeded = 0;
  sumBulkAwaitingConsent = true;
  var data = typeof pendingApprovalsData === 'undefined' ? [] : pendingApprovalsData;
  var incidentCount = 0;
  for (var j = 0; j < selected.length; j++) {
    for (var k = 0; k < data.length; k++) {
      if (String(data[k].id) === selected[j]) {
        if (data[k].safety_incident === true) incidentCount++;
        break;
      }
    }
  }
  number.textContent = selected.length + ' WO terpilih';
  level.textContent = 'Konfirmasi satu kali untuk seluruh antrean. Approval tetap diproses berurutan.';
  safetyCheck.checked = incidentCount === selected.length;
  safetyCheck.indeterminate = incidentCount > 0 && incidentCount < selected.length;
  safetyCheck.onchange = sumUpdateBulkSafetyHint;
  confirmButton.disabled = false;
  confirmButton.textContent = '✓ Konfirmasi Bulk Approve';
  sumUpdateBulkSafetyHint();
  var grid = document.getElementById('pendingGrid');
  if (grid) grid.style.pointerEvents = 'none';
  modal.classList.add('show');
}

sumRefreshBulkBar();
`;

const sumToolbar = `<div class="sum-approval-toolbar">
  <button type="button" class="sum-toolbar-button" id="sumExpandAll" onclick="sumToggleAllWoDetails()">Buka Semua Detail</button>
  <button type="button" class="sum-toolbar-button" id="sumSelectAll" onclick="sumToggleAllWoSelection()">Pilih Semua di Halaman Ini</button>
</div>`;

const sumBulkBar = `<div id="sumBulkBar" class="sum-bulk-bar" aria-live="polite">
  <span><b id="sumBulkCount">0</b> WO dipilih</span>
  <div>
    <button type="button" id="sumBulkApprove" onclick="sumStartBulkApproval()" disabled>Approve Terpilih</button>
    <button type="button" onclick="sumClearWoSelection()" class="sum-clear-button">Batal Pilih</button>
  </div>
</div>`;

const sumStyles = `
:root{--primary:#4F633F;--primary-hover:#384B2B;--primary-soft:#F1F4EE;--tertiary-40:#4F633F}
.sum-approval-toolbar{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin:0 0 12px}
.sum-toolbar-button,.sum-detail-toggle{border:1px solid #d7dfd1;background:#fff;color:#405333;border-radius:8px;padding:9px 13px;font-weight:700;cursor:pointer}
.sum-toolbar-button:disabled,.sum-detail-toggle:disabled{opacity:.55;cursor:not-allowed}
#pendingGrid{display:flex!important;flex-direction:column;gap:10px}
#pendingGrid .sum-compact-card{display:grid;grid-template-columns:minmax(175px,.9fr) minmax(0,2.7fr) auto minmax(190px,1.25fr);align-items:center;gap:12px;width:100%;max-width:none;padding:11px 14px;border:1px solid #e3e8e0;border-left:4px solid #4f633f;border-radius:13px;box-shadow:0 2px 6px rgba(27,39,22,.06);transition:border-color .15s,box-shadow .15s}
#pendingGrid .sum-compact-card.sum-selected{border-color:#718866;box-shadow:0 0 0 2px rgba(79,99,63,.12)}
#pendingGrid .sum-compact-card .wo-header{grid-column:1;display:flex;align-items:center;gap:8px;margin:0;padding:0;border:0;min-width:0}
#pendingGrid .sum-compact-card .wo-header-right{align-items:flex-start;gap:5px}
.sum-wo-check{width:18px;height:18px;accent-color:#4f633f;flex:0 0 auto}
.sum-check-wrap{display:flex;align-items:center;justify-content:center;flex:0 0 auto}
.sum-compact-row{grid-column:2;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;min-width:0}
.sum-compact-field{min-width:0;display:flex;flex-direction:column;gap:3px}
.sum-compact-field small{font-size:9px;letter-spacing:.04em;font-weight:800;color:#718096;text-transform:uppercase}
.sum-compact-field strong{font-size:12px;line-height:1.3;color:#202b1c;overflow-wrap:anywhere}
.sum-compact-field span{font-size:11px;line-height:1.3;color:#64748b;overflow-wrap:anywhere}
.sum-detail-toggle{grid-column:3;white-space:nowrap;padding:8px 10px}
#pendingGrid .sum-compact-card .wo-actions{grid-column:4;display:flex;justify-content:flex-end;gap:5px;flex-wrap:wrap;margin:0!important}
#pendingGrid .sum-compact-card .wo-actions .btn{min-height:36px;padding:7px 10px;font-size:12px}
#pendingGrid .sum-compact-card .wo-actions .btn-edit,#pendingGrid .sum-compact-card .wo-actions .btn-approve{background:#4f633f!important;border-color:#4f633f!important;color:#fff!important}
#pendingGrid .sum-compact-card:not(.sum-expanded)>.wo-section,#pendingGrid .sum-compact-card:not(.sum-expanded)>.override-log{display:none!important}
#pendingGrid .sum-compact-card.sum-expanded{display:block;max-width:none}
#pendingGrid .sum-compact-card.sum-expanded .sum-compact-row{margin:12px 0}
#pendingGrid .sum-compact-card.sum-expanded>.wo-section{display:block!important}
#pendingGrid .sum-compact-card.sum-expanded>.override-log{display:block!important}
.sum-bulk-bar{display:none;position:fixed;z-index:1000;left:50%;bottom:16px;transform:translateX(-50%);align-items:center;justify-content:space-between;gap:14px;width:min(760px,calc(100% - 24px));padding:12px 14px;background:#fff;border:1px solid #d9e1d4;border-radius:13px;box-shadow:0 10px 32px rgba(16,24,12,.2)}
.sum-bulk-bar.show{display:flex}
.sum-bulk-bar>span{font-weight:700;color:#35452c;white-space:nowrap}
.sum-bulk-bar>div{display:flex;gap:7px;flex-wrap:wrap}
.sum-bulk-bar button{border:0;border-radius:8px;background:#4f633f;color:white;padding:9px 13px;font-weight:700;cursor:pointer}
.sum-bulk-bar button:disabled{opacity:.55;cursor:not-allowed}
.sum-bulk-bar .sum-clear-button{background:#eef1eb;color:#405333}
@media(max-width:1000px){#pendingGrid .sum-compact-card{grid-template-columns:minmax(150px,.8fr) minmax(0,2fr) auto}#pendingGrid .sum-compact-card .wo-actions{grid-column:1/-1}}
@media(max-width:640px){.sum-approval-toolbar{justify-content:stretch}.sum-toolbar-button{flex:1}.sum-compact-row{grid-column:1/-1;grid-template-columns:1fr 1fr}.sum-detail-toggle{grid-column:1/-1}#pendingGrid .sum-compact-card{grid-template-columns:1fr 1fr;gap:9px;padding:11px}.sum-bulk-bar{align-items:flex-start;flex-direction:column}.sum-bulk-bar>div{width:100%}.sum-bulk-bar button{flex:1}}
`;

function replaceOnce(source, before, after, label) {
  const index = source.indexOf(before);
  if (index < 0 || source.indexOf(before, index + before.length) >= 0) {
    throw new Error('SUM Approval template marker is missing or ambiguous: ' + label);
  }
  return source.slice(0, index) + after + source.slice(index + before.length);
}

function replaceWithin(source, startMarker, endMarker, transform, label) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  if (start < 0 || end < 0) throw new Error('SUM Approval function block not found: ' + label);
  const block = source.slice(start, end);
  return source.slice(0, start) + transform(block) + source.slice(end);
}

export function transformSumApproval(html) {
  if (typeof html !== 'string' || !html) throw new Error('SUM Approval template is empty');
  let output = html;

  const styleEnd = output.lastIndexOf('</style>');
  if (styleEnd < 0) throw new Error('SUM Approval style block not found');
  output = output.slice(0, styleEnd) + sumStyles + output.slice(styleEnd);

  output = replaceOnce(
    output,
    '<div class="wo-grid" id="pendingGrid">',
    sumToolbar + '\n      <div class="wo-grid" id="pendingGrid">',
    'pending grid',
  );
  output = replaceOnce(
    output,
    '<div class="wo-card" data-wo-id="<?= wo.id ?>">',
    '<div class="wo-card sum-compact-card" data-wo-id="<?= wo.id ?>">',
    'pending card',
  );
  output = replaceOnce(
    output,
    'onclick="confirmApproveWO()"',
    'onclick="sumHandleApproveConfirm()"',
    'approval confirm button',
  );

  const cardStart = output.indexOf('<div class="wo-card sum-compact-card"');
  const headerStart = output.indexOf('<div class="wo-header">', cardStart);
  const numberStart = output.indexOf('<div class="wo-number">', headerStart);
  const sectionStart = output.indexOf('<div class="wo-section">', headerStart);
  if (cardStart < 0 || headerStart < 0 || numberStart < 0 || sectionStart < 0) {
    throw new Error('SUM Approval pending card layout changed');
  }

  const checkbox = '<label class="sum-check-wrap" title="Pilih WO"><input type="checkbox" class="sum-wo-check" data-wo-id="<?= wo.id ?>" onchange="sumToggleWoSelection(this)"></label>\n              ';
  output = output.slice(0, numberStart) + checkbox + output.slice(numberStart);
  const adjustedSectionStart = sectionStart + checkbox.length;
  const compactSummary = `<div class="sum-compact-row">
              <div class="sum-compact-field"><small>Unit &amp; lokasi</small><strong><?= wo.unit.unit_name ?></strong><span><?= wo.unit.unit_id ?> · <?= wo.location === 'field' ? 'Field' : 'Workshop' ?></span></div>
              <div class="sum-compact-field"><small>Pekerjaan / komponen</small><strong><?= wo.component.component_name ?></strong><span><?= wo.component.component_no ?> · <?= wo.component.category ?></span></div>
              <div class="sum-compact-field"><small>Durasi &amp; tim</small><strong><?= fmtJam(wo.actual_hours) ?> / target <?= fmtJam(wo.effective_target_hours) ?></strong><span><? if (wo.effective_team && wo.effective_team.length) { ?><?= wo.effective_team[0].mechanic_name ?><? if (wo.effective_team.length > 1) { ?> +<?= wo.effective_team.length - 1 ?><? } ?><? } else { ?>- <? } ?></span></div>
            </div>
            <button type="button" class="sum-detail-toggle" aria-expanded="false" onclick="sumToggleWoDetail(this)">Lihat Detail</button>
            `;
  output = output.slice(0, adjustedSectionStart) + compactSummary + output.slice(adjustedSectionStart);

  output = replaceWithin(
    output,
    'function closeApproveModal() {',
    'function showApprovalOverlay(',
    (block) => replaceOnce(
      block,
      'function closeApproveModal() {\n',
      'function closeApproveModal() {\n      if ((sumBulkRunning || sumBulkAwaitingConsent) && !sumBulkClosingProgrammatically) sumStopBulkApproval();\n',
      'close approve modal',
    ),
    'closeApproveModal',
  );

  output = replaceWithin(
    output,
    'function confirmApproveWO() {',
    'function rejectWO(',
    (block) => {
      let updated = replaceOnce(
        block,
        '          closeApproveModal();',
        '          sumBulkClosingProgrammatically = true;\n          closeApproveModal();\n          sumBulkClosingProgrammatically = false;',
        'approval success modal close',
      );
      const alertStart = updated.indexOf("          if (status === 'pending_supervisor') {");
      const nextAction = updated.indexOf('          if (card) removeCardAndCheck(card);', alertStart);
      if (alertStart < 0 || nextAction < 0) throw new Error('SUM Approval success alert block not found');
      updated = updated.slice(0, alertStart)
        + '          if (!sumBulkRunning) {\n'
        + updated.slice(alertStart, nextAction)
        + '          }\n'
        + updated.slice(nextAction);
      updated = replaceOnce(
        updated,
        '          if (card) removeCardAndCheck(card);',
        '          if (card) removeCardAndCheck(card);\n          sumAfterBulkApprove(woId);',
        'approval success queue advance',
      );
      updated = replaceOnce(
        updated,
        '        } else {\n          delete processedApproveWoIds[woId];',
        '        } else {\n          if (sumBulkRunning) sumStopBulkApproval();\n          delete processedApproveWoIds[woId];',
        'approval response failure',
      );
      updated = replaceOnce(
        updated,
        '        hideApprovalOverlay();\n        delete processedApproveWoIds[woId];',
        '        hideApprovalOverlay();\n        if (sumBulkRunning) sumStopBulkApproval();\n        delete processedApproveWoIds[woId];',
        'approval transport failure',
      );
      return updated;
    },
    'confirmApproveWO',
  );

  output = replaceWithin(
    output,
    'function showSuccessAndRedirect(message) {',
    'function filterApprovedWOs(query) {',
    () => `function showSuccessAndRedirect(message) {
      var old = document.getElementById('successOverlay');
      if (old) old.remove();
      var overlay = document.createElement('div');
      overlay.id = 'successOverlay';
      overlay.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(15,23,42,0.6);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;z-index:99999;';
      overlay.innerHTML = '<style>@keyframes sumSuccessBadgePop{0%{transform:scale(.55);opacity:0}70%{transform:scale(1.08);opacity:1}100%{transform:scale(1)}}@keyframes sumSuccessStroke{to{stroke-dashoffset:0}}@media(prefers-reduced-motion:reduce){.sumSuccessBadge{animation:none!important}.sumSuccessCheck{animation:none!important;stroke-dashoffset:0!important}}</style>' +
        '<div style="background:white;padding:2rem;border-radius:16px;text-align:center;width:90%;max-width:400px;box-shadow:0 25px 50px rgba(0,0,0,0.25);">' +
        '<div class="sumSuccessBadge" role="img" aria-label="Berhasil" style="width:76px;height:76px;background:#10b981;border-radius:50%;display:flex;align-items:center;justify-content:center;margin:0 auto 1rem;animation:sumSuccessBadgePop .55s cubic-bezier(.2,.8,.2,1) both;">' +
        '<svg aria-hidden="true" viewBox="0 0 24 24" style="width:44px;height:44px;fill:none;stroke:white;stroke-width:3;stroke-linecap:round;stroke-linejoin:round;"><path class="sumSuccessCheck" d="M5 12.5l4.5 4.5L19 7" style="stroke-dasharray:24;stroke-dashoffset:24;animation:sumSuccessStroke .35s .2s ease-out forwards;"/></svg>' +
        '</div><div role="status" style="font-size:1.5rem;font-weight:800;color:#0f172a;margin-bottom:.5rem;">Berhasil!</div>' +
        '<p style="margin:0;font-size:.95rem;color:#64748b;line-height:1.5;white-space:pre-line;">' + message + '</p></div>';
      document.body.appendChild(overlay);
      var target = urlWithToken(BASE_URL + '?page=approvals&view=' + currentView);
      setTimeout(function() {
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
        try { window.top.location.href = target; }
        catch (e) { window.location.href = target; }
      }, 3000);
    }

    `,
    'showSuccessAndRedirect',
  );

  const bodyEnd = output.lastIndexOf('</body>');
  if (bodyEnd < 0) throw new Error('SUM Approval body end not found');
  output = output.slice(0, bodyEnd) + sumBulkBar + '\n<script>\n' + SUM_BULK_SCRIPT + '\n</script>\n' + output.slice(bodyEnd);
  return output;
}
