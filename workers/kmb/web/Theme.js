/**
 * ============================================================================
 * Theme.gs — DESIGN SYSTEM TERPUSAT (satu sumber kebenaran warna/tema)
 * ============================================================================
 *
 * Enterprise clean theme (Fluent / Fiori / ServiceNow / Atlassian / Stripe vibe).
 * HANYA visual: warna, spacing, shadow, border, tipografi. TIDAK menyentuh logika.
 *
 * Dipakai via scriptlet di <head> tiap halaman GAS:
 *     <?!= getThemeCSS() ?>
 * (dirender inline — bukan include file, jadi aman dari masalah include Styles).
 * Layer ini di-inject SETELAH <style> lokal tiap file, memakai !important pada
 * properti warna komponen bersama → menimpa sisa tema oranye lama tanpa perlu
 * membongkar ribuan baris CSS per file.
 *
 * PWA (mar-offline/index.html) memakai token & aturan identik (disalin manual —
 * host terpisah GitHub Pages, tak bisa memanggil fungsi GAS).
 * ============================================================================
 */
function getThemeCSS() {
  return '' +
  '<style id="ds-theme">' +
  ':root{' +
    '--bg:#F8FAFC;--bg-secondary:#F3F4F6;--card:#FFFFFF;--border:#E5E7EB;--divider:#E5E7EB;' +
    '--text:#111827;--text-secondary:#6B7280;--text-disabled:#9CA3AF;' +
    '--primary:#4F633F;--primary-hover:#384B2B;--primary-active:#223215;--primary-soft:#F1F4EE;--primary-soft-border:#D2E9BB;' +
    '--tertiary-10:#0B1407;--tertiary-20:#223215;--tertiary-30:#384B2B;--tertiary-40:#4F633F;--tertiary-50:#687D56;--tertiary-60:#81956F;--tertiary-70:#9BB288;--tertiary-80:#B6CDA1;--tertiary-90:#D2E9BB;--tertiary-95:#DEF7C7;--tertiary-98:#EEFEDA;' +
    '--success:#10B981;--warning:#F59E0B;--error:#EF4444;--info:#0EA5E9;' +
    '--radius:16px;--radius-sm:10px;--input-border:#D1D5DB;' +
    '--shadow:0 4px 12px rgba(0,0,0,.05);--shadow-hover:0 8px 24px rgba(0,0,0,.08);' +
    '--focus-ring:0 0 0 3px rgba(79,99,63,.25);' +
  '}' +

  /* ---- Base ---- */
  'body{background:var(--bg)!important;color:var(--text)!important;}' +
  'a{color:var(--primary);}' +

  /* ---- Navbar (putih; active = pill hijau tertiary + underline) ---- */
  '.navbar{background:var(--card)!important;border-bottom:1px solid var(--border)!important;box-shadow:0 1px 2px rgba(0,0,0,.04)!important;}' +
  '.nav-brand{color:var(--text)!important;}' +
  '.nav-link{color:var(--text-secondary)!important;border-radius:var(--radius-sm)!important;}' +
  '.nav-link:hover{background:var(--bg-secondary)!important;color:var(--text)!important;}' +
  '.nav-link.active{background:var(--primary-soft)!important;color:var(--primary)!important;box-shadow:inset 0 -2px 0 var(--primary)!important;border-color:var(--primary)!important;}' +
  '.user-email{color:var(--text-secondary)!important;}' +

  /* ---- Buttons ---- */
  '.btn-primary,.btn-create,.btn-edit,.btn-save,.btn-download,.btn-submit,.btn-export,.btn-approve,.btn-utama{' +
    'background:var(--primary)!important;color:#fff!important;border:1px solid var(--primary)!important;border-radius:var(--radius-sm)!important;}' +
  '.btn-primary:hover,.btn-create:hover,.btn-edit:hover,.btn-save:hover,.btn-download:hover,.btn-submit:hover,.btn-export:hover,.btn-approve:hover,.btn-utama:hover{' +
    'background:var(--primary-hover)!important;border-color:var(--primary-hover)!important;}' +
  '.btn-secondary,.btn-cancel,.btn-back,.btn-back-to-self{' +
    'background:var(--card)!important;color:var(--text)!important;border:1px solid var(--border)!important;border-radius:var(--radius-sm)!important;}' +
  '.btn-secondary:hover,.btn-cancel:hover,.btn-back:hover,.btn-back-to-self:hover{background:var(--bg-secondary)!important;}' +
  '.btn-danger,.btn-reject{background:var(--error)!important;color:#fff!important;border:1px solid var(--error)!important;border-radius:var(--radius-sm)!important;}' +
  '.btn-danger:hover,.btn-reject:hover{background:#DC2626!important;}' +
  '.btn-success{background:var(--success)!important;color:#fff!important;border:1px solid var(--success)!important;border-radius:var(--radius-sm)!important;}' +

  /* ---- Cards (radius 16, shadow lembut, hover naik) ---- */
  '.card,.stat-card,.form-container,.wo-card{background:var(--card)!important;border:1px solid var(--border)!important;border-radius:var(--radius)!important;box-shadow:var(--shadow)!important;}' +
  '.card:hover,.stat-card:hover,.wo-card:hover{box-shadow:var(--shadow-hover)!important;}' +
  '.wo-block:hover,.mechanic-card:hover,.mon-card:hover{border-color:var(--primary)!important;box-shadow:var(--shadow-hover)!important;}' +

  /* ---- Titles / text ---- */
  '.page-title,.card-title,.stat-value,.modal-header h3,.section-title{color:var(--text)!important;}' +
  '.page-subtitle,.stat-label,.stat-subtitle,.card-subtitle{color:var(--text-secondary)!important;}' +

  /* ---- Inputs (border netral, focus glow hijau tertiary) ---- */
  '.form-control,.filter-select,.selector-search,input[type=text],input[type=number],input[type=date],input[type=datetime-local],input[type=email],input[type=password],select,textarea{' +
    'border:1px solid var(--input-border)!important;border-radius:var(--radius-sm)!important;background:var(--card)!important;color:var(--text)!important;}' +
  '.form-control:focus,.filter-select:focus,.selector-search:focus,input:focus,select:focus,textarea:focus{' +
    'border-color:var(--primary)!important;box-shadow:var(--focus-ring)!important;outline:none!important;}' +

  /* ---- Badges & Tags ---- */
  '.badge-blue{background:#F1F4EE!important;color:#384B2B!important;border:1px solid #D2E9BB!important;}' +
  '.badge-purple{background:#F3E8FF!important;color:#7C3AED!important;}' +
  '.badge-success{background:#ECFDF5!important;color:#059669!important;}' +
  '.badge-warning,.badge-orange{background:#FEF3C7!important;color:#B45309!important;}' +
  '.badge-danger{background:#FEF2F2!important;color:#DC2626!important;}' +
  '.badge-grey,.badge-gray{background:#F3F4F6!important;color:#6B7280!important;}' +

  /* ---- Tables (alt row, hover) ---- */
  '.table th{background:var(--card)!important;color:var(--text-secondary)!important;border-bottom:1px solid var(--border)!important;}' +
  '.table td{color:var(--text)!important;}' +
  '.table tbody tr:nth-child(even) td{background:#F9FAFB;}' +
  '.table tbody tr:hover td,.clickable-row:hover td{background:var(--bg)!important;}' +

  /* ---- Filter tabs & Toggles (active tertiary) ---- */
  '.filter-tab.active,.sub-nav-tab.active,.filter-toggle-btn.active{color:#fff!important;border-color:var(--primary)!important;background:var(--primary)!important;}' +
  '.filter-tab.active .count{background:#fff!important;color:var(--primary)!important;}' +
  '.sub-nav-tab:hover{border-color:var(--primary)!important;color:var(--primary)!important;background:var(--primary-soft)!important;}' +
  '.section-option input[type="radio"]:checked + .section-card{border-color:var(--primary)!important;background:var(--primary-soft)!important;color:var(--primary)!important;}' +
  '.others-check-row .others-check-card:has(input[type="checkbox"]:checked){border-color:var(--primary)!important;background:var(--primary-soft)!important;color:var(--primary)!important;}' +
  '.team-editor-add{background:var(--primary-soft)!important;color:var(--primary)!important;border:2px dashed var(--tertiary-80)!important;}' +

  /* ---- Spinners ---- */
  '.spinner,.spinner-inline{border-top-color:var(--primary)!important;}' +

  /* ---- Avatars & Banners ---- */
  '.mechanic-avatar{background:linear-gradient(135deg,#687D56,#4F633F)!important;color:#fff!important;}' +
  '.impersonate-banner{background:#F1F4EE!important;color:#223215!important;border:1px solid #D2E9BB!important;}' +

  /* ---- Notifikasi tetap semantik ---- */
  '.notification-success{background:var(--success)!important;}' +
  '.notification-error{background:var(--error)!important;}' +
  '</style>';
}
