'use client'
/**
 * Menú «Más» de la barra del editor (fases 3 y 4, 7 dic 2026): lo que no se usa a cada rato (Teleprompter, Retención,
 * Ensayo, Plegar todo y, en el teléfono, Exportar y Dividir) va aquí para que la barra no se sature. Mismo patrón que
 * `Exportar`, pero el menú va por portal y con posición fija: en el teléfono el botón puede quedar a media fila y un menú
 * colgado de él se saldría de la pantalla.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Ellipsis } from 'lucide-react'
import { tr } from '@/shared/i18n'
import s from './f34.module.css'

export interface OpcionMas {
  id: string
  nombre: string
  ayuda?: string
  Icono: typeof Ellipsis
  /** Acción al elegir; si hay `href`, es una descarga. */
  hacer?: () => void
  href?: string
  pulsado?: boolean
}

const ANCHO = 260

export function MenuMas({ opciones, className }: { opciones: OpcionMas[]; className?: string }) {
  const [abierto, setAbierto] = useState(false)
  const boton = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    if (!abierto) { setPos(null); return }
    const r = boton.current?.getBoundingClientRect()
    if (!r) return
    const w = Math.min(ANCHO, window.innerWidth - 16)
    setPos({ left: Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)), top: r.bottom + 4 })
  }, [abierto])
  useEffect(() => {
    if (!abierto) return
    const fuera = (ev: PointerEvent) => { const t = ev.target as Node; if (!menu.current?.contains(t) && !boton.current?.contains(t)) setAbierto(false) }
    const tecla = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setAbierto(false) }
    const mover = () => setAbierto(false)
    document.addEventListener('pointerdown', fuera, true); window.addEventListener('keydown', tecla); window.addEventListener('resize', mover)
    return () => { document.removeEventListener('pointerdown', fuera, true); window.removeEventListener('keydown', tecla); window.removeEventListener('resize', mover) }
  }, [abierto])
  return <>
    <button ref={boton} type="button" className={className ?? s.botonBarra} aria-haspopup="menu" aria-expanded={abierto} onClick={() => setAbierto(!abierto)}
      data-mas aria-label={tr('Más')} title={tr('Más')}>
      <Ellipsis size={14} aria-hidden />
    </button>
    {abierto && createPortal(<div ref={menu} className={`${s.menu} ${s.menuFijo}`} role="menu" aria-label={tr('Más')} data-menu-mas
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}>
      {opciones.map(o => {
        const cuerpo = <><o.Icono size={15} aria-hidden className={s.icono} /><span className={s.opcionTexto}><b>{o.nombre}</b>{o.ayuda && <small>{o.ayuda}</small>}</span></>
        return o.href
          ? <a key={o.id} role="menuitem" className={s.opcion} href={o.href} download onClick={() => setAbierto(false)} data-mas-opcion={o.id}>{cuerpo}</a>
          : <button key={o.id} type="button" role="menuitemcheckbox" aria-checked={o.pulsado ?? false} className={s.opcion} data-mas-opcion={o.id}
              onClick={() => { setAbierto(false); o.hacer?.() }}>{cuerpo}</button>
      })}
    </div>, document.body)}
  </>
}
