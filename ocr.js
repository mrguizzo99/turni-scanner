/**
 * ocr.js — Motore OCR Vision AI ad alta precisione per tabelle turni ospedaliere
 * Supporta:
 *  - Pre-elaborazione immagine su Canvas (contrasto e nitidezza per righe/colonne sottili)
 *  - Google Gemini Vision (gemini-2.5-flash / gemini-2.5-pro) con JSON strutturato
 *  - OpenAI Vision (gpt-4o / gpt-4.1) con detail: "high"
 *  - Modalità Demo con la tabella di esempio (Ottobre 2026 - Sara Pegurri)
 */

export const ROLE_MAP = {
  O: 'OBI',
  T: 'TRIAGE',
  U: 'USCITA',
  V: 'VIAGGIO',
};

export const SHIFT_DEFINITIONS = {
  mattina: {
    key: 'mattina',
    label: 'Mattina',
    code: '6',
    start: '05:55',
    end: '14:14',
    nextDayEnd: false,
    allDay: false,
    defaultCalendar: 'mattina',
  },
  pomeriggio: {
    key: 'pomeriggio',
    label: 'Pomeriggio',
    code: '8',
    start: '13:55',
    end: '22:14',
    nextDayEnd: false,
    allDay: false,
    defaultCalendar: 'pomeriggio',
  },
  notte: {
    key: 'notte',
    label: 'Notte',
    code: '9',
    start: '21:55',
    end: '06:14',
    nextDayEnd: true,
    allDay: false,
    defaultCalendar: 'notte',
  },
  riposo: {
    key: 'riposo',
    label: 'Riposo',
    code: '-',
    start: null,
    end: null,
    nextDayEnd: false,
    allDay: true,
    defaultCalendar: 'riposo',
  },
  skip: {
    key: 'skip',
    label: 'Saltato',
    code: '',
    start: null,
    end: null,
    nextDayEnd: false,
    allDay: false,
    defaultCalendar: null,
  },
};

export const MONTH_NAMES_IT = [
  'Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno',
  'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre',
];

export const DOW_SHORT_IT = ['Do', 'Lu', 'Ma', 'Me', 'Gi', 'Ve', 'Sa'];

/**
 * Mappa un codice grezzo estratto dalla cella alla categoria del calendario iPhone.
 * Tutto ciò che non è 6, 8, 9 o - viene marcato come "skip" (saltato).
 */
export function mapRawCodeToCategory(rawCode) {
  if (rawCode === null || rawCode === undefined) return 'skip';
  const cleaned = String(rawCode).trim();
  if (cleaned === '6') return 'mattina';
  if (cleaned === '8') return 'pomeriggio';
  if (cleaned === '9') return 'notte';
  if (cleaned === '-' || cleaned === '—' || cleaned === '–' || cleaned === '−') return 'riposo';
  return 'skip';
}

/**
 * Normalizza la lettera in apice (O, T, U, V) sopra il turno.
 */
export function normalizeRole(sup) {
  if (!sup) return '';
  const c = String(sup).trim().toUpperCase();
  if (ROLE_MAP[c]) return c;
  return '';
}

/**
 * Pre-elabora la foto della tabella su Canvas:
 * - Ridimensiona fino a 2400px sul lato lungo (ideale per leggere trattini "-" e apici O/T/U/V)
 * - Applica un leggero boost di contrasto/luminanza per compensare foto scure o ombre
 */
export async function preprocessTableImage(fileOrUrl, { enhance = true, maxSide = 2400 } = {}) {
  const img = await loadImage(fileOrUrl);
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.round(img.naturalWidth * scale);
  const height = Math.round(img.naturalHeight * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  if (enhance && 'filter' in ctx) {
    ctx.filter = 'contrast(1.16) brightness(1.03) saturate(0.85)';
  }
  ctx.drawImage(img, 0, 0, width, height);
  ctx.filter = 'none';

  const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
  const base64 = dataUrl.split(',')[1];

  return {
    base64,
    mimeType: 'image/jpeg',
    previewDataUrl: dataUrl,
    width,
    height,
  };
}

function loadImage(fileOrUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Impossibile caricare l\'immagine selezionata.'));

    if (typeof fileOrUrl === 'string') {
      img.src = fileOrUrl;
    } else {
      const reader = new FileReader();
      reader.onload = () => { img.src = reader.result; };
      reader.onerror = () => reject(new Error('Errore nella lettura del file immagine.'));
      reader.readAsDataURL(fileOrUrl);
    }
  });
}

/**
 * Prompt specializzato per l'estrazione ultra-accurata di tabelle turni ospedaliere.
 */
