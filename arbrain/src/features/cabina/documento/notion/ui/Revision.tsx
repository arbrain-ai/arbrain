'use client'
/**
 * Piezas de revisión del editor estilo Notion (7 dic 2026, fase 2). Levy propone, el dueño decide; nada se aplica solo.
 *  · PanelSugerencias: «Sugerencias (n)» con cada cambio de Levy (aceptar o rechazar uno a uno, o todos) y las
 *    propuestas por bloque pendientes. Al lado de la hoja con ancho; en hoja desde abajo en el teléfono.
 *  · TarjetaSugerencia: al tocar una sugerencia en el texto, «Aceptar · Rechazar» con el porqué.
 *  · Mezclar: un editor pequeño con TU versión para escribir la mezcla con la de Levy.
 * Todo pasa por los comandos del núcleo (`aceptarSugerencia`, `mezclarPropuesta`, …) y se autoguarda como cualquier edición.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { Check, X } from 'lucide-react'
import { tr, trn } from '@/shared/i18n'
import type { Propuesta, Sugerencia } from '../markdown'
import { colocar, esTactil } from './flotante'
import e from '../editor.module.css'
import pal from '../paleta.module.css'

const corta = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t }

/** Lleva la vista a la sugerencia (o al bloque) sin abrir el teclado del teléfono. */
export function irASugerencia(editor: Editor, id: string) {
  const el = editor.view.dom.querySelector(`[data-sug="${CSS.escape(id)}"]`)
  el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
}
function irAPropuesta(editor: Editor, id: string) {
  const el = editor.view.dom.querySelector(`[data-propuesta-acciones="${CSS.escape(id)}"]`)
  el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
}

function Cambio({ s }: { s: Sugerencia }) {
  return <span className={e.sugCambio}>
    {s.viejo && <del>{corta(s.viejo, 80)}</del>}{s.viejo && s.nuevo && ' '}{s.nuevo && <ins>{corta(s.nuevo, 80)}</ins>}
  </span>
}

export function PanelSugerencias({ editor, lista, propuestas, comoHoja, cerrar }: { editor: Editor; lista: Sugerencia[]; propuestas: Propuesta[]; comoHoja: boolean; cerrar: () => void }) {
  const total = lista.length + propuestas.length
  const cuerpo = <aside className={comoHoja ? `${e.indiceHoja} ${e.panelSug}` : e.panelSug} aria-label={tr('Sugerencias de Levy')} data-panel-sugerencias>
    <p className={e.rotulo}>{tr('Sugerencias ({n})', { n: total })}<button type="button" className={e.boton} onClick={cerrar} aria-label={tr('Cerrar')}><X size={16} aria-hidden /></button></p>
    {!total && <p className={e.vacio}>{tr('Sin sugerencias pendientes.')}</p>}
    {lista.length > 1 && <div className={e.sugTodas}>
      <button type="button" className={e.sugBoton} data-fuerte onClick={() => editor.chain().aceptarTodas().run()} data-aceptar-todas><Check size={13} aria-hidden />{tr('Aceptar todas')}</button>
      <button type="button" className={e.sugBoton} onClick={() => editor.chain().rechazarTodas().run()}><X size={13} aria-hidden />{tr('Rechazar todas')}</button>
    </div>}
    <ol className={e.sugLista}>
      {lista.map(s => <li key={s.id} data-sugerencia={s.id}>
        <button type="button" className={e.sugIr} onClick={() => irASugerencia(editor, s.id)}>
          <small>{s.tipo === 'inserta' ? tr('Agregar') : s.tipo === 'borra' ? tr('Quitar') : tr('Cambiar')}{s.autor ? ` · ${s.autor}` : ''}</small>
          <Cambio s={s} />
          {s.porque && <span className={e.sugPorque}>{s.porque}</span>}
        </button>
        <div className={e.sugAcciones}>
          <button type="button" className={e.sugBoton} data-fuerte onClick={() => editor.chain().aceptarSugerencia(s.id).run()} data-aceptar><Check size={13} aria-hidden />{tr('Aceptar')}</button>
          <button type="button" className={e.sugBoton} onClick={() => editor.chain().rechazarSugerencia(s.id).run()} data-rechazar><X size={13} aria-hidden />{tr('Rechazar')}</button>
        </div>
      </li>)}
      {propuestas.map(p => <li key={p.id} data-propuesta={p.id}>
        <button type="button" className={e.sugIr} onClick={() => irAPropuesta(editor, p.id)}>
          <small>{tr('Propuesta de Levy')}</small>
          <span className={e.sugCambio}>{corta(p.alternativa, 120)}</span>
          {p.porque && <span className={e.sugPorque}>{p.porque}</span>}
        </button>
      </li>)}
    </ol>
  </aside>
  if (!comoHoja) return cuerpo
  return createPortal(<div className={`${e.velo} ${pal.paleta}`} onClick={ev => { if (ev.target === ev.currentTarget) cerrar() }}>{cuerpo}</div>, document.body)
}

