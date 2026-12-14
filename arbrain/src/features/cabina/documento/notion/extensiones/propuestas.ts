/**
 * Propuesta lado a lado por bloque (7 dic 2026, fase 4.1, mismo motor que el splice).
 *
 * En el .md: un callout `> [!propuesta] porqué` INMEDIATAMENTE después del bloque que propone reemplazar; su contenido
 * es la alternativa. Aceptar reemplaza el bloque anterior por la alternativa y borra el callout; descartar borra solo el
 * callout; mezclar pone el texto final que eligió el dueño. El bloque reemplazado hereda el `mdId` del original, así que
 * al guardar cambia solo ese bloque (y desaparecen las líneas del callout).
 *
 * Id de una propuesta: `pid` del callout (nace al leer) o, si se creó en el editor, `indice:<n>` (n = posición del
 * callout entre los bloques de nivel superior).
 */
import { Extension } from '@tiptap/core'
import type { JSONContent } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    propuestas: {
      /** Reemplaza el bloque anterior por la alternativa y borra el callout. */
      aceptarPropuesta: (id: string) => ReturnType
      /** Borra el callout y deja el bloque original. */
      descartarPropuesta: (id: string) => ReturnType
      /** Reemplaza el bloque anterior por `textoFinal` (markdown) y borra el callout. */
      mezclarPropuesta: (id: string, textoFinal: string) => ReturnType
    }
  }
}

export interface Propuesta {
  id: string
  /** Índice (nivel superior) del bloque original; el callout está en `indice + 1`. */
  indice: number
  /** Bloque original como nodo y como texto plano. */
  originalNodo: JSONContent
  original: string
  /** La alternativa (contenido del callout) como nodos y como texto plano (párrafos separados por línea en blanco). */
  alternativaNodos: JSONContent[]
  alternativa: string
  porque: string
}

const esPropuesta = (n: { type?: string | { name: string }; attrs?: Record<string, unknown> } | null | undefined) => {
  const tipo = typeof n?.type === 'string' ? n.type : n?.type?.name
  return tipo === 'callout' && n?.attrs?.tipo === 'propuesta'
}
const idDe = (n: { attrs?: Record<string, unknown> }, i: number) => (typeof n.attrs?.pid === 'string' && n.attrs.pid ? n.attrs.pid : `indice:${i}`)

function textoPlano(n: JSONContent): string {
  if (n.type === 'text') return n.text ?? ''
  if (n.type === 'hardBreak') return '\n'
  const hijos = (n.content ?? []).map(textoPlano)
  const bloque = n.type === 'doc' || n.type === 'callout' || n.type === 'blockquote' || n.type === 'bulletList' || n.type === 'orderedList' || n.type === 'taskList' || n.type === 'listItem' || n.type === 'taskItem'
  return hijos.join(bloque ? '\n\n' : '')
}

/** Propuestas pendientes del documento (puro). */
export function propuestas(doc: JSONContent): Propuesta[] {
  const hijos = doc.content ?? []
  const out: Propuesta[] = []
  hijos.forEach((n, i) => {
    if (!esPropuesta(n) || i === 0 || esPropuesta(hijos[i - 1])) return
    const alternativaNodos = n.content ?? []
    out.push({
      id: idDe(n, i),
      indice: i - 1,
      originalNodo: hijos[i - 1],
      original: textoPlano(hijos[i - 1]),
      alternativaNodos,
      alternativa: alternativaNodos.map(textoPlano).join('\n\n'),
      porque: String(n.attrs?.titulo ?? ''),
    })
  })
  return out
}

/** Dónde están el bloque original y su callout en el documento vivo. */
function ubicar(doc: PMNode, id: string) {
  let previo: { nodo: PMNode; pos: number } | null = null
  let hallado: { original: { nodo: PMNode; pos: number }; callout: { nodo: PMNode; pos: number } } | null = null
  doc.forEach((nodo, pos, i) => {
    if (!hallado && esPropuesta({ type: nodo.type.name, attrs: nodo.attrs }) && idDe({ attrs: nodo.attrs }, i) === id && previo && !esPropuesta({ type: previo.nodo.type.name, attrs: previo.nodo.attrs })) hallado = { original: previo, callout: { nodo, pos } }
    previo = { nodo, pos }
  })
  return hallado as { original: { nodo: PMNode; pos: number }; callout: { nodo: PMNode; pos: number } } | null
}

/** Reemplaza original+callout por `nuevos`; el primero hereda el `mdId` del original si es del mismo tipo. */
function reemplazar(tr: Transaction, id: string, nuevos: (callout: PMNode) => PMNode[]): boolean {
  const u = ubicar(tr.doc, id)
  if (!u) return false
  const lista = nuevos(u.callout.nodo)
  const mdId = u.original.nodo.attrs.mdId
  if (lista.length && mdId && lista[0].type === u.original.nodo.type && 'mdId' in lista[0].attrs) lista[0] = lista[0].type.create({ ...lista[0].attrs, mdId }, lista[0].content, lista[0].marks)
  tr.replaceWith(u.original.pos, u.callout.pos + u.callout.nodo.nodeSize, lista)
  return true
}

export interface OpcionesPropuestas {
  /** Markdown → nodos (lo pone el núcleo: `nucleo.fragmento`). */
  fragmento: ((md: string) => JSONContent[]) | null
}

export const Propuestas = Extension.create<OpcionesPropuestas>({
  name: 'propuestas',
  addOptions: () => ({ fragmento: null }),
  addCommands() {
    return {
      aceptarPropuesta: id => ({ tr, dispatch }) => {
        if (!dispatch) return !!ubicar(tr.doc, id)
        return reemplazar(tr, id, callout => {
          const hijos: PMNode[] = []
          callout.content.forEach(h => { hijos.push(h) })
          return hijos.filter(h => !(h.type.name === 'paragraph' && h.content.size === 0))
        })
      },
      descartarPropuesta: id => ({ tr, dispatch }) => {
        const u = ubicar(tr.doc, id)
        if (!u) return false
        if (dispatch) tr.delete(u.callout.pos, u.callout.pos + u.callout.nodo.nodeSize)
        return true
      },
      mezclarPropuesta: (id, textoFinal) => ({ tr, dispatch, editor }) => {
        if (!dispatch) return !!ubicar(tr.doc, id)
        const aNodos = this.options.fragmento ?? ((md: string) => md.split(/\n{2,}/).filter(p => p.trim()).map(p => ({ type: 'paragraph', content: [{ type: 'text', text: p }] })))
        return reemplazar(tr, id, () => aNodos(textoFinal).map(j => editor.schema.nodeFromJSON(j)))
      },
    }
  },
})
