/**
 * Secciones plegables (fase 3, 7 dic 2026): un triángulo a la izquierda de cada H1 a H3 pliega lo que hay debajo hasta el
 * siguiente título de su nivel o mayor. Solo es vista: el .md no cambia (decoraciones que esconden bloques). Lo plegado
 * se recuerda por posición y sigue al título mientras se escribe.
 * Puro (sin CSS): las clases llegan por `crearExtensionPlegado(clases)`; la instancia con las del módulo CSS vive en
 * `extensiones.ts`. Lo prueba tests/cabina/documento-notion-f34-ui.test.ts.
 */
import { Extension, type Editor } from '@tiptap/core'
import type { Node as NodoPM } from '@tiptap/pm/model'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { ocultos, rangosPlegables } from './logica'

export interface ClasesPlegado { titulo: string; oculto: string; triangulo: string }
interface Estado { plegados: Set<number> }
export const PLEGADO = new PluginKey<Estado>('arbrainF34Plegado')
export type MetaPlegado = { alternar: number } | { todos: boolean }

const nivelDe = (n: NodoPM): number | null => (n.type.name === 'heading' && (n.attrs.level as number) <= 3 ? (n.attrs.level as number) : null)

/** El estado nuevo tras una transacción: lo plegado sigue a su título; si el título se borró o dejó de serlo, se suelta. */
export function siguientePlegado(plegados: Set<number>, t: Pick<Transaction, 'docChanged' | 'mapping' | 'getMeta'>, doc: NodoPM): Set<number> {
  const meta = t.getMeta(PLEGADO) as MetaPlegado | undefined
  let out = plegados
  if (t.docChanged && out.size) out = new Set([...out].map(p => t.mapping.map(p)).filter(p => doc.nodeAt(p) != null && nivelDe(doc.nodeAt(p)!) != null))
  if (meta && 'alternar' in meta) { out = new Set(out); if (out.has(meta.alternar)) out.delete(meta.alternar); else out.add(meta.alternar) }
  if (meta && 'todos' in meta) {
    out = new Set()
    if (meta.todos) doc.forEach((n, pos) => { if (nivelDe(n) != null) out.add(pos) })
  }
  return out
}

/** Las decoraciones de la vista plegada: clase de título (con `data-plegado`), triángulo y bloques ocultos. */
export function decoracionesPlegado(doc: NodoPM, plegados: ReadonlySet<number>, clases: ClasesPlegado, rotulo: (plegado: boolean) => string): DecorationSet {
  const bloques: { pos: number; tam: number; nivel: number | null }[] = []
  doc.forEach((n, pos) => bloques.push({ pos, tam: n.nodeSize, nivel: nivelDe(n) }))
  const rangos = rangosPlegables(bloques)
  const indices = new Set(bloques.flatMap((b, i) => (plegados.has(b.pos) && rangos.has(i) ? [i] : [])))
  const fuera = ocultos(bloques, indices)
  const decos: Decoration[] = []
  bloques.forEach((b, i) => {
    if (fuera.has(i)) { decos.push(Decoration.node(b.pos, b.pos + b.tam, { class: clases.oculto, 'data-plegado-oculto': '' })); return }
    if (b.nivel == null || !rangos.has(i)) return
    const plegado = indices.has(i)
    decos.push(Decoration.node(b.pos, b.pos + b.tam, { class: clases.titulo, ...(plegado ? { 'data-plegado': '' } : {}) }))
    decos.push(Decoration.widget(b.pos + 1, () => {
      const el = document.createElement('button')
      el.type = 'button'
      el.className = clases.triangulo
      el.contentEditable = 'false'
      el.setAttribute('data-plegar', String(b.pos))
      el.setAttribute('aria-expanded', String(!plegado))
      el.setAttribute('aria-label', rotulo(plegado))
      el.title = rotulo(plegado)
      return el
    }, { side: -1, key: `plegar-${b.pos}-${plegado ? 1 : 0}`, ignoreSelection: true, plegar: b.pos }))
  })
  return DecorationSet.create(doc, decos)
}

export function crearExtensionPlegado(clases: ClasesPlegado, rotulo: (plegado: boolean) => string) {
  return Extension.create({
    name: 'arbrainF34Plegado',
    addProseMirrorPlugins() {
      return [new Plugin<Estado>({
        key: PLEGADO,
        state: {
          init: () => ({ plegados: new Set() }),
          apply(t, prev, _viejo, nuevo) {
            const plegados = siguientePlegado(prev.plegados, t, nuevo.doc)
            return plegados === prev.plegados ? prev : { plegados }
          },
        },
        props: {
          decorations: state => decoracionesPlegado(state.doc, PLEGADO.getState(state)!.plegados, clases, rotulo),
          handleDOMEvents: {
            mousedown(view, ev) {
              const el = (ev.target as HTMLElement | null)?.closest?.('[data-plegar]')
              if (!el) return false
              ev.preventDefault()
              view.dispatch(view.state.tr.setMeta(PLEGADO, { alternar: Number(el.getAttribute('data-plegar')) } satisfies MetaPlegado).setMeta('addToHistory', false))
              return true
            },
          },
        },
      })]
    },
  })
}

/** Pliega o despliega todas las secciones (para el menú «Más»). */
export function plegarTodo(editor: Editor | null, plegar: boolean) {
  if (!editor || editor.isDestroyed || !PLEGADO.get(editor.state)) return
  editor.view.dispatch(editor.state.tr.setMeta(PLEGADO, { todos: plegar } satisfies MetaPlegado).setMeta('addToHistory', false))
}

/** ¿Hay algo plegado? (para que el menú ofrezca «Desplegar todo»). */
export const hayPlegado = (editor: Editor | null) => !!(editor && !editor.isDestroyed && PLEGADO.getState(editor.state)?.plegados.size)
