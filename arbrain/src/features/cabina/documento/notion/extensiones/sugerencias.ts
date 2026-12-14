/**
 * Modo sugerencia nativo en el .md con CriticMarkup (7 dic 2026, fase 2).
 *
 *   `{++nuevo++}`            → marca `sugInserta`
 *   `{--viejo--}`            → marca `sugBorra`
 *   `{~~viejo~>nuevo~~}`     → `sugBorra` + `sugInserta` con el mismo `id` y `cambio: true` (se escriben juntas)
 *   `{>>Levy: porqué<<}`     → justo después de cualquiera de las tres: `autor` y `porque` de la sugerencia
 *
 * El `id` nace al leer (no se escribe en el .md). Aceptar o rechazar solo toca el texto del bloque donde vive.
 * `sugerencias(doc)` es puro: lista lo pendiente para el panel lateral.
 */
import { Extension, Mark, mergeAttributes } from '@tiptap/core'
import type { JSONContent, MarkdownParseHelpers } from '@tiptap/core'
import type { Mark as PMMark, Node as PMNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    sugerencias: {
      /** Acepta la sugerencia `id`: lo insertado se queda sin marca y lo borrado se va. */
      aceptarSugerencia: (id: string) => ReturnType
      /** Rechaza la sugerencia `id`: lo insertado se va y lo borrado vuelve a ser texto normal. */
      rechazarSugerencia: (id: string) => ReturnType
      /** Acepta todas las sugerencias del documento. */
      aceptarTodas: () => ReturnType
      /** Rechaza todas las sugerencias del documento. */
      rechazarTodas: () => ReturnType
    }
  }
}

export type TipoSugerencia = 'inserta' | 'borra' | 'cambia'
export interface Sugerencia {
  id: string
  tipo: TipoSugerencia
  /** Texto que se iría (borra/cambia); '' en inserta. */
  viejo: string
  /** Texto que entraría (inserta/cambia); '' en borra. */
  nuevo: string
  porque: string | null
  autor: string | null
  /** Índice del bloque de nivel superior donde vive. */
  bloque: number
  /** `mdId` de ese bloque (null si es nuevo). */
  mdId: string | null
}

let siguiente = 0
const nuevoId = () => `sug${++siguiente}`

const ATRIBUTOS = {
  id: { default: null, rendered: false },
  autor: { default: null, rendered: false },
  porque: { default: null, rendered: false },
  cambio: { default: false, rendered: false },
}

/** `{>>Levy: porqué<<}` → autor y porqué. Sin «Nombre:» al inicio, todo es el porqué. */
function leerNota(nota: string | undefined): { autor: string | null; porque: string | null } {
  if (nota == null) return { autor: null, porque: null }
  const m = /^([^:\n]{1,40}):\s*([\s\S]*)$/.exec(nota.trim())
  return m ? { autor: m[1].trim(), porque: m[2].trim() || null } : { autor: null, porque: nota.trim() || null }
}

const nota = (a: Record<string, unknown> | undefined) => {
  const porque = typeof a?.porque === 'string' ? a.porque : ''
  const autor = typeof a?.autor === 'string' ? a.autor : ''
  if (!porque && !autor) return ''
  return `{>>${autor ? `${autor}: ` : ''}${porque}<<}`
}

function marcar(nodos: JSONContent[], tipo: string, attrs: Record<string, unknown>): JSONContent[] {
  return nodos.map(n => (n.type === 'text' ? { ...n, marks: [...(n.marks ?? []), { type: tipo, attrs }] } : n))
}

function inline(texto: string, h: MarkdownParseHelpers): JSONContent[] {
  if (!texto) return []
  return h.tokenizeInline ? h.parseInline(h.tokenizeInline(texto)) : [h.createTextNode(texto)]
}

// `{++x++}`, `{--x--}` o `{~~a~>b~~}`, con `{>>nota<<}` opcional pegada.
const CRITIC = /^\{(\+\+|--|~~)([\s\S]*?)(\+\+|--|~~)\}(?:\{>>([\s\S]*?)<<\})?/

