'use client'
import { localeIntl, tr, trMarca } from '@/shared/i18n'
import { useEffect, useRef, type Ref, type RefObject } from 'react'
import { Clock3, X } from 'lucide-react'
import { PopoverAnclado } from '@/shared/components/PopoverAnclado'
import { ventanaCorta } from '@/shared/lib/uso-modelo'
import { nivelPct, textoPct, type ContextoConversacion } from '../lib/contexto-conversacion'

// Contexto de la conversación en la barra de escribir (2 oct 2026): un anillo con «8 %» junto al
// modelo y el esfuerzo. Hover: la línea completa (title). Toque o clic: el detalle, también en el
// teléfono, donde no hay hover. Sin dato del motor no se pinta nada.

const COLOR = { ok: 'text-brand-ink', aviso: 'text-amber-500', alto: 'text-red-500', 'sin-dato': 'text-muted' } as const

export function ContextoChip({ contexto, open, onToggle, ref }: { contexto: ContextoConversacion | null; open: boolean; onToggle: () => void; ref?: Ref<HTMLButtonElement> }) {
  if (!contexto) return null
  const { pct, linea, estado } = contexto
  const r = 6.5, c = 2 * Math.PI * r
  const nivel = nivelPct(pct)
  // 15 dic 2026 (barra de la caja): el nivel viaja en `data-nivel` y el número toma el color del anillo cuando pide atención.
  return <button ref={ref} type="button" data-contexto-chip data-lectura={estado} data-contexto-pct={pct == null ? '' : pct.toFixed(1)} data-nivel={nivel} onClick={onToggle}
    aria-label={tr('Contexto de la conversación: {linea}', { linea: tr(linea) })} aria-expanded={open} aria-haspopup="dialog" title={tr(linea)}
    className="shrink-0 flex items-center gap-1 min-h-11 md:min-h-[var(--tam-control)] rounded-full px-2.5 text-[length:var(--tam-texto-control)] font-medium tabular-nums text-muted hover:text-foreground hover:bg-card-hover transition-colors select-none">
    {estado === 'pendiente' && <Clock3 size={15} aria-hidden />}
    {pct != null && <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden className={COLOR[nivel]}>
      <circle cx="8" cy="8" r={r} fill="none" stroke="currentColor" strokeOpacity={0.22} strokeWidth="2.25" />
      {/* Con uso real pero <1 % se pinta un trazo mínimo para que no parezca vacío. */}
      <circle cx="8" cy="8" r={r} fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round"
        strokeDasharray={`${Math.max(pct > 0 ? 1.2 : 0, (pct / 100) * c)} ${c}`} transform="rotate(-90 8 8)" />
    </svg>}
    <span data-contexto-numero className={nivel === 'aviso' || nivel === 'alto' ? COLOR[nivel] : undefined}>{pct != null ? (estado === 'estimado' ? '≈' : '') + textoPct(pct) : '…'}</span>
  </button>
}

function Fila({ k, v }: { k: string; v: string | null }) {
  if (!v) return null
  return <div className="flex items-baseline justify-between gap-4 text-sm"><dt className="text-muted">{tr(k)}</dt><dd className="text-right tabular-nums">{v}</dd></div>
}

/** Detalle del indicador, anclado al anillo con la primitiva de la barra (1 nov 2026: antes iba pegado arriba de la caja con 70dvh y se
 *  cortaba arriba con el zoom de la app). */
export function ContextoDetalle({ contexto, onClose, ancla }: { contexto: ContextoConversacion; onClose: () => void; ancla?: RefObject<HTMLElement | null> }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const fuera = (e: PointerEvent) => {
      const t = e.target as HTMLElement
      if (!t.closest('[data-contexto-chip]') && ref.current && !ref.current.contains(t)) onClose()
    }
    document.addEventListener('pointerdown', fuera)
    return () => document.removeEventListener('pointerdown', fuera)
  }, [onClose])
  useEffect(() => { ref.current?.focus({ preventScroll: true }) }, [])
  const cerrar = () => { onClose(); ancla?.current?.focus({ preventScroll: true }) }
  const { pct, usado, ventana, estado } = contexto
  return <PopoverAnclado ancla={ancla} panelRef={ref} ancho={320} role="dialog" aria-label={tr('Contexto de la conversación')} tabIndex={-1} data-contexto-detalle
    onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); cerrar() } }}
    className="rounded-2xl border border-border bg-card p-4 shadow-xl outline-none overflow-y-auto overscroll-contain">
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-sm font-semibold">{tr('Contexto de la conversación')}</h2>
      <button type="button" aria-label={tr('Cerrar')} onClick={cerrar} className="-mr-2 -mt-2 min-h-11 min-w-11 flex items-center justify-center rounded-xl hover:bg-foreground/5"><X size={18} /></button>
    </div>
    {pct != null && <div role="progressbar" aria-label={tr('Ventana usada')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-valuetext={contexto.linea} className="mt-2 h-1.5 rounded-full bg-foreground/10 overflow-hidden">
      <div className={`h-full rounded-full ${{ ok: 'bg-brand', aviso: 'bg-amber-500', alto: 'bg-red-500', 'sin-dato': '' }[nivelPct(pct)]}`} style={{ width: `${Math.max(pct > 0 ? 2 : 0, pct)}%` }} />
    </div>}
    <dl className="mt-3 space-y-1.5">
      <Fila k={trMarca('Ventana')} v={pct != null && ventana ? tr('{pct} de {ventana}', { pct: (estado === 'estimado' ? '≈' : '') + pct.toLocaleString(localeIntl(), { maximumFractionDigits: 2 }) + ' %', ventana: ventanaCorta(ventana) }) : null} />
      <Fila k={estado === 'estimado' ? trMarca('Uso estimado') : trMarca('En uso')} v={usado != null && ventana ? tr('{usado} de {ventana} tokens', { usado: (estado === 'estimado' ? '≈' : '') + usado.toLocaleString(localeIntl()), ventana: ventana.toLocaleString(localeIntl()) }) : null} />
    </dl>
    <p className="mt-3 text-xs leading-relaxed text-muted">{estado === 'pendiente'
      ? tr('Esperando la primera lectura del contexto actual.')
      : estado === 'estimado'
        ? tr('Codex estimó el uso al compactar. La próxima lectura actualizará la cifra.')
        : tr('Última lectura del motor en esta conversación.')}</p>
  </PopoverAnclado>
}
