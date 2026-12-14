/**
 * app.js — Logica UI iPhone-first per Turni Scanner
 */

import {
  SHIFT_DEFINITIONS,
  ROLE_MAP,
  preprocessTableImage,
  runVisionOCR,
  getDemoScanResult,
} from './ocr.js';

import {
  generateCategoryICS,
  triggerIcsDownload,
  buildShortcutsPayload,
} from './ics.js';

const STORAGE_KEY = 'turni_scanner_settings_v1';

const PROVIDER_MODELS = {
  gemini: [
    { value: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (consigliato — gratuito)' },
    { value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (alta precisione tabelle)' },
    { value: 'gemini-4-neon', label: 'Gemini 4 Neon (massima precisione)' },
  ],
  openai: [
    { value: 'gpt-4o', label: 'GPT-4o Vision (alta precisione)' },
    { value: 'gpt-4.1', label: 'GPT-4.1 Vision' },
  ],
};

const DEPRECATED_GEMINI_MODELS = new Set(['gemini-2.5-flash', 'gemini-2.5-pro']);

const DEFAULT_SETTINGS = {
  employeeName: 'Sara Pegurri',
  provider: 'gemini',
  model: 'gemini-3.5-flash-lite',
  apiKey: '',
  includeRoleInTitle: true,
  enhanceImage: true,
  calendars: {
    mattina: 'mattina',
    pomeriggio: 'pomeriggio',
    notte: 'notte',
    riposo: 'riposo',
  },
};

// App State
const state = {
  settings: loadSettings(),
  step: 'scan', // 'scan' | 'review' | 'export'
  selectedFile: null,
  previewDataUrl: null,
  isDemoPhoto: false,
  scanResult: null,
  activeFilter: 'all',
  editingDayNumber: null,
  editingCategory: null,
  exportedCategories: new Set(),
};

// DOM Elements
const el = {
  tabs: {
    scan: document.getElementById('tab-scan'),
    review: document.getElementById('tab-review'),
    export: document.getElementById('tab-export'),
  },
  panels: {
    scan: document.getElementById('panel-scan'),
    review: document.getElementById('panel-review'),
    export: document.getElementById('panel-export'),
  },
  avatarInitials: document.getElementById('avatar-initials'),
  displayEmployee: document.getElementById('display-employee'),
  apiStatusDot: document.getElementById('api-status-dot'),
  apiStatusText: document.getElementById('api-status-text'),

  inputCamera: document.getElementById('input-camera'),
  inputGallery: document.getElementById('input-gallery'),
  btnCamera: document.getElementById('btn-camera'),
  btnGallery: document.getElementById('btn-gallery'),
  btnDemo: document.getElementById('btn-demo'),
  previewBox: document.getElementById('preview-box'),
  previewImg: document.getElementById('preview-img'),
  previewMeta: document.getElementById('preview-meta'),
  btnClearPhoto: document.getElementById('btn-clear-photo'),
  scanProgress: document.getElementById('scan-progress'),
  scanProgressText: document.getElementById('scan-progress-text'),
  scanError: document.getElementById('scan-error'),
  btnAnalyze: document.getElementById('btn-analyze'),

  reviewMonthTitle: document.getElementById('review-month-title'),
  reviewSubtitle: document.getElementById('review-subtitle'),
  countMattina: document.getElementById('count-mattina'),
  countPomeriggio: document.getElementById('count-pomeriggio'),
  countNotte: document.getElementById('count-notte'),
  countRiposo: document.getElementById('count-riposo'),
  photoRefDetails: document.getElementById('photo-ref-details'),
  reviewRefImg: document.getElementById('review-ref-img'),
  shiftList: document.getElementById('shift-list'),
  btnBackScan: document.getElementById('btn-back-scan'),
  btnGoExport: document.getElementById('btn-go-export'),

  exportSummaryCaption: document.getElementById('export-summary-caption'),
  exportCalList: document.getElementById('export-cal-list'),
  btnRunShortcut: document.getElementById('btn-run-shortcut'),
  btnCopyJson: document.getElementById('btn-copy-json'),
  btnShortcutGuide: document.getElementById('btn-shortcut-guide'),

  // Settings Sheet
  settingsSheet: document.getElementById('settings-sheet'),
  openSettingsBtn: document.getElementById('open-settings-btn'),
  quickSettingsBtn: document.getElementById('quick-settings-btn'),
  closeSettingsBtn: document.getElementById('close-settings-btn'),
  saveSettingsBtn: document.getElementById('save-settings-btn'),
  cfgEmployee: document.getElementById('cfg-employee'),
  cfgProvider: document.getElementById('cfg-provider'),
  cfgModel: document.getElementById('cfg-model'),
  cfgApikey: document.getElementById('cfg-apikey'),
  cfgCalMattina: document.getElementById('cfg-cal-mattina'),
  cfgCalPomeriggio: document.getElementById('cfg-cal-pomeriggio'),
  cfgCalNotte: document.getElementById('cfg-cal-notte'),
  cfgCalRiposo: document.getElementById('cfg-cal-riposo'),
  cfgIncludeRole: document.getElementById('cfg-include-role'),
  cfgEnhanceImg: document.getElementById('cfg-enhance-img'),

  // Day Edit Sheet
  daySheet: document.getElementById('day-sheet'),
  daySheetTitle: document.getElementById('day-sheet-title'),
  closeDaySheetBtn: document.getElementById('close-day-sheet-btn'),
  dayCategoryGrid: document.getElementById('day-category-grid'),
  dayRoleSelect: document.getElementById('day-role-select'),
  saveDayBtn: document.getElementById('save-day-btn'),

  // Shortcut Guide Sheet
  shortcutSheet: document.getElementById('shortcut-sheet'),
  closeShortcutSheetBtn: document.getElementById('close-shortcut-sheet-btn'),

  toast: document.getElementById('toast'),
};

// =========================================================================
// Settings Persistence
// =========================================================================
function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const parsed = JSON.parse(raw);
    const merged = {
      ...DEFAULT_SETTINGS,
      ...parsed,
      calendars: { ...DEFAULT_SETTINGS.calendars, ...(parsed.calendars || {}) },
    };
    if (merged.provider === 'gemini' && DEPRECATED_GEMINI_MODELS.has(merged.model)) {
      merged.model = 'gemini-3.5-flash-lite';
      localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    }
    return merged;
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

function saveSettingsToStorage(settings) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

function updateProfileStrip() {
  const name = state.settings.employeeName.trim() || 'Sara Pegurri';
  el.displayEmployee.textContent = name;
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
  el.avatarInitials.textContent = initials || 'SP';

  if (state.settings.apiKey.trim()) {
    el.apiStatusDot.classList.remove('warn');
    const prov = state.settings.provider === 'gemini' ? 'Gemini Vision' : 'OpenAI Vision';
    el.apiStatusText.textContent = `${prov} pronto (${state.settings.model})`;
  } else {
    el.apiStatusDot.classList.add('warn');
    el.apiStatusText.textContent = 'Modalità Demo • Aggiungi API Key per foto reali';
  }
}

function populateModelSelect(provider, selectedModel) {
  const options = PROVIDER_MODELS[provider] || PROVIDER_MODELS.gemini;
  el.cfgModel.innerHTML = options
    .map((opt) => `<option value="${opt.value}">${opt.label}</option>`)
    .join('');
  const exists = options.some((o) => o.value === selectedModel);
  el.cfgModel.value = exists ? selectedModel : options[0].value;
}

function openSettings() {
  const s = state.settings;
  el.cfgEmployee.value = s.employeeName;
  el.cfgProvider.value = s.provider;
  populateModelSelect(s.provider, s.model);
  el.cfgApikey.value = s.apiKey;
  el.cfgCalMattina.value = s.calendars.mattina;
  el.cfgCalPomeriggio.value = s.calendars.pomeriggio;
  el.cfgCalNotte.value = s.calendars.notte;
  el.cfgCalRiposo.value = s.calendars.riposo;
  el.cfgIncludeRole.checked = s.includeRoleInTitle;
  el.cfgEnhanceImg.checked = s.enhanceImage;
  el.settingsSheet.classList.add('open');
}

function closeSettings() {
  el.settingsSheet.classList.remove('open');
}

// =========================================================================
// Navigation
// =========================================================================
function setStep(step) {
  state.step = step;
  for (const key of ['scan', 'review', 'export']) {
    el.tabs[key].classList.toggle('active', key === step);
    el.panels[key].classList.toggle('active', key === step);
  }
  const hasResult = Boolean(state.scanResult);
  el.tabs.review.disabled = !hasResult;
  el.tabs.export.disabled = !hasResult;

  if (step === 'review' && hasResult) {
    renderReview();
  } else if (step === 'export' && hasResult) {
    renderExport();
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// =========================================================================
// Photo Selection & OCR Execution
// =========================================================================
function handleFileSelected(file) {
  if (!file) return;
  state.selectedFile = file;
  state.isDemoPhoto = false;
  hideError();

  const reader = new FileReader();
  reader.onload = () => {
    state.previewDataUrl = reader.result;
    el.previewImg.src = reader.result;
    const sizeKb = Math.round(file.size / 1024);
    el.previewMeta.textContent = `${file.name || 'Foto tabella'} • ${sizeKb} KB`;
    el.previewBox.classList.remove('hidden');
    el.btnAnalyze.disabled = false;
  };
  reader.readAsDataURL(file);
}

function clearPhoto() {
  state.selectedFile = null;
  state.previewDataUrl = null;
  state.isDemoPhoto = false;
  el.inputCamera.value = '';
  el.inputGallery.value = '';
  el.previewBox.classList.add('hidden');
  el.btnAnalyze.disabled = true;
  hideError();
}

function showError(message) {
  el.scanError.textContent = message;
  el.scanError.classList.remove('hidden');
}

function hideError() {
  el.scanError.classList.add('hidden');
}

async function analyzeCurrentPhoto() {
  if (!state.selectedFile && !state.isDemoPhoto) return;
  hideError();

  // If demo photo and no API key, run instant demo extraction
  if (state.isDemoPhoto && !state.settings.apiKey.trim()) {
    await runDemoFlow();
    return;
  }

  if (!state.settings.apiKey.trim()) {
    showError('Per analizzare una nuova foto serve una chiave API Gemini (gratuita) o OpenAI. Tocca «Modifica» in alto per inserirla.');
    return;
  }

  el.scanProgress.classList.remove('hidden');
  el.scanProgressText.textContent = 'Ottimizzazione contrasto e griglia tabella…';
  el.btnAnalyze.disabled = true;

  try {
    const source = state.isDemoPhoto ? './assets/sample-turni.jpg' : state.selectedFile;
    const processed = await preprocessTableImage(source, {
      enhance: state.settings.enhanceImage,
      maxSide: 2400,
    });
    state.previewDataUrl = processed.previewDataUrl;

    el.scanProgressText.textContent = `Lettura Vision AI riga «${state.settings.employeeName}»…`;

    const result = await runVisionOCR({
      base64: processed.base64,
      mimeType: processed.mimeType,
      employeeName: state.settings.employeeName,
      provider: state.settings.provider,
      model: state.settings.model,
      apiKey: state.settings.apiKey,
    });

    state.scanResult = result;
    state.exportedCategories.clear();
    state.activeFilter = 'all';
    showToast(`Estratti ${countValidShifts(result)} turni per ${result.monthLabel}`);
    setStep('review');
  } catch (err) {
    showError(err.message || 'Errore durante l\'analisi della foto.');
  } finally {
    el.scanProgress.classList.add('hidden');
    el.btnAnalyze.disabled = false;
  }
}

async function runDemoFlow() {
  hideError();
  state.isDemoPhoto = true;
  state.previewDataUrl = null;
  el.previewBox.classList.add('hidden');

  el.scanProgress.classList.remove('hidden');
  el.scanProgressText.textContent = 'Caricamento turni di esempio (Ottobre 2026)…';

  await new Promise((r) => setTimeout(r, 380));

  state.scanResult = getDemoScanResult();
  state.exportedCategories.clear();
  state.activeFilter = 'all';
  el.scanProgress.classList.add('hidden');
  showToast('Tabella di esempio caricata: 28 turni riconosciuti, 3 saltati');
  setStep('review');
}

// =========================================================================
// Step 2: Review & Quick Edit
// =========================================================================
function countByCategory(result) {
  const counts = { mattina: 0, pomeriggio: 0, notte: 0, riposo: 0, skip: 0 };
  for (const d of result.days) {
    if (counts[d.category] !== undefined) counts[d.category]++;
  }
  return counts;
}

function countValidShifts(result) {
  const c = countByCategory(result);
  return c.mattina + c.pomeriggio + c.notte + c.riposo;
}

function renderReview() {
  const res = state.scanResult;
  if (!res) return;

  const counts = countByCategory(res);
  const validTotal = counts.mattina + counts.pomeriggio + counts.notte + counts.riposo;

  el.reviewMonthTitle.textContent = res.monthLabel;
  el.reviewSubtitle.textContent = `${res.employeeFound} • ${validTotal} turni da caricare, ${counts.skip} saltati`;

  el.countMattina.textContent = counts.mattina;
  el.countPomeriggio.textContent = counts.pomeriggio;
  el.countNotte.textContent = counts.notte;
  el.countRiposo.textContent = counts.riposo;

  const distBar = document.getElementById('dist-bar');
  if (distBar) {
    const denom = Math.max(1, validTotal);
    distBar.innerHTML = ['mattina', 'pomeriggio', 'notte', 'riposo']
      .filter((k) => counts[k] > 0)
      .map((k) => `<div class="dist-seg ${k}" style="width:${((counts[k] / denom) * 100).toFixed(1)}%"></div>`)
      .join('');
  }

  if (state.previewDataUrl) {
    el.reviewRefImg.src = state.previewDataUrl;
    el.photoRefDetails.classList.remove('hidden');
  } else {
    el.photoRefDetails.classList.add('hidden');
  }

  // Update filter chip active state
  document.querySelectorAll('.filter-chip').forEach((chip) => {
    chip.classList.toggle('active', chip.dataset.filter === state.activeFilter);
  });

  const filtered = res.days.filter((d) => {
    if (state.activeFilter === 'all') return true;
    if (state.activeFilter === 'valid') return d.category !== 'skip';
    return d.category === state.activeFilter;
  });

  if (filtered.length === 0) {
    el.shiftList.innerHTML = `<div style="padding:20px; text-align:center; color:var(--ink-secondary); font-size:14px;">Nessun giorno in questa categoria.</div>`;
    return;
  }

  el.shiftList.innerHTML = filtered
    .map((d) => {
      const def = SHIFT_DEFINITIONS[d.category];
      const roleName = d.superscript && ROLE_MAP[d.superscript] ? ROLE_MAP[d.superscript] : '';
      let timeText = '';
      if (d.category === 'skip') {
        timeText = d.rawCode ? `Codice «${escapeHtml(d.rawCode)}» — saltato` : 'Nessun turno — saltato';
      } else {
        timeText = `Tutto il giorno • cal. «${escapeHtml(state.settings.calendars[d.category])}»`;
      }

      const lowConfBadge = d.confidence === 'low'
        ? `<span class="role-tag" style="background:#FEE2E2;color:#DC2626;">Verifica</span>`
        : '';

      return `
        <div class="shift-row ${d.category === 'skip' ? 'is-skip' : ''}" data-day="${d.day}" role="button" tabindex="0">
          <div class="shift-date">
            <div class="day-badge ${d.isWeekend ? 'weekend' : ''}">
              <span class="dow">${d.dow}</span>
              <span class="num">${String(d.day).padStart(2, '0')}</span>
            </div>
            <div class="shift-meta">
              <div class="shift-title-line">
                <span>${def.label}</span>
                ${roleName ? `<span class="role-tag">${roleName}</span>` : ''}
                ${lowConfBadge}
              </div>
              <div class="shift-time-line">${timeText}</div>
            </div>
          </div>
          <span class="shift-pill ${d.category}">
            <span class="shift-dot"></span>
            ${d.category === 'skip' ? (escapeHtml(d.rawCode) || '—') : def.code}
          </span>
        </div>
      `;
    })
    .join('');
}

function openDayEditor(dayNumber) {
  const item = state.scanResult?.days.find((d) => d.day === dayNumber);
  if (!item) return;

  state.editingDayNumber = dayNumber;
  state.editingCategory = item.category;

  el.daySheetTitle.textContent = `${item.dow} ${String(item.day).padStart(2, '0')} ${state.scanResult.monthLabel}`;
  el.dayRoleSelect.value = item.superscript || '';

  updateDayChoiceUI();
  el.daySheet.classList.add('open');
}

function updateDayChoiceUI() {
  el.dayCategoryGrid.querySelectorAll('.choice-btn').forEach((btn) => {
    btn.classList.toggle('selected', btn.dataset.cat === state.editingCategory);
  });
}

function closeDayEditor() {
  el.daySheet.classList.remove('open');
}

// =========================================================================
// Step 3: Export to iPhone Calendar
// =========================================================================
function renderExport() {
  const res = state.scanResult;
  if (!res) return;

  const counts = countByCategory(res);
  const totalValid = counts.mattina + counts.pomeriggio + counts.notte + counts.riposo;
  el.exportSummaryCaption.textContent = `${res.monthLabel} • ${totalValid} eventi pronti (${counts.skip} giorni saltati esclusi).`;

  const categories = [
    { key: 'mattina', hours: 'Tutto il giorno' },
    { key: 'pomeriggio', hours: 'Tutto il giorno' },
    { key: 'notte', hours: 'Tutto il giorno (solo giorno inizio)' },
    { key: 'riposo', hours: 'Tutto il giorno' },
  ];

  const calIcons = {
    mattina: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>',
    pomeriggio: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v2M4.93 4.93l1.41 1.41M20 12h2M19.07 4.93l-1.41 1.41M15.947 12.65a4 4 0 0 0-5.925-4.128"/><path d="M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z"/></svg>',
    notte: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>',
    riposo: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/></svg>',
  };

  el.exportCalList.innerHTML = categories
    .map(({ key, hours }) => {
      const count = counts[key];
      const calName = state.settings.calendars[key] || key;
      const isDone = state.exportedCategories.has(key);
      const disabled = count === 0;

      return `
        <div class="cal-export-card ${isDone ? 'done' : ''}">
          <div class="cal-export-left">
            <div class="cal-icon-badge ${key}" aria-hidden="true">${calIcons[key]}</div>
            <div>
              <div class="cal-export-name">«${escapeHtml(calName)}»</div>
              <div class="cal-export-sub">${count} ${count === 1 ? 'evento' : 'eventi'} • ${hours}</div>
            </div>
          </div>
          <button
            class="cal-export-btn ${isDone ? 'done' : ''}"
            type="button"
            data-export-cat="${key}"
            ${disabled ? 'disabled' : ''}
          >
            ${isDone ? '✓ Aperto' : (disabled ? 'Vuoto' : 'Aggiungi')}
          </button>
        </div>
      `;
    })
    .join('');
}

function handleExportCategory(categoryKey) {
  if (!state.scanResult) return;
  const ics = generateCategoryICS(state.scanResult, categoryKey, state.settings);
  if (!ics) {
    showToast('Nessun evento in questa categoria.');
    return;
  }
  triggerIcsDownload(ics);
  state.exportedCategories.add(categoryKey);
  renderExport();
  showToast(`File .ics per «${ics.calendarName}» pronto (${ics.count} eventi)`);
}

async function handleRunShortcut() {
  if (!state.scanResult) return;
  const payload = buildShortcutsPayload(state.scanResult, state.settings);
  const jsonText = JSON.stringify(payload);

  // Copy to clipboard as backup too
  try {
    await navigator.clipboard.writeText(jsonText);
  } catch {
    // ignore clipboard failure on non-HTTPS contexts
  }

  const shortcutUrl = `shortcuts://run-shortcut?name=ImportaTurni&input=text&text=${encodeURIComponent(jsonText)}`;
  window.location.href = shortcutUrl;
  showToast('Apertura Comandi Rapidi «ImportaTurni»…');
}

async function handleCopyJson() {
  if (!state.scanResult) return;
  const payload = buildShortcutsPayload(state.scanResult, state.settings);
  const jsonText = JSON.stringify(payload, null, 2);
  try {
    await navigator.clipboard.writeText(jsonText);
    showToast(`JSON copiato (${payload.count} eventi)`);
  } catch {
    showToast('Copia non riuscita: consenti accesso appunti');
  }
}

// =========================================================================
// Utilities
// =========================================================================
let toastTimer = null;
function showToast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2800);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// =========================================================================
// Event Listeners & Init
// =========================================================================
function init() {
  updateProfileStrip();

  // Step tabs
  Object.values(el.tabs).forEach((tab) => {
    tab.addEventListener('click', () => {
      if (!tab.disabled) setStep(tab.dataset.step);
    });
  });

  // Camera & Gallery
  el.btnCamera.addEventListener('click', () => el.inputCamera.click());
  el.btnGallery.addEventListener('click', () => el.inputGallery.click());
  el.inputCamera.addEventListener('change', (e) => handleFileSelected(e.target.files?.[0]));
  el.inputGallery.addEventListener('change', (e) => handleFileSelected(e.target.files?.[0]));
  el.btnClearPhoto.addEventListener('click', clearPhoto);
  el.btnAnalyze.addEventListener('click', analyzeCurrentPhoto);
  el.btnDemo.addEventListener('click', runDemoFlow);

  // Review screen
  el.btnBackScan.addEventListener('click', () => setStep('scan'));
  el.btnGoExport.addEventListener('click', () => setStep('export'));

  document.querySelectorAll('.filter-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.activeFilter = chip.dataset.filter;
      renderReview();
    });
  });

  el.shiftList.addEventListener('click', (e) => {
    const row = e.target.closest('.shift-row');
    if (row) openDayEditor(Number(row.dataset.day));
  });

  // Export screen
  el.exportCalList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-export-cat]');
    if (btn && !btn.disabled) {
      handleExportCategory(btn.dataset.exportCat);
    }
  });
  el.btnRunShortcut.addEventListener('click', handleRunShortcut);
  el.btnCopyJson.addEventListener('click', handleCopyJson);
  el.btnShortcutGuide.addEventListener('click', () => el.shortcutSheet.classList.add('open'));
  el.closeShortcutSheetBtn.addEventListener('click', () => el.shortcutSheet.classList.remove('open'));

  // Settings Sheet
  el.openSettingsBtn.addEventListener('click', openSettings);
  el.quickSettingsBtn.addEventListener('click', openSettings);
  el.closeSettingsBtn.addEventListener('click', closeSettings);
  el.cfgProvider.addEventListener('change', (e) => populateModelSelect(e.target.value, ''));
  el.saveSettingsBtn.addEventListener('click', () => {
    state.settings = {
      employeeName: el.cfgEmployee.value.trim() || 'Sara Pegurri',
      provider: el.cfgProvider.value,
      model: el.cfgModel.value,
      apiKey: el.cfgApikey.value.trim(),
      includeRoleInTitle: el.cfgIncludeRole.checked,
      enhanceImage: el.cfgEnhanceImg.checked,
      calendars: {
        mattina: el.cfgCalMattina.value.trim() || 'mattina',
        pomeriggio: el.cfgCalPomeriggio.value.trim() || 'pomeriggio',
        notte: el.cfgCalNotte.value.trim() || 'notte',
        riposo: el.cfgCalRiposo.value.trim() || 'riposo',
      },
    };
    saveSettingsToStorage(state.settings);
    updateProfileStrip();
    if (state.scanResult) {
      renderReview();
      renderExport();
    }
    closeSettings();
    showToast('Impostazioni salvate');
  });

  // Day Editor Sheet
  el.closeDaySheetBtn.addEventListener('click', closeDayEditor);
  el.dayCategoryGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('.choice-btn');
    if (!btn) return;
    state.editingCategory = btn.dataset.cat;
    updateDayChoiceUI();
  });
  el.saveDayBtn.addEventListener('click', () => {
    const item = state.scanResult?.days.find((d) => d.day === state.editingDayNumber);
    if (item && state.editingCategory) {
      item.category = state.editingCategory;
      item.superscript = state.editingCategory === 'skip' || state.editingCategory === 'riposo'
        ? ''
        : el.dayRoleSelect.value;
      item.confidence = 'high';
      state.exportedCategories.clear();
      renderReview();
      showToast(`Giorno ${String(item.day).padStart(2, '0')} aggiornato`);
    }
    closeDayEditor();
  });

  // Close backdrops on outside tap
  [el.settingsSheet, el.daySheet, el.shortcutSheet].forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.remove('open');
    });
  });

  // Register Service Worker for iPhone PWA
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

init();
