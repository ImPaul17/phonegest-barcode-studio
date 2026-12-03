import { LAYOUTS, normalizeSettings } from './model.mjs';

/** Accept an ISO storage date or the Spanish display form, without timezone conversion. */
export function parseDate(value) {
  if (typeof value !== 'string') return null;
  const input = value.trim();
  if (!input) return '';
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input);
  const spanish = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(input);
  if (!iso && !spanish) return null;
  const year = Number(iso ? iso[1] : spanish[3]);
  const month = Number(iso ? iso[2] : spanish[2]);
  const day = Number(iso ? iso[3] : spanish[1]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > days[month - 1]) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function formatDate(value) {
  const iso = parseDate(value);
  return iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '';
}

/** Accept user-typed dates such as D/M/AAAA, DD-MM-AAAA, DD.MM.AAAA or ISO. */
export function parseFlexibleDate(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return '';
  const flexible = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(trimmed);
  if (flexible) {
    const day = String(Number(flexible[1])).padStart(2, '0');
    const month = String(Number(flexible[2])).padStart(2, '0');
    return parseDate(`${day}/${month}/${flexible[3]}`);
  }
  return parseDate(trimmed);
}

function toUtcDate(iso) {
  const date = new Date(0);
  date.setUTCFullYear(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  date.setUTCHours(0, 0, 0, 0);
  return date;
}

function fromUtcDate(date) {
  const year = date.getUTCFullYear();
  if (year < 1 || year > 9999) throw new RangeError('La fecha calculada está fuera del rango admitido (0001-9999).');
  return `${String(year).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function isWeekendSkipped(utcDay, skipWeekends) {
  if (skipWeekends === 'sat-sun') return utcDay === 0 || utcDay === 6;
  if (skipWeekends === 'sun') return utcDay === 0;
  return false;
}

/** Pure calendar arithmetic in UTC, optionally skipping Sundays or full weekends. */
export function addDaysIso(value, days = 0, { skipWeekends = 'none' } = {}) {
  const iso = parseFlexibleDate(value);
  if (!iso) throw new Error('Escribe una fecha válida en formato DD/MM/AAAA.');
  const offset = Number(days);
  if (!Number.isSafeInteger(offset)) throw new Error('El salto de días no es válido.');
  if (!['none', 'sat-sun', 'sun'].includes(skipWeekends)) throw new Error('El filtro de días de la semana no es válido.');
  const date = toUtcDate(iso);
  if (skipWeekends === 'none') {
    date.setUTCDate(date.getUTCDate() + offset);
    return fromUtcDate(date);
  }
  const direction = offset < 0 ? -1 : 1;
  while (isWeekendSkipped(date.getUTCDay(), skipWeekends)) {
    date.setUTCDate(date.getUTCDate() + direction);
  }
  for (let remaining = Math.abs(offset); remaining > 0; remaining -= 1) {
    do {
      date.setUTCDate(date.getUTCDate() + direction);
    } while (isWeekendSkipped(date.getUTCDay(), skipWeekends));
  }
  return fromUtcDate(date);
}

/**
 * Generate a per-code ISO date array using manual segments, automatic blocks or a single date.
 * @param {{
 *   count: number,
 *   currentDates?: string[],
 *   mode?: 'segments' | 'blocks' | 'single',
 *   segments?: Array<{ date: string, count: number }>,
 *   startDate?: string,
 *   blockSize?: number,
 *   stepDays?: number,
 *   skipWeekends?: 'none' | 'sat-sun' | 'sun',
 *   remainder?: 'leave-empty' | 'repeat-last' | 'advance',
 *   scope?: 'all' | 'empty' | 'range',
 *   rangeStart?: number,
 *   rangeEnd?: number,
 *   startNumber?: number,
 * }} [options]
 * @returns {string[]}
 */
export function applyDatePlan({
  count,
  currentDates = [],
  mode = 'segments',
  segments = [],
  startDate = '',
  blockSize = 1,
  stepDays = 1,
  skipWeekends = 'none',
  remainder = 'leave-empty',
  scope = 'all',
  rangeStart = 1,
  rangeEnd = count,
  startNumber = 1,
} = {}) {
  const total = Number(count);
  if (!Number.isSafeInteger(total) || total < 0) throw new Error('El número de códigos no es válido.');
  const base = Array.from({ length: total }, (_, index) => parseDate(currentDates[index] ?? '') || '');
  if (total === 0) return base;

  const firstNumber = Number.isSafeInteger(Number(startNumber)) && Number(startNumber) >= 1 ? Number(startNumber) : 1;
  let targetIndices = [];
  if (scope === 'all') {
    targetIndices = Array.from({ length: total }, (_, index) => index);
  } else if (scope === 'empty') {
    targetIndices = Array.from({ length: total }, (_, index) => index).filter((index) => !base[index]);
  } else if (scope === 'range') {
    const fromNum = Number(rangeStart);
    const toNum = Number(rangeEnd);
    const lastNumber = firstNumber + total - 1;
    if (!Number.isSafeInteger(fromNum) || !Number.isSafeInteger(toNum) || fromNum > toNum) {
      throw new Error('Indica un rango válido donde el inicio no supere al final.');
    }
    if (toNum < firstNumber || fromNum > lastNumber) {
      throw new Error(`El rango debe estar entre #${firstNumber} y #${lastNumber}.`);
    }
    const startIndex = Math.max(0, fromNum - firstNumber);
    const endIndex = Math.min(total - 1, toNum - firstNumber);
    targetIndices = Array.from({ length: endIndex - startIndex + 1 }, (_, offset) => startIndex + offset);
  } else {
    throw new Error('El alcance seleccionado no es válido.');
  }

  let generated = [];
  if (mode === 'single') {
    const iso = parseFlexibleDate(startDate);
    if (!iso) throw new Error('Escribe una fecha válida en formato DD/MM/AAAA.');
    const resolved = skipWeekends === 'none' ? iso : addDaysIso(iso, 0, { skipWeekends });
    generated = Array(targetIndices.length).fill(resolved);
  } else if (mode === 'blocks') {
    const iso = parseFlexibleDate(startDate);
    if (!iso) throw new Error('Escribe una fecha inicial válida en formato DD/MM/AAAA.');
    const size = Number(blockSize);
    if (!Number.isSafeInteger(size) || size < 1 || size > 10000) {
      throw new Error('Indica cuántos códigos llevan la misma fecha (mínimo 1).');
    }
    const step = Number(stepDays);
    if (!Number.isSafeInteger(step) || step < -3650 || step > 3650) {
      throw new Error('Indica un salto de días válido.');
    }
    const firstIso = skipWeekends === 'none' ? iso : addDaysIso(iso, 0, { skipWeekends });
    generated = Array.from({ length: targetIndices.length }, (_, slot) => (
      addDaysIso(firstIso, Math.floor(slot / size) * step, { skipWeekends })
    ));
  } else if (mode === 'segments') {
    if (!Array.isArray(segments) || segments.length === 0) {
      throw new Error('Añade al menos un tramo de fechas.');
    }
    const normalizedSegments = segments.map((segment, index) => {
      const iso = parseFlexibleDate(segment?.date ?? '');
      if (!iso) throw new Error(`La fecha del tramo ${index + 1} no es válida. Usa DD/MM/AAAA.`);
      const segmentCount = Number(segment?.count);
      if (!Number.isSafeInteger(segmentCount) || segmentCount < 1 || segmentCount > 10000) {
        throw new Error(`La cantidad de códigos del tramo ${index + 1} debe ser al menos 1.`);
      }
      return { iso, count: segmentCount };
    });
    for (const segment of normalizedSegments) {
      for (let item = 0; item < segment.count && generated.length < targetIndices.length; item += 1) {
        generated.push(segment.iso);
      }
    }
    if (generated.length < targetIndices.length) {
      const last = normalizedSegments.at(-1);
      const remainingCount = targetIndices.length - generated.length;
      if (remainder === 'leave-empty') {
        for (let item = 0; item < remainingCount; item += 1) generated.push('');
      } else if (remainder === 'repeat-last') {
        for (let item = 0; item < remainingCount; item += 1) generated.push(last.iso);
      } else if (remainder === 'advance') {
        const step = Number(stepDays);
        if (!Number.isSafeInteger(step) || step === 0 || step < -3650 || step > 3650) {
          throw new Error('Indica cuántos días avanzar en cada bloque restante.');
        }
        for (let item = 0; item < remainingCount; item += 1) {
          const extraBlock = Math.floor(item / last.count) + 1;
          generated.push(addDaysIso(last.iso, extraBlock * step, { skipWeekends }));
        }
      } else {
        throw new Error('La opción para los códigos restantes no es válida.');
      }
    }
  } else {
    throw new Error('El modo de asignación de fechas no es válido.');
  }

  const next = [...base];
  for (let slot = 0; slot < targetIndices.length; slot += 1) {
    next[targetIndices[slot]] = generated[slot];
  }
  return next;
}

