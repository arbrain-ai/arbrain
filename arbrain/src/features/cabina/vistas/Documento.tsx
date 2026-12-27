'use client'
/**
 * Vista «documento» (3 oct 2026, pedido de Daniel): un archivo como pestaña con nombre propio.
 * «renderizar MD, HTML, mermaid; a mí no me interesa ver el código; como mucho modificar los md y txt».
 *
 *  · .md con sus diagramas mermaid · .txt para leer · .html aislado (iframe sin mismo origen) con sus
 *    assets · .mmd como diagrama · imágenes · video pausado y sin sonido · código: nunca.
 *  · Visor único (8 oct 2026): también .pdf (VisorPdf), video con versiones y marcas (VisorVideo), audio con forma de onda
 *    (VisorAudio), imágenes con su carpeta y comparador (Galeria) y una CARPETA como entrega (VisorEntrega). Todo en ./visor/.
 *  · Documentos de oficina (14 nov 2026): Word .docx (VisorWord) y Excel .xlsx / .csv / .tsv (VisorTabla), con carga diferida.
 *  · Se relee cada 3 s mientras está montada; un cambio en disco se ve solo.
 *  · Editar .md/.txt con guarda de concurrencia: si el archivo cambió mientras editabas, no se pisa.
 *  · `destino:` en el frontmatter abre «Así se verá» (hoy feed-sfc); `compararCon` abre los cambios marcados.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Code2, Copy, Eye, FileCode2, GitCompare, Maximize2, MessageSquarePlus, PenLine, RotateCcw, ScrollText, X } from 'lucide-react'
import { useTheme } from '@/shared/contexts/theme-context'
import { MarkdownMessage } from '@/features/chat/components/MarkdownMessage'
import { MermaidDiagram, useIsTouchDevice, useZoom } from '@/features/chat/components/MermaidDiagram'
import { releer, useFuente } from '../datos'
import { anteDisco, crearRebote, estadoGuardado, type EstadoGuardado } from '../documento/autoguardado'
import { useZoomPestana } from '../panel/zoom-pestana'
import type { MostrarInput } from '../model'
import { DESTINOS, enUnaLinea, esDestino, partirFrontmatter, parrafos, postDelFeed, type DestinoDocumento, type Trozo } from '../documento/frontmatter'
import { contarCambios, diffPalabras, plegar } from '../documento/diff'
import { calloutsALectura, imagenesRelativas, textoLimpio } from '../documento/limpio'
import type { TipoDocumento } from '../documento/ruta'
import { ImagenRapida } from '@/shared/components/ImagenRapida'
import { anchoVariante, urlVariante, type MetaImagen } from '@/lib/imagenes/variantes'
import { VisorPdf } from './visor/VisorPdf'
import { VisorWord } from './visor/VisorWord'
import { VisorTabla } from './visor/VisorTabla'
import { VisorVideo, type VersionVideo } from './visor/VisorVideo'
import { VisorAudio } from './visor/VisorAudio'
import { VisorEntrega, type Entrega } from './visor/VisorEntrega'
import { Galeria, type ImagenItem } from './visor/Galeria'
import { Codigo } from './visor/Codigo'
import { BotonDescargar } from './visor/BotonDescargar'
import d from './documento.module.css'
import { EditorNotion, type ManejadorEditor } from '../documento/notion/EditorNotion'
import { BotonHistorial } from '../documento/notion/ui/Historial'
import { Dividido, type LadoDerecho } from '../documento/notion/ui/f34/Dividido'
import { abrirSeccion } from '../panel/Secciones'
import { Bandeja, Redactor, useAgentesAbiertos, type Objetivo } from '../documento/ComentariosEntregable'
import { lineaDeCita, useComentarios, type AgenteAbierto } from '../documento/comentarios'
import cc from '../documento/comentarios.module.css'
import { capital, instalacion, NOMBRE_DUENO } from '@/config'
import { OcultoPorDirecto } from '@/features/modo-directo/ModoDirecto'
import { invocacionVetadaDirecto } from '@/lib/modo-directo/reglas'
import { useDirecto } from '@/shared/stores/modo-directo-store'
import { localeIntl, tr, trn } from '@/shared/i18n'

interface Doc {
  ruta: string; archivo: string; tipo: TipoDocumento; editable: boolean
  texto?: string; hash?: string; mtime?: string; url?: string
  /** .md: carpeta real del archivo, para resolver sus imágenes relativas (Obsidian). */
  carpeta?: string
  frontmatter?: Record<string, string>; portada?: string | null
  /** Ficha para servirla optimizada (5 oct 2026); null si es GIF/SVG o sharp no pudo: se pinta por `url`. */
  imagen?: MetaImagen | null; portadaImagen?: MetaImagen | null
  comparado?: { texto: string; etiqueta: string } | { error: string }
  /** Video (visor único): la versión pedida primero y las que se comparan con ella. */
  versiones?: VersionVideo[]
  /** Imagen: las de su carpeta (ventana de 25), cuántas hay en total y la segunda para deslizar. */
  hermanas?: ImagenItem[]; totalHermanas?: number
  comparada?: { ruta: string; archivo: string; url: string; imagen: MetaImagen | null } | { error: string }
  /** Carpeta de entrega. */
  items?: Entrega['items']; recortado?: boolean; manifiesto?: Entrega['manifiesto']
  /** Código o texto sin formato conocido pedido desde el explorador que resultó ser binario. */
  binario?: boolean; bytes?: number
  /** «Descargar» (12 nov 2026): enlace firmado al original, como adjunto (lib/cabina/descarga-documento.ts). */
  descarga?: string
}
/** 'editor' es el editor estilo Notion de los .md (documento/notion/, por defecto desde el 7 dic 2026); 'texto' es «Vista»
 *  (renderizado, sin editar: .txt y .md de solo lectura); 'crudo' es «Markdown» (el archivo tal cual, editable con
 *  autoguardado); 'limpio' es solo la voz del dueño en texto plano, para copiar al teleprompter (documento/limpio.ts). */
type Modo = 'previa' | 'editor' | 'texto' | 'limpio' | 'crudo' | 'cambios'

/** ⌘E / Ctrl+E (7 dic 2026): con varios documentos abiertos, alterna el último que tocaste. */
let documentoActivo: symbol | null = null
const ATAJO_MODO = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘E' : 'Ctrl+E'

export const urlDocumento = (ruta: string, comparar?: string, versiones?: string[], codigo?: boolean) =>
  `/api/cabina/documento?ruta=${encodeURIComponent(ruta)}${comparar ? `&comparar=${encodeURIComponent(comparar)}` : ''}${(versiones ?? []).map(x => `&version=${encodeURIComponent(x)}`).join('')}${codigo ? '&codigo=1' : ''}`

