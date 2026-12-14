/**
 * Revisión con Levy en el editor estilo Notion (7 dic 2026, fase 2 «AI-first»). Levy nunca reescribe la voz del dueño:
 * propone y el dueño decide. Esta extensión de la INTERFAZ solo pinta (decoraciones, nunca escribe en el .md):
 *  · lo que tiene un comentario pendiente, subrayado;
 *  · «Levy editó aquí»: franja morada en los bloques que cambió un cambio externo adoptado, que se desvanece;
 *  · la propuesta por bloque (`> [!propuesta]`): rótulos «Tu versión» / «Propuesta de Levy» (el CSS las pone lado a
 *    lado) y sus tres botones. Los botones llaman al puente; el núcleo aplica (`aceptarPropuesta`, …).
 */
import { Extension } from '@tiptap/core'
import type { Node as NodoPM } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { tr } from '@/shared/i18n'

export type AccionPropuesta = 'descartar' | 'aceptar' | 'mezclar'
export interface PuenteRevision { propuesta: (id: string, accion: AccionPropuesta) => void }

interface EstadoRevision { citas: string[]; levy: string[]; deco: DecorationSet }
export const REVISION = new PluginKey<EstadoRevision>('arbrainRevision')
/** Meta para cambiar lo que se pinta: las citas comentadas y/o los prefijos de bloque que tocó Levy. */
export interface MetaRevision { citas?: string[]; levy?: string[] }

type Ref<T> = { current: T }

const esPropuesta = (n: NodoPM | null | undefined) => n?.type.name === 'callout' && n.attrs.tipo === 'propuesta'
/** Mismo id que `extensiones/propuestas.ts` (pid del callout o su índice). */
const idPropuesta = (n: NodoPM, i: number) => (typeof n.attrs.pid === 'string' && n.attrs.pid ? n.attrs.pid : `indice:${i}`)

/** Rangos del documento donde aparece cada cita (la primera vez, bloque por bloque; una cita de varios párrafos, por partes). */
export function rangosDeCitas(doc: NodoPM, citas: string[]): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = []
  const partes = citas.flatMap(c => c.split(/\n+/)).map(p => p.replace(/\s+/g, ' ').trim()).filter(p => p.length >= 2)
  if (!partes.length) return out
  const pendientes = new Set(partes)
  doc.descendants((n, pos) => {
    if (!pendientes.size) return false
    if (!n.isTextblock) return true
    // cada carácter y cada hoja ocupan una posición: el desfase es exacto
    const t = n.textBetween(0, n.content.size, undefined, '￼').replace(/\s/g, ' ')
    for (const p of [...pendientes]) {
      const i = t.indexOf(p)
      if (i >= 0) { out.push({ from: pos + 1 + i, to: pos + 1 + i + p.length }); pendientes.delete(p) }
    }
    return false
  })
  return out
}

function botones(id: string, puente: Ref<PuenteRevision>): HTMLElement {
  const caja = document.createElement('div')
  caja.className = 'propuesta-acciones'
  caja.contentEditable = 'false'
  caja.setAttribute('data-propuesta-acciones', id)
  const lista: [AccionPropuesta, string][] = [['descartar', tr('Quedarme con la mía')], ['aceptar', tr('Usar la de Levy')], ['mezclar', tr('Mezclar')]]
  for (const [accion, texto] of lista) {
    const b = document.createElement('button')
    b.type = 'button'; b.textContent = texto; b.setAttribute('data-accion', accion)
    if (accion === 'aceptar') b.setAttribute('data-fuerte', '')
    b.addEventListener('mousedown', ev => ev.preventDefault())
    b.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); puente.current.propuesta(id, accion) })
    caja.appendChild(b)
  }
  return caja
}

function decorar(state: EditorState, citas: string[], levy: string[], puente: Ref<PuenteRevision>): DecorationSet {
  const decos: Decoration[] = []
  for (const r of rangosDeCitas(state.doc, citas)) decos.push(Decoration.inline(r.from, r.to, { class: 'comentado' }))
  const rotuloTuya = tr('Tu versión'), rotuloLevy = tr('Propuesta de Levy'), rotuloEdito = tr('Levy editó aquí')
  let previo: { n: NodoPM; pos: number } | null = null
  let previoLevy = false
  state.doc.forEach((n, pos, i) => {
    // Propuesta: el bloque anterior es «tu versión», el callout la de Levy, y debajo los tres botones.
    if (esPropuesta(n) && previo && !esPropuesta(previo.n)) {
      const id = idPropuesta(n, i)
      decos.push(Decoration.node(previo.pos, previo.pos + previo.n.nodeSize, { 'data-propuesta-original': rotuloTuya }))
      decos.push(Decoration.node(pos, pos + n.nodeSize, { 'data-rotulo': rotuloLevy }))
      decos.push(Decoration.widget(pos + n.nodeSize, () => botones(id, puente), { side: -1, key: `prop-${id}`, ignoreSelection: true, stopEvent: () => true }))
    }
    // Levy editó aquí: franja en cada bloque y la etiqueta al inicio de cada tramo seguido.
    const mdId = n.attrs.mdId
    const deLevy = levy.length > 0 && typeof mdId === 'string' && levy.some(p => mdId.startsWith(p))
    if (deLevy) {
      decos.push(Decoration.node(pos, pos + n.nodeSize, { class: 'levy-edito' }))
      if (!previoLevy) decos.push(Decoration.widget(pos, () => {
        const el = document.createElement('div'); el.className = 'levy-edito-etiqueta'; el.contentEditable = 'false'
        el.setAttribute('data-levy-edito', ''); const s = document.createElement('span'); s.textContent = rotuloEdito; el.appendChild(s); return el
      }, { side: -1, key: `levy-${mdId}`, ignoreSelection: true }))
    }
    previoLevy = deLevy
    previo = { n, pos }
  })
  return DecorationSet.create(state.doc, decos)
}

export function extensionRevision(puente: Ref<PuenteRevision>) {
  return Extension.create({
    name: 'arbrainRevision',
    addProseMirrorPlugins() {
      return [new Plugin<EstadoRevision>({
        key: REVISION,
        state: {
          init: (_c, state) => ({ citas: [], levy: [], deco: decorar(state, [], [], puente) }),
          apply(t, prev, _viejo, nuevo) {
            const meta = t.getMeta(REVISION) as MetaRevision | undefined
            if (!meta && !t.docChanged) return prev
            const citas = meta?.citas ?? prev.citas, levy = meta?.levy ?? prev.levy
            return { citas, levy, deco: decorar(nuevo, citas, levy, puente) }
          },
        },
        props: { decorations: s => REVISION.getState(s)?.deco },
      })]
    },
  })
}