function buildVisionPrompt(employeeName) {
  return `Sei un sistema OCR Vision AI di altissima precisione specializzato nella lettura di tabelle turni ospedaliere italiane ("PROSPETTO GIORNALIERO PRESENZE").

COMPITO:
Analizza attentamente la fotografia della tabella e estrai TUTTI i giorni del mese per il dipendente: "${employeeName}".

REGOLE CRITICHE DI LETTURA (segui ogni passaggio con rigore assoluto):
1. INTESTAZIONE: Individua mese e anno nell'intestazione (es. "OTTOBRE 2026" -> month: 10, year: 2026) e il reparto/presidio se leggibile.
2. RIGA DIPENDENTE: Trova la riga corrispondente a "${employeeName}". Nota che in tabella il nome può comparire come "COGNOME NOME" (es. "PEGURRI SARA" per "Sara Pegurri"). Controlla attentamente di rimanere sulla STESSA riga orizzontale dal giorno 01 fino all'ultimo giorno del mese (28, 29, 30 o 31), seguendo le linee della griglia senza mai scivolare sulla riga sopra o sotto!
3. COLONNE GIORNO PER GIORNO: Leggi ogni singola colonna numerata da 1 fino all'ultimo giorno del mese allineandoti all'intestazione della colonna (es. "01 Gi", "02 Ve", ..., "31 Sa").
4. STRUTTURA DI OGNI CELLA: Ogni cella può contenere:
   - Un CODICE PRINCIPALE centrato nella cella:
     * "6" = Mattina (05:55-14:14)
     * "8" = Pomeriggio (13:55-22:14)
     * "9" = Notte (21:55-06:14)
     * "-" = Riposo (ATTENZIONE: il trattino "-" è piccolo ma fondamentale! Non confonderlo con una cella vuota!)
     * Altri codici (es. "F", "A", "M", "R", "P", "#", "f", "k", "a", "o", "mu", "E", "PDL"): riportali comunque in rawCode così il software li salterà correttamente.
   - Una PICCOLA LETTERA IN APICE sopra il numero del turno: "O" (OBI), "T" (TRIAGE), "U" (USCITA), "V" (VIAGGIO). Riportala in "superscript" (oppure "" se assente). NON confondere la lettera in apice con il codice principale!
5. AUTOVERIFICA: Conta i giorni estratti: devono essere esattamente tanti quanti sono i giorni del mese (es. 31 per Ottobre, 30 per Novembre, ecc.) in ordine 1..N senza buchi né colonne slittate. Se una singola cella è sfocata o ambigua, imposta confidence: "low" o "medium", altrimenti "high".

FORMATO OUTPUT:
Rispondi ESCLUSIVAMENTE con un oggetto JSON valido con questa struttura esatta:
{
  "employeeFound": "PEGURRI SARA",
  "department": "Pronto soccorso - Esine",
  "month": 10,
  "year": 2026,
  "days": [
    {
      "day": 1,
      "rawCode": "8",
      "superscript": "V",
      "confidence": "high"
    }
  ]
}`;
}

/**
 * Esegue l'OCR tramite Vision AI (Gemini o OpenAI).
 */
export async function runVisionOCR({
  base64,
  mimeType = 'image/jpeg',
  employeeName = 'Sara Pegurri',
  provider = 'gemini',
  model = 'gemini-3.5-flash-lite',
  apiKey,
}) {
  if (!apiKey || !apiKey.trim()) {
    throw new Error('Inserisci prima una chiave API (Gemini o OpenAI) nelle Impostazioni, oppure usa la Modalità Demo.');
  }

  const prompt = buildVisionPrompt(employeeName);
  let rawJsonText = '';

  if (provider === 'gemini') {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const body = {
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inline_data: {
                mime_type: mimeType,
                data: base64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
      },
    };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey.trim(),
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const msg = errData?.error?.message || `Errore HTTP ${res.status}`;
      throw new Error(`Errore Gemini Vision: ${msg}`);
    }

    const data = await res.json();
    rawJsonText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  } else if (provider === 'openai') {
    const endpoint = 'https://api.openai.com/v1/chat/completions';
    const body = {
      model: model || 'gpt-4o',
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            {
              type: 'image_url',
              image_url: {
                url: `data:${mimeType};base64,${base64}`,
                detail: 'high',
              },
            },
          ],
        },
      ],
    };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey.trim()}`,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const msg = errData?.error?.message || `Errore HTTP ${res.status}`;
      throw new Error(`Errore OpenAI Vision: ${msg}`);
    }

    const data = await res.json();
    rawJsonText = data?.choices?.[0]?.message?.content || '';
  } else {
    throw new Error(`Provider OCR non supportato: ${provider}`);
  }

  const parsed = parseJsonSafely(rawJsonText);
  return normalizeScanResult(parsed, employeeName);
}

function parseJsonSafely(text) {
  if (!text) throw new Error('Risposta vuota dal motore Vision AI.');
  const cleaned = text.trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      return JSON.parse(match[0]);
    }
    throw new Error('Impossibile interpretare il JSON restituito dal motore OCR.');
  }
}

/**
 * Normalizza e valida il risultato OCR assicurando tutti i giorni 1..N del mese.
 */
export function normalizeScanResult(raw, fallbackEmployee = 'Sara Pegurri') {
  const now = new Date();
  const month = Number(raw.month) >= 1 && Number(raw.month) <= 12 ? Number(raw.month) : now.getMonth() + 1;
  const year = Number(raw.year) >= 2020 && Number(raw.year) <= 2040 ? Number(raw.year) : now.getFullYear();
  const totalDays = new Date(year, month, 0).getDate();

  const byDay = new Map();
  if (Array.isArray(raw.days)) {
    for (const item of raw.days) {
      const d = Number(item.day);
      if (d >= 1 && d <= totalDays) {
        byDay.set(d, item);
      }
    }
  }

  const days = [];
  for (let d = 1; d <= totalDays; d++) {
    const entry = byDay.get(d);
    const dateObj = new Date(year, month - 1, d);
    const dowIndex = dateObj.getDay();
    const rawCode = entry?.rawCode != null ? String(entry.rawCode).trim() : '';
    const category = entry?.category && SHIFT_DEFINITIONS[entry.category]
      ? entry.category
      : mapRawCodeToCategory(rawCode);
    const superscript = normalizeRole(entry?.superscript);
    const confidence = entry?.confidence || (entry ? 'high' : 'low');

    days.push({
      day: d,
      dateIso: `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      dow: DOW_SHORT_IT[dowIndex],
      isWeekend: dowIndex === 0 || dowIndex === 6,
      rawCode,
      category,
      superscript,
      confidence,
    });
  }

  return {
    employeeFound: raw.employeeFound || fallbackEmployee,
    department: raw.department || 'Pronto soccorso - Esine',
    month,
    year,
    monthLabel: `${MONTH_NAMES_IT[month - 1]} ${year}`,
    days,
  };
}