/** Dates follow rows, including repeated identifiers. Legacy projects have no dates. */
export function normalizeDates(dates, count) {
  if (dates === undefined || (Array.isArray(dates) && dates.length === 0)) return Array(count).fill('');
  if (!Array.isArray(dates) || dates.length !== count) throw new Error('Debe haber una fecha por código; deja vacías las fechas que no necesites.');
  return Array.from({ length: count }, (_, index) => {
    const date = dates[index];
    const parsed = parseDate(date);
    if (parsed === null) throw new Error(`La fecha del código ${index + 1} no es válida. Usa DD/MM/AAAA.`);
    return parsed;
  });
}

export const TEMPLATE_VARIABLES = Object.freeze([
  { key: 'total', label: 'Total de códigos', example: '12' },
  { key: 'fecha', label: 'Fecha (DD-MM-AA)', example: '10-11-26' },
  { key: 'fecha_iso', label: 'Fecha (AAAA-MM-DD)', example: '2026-11-10' },
  { key: 'hora', label: 'Hora (HH-mm)', example: '14-30' },
  { key: 'paginas', label: 'Total de páginas', example: '3' },
  { key: 'inicio', label: 'Primer número', example: '1' },
  { key: 'final', label: 'Último número', example: '12' },
  { key: 'primero', label: 'Primer identificador', example: 'CODIGO001' },
  { key: 'ultimo', label: 'Último identificador', example: 'CODIGO012' },
].map((variable) => Object.freeze(variable)));

