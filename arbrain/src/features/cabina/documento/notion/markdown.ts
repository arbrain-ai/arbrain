/**
 * Núcleo del editor .md estilo Notion (7 dic 2026): markdown ⇄ TipTap con «splice» (ver `contrato.ts`).
 *
 * Cargar: el cuerpo (sin frontmatter) se parte en bloques de nivel superior con mdast (remark + gfm), guardando el
 * texto original de cada bloque y el separador que lo sigue. Cada bloque se parsea SOLO a nodos de TipTap (no
 * depende de que mdast y marked corten igual el documento) y cada nodo lleva `attrs.mdId` = `b<bloque>.<n>`.
 * La firma de un nodo es su serialización al cargar.
 *
 * Guardar: un bloque cuyos nodos siguen juntos, en orden y con su firma, re-emite su texto ORIGINAL; lo cambiado o
 * nuevo se serializa. Entre dos bloques vecinos en el original va su separador original; si no, `\n\n`. Mover un
 * bloque no reescribe su texto. El frontmatter y el final del archivo (salto o no) se conservan.
 */
import { getSchema } from '@tiptap/core'
import type { AnyExtension, JSONContent } from '@tiptap/core'
import type { Schema } from '@tiptap/pm/model'
import { MarkdownManager } from '@tiptap/markdown'
import StarterKit from '@tiptap/starter-kit'
import { TableKit } from '@tiptap/extension-table'
import { TaskList } from '@tiptap/extension-task-list'
import { TaskItem } from '@tiptap/extension-task-item'
import { remark } from 'remark'
import remarkGfm from 'remark-gfm'
import type { Cargado, NucleoMarkdown, OpcionesMarkdown } from './contrato'
import { Callout } from './extensiones/callout'
import { Resaltado } from './extensiones/resaltado'
import { Subrayado } from './extensiones/subrayado'
import { BloqueCrudo } from './extensiones/bloque-crudo'
import { BloqueId } from './extensiones/bloque-id'
import { crearImagen } from './extensiones/imagen'
import { Sugerencias } from './extensiones/sugerencias'
import { Propuestas } from './extensiones/propuestas'

export { sugerencias } from './extensiones/sugerencias'
export type { Sugerencia, TipoSugerencia } from './extensiones/sugerencias'
export { propuestas } from './extensiones/propuestas'
export type { Propuesta } from './extensiones/propuestas'

/** Bloques mdast que TipTap no representa sin perder bytes: viajan como `mdCrudo`. */
const CRUDOS = new Set(['html', 'definition', 'footnoteDefinition', 'yaml', 'toml'])
const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/

function extensiones(o: OpcionesMarkdown | null): AnyExtension[] {
  return [
    StarterKit.configure({ underline: false, link: { openOnClick: false } }),
    Subrayado,
    Resaltado,
    Callout,
    TableKit,
    TaskList,
    TaskItem.configure({ nested: true }),
    crearImagen(o),
    BloqueCrudo,
    Sugerencias,
    Propuestas.configure({ fragmento: md => fragmento(md, null) }),
    BloqueId,
  ]
}

// Un solo gestor y un solo esquema por proceso: lo que lee y escribe markdown no depende de `carpeta` ni de la URL.
let base: { md: MarkdownManager; schema: Schema } | null = null
function nucleoBase() {
  if (!base) {
    const ext = extensiones(null)
    base = { md: new MarkdownManager({ extensions: ext }), schema: getSchema(ext) }
  }
  return base
}

/** Pasa por el esquema: valida y completa atributos por defecto, como los verá el editor. */
function normalizar(n: JSONContent): JSONContent {
  const nodo = nucleoBase().schema.nodeFromJSON(n)
  nodo.check()
  return nodo.toJSON() as JSONContent
}

const sinId = (n: JSONContent): JSONContent => {
  if (!n.attrs || !('mdId' in n.attrs)) return n
  const { mdId: _fuera, ...attrs } = n.attrs
  return { ...n, attrs }
}

/** Serialización aislada de un nodo de nivel superior (sin su id). */
function serializar(n: JSONContent): string {
  return nucleoBase().md.serialize({ type: 'doc', content: [sinId(n)] }).replace(/\s+$/, '')
}

const crudo = (md: string): JSONContent => ({ type: 'mdCrudo', attrs: { md } })

/** Un trozo de .md (un bloque) → nodos de nivel superior validados. Si TipTap no lo entiende, un bloque crudo. */
function nodosDe(md: string, tipoMdast?: string): JSONContent[] {
  if (tipoMdast && CRUDOS.has(tipoMdast)) return [normalizar(crudo(md))]
  try {
    const doc = nucleoBase().md.parse(md)
    const nodos = (doc.content ?? []).map(normalizar)
    return nodos.length ? nodos : [normalizar(crudo(md))]
  } catch {
    return [normalizar(crudo(md))]
  }
}

interface Bloque { inicio: number; fin: number; ids: string[]; firmas: string[]; tipos: string[] }
interface Estado { cuerpo: string; bloques: Bloque[] }

/** Frontmatter crudo (con sus `---`) y cuerpo. */
export function partir(md: string): { frontmatter: string; cuerpo: string } {
  const m = FRONTMATTER.exec(md)
  return m ? { frontmatter: m[0], cuerpo: md.slice(m[0].length) } : { frontmatter: '', cuerpo: md }
}

