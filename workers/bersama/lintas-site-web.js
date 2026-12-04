/**
 * Penggabungan dan penyuntikan UI Lintas-Site untuk MAR Web (`GET /web`, `POST /web/run`).
 * Hanya aktif untuk pengguna yang memiliki >1 site di `public.akses_lintas_rumah`.
 */

function escHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function temukanPenutupDiv(html, indexBukaTag) {
  const awalIsi = html.indexOf('>', indexBukaTag);
  if (awalIsi === -1) return null;
  let kedalaman = 1;
  const re = /<\/?div\b[^>]*>/gi;
  re.lastIndex = awalIsi + 1;
  let m;
  while ((m = re.exec(html)) !== null) {
    if (m[0].slice(0, 2).toLowerCase() === '</') {
      kedalaman--;
      if (kedalaman === 0) {
        return {
          start: indexBukaTag,
          innerStart: awalIsi + 1,
          innerEnd: m.index,
          end: m.index + m[0].length,
        };
      }
    } else {
      kedalaman++;
    }
  }
  return null;
}

function ekstrakBlokDivDenganRegex(html, regexBuka) {
  const m = regexBuka.exec(html);
  if (!m) return null;
  return temukanPenutupDiv(html, m.index);
}

export function ekstrakSemuaKartuWo(html) {
  const kartu = [];
  const re = /<div\b[^>]*class=["'][^"']*\bwo-card\b[^"']*["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const blok = temukanPenutupDiv(html, m.index);
    if (!blok) break;
    kartu.push(html.slice(blok.start, blok.end));
    re.lastIndex = blok.end;
  }
  return kartu;
}

