import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, Check, ChevronLeft, ChevronRight, Trash2, X } from 'lucide-react';
import { formatDate, parseFlexibleDate } from '../../shared/index.mjs';
import Select from './Select';

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const WEEKDAYS = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'];
const pad = (value: number) => String(value).padStart(2, '0');
export const isoDate = (year: number, month: number, day: number) => `${String(year).padStart(4, '0')}-${pad(month + 1)}-${pad(day)}`;
function utcDate(year: number, month: number, day: number) {
  const value = new Date(0);
  value.setUTCFullYear(year, month, day);
  return value;
}
function dateParts(iso: string) { return { year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)) - 1, day: Number(iso.slice(8, 10)) }; }

interface Props {
  anchor: HTMLButtonElement;
  index?: number;
  code?: string;
  heading?: string;
  subheading?: string;
  allowClear?: boolean;
  value: string;
  onApply(value: string): void;
  onClose(): void;
}

export default function DateEditor({ anchor, index = 0, code = '', heading, subheading, allowClear = true, value, onApply, onClose }: Props) {
  const now = new Date();
  const today = isoDate(now.getFullYear(), now.getMonth(), now.getDate());
  const initialIso = parseFlexibleDate(value) || today;
  const initial = dateParts(initialIso);
  const [draft, setDraft] = useState(formatDate(initialIso === value || parseFlexibleDate(value) ? initialIso : ''));
  const [view, setView] = useState({ year: initial.year, month: initial.month });
  const [focusedDay, setFocusedDay] = useState(initial.day);
  const [error, setError] = useState('');
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const pendingCalendarFocus = useRef(false);
  const id = useId();
  const selected = parseFlexibleDate(draft);
  const daysInMonth = utcDate(view.year, view.month + 1, 0).getUTCDate();
  const firstWeekday = (utcDate(view.year, view.month, 1).getUTCDay() + 6) % 7;
  const weeks = Math.ceil((firstWeekday + daysInMonth) / 7);
  const monthOptions = MONTHS.map((label, month) => ({ value: String(month), label }));
  const yearOptions = useMemo(() => {
    const years = Array.from({ length: now.getFullYear() + 21 - 1900 }, (_, year) => year + 1900);
    if (!years.includes(view.year)) years.push(view.year);
    return years.sort((a, b) => a - b).map(year => ({ value: String(year), label: String(year).padStart(4, '0') }));
  }, [view.year, now.getFullYear()]);

  useLayoutEffect(() => {
    const reposition = () => {
      if (!anchor.isConnected || !panel.current) { onClose(); return; }
      const origin = anchor.getBoundingClientRect();
      const popup = panel.current.getBoundingClientRect();
      const desiredLeft = origin.right + 10 + popup.width <= innerWidth - 8 ? origin.right + 10 : origin.left - popup.width - 10;
      setPosition({ left: Math.max(8, Math.min(desiredLeft, innerWidth - popup.width - 8)), top: Math.max(8, Math.min(origin.top - 65, innerHeight - popup.height - 8)) });
    };
    const outside = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || panel.current?.contains(target) || anchor.contains(target) || target.closest('.select-popover')) return;
      onClose();
    };
    const observer = new ResizeObserver(reposition);
    observer.observe(panel.current!);
    reposition();
    input.current?.focus({ preventScroll: true });
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      observer.disconnect();
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
      if (anchor.isConnected) anchor.focus({ preventScroll: true });
    };
  }, [anchor, onClose]);

  useLayoutEffect(() => {
    if (!pendingCalendarFocus.current) return;
    pendingCalendarFocus.current = false;
    panel.current?.querySelector<HTMLButtonElement>(`[data-day="${focusedDay}"]`)?.focus();
  }, [view, focusedDay]);

  const updateDraft = (text: string) => {
    setDraft(text); setError('');
    const parsed = parseFlexibleDate(text);
    if (parsed) { const parts = dateParts(parsed); setView({ year: parts.year, month: parts.month }); setFocusedDay(parts.day); }
  };
  const selectDay = (day: number) => { setDraft(formatDate(isoDate(view.year, view.month, day))); setFocusedDay(day); setError(''); };
  const shiftMonth = (delta: number) => {
    const next = utcDate(view.year, view.month + delta, 1);
    if (next.getUTCFullYear() < 1 || next.getUTCFullYear() > 9999) return;
    setView({ year: next.getUTCFullYear(), month: next.getUTCMonth() }); setFocusedDay(1);
  };
  const apply = () => {
    const parsed = parseFlexibleDate(draft);
    if (parsed === null || ((!value || !allowClear) && parsed === '')) {
      setError((!value || !allowClear) && parsed === '' ? 'Escribe una fecha DD/MM/AAAA o elígela en el calendario.' : 'Escribe una fecha válida en formato DD/MM/AAAA.');
      input.current?.focus();
      return;
    }
    onApply(parsed); onClose();
  };
  const navigateCalendar = (event: KeyboardEvent<HTMLButtonElement>, day: number) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    const next = utcDate(view.year, view.month, day);
    const weekday = (next.getUTCDay() + 6) % 7;
    const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday };
    if (event.key in offsets) next.setUTCDate(day + offsets[event.key]);
    else {
      next.setUTCDate(1);
      next.setUTCMonth(view.month + (event.key === 'PageUp' ? -1 : 1) * (event.shiftKey ? 12 : 1));
      next.setUTCDate(Math.min(day, utcDate(next.getUTCFullYear(), next.getUTCMonth() + 1, 0).getUTCDate()));
    }
    if (next.getUTCFullYear() < 1 || next.getUTCFullYear() > 9999) return;
    pendingCalendarFocus.current = true;
    setView({ year: next.getUTCFullYear(), month: next.getUTCMonth() }); setFocusedDay(next.getUTCDate());
  };

  return createPortal(<div ref={panel} className="date-editor" role="dialog" aria-modal="false" aria-labelledby={`${id}-heading`} data-no-pan style={{ left: position?.left ?? 0, top: position?.top ?? 0, visibility: position ? 'visible' : 'hidden' }} onPointerDown={event => event.stopPropagation()} onKeyDown={event => {
    event.stopPropagation();
    if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); onClose(); }
    if (event.key === 'Tab') {
      const items = [...panel.current!.querySelectorAll<HTMLElement>('button:not(:disabled):not([tabindex="-1"]),input:not(:disabled)')];
      if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items.at(-1)?.focus(); }
      else if (!event.shiftKey && document.activeElement === items.at(-1)) { event.preventDefault(); items[0]?.focus(); }
    }
  }}>
    <div className="date-editor-heading"><CalendarDays size={19}/><div><h3 id={`${id}-heading`}>{heading || `Fecha del código ${index + 1}`}</h3>{(subheading ?? code) && <p title={subheading ?? code}>{subheading ?? code}</p>}</div><button type="button" className="icon-button small" onClick={onClose} aria-label="Cerrar selector de fecha"><X size={16}/></button></div>
    <form onSubmit={event => { event.preventDefault(); apply(); }}>
      <label className="date-editor-field" htmlFor={`${id}-input`}>Escribe la fecha o elígela en el calendario</label>
      <input ref={input} id={`${id}-input`} className="date-editor-input" aria-label="Fecha del código" placeholder="DD/MM/AAAA" value={draft} maxLength={10} inputMode="numeric" autoComplete="off" onChange={event => updateDraft(event.target.value)} aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined}/>
      {error && <p className="field-error" id={`${id}-error`} role="alert">{error}</p>}
      <div className="date-calendar-navigation">
        <button type="button" className="icon-button small" aria-label="Mes anterior" disabled={view.year === 1 && view.month === 0} onClick={() => shiftMonth(-1)}><ChevronLeft size={16}/></button>
        <Select value={String(view.month)} options={monthOptions} ariaLabel="Mes" onChange={month => {setView(previous => ({ ...previous, month: Number(month) }));setFocusedDay(1);}}/>
        <Select value={String(view.year)} options={yearOptions} ariaLabel="Año" onChange={year => {setView(previous => ({ ...previous, year: Number(year) }));setFocusedDay(1);}}/>
        <button type="button" className="icon-button small" aria-label="Mes siguiente" disabled={view.year === 9999 && view.month === 11} onClick={() => shiftMonth(1)}><ChevronRight size={16}/></button>
      </div>
      <div className="date-calendar" role="grid" aria-label={`${MONTHS[view.month]} de ${view.year}`}>
        <div role="row" className="date-calendar-row weekdays">{WEEKDAYS.map(day => <span role="columnheader" key={day}>{day}</span>)}</div>
        {Array.from({ length: weeks }, (_, week) => <div role="row" className="date-calendar-row" key={week}>{Array.from({ length: 7 }, (_, column) => {
          const day = week * 7 + column - firstWeekday + 1;
          if (day < 1 || day > daysInMonth) return <span role="gridcell" key={column}/>;
          const iso = isoDate(view.year, view.month, day);
          return <span role="gridcell" aria-selected={selected === iso} key={column}><button type="button" data-day={day} className={`date-calendar-day ${selected === iso ? 'selected' : ''}`} tabIndex={day === focusedDay ? 0 : -1} aria-label={`Elegir fecha ${formatDate(iso)}`} aria-current={iso === today ? 'date' : undefined} onClick={() => selectDay(day)} onDoubleClick={() => { onApply(iso); onClose(); }} onKeyDown={event => navigateCalendar(event, day)}>{day}</button></span>;
        })}</div>)}
      </div>
      <div className="date-editor-quick"><button type="button" className="text-button" onClick={() => updateDraft(formatDate(today))}>Hoy</button>{allowClear && <button type="button" className="text-button muted" onClick={() => {onApply('');onClose();}} disabled={!value}><Trash2 size={12}/>Quitar fecha</button>}</div>
      <div className="date-editor-footer"><button type="button" className="button button-secondary" onClick={onClose}>Cancelar</button><button type="submit" className="button button-primary"><Check size={15}/>Guardar fecha</button></div>
    </form>
  </div>, document.body);
}