function cargar(md: string, _o: OpcionesMarkdown): Cargado {
  const { frontmatter, cuerpo } = partir(md)
  const arbol = remark().use(remarkGfm).parse(cuerpo)
  const bloques: Bloque[] = []
  const contenido: JSONContent[] = []
  arbol.children.forEach((hijo, i) => {
    const inicio = hijo.position?.start.offset, fin = hijo.position?.end.offset
    if (inicio == null || fin == null) return
    const nodos = nodosDe(cuerpo.slice(inicio, fin), hijo.type)
    const b: Bloque = { inicio, fin, ids: [], firmas: [], tipos: [] }
    nodos.forEach((n, k) => {
      const id = `b${i}.${k}`
      b.ids.push(id); b.firmas.push(serializar(n)); b.tipos.push(n.type ?? '')
      contenido.push({ ...n, attrs: { ...n.attrs, mdId: id } })
    })
    bloques.push(b)
  })
  const estado: Estado = { cuerpo, bloques }
  return { frontmatter, doc: { type: 'doc', content: contenido }, estado }
}

/** Lo que se emite al guardar: el bloque original entero o un nodo serializado (con de dónde vino, si vino). */
type Pieza = { texto: string; bloque: number | null; primero: boolean; ultimo: boolean; tipoIgual: boolean }

function guardar(doc: JSONContent, cargado: Cargado, _o: OpcionesMarkdown): string {
  const { cuerpo, bloques } = cargado.estado as Estado
  const donde = new Map<string, { b: number; k: number }>()
  bloques.forEach((b, i) => b.ids.forEach((id, k) => donde.set(id, { b: i, k })))

  // 1) Cada nodo: de qué bloque viene (la primera aparición de un id; las copias son nuevas) y si cambió.
  const vistos = new Set<string>()
  const nodos = (doc.content ?? []).map(n => {
    const id = typeof n.attrs?.mdId === 'string' ? n.attrs.mdId : null
    const origen = id && !vistos.has(id) ? donde.get(id) ?? null : null
    if (id && origen) vistos.add(id)
    const texto = serializar(n)
    const igual = !!origen && texto === bloques[origen.b].firmas[origen.k]
    const tipoIgual = !!origen && n.type === bloques[origen.b].tipos[origen.k]
    return { origen, texto, igual, tipoIgual }
  })

  // 2) Un bloque intacto (todos sus nodos juntos, en orden, sin cambios) vuelve con su texto original.
  const piezas: Pieza[] = []
  for (let j = 0; j < nodos.length; j++) {
    const n = nodos[j]
    if (n.origen && n.origen.k === 0) {
      const b = bloques[n.origen.b]
      const tramo = nodos.slice(j, j + b.ids.length)
      const intacto = tramo.length === b.ids.length && tramo.every((t, k) => t.igual && t.origen?.b === n.origen!.b && t.origen.k === k)
      if (intacto) {
        piezas.push({ texto: cuerpo.slice(b.inicio, b.fin), bloque: n.origen.b, primero: true, ultimo: true, tipoIgual: true })
        j += b.ids.length - 1
        continue
      }
    }
    // Un nodo nuevo que quedó vacío (Enter de más, el párrafo final del editor) no se escribe.
    if (!n.texto.trim()) continue
    const b = n.origen ? bloques[n.origen.b] : null
    piezas.push({ texto: n.texto, bloque: n.origen?.b ?? null, primero: !!n.origen && n.origen.k === 0, ultimo: !!b && n.origen!.k === b.ids.length - 1, tipoIgual: n.tipoIgual })
  }

  // 3) Coser: entre vecinos del original, su separador original; si no, una línea en blanco.
  let salida = ''
  piezas.forEach((p, k) => {
    if (k > 0) {
      const a = piezas[k - 1]
      const vecinos = a.bloque != null && p.bloque === a.bloque + 1 && a.ultimo && p.primero && a.tipoIgual && p.tipoIgual
      salida += vecinos ? cuerpo.slice(bloques[a.bloque!].fin, bloques[p.bloque!].inicio) : '\n\n'
    }
    salida += p.texto
  })
  if (!bloques.length) return cargado.frontmatter + (salida ? `${salida}${cuerpo.endsWith('\n') || !cuerpo ? '\n' : ''}` : cuerpo)
  const prefijo = cuerpo.slice(0, bloques[0].inicio)
  const final = cuerpo.slice(bloques[bloques.length - 1].fin)
  return cargado.frontmatter + (salida ? prefijo + salida + final : prefijo + final.replace(/^\n+/, '\n'))
}

function fragmento(md: string, _o: OpcionesMarkdown | null): JSONContent[] {
  const arbol = remark().use(remarkGfm).parse(md)
  const out: JSONContent[] = []
  for (const hijo of arbol.children) {
    const inicio = hijo.position?.start.offset, fin = hijo.position?.end.offset
    if (inicio == null || fin == null) continue
    out.push(...nodosDe(md.slice(inicio, fin), hijo.type))
  }
  return out
}

export const nucleo: NucleoMarkdown = {
  extensiones: o => extensiones(o),
  cargar,
  guardar,
  fragmento,
}
