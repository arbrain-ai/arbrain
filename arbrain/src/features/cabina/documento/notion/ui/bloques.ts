/**
 * Los bloques del editor estilo Notion (7 dic 2026): el catálogo del menú «/» y del asa, y cómo se aplica cada uno.
 * Lo que StarterKit ya sabe (títulos, listas, cita, código) se hace con sus comandos sobre el bloque actual; lo que vive en
 * el núcleo (tabla, callouts, imagen) entra como un trozo de .md por `nucleo.fragmento`, así la interfaz no conoce sus nodos.
 */
import type { Editor, JSONContent } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import type { BloqueSlash, NucleoMarkdown, OpcionesMarkdown } from '../contrato'
import '../extensiones/callout'   // tipos de setCallout

export interface ItemBloque { tipo: BloqueSlash; nombre: string; ayuda: string; claves: string }

export const CATALOGO: ItemBloque[] = [
  { tipo: 'texto', nombre: 'Texto', ayuda: 'Un párrafo normal', claves: 'texto parrafo p normal' },
  { tipo: 'h1', nombre: 'Título 1', ayuda: 'Sección grande', claves: 'titulo 1 h1 encabezado #' },
  { tipo: 'h2', nombre: 'Título 2', ayuda: 'Sección mediana', claves: 'titulo 2 h2 encabezado subtitulo ##' },
  { tipo: 'h3', nombre: 'Título 3', ayuda: 'Sección chica', claves: 'titulo 3 h3 encabezado ###' },
  { tipo: 'lista', nombre: 'Lista', ayuda: 'Lista con viñetas', claves: 'lista viñetas puntos bullet ul -' },
  { tipo: 'numerada', nombre: 'Lista numerada', ayuda: 'Lista con números', claves: 'numerada numeros ordenada ol 1.' },
  { tipo: 'casilla', nombre: 'Casilla', ayuda: 'Pendiente para marcar', claves: 'casilla tarea pendiente checkbox todo check' },
  { tipo: 'tabla', nombre: 'Tabla', ayuda: 'Tabla de 3 columnas', claves: 'tabla table columnas filas' },
  { tipo: 'callout', nombre: 'Callout', ayuda: 'Nota destacada', claves: 'callout nota aviso destacado caja' },
  { tipo: 'levy', nombre: 'Nota de Levy', ayuda: 'Fuera del texto que dices', claves: 'levy nota agente comentario' },
  { tipo: 'imagen', nombre: 'Imagen', ayuda: 'Subir desde tu equipo', claves: 'imagen foto picture img subir' },
  { tipo: 'separador', nombre: 'Separador', ayuda: 'Línea horizontal', claves: 'separador linea divisor hr ---' },
  { tipo: 'cita', nombre: 'Cita', ayuda: 'Texto citado', claves: 'cita quote blockquote >' },
  { tipo: 'codigo', nombre: 'Código', ayuda: 'Bloque de código', claves: 'codigo code bloque ```' },
]

/** Lo que el asa ofrece en «Convertir en»: lo que se puede volver otro sin perder el texto. */
export const CONVERTIBLES: BloqueSlash[] = ['texto', 'h1', 'h2', 'h3', 'lista', 'numerada', 'casilla', 'cita', 'codigo']

const plano = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** El filtro del menú «/»: por nombre o por sus palabras clave, sin acentos. */
export function filtrarBloques(consulta: string): ItemBloque[] {
  const q = plano(consulta.trim())
  if (!q) return CATALOGO
  return CATALOGO.filter(i => plano(i.nombre).includes(q) || plano(i.claves).split(' ').some(k => k.startsWith(q)))
}

/** El .md con que nace cada bloque del núcleo. */
const TROZOS: Partial<Record<BloqueSlash, string>> = {
  tabla: '|  |  |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |',
}

/**
 * `editor.chain().focus()` con el foco puesto ANTES. En Safari e iOS el comando `focus` de TipTap enfoca el DOM en el acto;
 * la transacción de foco que eso dispara cae a media cadena y la cadena revienta («Applying a mismatched transaction»).
 * Con el editor ya enfocado, el `focus()` de la cadena no hace nada.
 */
export function enfocar(editor: Editor) {
  if (!editor.view.hasFocus()) editor.view.focus()
  return editor.chain().focus()
}

export interface ContextoBloques { nucleo: NucleoMarkdown; opciones: OpcionesMarkdown; pedirImagen: () => void }

/** Inserta nodos del núcleo: si el bloque actual está vacío lo reemplazan; si no, van debajo. El cursor queda dentro del primero. */
export function insertarNodos(editor: Editor, nodos: JSONContent[]) {
  if (!nodos.length) return
  const { $from } = editor.state.selection
  const vacio = $from.depth === 1 && $from.parent.isTextblock && $from.parent.content.size === 0
  const inicio = vacio ? $from.before(1) : $from.depth >= 1 ? $from.after(1) : $from.pos
  const fin = vacio ? $from.after(1) : inicio
  enfocar(editor).insertContentAt({ from: inicio, to: fin }, nodos).run()
  cursorDentro(editor, inicio)
}