function ekstrakWoIdDariKartu(cardHtml) {
  const mAttr = /\bdata-wo-id=["']([^"']+)["']/i.exec(cardHtml);
  if (mAttr) return mAttr[1];
  const mFn = /\b(?:approveWO|rejectWO|kembalikanWO|approveTransferWo|rejectTransferWo|openCancelModal|openEditModal|openApproveModal|getWODetails)\s*\(\s*['"]([^'"]+)['"]/i.exec(cardHtml);
  if (mFn) return mFn[1];
  const mId = /\bid=["'](?:wo_card_|card_th_|card_bp_|trTarget_)([^"']+)["']/i.exec(cardHtml);
  return mId ? mId[1] : '';
}

function sisipkanSebelumTutupDivBlok(html, regexBuka, sisipan) {
  const blok = ekstrakBlokDivDenganRegex(html, regexBuka);
  if (!blok) return { diubah: false, html };
  return {
    diubah: true,
    html: html.slice(0, blok.innerEnd) + sisipan + html.slice(blok.innerEnd),
  };
}

function tandaiKartuDenganSite(cardHtml, siteKode, siteLabel, woSiteMap) {
  const woId = ekstrakWoIdDariKartu(cardHtml);
  if (woId) woSiteMap[woId] = siteKode;

  let hasil = cardHtml.replace(/^<div\b([^>]*)>/i, (full, attrs) => {
    if (/\bdata-site=/i.test(attrs)) return full;
    return `<div${attrs} data-site="${escHtml(siteKode)}">`;
  });

  const badge = `<span class="badge-site badge-site-${escHtml(siteKode)}" data-site="${escHtml(siteKode)}">📍 ${escHtml(siteLabel)}</span>`;
  let res = sisipkanSebelumTutupDivBlok(hasil, /<div\b[^>]*class=["'][^"']*\bwo-row-badges\b[^"']*["'][^>]*>/i, badge);
  if (res.diubah) return res.html;

  res = sisipkanSebelumTutupDivBlok(hasil, /<div\b[^>]*class=["'][^"']*\bwo-header-right\b[^"']*["'][^>]*>/i, badge);
  if (res.diubah) return res.html;

  res = sisipkanSebelumTutupDivBlok(hasil, /<div\b[^>]*class=["'][^"']*\bwo-header\b[^"']*["'][^>]*>/i, badge);
  return res.diubah ? res.html : hasil;
}

function ekstrakVarJson(html, namaVar) {
  const re = new RegExp(`\\bvar\\s+${namaVar}\\s*=\\s*`);
  const m = re.exec(html);
  if (!m) return null;
  let i = m.index + m[0].length;
  while (i < html.length && /\s/.test(html[i])) i++;
  const buka = html[i];
  if (buka !== '[' && buka !== '{') return null;
  const tutup = buka === '[' ? ']' : '}';
  let kedalaman = 0;
  let dalamString = false;
  let lepas = false;
  for (let p = i; p < html.length; p++) {
    const ch = html[p];
    if (lepas) { lepas = false; continue; }
    if (dalamString) {
      if (ch === '\\') { lepas = true; continue; }
      if (ch === '"') dalamString = false;
      continue;
    }
    if (ch === '"') { dalamString = true; continue; }
    if (ch === buka) kedalaman++;
    else if (ch === tutup) {
      kedalaman--;
      if (kedalaman === 0) {
        try {
          return JSON.parse(html.slice(i, p + 1));
        } catch (_) {
          return null;
        }
      }
    }
  }
  return null;
}

function ekstrakSectionCount(html) {
  const m = /<span\b[^>]*class=["'][^"']*\bsection-count\b[^"']*["'][^>]*>\s*(\d+)\s*<\/span>/i.exec(html);
  return m ? Number(m[1]) : null;
}

function ekstrakPendingTabCount(html) {
  const m = /<a\b[^>]*view=pending[^>]*>[\s\S]*?<span[^>]*>\s*(\d+)\s*<\/span>[\s\S]*?<\/a>/i.exec(html);
  return m ? Number(m[1]) : 0;
}

function gayaLintasSiteCss() {
  return `<style id="abadi-lintas-site-css">
  .badge-site {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.68rem;
    font-weight: 700;
    padding: 0.18rem 0.55rem;
    border-radius: 9999px;
    background: #fef3c7;
    color: #92400e;
    border: 1px solid #fcd34d;
    white-space: nowrap;
    letter-spacing: 0.01em;
  }
  .badge-site-kmbbupr {
    background: #dcfce7;
    color: #166534;
    border-color: #86efac;
  }
  .badge-site-kmbprojek {
    background: #dbeafe;
    color: #1e40af;
    border-color: #93c5fd;
  }
  .abadi-site-filter-bar, .abadi-site-switcher {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    margin: 0.75rem 0 1rem;
    padding: 0.6rem 0.85rem;
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 10px;
  }
  .abadi-site-switcher-label {
    font-size: 0.78rem;
    font-weight: 700;
    color: #475569;
    margin-right: 0.25rem;
  }
  .abadi-site-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.35rem 0.8rem;
    border-radius: 9999px;
    border: 1px solid #cbd5e1;
    background: #ffffff;
    color: #334155;
    font-size: 0.8rem;
    font-weight: 600;
    cursor: pointer;
    text-decoration: none;
    transition: all 0.15s ease;
  }
  .abadi-site-pill:hover { border-color: #64748b; background: #f1f5f9; }
  .abadi-site-pill.active {
    background: #0f172a;
    color: #ffffff;
    border-color: #0f172a;
  }
</style>`;
}

function sisipkanSetelahNavAtauContainer(html, fragmen) {
  const mContainer = /<div\b[^>]*class=["'][^"']*\b(?:container|main-container)\b[^"']*["'][^>]*>/i.exec(html);
  if (mContainer) {
    const pos = mContainer.index + mContainer[0].length;
    return html.slice(0, pos) + '\n' + fragmen + '\n' + html.slice(pos);
  }
  const mNav = /<\/nav>/i.exec(html);
  if (mNav) {
    const pos = mNav.index + mNav[0].length;
    return html.slice(0, pos) + '\n' + fragmen + '\n' + html.slice(pos);
  }
  const mBody = /<body[^>]*>/i.exec(html);
  if (mBody) {
    const pos = mBody.index + mBody[0].length;
    return html.slice(0, pos) + '\n' + fragmen + '\n' + html.slice(pos);
  }
  return fragmen + '\n' + html;
}

function temukanGridUtama(html, view) {
  if (view === 'pending') {
    const b = ekstrakBlokDivDenganRegex(html, /<div\b[^>]*\bid=["']pendingGrid["'][^>]*>/i);
    if (b) return b;
  }
  if (view === 'approved') {
    const b = ekstrakBlokDivDenganRegex(html, /<div\b[^>]*\bid=["']approvedGrid["'][^>]*>/i);
    if (b) return b;
  }
  return ekstrakBlokDivDenganRegex(html, /<div\b[^>]*\bid=["'](?:pendingGrid|approvedGrid)["'][^>]*>/i)
    || ekstrakBlokDivDenganRegex(html, /<div\b[^>]*class=["'][^"']*\bwo-grid\b[^"']*["'][^>]*>/i);
}

export function gabungHtmlApproval(lokalHtml, lokalInfo, remoteEntries, sites, currentView = 'pending') {
  const woSiteMap = {};
  const mechanicsBySite = {};
  const mergedPendingData = [];
  const countsPerSite = {};

  const meksLokal = ekstrakVarJson(lokalHtml, 'allMechanics');
  if (Array.isArray(meksLokal)) mechanicsBySite[lokalInfo.kode] = meksLokal;
  const pendLokal = ekstrakVarJson(lokalHtml, 'pendingApprovalsData');
  if (Array.isArray(pendLokal)) mergedPendingData.push(...pendLokal);

  const kartuLokal = ekstrakSemuaKartuWo(lokalHtml).map((k) =>
    tandaiKartuDenganSite(k, lokalInfo.kode, lokalInfo.label, woSiteMap)
  );
  const scLokal = ekstrakSectionCount(lokalHtml);
  countsPerSite[lokalInfo.kode] = scLokal !== null ? scLokal : kartuLokal.length;

  let semuaKartu = [...kartuLokal];
  let totalSectionCount = countsPerSite[lokalInfo.kode];
  let totalPendingTab = ekstrakPendingTabCount(lokalHtml);
  let remoteGridContoh = null;
  let remoteSearchBar = '';
  let remoteBulkActions = '';

  for (const r of remoteEntries) {
    if (!r || !r.html) continue;
    const meksR = ekstrakVarJson(r.html, 'allMechanics');
    if (Array.isArray(meksR)) mechanicsBySite[r.kode] = meksR;
    const pendR = ekstrakVarJson(r.html, 'pendingApprovalsData');
    if (Array.isArray(pendR)) mergedPendingData.push(...pendR);

    const kartuR = ekstrakSemuaKartuWo(r.html).map((k) =>
      tandaiKartuDenganSite(k, r.kode, r.label, woSiteMap)
    );
    const scR = ekstrakSectionCount(r.html);
    const cR = scR !== null ? scR : kartuR.length;
    countsPerSite[r.kode] = cR;
    totalSectionCount += cR;
    totalPendingTab += ekstrakPendingTabCount(r.html);
    semuaKartu = semuaKartu.concat(kartuR);

    if (!remoteGridContoh && kartuR.length > 0) {
      const rg = temukanGridUtama(r.html, currentView);
      if (rg) remoteGridContoh = { openTag: r.html.slice(rg.start, rg.innerStart) };
      const sb = ekstrakBlokDivDenganRegex(r.html, /<div\b[^>]*class=["'][^"']*\bsearch-bar\b[^"']*["'][^>]*>/i);
      if (sb) remoteSearchBar = r.html.slice(sb.start, sb.end);
      const ba = ekstrakBlokDivDenganRegex(r.html, /<div\b[^>]*class=["'][^"']*\bbulk-header-actions\b[^"']*["'][^>]*>/i);
      if (ba) remoteBulkActions = r.html.slice(ba.start, ba.end);
    }
  }

  let hasil = lokalHtml;
  const gridLokal = temukanGridUtama(hasil, currentView);
  if (gridLokal) {
    hasil = hasil.slice(0, gridLokal.innerStart) + '\n' + semuaKartu.join('\n') + '\n' + hasil.slice(gridLokal.innerEnd);
  } else if (semuaKartu.length > 0) {
    const emptyBlk = ekstrakBlokDivDenganRegex(hasil, /<div\b[^>]*class=["'][^"']*\bempty-state-small\b[^"']*["'][^>]*>/i);
    if (emptyBlk) {
      const openTag = remoteGridContoh
        ? remoteGridContoh.openTag
        : (currentView === 'pending'
          ? '<div class="wo-list-layout" id="pendingGrid">'
          : (currentView === 'approved' ? '<div class="wo-grid" id="approvedGrid">' : '<div class="wo-grid">'));
      const prefix = (currentView === 'approved' && remoteSearchBar && !hasil.includes('id="searchApproved"'))
        ? remoteSearchBar + '\n'
        : '';
      hasil = hasil.slice(0, emptyBlk.start) + prefix + openTag + '\n' + semuaKartu.join('\n') + '\n</div>' + hasil.slice(emptyBlk.end);
    }
    if (remoteBulkActions && !hasil.includes('bulk-header-actions')) {
      hasil = hasil.replace(/(<div\b[^>]*class=["'][^"']*\bsection-divider\b)/i, remoteBulkActions + '\n$1');
    }
  }

  // Update .section-count & pending badge count
  hasil = hasil.replace(
    /(<span\b[^>]*class=["'][^"']*\bsection-count\b[^"']*["'][^>]*>)\s*\d+\s*(<\/span>)/i,
    `$1${totalSectionCount}$2`
  );
  if (totalPendingTab > 0) {
    hasil = hasil.replace(
      /(<a\b[^>]*view=pending[^>]*>[\s\S]*?<span[^>]*>)\s*\d+\s*(<\/span>)/i,
      `$1${totalPendingTab}$2`
    );
  }

  if (currentView === 'pending' && totalSectionCount > semuaKartu.length && !/[?&]semua=1\b/.test(hasil)) {
    const kontrolTampilkanSemua = `<div class="abadi-show-all-pending" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:#FEF3C7;border:1px solid #FCD34D;border-radius:10px;padding:12px 14px;margin:0 0 14px;color:#92400E;font-size:13px;">
  <span>Menampilkan <b>${semuaKartu.length}</b> dari <b>${totalSectionCount}</b> WO yang menunggu.</span>
  <button type="button" style="border:0;border-radius:8px;padding:9px 14px;background:#4F633F;color:white;font-weight:700;cursor:pointer;" onclick="(function(){var u=new URL(window.location.href);u.searchParams.set('semua','1');try{window.top.location.href=u.toString()}catch(e){window.location.href=u.toString()}})()">Tampilkan semua ${totalSectionCount} WO</button>
</div>`;
    const grid = /<div\b[^>]*id=["']pendingGrid["'][^>]*>/i.exec(hasil);
    const kosong = /<div\b[^>]*class=["'][^"']*\bempty-state-small\b[^"']*["'][^>]*>/i.exec(hasil);
    const sisip = grid || kosong;
    if (sisip) hasil = hasil.slice(0, sisip.index) + kontrolTampilkanSemua + hasil.slice(sisip.index);
  }

  const filterBar = `<div class="abadi-site-filter-bar" id="abadiSiteFilterBar">
  <span class="abadi-site-switcher-label">📍 Site:</span>
  <button type="button" class="abadi-site-pill active" data-filter-site="all" onclick="abadiFilterSite('all')">Semua Site (${semuaKartu.length})</button>
  ${sites.map((s) => `<button type="button" class="abadi-site-pill" data-filter-site="${escHtml(s.kode)}" onclick="abadiFilterSite('${escHtml(s.kode)}')">${escHtml(s.label || s.nama || s.kode)} (${countsPerSite[s.kode] ?? 0})</button>`).join('\n  ')}
</div>`;

  // Sisipkan filter bar tepat sebelum .section-header (atau di awal .container)
  const mSec = /<div\b[^>]*class=["'][^"']*\bsection-header\b[^"']*["'][^>]*>/i.exec(hasil);
  if (mSec) {
    hasil = hasil.slice(0, mSec.index) + filterBar + '\n' + hasil.slice(mSec.index);
  } else {
    hasil = sisipkanSetelahNavAtauContainer(hasil, filterBar);
  }

  const skripTambahan = `${gayaLintasSiteCss()}
<script>
window.ABADI_SITES = ${JSON.stringify(sites)};
window.ABADI_ACTIVE_SITE = ${JSON.stringify(lokalInfo.kode)};
window.ABADI_WO_SITES = ${JSON.stringify(woSiteMap)};
window.ABADI_MECHANICS_BY_SITE = ${JSON.stringify(mechanicsBySite)};
if (typeof window.pendingApprovalsData !== 'undefined' || typeof pendingApprovalsData !== 'undefined') {
  try { pendingApprovalsData = ${JSON.stringify(mergedPendingData)}; } catch (_) {}
  window.pendingApprovalsData = ${JSON.stringify(mergedPendingData)};
}
window.abadiFilterSite = function(kode) {
  var cards = document.querySelectorAll('.wo-card[data-site]');
  var visible = 0;
  for (var i = 0; i < cards.length; i++) {
    var ok = (kode === 'all' || cards[i].getAttribute('data-site') === kode);
    cards[i].style.display = ok ? '' : 'none';
    if (ok) visible++;
  }
  var pills = document.querySelectorAll('#abadiSiteFilterBar .abadi-site-pill');
  for (var j = 0; j < pills.length; j++) {
    pills[j].classList.toggle('active', pills[j].getAttribute('data-filter-site') === kode);
  }
  var sc = document.querySelector('.section-count');
  if (sc) sc.textContent = String(visible);
};
if (typeof window.openEditModal === 'function' && !window.openEditModal._abadiWrapped) {
  var _origEditModal = window.openEditModal;
  window.openEditModal = function(woId) {
    var st = window.ABADI_WO_SITES && window.ABADI_WO_SITES[woId];
    if (st && window.ABADI_MECHANICS_BY_SITE && window.ABADI_MECHANICS_BY_SITE[st]) {
      try { allMechanics = window.ABADI_MECHANICS_BY_SITE[st]; } catch (_) {}
      window.allMechanics = window.ABADI_MECHANICS_BY_SITE[st];
    }
    return _origEditModal.apply(this, arguments);
  };
  window.openEditModal._abadiWrapped = true;
}
</script>`;

  const mBodyEnd = /<\/body>/i.exec(hasil);
  if (mBodyEnd) {
    return hasil.slice(0, mBodyEnd.index) + skripTambahan + '\n' + hasil.slice(mBodyEnd.index);
  }
  return hasil + '\n' + skripTambahan;
}

export function sisipkanPemilihSiteWeb(html, { sites = [], activeSite = '', page = '', token = '' } = {}) {
  if (!Array.isArray(sites) || sites.length <= 1) return html;
  const switcherBar = `<div class="abadi-site-switcher" id="abadiSiteSwitcher">
  <span class="abadi-site-switcher-label">📍 Site Aktif:</span>
  ${sites.map((s) => {
    const aktif = s.kode === activeSite ? ' active' : '';
    const href = `?page=${encodeURIComponent(page || 'dashboard')}&site=${encodeURIComponent(s.kode)}${token ? '&token=' + encodeURIComponent(token) : ''}`;
    return `<a href="${href}" class="abadi-site-pill${aktif}" data-site-switch="${escHtml(s.kode)}" target="_top">📍 ${escHtml(s.label || s.nama || s.kode)}</a>`;
  }).join('\n  ')}
</div>`;

  let out = html;
  if (!out.includes('id="abadi-lintas-site-css"')) {
    const mHeadEnd = /<\/head>/i.exec(out);
    out = mHeadEnd
      ? out.slice(0, mHeadEnd.index) + gayaLintasSiteCss() + '\n' + out.slice(mHeadEnd.index)
      : gayaLintasSiteCss() + '\n' + out;
  }
  out = sisipkanSetelahNavAtauContainer(out, switcherBar);

  const metaScript = `<script>
window.ABADI_SITES = ${JSON.stringify(sites)};
window.ABADI_ACTIVE_SITE = ${JSON.stringify(activeSite)};
(function() {
  if (!window.ABADI_ACTIVE_SITE) return;
  if (typeof window.fetch === 'function' && !window._abadiFetchWrapped) {
    var _origFetch = window.fetch;
    window.fetch = function(u, init) {
      try {
        if (typeof u === 'string' && u.indexOf('/web/run') !== -1 && init && typeof init.body === 'string') {
          var b = JSON.parse(init.body);
          if (b && b.fn && !b.site && window.ABADI_ACTIVE_SITE) {
            b.site = window.ABADI_ACTIVE_SITE;
            init = Object.assign({}, init, { body: JSON.stringify(b) });
          }
        }
      } catch (_) {}
      return _origFetch.call(this, u, init);
    };
    window._abadiFetchWrapped = true;
  }
  document.addEventListener('click', function(e) {
    var a = e.target && e.target.closest ? e.target.closest('a') : null;
    if (!a) return;
    var h = a.getAttribute('href') || '';
    if (!h || h === '#' || h.indexOf('javascript:') === 0) return;
    if ((h.indexOf('?page=') !== -1 || h.indexOf('/web') !== -1 || h.charAt(0) === '?')
        && !/[?&]site=/i.test(h) && !/page=approvals/i.test(h) && window.ABADI_ACTIVE_SITE) {
      a.setAttribute('href', h + (h.indexOf('?') !== -1 ? '&' : '?') + 'site=' + encodeURIComponent(window.ABADI_ACTIVE_SITE));
    }
  }, true);
})();
</script>`;
  const mBodyEnd = /<\/body>/i.exec(out);
  return mBodyEnd ? out.slice(0, mBodyEnd.index) + metaScript + '\n' + out.slice(mBodyEnd.index) : out + '\n' + metaScript;
}
