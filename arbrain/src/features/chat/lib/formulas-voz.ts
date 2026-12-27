// Voz del servidor. Se usa el mismo analizador que en pantalla para respetar precios,
// escapes y ejemplos dentro de código. Los offsets apuntan al markdown original.
import type { Nodes } from 'mdast'
import { remark } from 'remark'
import remarkGfm from 'remark-gfm'
import { remarkFormulas } from './remark-formulas'
import { markdownHablable } from './lector-filtro'

const parser = remark().use(remarkGfm).use(remarkFormulas)
export function vozChat(md: string) {
  if (!/[$\\~]|\x60{3}/.test(md)) return markdownHablable(md)
  const arbol = parser.parse(md)
  let pos = 0, texto = ''
  function recorrer(nodo: Nodes) {
    const formula = nodo.type === 'inlineCode' && nodo.data && 'hName' in nodo.data && nodo.data.hName === 'span'
    const grafica = nodo.type === 'code' && (nodo.lang === 'grafica' || nodo.lang === 'caravana')
    if (formula || grafica) {
      const inicio = nodo.position?.start.offset, fin = nodo.position?.end.offset
      if (inicio == null || fin == null) return
      texto += md.slice(pos, inicio) + (formula ? 'fórmula' : '\n\n')
      pos = fin
    } else if ('children' in nodo) {
      for (const hijo of nodo.children) recorrer(hijo)
    }
  }
  recorrer(arbol)
  return markdownHablable(texto + md.slice(pos))
}