/** Modo directo (7 nov 2026): `.env`, llaves y rutas sensibles no se piden ni se pintan (también los que se abren desde una carpeta). */
export function VistaDocumento({ input, grande }: { input: MostrarInput; grande?: boolean }) {
  const directo = useDirecto()
  if (directo && invocacionVetadaDirecto({ ruta: input.ruta, compararCon: input.compararCon, versiones: input.versiones })) return <OcultoPorDirecto que={tr('Ese archivo')} compacto={!grande} />
  return <VistaDocumentoLibre input={input} grande={grande} />
}

function VistaDocumentoLibre({ input, grande }: { input: MostrarInput; grande?: boolean }) {
  // Historial (7 dic 2026, fase 2): elegir un commit lo compara como `compararCon`, sin cambiar la pestaña.
  const [comparar, setComparar] = useState<string | undefined>(undefined)
  const compararCon = comparar ?? input.compararCon
  const url = urlDocumento(input.ruta!, compararCon, input.versiones, !!input.explorador)
  const { data, error } = useFuente<Doc>(url, 3000)
  const fm = data?.frontmatter ?? {}
  const destino = esDestino(fm.destino) ? fm.destino : null
  const [modo, setModo] = useState<Modo | null>(null)
  const actual: Modo = modo ?? (compararCon ? 'cambios' : destino ? 'previa' : data?.tipo === 'md' && data.editable && data.hash ? 'editor' : 'texto')

  if (!data) return <div className={d.cargando} aria-busy="true">{error ? <p className={d.aviso}>{tr(error)}</p> : tr('Abriendo el documento…')}</div>
  // Desde el explorador de archivos (8 oct 2026), el código y el texto sin formato conocido se leen: solo lectura, con color.
  if ((data.tipo === 'codigo' || data.tipo === 'otro') && input.explorador && data.texto != null) return <ZoomDoc clave={`doc:${input.ruta}`}><Codigo texto={data.texto} archivo={data.archivo} bytes={data.bytes} /></ZoomDoc>
  if (data.binario) return <p className={d.codigo}><Code2 size={15} aria-hidden />{tr('Es un archivo binario: no se puede leer como texto.')}</p>
  if (data.tipo === 'codigo' || data.tipo === 'otro') return <p className={d.codigo}><Code2 size={15} aria-hidden />{data.tipo === 'codigo' ? tr('Es código: aquí no se enseña. Pídeselo a Levy en palabras.') : tr('Este formato no se puede mostrar en el panel.')}</p>
  if (data.tipo === 'imagen') return <Imagen data={data} nombre={input.titulo ?? data.archivo} grande={grande} />
  if (data.tipo === 'pdf') return <VisorPdf key={data.ruta} url={data.url!} archivo={data.archivo} ruta={input.ruta!} grande={grande} descarga={data.descarga} />
  if (data.tipo === 'docx') return <VisorWord key={data.ruta} url={data.url!} archivo={data.archivo} ruta={input.ruta!} hash={data.hash} bytes={data.bytes} grande={grande} descarga={data.descarga} />
  if (data.tipo === 'xlsx' || data.tipo === 'csv') return <VisorTabla key={data.ruta} url={data.url!} tipo={data.tipo} archivo={data.archivo} ruta={input.ruta!} hash={data.hash} bytes={data.bytes} grande={grande} descarga={data.descarga} />
  if (data.tipo === 'audio') return <VisorAudio url={data.url!} ruta={input.ruta!} archivo={data.archivo} tiempoInicial={input.tiempo} clave={input.ruta!} descarga={data.descarga} />
  // Nunca autoplay con sonido: arranca pausado y silenciado; Daniel le da play si quiere.
  if (data.tipo === 'video') return <VisorVideo versiones={data.versiones ?? []} tiempoInicial={input.tiempo} grande={grande} clave={input.ruta!} alReintentar={() => { void releer(url) }} />
  if (data.tipo === 'carpeta') return <VisorEntrega data={{ archivo: data.archivo, ruta: input.ruta!, items: data.items ?? [], recortado: !!data.recortado, manifiesto: data.manifiesto ?? null }} grande={grande}
    abrir={sub => <VistaDocumento input={sub} grande={grande} />} />
  if (data.tipo === 'html') return <MarcoHtml key={data.hash} clave={`doc:${input.ruta}`} url={data.url!} titulo={input.titulo ?? data.archivo} grande={grande} descarga={data.descarga} archivo={data.archivo} />
  if (data.tipo === 'mermaid') return <ZoomDoc clave={`doc:${input.ruta}`}><div className={d.doc}><div className={d.barra}><BotonDescargar url={data.descarga} nombre={data.archivo} className={d.editar} conTexto tamano={13} /></div><div className={d.lienzo}><MermaidDiagram code={data.texto ?? ''} /></div></div></ZoomDoc>

  return <ZoomDoc clave={`doc:${input.ruta}`}><CuerpoTexto data={data} input={input} url={url} destino={destino} actual={actual} setModo={setModo} compararCon={compararCon}
    verVersion={sha => { setComparar(sha); setModo('cambios') }} /></ZoomDoc>
}

/** Texto, markdown y mermaid: el zoom de la pestaña escala el contenedor (la letra y el diagrama). */
export function ZoomDoc({ clave, children }: { clave: string; children: React.ReactNode }) {
  const caja = useRef<HTMLDivElement>(null)
  const { zoom } = useZoomPestana(clave, caja)
  return <div ref={caja} className={d.zoomable} style={zoom !== 1 ? { zoom } : undefined}>{children}</div>
}

