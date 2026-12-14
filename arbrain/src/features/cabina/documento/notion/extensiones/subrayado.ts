/**
 * Subrayado como `<u>x</u>` (7 dic 2026). El de TipTap escribe `++x++`, que ningún visor de .md entiende y que
 * confundiría «C++»: se quita su tokenizador y se lee `<u>` por el HTML en línea.
 */
import Underline from '@tiptap/extension-underline'
import type { JSONContent } from '@tiptap/core'

export const Subrayado = Underline.extend({
  markdownTokenizer: undefined,
  parseMarkdown: undefined,
  renderMarkdown(node: JSONContent, h) {
    return `<u>${h.renderChildren(node)}</u>`
  },
})
