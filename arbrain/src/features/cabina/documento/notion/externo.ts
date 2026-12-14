/**
 * Cambio externo (7 dic 2026, fase 2): cuando la relectura adopta lo que otro (Levy, un agente, otro editor) escribió en
 * el .md, qué bloques del archivo NUEVO cambiaron, para pintar «Levy editó aquí». Puro.
 *
 * Mismo corte que el núcleo: bloques de nivel superior de mdast sobre el cuerpo sin frontmatter. Se emparejan por texto
 * idéntico (LCS); lo del archivo nuevo que no empareja cambió o es nuevo. Los índices coinciden con los de
 * `nucleo.cargar(mdDespues)`: los nodos de ese bloque llevan `mdId` que empieza con `b<índice>.` (ver `esDeBloques`).
 */
import { remark } from 'remark'
import remarkGfm from 'remark-gfm'

const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/

export interface CambioExterno {
  /** Índices (en el archivo nuevo) de los bloques cambiados o nuevos. */
  indices: number[]
  /** Prefijos de `mdId` de esos bloques (`b3.`), para marcar los nodos del editor tras `cargar(mdDespues)`. */
  prefijos: string[]
  /** Cuántos bloques del archivo anterior ya no están (borrados o reescritos). */
  borrados: number
  /** El frontmatter cambió. */
  frontmatter: boolean
}

function bloques(md: string): { frontmatter: string; textos: string[] } {
  const m = FRONTMATTER.exec(md)
  const frontmatter = m ? m[0] : ''
  const cuerpo = m ? md.slice(m[0].length) : md
  const arbol = remark().use(remarkGfm).parse(cuerpo)
  // Un bloque sin posición conserva su lugar (índice) con texto vacío para no desalinear los ids del núcleo.
  const textos = arbol.children.map(n => (n.position?.start.offset != null && n.position.end.offset != null ? cuerpo.slice(n.position.start.offset, n.position.end.offset) : ''))
  return { frontmatter, textos }
}

/** Qué bloques de `mdDespues` cambiaron respecto de `mdAntes`. */
export function bloquesCambiados(mdAntes: string, mdDespues: string): CambioExterno {
  const a = bloques(mdAntes), d = bloques(mdDespues)
  const x = a.textos, y = d.textos
  const m = x.length, n = y.length
  // LCS por bloques (los documentos del visor tienen cientos de bloques, no miles).
  const L: Int32Array[] = Array.from({ length: m + 1 }, () => new Int32Array(n + 1))
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const emparejado = new Array<boolean>(n).fill(false)
  let i = 0, j = 0
  while (i < m && j < n) {
    if (x[i] === y[j]) { emparejado[j] = true; i++; j++ }
    else if (L[i + 1][j] >= L[i][j + 1]) i++
    else j++
  }
  const indices = emparejado.flatMap((ok, k) => (ok ? [] : [k]))
  return { indices, prefijos: indices.map(k => `b${k}.`), borrados: m - L[0][0], frontmatter: a.frontmatter !== d.frontmatter }
}

/** ¿El nodo con este `mdId` es de un bloque cambiado? */
export function esDeBloques(mdId: unknown, prefijos: string[]): boolean {
  return typeof mdId === 'string' && prefijos.some(p => mdId.startsWith(p))
}