function CuerpoTexto({ data, input, url, destino, actual, setModo, compararCon, verVersion }: {
  data: Doc; input: MostrarInput; url: string; destino: DestinoDocumento | null; actual: Modo; setModo: (m: Modo) => void
  compararCon?: string; verVersion: (sha: string) => void
}) {
  const texto = data.texto ?? ''
  // Comentar el entregable (29 oct 2026): se toca un párrafo, se escribe, y el lote se manda junto al agente.
  const [comentando, setComentando] = useState(false)
  const [objetivo, setObjetivo] = useState<Objetivo | null>(null)
  // En el Editor (fase 2) se comenta o se le pregunta a Levy sobre una SELECCIÓN; `pregunta` cambia la caja, no el canal.
  const [pregunta, setPregunta] = useState(false)
  const [pideSeleccion, setPideSeleccion] = useState(false)
  const manejador = useRef<ManejadorEditor | null>(null)
  const [ranura, setRanura] = useState<HTMLSpanElement | null>(null)
  const demo = useDemoComentarios()
  const mios = useComentarios().filter(x => x.ruta === input.ruta)
  // la lista de agentes solo se lee mientras se comenta o hay comentarios por mandar
  const agentes = useAgentesAbiertos(demo ?? (comentando || objetivo || mios.length ? undefined : SIN_AGENTES))
  const citasMias = mios.flatMap(x => (x.cita ? [x.cita] : []))
  const cuerpo = useRef<HTMLDivElement>(null)
  const tocar = (e: React.MouseEvent) => {
    if (!comentando) return
    const el = (e.target as HTMLElement).closest('p, li, h1, h2, h3, h4, blockquote, pre, td')
    if (!el || !cuerpo.current?.contains(el) || el.closest('[data-redactor], [data-bandeja-comentarios]')) return
    const cita = (el.textContent ?? '').trim()
    if (!cita) return
    setObjetivo({ ruta: input.ruta!, cita, ...(lineaDeCita(texto, cita) ? { linea: lineaDeCita(texto, cita) } : {}) })
  }
  // los párrafos ya comentados se marcan (misma cita al inicio)
  useEffect(() => {
    const raiz = cuerpo.current
    if (!raiz) return
    raiz.querySelectorAll('[data-comentado]').forEach(x => x.removeAttribute('data-comentado'))
    if (!comentando && !mios.length) return
    const blo = Array.from(raiz.querySelectorAll('p, li, h1, h2, h3, h4, blockquote, pre, td'))
    for (const m of mios) { const c = (m.cita ?? '').replace(/\s+/g, ' ').trim().slice(0, 60); const el = c && blo.find(b => (b.textContent ?? '').replace(/\s+/g, ' ').trim().startsWith(c)); if (el) el.setAttribute('data-comentado', '') }
  })
  // Un solo conmutador (7 dic 2026, Daniel: «un botón para cambiar entre vistas del markdown simple, en preview no edito en
  // el raw sí»): Vista lee, Markdown edita con autoguardado. «Así se verá» y «Cambios» se suman solo cuando aplican.
  const crudo = actual === 'crudo' && data.editable && !!data.hash
  const [guardado, setGuardado] = useState<EstadoGuardado>('guardado')
  const md = data.tipo === 'md'
  // Editor estilo Notion (7 dic 2026, el dueño: «más que dos vistas de markdown, usemos el estilo de Notion»): en un .md
  // editable sustituye a «Vista»; Markdown queda como el crudo, para lo avanzado.
  const notion = md && data.editable && !!data.hash
  const enEditor = actual === 'editor' && notion
  const [enfoque, setEnfoque] = useState(false)
  // Pantalla dividida (fase 3): otro documento, un transcript o la radiografía de un referente al lado del Editor.
  const [lado, setLado] = useState<LadoDerecho | null>(null)
  const alterna = data.editable ? ` (${ATAJO_MODO})` : ''
  const opciones: { modo: Modo; nombre: string; Icono: typeof Eye; ayuda?: string }[] = [
    ...(destino ? [{ modo: 'previa' as const, nombre: tr('Así se verá'), Icono: Eye }] : []),
    notion ? { modo: 'editor', nombre: tr('Editor'), Icono: PenLine, ayuda: tr('Escribir sobre el texto con formato, se guarda solo') + alterna }
      : { modo: 'texto', nombre: tr('Vista'), Icono: Eye, ayuda: tr('Leer con su estructura') + alterna },
    // «Limpio» (7 dic 2026): solo la prosa de Daniel, sin la estructura ni las notas de Levy, para el teleprompter.
    ...(md ? [{ modo: 'limpio' as const, nombre: tr('Limpio'), Icono: ScrollText, ayuda: tr('Solo tu texto, sin estructura ni notas de Levy: para copiar al teleprompter') }] : []),
    ...(data.editable ? [{ modo: 'crudo' as const, nombre: data.tipo === 'txt' ? tr('Texto') : 'Markdown', Icono: FileCode2, ayuda: tr('Editar el archivo, se guarda solo') + alterna }] : []),
    ...(compararCon ? [{ modo: 'cambios' as const, nombre: tr('Cambios'), Icono: GitCompare }] : []),
  ]
  const lectura = actual === 'texto' || actual === 'cambios'
  const elegir = (m: Modo) => { setModo(m); setComentando(false); setObjetivo(null); setPideSeleccion(false); setEnfoque(false) }
  const comentarEnEditor = (o: { cita: string; pregunta: boolean }) => {
    const linea = lineaDeCita(texto, o.cita)
    setPideSeleccion(false); setPregunta(o.pregunta)
    setObjetivo({ ruta: input.ruta!, cita: o.cita, ...(linea ? { linea } : {}) })
  }
  const limpio = useMemo(() => md && actual === 'limpio' ? textoLimpio(texto) : '', [md, actual, texto])
  // ⌘E / Ctrl+E alterna Editor (o Vista) ⇄ Markdown en el documento que tocaste por última vez (⌘⌥E es del editor, no se toca).
  const raiz = useRef<HTMLDivElement>(null)
  const yo = useRef(Symbol('documento'))
  const elegirRef = useRef(elegir); elegirRef.current = elegir
  const actualRef = useRef(actual); actualRef.current = actual
  const notionRef = useRef(notion); notionRef.current = notion
  const esActivo = useMemo(() => () => documentoActivo === yo.current, [])
  useEffect(() => {
    if (!data.editable) return
    const mio = yo.current
    documentoActivo ??= mio
    const tocar = () => { documentoActivo = mio }
    const el = raiz.current
    el?.addEventListener('pointerdown', tocar, true); el?.addEventListener('focusin', tocar)
    const tecla = (e: KeyboardEvent) => {
      if (e.code !== 'KeyE' || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.repeat || documentoActivo !== mio) return
      if (!raiz.current?.getClientRects().length || raiz.current.closest('[inert]')) return
      e.preventDefault()
      elegirRef.current(actualRef.current === 'crudo' ? (notionRef.current ? 'editor' : 'texto') : 'crudo')
    }
    window.addEventListener('keydown', tecla)
    return () => {
      window.removeEventListener('keydown', tecla); el?.removeEventListener('pointerdown', tocar, true); el?.removeEventListener('focusin', tocar)
      if (documentoActivo === mio) documentoActivo = null
    }
  }, [data.editable])
  return <div ref={raiz} className={d.doc} data-enfoque={enEditor && enfoque ? '' : undefined}>
    {/* La barra queda fija al bajar (7 dic 2026, el dueño: «mucho del header debería mantenerse aun con el scroll»). */}
    <div className={`${d.barra} ${d.barraFija}`}>
      <span className={d.tituloDoc} title={data.ruta}>{input.titulo ?? data.archivo}</span>
      {opciones.length > 1 && <div className={d.conmutador} role="tablist" aria-label={tr('Cómo verlo')}>
        {opciones.map(o => <button key={o.modo} role="tab" aria-selected={actual === o.modo} title={o.ayuda} onClick={() => elegir(o.modo)}><o.Icono size={13} aria-hidden />{o.nombre}</button>)}
      </div>}
      {destino && actual === 'previa' && <span className={d.destino}>{tr('{destino} · borrador, no publicado', { destino: tr(DESTINOS[destino].nombre) })}</span>}
      <div className={d.acciones}>
        {actual === 'limpio' && <BotonCopiar texto={limpio} />}
        {(crudo || enEditor) && <span className={d.guardado} data-estado={guardado} role="status" aria-live="polite">{guardado === 'guardando' ? tr('Guardando…') : guardado === 'conflicto' ? tr('Sin guardar') : guardado === 'error' ? tr('No se guardó') : tr('Guardado')}</span>}
        {/* «Comentar» a la izquierda de «Descargar»: la esquina la ocupa el botón flotante de «Escuchar» */}
        {/* Edición cliente (30 oct 2026): los comentarios no van a agentes en terminales (no los tiene); la bandeja los deja
            como borrador en su chat con Levy (ComentariosEntregable › Bandeja). */}
        {lectura && <button className={d.editar} aria-pressed={comentando} data-comentar onClick={() => { setComentando(!comentando); setObjetivo(null) }}
          title={tr('Toca un párrafo para comentarlo; los comentarios se mandan juntos al agente')}><MessageSquarePlus size={13} aria-hidden />{comentando ? tr('Listo') : tr('Comentar')}</button>}
        {/* En el Editor (fase 2), comentar va anclado a lo seleccionado; sin selección, se pide. */}
        {enEditor && <span ref={setRanura} className={d.ranura} />}
        {enEditor && <button className={d.editar} data-comentar onMouseDown={e => e.preventDefault()} aria-pressed={pideSeleccion}
          onClick={() => { if (!manejador.current?.comentarSeleccion()) { setObjetivo(null); setPideSeleccion(!pideSeleccion) } }}
          title={tr('Selecciona texto y coméntalo; los comentarios se mandan juntos')}><MessageSquarePlus size={13} aria-hidden />{tr('Comentar')}</button>}
        {(md || data.tipo === 'txt') && data.hash && <BotonHistorial ruta={input.ruta!} className={d.editar} alElegir={verVersion} />}
        <BotonDescargar url={data.descarga} nombre={data.archivo} className={d.editar} conTexto tamano={13} />
      </div>
    </div>
    {comentando && !objetivo && <p className={`${d.meta} ${d.enHoja}`}><span>{tr('Toca el párrafo que quieres comentar.')}</span></p>}
    {enEditor && pideSeleccion && !objetivo && <p className={`${d.meta} ${d.enHoja}`} data-pide-seleccion><span>{tr('Selecciona el texto que quieres comentar.')}</span></p>}
    {enEditor ? <Dividido lado={enfoque ? null : lado} setLado={setLado} texto={texto}>
        <EditorNotion key={data.ruta} ruta={input.ruta!} url={url} carpeta={data.carpeta ?? data.ruta.slice(0, data.ruta.lastIndexOf('/'))} doc={{ texto, hash: data.hash! }}
          onEstado={setGuardado} enfoque={enfoque} setEnfoque={setEnfoque} activo={esActivo} claseHoja={d.hoja}
          alComentar={comentarEnEditor} comentados={citasMias} ranura={ranura} manejador={manejador}
          abrir={r => { abrirSeccion({ vista: 'documento', ruta: r }) }} dividido={{ activo: !!lado, alternar: () => setLado(lado ? null : { tipo: 'documento', ruta: null }) }} />
      </Dividido>
      : crudo ? <div className={d.hoja} data-crudo><Editor key={data.ruta} ruta={input.ruta!} url={url} doc={{ texto, hash: data.hash! }} onEstado={setGuardado} /></div>
      : actual === 'previa' && destino ? <Previa destino={destino} doc={data} />
      : actual === 'cambios' ? <div className={d.hoja}><Cambios doc={data} /></div>
      : actual === 'limpio' && md ? <div className={d.hoja} data-limpio>{limpio ? <Txt texto={limpio} /> : <p className={d.meta}><span>{tr('Aún no hay texto tuyo: todo lo de este documento es estructura o notas de Levy.')}</span></p>}</div>
      : <div ref={cuerpo} className={`${d.hoja} ${comentando ? cc.comentable : ''}`} onClick={tocar}>{data.tipo === 'txt' ? <Txt texto={texto} /> : <Markdown texto={texto} ruta={data.carpeta ? `${data.carpeta}/${data.archivo}` : data.ruta} />}</div>}
    {objetivo && (enEditor
      ? <div className={d.redactorFijo}><Redactor objetivo={objetivo} agentes={agentes} pregunta={pregunta} onCerrar={() => { setObjetivo(null); setPregunta(false) }} /></div>
      : <Redactor objetivo={objetivo} agentes={agentes} onCerrar={() => setObjetivo(null)} />)}
    {!crudo && <Bandeja agentes={agentes} solo={x => x.ruta === input.ruta} demo={!!demo} />}
  </div>
}

