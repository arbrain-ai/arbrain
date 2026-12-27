'use client'
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as TeclaReact } from 'react'
import { addMonths, format, parseISO, startOfMonth } from 'date-fns'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { tr } from '@/shared/i18n'
import { localeFechas } from '@/shared/i18n/fechas'
import { dayKey } from './model'
import { diaConTecla, focoEnMes, semanasDelMes } from './mes-fecha'
import { calendarAction } from './shortcuts'
import type { CalendarMode } from './types'
import s from './mes-fecha.module.css'

/**
 * El menú de la fecha (22 dic 2026, el dueño sobre el calendario del sistema: «esta interfaz me parece muy anticuada»). Un mes propio con la
 * marca: morado lo que se está viendo (el día o el tramo de la Semana), ámbar hoy; debajo, Año · Agenda · Rutinas.
 *
 * - Un toque en un día lleva ahí en la escala en la que estabas.
 * - Teclado completo (mes-fecha.ts); las letras del calendario (D S M H Y A 7, T) valen también aquí dentro. Esc cierra y devuelve el foco.
 * - Nunca sale del panel: su ancho y su alto se miden contra el calendario; si no cabe, se desplaza por dentro.
 */
export function MesFecha({ fecha, tramo, vistas, onFecha, onVista, onHoy, onCerrar }: {
  /** El ancla del calendario: de qué mes parte y dónde nace el foco. */
  fecha: Date
  /** Lo que se ve ahora (el Día, la ventana de la Semana). null en Mes, Año…: ahí no hay un día elegido. */
  tramo: { desde: string; hasta: string } | null
  vistas: { id: CalendarMode; etiqueta: string; tecla: string; activa: boolean }[]
  onFecha: (dia: string) => void
  onVista: (modo: CalendarMode) => void
  onHoy: () => void
  /** `foco`: devolverlo al botón de la fecha (Esc), no cuando el foco ya se fue a otro lado. */
  onCerrar: (foco: boolean) => void
}) {
  const hoy = dayKey(new Date())
  const [foco, setFoco] = useState(() => tramo?.desde ?? (startOfMonth(fecha).getTime() === startOfMonth(new Date()).getTime() ? hoy : dayKey(fecha)))
  const [mes, setMes] = useState(() => startOfMonth(parseISO(foco)))
  const raiz = useRef<HTMLDivElement>(null)
  // El foco sigue al día solo cuando lo mueve el teclado (o al abrir): las flechas del menú lo conservan en su botón.
  const enfocar = useRef(true)
  useEffect(() => {
    if (!enfocar.current) return
    enfocar.current = false
    raiz.current?.querySelector<HTMLElement>(`[data-dia="${foco}"]`)?.focus({ preventScroll: true })
  }, [foco, mes])
  // El alto que queda bajo la barra, en px del documento (offset*): no cambian con el zoom de la interfaz.
  const [tope, setTope] = useState<number | null>(null)
  useLayoutEffect(() => {
    const el = raiz.current, marco = el?.closest<HTMLElement>('[data-planning-calendar]')
    if (!el || !marco) return
    const medir = () => setTope(Math.max(180, marco.clientHeight - el.offsetTop - 8))
    medir()
    const o = new ResizeObserver(medir); o.observe(marco)
    return () => o.disconnect()
  }, [])

  const pasarMes = (n: number) => { const m = addMonths(mes, n); setMes(m); setFoco(focoEnMes(foco, m)) }
  const teclas = (e: TeclaReact<HTMLDivElement>) => {
    const suyo = () => { e.preventDefault(); e.stopPropagation() }
    if (e.key === 'Escape') { suyo(); onCerrar(true); return }
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const t = e.target as HTMLElement, destino = t === raiz.current || t.closest('[data-dia]') ? diaConTecla(foco, e.key, e.shiftKey) : null
    if (destino) { suyo(); enfocar.current = true; setFoco(destino); setMes(startOfMonth(parseISO(destino))); return }
    const accion = calendarAction(e.nativeEvent)
    if (accion?.type === 'today') { suyo(); onHoy() } else if (accion?.type === 'mode') { suyo(); onVista(accion.mode) }
  }

  // tabIndex -1: en WebKit (la app de escritorio) un clic no enfoca el botón sino al ancestro enfocable; sin esto era el panel, y el menú se
  // cerraba al tocar las flechas de mes.
  return <div ref={raiz} tabIndex={-1} className={s.menu} role="dialog" aria-label={tr('Ir a fecha')} data-mes-fecha style={tope ? { maxHeight: tope } : undefined} onKeyDown={teclas}
    onBlur={e => { const a = e.relatedTarget as HTMLElement | null; if (a && !a.closest('[data-more-menu]')) onCerrar(false) }}>
    <header className={s.cabeza}>
      <button type="button" className={s.flecha} aria-label={tr('Mes anterior')} onClick={() => pasarMes(-1)}><ChevronLeft size={16} aria-hidden /></button>
      <strong aria-live="polite">{format(mes, 'LLLL yyyy', { locale: localeFechas() })}</strong>
      <button type="button" className={s.flecha} aria-label={tr('Mes siguiente')} onClick={() => pasarMes(1)}><ChevronRight size={16} aria-hidden /></button>
    </header>
    <div role="grid" aria-label={format(mes, 'LLLL yyyy', { locale: localeFechas() })} className={s.rejilla}>
      <div role="row" className={s.fila}>{semanasDelMes(mes, hoy, null)[0].map(d => <span key={d.dia} role="columnheader" aria-label={format(parseISO(d.dia), 'EEEE', { locale: localeFechas() })}>{format(parseISO(d.dia), 'EEEEE', { locale: localeFechas() })}</span>)}</div>
      {semanasDelMes(mes, hoy, tramo?.desde ?? null, tramo?.hasta ?? null).map(fila => <div key={fila[0].dia} role="row" className={s.fila}>{fila.map(d => <div key={d.dia} role="gridcell" aria-selected={d.elegido} className={s.celda}
        data-elegido={d.elegido || undefined} data-inicio={d.inicio || undefined} data-fin={d.fin || undefined}>
        <button type="button" data-dia={d.dia} tabIndex={d.dia === foco ? 0 : -1} data-fuera={!d.enMes || undefined} aria-current={d.hoy ? 'date' : undefined}
          aria-label={`${format(parseISO(d.dia), tr("EEEE d 'de' MMMM"), { locale: localeFechas() })}${d.hoy ? ` (${tr('hoy')})` : ''}`} onClick={() => onFecha(d.dia)}>{d.numero}</button>
      </div>)}</div>)}
    </div>
    <div className={s.vistas} role="group" aria-label={tr('Más vistas')}>{vistas.map(v => <button key={v.id} type="button" aria-pressed={v.activa} aria-keyshortcuts={v.tecla} onClick={() => onVista(v.id)}>{v.etiqueta}<kbd aria-hidden>{v.tecla}</kbd></button>)}</div>
  </div>
}
