'use client'
/**
 * Enlaces entre notas `[[nota]]` (fase 3, 7 dic 2026), como Obsidian dentro del editor estilo Notion:
 *  · se pintan como enlace (capa de decoraciones; el texto del .md sigue siendo `[[nota]]`); un clic abre la nota resuelta
 *    por `GET /api/cabina/documento/enlaces` con `abrir(ruta)`; si no existe, va gris y punteado;
 *  · escribir `[[` abre un buscador de notas (el explorador del panel, solo .md) y elegir inserta `[[Nombre]]`;
 *  · «Enlaces entrantes» al pie: quién enlaza a esta nota, con su línea.
 *
 * Montaje (dos hooks, porque la extensión se instala al crear el editor y la capa necesita el editor ya creado):
 *   `const b = useBuscadorWikilinks()` ANTES de `useEditor`; `b.extension` va en las extensiones (se crea una vez) y
 *   `b.menu` se pinta donde sea (va por portal). Después, `useCapaWikilinks({ editor, ruta, texto, abrir })`.
 *   `<EnlacesEntrantes ruta abrir />` al pie de la hoja. La capa necesita `extensionCapas` (capas.ts) en el editor.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/core'
import { Extension } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import { Decoration } from '@tiptap/pm/view'
import Suggestion, { type SuggestionProps } from '@tiptap/suggestion'
import { FileText, Link2 } from 'lucide-react'
import { tr } from '@/shared/i18n'
import { colocar } from '../flotante'
import { ponerCapa } from './capas'
import { EXT_NOTA, notasDe } from './logica'
import s from './f34.module.css'

export interface NotaBuscada { ruta: string; nombre: string }
export interface EstadoBuscador { items: NotaBuscada[]; consulta: string; rect: DOMRect | null; elegir: (n: NotaBuscada) => void }
interface PuenteEnlaces { buscador: (e: EstadoBuscador | null) => void; tecla: (e: KeyboardEvent) => boolean }
interface Saliente { texto: string; destino: string | null }
interface Entrante { ruta: string; linea: number; contexto: string }

const CLAVE = new PluginKey('arbrainF34Wikilink')
const WIKI = /\[\[([^\]\n]+?)\]\]/g

/** Notas por nombre (explorador del panel; solo .md, o lo que diga `ext`). */
export async function buscarNotas(consulta: string, ext: RegExp = EXT_NOTA): Promise<NotaBuscada[]> {
  const q = consulta.trim()
  if (!q) return []
  try {
    const r = await fetch(`/api/cabina/explorador?buscar=${encodeURIComponent(q.slice(0, 200))}`, { cache: 'no-store' })
    const b = await r.json().catch(() => ({})) as { raiz?: { ruta: string }; resultados?: { ruta: string; tipo: string }[] }
    const raiz = b.raiz?.ruta?.replace(/\/+$/, '') ?? ''
    return notasDe(b.resultados ?? [], 8, ext).map(n => ({ nombre: n.nombre, ruta: raiz ? `${raiz}/${n.ruta}` : n.ruta }))
  } catch { return [] }
}

function extensionWikilinks(puente: { current: PuenteEnlaces }) {
  return Extension.create({
    name: 'arbrainF34Wikilinks',
    addProseMirrorPlugins() {
      const estado = (p: SuggestionProps<NotaBuscada, NotaBuscada>): EstadoBuscador => ({ items: p.items, consulta: p.query, rect: p.clientRect?.() ?? null, elegir: p.command })
      return [Suggestion<NotaBuscada, NotaBuscada>({
        editor: this.editor, char: '[[', pluginKey: CLAVE, allowSpaces: true, allowedPrefixes: null,
        allow: ({ state, range }) => !state.doc.resolve(range.from).parent.type.spec.code,
        items: ({ query }) => buscarNotas(query.replace(/\]+$/, '')),
        command: ({ editor, range, props }) => {
          // `[[` + lo escrito se vuelve `[[Nombre]]`; si ya había `]]` detrás, se reutiliza
          const tras = editor.state.doc.textBetween(range.to, Math.min(range.to + 2, editor.state.doc.content.size), undefined, ' ')
          const hasta = tras === ']]' ? range.to + 2 : range.to
          editor.chain().focus().insertContentAt({ from: range.from, to: hasta }, `[[${props.nombre}]]`).run()
        },
        render: () => ({
          onStart: p => puente.current.buscador(estado(p)),
          onUpdate: p => puente.current.buscador(estado(p)),
          onExit: () => puente.current.buscador(null),
          onKeyDown: ({ event }) => puente.current.tecla(event),
        }),
      })]
    },
  })
}