/** HTML aislado que sigue el tema de la app: nace con `?tema=` y, si cambia (a mano o por hora), recibe
 *  `postMessage` sin recargarse. El servidor le inyecta `html[data-tema]` (documento/tema-html.ts). */
function MarcoHtml({ clave, url, titulo, grande, descarga, archivo }: { clave: string; url: string; titulo: string; grande?: boolean; descarga?: string; archivo?: string }) {
  const { resolvedTheme } = useTheme()
  const tema = resolvedTheme === 'light' ? 'claro' : 'oscuro'
  const inicial = useRef(tema)
  const marco = useRef<HTMLIFrameElement>(null)
  const caja = useRef<HTMLDivElement>(null)
  const [ancla, setAncla] = useState(0)
  const { zoom, rueda, tecla, pinza } = useZoomPestana(clave, caja)
  const enviar = (m: object) => marco.current?.contentWindow?.postMessage(m, '*')
  useEffect(() => { enviar({ tipo: 'arbrain-tema', tema }) }, [tema])
  // La rueda y las teclas ⌘ dentro del iframe aislado no llegan aquí: el script inyectado las reenvía.
  useEffect(() => {
    const al = (e: MessageEvent) => {
      if (e.source !== marco.current?.contentWindow) return
      if (e.data?.tipo === 'arbrain-rueda' && typeof e.data.dy === 'number') rueda(e.data.dy)
      else if (e.data?.tipo === 'arbrain-pinza' && ['ini', 'mov', 'fin'].includes(e.data.fase)) pinza(e.data.fase, typeof e.data.ratio === 'number' ? e.data.ratio : 1)
      else if (e.data?.tipo === 'arbrain-tecla' && ['+', '-', '0'].includes(e.data.tecla)) tecla(e.data.tecla)
      // Ctrl+D/X/W/M/Q (useAtajosCtrl): se repite la tecla en esta ventana para que la atienda el mismo escuchador.
      else if (e.data?.tipo === 'arbrain-ctrl' && /^Key[DXWMQ]$/.test(e.data.code)) window.dispatchEvent(new KeyboardEvent('keydown', { code: e.data.code, ctrlKey: true, cancelable: true }))
      // El hueco que pide el documento a su derecha (su botón «tema»): en la pestaña del panel las acciones se alinean
      // junto a «Escuchar», que usa la misma medida (panel.module.css, visor HTML sin marco).
      else if (e.data?.tipo === 'arbrain-lector-ancla' && typeof e.data.der === 'number') setAncla(Math.max(0, Math.min(400, e.data.der)))
    }
    window.addEventListener('message', al); return () => window.removeEventListener('message', al)
  }, [rueda, tecla, pinza])
  const pantalla = usePantallaCompleta(caja, marco, enviar, zoom)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!pantalla.activa) enviar({ tipo: 'arbrain-zoom', zoom }) }, [zoom])
  // Cada cambio de tamaño del marco (girar el teléfono, entrar o salir de pantalla completa) se le avisa al documento: en
  // el iPhone el iframe no siempre recibe su propio `resize` al girar y el deck se quedaba con la escala de la vertical.
  useEffect(() => {
    const el = caja.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => enviar({ tipo: 'arbrain-medida' }))
    ro.observe(el); return () => ro.disconnect()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const salida = <button type="button" className={d.salirPantalla} onClick={pantalla.salir} aria-label={tr('Salir de pantalla completa')} title={tr('Salir (desliza hacia abajo o doble toque arriba)')}
    data-pantalla-marco data-llamada={pantalla.llamada || undefined}><X size={22} strokeWidth={2.5} aria-hidden /></button>
  return <>
    <div ref={caja} className={d.htmlMarco} data-visor-html data-grande={grande || undefined} data-pantalla={pantalla.activa || undefined} data-pantalla-marco={pantalla.activa || undefined}>
      <iframe ref={marco} className={d.html} data-lector src={`${url}?tema=${inicial.current}`} sandbox="allow-scripts" title={titulo}
        onLoad={() => {
          enviar({ tipo: 'arbrain-tema', tema })
          enviar({ tipo: 'arbrain-zoom', zoom: pantalla.activa ? 1 : zoom })
          // Un visor que antes reservaba espacio inferior para las acciones puede recuperarlo en el panel.
          enviar({ tipo: 'arbrain-pantalla', on: pantalla.activa, sinMarco: !!caja.current?.closest('[data-fijada]') })
        }} />
      {!pantalla.activa && <div className={d.accionesMarco} data-acciones-marco style={ancla ? { '--ancla': ancla } as React.CSSProperties : undefined}>
        <BotonDescargar url={descarga} nombre={archivo ?? titulo} className={d.pantallaBtn} conTexto tamano={14} />
        <button type="button" className={d.pantallaBtn} onClick={pantalla.entrar} aria-label={tr('Pantalla completa')} title={tr('Pantalla completa (o gira el teléfono)')}><Maximize2 size={14} aria-hidden /><span>{tr('Pantalla completa')}</span></button>
      </div>}
      {pantalla.activa && pantalla.nativa && salida}
    </div>
    {/* Sin API nativa (iPhone) la X vive en <body>, fuera de cualquier ancestro que la recorte: nunca queda atrapado. */}
    {pantalla.activa && !pantalla.nativa && createPortal(salida, document.body)}
  </>
}

