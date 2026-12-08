export const SUM_BULK_SCRIPT = `
var sumBulkQueue = [];
var sumBulkRunning = false;
var sumBulkAwaitingConsent = false;
var sumBulkClosingProgrammatically = false;
var sumBulkTotal = 0;
var sumBulkSucceeded = 0;
var sumBulkFailed = 0;
var sumBulkStopped = false;
var sumBulkSafetyIncident = false;
var sumApprovalDateMode = 'all';

function sumEscapeHtml(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function sumMakassarDateKey(value) {
  var date = value instanceof Date ? value : new Date(value);
  if (isNaN(date.getTime())) return '';
  var parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  var result = {};
  for (var i = 0; i < parts.length; i++) result[parts[i].type] = parts[i].value;
  return result.year + '-' + result.month + '-' + result.day;
}

function sumVisibleApprovalCards() {
  return document.querySelectorAll('#pendingGrid .sum-compact-card:not(.sum-date-hidden)');
}

function sumSetApprovalDateFilter(mode) {
  if ((mode !== 'today' && mode !== 'all') || sumBulkRunning || sumBulkAwaitingConsent) return;
  if (sumApprovalDateMode !== mode) sumClearWoSelection();
  sumApprovalDateMode = mode;

  var today = sumMakassarDateKey(new Date());
  var cards = document.querySelectorAll('#pendingGrid .sum-compact-card');
  var todayCount = 0;
  for (var i = 0; i < cards.length; i++) {
    var isToday = !!today && sumMakassarDateKey(cards[i].getAttribute('data-created-at')) === today;
    if (isToday) todayCount++;
    cards[i].classList.toggle('sum-date-hidden', mode === 'today' && !isToday);
  }

  var todayCountElement = document.getElementById('sumTodayCount');
  var allCountElement = document.getElementById('sumAllCount');
  var todayButton = document.getElementById('sumFilterToday');
  var allButton = document.getElementById('sumFilterAll');
  var empty = document.getElementById('sumTodayEmpty');
  if (todayCountElement) todayCountElement.textContent = String(todayCount);
  if (allCountElement) allCountElement.textContent = String(cards.length);
  if (todayButton) {
    todayButton.setAttribute('aria-pressed', mode === 'today' ? 'true' : 'false');
    todayButton.disabled = sumBulkRunning || sumBulkAwaitingConsent;
  }
  if (allButton) {
    allButton.setAttribute('aria-pressed', mode === 'all' ? 'true' : 'false');
    allButton.disabled = sumBulkRunning || sumBulkAwaitingConsent;
  }
  if (empty) empty.hidden = mode !== 'today' || todayCount > 0;
  sumRefreshBulkBar();
  sumRefreshExpandAllButton();
}

function sumRefreshBulkBar() {
  var checks = document.querySelectorAll('#pendingGrid .sum-compact-card:not(.sum-date-hidden) .sum-wo-check');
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
    var allSelected = checks.length > 0 && selected >= checks.length;
    selectAll.textContent = allSelected ? 'Batal Pilih Semua' : 'Pilih Semua di Halaman Ini';
  }
  if (expandAll) expandAll.disabled = sumBulkRunning || checks.length === 0;
  var todayButton = document.getElementById('sumFilterToday');
  var allButton = document.getElementById('sumFilterAll');
  if (todayButton) todayButton.disabled = sumBulkRunning || sumBulkAwaitingConsent;
  if (allButton) allButton.disabled = sumBulkRunning || sumBulkAwaitingConsent;
}

function sumToggleWoSelection(input) {
  if (sumBulkRunning) return;
  var card = input.closest('.sum-compact-card');
  if (card) card.classList.toggle('sum-selected', input.checked);
  sumRefreshBulkBar();
}

function sumToggleAllWoSelection() {
  if (sumBulkRunning) return;
  var checks = document.querySelectorAll('#pendingGrid .sum-compact-card:not(.sum-date-hidden) .sum-wo-check');
  var selected = 0;
  for (var i = 0; i < checks.length; i++) if (checks[i].checked) selected++;
  var shouldSelect = selected < checks.length;
  for (var j = 0; j < checks.length; j++) {
    checks[j].checked = shouldSelect;
    var card = checks[j].closest('.sum-compact-card');
    if (card) card.classList.toggle('sum-selected', checks[j].checked);
  }
  sumRefreshBulkBar();
}

function sumClearWoSelection() {
  if (sumBulkRunning) return;
  var checks = document.querySelectorAll('#pendingGrid .sum-compact-card:not(.sum-date-hidden) .sum-wo-check');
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
  var cards = sumVisibleApprovalCards();
  var allExpanded = cards.length > 0;
  for (var i = 0; i < cards.length; i++) {
    if (!cards[i].classList.contains('sum-expanded')) { allExpanded = false; break; }
  }
  var button = document.getElementById('sumExpandAll');
  if (button) button.textContent = allExpanded ? 'Tutup Semua Detail' : 'Buka Semua Detail';
}

function sumToggleAllWoDetails() {
  if (sumBulkRunning) return;
  var cards = sumVisibleApprovalCards();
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

function sumBulkUpdateModalProgress(currentLabel) {
  var done = sumBulkSucceeded + sumBulkFailed;
  var pct = sumBulkTotal > 0 ? Math.round((done / sumBulkTotal) * 100) : 0;
  var fill = document.getElementById('sumBulkProgressFill');
  var status = document.getElementById('sumBulkProgressStatus');
  if (fill) fill.style.width = pct + '%';
  if (status) {
    if (sumBulkRunning && currentLabel) {
      status.textContent = 'Memproses ' + (done + 1) + ' dari ' + sumBulkTotal + ': ' + currentLabel + '...';
    } else {
      status.innerHTML = '✅ <b>Selesai!</b> ' + sumBulkSucceeded + ' berhasil disetujui' + (sumBulkFailed > 0 ? ', ' + sumBulkFailed + ' gagal.' : '.');
    }
  }
}

function sumBulkMarkLog(woId, ok, msg) {
  var el = document.getElementById('sum_bulk_log_' + woId);
  if (!el) return;
  var label = el.getAttribute('data-wo-label') || woId;
  el.className = 'sum-bulk-log-item ' + (ok ? 'ok' : 'fail');
  el.innerHTML = '<span>' + (ok ? '✅ ' : '❌ ') + sumEscapeHtml(label) + '</span><span>' + sumEscapeHtml(msg || (ok ? 'Berhasil ✓' : 'Gagal')) + '</span>';
}

function sumFinishBulkProgress() {
  sumBulkRunning = false;
  sumBulkQueue = [];
  var grid = document.getElementById('pendingGrid');
  if (grid) grid.style.pointerEvents = '';
  sumBulkUpdateModalProgress('');
  var stopBtn = document.getElementById('sumBulkStopBtn');
  var doneBtn = document.getElementById('sumBulkDoneBtn');
  if (stopBtn) stopBtn.style.display = 'none';
  if (doneBtn) doneBtn.style.display = 'inline-flex';
  sumRefreshBulkBar();
}

function sumStopBulkApproval() {
  sumBulkStopped = true;
  sumBulkQueue = [];
  sumBulkRunning = false;
  sumBulkAwaitingConsent = false;
  sumBulkSafetyIncident = false;
  var grid = document.getElementById('pendingGrid');
  if (grid) grid.style.pointerEvents = '';
  var stopBtn = document.getElementById('sumBulkStopBtn');
  var doneBtn = document.getElementById('sumBulkDoneBtn');
  if (stopBtn) stopBtn.style.display = 'none';
  if (doneBtn) doneBtn.style.display = 'inline-flex';
  sumBulkUpdateModalProgress('');
  sumRefreshBulkBar();
}

function sumApproveNext() {
  if (!sumBulkRunning || sumBulkStopped) return;
  if (!sumBulkQueue.length) {
    sumFinishBulkProgress();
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
  var label = (wo && wo.wo_number) ? wo.wo_number : woId;
  var logEl = document.getElementById('sum_bulk_log_' + woId);
  if (logEl) {
    logEl.className = 'sum-bulk-log-item active';
    logEl.innerHTML = '<span>⏳ ' + sumEscapeHtml(label) + '</span><span>Memproses...</span>';
    try { logEl.scrollIntoView({ block: 'nearest' }); } catch (e) {}
  }
  sumBulkUpdateModalProgress(label);
  var button = card ? card.querySelector('.btn-approve') : null;
  if (!wo || !button) {
    sumBulkQueue.shift();
    sumBulkFailed++;
    sumBulkMarkLog(woId, false, 'WO tidak ditemukan');
    setTimeout(sumApproveNext, 120);
    return;
  }
  if (processedApproveWoIds[woId]) {
    sumBulkQueue.shift();
    sumBulkFailed++;
    sumBulkMarkLog(woId, false, 'Sudah diproses');
    setTimeout(sumApproveNext, 120);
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
    sumBulkMarkLog(woId, true, 'Berhasil ✓');
  }
  setTimeout(function() {
    sumRefreshBulkBar();
    sumApproveNext();
  }, 250);
}

function sumAfterBulkFail(woId, errMsg) {
  if (!sumBulkRunning) return;
  if (sumBulkQueue.length && String(sumBulkQueue[0]) === String(woId)) {
    sumBulkQueue.shift();
    sumBulkFailed++;
    sumBulkMarkLog(woId, false, errMsg || 'Gagal diproses');
  }
  setTimeout(function() {
    sumRefreshBulkBar();
    sumApproveNext();
  }, 250);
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
  sumBulkStopped = false;
  sumBulkSucceeded = 0;
  sumBulkFailed = 0;
  sumBulkClosingProgrammatically = true;
  closeApproveModal();
  sumBulkClosingProgrammatically = false;
  var pModal = document.getElementById('sumBulkProgressModal');
  var logList = document.getElementById('sumBulkLogList');
  var stopBtn = document.getElementById('sumBulkStopBtn');
  var doneBtn = document.getElementById('sumBulkDoneBtn');
  if (logList) {
    var data = typeof pendingApprovalsData === 'undefined' ? [] : pendingApprovalsData;
    var byId = {};
    for (var di = 0; di < data.length; di++) byId[String(data[di].id)] = data[di];
    var html = '';
    for (var qi = 0; qi < sumBulkQueue.length; qi++) {
      var qid = String(sumBulkQueue[qi]);
      var qLabel = (byId[qid] && byId[qid].wo_number) ? byId[qid].wo_number : qid;
      html += '<div class="sum-bulk-log-item" id="sum_bulk_log_' + sumEscapeHtml(qid) + '" data-wo-label="' + sumEscapeHtml(qLabel) + '"><span>• ' + sumEscapeHtml(qLabel) + '</span><span>Menunggu...</span></div>';
    }
    logList.innerHTML = html;
  }
  if (stopBtn) stopBtn.style.display = 'inline-flex';
  if (doneBtn) doneBtn.style.display = 'none';
  if (pModal) pModal.classList.add('show');
  sumRefreshBulkBar();
  sumApproveNext();
}

function sumStartBulkApproval() {
  if (sumBulkRunning || sumBulkAwaitingConsent) return;
  var checks = document.querySelectorAll('#pendingGrid .sum-compact-card:not(.sum-date-hidden) .sum-wo-check');
  var selected = [];
  for (var i = 0; i < checks.length; i++) {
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
sumSetApprovalDateFilter('today');
`;

