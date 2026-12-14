/**
 * Capas de la interfaz sobre el editor (fases 3 y 4, 7 dic 2026): enlaces `[[nota]]`, crítico, retención y ensayo pintan
 * decoraciones (subrayados, barras y notas al margen) que NUNCA cambian el .md. Cada componente registra su capa con un
 * constructor `(doc) => decoraciones`; el plugin lo vuelve a correr en cada cambio del documento, así las marcas siguen
 * al texto mientras se escribe. Un clic sobre algo marcado con `data-f34-clic` va al `alClic` de su capa.
 */
import { Extension, type Editor } from '@tiptap/core'
import type { Node as NodoPM } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { fragmentoVisible } from './logica'

export type NombreCapa = 'enlaces' | 'critico' | 'retencion' | 'ensayo'
export interface Capa {
  construir: (doc: NodoPM) => Decoration[]
  /** Clic sobre un elemento con `data-f34-clic="<capa>"`. true = consumido. */
  alClic?: (el: HTMLElement, ev: MouseEvent) => boolean
}

interface Estado { capas: Partial<Record<NombreCapa, Capa>>; deco: DecorationSet }
export const CAPAS = new PluginKey<Estado>('arbrainF34Capas')

function armar(doc: NodoPM, capas: Estado['capas']): DecorationSet {
  const todas: Decoration[] = []
  for (const c of Object.values(capas)) { try { if (c) todas.push(...c.construir(doc)) } catch { /* una capa rota no tumba el editor */ } }
  return DecorationSet.create(doc, todas)
}

export const extensionCapas = Extension.create({
  name: 'arbrainF34Capas',
  addProseMirrorPlugins() {
    return [new Plugin<Estado>({
      key: CAPAS,
      state: {
        init: () => ({ capas: {}, deco: DecorationSet.empty }),
        apply(tr, prev, _viejo, nuevo) {
          const meta = tr.getMeta(CAPAS) as { nombre: NombreCapa; capa: Capa | null } | undefined
          if (!meta && !tr.docChanged) return prev
          const capas = meta ? { ...prev.capas, [meta.nombre]: meta.capa ?? undefined } : prev.capas
          return { capas, deco: armar(nuevo.doc, capas) }
        },
      },
      props: {
        decorations: s => CAPAS.getState(s)?.deco,
        handleClick(view, _pos, ev) {
          const el = (ev.target as HTMLElement | null)?.closest?.('[data-f34-clic]') as HTMLElement | null
          const nombre = el?.getAttribute('data-f34-clic') as NombreCapa | null
          const capa = nombre ? CAPAS.getState(view.state)?.capas[nombre] : undefined
          return !!(el && capa?.alClic?.(el, ev))
        },
      },
    })]
  },
})

/** Pone (o quita con null) una capa. Sin la extensión instalada no hace nada. */
export function ponerCapa(editor: Editor | null, nombre: NombreCapa, capa: Capa | null) {
  if (!editor || editor.isDestroyed || !CAPAS.get(editor.state)) return
  editor.view.dispatch(editor.state.tr.setMeta(CAPAS, { nombre, capa }).setMeta('addToHistory', false))
}

/** Texto de un bloque de texto con una posición por carácter (cada hoja, como un salto, ocupa 1). */
export const textoDe = (n: NodoPM) => n.textBetween(0, n.content.size, undefined, ' ')

/** Bloques de nivel superior: nodo, posición, índice y su mdId (el del núcleo; null si es nuevo). */
export function bloquesDe(doc: NodoPM): { nodo: NodoPM; pos: number; i: number; mdId: string | null }[] {
  const out: { nodo: NodoPM; pos: number; i: number; mdId: string | null }[] = []
  doc.forEach((nodo, pos, i) => { out.push({ nodo, pos, i, mdId: (nodo.attrs?.mdId as string | undefined) ?? null }) })
  return out
}

/** Las apariciones de `texto` en los bloques de texto (sin distinguir mayúsculas). */
export function buscarEn(doc: NodoPM, texto: string): { from: number; to: number }[] {
  const q = texto.toLocaleLowerCase()
  const out: { from: number; to: number }[] = []
  if (!q) return out
  doc.descendants((n, pos) => {
    if (!n.isTextblock) return true
    const t = textoDe(n).toLocaleLowerCase()
    for (let i = t.indexOf(q); i >= 0; i = t.indexOf(q, i + q.length)) out.push({ from: pos + 1 + i, to: pos + 1 + i + q.length })
    return false
  })
  return out
}

/**
 * Dónde cae en el editor un tramo marcado en el .md (`md.slice(desde, hasta)`, p. ej. un aviso del crítico): se busca su
 * texto visible y se elige la misma ocurrencia que en el .md. null si ese texto ya no está.
 */
export function ubicarTramo(doc: NodoPM, md: string, tramo: { desde: number; hasta: number }): { from: number; to: number } | null {
  const f = fragmentoVisible(md, tramo.desde, tramo.hasta)
  if (!f.texto) return null
  const hay = buscarEn(doc, f.texto)
  return hay.length ? hay[Math.min(f.antes, hay.length - 1)] : null
}

/** Un elemento del DOM para un widget: no editable y sin robar la selección al tocarlo. */
export function elemento(tag: string, clase: string, atributos: Record<string, string> = {}, texto?: string): HTMLElement {
  const el = document.createElement(tag)
  el.className = clase
  el.contentEditable = 'false'
  for (const [k, v] of Object.entries(atributos)) el.setAttribute(k, v)
  if (texto != null) el.textContent = texto
  return el
}
