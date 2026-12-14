'use client'
/**
 * El asa de los bloques (7 dic 2026), como en Notion: ⋮⋮ a la izquierda del bloque bajo el ratón (en táctil, del bloque
 * que tocaste). Arrastrarla mueve el bloque (el arrastre nativo de ProseMirror: `view.dragging` con el bloque elegido);
 * tocarla abre su menú: convertir, duplicar, subir, bajar, borrar. Subir y bajar son el «arrastrar» del teléfono.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { ArrowDown, ArrowUp, Copy, GripVertical, Trash2 } from 'lucide-react'
import { tr } from '@/shared/i18n'
import { borrarBloque, bloqueEn, CATALOGO, CONVERTIBLES, convertirBloque, duplicarBloque, moverBloque, type ContextoBloques } from './bloques'
import { ICONOS } from './MenuSlash'
import { colocar, esTactil } from './flotante'
import e from '../editor.module.css'
import pal from '../paleta.module.css'

interface Puesto { pos: number; top: number }

export function Asa({ editor, marco, hoja, ctx }: { editor: Editor; marco: React.RefObject<HTMLDivElement | null>; hoja: React.RefObject<HTMLDivElement | null>; ctx: ContextoBloques }) {
  const [puesto, setPuesto] = useState<Puesto | null>(null)
  const [menu, setMenu] = useState<DOMRect | null>(null)
  const boton = useRef<HTMLButtonElement>(null)
  const fijo = useRef(false)   // con el menú abierto, el asa no sigue al ratón

  /** Dónde va el asa del bloque que empieza en `pos`: a la altura de su primera línea. */
  const medir = (pos: number | null) => {
    const m = marco.current
    if (pos == null || !m) return setPuesto(null)
    const dom = editor.view.nodeDOM(pos) as HTMLElement | null
    if (!dom || dom.nodeType !== 1) return setPuesto(null)
    const rm = m.getBoundingClientRect(), rb = dom.getBoundingClientRect()
    const escala = m.offsetHeight ? rm.height / m.offsetHeight : 1
    const linea = parseFloat(getComputedStyle(dom).lineHeight) || 24
    const alto = Math.min(rb.height / escala, linea)
    setPuesto({ pos, top: (rb.top - rm.top) / escala + alto / 2 - 12 })
  }
  const medirRef = useRef(medir); medirRef.current = medir

  // Escritorio: el bloque bajo el ratón (también desde el margen izquierdo de la hoja).
  useEffect(() => {
    const h = hoja.current
    if (!h) return
    const mover = (ev: MouseEvent) => {
      if (fijo.current || esTactil() || (ev.target as HTMLElement).closest('[data-asa]')) return
      const r = editor.view.dom.getBoundingClientRect()
      if (ev.clientY < r.top || ev.clientY > r.bottom) return
      const p = editor.view.posAtCoords({ left: r.left + 8, top: ev.clientY })
      medirRef.current(p ? bloqueEn(editor, p.inside >= 0 ? p.inside : p.pos) : null)
    }
    const salir = () => { if (!fijo.current && !esTactil()) setPuesto(null) }
    h.addEventListener('mousemove', mover); h.addEventListener('mouseleave', salir)
    return () => { h.removeEventListener('mousemove', mover); h.removeEventListener('mouseleave', salir) }
  }, [editor, hoja])

  // Táctil: el bloque donde quedó el cursor. Y en los dos: si el documento cambia, el asa se vuelve a medir.
  useEffect(() => {
    const alCambiar = () => {
      if (fijo.current) return
      if (esTactil()) {
        const { $from } = editor.state.selection
        medirRef.current(editor.isFocused && $from.depth >= 1 ? $from.before(1) : null)
      } else setPuesto(p => { if (p) requestAnimationFrame(() => medirRef.current(p.pos < editor.state.doc.content.size ? bloqueEn(editor, p.pos) : null)); return p })
    }
    editor.on('selectionUpdate', alCambiar); editor.on('update', alCambiar); editor.on('focus', alCambiar)
    return () => { editor.off('selectionUpdate', alCambiar); editor.off('update', alCambiar); editor.off('focus', alCambiar) }
  }, [editor])

  const abrir = () => { if (!puesto || !boton.current) return; fijo.current = true; setMenu(boton.current.getBoundingClientRect()) }
  const cerrar = () => { fijo.current = false; setMenu(null) }

  const arrastrar = (ev: React.DragEvent) => {
    if (!puesto) return
    const { view } = editor
    const sel = NodeSelection.create(view.state.doc, puesto.pos)
    view.dispatch(view.state.tr.setSelection(sel))
    view.dragging = { slice: sel.content(), move: true }
    const dom = view.nodeDOM(puesto.pos) as HTMLElement | null
    ev.dataTransfer.effectAllowed = 'copyMove'
    ev.dataTransfer.setData('text/plain', sel.node.textContent || ' ')
    if (dom) ev.dataTransfer.setDragImage(dom, 0, 0)
  }

  if (!puesto) return null
  return <>
    <button ref={boton} type="button" className={e.asa} data-asa style={{ top: puesto.top }} draggable
      aria-label={tr('Mover o cambiar este bloque')} title={tr('Arrastra para mover · clic para opciones')} aria-haspopup="menu" aria-expanded={!!menu}
      onMouseDown={ev => ev.stopPropagation()} onDragStart={arrastrar} onDragEnd={() => { editor.view.dragging = null }}
      onClick={() => (menu ? cerrar() : abrir())}><GripVertical size={16} aria-hidden /></button>
    {menu && <MenuAsa editor={editor} pos={puesto.pos} rect={menu} ctx={ctx} cerrar={cerrar} reubicar={p => { cerrar(); requestAnimationFrame(() => medirRef.current(p)) }} />}
  </>
}