/** Pone el cursor en el primer bloque de texto desde `pos` (la primera celda de una tabla, el cuerpo de un callout). */
export function cursorDentro(editor: Editor, pos: number) {
  const { doc } = editor.state
  let destino = -1
  doc.nodesBetween(Math.min(pos, doc.content.size), doc.content.size, (n, p) => {
    if (destino >= 0) return false
    if (n.isTextblock) { destino = p + 1; return false }
    return true
  })
  if (destino < 0) return
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.near(doc.resolve(destino))).scrollIntoView())
  editor.view.focus()
}

/** Aplica un bloque del catálogo al bloque donde está el cursor. */
export function aplicarBloque(editor: Editor, tipo: BloqueSlash, ctx: ContextoBloques) {
  const c = enfocar(editor)
  switch (tipo) {
    case 'texto': c.clearNodes().setNode('paragraph').run(); return
    case 'h1': case 'h2': case 'h3': c.clearNodes().setNode('heading', { level: Number(tipo[1]) }).run(); return
    case 'lista': c.toggleList('bulletList', 'listItem').run(); return
    case 'numerada': c.toggleList('orderedList', 'listItem').run(); return
    case 'casilla': c.toggleList('taskList', 'taskItem').run(); return
    case 'cita': c.clearNodes().wrapIn('blockquote').run(); return
    case 'codigo': c.clearNodes().setNode('codeBlock').run(); return
    // el callout del núcleo envuelve el bloque actual (`> [!nota]`, `> [!levy]`)
    case 'callout': c.setCallout({ tipo: 'nota' }).run(); return
    case 'levy': c.setCallout({ tipo: 'levy' }).run(); return
    case 'separador': {
      const { $from } = editor.state.selection
      const vacio = $from.depth === 1 && $from.parent.content.size === 0
      const at = vacio ? { from: $from.before(1), to: $from.after(1) } : $from.after(1)
      c.insertContentAt(at, [{ type: 'horizontalRule' }, { type: 'paragraph' }]).run()
      return
    }
    case 'imagen': ctx.pedirImagen(); return
    default: {
      const md = TROZOS[tipo]
      if (md) insertarNodos(editor, ctx.nucleo.fragmento(md, ctx.opciones))
    }
  }
}

// ── El asa: operaciones sobre un bloque de nivel superior (por su posición) ──

/** El bloque de nivel superior que contiene `pos` (su inicio), o null. */
export function bloqueEn(editor: Editor, pos: number): number | null {
  const { doc } = editor.state
  if (pos < 0 || pos > doc.content.size) return null
  const $p = doc.resolve(pos)
  if ($p.depth >= 1) return $p.before(1)
  const despues = doc.nodeAt(pos)
  return despues ? pos : null
}

/** Copia sin el id del bloque original: la duplicada es un bloque nuevo para el núcleo. */
function copia(editor: Editor, pos: number) {
  const n = editor.state.doc.nodeAt(pos)
  if (!n) return null
  const attrs = 'mdId' in n.attrs ? { ...n.attrs, mdId: null } : n.attrs
  return n.type.create(attrs, n.content, n.marks)
}

export function borrarBloque(editor: Editor, pos: number) {
  const n = editor.state.doc.nodeAt(pos)
  if (!n) return
  editor.view.dispatch(editor.state.tr.delete(pos, pos + n.nodeSize))
  editor.view.focus()
}

export function duplicarBloque(editor: Editor, pos: number) {
  const n = editor.state.doc.nodeAt(pos), c = copia(editor, pos)
  if (!n || !c) return
  editor.view.dispatch(editor.state.tr.insert(pos + n.nodeSize, c))
}

/** Sube (-1) o baja (+1) el bloque un lugar. Devuelve su nueva posición. */
export function moverBloque(editor: Editor, pos: number, paso: -1 | 1): number | null {
  const { doc } = editor.state
  const n = doc.nodeAt(pos)
  if (!n) return null
  const i = doc.resolve(pos).index(0)
  const j = i + paso
  if (j < 0 || j >= doc.childCount) return null
  const vecino = doc.child(j)
  const tr = editor.state.tr.delete(pos, pos + n.nodeSize)
  const destino = paso < 0 ? pos - vecino.nodeSize : pos + vecino.nodeSize
  tr.insert(destino, n)
  editor.view.dispatch(tr.scrollIntoView())
  return destino
}

/** Convierte el bloque en `pos`: se pone el cursor dentro y se aplica como desde el menú «/». */
export function convertirBloque(editor: Editor, pos: number, tipo: BloqueSlash, ctx: ContextoBloques) {
  cursorDentro(editor, pos)
  aplicarBloque(editor, tipo, ctx)
}