const sumToolbar = `<div class="sum-approval-toolbar">
  <div class="sum-date-filter" role="group" aria-label="Filter tanggal WO pending">
    <button type="button" class="sum-toolbar-button" id="sumFilterToday" aria-pressed="true" onclick="sumSetApprovalDateFilter('today')">Masuk hari ini (<span id="sumTodayCount">0</span>)</button>
    <button type="button" class="sum-toolbar-button" id="sumFilterAll" aria-pressed="false" onclick="sumSetApprovalDateFilter('all')">Semua dimuat (<span id="sumAllCount">0</span>)</button>
  </div>
  <div class="sum-approval-actions">
    <button type="button" class="sum-toolbar-button" id="sumExpandAll" onclick="sumToggleAllWoDetails()">📂 Buka Semua Detail</button>
    <button type="button" class="sum-toolbar-button" id="sumSelectAll" onclick="sumToggleAllWoSelection()">☑️ Pilih Semua di Halaman Ini</button>
  </div>
</div>`;

const sumBulkBar = `<div id="sumBulkBar" class="sum-bulk-bar" aria-live="polite">
  <span><b id="sumBulkCount">0</b> WO dipilih</span>
  <div>
    <button type="button" id="sumBulkApprove" onclick="sumStartBulkApproval()" disabled>Approve Terpilih</button>
    <button type="button" onclick="sumClearWoSelection()" class="sum-clear-button">Batal Pilih</button>
  </div>
</div>
<div id="sumBulkProgressModal" class="sum-bulk-modal-bg">
  <div class="sum-bulk-modal">
    <h3 style="margin:0 0 12px;font-size:1.15rem;color:#0f172a;">⏳ Memproses Approve Massal</h3>
    <div id="sumBulkProgressStatus" style="font-size:0.9rem;color:#334155;margin-bottom:10px;font-weight:600;">Menyiapkan antrean...</div>
    <div class="sum-bulk-progress-track"><div id="sumBulkProgressFill" class="sum-bulk-progress-fill"></div></div>
    <div style="font-size:0.72rem;font-weight:700;color:#64748b;letter-spacing:.04em;margin:12px 0 6px;text-transform:uppercase;">Status Pemrosesan Realtime:</div>
    <div id="sumBulkLogList" class="sum-bulk-log-list"></div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;">
      <button type="button" id="sumBulkStopBtn" class="sum-bulk-btn-stop" onclick="sumStopBulkApproval()">Hentikan Antrean</button>
      <button type="button" id="sumBulkDoneBtn" class="sum-bulk-btn-done" style="display:none;" onclick="window.location.reload()">✓ Selesai &amp; Segarkan</button>
    </div>
  </div>
</div>`;