type ConWebkit = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void }
type DocWebkit = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void }
const TACTIL = '(pointer: coarse)'

/** ¿Este ancestro sería la caja de un `position: fixed` descendiente? En WebKit lo son transform/translate/rotate/scale,
 *  perspective, filter, backdrop-filter, will-change de esos, contain de layout o paint y `container-type` (29 oct 2026:
 *  `.fijadaCuerpo` del panel es `container-type: inline-size` y por eso el marco quedaba bajo la barra de la app). */
function encierraFixed(c: CSSStyleDeclaration) {
  const v = (k: string) => c.getPropertyValue(k)
  const algo = (k: string) => { const x = v(k); return !!x && x !== 'none' }
  return algo('transform') || algo('translate') || algo('rotate') || algo('scale') || algo('perspective') || algo('filter') || algo('backdrop-filter')
    || algo('-webkit-backdrop-filter') || /transform|filter|perspective|translate|rotate|scale|contain/.test(v('will-change'))
    || /paint|layout|strict|content|size/.test(v('contain')) || (!!v('container-type') && v('container-type') !== 'normal') || /auto|hidden/.test(v('content-visibility'))
}
const LIBRE: [string, string][] = [['transform', 'none'], ['translate', 'none'], ['rotate', 'none'], ['scale', 'none'], ['perspective', 'none'], ['filter', 'none'],
  ['backdrop-filter', 'none'], ['-webkit-backdrop-filter', 'none'], ['will-change', 'auto'], ['contain', 'none'], ['container-type', 'normal'], ['content-visibility', 'visible']]

/** Pantalla completa del HTML (28 oct 2026: «un botón para expandir todo viendo horizontal para poder estudiarla bien»;
 *  29 oct, tras probarlo en el iPhone: «no ocupa bien los márgenes de la pantalla horizontal, no se adaptó cuando cambié
 *  de vertical a horizontal, y cuando quise salir no vi ningún botón»).
 *  - Fullscreen API donde exista (escritorio, Android). En el iPhone no hay API para un div: el marco se fija al viewport
 *    VISIBLE medido (visualViewport) por CSS, encima de la barra de la app y del chat, y se vuelve a medir al girar.
 *  - Girar el teléfono a horizontal con un deck a la vista entra solo.
 *  - Salir: X fija arriba a la derecha (en <body>, fuera de todo recorte), deslizar hacia abajo, doble toque arriba, Escape.
 *  - El iframe no se remonta: el deck conserva la lámina en la que iba. */
