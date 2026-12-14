/**
 * Bloque crudo (7 dic 2026): lo que TipTap no sabe representar sin perder bytes (comentarios y bloques HTML,
 * definiciones de enlace, notas al pie) viaja como texto .md intacto. Se guarda tal cual; la interfaz lo pinta
 * como un bloque gris de solo lectura (`div[data-md-crudo]`).
 */
import { Node, mergeAttributes } from '@tiptap/core'
import type { JSONContent } from '@tiptap/core'

export const BloqueCrudo = Node.create({
  name: 'mdCrudo',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return { md: { default: '', parseHTML: el => el.getAttribute('data-md') ?? el.textContent ?? '', renderHTML: a => ({ 'data-md': a.md }) } }
  },

  parseHTML() {
    return [{ tag: 'div[data-md-crudo]' }]
  },

  renderHTML({ node, HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-md-crudo': '' }), ['pre', {}, String(node.attrs.md ?? '')]]
  },

  renderMarkdown(node: JSONContent) {
    return String(node.attrs?.md ?? '')
  },
})
