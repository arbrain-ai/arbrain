'use client'
/**
 * Burbuja de formato (7 dic 2026): aparece al seleccionar texto. Negrita, cursiva, subrayado, tachado, resaltado con la
 * paleta de Notion y enlace (⌘K). En el teléfono va DEBAJO de la selección: arriba sale el menú del sistema.
 * Los botones no roban el foco (preventDefault al apretar; con el dedo actúan al apoyarlo): la selección y el teclado virtual siguen.
 * Fase 2: «Comentar» y «Preguntar a Levy» sobre lo seleccionado (abren el Redactor de la vista con esa cita).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { Bold, Check, Highlighter, Italic, Link2, MessageCircleQuestion, MessageSquarePlus, Strikethrough, Underline, Unlink, X } from 'lucide-react'
import { tr } from '@/shared/i18n'
import { COLORES_RESALTADO, type ColorResaltado } from '../contrato'
import { colocar, esTactil } from './flotante'
import { enfocar } from './bloques'
import e from '../editor.module.css'
import pal from '../paleta.module.css'

const ATAJO = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl+'
export const NOMBRE_COLOR: Record<ColorResaltado, string> = { amarillo: 'Amarillo', verde: 'Verde', azul: 'Azul', morado: 'Morado', rosa: 'Rosa', rojo: 'Rojo', naranja: 'Naranja', gris: 'Gris' }

let ultimoToque = 0
/**
 * Un botón de la burbuja que actúa sin perder la selección. Con el dedo actúa al apoyarlo: en WebKit táctil el «click»
 * llega después de que el editor perdió el foco y la burbuja ya se fue. Con ratón o teclado, el click de siempre.
 */
export const pulsar = (fn: () => void) => ({
  onMouseDown: (ev: React.MouseEvent) => ev.preventDefault(),
  onPointerDown: (ev: React.PointerEvent) => { if (ev.pointerType !== 'mouse') { ev.preventDefault(); ultimoToque = Date.now(); fn() } },
  onClick: () => { if (Date.now() - ultimoToque > 700) fn() },
})

