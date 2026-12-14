/**
 * Extensiones de la INTERFAZ del editor estilo Notion (7 dic 2026). No cambian el documento: el menú «/» (Suggestion),
 * la búsqueda (⌘F, decoraciones), el bloque del cursor (modo enfoque) y los atajos que abren piezas de React.
 * Hablan con React por un puente (`PuenteUI` en un ref): la extensión se crea una vez y el puente siempre está al día.
 */
import { Extension, type Editor } from '@tiptap/core'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import Suggestion, { type SuggestionProps } from '@tiptap/suggestion'
import { enfocar, filtrarBloques, type ItemBloque } from './bloques'
import { comandosGuion, type ComandoGuion } from './f34/ComandosGuion'
import type { IdComandoGuion } from './f34/logica'

/** Un comando del guion en el menú «/» (fase 4: `/cita`, `/dato`), aparte del catálogo de bloques del núcleo. */
export interface ItemGuion { guion: IdComandoGuion; nombre: string; ayuda: string; Icono: ComandoGuion['Icono'] }
export type ItemSlash = ItemBloque | ItemGuion
export const esGuion = (i: ItemSlash): i is ItemGuion => 'guion' in i

export interface EstadoSlash { items: ItemSlash[]; rect: DOMRect | null; elegir: (i: ItemSlash) => void }

export interface PuenteUI {
  slash: (s: EstadoSlash | null) => void
  /** Flechas, Enter y Esc mientras el menú «/» está abierto. true = la tecla era del menú. */
  teclaSlash: (e: KeyboardEvent) => boolean
  aplicar: (editor: Editor, item: ItemBloque) => void
  /** Abre el diálogo de `/cita` o `/dato` (el rango «/consulta» ya se borró; el cursor queda donde estaba el «/»). */
  guion: (id: IdComandoGuion) => void
  enlace: () => void
  buscar: () => void
  enfoque: () => void
}

type Ref<T> = { current: T }

const SLASH = new PluginKey('arbrainSlash')

export function extensionSlash(puente: Ref<PuenteUI>) {
  return Extension.create({
    name: 'arbrainSlash',
    addProseMirrorPlugins() {
      const estado = (p: SuggestionProps<ItemSlash, ItemSlash>): EstadoSlash => ({ items: p.items, rect: p.clientRect?.() ?? null, elegir: p.command })
      return [Suggestion<ItemSlash, ItemSlash>({
        editor: this.editor, char: '/', pluginKey: SLASH,
        // no dentro de código
        allow: ({ state, range }) => !state.doc.resolve(range.from).parent.type.spec.code,
        items: ({ query }): ItemSlash[] => [...filtrarBloques(query), ...comandosGuion(query).map(c => ({ guion: c.id, nombre: c.nombre, ayuda: c.ayuda, Icono: c.Icono }))],
        command: ({ editor, range, props }) => {
          enfocar(editor).deleteRange(range).run()
          if (esGuion(props)) puente.current.guion(props.guion); else puente.current.aplicar(editor, props)
        },
        render: () => ({
          onStart: p => puente.current.slash(estado(p)),
          onUpdate: p => puente.current.slash(estado(p)),
          onExit: () => puente.current.slash(null),
          onKeyDown: ({ event }) => puente.current.teclaSlash(event),
        }),
      })]
    },
  })
}

// ── Buscar (⌘F) ──

export interface EstadoBusqueda { consulta: string; actual: number; coincidencias: { from: number; to: number }[]; deco: DecorationSet }
export const BUSCAR = new PluginKey<EstadoBusqueda>('arbrainBuscar')

/** Coincidencias por bloque de texto: cada carácter y cada hoja (imagen, salto) ocupa una posición, así el desfase es exacto. */
export function coincidencias(state: EditorState, consulta: string) {
  const q = consulta.toLocaleLowerCase()
  const out: { from: number; to: number }[] = []
  if (!q) return out
  state.doc.descendants((n, pos) => {
    if (!n.isTextblock) return true
    const t = n.textBetween(0, n.content.size, undefined, '￼').toLocaleLowerCase()
    for (let i = t.indexOf(q); i >= 0; i = t.indexOf(q, i + q.length)) out.push({ from: pos + 1 + i, to: pos + 1 + i + q.length })
    return false
  })
  return out
}

function decorar(state: EditorState, cs: { from: number; to: number }[], actual: number) {
  return DecorationSet.create(state.doc, cs.map((c, i) => Decoration.inline(c.from, c.to, { class: i === actual ? 'buscar-actual' : 'buscar-coincide' })))
}

export const extensionBuscar = Extension.create({
  name: 'arbrainBuscar',
  addProseMirrorPlugins() {
    return [new Plugin<EstadoBusqueda>({
      key: BUSCAR,
      state: {
        init: () => ({ consulta: '', actual: 0, coincidencias: [], deco: DecorationSet.empty }),
        apply(tr, prev, _viejo, nuevo) {
          const meta = tr.getMeta(BUSCAR) as { consulta?: string; actual?: number } | undefined
          if (!meta && !tr.docChanged) return prev
          const consulta = meta?.consulta ?? prev.consulta
          const cs = coincidencias(nuevo, consulta)
          const actual = cs.length ? Math.min(Math.max(meta?.actual ?? prev.actual, 0), cs.length - 1) : 0
          return { consulta, actual, coincidencias: cs, deco: decorar(nuevo, cs, actual) }
        },
      },
      props: { decorations: s => BUSCAR.getState(s)?.deco },
    })]
  },
})

// ── Bloque del cursor (modo enfoque: se atenúa todo lo demás) ──

export const extensionBloqueActual = Extension.create({
  name: 'arbrainBloqueActual',
  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        decorations(state) {
          const { $from } = state.selection
          if ($from.depth < 1) return null
          const ini = $from.before(1), n = state.doc.nodeAt(ini)
          return n ? DecorationSet.create(state.doc, [Decoration.node(ini, ini + n.nodeSize, { class: 'bloque-actual' })]) : null
        },
      },
    })]
  },
})

// ── Atajos que abren piezas de la interfaz ──

export function extensionAtajos(puente: Ref<PuenteUI>) {
  return Extension.create({
    name: 'arbrainAtajos',
    addKeyboardShortcuts() {
      return {
        'Mod-k': () => { puente.current.enlace(); return true },
        'Mod-f': () => { puente.current.buscar(); return true },
        'Mod-Shift-f': () => { puente.current.enfoque(); return true },
      }
    },
  })
}