function usePantallaCompleta(caja: React.RefObject<HTMLDivElement | null>, marco: React.RefObject<HTMLIFrameElement | null>, enviar: (m: object) => void, zoom: number) {
  const [activa, setActiva] = useState(false)
  const [nativa, setNativa] = useState(false)
  const [llamada, setLlamada] = useState(false)
  const cabe = useRef(false)
  const entrar = () => {
    const el = caja.current as ConWebkit | null
    let api = false
    try {
      if (el?.requestFullscreen) { api = true; el.requestFullscreen().catch(() => setNativa(false)) }
      else if (el?.webkitRequestFullscreen) { api = true; el.webkitRequestFullscreen() }
    } catch { api = false }
    setNativa(api); setActiva(true)
  }
  const salir = () => {
    setActiva(false); setNativa(false)
    const doc = document as DocWebkit
    if (doc.fullscreenElement) doc.exitFullscreen().catch(() => {})
    else if (doc.webkitFullscreenElement) doc.webkitExitFullscreen?.()
  }
  // El documento dice si cabe en su ventana (un deck) o se desplaza (un texto largo): solo un deck entra solo al girar.
  useEffect(() => {
    const al = (e: MessageEvent) => { if (e.source === marco.current?.contentWindow && e.data?.tipo === 'arbrain-cabe') cabe.current = !!e.data.cabe }
    window.addEventListener('message', al); return () => window.removeEventListener('message', al)
  }, [marco])
  useEffect(() => {
    if (activa || !window.matchMedia(TACTIL).matches) return
    const horizontal = window.matchMedia('(orientation: landscape)')
    const girar = () => {
      const el = caja.current
      if (!horizontal.matches || !cabe.current || !el || !el.getClientRects().length || el.closest('[inert]')) return
      entrar()
    }
    horizontal.addEventListener('change', girar); return () => horizontal.removeEventListener('change', girar)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activa])
  useEffect(() => {
    enviar({ tipo: 'arbrain-pantalla', on: activa })
    // Dentro, el deck a su tamaño natural: el zoom de la pestaña (pinza) no lo encoge.
    enviar({ tipo: 'arbrain-zoom', zoom: activa ? 1 : zoom })
    if (!activa) return
    marco.current?.focus()
    const raiz = document.documentElement
    raiz.dataset.pantallaDoc = ''
    // Ancestros que harían de caja del `fixed`: se liberan mientras dure, y otra vez tras cada giro (React pudo repintarlos).
    const originales = new Map<HTMLElement, string>()
    const liberar = () => {
      for (let el = caja.current?.parentElement; el && el !== document.body; el = el.parentElement) {
        if (!originales.has(el) && !encierraFixed(getComputedStyle(el))) continue
        if (!originales.has(el)) originales.set(el, el.style.cssText)
        for (const [k, v] of LIBRE) el.style.setProperty(k, v, 'important')
      }
    }
    let cuadro = 0
    const medir = () => {
      cancelAnimationFrame(cuadro)
      cuadro = requestAnimationFrame(() => {
        liberar()
        const vv = window.visualViewport
        raiz.style.setProperty('--pantalla-w', `${Math.round(vv?.width ?? window.innerWidth)}px`)
        raiz.style.setProperty('--pantalla-h', `${Math.round(vv?.height ?? window.innerHeight)}px`)
        if (window.scrollX || window.scrollY) window.scrollTo(0, 0)
        enviar({ tipo: 'arbrain-medida' })
      })
    }
    medir()
    // iOS termina de acomodar el viewport unos cuadros después de `orientationchange`: se vuelve a medir.
    const tardes: number[] = []
    const girado = () => { medir(); for (const ms of [120, 350, 700]) tardes.push(window.setTimeout(medir, ms)) }
    const doc = document as DocWebkit
    // Si el sistema sale del fullscreen nativo (Esc, gesto), el modo se apaga con él.
    const cambio = () => { if (nativa && !doc.fullscreenElement && !doc.webkitFullscreenElement) salir() }
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') salir()
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); enviar({ tipo: 'arbrain-nav', paso: e.key === 'ArrowRight' ? 1 : -1 }) }
    }
    let apagar = 0
    const mensaje = (e: MessageEvent) => {
      if (e.source !== marco.current?.contentWindow) return
      if (e.data?.tipo === 'arbrain-salir') salir()
      else if (e.data?.tipo === 'arbrain-toque-arriba') { setLlamada(true); clearTimeout(apagar); apagar = window.setTimeout(() => setLlamada(false), 900) }
    }
    window.addEventListener('resize', medir); window.addEventListener('orientationchange', girado); window.visualViewport?.addEventListener('resize', medir)
    document.addEventListener('fullscreenchange', cambio); document.addEventListener('webkitfullscreenchange', cambio)
    window.addEventListener('keydown', tecla); window.addEventListener('message', mensaje)
    return () => {
      cancelAnimationFrame(cuadro); tardes.forEach(clearTimeout); clearTimeout(apagar)
      delete raiz.dataset.pantallaDoc
      raiz.style.removeProperty('--pantalla-w'); raiz.style.removeProperty('--pantalla-h')
      for (const [el, css] of originales) el.style.cssText = css
      window.removeEventListener('resize', medir); window.removeEventListener('orientationchange', girado); window.visualViewport?.removeEventListener('resize', medir)
      document.removeEventListener('fullscreenchange', cambio); document.removeEventListener('webkitfullscreenchange', cambio)
      window.removeEventListener('keydown', tecla); window.removeEventListener('message', mensaje)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activa])
  return { activa, nativa, llamada, entrar, salir }
}

/** Texto plano en párrafos (los separa una línea en blanco), cada uno con sus saltos: así «Escuchar» los lee y salta de uno a otro. */
function Txt({ texto }: { texto: string }) {
  const partes = useMemo(() => texto.split(/\n{2,}/).filter(p => p.trim()), [texto])
  return <div className={d.txtDoc} data-lector-dom>{partes.map((p, i) => <p key={i} className={d.txt}>{p}</p>)}</div>
}

/** Imagen que se amplía al tocarla (Daniel, 3 oct 2026: «en el phone le doy clic y no se expande»).
 *  Pantalla completa con pellizco/rueda para zoom y arrastre, mismo motor que los diagramas.
 *  En el panel va la variante a su ancho (5 oct 2026, una lámina de 6.9 MB tardaba en una cafetería); el visor
 *  abre la original completa. Desde el 8 oct: las demás de su carpeta a un lado (← →) y, con `compararCon`, un deslizador. */
function Imagen({ data, nombre, grande }: { data: Doc; nombre: string; grande?: boolean }) {
  const [abierta, setAbierta] = useState<ImagenItem | null>(null)
  const unica: ImagenItem = { nombre: data.archivo, ruta: data.ruta, url: data.url!, descarga: data.descarga, imagen: data.imagen ?? null }
  const hermanas = data.hermanas?.length ? data.hermanas : [unica]
  return <figure className={d.medio} data-visor-lleno={grande || undefined}>
    <Galeria llena={grande} hermanas={hermanas} total={data.totalHermanas ?? hermanas.length} rutaActual={hermanas.find(h => h.nombre === data.archivo)?.ruta ?? data.ruta} comparada={data.comparada} abrirGrande={setAbierta} />
    {abierta && <VisorImagen url={abierta.url} meta={abierta.imagen} nombre={abierta.nombre === data.archivo ? nombre : abierta.nombre} onCerrar={() => setAbierta(null)} />}
  </figure>
}

/** La original llega por partes en una red lenta: debajo va la variante optimizada (y antes el placeholder), así lo
 *  que aún no baja se ve nítido en vez de vacío. La caja tiene la proporción de la imagen desde el primer pintado. */
function fondoDeVisor(meta: MetaImagen | null): React.CSSProperties | undefined {
  if (!meta) return undefined
  const px = typeof window === 'undefined' ? 1600 : Math.min(window.innerWidth, 1600) * Math.min(window.devicePixelRatio || 1, 2)
  return { width: 'auto', height: 'auto', backgroundColor: meta.color, backgroundImage: `url(${urlVariante(meta.hash, anchoVariante(px, meta.ancho), 'webp')}), url(${meta.placeholder})`, backgroundSize: '100% 100%' }
}

