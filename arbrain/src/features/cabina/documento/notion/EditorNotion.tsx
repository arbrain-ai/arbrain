'use client'
/**
 * Editor de .md estilo Notion (7 dic 2026, el dueño: «más que dos vistas de markdown, usemos el estilo de Notion»).
 * Se escribe directo sobre el texto formateado; el archivo sigue siendo .md y solo se reescribe lo que tocas (el núcleo:
 * `nucleo.cargar/guardar`, ver contrato.ts). Igual en el teléfono (390 px, táctil) que en el escritorio.
 *
 *  · Bloques con asa (⋮⋮): arrastrar, convertir, duplicar, subir, bajar, borrar.
 *  · «/» abre el menú de bloques; seleccionar abre la burbuja de formato y resaltado; ⌘K enlace.
 *  · Pegar o soltar imágenes: se suben junto al .md y entran con su ruta relativa.
 *  · ⌘F busca dentro del documento; índice de secciones (al lado con ancho, en hoja en el teléfono); pie con palabras,
 *    tu voz y duración; modo enfoque (⌘⇧F).
 *  · Autoguardado como el de Markdown (documento/autoguardado.ts): rebote de 800 ms, PUT con `base`, 409 = conflicto y
 *    nunca pisa un cambio de fuera; si cambió en disco y no hay nada tuyo pendiente, el editor toma lo nuevo.
 *    Abrir y no tocar no escribe: solo se manda si el .md cosido difiere del que hay.
 *  · Fase 2, «AI-first» (Levy propone, el dueño decide): comentar o preguntarle a Levy sobre una selección (el Redactor
 *    de la vista, mismo canal), sugerencias CriticMarkup pintadas como Google Docs con su tarjeta y su panel, propuestas
 *    por bloque lado a lado, y «Levy editó aquí» cuando la relectura adopta un cambio de fuera (ui/revision.ts).
 *  · Fases 3 y 4 (piezas de ui/f34, montaje en ui/f34/MONTAJE.md): propiedades del frontmatter arriba de la hoja, `[[nota]]`
 *    con buscador y enlaces entrantes al pie, secciones plegables, Exportar, Crítico al margen (solo guiones), y en «Más»
 *    Teleprompter, Retención, Ensayo y Plegar todo (en el teléfono también Exportar y Dividir). `/cita` y `/dato` en «/».
 *    Levy nunca reescribe: nada de esto toca el .md salvo Propiedades, `/cita`, `/dato` y «Traer al texto», con tu clic.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import type { Editor, JSONContent } from '@tiptap/core'
import type { EditorView } from '@tiptap/pm/view'
import type { Node as NodoPM } from '@tiptap/pm/model'
import { esEdicionCliente } from '@/lib/edicion'
import { Placeholder } from '@tiptap/extensions'
import { Activity, ChevronsDownUp, ChevronsUpDown, Columns2, Download, Focus, Lightbulb, Mic, Printer, Presentation, RotateCcw } from 'lucide-react'
import { tr } from '@/shared/i18n'
import { createPortal } from 'react-dom'
import { localImageUrl } from '@/lib/local-image-path'
import { releer } from '../../datos'
import { anteDisco, crearRebote, estadoGuardado, type EstadoGuardado } from '../autoguardado'
import { textoLimpio } from '../limpio'
import type { OpcionesMarkdown } from './contrato'
import { nucleo, propuestas as listarPropuestas, sugerencias as listarSugerencias, type Propuesta, type Sugerencia } from './markdown'
import { bloquesCambiados } from './externo'
import { extensionRevision, REVISION, type MetaRevision, type PuenteRevision } from './ui/decoraciones-revision'
import { Mezclar, PanelSugerencias, TarjetaSugerencia, textoNuevas } from './ui/Revision'
import { aplicarBloque, enfocar, type ContextoBloques } from './ui/bloques'
import { extensionAtajos, extensionBloqueActual, extensionBuscar, extensionSlash, type EstadoSlash, type PuenteUI } from './ui/extensiones-ui'
import { altDe, esImagen, subirImagen } from './ui/subir'
import { MenuSlash } from './ui/MenuSlash'
import { Burbuja } from './ui/Burbuja'
import { Asa } from './ui/Asa'
import { BarraBuscar, contarPalabras, Indice, irA, Pie, secciones, usePpm, type Seccion } from './ui/Piezas'
import { esTactil } from './ui/flotante'
import { insertarNodos } from './ui/bloques'
import { extensionesF34 } from './ui/f34/extensiones'
import { EnlacesEntrantes, useBuscadorWikilinks, useCapaWikilinks } from './ui/f34/Enlaces'
import { Propiedades } from './ui/f34/Propiedades'
import { Exportar, imprimirHoja, urlDocx } from './ui/f34/Exportar'
import { Critico } from './ui/f34/Critico'
import { Teleprompter } from './ui/f34/Teleprompter'
import { Retencion } from './ui/f34/Retencion'
import { Ensayo } from './ui/f34/Ensayo'
import { DialogoGuion } from './ui/f34/ComandosGuion'
import { MenuMas, type OpcionMas } from './ui/f34/Mas'
import { hayPlegado, plegarTodo } from './ui/f34/plegado'
import type { IdComandoGuion } from './ui/f34/logica'
import { secciones as tiemposGuion } from './guion/critico'
import f34 from './ui/f34/f34.module.css'
import e from './editor.module.css'
import pal from './paleta.module.css'

/** Con este ancho de contenedor el índice va al lado de la hoja; más angosto, en una hoja que se abre desde el pie. */
const ANCHO_INDICE = 900
/** Pegar texto que parece markdown de bloque (títulos, listas, citas, tablas, código) lo convierte el núcleo. */
const PARECE_MD = /^(?: {0,3}#{1,6}\s|\s*[-*+]\s|\s*\d{1,9}[.)]\s|\s*>|\s*\|.*\||\s*```|\s*- \[[ xX]\])/m

interface Props {
  ruta: string; url: string; carpeta: string
  doc: { texto: string; hash: string }
  onEstado: (e: EstadoGuardado) => void
  /** Modo enfoque: lo lleva la vista porque también oculta su barra fija. */
  enfoque: boolean; setEnfoque: (v: boolean) => void
  /** ¿Es el documento que se tocó por última vez? (los atajos globales solo van a ese) */
  activo: () => boolean
  /** La clase de la hoja de la vista (márgenes tipo Google Docs). */
  claseHoja: string
  /** Fase 2: comentar o preguntarle a Levy sobre lo seleccionado (la vista abre su Redactor con esa cita). */
  alComentar?: (o: { cita: string; pregunta: boolean }) => void
  /** Citas con comentario pendiente: se subrayan (decoración, no se escriben en el .md). */
  comentados?: string[]
  /** Hueco en la barra de la vista para «Sugerencias (n)» y el aviso «Levy dejó n sugerencias». */
  ranura?: HTMLElement | null
  /** Lo que la barra de la vista le pide al editor (el botón «Comentar»). */
  manejador?: { current: ManejadorEditor | null }
  /** Abre otra nota (clic en un `[[enlace]]` o en un entrante): la vista la muestra como documento. */
  abrir?: (ruta: string) => void
  /** La pantalla dividida la lleva la vista (envuelve al editor); aquí solo se ofrece su botón: en la barra o, angosto, en «Más». */
  dividido?: { activo: boolean; alternar: () => void }
}

export interface ManejadorEditor {
  /** Abre el comentario sobre la selección actual; false si no hay nada seleccionado. */
  comentarSeleccion: (pregunta?: boolean) => boolean
}

/** Cuánto se ve «Levy editó aquí» (el CSS lo desvanece al final). */
const MS_LEVY_EDITO = 8000
const ANCHO_PANEL = 1100

export function EditorNotion({ ruta, url, carpeta, doc, onEstado, enfoque, setEnfoque, activo, claseHoja, alComentar, comentados, ranura, manejador, abrir, dividido }: Props) {
  const opciones = useMemo<OpcionesMarkdown>(() => ({ carpeta, urlImagen: p => localImageUrl(p) }), [carpeta])
  const [cargadoInicial] = useState(() => nucleo.cargar(doc.texto, opciones))
  const cargado = useRef(cargadoInicial)
  // Fases 3 y 4: el .md actual (lo leen crítico, retención, ensayo, teleprompter y enlaces) y el frontmatter (Propiedades)
  const [md, setMd] = useState(doc.texto)
  const [fm, setFm] = useState(cargadoInicial.frontmatter)
  const [masF34, setMasF34] = useState<'teleprompter' | 'retencion' | 'ensayo' | null>(null)
  const [dialogo, setDialogo] = useState<IdComandoGuion | null>(null)

  // ── Estado del guardado (mismo contrato que el Editor de Markdown) ──
  const [programado, setProgramado] = useState(false)
  const [enVuelo, setEnVuelo] = useState(false)
  const [conflicto, setConflicto] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  // base: versión del disco sobre la que escribes · guardado: su texto · propios: versiones que escribiste tú
  const base = useRef(doc.hash), guardado = useRef(doc.texto), propios = useRef(new Set([doc.hash]))
  // cambios: ediciones hechas · limpioEn: cuántas había cuando el disco quedó igual a lo que ves
  const cambios = useRef(0), limpioEn = useRef(0)
  const vuelo = useRef(false), bloqueado = useRef(false)
  const editorRef = useRef<Editor | null>(null)
  const ultimoDoc = useRef<NodoPM | null>(null)   // el último documento editado (inmutable): para guardar al desmontar

  const mdActual = (): string | null => {
    const ed = editorRef.current
    const json = ed && !ed.isDestroyed ? ed.getJSON() : ultimoDoc.current?.toJSON()
    return json ? nucleo.guardar(json, cargado.current, opciones) : null
  }

  const guardar = async (alSalir = false) => {
    if (bloqueado.current) return
    const marca = cambios.current
    if (marca === limpioEn.current) return
    const enviado = mdActual()
    if (enviado == null) return
    if (enviado === guardado.current) { limpioEn.current = marca; return }
    if (vuelo.current) { rebote.current.programar(); setProgramado(true); return }   // al volver la respuesta, otra vuelta
    vuelo.current = true; setEnVuelo(true); setError(null)
    try {
      const r = await fetch('/api/cabina/documento', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, keepalive: alSalir && enviado.length < 60_000,   // keepalive tiene tope de 64 KB
        body: JSON.stringify({ ruta, texto: enviado, base: base.current }) })
      const body = await r.json().catch(() => ({})) as { hash?: string; error?: string }
      if (r.status === 409) { bloqueado.current = true; setConflicto(true); return }
      if (!r.ok || !body.hash) { setError(body.error ? tr(body.error) : tr('No se pudo guardar ({estado}).', { estado: r.status })); return }
      base.current = body.hash; propios.current.add(body.hash); guardado.current = enviado; limpioEn.current = marca
      void releer(url)
    } catch (err) { setError(err instanceof Error ? err.message : tr('No se pudo guardar.')) }
    finally { vuelo.current = false; setEnVuelo(false) }
    if (!alSalir && cambios.current !== limpioEn.current && !bloqueado.current) { rebote.current.programar(); setProgramado(true) }
  }
  const guardarRef = useRef(guardar); guardarRef.current = guardar
  const rebote = useRef(crearRebote(() => { setProgramado(false); void guardarRef.current() }))

  // ── Cifras del pie e índice (rebote corto: no en cada tecla) ──
  const [cifras, setCifras] = useState<{ total: number; voz: number; secciones: Seccion[]; sugs: Sugerencia[]; props: Propuesta[] }>({ total: 0, voz: 0, secciones: [], sugs: [], props: [] })
  const reloj = useRef<number | undefined>(undefined)
  const contar = useCallback(() => {
    window.clearTimeout(reloj.current)
    reloj.current = window.setTimeout(() => {
      const ed = editorRef.current
      if (!ed || ed.isDestroyed) return
      const md = cambios.current === limpioEn.current ? guardado.current : (mdActual() ?? guardado.current)
      const json = ed.getJSON()
      setCifras({ total: contarPalabras(ed.state.doc.textBetween(0, ed.state.doc.content.size, '\n', ' ')), voz: contarPalabras(textoLimpio(md)), secciones: secciones(ed),
        sugs: listarSugerencias(json), props: listarPropuestas(json) })
      setMd(md)
    }, 300)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Puente con las extensiones de la interfaz ──
  const [slash, setSlash] = useState<EstadoSlash | null>(null)
  const [slashIdx, setSlashIdx] = useState(0)
  const slashRef = useRef({ slash, slashIdx }); slashRef.current = { slash, slashIdx }
  const [enlazar, setEnlazar] = useState(false)
  const [buscando, setBuscando] = useState(false)
  const archivo = useRef<HTMLInputElement>(null)
  const ctx = useRef<ContextoBloques>({ nucleo, opciones, pedirImagen: () => archivo.current?.click() })
  ctx.current.opciones = opciones
  const puente = useRef<PuenteUI>(null as unknown as PuenteUI)
  puente.current = {
    slash: s => { setSlash(s); if (!s) setSlashIdx(0); else if (s.items.length !== slashRef.current.slash?.items.length) setSlashIdx(0) },
    teclaSlash: ev => {
      const { slash: s, slashIdx: i } = slashRef.current
      if (!s?.items.length) return false
      if (ev.key === 'ArrowDown') { setSlashIdx((i + 1) % s.items.length); return true }
      if (ev.key === 'ArrowUp') { setSlashIdx((i - 1 + s.items.length) % s.items.length); return true }
      if (ev.key === 'Enter' || ev.key === 'Tab') { s.elegir(s.items[Math.min(i, s.items.length - 1)]); return true }
      return false
    },
    aplicar: (ed, item) => aplicarBloque(ed, item.tipo, ctx.current),
    enlace: () => { const ed = editorRef.current; if (ed && !ed.state.selection.empty) setEnlazar(true) },
    buscar: () => setBuscando(true),
    enfoque: () => setEnfoque(!enfoque),
    guion: id => setDialogo(id),
  }

  // ── Imágenes: pegar, soltar o «/imagen» ──
  const insertarImagenes = async (archivos: File[], pos?: number) => {
    const ed = editorRef.current
    if (!ed) return
    setAviso(tr('Subiendo imagen…'))
    try {
      for (const f of archivos) {
        const rel = await subirImagen(f, ruta)
        const nodos = [{ type: 'image', attrs: { src: rel, alt: altDe(f) } }]   // `src` = la ruta tal cual va al .md (contrato)
        const en = pos ?? ed.state.selection.to
        enfocar(ed).insertContentAt(Math.min(en, ed.state.doc.content.size), nodos).run()
        pos = undefined
      }
      setAviso(null)
    } catch (err) { setAviso(err instanceof Error ? err.message : tr('No se pudo subir la imagen.')) }
  }
  const imagenesRef = useRef(insertarImagenes); imagenesRef.current = insertarImagenes

  // ── Revisión con Levy (fase 2) ──
  const [mezcla, setMezcla] = useState<{ p: Propuesta; inicial: string } | null>(null)
  const [tarjeta, setTarjeta] = useState<{ id: string; ancla: DOMRect } | null>(null)
  const [panel, setPanel] = useState(false)
  const [nuevas, setNuevas] = useState(0)
  const puenteRevision = useRef<PuenteRevision>(null as unknown as PuenteRevision)
  puenteRevision.current = {
    propuesta: (id, accion) => {
      const ed = editorRef.current
      if (!ed) return
      if (accion === 'aceptar') ed.chain().aceptarPropuesta(id).run()
      else if (accion === 'descartar') ed.chain().descartarPropuesta(id).run()
      else {
        const p = listarPropuestas(ed.getJSON()).find(x => x.id === id)
        if (p) setMezcla({ p, inicial: mdDeBloque(p) })
      }
    },
  }
  /** La versión del dueño como markdown (conserva negritas y enlaces); si el núcleo no puede, su texto plano. */
  const mdDeBloque = (p: Propuesta) => {
    try {
      const { mdId: _fuera, ...attrs } = (p.originalNodo.attrs ?? {}) as Record<string, unknown>
      const md = nucleo.guardar({ type: 'doc', content: [{ ...p.originalNodo, attrs }] }, nucleo.cargar('', opciones), opciones).trim()
      return md || p.original
    } catch { return p.original }
  }

  // el buscador de `[[` no necesita el editor: su extensión se arma antes (ui/f34/MONTAJE.md)
  const wiki = useBuscadorWikilinks()
  // las extensiones se instalan al crear el editor: se arman una vez
  const [extensiones] = useState(() => [...nucleo.extensiones(opciones), extensionSlash(puente), extensionBuscar, extensionBloqueActual, extensionAtajos(puente),
    extensionRevision(puenteRevision), wiki.extension, ...extensionesF34,
    Placeholder.configure({ placeholder: ({ node }) => (node.type.name === 'paragraph' ? tr('Escribe / para insertar un bloque') : ''), showOnlyCurrent: true })])
  const editor = useEditor({
    extensions: extensiones,
    content: cargadoInicial.doc,
    immediatelyRender: false,
    editorProps: {
      attributes: { class: e.prosa, spellcheck: 'true', lang: 'es', 'aria-label': tr('Texto del documento'), 'data-editor-notion': '' },
      // el cursor nunca queda bajo la barra fija de arriba ni bajo el pie
      scrollMargin: { top: 90, bottom: 90, left: 0, right: 0 }, scrollThreshold: { top: 90, bottom: 90, left: 0, right: 0 },
      handlePaste: (view: EditorView, ev: ClipboardEvent) => {
        const imgs = Array.from(ev.clipboardData?.files ?? []).filter(esImagen)
        if (imgs.length) { ev.preventDefault(); void imagenesRef.current(imgs); return true }
        const texto = ev.clipboardData?.getData('text/plain') ?? ''
        if (!ev.clipboardData?.getData('text/html') && texto.includes('\n') && PARECE_MD.test(texto) && !view.state.selection.$from.parent.type.spec.code) {
          const nodos = nucleo.fragmento(texto, ctx.current.opciones)
          const ed = editorRef.current
          if (nodos.length && ed) { ev.preventDefault(); enfocar(ed).insertContent(nodos).run(); return true }
        }
        return false
      },
      // tocar una sugerencia abre su tarjeta (el cursor entra igual)
      handleClick: (_view: EditorView, _pos: number, ev: MouseEvent) => {
        const el = (ev.target as HTMLElement | null)?.closest?.('[data-sug]') as HTMLElement | null
        const id = el?.getAttribute('data-sug')
        if (id) setTarjeta({ id, ancla: el!.getBoundingClientRect() }); else setTarjeta(null)
        return false
      },
      handleDrop: (view: EditorView, ev: DragEvent, _slice, movido: boolean) => {
        if (movido) return false
        const imgs = Array.from(ev.dataTransfer?.files ?? []).filter(esImagen)
        if (!imgs.length) return false
        ev.preventDefault()
        const p = view.posAtCoords({ left: ev.clientX, top: ev.clientY })
        void imagenesRef.current(imgs, p?.pos)
        return true
      },
    },
    onUpdate: ({ editor: ed }) => {
      cambios.current++
      ultimoDoc.current = ed.state.doc
      if (!bloqueado.current) { rebote.current.programar(); setProgramado(true) }
      contar()
    },
  })
  useEffect(() => { editorRef.current = editor; if (editor) contar() }, [editor, contar])
  const abrirNota = useCallback((r: string) => abrir?.(r), [abrir])
  useCapaWikilinks({ editor, ruta, texto: md, abrir: abrirNota })
  // «Plegar todo» o «Desplegar todo» según lo que haya plegado (también lo que se plegó con el triángulo)
  const [plegado, setPlegado] = useState(false)
  useEffect(() => {
    if (!editor) return
    const al = () => setPlegado(hayPlegado(editor))
    editor.on('transaction', al); return () => { editor.off('transaction', al) }
  }, [editor])

  // Lo que trae la relectura: lo propio se ignora; lo ajeno se toma si no hay nada tuyo pendiente, o se avisa.
  const tomarDelDisco = (texto: string, hash: string) => {
    const ed = editorRef.current
    const previo = guardado.current
    base.current = hash; propios.current.add(hash); guardado.current = texto
    const c = nucleo.cargar(texto, opciones)
    cargado.current = c
    setFm(c.frontmatter)
    if (ed && !ed.isDestroyed) {
      const { from, to } = ed.state.selection
      // Dónde editó Levy: los bloques del archivo nuevo que no estaban, y si dejó sugerencias o propuestas nuevas.
      const antes = ed.getJSON()
      const pend = (j: JSONContent) => listarSugerencias(j).length + listarPropuestas(j).length
      const mas = pend(c.doc) - pend(antes)
      const cambio = previo !== texto ? bloquesCambiados(previo, texto) : null
      ed.chain().setMeta('addToHistory', false).setContent(c.doc, { emitUpdate: false }).run()
      if (cambio?.prefijos.length) {
        ed.view.dispatch(ed.state.tr.setMeta(REVISION, { levy: cambio.prefijos } satisfies MetaRevision).setMeta('addToHistory', false))
        window.clearTimeout(relojLevy.current)
        relojLevy.current = window.setTimeout(() => { const e2 = editorRef.current; if (e2 && !e2.isDestroyed) e2.view.dispatch(e2.state.tr.setMeta(REVISION, { levy: [] } satisfies MetaRevision).setMeta('addToHistory', false)) }, MS_LEVY_EDITO + 400)
      }
      if (mas > 0) { setNuevas(mas); window.clearTimeout(relojNuevas.current); relojNuevas.current = window.setTimeout(() => setNuevas(0), 7000) }
      const max = ed.state.doc.content.size
      try { ed.commands.setTextSelection({ from: Math.min(from, max), to: Math.min(to, max) }) } catch { /* el cursor queda donde pueda */ }
    }
    limpioEn.current = cambios.current
    contar()
  }
  const relojLevy = useRef<number | undefined>(undefined), relojNuevas = useRef<number | undefined>(undefined)
  useEffect(() => () => { window.clearTimeout(relojLevy.current); window.clearTimeout(relojNuevas.current) }, [])
  useEffect(() => {
    if (bloqueado.current) return
    const que = anteDisco({ enDisco: doc.hash, base: base.current, propios: propios.current, pendiente: cambios.current !== limpioEn.current, enVuelo: vuelo.current })
    if (que === 'adoptar') tomarDelDisco(doc.texto, doc.hash)
    else if (que === 'conflicto') { bloqueado.current = true; rebote.current.cancelar(); setProgramado(false); setConflicto(true) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.hash, doc.texto, enVuelo, editor])

  // Lo comentado y pendiente de mandar, subrayado.
  const claveCitas = (comentados ?? []).join('\u0000')
  useEffect(() => {
    if (!editor || editor.isDestroyed) return
    editor.view.dispatch(editor.state.tr.setMeta(REVISION, { citas: claveCitas ? claveCitas.split('\u0000') : [] } satisfies MetaRevision).setMeta('addToHistory', false))
  }, [editor, claveCitas])
  const comentar = (pregunta: boolean): boolean => {
    const ed = editorRef.current
    if (!ed || !alComentar) return false
    const { from, to, empty } = ed.state.selection
    const cita = empty ? '' : ed.state.doc.textBetween(from, to, '\n', ' ').trim()
    if (!cita) return false
    alComentar({ cita, pregunta })
    return true
  }
  if (manejador) manejador.current = { comentarSeleccion: (pregunta = false) => comentar(pregunta) }

  const estado = estadoGuardado({ pendiente: programado, enVuelo, conflicto, error: !!error })
  useEffect(() => { onEstado(estado) }, [estado, onEstado])
  // Salir del Editor (o cerrar la pestaña) guarda lo pendiente ya, sin esperar el rebote.
  useEffect(() => () => { rebote.current.cancelar(); window.clearTimeout(reloj.current); if (cambios.current !== limpioEn.current) void guardarRef.current(true) }, [])
  const recargar = () => {
    bloqueado.current = false; setConflicto(false); setError(null)
    tomarDelDisco(doc.texto, doc.hash)
    void releer(url)
  }

  // ── Atajos globales del documento activo (con el foco fuera del editor) ──
  const enfoqueRef = useRef(enfoque); enfoqueRef.current = enfoque
  const raiz = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const tecla = (ev: KeyboardEvent) => {
      if (ev.defaultPrevented || !activo() || !raiz.current?.getClientRects().length || raiz.current.closest('[inert]')) return
      const mod = ev.metaKey || ev.ctrlKey
      if (mod && !ev.altKey && ev.code === 'KeyS') { ev.preventDefault(); rebote.current.cancelar(); setProgramado(false); void guardarRef.current() }
      else if (mod && !ev.altKey && ev.code === 'KeyF') { ev.preventDefault(); if (ev.shiftKey) setEnfoque(!enfoqueRef.current); else setBuscando(true) }
      else if (ev.key === 'Escape' && enfoqueRef.current && !slashRef.current.slash) setEnfoque(false)
    }
    window.addEventListener('keydown', tecla); return () => window.removeEventListener('keydown', tecla)
  }, [activo, setEnfoque])

  // ── Índice: al lado si hay ancho ──
  const [ancho, setAncho] = useState(0)
  const [indiceHoja, setIndiceHoja] = useState(false)
  useEffect(() => {
    const el = raiz.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([x]) => setAncho(x.contentRect.width))
    ro.observe(el); return () => ro.disconnect()
  }, [])
  const lateral = ancho >= ANCHO_INDICE
  const panelAlLado = ancho >= ANCHO_PANEL
  const pendientes = cifras.sugs.length + cifras.props.length
  useEffect(() => { if (!pendientes) setPanel(false) }, [pendientes])
  const sugTocada = tarjeta ? cifras.sugs.find(s => s.id === tarjeta.id) ?? (editor ? listarSugerencias(editor.getJSON()).find(s => s.id === tarjeta.id) : undefined) : undefined
  const [seccionActual, setSeccionActual] = useState<number | null>(null)
  useEffect(() => {
    if (!editor) return
    const al = () => { const p = editor.state.selection.from; let s: number | null = null; for (const x of cifras.secciones) { if (x.pos < p) s = x.pos; else break } setSeccionActual(s) }
    al(); editor.on('selectionUpdate', al); return () => { editor.off('selectionUpdate', al) }
  }, [editor, cifras.secciones])
  const ir = (pos: number) => { if (editor) irA(editor, pos, !esTactil()) }

  const [ppm, setPpm] = usePpm()
  const hoja = useRef<HTMLDivElement>(null)
  const marco = useRef<HTMLDivElement>(null)

  const cerrarTarjeta = useCallback(() => setTarjeta(null), [])
  const cerrarF34 = useCallback(() => setMasF34(null), [])

  // ── Fases 3 y 4: barra y menú «Más» ──
  const angosto = ancho > 0 && ancho < 640
  const esGuion = useMemo(() => tiemposGuion(md).length > 0, [md])
  const cambiarFrontmatter = (n: string) => {
    cargado.current = { ...cargado.current, frontmatter: n }
    setFm(n); cambios.current++
    if (!bloqueado.current) { rebote.current.programar(); setProgramado(true) }
    contar()
  }
  const opcionesMas: OpcionMas[] = [
    ...(angosto && dividido ? [{ id: 'dividir', nombre: dividido.activo ? tr('Cerrar la división') : tr('Pantalla dividida'), ayuda: tr('Otro documento o un transcript al lado'), Icono: Columns2, hacer: dividido.alternar, pulsado: dividido.activo }] : []),
    ...(angosto ? [
      { id: 'word', nombre: tr('Exportar a Word'), ayuda: tr('Descarga un .docx'), Icono: Download, href: urlDocx(ruta) },
      { id: 'pdf', nombre: tr('Exportar a PDF'), ayuda: tr('Imprime solo la hoja; elige «Guardar como PDF»'), Icono: Printer, hacer: () => imprimirHoja(hoja.current) },
    ] : []),
    { id: 'teleprompter', nombre: tr('Teleprompter'), ayuda: tr('Tu texto, grande y avanzando solo'), Icono: Presentation, hacer: () => setMasF34('teleprompter') },
    // Retención (analytics de YouTube del autor) y Ensayo (su STT local por `pesado voz`) no existen en la edición cliente (v0.2.32).
    ...(esEdicionCliente() ? [] : [
      { id: 'retencion', nombre: tr('Retención'), ayuda: tr('La curva del video sobre cada párrafo'), Icono: Activity, hacer: () => setMasF34(masF34 === 'retencion' ? null : 'retencion'), pulsado: masF34 === 'retencion' },
      { id: 'ensayo', nombre: tr('Ensayo'), ayuda: tr('Sube el audio y compara lo dicho con el guion'), Icono: Mic, hacer: () => setMasF34(masF34 === 'ensayo' ? null : 'ensayo'), pulsado: masF34 === 'ensayo' },
    ]),
    { id: 'plegar', nombre: plegado ? tr('Desplegar todo') : tr('Plegar todo'), Icono: plegado ? ChevronsUpDown : ChevronsDownUp, hacer: () => plegarTodo(editor, !hayPlegado(editor)) },
  ]
  return <div ref={raiz} className={`${e.raiz} ${pal.paleta}`} data-enfoque={enfoque || undefined} data-lateral={lateral || undefined} data-angosto={ancho > 0 && ancho < 640 ? '' : undefined}
    data-panel={panel && panelAlLado && !enfoque ? '' : undefined}>
    {ranura && !enfoque && createPortal(<>
      {nuevas > 0 && <span className={e.avisoLevy} role="status" data-aviso-levy>{textoNuevas(nuevas)}</span>}
      {pendientes > 0 && <button type="button" className={e.botonSug} aria-pressed={panel} onClick={() => setPanel(!panel)} data-sugerencias-boton
        title={tr('Lo que Levy te propone: tú decides')}><Lightbulb size={13} aria-hidden />{tr('Sugerencias ({n})', { n: pendientes })}</button>}
      {esGuion && editor && <Critico editor={editor} texto={md} ppm={ppm} />}
      {!angosto && <Exportar ruta={ruta} hoja={() => hoja.current} />}
      {!angosto && dividido && <button type="button" className={f34.botonBarra} aria-pressed={dividido.activo} onClick={dividido.alternar} data-dividir title={tr('Pantalla dividida')}>
        <Columns2 size={13} aria-hidden /><span className={f34.textoBarra}>{tr('Dividir')}</span></button>}
      <MenuMas opciones={opcionesMas} />
    </>, ranura)}
    {masF34 === 'retencion' && <Retencion editor={editor} texto={md} cerrar={cerrarF34} />}
    {masF34 === 'ensayo' && <Ensayo editor={editor} ruta={ruta} texto={md} cerrar={cerrarF34} />}
    {conflicto && <p className={e.aviso}>{tr('Cambió en disco mientras escribías (lo tocó Levy u otra ventana). No se guardó para no pisar su versión.')}
      <button className={e.enlaceAviso} onClick={recargar}><RotateCcw size={12} aria-hidden />{tr('Usar la del disco (pierdes lo que escribiste aquí)')}</button></p>}
    {error && <p className={e.aviso}>{error}</p>}
    {aviso && <p className={e.aviso} role="status">{aviso}</p>}
    {buscando && editor && <BarraBuscar editor={editor} cerrar={() => setBuscando(false)} />}
    <div className={e.cuerpo}>
      {lateral && !enfoque && !(panel && panelAlLado) && <Indice lista={cifras.secciones} actual={seccionActual} ir={ir} />}
      <div ref={hoja} className={`${claseHoja} ${e.hoja}`}>
        <div ref={marco} className={e.marco} data-lector-dom>
          {!enfoque && <Propiedades frontmatter={fm} soloLectura={conflicto} onCambiar={cambiarFrontmatter} />}
          <EditorContent editor={editor} />
          {editor && !enfoque && <Asa editor={editor} marco={marco} hoja={hoja} ctx={ctx.current} />}
          {!enfoque && <EnlacesEntrantes ruta={ruta} abrir={abrirNota} refresco={base.current} />}
        </div>
      </div>
      {panel && panelAlLado && !enfoque && editor && <PanelSugerencias editor={editor} lista={cifras.sugs} propuestas={cifras.props} comoHoja={false} cerrar={() => setPanel(false)} />}
    </div>
    {panel && !panelAlLado && !enfoque && editor && <PanelSugerencias editor={editor} lista={cifras.sugs} propuestas={cifras.props} comoHoja cerrar={() => setPanel(false)} />}
    {tarjeta && sugTocada && editor && <TarjetaSugerencia editor={editor} sug={sugTocada} ancla={tarjeta.ancla} cerrar={cerrarTarjeta} />}
    {mezcla && editor && <Mezclar propuesta={mezcla.p} inicial={mezcla.inicial} cerrar={() => setMezcla(null)}
      aplicar={t => { editor.chain().mezclarPropuesta(mezcla.p.id, t).run(); setMezcla(null) }} />}
    {!enfoque && <Pie total={cifras.total} voz={cifras.voz} ppm={ppm} setPpm={setPpm} indice={lateral ? undefined : () => setIndiceHoja(true)} enfoque={() => setEnfoque(true)} />}
    {enfoque && <button type="button" className={e.salirEnfoque} onClick={() => setEnfoque(false)} data-salir-enfoque title={tr('Salir del modo enfoque (Esc)')}><Focus size={14} aria-hidden />{tr('Salir del enfoque')}</button>}
    {indiceHoja && !lateral && <Indice lista={cifras.secciones} actual={seccionActual} ir={ir} comoHoja cerrar={() => setIndiceHoja(false)} />}
    {slash && editor && <MenuSlash estado={slash} indice={slashIdx} alApuntar={setSlashIdx} alElegir={it => slash.elegir(it)} />}
    {wiki.menu}
    {masF34 === 'teleprompter' && <Teleprompter texto={md} cerrar={cerrarF34} />}
    {dialogo && editor && <DialogoGuion tipo={dialogo} editor={editor} insertarMd={m => insertarNodos(editor, nucleo.fragmento(m, opciones))} cerrar={() => setDialogo(null)} />}
    {editor && <Burbuja editor={editor} enlazar={enlazar} setEnlazar={setEnlazar} comentar={alComentar ? p => { comentar(p) } : undefined} />}
    <input ref={archivo} type="file" accept="image/*" hidden data-subir-imagen
      onChange={ev => { const fs = Array.from(ev.target.files ?? []).filter(esImagen); ev.target.value = ''; if (fs.length) void insertarImagenes(fs) }} />
  </div>
}
