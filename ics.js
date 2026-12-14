/**
 * ics.js — Generatore di file .ics RFC 5545 per Calendario iPhone (iOS)
 * e payload JSON per integrazione automatica 1-tap con Comandi Rapidi (Apple Shortcuts).
 */

import { SHIFT_DEFINITIONS, ROLE_MAP, MONTH_NAMES_IT } from './ocr.js';

const VTIMEZONE_EUROPE_ROME = [
  'BEGIN:VTIMEZONE',
  'TZID:Europe/Rome',
  'X-LIC-LOCATION:Europe/Rome',
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:+0100',
  'TZOFFSETTO:+0200',
  'TZNAME:CEST',
  'DTSTART:19700329T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:+0200',
  'TZOFFSETTO:+0100',
  'TZNAME:CET',
  'DTSTART:19701025T030000',
  'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
].join('\r\n');

function pad2(n) {
  return String(n).padStart(2, '0');
}

function addDays(year, month, day, delta) {
  const dt = new Date(Date.UTC(year, month - 1, day + delta));
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
  };
}

function formatYMD(y, m, d) {
  return `${y}${pad2(m)}${pad2(d)}`;
}

function formatIsoDate(y, m, d) {
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

function formatUtcStamp(date = new Date()) {
  return (
    date.getUTCFullYear() +
    pad2(date.getUTCMonth() + 1) +
    pad2(date.getUTCDate()) +
    'T' +
    pad2(date.getUTCHours()) +
    pad2(date.getUTCMinutes()) +
    pad2(date.getUTCSeconds()) +
    'Z'
  );
}

function escapeIcsText(str) {
  return String(str || '')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function slugify(str) {
  return String(str || 'turni')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Costruisce il titolo e le note di un singolo turno.
 */
export function buildEventDetails(dayItem, settings) {
  const def = SHIFT_DEFINITIONS[dayItem.category];
  if (!def || dayItem.category === 'skip') return null;

  const roleName = dayItem.superscript && ROLE_MAP[dayItem.superscript]
    ? ROLE_MAP[dayItem.superscript]
    : '';

  let title = def.label;
  if (settings.includeRoleInTitle && roleName) {
    title = `${def.label} (${roleName})`;
  }

  const notesParts = [];
  if (def.start && def.end) notesParts.push(`Orario turno: ${def.start}–${def.end}`);
  if (roleName) notesParts.push(`Postazione: ${roleName} (${dayItem.superscript})`);
  if (dayItem.rawCode) notesParts.push(`Codice tabella: ${dayItem.rawCode}`);
  if (settings.employeeName) notesParts.push(`Dipendente: ${settings.employeeName}`);
  const notes = notesParts.join(' • ');

  const calendarName = settings.calendars?.[dayItem.category] || def.defaultCalendar;

  return {
    title,
    notes,
    calendarName,
    def,
  };
}

/**
 * Genera il contenuto .ics per una singola categoria ("mattina", "pomeriggio", "notte", "riposo").
 * Tutti gli eventi sono salvati come eventi "Tutto il giorno" del solo giorno di inizio.
 */
export function generateCategoryICS(scanResult, categoryKey, settings) {
  const def = SHIFT_DEFINITIONS[categoryKey];
  if (!def || categoryKey === 'skip') {
    throw new Error(`Categoria non valida: ${categoryKey}`);
  }

  const matchingDays = scanResult.days.filter((d) => d.category === categoryKey);
  if (matchingDays.length === 0) return null;

  const calendarName = settings.calendars?.[categoryKey] || def.defaultCalendar;
  const dtstamp = formatUtcStamp();
  const empSlug = slugify(settings.employeeName || scanResult.employeeFound);

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TurniScanner//iPhone Calendar Export//IT',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    'X-WR-TIMEZONE:Europe/Rome',
    VTIMEZONE_EUROPE_ROME,
  ];

  for (const item of matchingDays) {
    const details = buildEventDetails(item, settings);
    if (!details) continue;

    const y = scanResult.year;
    const m = scanResult.month;
    const d = item.day;
    const ymd = formatYMD(y, m, d);
    const next = addDays(y, m, d, 1);
    const uid = `turni-${empSlug}-${ymd}-${categoryKey}@turniscanner.app`;

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${dtstamp}`);
    lines.push(`SUMMARY:${escapeIcsText(details.title)}`);
    // RFC 5545 all-day event: DTSTART = start day, DTEND = start day + 1 (exclusive)
    lines.push(`DTSTART;VALUE=DATE:${ymd}`);
    lines.push(`DTEND;VALUE=DATE:${formatYMD(next.year, next.month, next.day)}`);
    lines.push('TRANSP:TRANSPARENT');

    if (details.notes) {
      lines.push(`DESCRIPTION:${escapeIcsText(details.notes)}`);
    }
    if (scanResult.department) {
      lines.push(`LOCATION:${escapeIcsText(scanResult.department)}`);
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');

  const monthSlug = slugify(MONTH_NAMES_IT[scanResult.month - 1] || String(scanResult.month));
  const filename = `turni-${slugify(calendarName)}-${monthSlug}-${scanResult.year}.ics`;

  return {
    filename,
    calendarName,
    count: matchingDays.length,
    content: lines.join('\r\n') + '\r\n',
  };
}

/**
 * Avvia il download / apertura del file .ics su iPhone Safari o desktop.
 */
export function triggerIcsDownload(icsObj) {
  const blob = new Blob([icsObj.content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = icsObj.filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/**
 * Costruisce il payload JSON strutturato per il Comando Rapido iOS ("ImportaTurni")
 * con tutti gli eventi impostati come "Tutto il giorno" del solo giorno di inizio.
 */
export function buildShortcutsPayload(scanResult, settings) {
  const events = [];

  for (const item of scanResult.days) {
    if (item.category === 'skip') continue;
    const details = buildEventDetails(item, settings);
    if (!details) continue;

    const { title, notes, calendarName } = details;
    const y = scanResult.year;
    const m = scanResult.month;
    const d = item.day;
    const startIso = formatIsoDate(y, m, d);

    events.push({
      calendar: calendarName,
      title,
      start: `${startIso} 00:00`,
      end: `${startIso} 23:59`,
      allDay: true,
      notes,
    });
  }

  return {
    employee: settings.employeeName || scanResult.employeeFound,
    month: scanResult.monthLabel,
    count: events.length,
    events,
  };
}
