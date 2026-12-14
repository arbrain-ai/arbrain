/**
 * Callout (7 dic 2026): `> [!tipo] título` de GitHub/Obsidian como nodo propio, con bloques dentro (párrafos, listas,
 * imágenes). `[!levy]` es la «nota de Levy». Sin esta extensión @tiptap/markdown lo trata como cita y escapa `\[!levy\]`.
 * Lee el token `blockquote` de marked antes que la cita (prioridad alta); si no empieza con `[!tipo]`, devuelve [] y
 * la cita normal lo toma.
 */
import { Node, mergeAttributes } from '@tiptap/core'
import type { JSONContent, MarkdownToken } from '@tiptap/core'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    callout: {
      /** Envuelve la selección en un callout (`tipo` 'levy' = nota de Levy). */
      setCallout: (attrs?: { tipo?: string; titulo?: string }) => ReturnType
      /** Pone o quita el callout. */
      toggleCallout: (attrs?: { tipo?: string; titulo?: string }) => ReturnType
      /** Cambia tipo o título del callout donde está el cursor. */
      actualizarCallout: (attrs: { tipo?: string; titulo?: string }) => ReturnType
    }
  }
}

let propuestas = 0
const CABECERA = /^ {0,3}>[ \t]?\[!([\w-]+)\][ \t]*([^\n]*)/

export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,
  priority: 1000,

  addAttributes() {
    return {
      tipo: { default: 'nota', parseHTML: el => el.getAttribute('data-tipo') || 'nota', renderHTML: a => ({ 'data-tipo': a.tipo }) },
      titulo: { default: '', parseHTML: el => el.getAttribute('data-titulo') || '', renderHTML: a => (a.titulo ? { 'data-titulo': a.titulo } : {}) },
      // Id de una propuesta (`[!propuesta]`, fase 2): nace al leer, no se escribe en el .md ni en el HTML.
      pid: { default: null, rendered: false, keepOnSplit: false },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-callout]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-callout': '' }), 0]
  },

  markdownTokenName: 'blockquote',

  parseMarkdown(token, h) {
    const m = CABECERA.exec(token.raw ?? '')
    if (!m) return []
    const hijos: MarkdownToken[] = [...(token.tokens ?? [])]
    const primero = hijos[0]
    if (primero?.type === 'paragraph') {
      // El primer párrafo empieza con la línea `[!tipo] título`: se quita y el resto (si hay) sigue como párrafo.
      const texto = String(primero.text ?? primero.raw ?? '')
      const nl = texto.indexOf('\n')
      const resto = nl < 0 ? '' : texto.slice(nl + 1)
      if (resto.trim()) hijos[0] = { type: 'paragraph', raw: resto, text: resto, tokens: h.tokenizeInline ? h.tokenizeInline(resto) : [{ type: 'text', raw: resto, text: resto }] }
      else hijos.shift()
    }
    const parse = h.parseBlockChildren ?? h.parseChildren
    const contenido = parse(hijos)
    const attrs: Record<string, unknown> = { tipo: m[1], titulo: m[2].trim() }
    if (m[1] === 'propuesta') attrs.pid = `prop${++propuestas}`
    return h.createNode('callout', attrs, contenido.length ? contenido : [{ type: 'paragraph' }])
  },

  renderMarkdown(node: JSONContent, h) {
    const tipo = String(node.attrs?.tipo || 'nota')
    const titulo = String(node.attrs?.titulo || '').trim()
    const cabecera = `> [!${tipo}]${titulo ? ` ${titulo}` : ''}`
    const hijos = node.content ?? []
    const vacio = hijos.every(c => c.type === 'paragraph' && !c.content?.length)
    if (vacio) return cabecera
    const partes = hijos.map((c, i) => (h.renderChild ? h.renderChild(c, i) : h.renderChildren([c])))
    const cuerpo = partes.join('\n\n').split('\n').map(l => (l.trim() === '' ? '>' : `> ${l}`)).join('\n')
    return `${cabecera}\n${cuerpo}`
  },

  addCommands() {
    return {
      setCallout: attrs => ({ commands }) => commands.wrapIn(this.name, { tipo: 'nota', titulo: '', ...attrs }),
      toggleCallout: attrs => ({ commands }) => commands.toggleWrap(this.name, { tipo: 'nota', titulo: '', ...attrs }),
      actualizarCallout: attrs => ({ commands }) => commands.updateAttributes(this.name, attrs),
    }
  },
})
