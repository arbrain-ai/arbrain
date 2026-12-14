'use client'
/**
 * Historial del documento (7 dic 2026, fase 2): botón con reloj en la barra; abre la lista de commits que tocaron el
 * archivo (`GET /api/cabina/documento/historial`). Elegir uno abre «Cambios» contra esa versión (`comparar=<sha>`).
 */
import { useEffect, useRef, useState } from 'react'
import { History } from 'lucide-react'
import { localeIntl, tr } from '@/shared/i18n'
import e from '../editor.module.css'

interface Commit { sha: string; fecha: string; autor: string; mensaje: string }

/** «hace 3 horas», «ayer», «hace 2 semanas». */
export function fechaRelativa(iso: string, ahora = Date.now()): string {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return iso
  const s = Math.round((t - ahora) / 1000)
  const rtf = new Intl.RelativeTimeFormat(localeIntl(), { numeric: 'auto' })
  const pasos: [Intl.RelativeTimeFormatUnit, number][] = [['second', 60], ['minute', 60], ['hour', 24], ['day', 7], ['week', 4.35], ['month', 12], ['year', Infinity]]
  let v = s
  for (const [u, k] of pasos) { if (Math.abs(v) < k) return rtf.format(Math.round(v), u); v /= k }
  return iso
}

export function BotonHistorial({ ruta, className, alElegir }: { ruta: string; className: string; alElegir: (sha: string) => void }) {
  const [abierto, setAbierto] = useState(false)
  const [estado, setEstado] = useState<{ commits?: Commit[]; error?: string } | null>(null)
  const caja = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!abierto) return
    let vivo = true
    setEstado(null)
    fetch(`/api/cabina/documento/historial?ruta=${encodeURIComponent(ruta)}`, { cache: 'no-store' })
      .then(async r => { const b = await r.json().catch(() => ({})) as { commits?: Commit[]; error?: string }; if (vivo) setEstado(r.ok ? { commits: Array.isArray(b.commits) ? b.commits : [] } : { error: b.error ?? tr('No se pudo leer el historial.') }) })
      .catch(() => { if (vivo) setEstado({ error: tr('No se pudo leer el historial.') }) })
    const fuera = (ev: PointerEvent) => { if (!caja.current?.contains(ev.target as Node)) setAbierto(false) }
    const tecla = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setAbierto(false) }
    document.addEventListener('pointerdown', fuera, true); window.addEventListener('keydown', tecla)
    return () => { vivo = false; document.removeEventListener('pointerdown', fuera, true); window.removeEventListener('keydown', tecla) }
  }, [abierto, ruta])
  return <div ref={caja} className={e.historialCaja}>
    <button type="button" className={className} aria-expanded={abierto} aria-haspopup="dialog" onClick={() => setAbierto(!abierto)} data-historial-boton aria-label={tr('Historial')}
      title={tr('Versiones anteriores de este archivo')}><History size={13} aria-hidden /><span className={e.textoBarra}>{tr('Historial')}</span></button>
    {abierto && <div className={e.historial} role="dialog" aria-label={tr('Historial')} data-historial>
      <p className={e.rotulo}>{tr('Historial')}</p>
      {!estado ? <p className={e.vacio}>{tr('Leyendo el historial…')}</p>
        : estado.error ? <p className={e.vacio}>{tr(estado.error)}</p>
        : !estado.commits?.length ? <p className={e.vacio} data-sin-historial>{tr('Este archivo no tiene historial en git todavía.')}</p>
        : <ol className={e.historialLista}>{estado.commits.map(c => <li key={c.sha}>
          <button type="button" className={e.sugIr} onClick={() => { setAbierto(false); alElegir(c.sha) }} title={c.sha.slice(0, 10)}>
            <span>{c.mensaje || c.sha.slice(0, 7)}</span>
            <small>{c.autor} · <time dateTime={c.fecha}>{fechaRelativa(c.fecha)}</time></small>
          </button>
        </li>)}</ol>}
    </div>}
  </div>
}
