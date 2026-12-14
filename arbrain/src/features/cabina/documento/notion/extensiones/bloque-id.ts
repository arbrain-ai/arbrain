/**
 * Id de bloque (7 dic 2026): cada nodo de nivel superior recuerda de qué bloque del .md salió (`mdId`), para que el
 * guardado re-emita el texto original de lo que no cambió. No se pinta en el HTML, no se serializa a markdown y no
 * pasa al nodo nuevo al partir un bloque con Enter. Copiar un bloque duplica el id: el guardado trata la copia como nueva.
 */
import { Extension } from '@tiptap/core'

export const TIPOS_CON_ID = ['paragraph', 'heading', 'blockquote', 'callout', 'bulletList', 'orderedList', 'taskList', 'codeBlock', 'horizontalRule', 'table', 'image', 'mdCrudo']

export const BloqueId = Extension.create({
  name: 'bloqueId',
  addGlobalAttributes() {
    return [{
      types: TIPOS_CON_ID,
      attributes: { mdId: { default: null, keepOnSplit: false, rendered: false } },
    }]
  },
})