/**
 * Risultato pre-estratto dalla fotografia di esempio allegata (OTTOBRE 2026 - PEGURRI SARA)
 * per provare immediatamente il flusso completo anche senza chiave API.
 */
export function getDemoScanResult() {
  const demoRaw = {
    employeeFound: 'PEGURRI SARA',
    department: '21522 DAPSS - Pronto soccorso - Esine',
    month: 10,
    year: 2026,
    days: [
      { day: 1, rawCode: '8', superscript: 'V', confidence: 'high' },
      { day: 2, rawCode: '8', superscript: 'O', confidence: 'high' },
      { day: 3, rawCode: '9', superscript: 'V', confidence: 'high' },
      { day: 4, rawCode: '9', superscript: 'O', confidence: 'high' },
      { day: 5, rawCode: '-', superscript: '', confidence: 'high' },
      { day: 6, rawCode: 'A', superscript: '', confidence: 'high' },
      { day: 7, rawCode: '6', superscript: 'V', confidence: 'high' },
      { day: 8, rawCode: 'A', superscript: '', confidence: 'high' },
      { day: 9, rawCode: '-', superscript: '', confidence: 'high' },
      { day: 10, rawCode: '9', superscript: 'V', confidence: 'high' },
      { day: 11, rawCode: '-', superscript: '', confidence: 'high' },
      { day: 12, rawCode: '-', superscript: '', confidence: 'high' },
      { day: 13, rawCode: '6', superscript: '', confidence: 'high' },
      { day: 14, rawCode: 'F', superscript: '', confidence: 'high' },
      { day: 15, rawCode: '8', superscript: '', confidence: 'high' },
      { day: 16, rawCode: '8', superscript: 'O', confidence: 'high' },
      { day: 17, rawCode: '-', superscript: '', confidence: 'high' },
      { day: 18, rawCode: '-', superscript: '', confidence: 'high' },
      { day: 19, rawCode: '8', superscript: 'O', confidence: 'high' },
      { day: 20, rawCode: '8', superscript: 'V', confidence: 'high' },
      { day: 21, rawCode: '9', superscript: 'O', confidence: 'high' },
      { day: 22, rawCode: '9', superscript: '', confidence: 'high' },
      { day: 23, rawCode: '-', superscript: '', confidence: 'high' },
      { day: 24, rawCode: '-', superscript: '', confidence: 'high' },
      { day: 25, rawCode: '6', superscript: 'V', confidence: 'high' },
      { day: 26, rawCode: '8', superscript: 'O', confidence: 'high' },
      { day: 27, rawCode: '9', superscript: '', confidence: 'high' },
      { day: 28, rawCode: '9', superscript: 'O', confidence: 'high' },
      { day: 29, rawCode: '-', superscript: '', confidence: 'high' },
      { day: 30, rawCode: '-', superscript: '', confidence: 'high' },
      { day: 31, rawCode: '6', superscript: 'V', confidence: 'high' },
    ],
  };
  return normalizeScanResult(demoRaw, 'Sara Pegurri');
}