function MenuAsa({ editor, pos, rect, ctx, cerrar, reubicar }: { editor: Editor; pos: number; rect: DOMRect; ctx: ContextoBloques; cerrar: () => void; reubicar: (p: number | null) => void }) {
  const caja = useRef<HTMLDivElement>(null)
  const [donde, setDonde] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => { setDonde(colocar({ left: rect.right, top: rect.top, bottom: rect.top }, caja.current?.offsetWidth ?? 220, caja.current?.offsetHeight ?? 360)) }, [rect])
  useEffect(() => {
    const fuera = (ev: PointerEvent) => { if (!caja.current?.contains(ev.target as Node) && !(ev.target as HTMLElement).closest('[data-asa]')) cerrar() }
    const tecla = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.preventDefault(); cerrar() } }
    document.addEventListener('pointerdown', fuera, true); window.addEventListener('keydown', tecla)
    return () => { document.removeEventListener('pointerdown', fuera, true); window.removeEventListener('keydown', tecla) }
  }, [cerrar])
  const n = editor.state.doc.nodeAt(pos)
  const i = editor.state.doc.resolve(pos).index(0)
  const accion = (fn: () => void) => () => { fn(); cerrar() }
  return createPortal(<div ref={caja} className={`${e.flotante} ${pal.paleta} ${e.menuAsa}`} role="menu" data-menu-asa aria-label={tr('Opciones del bloque')} style={{ left: donde?.left ?? -9999, top: donde?.top ?? -9999 }}>
    <p className={e.rotulo}>{tr('Convertir en')}</p>
    <div className={e.convertir}>
      {CONVERTIBLES.map(t => { const it = CATALOGO.find(c => c.tipo === t)!; const Icono = ICONOS[t]
        return <button key={t} type="button" role="menuitem" className={e.opcionChica} title={tr(it.nombre)} aria-label={tr(it.nombre)} data-convertir={t}
          onClick={accion(() => convertirBloque(editor, pos, t, ctx))}><Icono size={15} aria-hidden /></button> })}
    </div>
    <span className={e.linea} aria-hidden />
    <button type="button" role="menuitem" className={e.opcion} onClick={accion(() => duplicarBloque(editor, pos))}><span className={e.opcionIcono}><Copy size={15} aria-hidden /></span>{tr('Duplicar')}</button>
    <button type="button" role="menuitem" className={e.opcion} disabled={i === 0} onClick={() => reubicar(moverBloque(editor, pos, -1))}><span className={e.opcionIcono}><ArrowUp size={15} aria-hidden /></span>{tr('Subir')}</button>
    <button type="button" role="menuitem" className={e.opcion} disabled={i >= editor.state.doc.childCount - 1} onClick={() => reubicar(moverBloque(editor, pos, 1))}><span className={e.opcionIcono}><ArrowDown size={15} aria-hidden /></span>{tr('Bajar')}</button>
    <button type="button" role="menuitem" className={`${e.opcion} ${e.peligro}`} disabled={!n} data-borrar-bloque onClick={accion(() => borrarBloque(editor, pos))}><span className={e.opcionIcono}><Trash2 size={15} aria-hidden /></span>{tr('Borrar')}</button>
  </div>, document.body)
}
