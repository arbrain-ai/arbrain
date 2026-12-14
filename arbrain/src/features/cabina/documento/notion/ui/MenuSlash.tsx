'use client'
/** Menú «/» (7 dic 2026): la lista filtrada que abre Suggestion. Flechas y Enter desde el editor; toque o clic aquí. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Code2, Heading1, Heading2, Heading3, ImageIcon, Lightbulb, List, ListChecks, ListOrdered, Minus, Quote, Sparkles, Table, Type } from 'lucide-react'
import { tr } from '@/shared/i18n'
import type { BloqueSlash } from '../contrato'
import { esGuion, type EstadoSlash, type ItemSlash } from './extensiones-ui'
import { colocar } from './flotante'
import e from '../editor.module.css'
import pal from '../paleta.module.css'

export const ICONOS: Record<BloqueSlash, typeof Type> = {
  texto: Type, h1: Heading1, h2: Heading2, h3: Heading3, lista: List, numerada: ListOrdered, casilla: ListChecks, tabla: Table,
  callout: Lightbulb, levy: Sparkles, imagen: ImageIcon, separador: Minus, cita: Quote, codigo: Code2,
}

export function MenuSlash({ estado, indice, alElegir, alApuntar }: { estado: EstadoSlash; indice: number; alElegir: (i: ItemSlash) => void; alApuntar: (i: number) => void }) {
  const caja = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const r = estado.rect
    if (!r) return
    setPos(colocar(r, caja.current?.offsetWidth ?? 260, caja.current?.offsetHeight ?? 320))
  }, [estado.rect, estado.items.length])
  // la opción apuntada se mantiene a la vista al bajar con flechas
  useEffect(() => { caja.current?.querySelector<HTMLElement>('[data-apuntado]')?.scrollIntoView({ block: 'nearest' }) }, [indice])
  return createPortal(<div ref={caja} className={`${e.flotante} ${pal.paleta}`} data-menu-slash role="listbox" aria-label={tr('Insertar bloque')}
    style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }} onMouseDown={ev => ev.preventDefault()}>
    {estado.items.length ? estado.items.map((it, i) => {
      // los comandos del guion ya llegan traducidos; los bloques del catálogo, en español
      const g = esGuion(it)
      const Icono = g ? it.Icono : ICONOS[it.tipo]
      return <button key={g ? `guion-${it.guion}` : it.tipo} type="button" role="option" aria-selected={i === indice} data-apuntado={i === indice || undefined}
        data-bloque={g ? undefined : it.tipo} data-guion={g ? it.guion : undefined}
        className={e.opcion} onMouseEnter={() => alApuntar(i)} onClick={() => alElegir(it)}>
        <span className={e.opcionIcono}><Icono size={16} aria-hidden /></span>
        <span className={e.opcionTexto}><b>{g ? it.nombre : tr(it.nombre)}</b><small>{g ? it.ayuda : tr(it.ayuda)}</small></span>
      </button>
    }) : <p className={e.vacio}>{tr('Sin bloques con ese nombre')}</p>}
  </div>, document.body)
}
