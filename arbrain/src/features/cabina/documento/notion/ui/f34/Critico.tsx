'use client'
/**
 * Crítico del guion al margen (fase 4, 7 dic 2026). Levy nunca reescribe: los avisos de `criticar()` (anuncia, resumen,
 * tiempo, posición, CTA) se pintan como subrayado ondulado sobre el tramo y una nota en el margen de su bloque. En el
 * teléfono la nota es un punto y tocarlo abre una hoja inferior. Un botón lo enciende o lo apaga; apagado no pinta nada.
 * `texto` es el .md actual (los desplazamientos del crítico se buscan en el editor por su texto visible).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { Decoration } from '@tiptap/pm/view'
import { SpellCheck2, X } from 'lucide-react'
import { tr, trn } from '@/shared/i18n'
import { criticar, type AvisoGuion, type ReglaGuion } from '../../guion/critico'
import { elemento, ponerCapa, ubicarTramo } from './capas'
import s from './f34.module.css'

/** Nombre de cada regla, en el idioma de la interfaz. */
export const nombreRegla = (r: ReglaGuion): string => ({ anuncia: tr('Anuncia'), resumen: tr('Resumen'), tiempo: tr('Tiempo'), posicion: tr('Posición'), cta: tr('CTA') })[r]

/** Hoja inferior (teléfono) o tarjeta (escritorio) con avisos. */
export function HojaAvisos({ titulo, avisos, cerrar, ir }: { titulo: string; avisos: { regla?: string; mensaje: string }[]; cerrar: () => void; ir?: (i: number) => void }) {
  useEffect(() => {
    const tecla = (ev: KeyboardEvent) => { if (ev.key === 'Escape') cerrar() }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [cerrar])
  return createPortal(<div className={s.hojaFondo} onPointerDown={ev => { if (ev.target === ev.currentTarget) cerrar() }}>
    <div className={s.hojaInferior} role="dialog" aria-label={titulo} data-hoja-avisos>
      <div className={s.hojaCabeza}><b>{titulo}</b><button type="button" className={s.botonIcono} onClick={cerrar} aria-label={tr('Cerrar')}><X size={15} aria-hidden /></button></div>
      {avisos.length ? <ul className={s.avisos}>{avisos.map((a, i) => <li key={i}>
        {a.regla && <span className={s.regla} data-regla={a.regla}>{a.regla}</span>}
        {ir ? <button type="button" className={s.avisoIr} onClick={() => ir(i)}>{a.mensaje}</button> : <span>{a.mensaje}</span>}
      </li>)}</ul> : <p className={s.vacio}>{tr('Sin avisos: el guion pasa las reglas.')}</p>}
    </div>
  </div>, document.body)
}

export function Critico({ editor, texto, ppm = 150, className }: { editor: Editor | null; texto: string; ppm?: number; className?: string }) {
  const [encendido, setEncendido] = useState(false)
  const [hoja, setHoja] = useState<{ titulo: string; avisos: AvisoGuion[] } | null>(null)
  const avisos = useMemo(() => (encendido ? criticar(texto, { ppm }) : []), [encendido, texto, ppm])
  const vivo = useRef({ avisos }); vivo.current = { avisos }

  useEffect(() => {
    if (!editor) return
    if (!encendido) { ponerCapa(editor, 'critico', null); return }
    ponerCapa(editor, 'critico', {
      construir: doc => {
        const decos: Decoration[] = []
        const porBloque = new Map<number, number[]>()
        avisos.forEach((a, i) => {
          const r = ubicarTramo(doc, texto, a)
          if (!r) return
          decos.push(Decoration.inline(r.from, r.to, { class: s.critico, 'data-regla': a.regla, 'data-f34-clic': 'critico', 'data-avisos': String(i), title: a.mensaje }))
          const bloque = doc.resolve(r.from).before(1)
          porBloque.set(bloque, [...(porBloque.get(bloque) ?? []), i])
        })
        for (const [bloque, ids] of porBloque) {
          const nodo = doc.nodeAt(bloque)
          if (nodo) decos.push(Decoration.node(bloque, bloque + nodo.nodeSize, { class: s.conNota }))
          decos.push(Decoration.widget(bloque + 1, () => {
            const nota = elemento('span', s.notaMargen, { 'data-f34-clic': 'critico', 'data-avisos': ids.join(','), role: 'note' })
            for (const i of ids) nota.appendChild(elemento('span', s.notaLinea, { 'data-regla': avisos[i].regla }, avisos[i].mensaje))
            return nota
          }, { side: -1, key: `critico-${bloque}-${ids.join('.')}`, ignoreSelection: true }))
        }
        return decos
      },
      alClic: (el, ev) => {
        const ids = (el.getAttribute('data-avisos') ?? '').split(',').map(Number).filter(n => Number.isInteger(n))
        const lista = ids.map(i => vivo.current.avisos[i]).filter(Boolean)
        if (!lista.length) return false
        // en el texto subrayado el cursor entra igual; la nota (o el punto del teléfono) abre la hoja
        const esNota = el.classList.contains(s.notaMargen)
        if (esNota || window.matchMedia('(pointer: coarse)').matches) setHoja({ titulo: tr('Crítico del guion'), avisos: lista })
        if (esNota) ev.preventDefault()
        return esNota
      },
    })
  }, [editor, encendido, avisos, texto])
  useEffect(() => () => ponerCapa(editor, 'critico', null), [editor])

  const ir = (a: AvisoGuion) => {
    if (!editor) return
    const r = ubicarTramo(editor.state.doc, texto, a)
    if (!r) return
    setHoja(null)
    editor.chain().setTextSelection(r).scrollIntoView().run()
  }

  return <>
    <button type="button" className={className ?? s.botonBarra} aria-pressed={encendido} data-critico-boton
      onClick={() => { if (encendido && avisos.length) setHoja({ titulo: tr('Crítico del guion'), avisos }); else setEncendido(!encendido) }}
      title={encendido ? tr('Ver los avisos') : tr('Encender el crítico del guion')}>
      <SpellCheck2 size={13} aria-hidden />
      <span className={s.textoBarra}>{encendido ? trn(avisos.length, 'Crítico · 1 aviso', 'Crítico · {n} avisos') : tr('Crítico')}</span>
    </button>
    {encendido && <button type="button" className={s.botonFantasma} onClick={() => setEncendido(false)} aria-label={tr('Apagar el crítico')} data-critico-apagar><X size={12} aria-hidden /></button>}
    {hoja && <HojaAvisos titulo={hoja.titulo} avisos={hoja.avisos.map(a => ({ regla: nombreRegla(a.regla), mensaje: a.mensaje }))} cerrar={() => setHoja(null)} ir={i => ir(hoja.avisos[i])} />}
  </>
}
