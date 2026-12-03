import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, Check, ChevronDown, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { addDaysIso, applyDatePlan, formatDate, parseFlexibleDate } from '../../shared/index.mjs';
import type { Settings } from '../types';
import DateEditor, { isoDate } from './DateEditor';
import Select from './Select';

type AutoMode = 'segments' | 'blocks' | 'single';
type RemainderMode = 'leave-empty' | 'repeat-last' | 'advance';
type ScopeMode = 'all' | 'empty' | 'range';
type WeekendMode = 'none' | 'sat-sun' | 'sun';

interface SegmentDraft {
  id: number;
  date: string;
  count: string;
}

interface CalendarTarget {
  anchor: HTMLButtonElement;
  heading: string;
  value: string;
  onSelect(iso: string): void;
}

interface Props {
  codes: string[];
  dates: string[];
  settings: Settings;
  onToggleShowDates(show: boolean): void;
  onApplyDates(nextDates: string[], message: string): void;
  onClearDates(): void;
}

const MODE_OPTIONS: { value: AutoMode; label: string }[] = [
  { value: 'segments', label: 'Por tramos' },
  { value: 'blocks', label: 'Por bloques' },
  { value: 'single', label: 'Fecha única' },
];

const REMAINDER_OPTIONS = [
  { value: 'leave-empty', label: 'Dejar el resto sin fecha' },
  { value: 'repeat-last', label: 'Mantener la última fecha' },
  { value: 'advance', label: 'Seguir avanzando por bloques' },
];

const WEEKEND_OPTIONS = [
  { value: 'none', label: 'Todos los días (L–D)' },
  { value: 'sat-sun', label: 'Solo laborables (L–V)' },
  { value: 'sun', label: 'Lunes a sábado (L–S)' },
];

const SCOPE_OPTIONS: { value: ScopeMode; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'empty', label: 'Solo vacíos' },
  { value: 'range', label: 'Rango' },
];

