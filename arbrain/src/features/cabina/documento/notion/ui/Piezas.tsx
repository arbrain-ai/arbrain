'use client'
/**
 * Piezas fijas del editor estilo Notion (7 dic 2026): índice de secciones, barra de buscar (⌘F) y pie con palabras y
 * duración. El pie cuenta todo el documento y, aparte, solo tu voz (lo que dices a cámara: `textoLimpio`).
 */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { ChevronDown, ChevronUp, Focus, ListTree, X } from 'lucide-react'
import { localeIntl, tr } from '@/shared/i18n'
import { BUSCAR } from './extensiones-ui'
import { enfocar } from './bloques'
import e from '../editor.module.css'

export interface Seccion { nivel: number; texto: string; pos: number }

/** Las secciones (H1–H3) del documento, en orden. */
export function secciones(editor: Editor): Seccion[] {
  const out: Seccion[] = []
  editor.state.doc.forEach((n, pos) => { if (n.type.name === 'heading' && Number(n.attrs.level) <= 3 && n.textContent.trim()) out.push({ nivel: Number(n.attrs.level), texto: n.textContent.trim(), pos }) })
  return out
}

/** Lleva a una sección: la trae arriba (bajo la barra fija) y deja el cursor al inicio, sin abrir el teclado del teléfono. */
export function irA(editor: Editor, pos: number, enfocar: boolean) {
  const dom = editor.view.nodeDOM(pos) as HTMLElement | null
  dom?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  const tr = editor.state.tr.setSelection(TextSelection.near(editor.state.doc.resolve(Math.min(pos + 1, editor.state.doc.content.size))))
  editor.view.dispatch(tr)
  if (enfocar) editor.view.focus()
}

export function Indice({ lista, actual, ir, comoHoja, cerrar }: { lista: Seccion[]; actual: number | null; ir: (pos: number) => void; comoHoja?: boolean; cerrar?: () => void }) {
  const cuerpo = <nav className={comoHoja ? e.indiceHoja : e.indice} aria-label={tr('Secciones')} data-indice>
    <p className={e.rotulo}>{tr('En este documento')}{comoHoja && <button type="button" className={e.boton} onClick={cerrar} aria-label={tr('Cerrar')}><X size={16} aria-hidden /></button>}</p>
    {lista.length ? <ol>{lista.map(s => <li key={s.pos} data-nivel={s.nivel}>
      <button type="button" aria-current={actual === s.pos ? 'location' : undefined} onClick={() => { ir(s.pos); cerrar?.() }} title={s.texto}>{s.texto}</button>
    </li>)}</ol> : <p className={e.vacio}>{tr('Sin títulos todavía: escribe / y elige Título.')}</p>}
  </nav>
  if (!comoHoja) return cuerpo
  return createPortal(<div className={e.velo} onClick={ev => { if (ev.target === ev.currentTarget) cerrar?.() }} data-indice-hoja>{cuerpo}</div>, document.body)
}