function VisorImagen({ url, meta, nombre, onCerrar }: { url: string; meta: MetaImagen | null; nombre: string; onCerrar: () => void }) {
  const marco = useRef<HTMLDivElement>(null)
  const zoom = useZoom(marco)
  const tactil = useIsTouchDevice()
  useEffect(() => {
    const previo = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onCerrar() }
    window.addEventListener('keydown', k)
    return () => { document.body.style.overflow = previo; window.removeEventListener('keydown', k) }
  }, [onCerrar])
  return createPortal(<div className={d.visor} role="dialog" aria-modal="true" aria-label={nombre}>
    <div className={d.visorBarra}>
      <span>{nombre}</span>
      <div>
        {zoom.scale !== 1 && <button type="button" onClick={zoom.reset} aria-label={tr('Restablecer zoom')}><RotateCcw size={16} aria-hidden /></button>}
        <button type="button" onClick={onCerrar} aria-label={tr('Cerrar')}><X size={20} aria-hidden /></button>
      </div>
    </div>
    <div ref={marco} className={d.visorLienzo} style={{ touchAction: 'none', cursor: zoom.scale > 1 ? 'grab' : 'zoom-in' }}
      onClick={e => { if (e.target === e.currentTarget && zoom.scale === 1) onCerrar() }}>
      <div ref={zoom.targetRef} style={{ willChange: 'transform', transformOrigin: 'center center' }}>
        <img src={url} alt={nombre} draggable={false} width={meta?.ancho} height={meta?.alto} style={fondoDeVisor(meta)} />
      </div>
    </div>
    <p className={d.visorPie}>{tactil ? tr('Pellizca para zoom · arrastra para mover · doble toque restablece') : tr('Rueda para zoom · arrastra para mover · Esc cierra')}</p>
  </div>, document.body)
}

/** «Copiar» del modo Limpio: el texto plano tal cual se ve, listo para pegar en el teleprompter. */
function BotonCopiar({ texto }: { texto: string }) {
  const [listo, setListo] = useState(false)
  useEffect(() => { if (!listo) return; const t = window.setTimeout(() => setListo(false), 1800); return () => clearTimeout(t) }, [listo])
  const copiar = async () => {
    try { await navigator.clipboard.writeText(texto) }
    catch {
      const area = Object.assign(document.createElement('textarea'), { value: texto })
      area.style.position = 'fixed'; area.style.opacity = '0'
      document.body.appendChild(area); area.select(); document.execCommand('copy'); area.remove()
    }
    setListo(true)
  }
  return <button className={d.editar} data-copiar-limpio disabled={!texto} onClick={() => { void copiar() }} title={tr('Copiar el texto limpio para el teleprompter')}>
    {listo ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}{listo ? tr('Copiado') : tr('Copiar')}</button>
}

function Markdown({ texto, ruta }: { texto: string; ruta: string }) {
  const { datos, cuerpo: crudo } = partirFrontmatter(texto)
  const cuerpo = useMemo(() => calloutsALectura(imagenesRelativas(crudo, ruta)), [crudo, ruta])
  const claves = Object.keys(datos)
  return <div className={d.md} data-lector-dom>
    {claves.length > 0 && <p className={d.meta} data-no-leer>{claves.map(k => <span key={k}><b>{k}</b> {datos[k]}</span>)}</p>}
    <MarkdownMessage content={cuerpo} />
  </div>
}

/** Markdown crudo con autoguardado (7 dic 2026, Daniel: «prefiero autoguardado en lugar de un botón… en preview no edito, en
 *  el raw sí»). Escribe 800 ms sin tocar y se guarda solo; ⌘S o volver a «Vista» guardan ya. La guarda de concurrencia sigue:
 *  el PUT lleva la versión sobre la que escribes y, si el disco cambió (Levy, otra ventana), no se pisa: se avisa.
 *  La relectura de cada 3 s nunca pisa lo que escribes; si cambió fuera y no tienes nada pendiente, se toma lo del disco. */
function Editor({ ruta, url, doc, onEstado }: { ruta: string; url: string; doc: { texto: string; hash: string }; onEstado: (e: EstadoGuardado) => void }) {
  const [texto, setTexto] = useState(doc.texto)
  const [programado, setProgramado] = useState(false)
  const [enVuelo, setEnVuelo] = useState(false)
  const [conflicto, setConflicto] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // base: versión del disco sobre la que escribes · guardado: su texto · propios: versiones que escribiste tú
  const base = useRef(doc.hash), guardado = useRef(doc.texto), propios = useRef(new Set([doc.hash]))
  const ultimo = useRef(texto); ultimo.current = texto
  const vuelo = useRef(false), bloqueado = useRef(false)

  const guardar = async (alSalir = false) => {
    const enviado = ultimo.current
    if (bloqueado.current || enviado === guardado.current) return
    if (vuelo.current) { rebote.current.programar(); setProgramado(true); return }   // al volver la respuesta, otra vuelta
    vuelo.current = true; setEnVuelo(true); setError(null)
    try {
      const r = await fetch('/api/cabina/documento', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, keepalive: alSalir && enviado.length < 60_000,   // keepalive tiene tope de 64 KB
        body: JSON.stringify({ ruta, texto: enviado, base: base.current }) })
      const body = await r.json().catch(() => ({})) as { hash?: string; error?: string }
      if (r.status === 409) { bloqueado.current = true; setConflicto(true); return }
      if (!r.ok || !body.hash) { setError(body.error ? tr(body.error) : tr('No se pudo guardar ({estado}).', { estado: r.status })); return }
      base.current = body.hash; propios.current.add(body.hash); guardado.current = enviado
      void releer(url)   // «Vista» enseña lo recién guardado sin esperar la relectura de 3 s
    } catch (e) { setError(e instanceof Error ? e.message : tr('No se pudo guardar.')) }
    finally { vuelo.current = false; setEnVuelo(false) }
    if (!alSalir && ultimo.current !== guardado.current && !bloqueado.current) { rebote.current.programar(); setProgramado(true) }
  }
  const rebote = useRef(crearRebote(() => { setProgramado(false); void guardarRef.current() }))
  const guardarRef = useRef(guardar); guardarRef.current = guardar

  // Lo que trae la relectura: lo propio se ignora; lo ajeno se adopta si no hay nada tuyo pendiente, o se avisa.
  useEffect(() => {
    if (bloqueado.current) return
    const que = anteDisco({ enDisco: doc.hash, base: base.current, propios: propios.current, pendiente: ultimo.current !== guardado.current, enVuelo: vuelo.current })
    if (que === 'adoptar') { base.current = doc.hash; propios.current.add(doc.hash); guardado.current = doc.texto; setTexto(doc.texto) }
    else if (que === 'conflicto') { bloqueado.current = true; rebote.current.cancelar(); setProgramado(false); setConflicto(true) }
  }, [doc.hash, doc.texto, enVuelo])

  const estado = estadoGuardado({ pendiente: programado, enVuelo, conflicto, error: !!error })
  useEffect(() => { onEstado(estado) }, [estado, onEstado])
  // Salir de «Markdown» (o cerrar la pestaña) guarda lo pendiente ya, sin esperar el rebote.
  // Con un guardado en vuelo, `guardar` reprograma y esa vuelta sale al volver la respuesta, ya sobre la versión nueva.
  useEffect(() => () => { rebote.current.cancelar(); if (ultimo.current !== guardado.current) void guardarRef.current(true) }, [])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); rebote.current.cancelar(); setProgramado(false); void guardarRef.current() } }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [])

  // Tomar la versión del disco: la que ya trajo la relectura, y se vuelve a leer por si hay una más nueva (la adopta el efecto).
  const recargar = () => {
    bloqueado.current = false; setConflicto(false); setError(null)
    base.current = doc.hash; propios.current.add(doc.hash); guardado.current = doc.texto; setTexto(doc.texto)
    void releer(url)
  }
  return <div className={d.editor}>
    {conflicto && <p className={d.aviso}>{tr('Cambió en disco mientras escribías (lo tocó Levy u otra ventana). No se guardó para no pisar su versión.')}
      <button className={d.enlace} onClick={recargar}><RotateCcw size={12} aria-hidden />{tr('Usar la del disco (pierdes lo que escribiste aquí)')}</button></p>}
    {error && <p className={d.aviso}>{error}</p>}
    <textarea value={texto} onChange={e => { setTexto(e.target.value); if (!bloqueado.current) { rebote.current.programar(); setProgramado(true) } }}
      spellCheck lang="es" autoFocus aria-label={tr('Texto del documento')} />
  </div>
}