/** Resolve once per export by passing the same `now` to filename and document. */
export function resolveTemplate(template, context = {}) {
  if (typeof template !== 'string') throw new Error('La plantilla debe ser un texto.');
  const settings = normalizeSettings(context.settings);
  const codes = Array.isArray(context.codes) ? context.codes : [];
  const total = Number.isSafeInteger(context.total) && context.total >= 0 ? context.total : codes.length;
  const now = context.now === undefined ? new Date() : new Date(context.now);
  if (Number.isNaN(now.getTime())) throw new Error('La fecha del documento no es válida.');
  const pad = (part) => String(part).padStart(2, '0');
  const year = String(now.getFullYear()).padStart(4, '0');
  const month = pad(now.getMonth() + 1);
  const day = pad(now.getDate());
  const values = {
    total: String(total), fecha: `${day}-${month}-${year.slice(-2)}`, fecha_iso: `${year}-${month}-${day}`,
    hora: `${pad(now.getHours())}-${pad(now.getMinutes())}`,
    paginas: String(Number.isSafeInteger(context.pageCount) && context.pageCount > 0 ? context.pageCount : Math.max(1, Math.ceil(total / LAYOUTS[settings.layout].rowsPerPage))),
    inicio: String(settings.startNumber), final: String(settings.startNumber + Math.max(0, total - 1)),
    primero: codes[0] ?? '', ultimo: codes.at(-1) ?? '',
  };
  const resolved = template.replace(/\{([^{}]*)\}/g, (_, key) => {
    if (!Object.hasOwn(values, key)) throw new Error(`Variable desconocida: {${key.slice(0, 60)}}.`);
    return values[key];
  });
  // A literal brace cannot be a valid identifier in our template syntax. Check the
  // template rather than the result because an identifier may itself contain braces.
  if (/[{}]/.test(template.replace(/\{[^{}]*\}/g, ''))) throw new Error('Completa las variables con llaves, por ejemplo {total}.');
  return resolved;
}

/** Safe on Windows and web downloads, with exactly one requested extension. */
export function resolveFilename(template, context = {}, extension = 'pdf') {
  const suffix = String(extension).replace(/^\./, '').toLowerCase();
  if (!/^[a-z0-9]{1,8}$/.test(suffix)) throw new Error('La extensión del archivo no es válida.');
  const resolved = resolveTemplate(template || 'phonegest-barcodes-{total}-{fecha}', context);
  let stem = resolved.trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '-')
    .replace(/^[. ]+|[. ]+$/g, '').replace(/(?:\.(?:pdf|zip|png))+$/i, '')
    .slice(0, 180).replace(/[. ]+$/g, '');
  if (!stem || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem)) stem = 'phonegest-barcodes';
  return `${stem}.${suffix}`;
}