/** La tarjeta de una sugerencia tocada en el texto. */
export function TarjetaSugerencia({ editor, sug, ancla, cerrar }: { editor: Editor; sug: Sugerencia; ancla: DOMRect; cerrar: () => void }) {
  const caja = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => { setPos(colocar(ancla, caja.current?.offsetWidth ?? 280, caja.current?.offsetHeight ?? 110, esTactil() ? 'abajo' : 'arriba')) }, [ancla])
  useEffect(() => {
    const fuera = (ev: PointerEvent) => { if (!caja.current?.contains(ev.target as Node) && !(ev.target as HTMLElement).closest?.('[data-sug]')) cerrar() }
    const tecla = (ev: KeyboardEvent) => { if (ev.key === 'Escape') cerrar() }
    document.addEventListener('pointerdown', fuera, true); window.addEventListener('keydown', tecla)
    return () => { document.removeEventListener('pointerdown', fuera, true); window.removeEventListener('keydown', tecla) }
  }, [cerrar])
  const hacer = (aceptar: boolean) => { if (aceptar) editor.chain().aceptarSugerencia(sug.id).run(); else editor.chain().rechazarSugerencia(sug.id).run(); cerrar() }
  return createPortal(<div ref={caja} className={`${e.flotante} ${pal.paleta} ${e.tarjetaSug}`} role="dialog" aria-label={tr('Sugerencia de Levy')} data-tarjeta-sugerencia
    style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}>
    <p className={e.rotulo}>{sug.autor ? tr('Sugerencia de {autor}', { autor: sug.autor }) : tr('Sugerencia')}</p>
    <Cambio s={sug} />
    {sug.porque && <p className={e.sugPorque}>{sug.porque}</p>}
    <div className={e.sugAcciones}>
      <button type="button" className={e.sugBoton} data-fuerte onClick={() => hacer(true)} data-aceptar><Check size={13} aria-hidden />{tr('Aceptar')}</button>
      <button type="button" className={e.sugBoton} onClick={() => hacer(false)} data-rechazar><X size={13} aria-hidden />{tr('Rechazar')}</button>
    </div>
  </div>, document.body)
}

/** «Mezclar»: tu versión en un editor pequeño; lo que escribas reemplaza al bloque y la propuesta se va. */
export function Mezclar({ propuesta, inicial, aplicar, cerrar }: { propuesta: Propuesta; inicial: string; aplicar: (texto: string) => void; cerrar: () => void }) {
  const [texto, setTexto] = useState(inicial)
  const caja = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { caja.current?.focus() }, [])
  return createPortal(<div className={`${e.velo} ${e.veloCentro} ${pal.paleta}`} onClick={ev => { if (ev.target === ev.currentTarget) cerrar() }}>
    <form className={e.mezclar} role="dialog" aria-label={tr('Mezclar tu versión con la de Levy')} data-mezclar
      onSubmit={ev => { ev.preventDefault(); if (texto.trim()) aplicar(texto) }}>
      <p className={e.rotulo}>{tr('Mezclar')}<button type="button" className={e.boton} onClick={cerrar} aria-label={tr('Cerrar')}><X size={16} aria-hidden /></button></p>
      <p className={e.mezclarLevy}><small>{tr('Propuesta de Levy')}{propuesta.porque ? ` · ${propuesta.porque}` : ''}</small>{propuesta.alternativa}</p>
      <label className={e.mezclarCampo}><small>{tr('Tu versión (edítala con lo que quieras tomar de la de Levy)')}</small>
        <textarea ref={caja} value={texto} onChange={ev => setTexto(ev.target.value)} rows={5} spellCheck lang="es"
          onKeyDown={ev => { if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); if (texto.trim()) aplicar(texto) } if (ev.key === 'Escape') { ev.preventDefault(); cerrar() } }} />
      </label>
      <div className={e.sugAcciones}>
        <button type="submit" className={e.sugBoton} data-fuerte disabled={!texto.trim()}><Check size={13} aria-hidden />{tr('Usar mi mezcla')}</button>
        <button type="button" className={e.sugBoton} onClick={cerrar}>{tr('Cancelar')}</button>
      </div>
    </form>
  </div>, document.body)
}

/** «Levy dejó 3 sugerencias». */
export const textoNuevas = (n: number) => trn(n, 'Levy dejó 1 sugerencia', 'Levy dejó {n} sugerencias')