function Cambios({ doc }: { doc: Doc }) {
  const c = doc.comparado
  const piezas = useMemo(() => c && 'texto' in c ? diffPalabras(c.texto, doc.texto ?? '') : null, [c, doc.texto])
  if (!c) return <p className={d.aviso}>{tr('Sin versión para comparar.')}</p>
  if ('error' in c) return <p className={d.aviso}>{tr(c.error)}</p>
  const n = contarCambios(piezas!)
  return <div className={d.cambios}>
    <p className={d.meta}><span>{n === 0 ? tr('Sin cambios contra {etiqueta}.', { etiqueta: tr(c.etiqueta) }) : trn(n, '1 cambio contra {etiqueta}', '{n} cambios contra {etiqueta}', { etiqueta: tr(c.etiqueta) })}</span><span className={d.leyenda}><del>{tr('quitado')}</del> <ins>{tr('agregado')}</ins></span></p>
    <div className={d.diff}>{plegar(piezas!).map((p, i) => p.tipo === 'pliegue' ? <span key={i} className={d.pliegue}>{tr('… {n} caracteres sin cambios …', { n: p.omitido.toLocaleString(localeIntl()) })}</span>
      : p.tipo === 'quitado' ? <del key={i}>{p.texto}</del> : p.tipo === 'agregado' ? <ins key={i}>{p.texto}</ins> : <span key={i}>{p.texto}</span>)}</div>
  </div>
}

// ── Así se verá ──
const PREVIAS: Record<DestinoDocumento, (p: { doc: Doc }) => React.ReactNode> = { 'feed-sfc': PreviaFeed }
function Previa({ destino, doc }: { destino: DestinoDocumento; doc: Doc }) { const C = PREVIAS[destino]; return <C doc={doc} /> }

/** Quién firma en el feed (config/instalacion.ts › firmaFeed). Sin firma: la inicial, sin foto. */
const FIRMA = instalacion().firmaFeed ?? { nombre: capital(NOMBRE_DUENO()), foto: '' }

function Trozos({ trozos }: { trozos: Trozo[] }) {
  return <>{trozos.map((t, i) => 'salto' in t ? <br key={i} /> : t.negrita ? <strong key={i}>{t.texto}</strong> : <span key={i}>{t.texto}</span>)}</>
}

/** Copia de la tarjeta del feed (PostCard.tsx) y del post abierto (PostCardContent.tsx) de
 *  saas-factory-community, en su tema oscuro por defecto. Maqueta: no publica nada. */
function PreviaFeed({ doc }: { doc: Doc }) {
  const { datos, cuerpo } = partirFrontmatter(doc.texto ?? '')
  const post = postDelFeed(datos, cuerpo)
  const cabeza = (grande: boolean) => <div className={d.sfcAutor}>
    {FIRMA.foto ? <img src={FIRMA.foto} alt="" className={d.sfcFoto} /> : <span className={d.sfcFoto} aria-hidden />}
    <div className={d.sfcQuien}>
      <b>{FIRMA.nombre}</b>
      <span>ahora · <i className={grande ? d.sfcCategoriaGrande : d.sfcCategoria}>{post.categoria.emoji} {grande ? post.categoria.nombre : post.categoria.nombre.toUpperCase()}</i></span>
    </div>
  </div>
  return <div className={d.sfc}>
    <p className={d.sfcEtiqueta}>{tr('En el feed')}</p>
    <article className={d.sfcTarjeta}>
      {cabeza(false)}
      <div className={d.sfcFila}>
        <div className={d.sfcTexto}>
          <h3 className={d.sfcTitulo}>{post.titulo || 'Sin título'}</h3>
          <p className={d.sfcResumen}>{enUnaLinea(post.contenido)}</p>
        </div>
        {doc.portada && <span className={d.sfcMini}>{doc.portadaImagen ? <ImagenRapida meta={doc.portadaImagen} alt="" ajuste="cover" style={{ width: '100%', height: '100%' }} /> : <img src={doc.portada} alt="" />}</span>}
      </div>
      <div className={d.sfcAcciones}><span>👍 0</span><span>💬 0</span><span className={d.sfcNuevo}>Nuevo</span></div>
    </article>
    <p className={d.sfcEtiqueta}>{tr('Al abrirlo')}</p>
    <article className={`${d.sfcTarjeta} ${d.sfcAbierto}`}>
      {cabeza(true)}
      <h2 className={d.sfcTituloAbierto}>{post.titulo || 'Sin título'}</h2>
      <div className={d.sfcCuerpo}>{parrafos(post.contenido).map((p, i) => <p key={i}><Trozos trozos={p} /></p>)}</div>
      {doc.portada && <span className={d.sfcPortada}>{doc.portadaImagen ? <ImagenRapida meta={doc.portadaImagen} alt="Portada del post" altoMax="250px" style={{ borderRadius: 8 }} /> : <img src={doc.portada} alt="Portada del post" />}</span>}
      {!doc.portada && doc.frontmatter?.imagen && <p className={d.aviso}>{tr('No encontré la imagen «{imagen}».', { imagen: doc.frontmatter.imagen })}</p>}
      <div className={d.sfcPie}><span>👍 Like</span><span>💬 0 comments</span><span>🔖 Guardar</span></div>
    </article>
  </div>
}

const SIN_AGENTES: AgenteAbierto[] = []

/** `?demo-comentarios=1`: un agente de ejemplo dueño del documento abierto, SOLO para capturas (el envío no sale). */
function useDemoComentarios(): AgenteAbierto[] | undefined {
  const [demo, setDemo] = useState<AgenteAbierto[] | undefined>(undefined)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    if (q.get('demo-comentarios') === '1') setDemo([{ id: 900321, nombre: q.get('demo-agente') ?? 'escribir el reporte de Warp', cwd: q.get('demo-cwd') ?? '~/Developer' }])
  }, [])
  return demo
}