/** La lista del buscador de `[[`. */
function BuscadorNotas({ estado, indice, alElegir, alApuntar }: { estado: EstadoBuscador; indice: number; alElegir: (n: NotaBuscada) => void; alApuntar: (i: number) => void }) {
  const caja = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => { if (estado.rect) setPos(colocar(estado.rect, caja.current?.offsetWidth ?? 280, caja.current?.offsetHeight ?? 240)) }, [estado.rect, estado.items.length])
  return createPortal(<div ref={caja} className={s.flotante} role="listbox" aria-label={tr('Enlazar una nota')} data-buscador-notas
    style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }} onMouseDown={ev => ev.preventDefault()}>
    <p className={s.rotulo}>{tr('Enlazar una nota')}</p>
    {estado.items.length ? estado.items.map((n, i) => <button key={n.ruta} type="button" role="option" aria-selected={i === indice} className={s.opcion}
      onMouseEnter={() => alApuntar(i)} onClick={() => alElegir(n)} title={n.ruta}>
      <FileText size={15} aria-hidden className={s.icono} /><span className={s.opcionTexto}><b>{n.nombre}</b><small>{n.ruta.split('/').slice(-3, -1).join('/')}</small></span>
    </button>) : <p className={s.vacio}>{estado.consulta.trim() ? tr('Ninguna nota con ese nombre') : tr('Escribe el nombre de la nota')}</p>}
  </div>, document.body)
}

/**
 * El buscador de `[[`: su extensión (va en las extensiones del editor, se arma una vez) y su menú (portal). No necesita
 * el editor: se llama antes de `useEditor`.
 */
export function useBuscadorWikilinks() {
  const [buscador, setBuscador] = useState<EstadoBuscador | null>(null)
  const [indice, setIndice] = useState(0)
  const vivo = useRef({ buscador, indice }); vivo.current = { buscador, indice }
  const puente = useRef<PuenteEnlaces>({ buscador: () => {}, tecla: () => false })
  puente.current = {
    buscador: e => { setBuscador(e); if (!e || e.consulta !== vivo.current.buscador?.consulta) setIndice(0) },
    tecla: ev => {
      const b = vivo.current.buscador
      if (!b) return false
      if (ev.key === 'ArrowDown') { setIndice(i => (b.items.length ? (i + 1) % b.items.length : 0)); return true }
      if (ev.key === 'ArrowUp') { setIndice(i => (b.items.length ? (i - 1 + b.items.length) % b.items.length : 0)); return true }
      if (ev.key === 'Enter' || ev.key === 'Tab') { const n = b.items[vivo.current.indice]; if (n) { b.elegir(n); return true } return false }
      if (ev.key === 'Escape') { setBuscador(null); return true }
      return false
    },
  }
  const [extension] = useState(() => extensionWikilinks(puente))
  const menu = buscador ? <BuscadorNotas estado={buscador} indice={indice} alElegir={n => buscador.elegir(n)} alApuntar={setIndice} /> : null
  return { extension, menu, abierto: !!buscador }
}

/**
 * La capa que pinta los `[[…]]` como enlace y los abre con `abrir(ruta)`. `texto` es el .md (al cambiar se vuelven a
 * resolver los destinos, con un respiro de 1.5 s). Los corchetes se atenúan; el .md sigue diciendo `[[nota]]`.
 */