/** Barra de buscar dentro del documento: resalta, Enter siguiente, ⇧Enter anterior, Esc cierra. */
export function BarraBuscar({ editor, cerrar }: { editor: Editor; cerrar: () => void }) {
  const [q, setQ] = useState('')
  const [, setTic] = useState(0)
  const campo = useRef<HTMLInputElement>(null)
  useEffect(() => { campo.current?.focus(); campo.current?.select() }, [])
  useEffect(() => {
    const t = () => setTic(x => x + 1)
    editor.on('transaction', t)
    return () => { editor.off('transaction', t); editor.view.dispatch(editor.state.tr.setMeta(BUSCAR, { consulta: '', actual: 0 })) }
  }, [editor])
  const st = BUSCAR.getState(editor.state)
  const total = st?.coincidencias.length ?? 0
  const ir = (actual: number) => {
    editor.view.dispatch(editor.state.tr.setMeta(BUSCAR, { actual }))
    const c = BUSCAR.getState(editor.state)?.coincidencias[actual]
    if (!c) return
    const { node } = editor.view.domAtPos(c.from)
    const el = node.nodeType === 1 ? node as HTMLElement : node.parentElement
    el?.scrollIntoView({ block: 'center' })
  }
  const buscar = (v: string) => { setQ(v); editor.view.dispatch(editor.state.tr.setMeta(BUSCAR, { consulta: v, actual: 0 })); if (v) ir(0) }
  const paso = (d: 1 | -1) => { if (total) ir(((st?.actual ?? 0) + d + total) % total) }
  const salir = () => {
    const c = st?.coincidencias[st.actual]
    cerrar()
    if (c && q) enfocar(editor).setTextSelection(c).run(); else editor.view.focus()
  }
  return <div className={e.buscar} role="search" data-buscar>
    <input ref={campo} value={q} onChange={ev => buscar(ev.target.value)} placeholder={tr('Buscar en el documento')} aria-label={tr('Buscar en el documento')} enterKeyHint="search"
      onKeyDown={ev => { if (ev.key === 'Enter') { ev.preventDefault(); paso(ev.shiftKey ? -1 : 1) } else if (ev.key === 'Escape') { ev.preventDefault(); salir() } }} />
    <span className={e.cuenta} aria-live="polite">{q ? (total ? `${(st?.actual ?? 0) + 1} / ${total}` : tr('Sin resultados')) : ''}</span>
    <button type="button" className={e.boton} onClick={() => paso(-1)} disabled={!total} aria-label={tr('Anterior')}><ChevronUp size={15} aria-hidden /></button>
    <button type="button" className={e.boton} onClick={() => paso(1)} disabled={!total} aria-label={tr('Siguiente')}><ChevronDown size={15} aria-hidden /></button>
    <button type="button" className={e.boton} onClick={salir} aria-label={tr('Cerrar búsqueda')}><X size={15} aria-hidden /></button>
  </div>
}

// ── Pie: palabras y duración ──

export const PPM_DEFECTO = 150
const PPM_OPCIONES = [110, 120, 130, 140, 150, 160, 170, 180]
const CLAVE_PPM = 'arbrain-documento-ppm'
export const contarPalabras = (t: string) => (t.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length

export function usePpm(): [number, (n: number) => void] {
  const [ppm, setPpm] = useState(PPM_DEFECTO)
  useEffect(() => { const v = Number(localStorage.getItem(CLAVE_PPM)); if (v >= 60 && v <= 300) setPpm(v) }, [])
  return [ppm, (n: number) => { setPpm(n); try { localStorage.setItem(CLAVE_PPM, String(n)) } catch { /* sin almacenamiento */ } }]
}

const duracion = (palabras: number, ppm: number) => { const s = Math.round(palabras / ppm * 60); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }

export function Pie({ total, voz, ppm, setPpm, indice, enfoque }: { total: number; voz: number | null; ppm: number; setPpm: (n: number) => void; indice?: () => void; enfoque: () => void }) {
  const [abierto, setAbierto] = useState(false)
  const n = (x: number) => x.toLocaleString(localeIntl())
  // la duración es la de lo que se dice a cámara (tu voz); sin prosa tuya, la de todo
  const base = voz || total
  return <div className={e.pie} data-pie>
    {indice && <button type="button" className={e.boton} onClick={indice} aria-label={tr('Secciones')} title={tr('Secciones')}><ListTree size={15} aria-hidden /></button>}
    <button type="button" className={e.cuentaPie} onClick={() => setAbierto(!abierto)} aria-expanded={abierto} data-cuenta
      title={tr('Duración a {ppm} palabras por minuto (toca para cambiarlo)', { ppm })}>
      {n(total)} {tr('palabras')}{voz != null && <> · {tr('tu voz')} {n(voz)}</>} · ~{duracion(base, ppm)}
    </button>
    <button type="button" className={e.boton} onClick={enfoque} aria-label={tr('Modo enfoque')} title={tr('Modo enfoque (⌘⇧F)')} data-enfoque-boton><Focus size={15} aria-hidden /></button>
    {abierto && <div className={e.ppm} role="radiogroup" aria-label={tr('Palabras por minuto')}>
      {PPM_OPCIONES.map(o => <button key={o} type="button" role="radio" aria-checked={o === ppm} onClick={() => { setPpm(o); setAbierto(false) }}>{o}</button>)}
      <span>{tr('palabras/min')}</span>
    </div>}
  </div>
}