export default function DatesMenu({ codes, dates, settings, onToggleShowDates, onApplyDates, onClearDates }: Props) {
  const now = new Date();
  const today = isoDate(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = addDaysIso(today, 1);

  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<AutoMode>('segments');
  const [segments, setSegments] = useState<SegmentDraft[]>(() => [
    { id: 1, date: formatDate(today), count: '4' },
    { id: 2, date: formatDate(tomorrow), count: '4' },
  ]);
  const [remainder, setRemainder] = useState<RemainderMode>('leave-empty');
  const [startDate, setStartDate] = useState(() => formatDate(today));
  const [singleDate, setSingleDate] = useState(() => formatDate(today));
  const [blockSize, setBlockSize] = useState('4');
  const [stepDays, setStepDays] = useState('1');
  const [skipWeekends, setSkipWeekends] = useState<WeekendMode>('none');
  const [scope, setScope] = useState<ScopeMode>('all');
  const [rangeStart, setRangeStart] = useState(String(settings.startNumber));
  const [rangeEnd, setRangeEnd] = useState(String(settings.startNumber + Math.max(0, codes.length - 1)));
  const [submitError, setSubmitError] = useState('');
  const [calendarTarget, setCalendarTarget] = useState<CalendarTarget | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  const nextId = useRef(3);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const id = useId();

  const assignedCount = useMemo(() => dates.filter(Boolean).length, [dates]);
  const firstDocNumber = settings.startNumber;
  const lastDocNumber = settings.startNumber + Math.max(0, codes.length - 1);

  useEffect(() => {
    setRangeStart(String(firstDocNumber));
    setRangeEnd(String(lastDocNumber));
  }, [firstDocNumber, lastDocNumber]);

  const closeCalendar = useCallback(() => setCalendarTarget(null), []);
  const closeMenu = useCallback((restoreFocus = false) => {
    setCalendarTarget(null);
    setSubmitError('');
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const reposition = () => {
      if (!triggerRef.current || !panelRef.current) return;
      const bounds = triggerRef.current.getBoundingClientRect();
      const popup = panelRef.current.getBoundingClientRect();
      const left = Math.max(8, Math.min(bounds.left, window.innerWidth - popup.width - 8));
      const preferBelow = bounds.bottom + 8 + popup.height <= window.innerHeight - 8 || bounds.top < popup.height + 12;
      const top = preferBelow
        ? Math.max(8, Math.min(bounds.bottom + 7, window.innerHeight - popup.height - 8))
        : Math.max(8, bounds.top - popup.height - 7);
      setPosition({ left, top });
    };
    const outside = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (
        panelRef.current?.contains(target) ||
        triggerRef.current?.contains(target) ||
        target.closest('.select-popover') ||
        target.closest('.date-editor')
      ) {
        return;
      }
      closeMenu(false);
    };
    const observer = new ResizeObserver(reposition);
    observer.observe(panelRef.current!);
    reposition();
    panelRef.current?.querySelector<HTMLElement>('[data-dates-initial]')?.focus({ preventScroll: true });
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      observer.disconnect();
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open, closeMenu]);

  const planPreview = useMemo(() => {
    if (!codes.length) return { ok: false as const, error: '', nextDates: [] as string[], summary: 'Añade códigos al documento para asignar fechas en lote.' };
    try {
      const nextDates = applyDatePlan({
        count: codes.length,
        currentDates: dates,
        mode,
        segments: segments.map((segment) => ({
          date: segment.date,
          count: segment.count.trim() === '' ? Number.NaN : Number(segment.count),
        })),
        startDate: mode === 'single' ? singleDate : startDate,
        blockSize: blockSize.trim() === '' ? Number.NaN : Number(blockSize),
        stepDays: stepDays.trim() === '' ? Number.NaN : Number(stepDays),
        skipWeekends,
        remainder,
        scope,
        rangeStart: rangeStart.trim() === '' ? Number.NaN : Number(rangeStart),
        rangeEnd: rangeEnd.trim() === '' ? Number.NaN : Number(rangeEnd),
        startNumber: settings.startNumber,
      });
      const withDateIndices = nextDates.map((value, idx) => (value ? idx : -1)).filter((idx) => idx >= 0);
      if (!withDateIndices.length) {
        return {
          ok: true as const,
          error: '',
          nextDates,
          summary: scope === 'empty' && assignedCount === codes.length
            ? 'Todos los códigos ya tienen una fecha asignada.'
            : 'Ningún código quedará con fecha.',
        };
      }
      const firstIdx = withDateIndices[0];
      const lastIdx = withDateIndices[withDateIndices.length - 1];
      const firstLabel = `#${settings.startNumber + firstIdx} ${formatDate(nextDates[firstIdx])}`;
      const lastLabel = `#${settings.startNumber + lastIdx} ${formatDate(nextDates[lastIdx])}`;
      return {
        ok: true as const,
        error: '',
        nextDates,
        summary: withDateIndices.length === 1
          ? `1 código con fecha (${firstLabel}).`
          : `${withDateIndices.length} de ${codes.length} con fecha (${firstLabel} → ${lastLabel}).`,
      };
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message : 'Revisa los datos de las fechas.',
        nextDates: [] as string[],
        summary: '',
      };
    }
  }, [assignedCount, blockSize, codes.length, dates, mode, rangeEnd, rangeStart, remainder, scope, segments, settings.startNumber, singleDate, skipWeekends, startDate, stepDays]);

  const updateSegment = (segmentId: number, patch: Partial<SegmentDraft>) => {
    setSubmitError('');
    setSegments((previous) => previous.map((segment) => (segment.id === segmentId ? { ...segment, ...patch } : segment)));
  };

  const addSegment = () => {
    setSubmitError('');
    const last = segments[segments.length - 1];
    const lastIso = parseFlexibleDate(last?.date ?? '') || today;
    let nextIso = tomorrow;
    try {
      nextIso = addDaysIso(lastIso, 1, { skipWeekends });
    } catch {
      nextIso = lastIso;
    }
    const idValue = nextId.current++;
    setSegments((previous) => [...previous, { id: idValue, date: formatDate(nextIso), count: last?.count || '4' }]);
  };

  const removeSegment = (segmentId: number) => {
    if (segments.length <= 1) return;
    setSubmitError('');
    setSegments((previous) => previous.filter((segment) => segment.id !== segmentId));
  };

  const handleApply = () => {
    if (!codes.length) return;
    if (!planPreview.ok) {
      setSubmitError(planPreview.error);
      return;
    }
    const totalDated = planPreview.nextDates.filter(Boolean).length;
    onApplyDates(
      planPreview.nextDates,
      `Fechas aplicadas (${totalDated} ${totalDated === 1 ? 'código con fecha' : 'códigos con fecha'}).`,
    );
    closeMenu(true);
  };

  return <>
    <button
      ref={triggerRef}
      type="button"
      className={`dates-toolbar-trigger ${settings.showDates ? 'is-active' : ''} ${assignedCount > 0 ? 'has-dates' : ''}`}
      aria-label="Fechas"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls={open ? id : undefined}
      title="Mostrar fechas, configurar tramos automáticos o editar en la hoja"
      onClick={() => {
        setSubmitError('');
        setOpen((current) => !current);
      }}
    >
      <CalendarDays size={14} aria-hidden="true"/>
      <span>Fechas</span>
      {(settings.showDates || assignedCount > 0) && (
        <span className={`dates-trigger-pill ${settings.showDates ? 'is-on' : 'is-hidden'}`} aria-hidden="true">
          {assignedCount > 0 ? `${assignedCount}/${codes.length}` : 'On'}
        </span>
      )}
      <ChevronDown size={13} aria-hidden="true"/>
    </button>

    {open && createPortal(
      <div
        id={id}
        ref={panelRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby={`${id}-title`}
        data-no-pan
        className="dates-menu-popover"
        style={{ left: position?.left ?? 0, top: position?.top ?? 0, visibility: position ? 'visible' : 'hidden' }}
        onPointerDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Escape' && !event.defaultPrevented) {
            event.preventDefault();
            closeMenu(true);
          }
        }}
      >
        <div className="dates-menu-header">
          <div className="dates-menu-title">
            <span className="dates-menu-icon"><CalendarDays size={17}/></span>
            <div>
              <h3 id={`${id}-title`}>Fechas de las etiquetas</h3>
              <p>
                {settings.showDates
                  ? assignedCount > 0
                    ? `${assignedCount} de ${codes.length} con fecha · + activo en la hoja`
                    : 'Pulsa + en la hoja o rellena en lote'
                  : assignedCount > 0
                    ? `${assignedCount} guardadas · ocultas al exportar`
                    : 'Desactivadas en la hoja A4'}
              </p>
            </div>
          </div>
          <input
            data-dates-initial
            className="switch"
            type="checkbox"
            aria-label="Mostrar fechas en el documento"
            checked={settings.showDates}
            onChange={(event) => onToggleShowDates(event.target.checked)}
          />
        </div>

        <div className="dates-menu-body">
          <div className="dates-section-label">
            <Sparkles size={12}/>
            <span>Relleno automático</span>
          </div>

          <div className="dates-mode-tabs" role="group" aria-label="Modo de fechas automáticas">
            {MODE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={mode === option.value ? 'selected' : ''}
                aria-pressed={mode === option.value}
                onClick={() => {
                  setMode(option.value);
                  setSubmitError('');
                }}
              >
                {option.label}
              </button>
            ))}
          </div>

          {mode === 'segments' && (
            <div className="dates-mode-panel">
              <p className="dates-mode-hint">Empieza en una fecha durante X códigos y salta a la siguiente fecha.</p>
              <div className="dates-segments-list" role="group" aria-label="Tramos de fechas">
                {segments.map((segment, index) => (
                  <div className="dates-segment-row" key={segment.id}>
                    <span className="dates-segment-badge" title={`Tramo ${index + 1}`}>T{index + 1}</span>
                    <div className="dates-date-field">
                      <input
                        aria-label={`Fecha del tramo ${index + 1}`}
                        placeholder="DD/MM/AAAA"
                        value={segment.date}
                        maxLength={10}
                        inputMode="numeric"
                        onChange={(event) => updateSegment(segment.id, { date: event.target.value })}
                      />
                      <button
                        type="button"
                        className="icon-button tiny dates-calendar-trigger"
                        aria-label={`Abrir calendario del tramo ${index + 1}`}
                        title="Elegir en calendario"
                        onClick={(event) => setCalendarTarget({
                          anchor: event.currentTarget,
                          heading: `Fecha del tramo ${index + 1}`,
                          value: segment.date,
                          onSelect: (iso) => updateSegment(segment.id, { date: formatDate(iso) }),
                        })}
                      >
                        <CalendarDays size={13}/>
                      </button>
                    </div>
                    <span className="dates-segment-times" aria-hidden="true">×</span>
                    <div className="dates-count-field">
                      <input
                        type="number"
                        min={1}
                        max={1000}
                        inputMode="numeric"
                        aria-label={`Códigos del tramo ${index + 1}`}
                        value={segment.count}
                        onChange={(event) => updateSegment(segment.id, { count: event.target.value })}
                      />
                      <span>cód.</span>
                    </div>
                    <button
                      type="button"
                      className="icon-button tiny danger-hover"
                      aria-label={`Quitar tramo ${index + 1}`}
                      title="Quitar tramo"
                      disabled={segments.length <= 1}
                      onClick={() => removeSegment(segment.id)}
                    >
                      <X size={13}/>
                    </button>
                  </div>
                ))}
              </div>
              <button type="button" className="text-button dates-add-segment" onClick={addSegment}>
                <Plus size={13}/>Añadir tramo
              </button>

              <div className="dates-field-block">
                <label className="dates-mini-label">Si hay más códigos que la suma de tramos</label>
                <Select
                  value={remainder}
                  options={REMAINDER_OPTIONS}
                  ariaLabel="Qué hacer con los códigos restantes"
                  onChange={(value) => {
                    setRemainder(value as RemainderMode);
                    setSubmitError('');
                  }}
                />
              </div>

              {remainder === 'advance' && (
                <div className="dates-two-col">
                  <label className="dates-field-block">
                    <span className="dates-mini-label">Avanzar cada bloque (días)</span>
                    <input
                      className="dates-number-input"
                      type="number"
                      min={-365}
                      max={365}
                      inputMode="numeric"
                      aria-label="Días de salto para el resto"
                      value={stepDays}
                      onChange={(event) => {
                        setStepDays(event.target.value);
                        setSubmitError('');
                      }}
                    />
                  </label>
                  <div className="dates-field-block">
                    <span className="dates-mini-label">Días válidos</span>
                    <Select
                      value={skipWeekends}
                      options={WEEKEND_OPTIONS}
                      ariaLabel="Días válidos al avanzar"
                      onChange={(value) => setSkipWeekends(value as WeekendMode)}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {mode === 'blocks' && (
            <div className="dates-mode-panel">
              <p className="dates-mode-hint">Repite la misma fecha durante N códigos y suma días en cada bloque.</p>
              <div className="dates-field-block">
                <div className="dates-label-row">
                  <span className="dates-mini-label">Empezar en la fecha</span>
                  <button type="button" className="text-button" onClick={() => { setStartDate(formatDate(today)); setSubmitError(''); }}>Hoy</button>
                </div>
                <div className="dates-date-field">
                  <input
                    aria-label="Fecha inicial"
                    placeholder="DD/MM/AAAA"
                    value={startDate}
                    maxLength={10}
                    inputMode="numeric"
                    onChange={(event) => {
                      setStartDate(event.target.value);
                      setSubmitError('');
                    }}
                  />
                  <button
                    type="button"
                    className="icon-button tiny dates-calendar-trigger"
                    aria-label="Abrir calendario de fecha inicial"
                    title="Elegir en calendario"
                    onClick={(event) => setCalendarTarget({
                      anchor: event.currentTarget,
                      heading: 'Fecha inicial',
                      value: startDate,
                      onSelect: (iso) => {
                        setStartDate(formatDate(iso));
                        setSubmitError('');
                      },
                    })}
                  >
                    <CalendarDays size={13}/>
                  </button>
                </div>
              </div>
              <div className="dates-two-col">
                <label className="dates-field-block">
                  <span className="dates-mini-label">Códigos con igual fecha</span>
                  <input
                    className="dates-number-input"
                    type="number"
                    min={1}
                    max={1000}
                    inputMode="numeric"
                    aria-label="Códigos por bloque"
                    value={blockSize}
                    onChange={(event) => {
                      setBlockSize(event.target.value);
                      setSubmitError('');
                    }}
                  />
                </label>
                <label className="dates-field-block">
                  <span className="dates-mini-label">Salto entre bloques (días)</span>
                  <input
                    className="dates-number-input"
                    type="number"
                    min={-365}
                    max={365}
                    inputMode="numeric"
                    aria-label="Días de salto"
                    value={stepDays}
                    onChange={(event) => {
                      setStepDays(event.target.value);
                      setSubmitError('');
                    }}
                  />
                </label>
              </div>
              <div className="dates-field-block">
                <span className="dates-mini-label">Días válidos</span>
                <Select
                  value={skipWeekends}
                  options={WEEKEND_OPTIONS}
                  ariaLabel="Días hábiles"
                  onChange={(value) => setSkipWeekends(value as WeekendMode)}
                />
              </div>
            </div>
          )}

          {mode === 'single' && (
            <div className="dates-mode-panel">
              <p className="dates-mode-hint">Asigna una misma fecha fija a las etiquetas elegidas.</p>
              <div className="dates-field-block">
                <div className="dates-label-row">
                  <span className="dates-mini-label">Fecha a aplicar</span>
                  <div className="dates-quick-inline">
                    <button type="button" className="text-button" onClick={() => { setSingleDate(formatDate(today)); setSubmitError(''); }}>Hoy</button>
                    <button type="button" className="text-button muted" onClick={() => { setSingleDate(formatDate(tomorrow)); setSubmitError(''); }}>Mañana</button>
                  </div>
                </div>
                <div className="dates-date-field">
                  <input
                    aria-label="Fecha a aplicar"
                    placeholder="DD/MM/AAAA"
                    value={singleDate}
                    maxLength={10}
                    inputMode="numeric"
                    onChange={(event) => {
                      setSingleDate(event.target.value);
                      setSubmitError('');
                    }}
                  />
                  <button
                    type="button"
                    className="icon-button tiny dates-calendar-trigger"
                    aria-label="Abrir calendario de fecha única"
                    title="Elegir en calendario"
                    onClick={(event) => setCalendarTarget({
                      anchor: event.currentTarget,
                      heading: 'Fecha a aplicar',
                      value: singleDate,
                      onSelect: (iso) => {
                        setSingleDate(formatDate(iso));
                        setSubmitError('');
                      },
                    })}
                  >
                    <CalendarDays size={13}/>
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="dates-scope-section">
            <span className="dates-mini-label">Aplicar sobre</span>
            <div className="dates-scope-pills" role="group" aria-label="Alcance de aplicación">
              {SCOPE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={scope === option.value ? 'selected' : ''}
                  aria-pressed={scope === option.value}
                  onClick={() => {
                    setScope(option.value);
                    setSubmitError('');
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {scope === 'range' && (
              <div className="dates-two-col dates-range-row">
                <label className="dates-field-block">
                  <span className="dates-mini-label">Desde código #</span>
                  <input
                    className="dates-number-input"
                    type="number"
                    min={firstDocNumber}
                    max={lastDocNumber}
                    inputMode="numeric"
                    aria-label="Desde el código número"
                    value={rangeStart}
                    onChange={(event) => {
                      setRangeStart(event.target.value);
                      setSubmitError('');
                    }}
                  />
                </label>
                <label className="dates-field-block">
                  <span className="dates-mini-label">Hasta código #</span>
                  <input
                    className="dates-number-input"
                    type="number"
                    min={firstDocNumber}
                    max={lastDocNumber}
                    inputMode="numeric"
                    aria-label="Hasta el código número"
                    value={rangeEnd}
                    onChange={(event) => {
                      setRangeEnd(event.target.value);
                      setSubmitError('');
                    }}
                  />
                </label>
              </div>
            )}
          </div>

          {(submitError || (codes.length > 0 && !planPreview.ok && submitError)) ? (
            <p className="field-error dates-menu-error" role="alert">{submitError || planPreview.error}</p>
          ) : (
            <div className="dates-preview-summary" role="status" aria-live="polite">
              {planPreview.ok || !codes.length ? planPreview.summary : planPreview.error}
            </div>
          )}
        </div>

        <div className="dates-menu-footer">
          <button
            type="button"
            className="text-button dates-clear-btn"
            disabled={!assignedCount}
            onClick={() => {
              onClearDates();
              setSubmitError('');
            }}
          >
            <Trash2 size={13}/>Borrar fechas
          </button>
          <div className="dates-footer-actions">
            <button type="button" className="button button-secondary" onClick={() => closeMenu(true)}>Cerrar</button>
            <button type="button" className="button button-primary" disabled={!codes.length} onClick={handleApply}>
              <Check size={15}/>Aplicar fechas
            </button>
          </div>
        </div>
      </div>,
      document.body,
    )}

    {calendarTarget && (
      <DateEditor
        anchor={calendarTarget.anchor}
        heading={calendarTarget.heading}
        subheading="Elige una fecha en el calendario"
        allowClear={false}
        value={calendarTarget.value}
        onClose={closeCalendar}
        onApply={calendarTarget.onSelect}
      />
    )}
  </>;
}
