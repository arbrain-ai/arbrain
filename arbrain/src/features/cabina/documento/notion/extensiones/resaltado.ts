/**
 * Resaltado por colores, como Notion (7 dic 2026). Amarillo (o sin color) se guarda `==x==`; los demás
 * `<mark data-color="verde">x</mark>`, que se vuelve a leer por el HTML en línea. En el editor sale
 * `<mark data-color="…">`: el color lo pinta la interfaz por CSS (`mark[data-color="verde"]`).
 */
import Highlight from '@tiptap/extension-highlight'
import type { JSONContent } from '@tiptap/core'
import { COLORES_RESALTADO } from '../contrato'

const valido = (c: unknown): string | null => (typeof c === 'string' && (COLORES_RESALTADO as readonly string[]).includes(c) ? c : null)

export const Resaltado = Highlight.extend({
  addOptions() {
    return { ...this.parent!(), multicolor: true }
  },

  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: el => valido(el.getAttribute('data-color')),
        renderHTML: a => (a.color && a.color !== 'amarillo' ? { 'data-color': a.color } : {}),
      },
    }
  },

  renderMarkdown(node: JSONContent, h) {
    const color = valido(node.attrs?.color)
    const dentro = h.renderChildren(node)
    return color && color !== 'amarillo' ? `<mark data-color="${color}">${dentro}</mark>` : `==${dentro}==`
  },
})