const sumStyles = `
:root{--primary:#1e40af;--primary-hover:#1d4ed8;--primary-soft:#eff6ff;--tertiary-40:#1e40af}
.sum-approval-toolbar{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 14px}
.sum-date-filter,.sum-approval-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.sum-toolbar-button,.sum-detail-toggle{border:1px solid #cbd5e1;background:#fff;color:#1e3a8a;border-radius:10px;padding:8px 13px;font-size:13px;font-weight:600;cursor:pointer;transition:all .15s}
.sum-toolbar-button:hover,.sum-detail-toggle:hover{background:#eff6ff;border-color:#93c5fd}
.sum-toolbar-button[aria-pressed="true"]{background:#1e40af;color:#fff;border-color:#1e40af}
.sum-toolbar-button:disabled,.sum-detail-toggle:disabled{opacity:.55;cursor:not-allowed}
#pendingGrid{display:flex!important;flex-direction:column;gap:10px}
#pendingGrid .sum-compact-card{display:grid;grid-template-columns:minmax(195px,1fr) minmax(0,2.7fr) auto auto;align-items:center;gap:12px;width:100%;max-width:none;padding:12px 16px;background:#fff;border:1px solid #e2e8f0;border-radius:14px;box-shadow:0 1px 3px rgba(15,23,42,.04);transition:border-color .15s,box-shadow .15s}
#pendingGrid .sum-compact-card:hover{border-color:#93c5fd;box-shadow:0 4px 12px rgba(30,64,175,.08)}
#pendingGrid .sum-compact-card.sum-date-hidden{display:none!important}
.sum-today-empty{margin:0 0 12px;padding:12px 14px;border:1px solid #dbeafe;border-radius:10px;background:#eff6ff;color:#1e3a8a}
.sum-today-empty[hidden]{display:none!important}
#pendingGrid .sum-compact-card.sum-selected{border-color:#2563eb;background:#f8fbff;box-shadow:0 0 0 2px rgba(37,99,235,.15)}
#pendingGrid .sum-compact-card .wo-header{grid-column:1;grid-row:1;display:grid;grid-template-columns:22px minmax(0,1fr);align-items:center;column-gap:10px;row-gap:3px;margin:0;padding:0;border:0;min-width:0}
#pendingGrid .sum-compact-card .sum-check-wrap{grid-column:1;grid-row:1/span 3;align-self:center}
#pendingGrid .sum-compact-card .wo-number{grid-column:2;grid-row:1;font-size:0.93rem;font-weight:700;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#pendingGrid .sum-compact-card .sum-wo-time{grid-column:2;grid-row:2;font-size:11px;color:#64748b;display:flex;align-items:center;gap:4px}
#pendingGrid .sum-compact-card .wo-header-right{grid-column:2;grid-row:3;display:flex;flex-direction:row;flex-wrap:wrap;align-items:center;gap:4px;margin-top:2px}
#pendingGrid .sum-compact-card .status-badge{padding:2px 8px;font-size:11px;border-radius:999px}
#pendingGrid .sum-compact-card .timeliness-badge{padding:2px 7px;font-size:10px;border-radius:999px}
.sum-wo-check{width:18px;height:18px;accent-color:#1e40af;flex:0 0 auto;cursor:pointer}
.sum-check-wrap{display:flex;align-items:center;justify-content:center;flex:0 0 auto}
.sum-compact-row{grid-column:2;grid-row:1;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;min-width:0}
.sum-compact-field{min-width:0;display:flex;flex-direction:column;gap:3px}
.sum-compact-field small{font-size:10px;letter-spacing:.04em;font-weight:700;color:#64748b;text-transform:uppercase}
.sum-compact-field strong{font-size:13px;line-height:1.3;color:#0f172a;overflow-wrap:anywhere}
.sum-compact-field span{font-size:11.5px;line-height:1.3;color:#64748b;overflow-wrap:anywhere}
.sum-loc-pill{display:inline-flex;align-items:center;gap:3px;width:fit-content;padding:1px 7px;border-radius:999px;font-size:10px;font-weight:700;text-transform:uppercase}
.sum-loc-field{background:#fef9c3;color:#854d0e}
.sum-loc-workshop{background:#e0f2fe;color:#0369a1}
.sum-detail-toggle{grid-column:3;grid-row:1;white-space:nowrap;padding:8px 12px;font-size:12.5px}
#pendingGrid .sum-compact-card .wo-actions{grid-column:4;grid-row:1;display:flex;align-items:center;justify-content:flex-end;gap:6px;flex-wrap:nowrap;margin:0!important;padding:0!important;border:0!important}
#pendingGrid .sum-compact-card .wo-actions .btn{min-height:36px;padding:7px 11px;font-size:12.5px;border-radius:9px;flex:0 0 auto!important;display:inline-flex;align-items:center;justify-content:center;gap:4px}
#pendingGrid .sum-compact-card .wo-actions .btn-approve{order:1;background:#1e40af!important;color:#fff!important;padding:7px 14px;font-weight:700}
#pendingGrid .sum-compact-card .wo-actions .btn-approve:hover:not(:disabled){background:#1d4ed8!important}
#pendingGrid .sum-compact-card .wo-actions .btn-edit{order:2;background:#f59e0b!important;color:#fff!important;width:36px;padding:0}
#pendingGrid .sum-compact-card .wo-actions .btn-cancel-wo{order:3;background:#64748b!important;color:#fff!important;width:36px;padding:0}
#pendingGrid .sum-compact-card .wo-actions .btn-reject{order:4;background:#ef4444!important;color:#fff!important;width:36px;padding:0}
#pendingGrid .sum-compact-card .sum-expired-strip{grid-column:1/-1;grid-row:2;display:flex;align-items:center;justify-content:space-between;gap:10px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;padding:7px 12px;border-radius:10px;font-size:12px;font-weight:700}
#pendingGrid .sum-compact-card .sum-expired-strip .btn{background:#ef4444;color:#fff;padding:6px 12px;font-size:12px;border-radius:8px;white-space:nowrap;width:auto!important;margin:0!important}
#pendingGrid .sum-compact-card:not(.sum-expanded)>.wo-section,#pendingGrid .sum-compact-card:not(.sum-expanded)>.override-log{display:none!important}
#pendingGrid .sum-compact-card.sum-expanded{display:block;max-width:none}
#pendingGrid .sum-compact-card.sum-expanded .sum-compact-row{margin:12px 0}
#pendingGrid .sum-compact-card.sum-expanded .wo-actions{margin-top:12px!important;padding-top:12px!important;border-top:1px solid #e2e8f0!important}
#pendingGrid .sum-compact-card.sum-expanded>.wo-section{display:block!important}
#pendingGrid .sum-compact-card.sum-expanded>.override-log{display:block!important}
.sum-bulk-bar{display:none;position:fixed;z-index:1000;left:50%;bottom:16px;transform:translateX(-50%);align-items:center;justify-content:space-between;gap:14px;width:min(760px,calc(100% - 24px));padding:12px 16px;background:#0f172a;color:#fff;border:1px solid #1e293b;border-radius:14px;box-shadow:0 12px 32px rgba(15,23,42,.35)}
.sum-bulk-bar.show{display:flex}
.sum-bulk-bar>span{font-weight:700;color:#f8fafc;white-space:nowrap}
.sum-bulk-bar>div{display:flex;gap:8px;flex-wrap:wrap}
.sum-bulk-bar button{border:0;border-radius:9px;background:#2563eb;color:#fff;padding:9px 15px;font-weight:700;cursor:pointer}
.sum-bulk-bar button:disabled{opacity:.55;cursor:not-allowed}
.sum-bulk-bar .sum-clear-button{background:#334155;color:#e2e8f0}
.sum-bulk-modal-bg{display:none;position:fixed;inset:0;background:rgba(15,23,42,.6);backdrop-filter:blur(3px);z-index:10000;align-items:center;justify-content:center;padding:16px}
.sum-bulk-modal-bg.show{display:flex}
.sum-bulk-modal{background:#fff;border-radius:16px;width:100%;max-width:520px;padding:22px;box-shadow:0 24px 48px rgba(15,23,42,.25)}
.sum-bulk-progress-track{height:10px;background:#e2e8f0;border-radius:999px;overflow:hidden}
.sum-bulk-progress-fill{height:100%;width:0%;background:linear-gradient(90deg,#f59e0b,#10b981);transition:width .25s ease}
.sum-bulk-log-list{max-height:240px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;padding:6px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc}
.sum-bulk-log-item{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:7px 10px;border-radius:8px;font-size:12.5px;background:#fff;border:1px solid #e2e8f0;color:#475569}
.sum-bulk-log-item.active{background:#fffbeb;border-color:#fde68a;color:#92400e;font-weight:600}
.sum-bulk-log-item.ok{background:#f0fdf4;border-color:#bbf7d0;color:#166534}
.sum-bulk-log-item.fail{background:#fef2f2;border-color:#fecaca;color:#991b1b}
.sum-bulk-btn-stop{background:#e2e8f0;color:#1e293b;border:0;border-radius:9px;padding:9px 14px;font-weight:700;cursor:pointer}
.sum-bulk-btn-done{background:#1e40af;color:#fff;border:0;border-radius:9px;padding:9px 16px;font-weight:700;cursor:pointer}
@media(max-width:1100px){#pendingGrid .sum-compact-card{grid-template-columns:minmax(165px,.9fr) minmax(0,2fr) auto}#pendingGrid .sum-compact-card .wo-actions{grid-column:1/-1}}
@media(max-width:640px){.sum-approval-toolbar{justify-content:stretch;flex-direction:column}.sum-date-filter,.sum-approval-actions{width:100%}.sum-toolbar-button{flex:1}.sum-compact-row{grid-column:1/-1;grid-template-columns:1fr 1fr}.sum-detail-toggle{grid-column:1/-1}#pendingGrid .sum-compact-card{grid-template-columns:1fr 1fr;gap:9px;padding:11px}.sum-bulk-bar{align-items:flex-start;flex-direction:column}.sum-bulk-bar>div{width:100%}.sum-bulk-bar button{flex:1}}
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
    sumToolbar + '\n      <div class="sum-today-empty" id="sumTodayEmpty" hidden>Belum ada WO masuk hari ini. WO pending sebelumnya tetap tersedia pada daftar yang dimuat.</div>\n      <div class="wo-grid" id="pendingGrid">',
    'pending grid',
  );
  output = replaceOnce(
    output,
    '<div class="wo-card" data-wo-id="<?= wo.id ?>">',
    '<div class="wo-card sum-compact-card" data-wo-id="<?= wo.id ?>" data-created-at="<?= wo.created_at ?>">',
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
              <div class="sum-compact-field"><small>Unit &amp; lokasi</small><strong><?= wo.location === 'field' ? '🚜' : '🏭' ?> <?= wo.unit.unit_name ?> <span style="font-weight:400;color:#64748b;">(<?= wo.unit.unit_id ?>)</span></strong><span class="sum-loc-pill <?= wo.location === 'field' ? 'sum-loc-field' : 'sum-loc-workshop' ?>"><?= wo.location === 'field' ? '🚜 LAPANGAN' : '🏭 BENGKEL' ?></span></div>
              <div class="sum-compact-field"><small>Pekerjaan / komponen</small><strong><?= wo.component.component_name ?></strong><span><?= wo.component.category ?> · No: <?= wo.component.component_no ?></span></div>
              <div class="sum-compact-field"><small>Durasi &amp; tim</small><strong>⏱️ <?= fmtJam(wo.actual_hours) ?> <span style="font-weight:400;color:#64748b;">/ tgt <?= fmtJam(wo.effective_target_hours) ?></span></strong><span>👥 <? if (wo.effective_team && wo.effective_team.length) { ?><?= wo.effective_team[0].mechanic_name ?><? if (wo.effective_team.length > 1) { ?> +<?= wo.effective_team.length - 1 ?> org<? } ?><? } else { ?>-<? } ?></span></div>
            </div>
            <button type="button" class="sum-detail-toggle" aria-expanded="false" onclick="sumToggleWoDetail(this)">👁 Lihat Detail</button>
            `;
  output = output.slice(0, adjustedSectionStart) + compactSummary + output.slice(adjustedSectionStart);

  output = replaceOnce(
    output,
    '<div class="wo-number"><?= wo.wo_number ?></div>',
    '<div class="wo-number"><?= wo.wo_number ?></div>\n              <div class="sum-wo-time">🕒 <?= wo.created_at ? Utilities.formatDate(new Date(wo.created_at), Session.getScriptTimeZone(), \'dd MMM yyyy HH:mm\') : \'-\' ?></div>',
    'wo created timestamp',
  );

  output = replaceOnce(
    output,
    '<button class="btn btn-edit" onclick="openEditModal(\'<?= wo.id ?>\')" title="Edit Override (base/target/tim mekanik)">✏️ Override</button>',
    '<button class="btn btn-edit" onclick="openEditModal(\'<?= wo.id ?>\')" title="Edit Override (base/target/tim mekanik)">✏️</button>',
    'compact edit button',
  );
  output = replaceOnce(
    output,
    '<button class="btn btn-cancel-wo" onclick="openCancelModal(\'<?= wo.id ?>\', \'<?= wo.wo_number ?>\', \'<?= wo.status ?>\', false)" title="Cancel WO">🚫 Cancel</button>',
    '<button class="btn btn-cancel-wo" onclick="openCancelModal(\'<?= wo.id ?>\', \'<?= wo.wo_number ?>\', \'<?= wo.status ?>\', false)" title="Cancel WO">🚫</button>',
    'compact cancel button',
  );
  output = replaceOnce(
    output,
    '<button class="btn btn-reject" onclick="rejectWO(\'<?= wo.id ?>\', \'<?= wo.status ?>\', this)">✗ Reject</button>',
    '<button class="btn btn-reject" onclick="rejectWO(\'<?= wo.id ?>\', \'<?= wo.status ?>\', this)" title="Reject WO">✗</button>',
    'compact reject button',
  );
  output = replaceOnce(
    output,
    '<div style="background:#fee2e2;border:1px solid #fca5a5;color:#991b1b;padding:8px 12px;border-radius:8px;margin-bottom:12px;font-weight:700;font-size:12px;text-align:center;">\n                ⚠️ WO EXPIRED DILAPORKAN MEKANIK (>12 jam)\n              </div>\n              <button class="btn" onclick="openWOAction(\'<?= wo.id ?>\', this)" style="width:100%;margin-bottom:12px;background:#ef4444;color:white;font-weight:700;padding:10px;border:none;border-radius:8px;cursor:pointer;">🔓 Open WO (Buka Kembali)</button>',
    '<div class="sum-expired-strip"><span>⚠️ WO EXPIRED DILAPORKAN MEKANIK (&gt;12 jam)</span><button class="btn" onclick="openWOAction(\'<?= wo.id ?>\', this)">🔓 Open WO (Buka Kembali)</button></div>',
    'compact expired strip',
  );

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
        '        } else {\n          delete processedApproveWoIds[woId];\n          if (sumBulkRunning) { sumAfterBulkFail(woId, (r && r.error && r.error.message) ? r.error.message : "Gagal diproses"); return; }',
        'approval response failure',
      );
      updated = replaceOnce(
        updated,
        '        hideApprovalOverlay();\n        delete processedApproveWoIds[woId];',
        '        hideApprovalOverlay();\n        delete processedApproveWoIds[woId];\n        if (sumBulkRunning) { sumAfterBulkFail(woId, (e && e.message) ? e.message : "Koneksi terputus"); return; }',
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