export function Burbuja({ editor, enlazar, setEnlazar, comentar }: { editor: Editor; enlazar: boolean; setEnlazar: (v: boolean) => void; comentar?: (pregunta: boolean) => void }) {
  const [tic, setTic] = useState(0)
  const [colores, setColores] = useState(false)
  const caja = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useEffect(() => {
    const t = () => setTic(x => x + 1)
    editor.on('selectionUpdate', t); editor.on('transaction', t); editor.on('focus', t); editor.on('blur', t)
    // si la hoja se mueve sin transacción (enfoque, índice, ancho del panel), la burbuja se vuelve a colocar
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(t)
    ro?.observe(editor.view.dom)
    window.addEventListener('resize', t)
    return () => { editor.off('selectionUpdate', t); editor.off('transaction', t); editor.off('focus', t); editor.off('blur', t); ro?.disconnect(); window.removeEventListener('resize', t) }
  }, [editor])
  const { state } = editor
  const sel = state.selection
  const hay = sel instanceof TextSelection && !sel.empty && !sel.$from.parent.type.spec.code
  const visible = hay && (editor.isFocused || enlazar || colores)
  useEffect(() => { if (!hay) { setColores(false); setEnlazar(false) } }, [hay, setEnlazar])
  useLayoutEffect(() => {
    if (!visible) { setPos(null); return }
    const a = editor.view.coordsAtPos(sel.from), b = editor.view.coordsAtPos(sel.to)
    const rect = { left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom) }
    setPos(colocar(rect, caja.current?.offsetWidth ?? 300, caja.current?.offsetHeight ?? 40, esTactil() ? 'abajo' : 'arriba'))
  }, [visible, sel.from, sel.to, editor, enlazar, colores, tic])
  if (!visible) return null

  const activo = (m: string, attrs?: Record<string, unknown>) => editor.isActive(m, attrs)
  const marca = (m: 'bold' | 'italic' | 'underline' | 'strike') => enfocar(editor).toggleMark(m).run()
  const colorActual = COLORES_RESALTADO.find(c => activo('highlight', { color: c === 'amarillo' ? null : c }) || (c === 'amarillo' && activo('highlight', { color: 'amarillo' })))
  const resaltar = (c: ColorResaltado | null) => {
    const ch = enfocar(editor).unsetMark('highlight')
    if (c) ch.setMark('highlight', { color: c })
    ch.run(); setColores(false)
  }
  const botones: { m: 'bold' | 'italic' | 'underline' | 'strike'; Icono: typeof Bold; nombre: string; atajo: string }[] = [
    { m: 'bold', Icono: Bold, nombre: 'Negrita', atajo: `${ATAJO}B` },
    { m: 'italic', Icono: Italic, nombre: 'Cursiva', atajo: `${ATAJO}I` },
    { m: 'underline', Icono: Underline, nombre: 'Subrayado', atajo: `${ATAJO}U` },
    { m: 'strike', Icono: Strikethrough, nombre: 'Tachado', atajo: `${ATAJO}⇧S` },
  ]
  return createPortal(<div ref={caja} className={`${e.flotante} ${pal.paleta} ${e.burbuja}`} data-burbuja role="toolbar" aria-label={tr('Formato')}
    style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}>
    {enlazar ? <CampoEnlace editor={editor} cerrar={() => setEnlazar(false)} />
      : <>
        {botones.map(b => <button key={b.m} type="button" {...pulsar(() => marca(b.m))} className={e.boton} aria-pressed={activo(b.m)} title={`${tr(b.nombre)} (${b.atajo})`} aria-label={tr(b.nombre)}
 ><b.Icono size={15} aria-hidden /></button>)}
        <span className={e.sep} aria-hidden />
        <button type="button" {...pulsar(() => setColores(!colores))} className={e.boton} aria-pressed={!!colorActual} aria-expanded={colores} data-resaltar
          title={`${tr('Resaltar')} (${ATAJO}⇧H)`} aria-label={tr('Resaltar')} >
          <Highlighter size={15} aria-hidden /><i className={e.muestra} data-color={colorActual ?? 'amarillo'} aria-hidden />
        </button>
        <button type="button" {...pulsar(() => setEnlazar(true))} className={e.boton} aria-pressed={activo('link')} title={`${tr('Enlace')} (${ATAJO}K)`} aria-label={tr('Enlace')}
 ><Link2 size={15} aria-hidden /></button>
        {comentar && <>
          <span className={e.sep} aria-hidden />
          <button type="button" {...pulsar(() => comentar(false))} className={e.boton} title={tr('Comentar lo seleccionado')} aria-label={tr('Comentar')} data-burbuja-comentar
 ><MessageSquarePlus size={15} aria-hidden /><span className={e.textoBoton}>{tr('Comentar')}</span></button>
          <button type="button" {...pulsar(() => comentar(true))} className={e.boton} title={tr('Preguntarle a Levy sobre lo seleccionado')} aria-label={tr('Preguntar a Levy')} data-burbuja-preguntar
 ><MessageCircleQuestion size={15} aria-hidden /><span className={e.textoBoton}>{tr('Preguntar a Levy')}</span></button>
        </>}
        {colores && <div className={e.paleta} role="menu" aria-label={tr('Color de resaltado')}>
          {COLORES_RESALTADO.map(c => <button key={c} type="button" {...pulsar(() => resaltar(c))} role="menuitemradio" aria-checked={colorActual === c} data-color={c}
            className={e.color} title={tr(NOMBRE_COLOR[c])} aria-label={tr(NOMBRE_COLOR[c])}  />)}
          <button type="button" {...pulsar(() => resaltar(null))} className={e.quitarColor} title={tr('Quitar resaltado')} aria-label={tr('Quitar resaltado')}><X size={13} aria-hidden /></button>
        </div>}
      </>}
  </div>, document.body)
}

function CampoEnlace({ editor, cerrar }: { editor: Editor; cerrar: () => void }) {
  const previo = String(editor.getAttributes('link').href ?? '')
  const [url, setUrl] = useState(previo)
  const campo = useRef<HTMLInputElement>(null)
  useEffect(() => { campo.current?.focus(); campo.current?.select() }, [])
  const aplicar = () => {
    const u = url.trim()
    const ch = enfocar(editor).extendMarkRange('link')
    if (!u) ch.unsetMark('link').run()
    else ch.setMark('link', { href: /^([a-z][a-z0-9+.-]*:|\/|#|\.)/i.test(u) ? u : `https://${u}` }).run()
    cerrar()
  }
  return <form className={e.enlace} onSubmit={ev => { ev.preventDefault(); aplicar() }}>
    <input ref={campo} value={url} onChange={ev => setUrl(ev.target.value)} placeholder={tr('Pega o escribe un enlace')} aria-label={tr('Enlace')} inputMode="url" autoCapitalize="off" autoCorrect="off"
      onKeyDown={ev => { if (ev.key === 'Escape') { ev.preventDefault(); cerrar(); editor.commands.focus() } }} />
    <button type="submit" className={e.boton} title={tr('Aplicar')} aria-label={tr('Aplicar')}><Check size={15} aria-hidden /></button>
    {previo && <button type="button" className={e.boton} title={tr('Quitar enlace')} aria-label={tr('Quitar enlace')}
      onClick={() => { enfocar(editor).extendMarkRange('link').unsetMark('link').run(); cerrar() }}><Unlink size={15} aria-hidden /></button>}
  </form>
}
