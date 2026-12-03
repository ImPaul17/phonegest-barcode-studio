import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { formatDate, getDocumentGeometry } from '../../shared/index.mjs';
import type { Settings } from '../types';
import DateEditor from './DateEditor';

interface Props {
  codes: string[];
  dates: string[];
  settings: Settings;
  page: number;
  zoom: number;
  onChange(index: number, date: string): void;
}

/** Editor controls live outside the sandboxed, script-free PDF document. */
export default function DocumentDates({ codes, dates, settings, page, zoom, onChange }: Props) {
  const [editing, setEditing] = useState<{ index: number; anchor: HTMLButtonElement } | null>(null);
  const close = useCallback(() => setEditing(null), []);
  useEffect(close, [close, codes, zoom, page, settings.layout]);
  const geometry = getDocumentGeometry(settings);
  const start = page * geometry.rowsPerPage;
  const badgeScale = Math.min(1.85, 1 / Math.min(1, zoom));
  const hitHeight = Math.min(24 / zoom, geometry.rowHeightMm * 96 / 25.4 * 0.72);
  return <div className="document-dates" role="group" aria-label="Fechas de las etiquetas">
    {codes.slice(start, start + geometry.rowsPerPage).map((code, row) => {
      const index = start + row;
      const date = dates[index] || '';
      return <button type="button" key={index} className={`document-date-control ${date ? 'has-date' : 'is-empty'}`} data-date-index={index} style={{ left: `${geometry.paddingLeftMm - 8.5}mm`, top: `${geometry.labelsTopMm + row * geometry.rowHeightMm + geometry.dateCenterOffsetMm}mm`, width: `${geometry.dateWidthMm + 8.5}mm`, height: `max(${geometry.detailsHeightMm}mm, ${hitHeight}px)` }} aria-label={date ? `Cambiar fecha del código ${index + 1}, ${formatDate(date)}` : `Añadir fecha al código ${index + 1}`} title={date ? `${formatDate(date)} · Cambiar fecha` : 'Añadir fecha a esta etiqueta'} aria-haspopup="dialog" aria-expanded={editing?.index === index} onPointerDown={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()} onClick={event => setEditing({ index, anchor: event.currentTarget })}>
        {!date && <span className="document-date-placeholder" aria-hidden="true">Fecha</span>}
        <span className={date ? 'document-date-pencil' : 'document-date-plus'} style={{ transform: `translateY(-50%) scale(${badgeScale})` }}>{date ? <Pencil size={10}/> : <Plus size={12} strokeWidth={2.3}/>}</span>
        <span className="sr-only">{code}</span>
      </button>;
    })}
    {editing && <DateEditor anchor={editing.anchor} index={editing.index} code={codes[editing.index]} value={dates[editing.index] || ''} onClose={close} onApply={date => onChange(editing.index, date)}/>}
  </div>;
}