export function useCapaWikilinks({ editor, ruta, texto, abrir }: { editor: Editor | null; ruta: string; texto: string; abrir: (ruta: string) => void }) {
  const [salientes, setSalientes] = useState<Saliente[]>([])
  const primera = useRef(true)
  useEffect(() => { primera.current = true }, [ruta])
  useEffect(() => {
    let vivo = true
    const t = setTimeout(() => {
      primera.current = false
      fetch(`/api/cabina/documento/enlaces?ruta=${encodeURIComponent(ruta)}`, { cache: 'no-store' })
        .then(r => r.json()).then((b: { salientes?: Saliente[] }) => { if (vivo && Array.isArray(b.salientes)) setSalientes(b.salientes) }).catch(() => {})
    }, primera.current ? 0 : 1500)
    return () => { vivo = false; clearTimeout(t) }
  }, [ruta, texto])

  const abrirRef = useRef(abrir); abrirRef.current = abrir
  const destinos = useMemo(() => new Map(salientes.map(x => [x.texto, x.destino])), [salientes])
  useEffect(() => {
    if (!editor) return
    ponerCapa(editor, 'enlaces', {
      construir: doc => {
        const decos: Decoration[] = []
        doc.descendants((n, pos) => {
          if (!n.isTextblock) return true
          if (n.type.spec.code) return false
          n.forEach((hijo, off) => {
            if (!hijo.isText || !hijo.text || hijo.marks.some(m => m.type.name === 'code')) return
            for (const m of hijo.text.matchAll(WIKI)) {
              if (m.index! > 0 && hijo.text[m.index! - 1] === '!') continue
              const desde = pos + 1 + off + m.index!, hasta = desde + m[0].length
              const destino = destinos.get(m[1])
              decos.push(Decoration.inline(desde, hasta, {
                class: s.wikilink, 'data-f34-clic': 'enlaces', 'data-texto': m[1],
                ...(destino ? { 'data-destino': destino, title: destino } : destino === null ? { 'data-roto': '', title: tr('Esa nota no existe') } : {}),
              }))
              decos.push(Decoration.inline(desde, desde + 2, { class: s.corchete }), Decoration.inline(hasta - 2, hasta, { class: s.corchete }))
            }
          })
          return false
        })
        return decos
      },
      alClic: el => {
        const destino = el.closest('[data-destino]')?.getAttribute('data-destino')
        if (!destino) return false
        abrirRef.current(destino)
        return true
      },
    })
    return () => ponerCapa(editor, 'enlaces', null)
  }, [editor, destinos])

  return { salientes }
}

/** «Enlaces entrantes» al pie del documento. */
export function EnlacesEntrantes({ ruta, abrir, refresco }: { ruta: string; abrir: (ruta: string) => void; refresco?: unknown }) {
  const [entrantes, setEntrantes] = useState<Entrante[] | null>(null)
  const [abierto, setAbierto] = useState(false)
  useEffect(() => {
    let vivo = true
    fetch(`/api/cabina/documento/enlaces?ruta=${encodeURIComponent(ruta)}`, { cache: 'no-store' })
      .then(r => r.json()).then((b: { entrantes?: Entrante[] }) => { if (vivo) setEntrantes(Array.isArray(b.entrantes) ? b.entrantes : []) })
      .catch(() => { if (vivo) setEntrantes([]) })
    return () => { vivo = false }
  }, [ruta, refresco])
  if (!entrantes?.length) return null
  return <section className={s.entrantes} data-enlaces-entrantes aria-label={tr('Enlaces entrantes')}>
    <button type="button" className={s.entrantesCabeza} aria-expanded={abierto} onClick={() => setAbierto(!abierto)}>
      <Link2 size={14} aria-hidden /><span>{tr('Enlaces entrantes')}</span><small>{entrantes.length}</small>
    </button>
    {abierto && <ul className={s.entrantesLista}>{entrantes.map(x => <li key={`${x.ruta}:${x.linea}`}>
      <button type="button" className={s.entrante} onClick={() => abrir(x.ruta)} title={`${x.ruta}:${x.linea}`}>
        <b>{(x.ruta.split('/').pop() ?? x.ruta).replace(/\.md$/i, '')}</b>
        <small>{x.contexto}</small>
      </button>
    </li>)}</ul>}
  </section>
}