export const SugInserta = Mark.create({
  name: 'sugInserta',
  inclusive: false,
  excludes: 'sugBorra',
  addAttributes: () => ATRIBUTOS,
  parseHTML: () => [{ tag: 'ins[data-sug]' }],
  renderHTML({ HTMLAttributes, mark }) {
    return ['ins', mergeAttributes(HTMLAttributes, { 'data-sug': mark.attrs.id ?? '', 'data-tipo': mark.attrs.cambio ? 'cambia' : 'inserta', ...(mark.attrs.porque ? { title: mark.attrs.porque } : {}) }), 0]
  },
  markdownTokenName: 'critica',
  markdownTokenizer: {
    name: 'critica',
    level: 'inline',
    start: (src: string) => { const m = /\{(\+\+|--|~~)/.exec(src); return m ? m.index : -1 },
    tokenize(src) {
      const m = CRITIC.exec(src)
      if (!m) return undefined
      const abre = m[1], cierra = m[3]
      if (abre !== cierra) return undefined
      if (abre === '~~' && !m[2].includes('~>')) return undefined
      return { type: 'critica', raw: m[0], text: m[2], marca: abre, nota: m[4] }
    },
  },
  parseMarkdown(token, h) {
    const id = nuevoId()
    const { autor, porque } = leerNota(token.nota)
    const base = { id, autor, porque }
    const texto = String(token.text ?? '')
    if (token.marca === '++') return marcar(inline(texto, h), 'sugInserta', { ...base, cambio: false })
    if (token.marca === '--') return marcar(inline(texto, h), 'sugBorra', { ...base, cambio: false })
    const corte = texto.indexOf('~>')
    return [
      ...marcar(inline(texto.slice(0, corte), h), 'sugBorra', { ...base, cambio: true }),
      ...marcar(inline(texto.slice(corte + 2), h), 'sugInserta', { ...base, cambio: true }),
    ]
  },
  renderMarkdown(node: JSONContent, h) {
    const dentro = h.renderChildren(node)
    return node.attrs?.cambio ? `${dentro}~~}${nota(node.attrs)}` : `{++${dentro}++}${nota(node.attrs)}`
  },
})

export const SugBorra = Mark.create({
  name: 'sugBorra',
  inclusive: false,
  excludes: 'sugInserta',
  addAttributes: () => ATRIBUTOS,
  parseHTML: () => [{ tag: 'del[data-sug]' }],
  renderHTML({ HTMLAttributes, mark }) {
    return ['del', mergeAttributes(HTMLAttributes, { 'data-sug': mark.attrs.id ?? '', 'data-tipo': mark.attrs.cambio ? 'cambia' : 'borra', ...(mark.attrs.porque ? { title: mark.attrs.porque } : {}) }), 0]
  },
  renderMarkdown(node: JSONContent, h) {
    const dentro = h.renderChildren(node)
    return node.attrs?.cambio ? `{~~${dentro}~>` : `{--${dentro}--}${nota(node.attrs)}`
  },
})

/** Tramos [desde, hasta) de texto con la marca `tipo` e `id` (o todas si id es null). */
function tramos(doc: PMNode, id: string | null): Array<{ desde: number; hasta: number; marca: PMMark }> {
  const out: Array<{ desde: number; hasta: number; marca: PMMark }> = []
  doc.descendants((n, pos) => {
    if (!n.isText) return
    for (const m of n.marks) {
      if ((m.type.name === 'sugInserta' || m.type.name === 'sugBorra') && (id === null || m.attrs.id === id)) out.push({ desde: pos, hasta: pos + n.nodeSize, marca: m })
    }
  })
  return out
}

/** Aceptar (true) o rechazar (false): de atrás hacia adelante para que las posiciones no se muevan. */
function resolver(tr: Transaction, id: string | null, aceptar: boolean): boolean {
  const lista = tramos(tr.doc, id)
  if (!lista.length) return false
  for (const t of lista.reverse()) {
    const sobrevive = (t.marca.type.name === 'sugInserta') === aceptar
    if (sobrevive) tr.removeMark(t.desde, t.hasta, t.marca)
    else tr.delete(t.desde, t.hasta)
  }
  return true
}

export const Sugerencias = Extension.create({
  name: 'sugerencias',
  addExtensions: () => [SugInserta, SugBorra],
  addCommands() {
    return {
      aceptarSugerencia: id => ({ tr, dispatch }) => (dispatch ? resolver(tr, id, true) : tramos(tr.doc, id).length > 0),
      rechazarSugerencia: id => ({ tr, dispatch }) => (dispatch ? resolver(tr, id, false) : tramos(tr.doc, id).length > 0),
      aceptarTodas: () => ({ tr, dispatch }) => (dispatch ? resolver(tr, null, true) : tramos(tr.doc, null).length > 0),
      rechazarTodas: () => ({ tr, dispatch }) => (dispatch ? resolver(tr, null, false) : tramos(tr.doc, null).length > 0),
    }
  },
})

/** Lo pendiente del documento, en orden de aparición (puro). */
export function sugerencias(doc: JSONContent): Sugerencia[] {
  const porId = new Map<string, Sugerencia>()
  ;(doc.content ?? []).forEach((bloque, i) => {
    const mdId = typeof bloque.attrs?.mdId === 'string' ? bloque.attrs.mdId : null
    const visitar = (n: JSONContent) => {
      if (n.type === 'text') {
        for (const m of n.marks ?? []) {
          if (m.type !== 'sugInserta' && m.type !== 'sugBorra') continue
          const id = String(m.attrs?.id ?? '')
          if (!id) continue
          let s = porId.get(id)
          if (!s) {
            s = { id, tipo: m.attrs?.cambio ? 'cambia' : m.type === 'sugInserta' ? 'inserta' : 'borra', viejo: '', nuevo: '', porque: m.attrs?.porque ?? null, autor: m.attrs?.autor ?? null, bloque: i, mdId }
            porId.set(id, s)
          }
          if (m.type === 'sugInserta') s.nuevo += n.text ?? ''
          else s.viejo += n.text ?? ''
        }
      }
      for (const h of n.content ?? []) visitar(h)
    }
    visitar(bloque)
  })
  return [...porId.values()]
}
