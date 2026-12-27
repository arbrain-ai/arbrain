'use client'
/**
 * Panel derecho de Arbrain · diseño v2 (firmado por Daniel el 1 oct, 07:40).
 *
 * «En el chat va lo que hablamos; en el panel, lo que está pasando.» Lo que Levy muestra se fija arriba como pestaña.
 * La pestaña Tareas (decisiones y Todoist) se retiró el 3 dic 2026: las tareas y «Esperan tu toque» viven en el Día del
 * Calendario (DiaVivo). El Taller (terminales,
 * servidores, servicios y archivos del cerebro) es para quien construye.
 *
 * Escritorio: columna con divisor arrastrable que recuerda su ancho (⌘B).
 * Ventana aparte dividida (9 oct 2026): ⌘B y el botón de la esquina esconden y muestran su columna derecha sin mover
 * sus pestañas ni perder su ancho (division.ts · alternarColumna); ahí ⌘B manda sobre la negrita del lienzo.
 * Teléfono (6 oct 2026): sin hoja; la fila de pestañas bajo la cabecera (FilaPestanas.tsx) y, al tocar una, su vista a pantalla completa.
 * Segunda pantalla: las pestañas se arrastran a otras ventanas con su propia tira, como en Chrome (5 oct 2026,
 * ver ventanas.ts y Ventana.tsx); la misma `Contenido` pinta la tira del panel y la de cada ventana.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { usePathname } from 'next/navigation'
import { AppWindow, Bookmark, BookmarkCheck, ChevronLeft, ChevronRight, Hammer, PanelRightClose, Pin, PinOff, Plus, RotateCcw, X } from 'lucide-react'
import { useLayoutStore } from '@/shared/stores/layout-store'
import { useBarras } from '@/shared/stores/barras-store'
import { useMejora } from '@/features/mejoras/lib/mejoras-store'
import { ZoomDoc } from '../vistas/Documento'
import { esTelefonoAhora, useIsCoarsePointer, useIsMobile } from '@/shared/hooks/useMediaQuery'
import { useFuente } from '../datos'
import { Cuerpo, GuardarVista, titulo } from '../Cabina'
import type { MostrarInput } from '../model'
import { guardable, usePanelFijadas, useTodasFuera, type Fijada } from './fijadas'
import { nombrePestana } from './nombre-pestana'
import { reabrirUltima, useTeclasBarra } from './atajos-panel'
import { aFijo, zoomUI } from '@/shared/lib/zoom-ui'
import { pedirSegmentoTaller, useSegmentoTaller, type SegmentoTaller } from './taller-segmento'
import { RegresoTaller, TableroAgentes, useDemoTablero } from './TableroAgentes'
import { pilaAlAbrir } from './ficha-modelo'
import { AgentesTaller, CabeceraTaller, cuentasTaller, MaquinaTaller, OperacionesTaller, ProgramadosStudio } from './Taller'
import { MemoriaTaller } from './MemoriaTaller'
import { EscucharDocumento } from './EscucharDocumento'
import { VistaRutinasViva } from '@/features/rutinas/RutinasViva'
import { RutinasCliente } from '@/features/rutinas/RutinasCliente'
import { ComputadoraCliente } from '@/features/computadora/ComputadoraCliente'
import { PrimerDia, usePrimerDia } from '@/features/primer-dia/PrimerDia'
import { useAtenderPedidos, useGuardado } from './archivero'
import { useAtenderPanel } from './bus'
import { atenderVentana, coordinarPrincipal, devolverAlPanel, llevarA, puedeDesprender, sacarAVentanaNueva, seguirLlegadas, useHueco, useVentanas } from './ventanas'
import { indiceEnOrden, pestanaActiva, PRINCIPAL, TALLER, tiraDe, todasLasClaves, ventanaDe, ventanasCon } from './pestanas-fuera'
import { arrastrarPestana } from './arrastre'
import { Division } from './VentanaDividida'
import { useDivision, useDivisiones } from './division-store'
import { alActivar, alternarColumna, dividida, hayColumnaDerecha, igualesEstado, miembros, normalizar, revelaColumna, type EstadoDivision, type Ranura } from './division'
import { ControlesPanel } from './Ventana'
import { clavesTelefono } from './telefono-pestanas'
import { BotonVolver, PantallaCompleta, salirPantallaCompleta, useAtajoPantallaCompleta, useBarraFundida, useRecuerdoPantallaCompleta } from './PantallaCompleta'
import { filaDeVentana } from './pantalla-completa'
import { CuerpoSeccion, flechasDeMenu, IconoPestana, MenuSecciones, MenuSeccionesEn, OpcionesPanel, esSeccion, useReabrir } from './Secciones'
import { siguienteNacimiento, vivasTras, type Nacimiento } from './vivas'
import { hace, urlPanel, type Trabajos } from './datos'
import { fuenteEnPalabras } from '../trabajos-modelo'
import { FichaAgente } from './FichaAgente'
import { Registro } from './Registro'
import { NombreFlotante, useRotulo } from './Rotulo'
import { esIconoPropio, iconoPropio, llevaIconoPropio, TEMAS, type IconoPropio } from './iconos-pestana'
import { DetalleInterna } from './InternaDetalle'
import { useTrabajosVigentes } from '../useTrabajosVigentes'
import { trabajosDelHilo } from '../origen-trabajos'
import { useConversacionActiva } from '../conversaciones'
import s from './panel.module.css'
import { useAhora } from '../useAhora'
import { GrafoGit } from '@/features/historia/GrafoGit'
import { HistoriaTaller } from '@/features/historia/Historia'
import w from './taller.module.css'
import { esEdicionCliente, sinRespuestaDelServidor } from '@/lib/edicion'
import { useSoySegunda } from './segunda'
import { tr } from '@/shared/i18n'
import { modPrincipal, textoConAtajos, useEsMac } from '@/shared/navigation/teclas-plataforma'
import { isDesktopRuntime } from '@/lib/local-first/runtime'

const CLAVE = 'arbrain.panelDerecho'
const MIN = 320, CHAT_MIN = 520
const anchoInicial = () => Math.round(Math.min(760, Math.max(380, window.innerWidth * 0.42)))

function leerGuardado(): { abierto?: boolean; ancho?: number } {
  try { return JSON.parse(localStorage.getItem(CLAVE) ?? '{}') } catch { return {} }
}
function guardar(parcial: Record<string, unknown>) {
  try { localStorage.setItem(CLAVE, JSON.stringify({ ...leerGuardado(), ...parcial })) } catch { /* sin almacenamiento */ }
}

/** Monta el panel donde toca: columna en escritorio, hoja en teléfono. */
export function PanelDerechoShell() {
  const isMobile = useIsMobile()
  const { panelDerechoOpen, setPanelDerecho, drawFullscreen } = useLayoutStore()
  // Con todas las pestañas en su propia ventana la columna se cierra sola; vuelve cuando una regresa (1 oct 2026).
  const sinColumna = useTodasFuera()
  const listo = useRef(false)
  // Las fijadas se cargan aunque la columna no se pinte: con el panel afuera, esta ventana
  // igual recibe las vistas que vuelven y lo que fija otra ventana.
  useEffect(() => {
    usePanelFijadas.getState().cargar()
    const fin = [coordinarPrincipal(), atenderVentana(), seguirLlegadas()]
    return () => fin.forEach(f => f())
  }, [])
  // La segunda persona (2 nov 2026): su panel abre su Calendario y no el Todoist del dueño (fijadas.ts › acomodoSegunda).
  const soySegunda = useSoySegunda()
  useEffect(() => { if (soySegunda) usePanelFijadas.getState().comoSegunda() }, [soySegunda])
  // Lo que Levy fijó en otra conversación y Daniel no guardó se cierra solo al cambiar de conversación (3 oct 2026).
  const conversacion = useConversacionActiva()
  // 14 oct 2026: el panel es uno para todos los aparatos (compartido.ts); el teléfono no poda (abre cada vez una conversación
  // nueva y cerraría en el escritorio lo que Levy dejó en sus ventanas).
  useEffect(() => { if (!esTelefonoAhora()) usePanelFijadas.getState().podarConversacion(conversacion) }, [conversacion])
  // Fijar, soltar y guardar de Levy se aplican aquí, sobre el panel real, y se acusan (bus del panel, 4 oct 2026).
  useAtenderPanel()
  // El estado abierto se recuerda en escritorio; el teléfono siempre arranca con el chat libre.
  useEffect(() => {
    // Se pregunta al viewport directo: en la hidratación useIsMobile aún vale false.
    const telefono = window.matchMedia('(max-width: 767px), (pointer: coarse) and (max-height: 600px)').matches
    if (!listo.current) { listo.current = true; if (!telefono && leerGuardado().abierto) setPanelDerecho(true); return }
    if (!isMobile) guardar({ abierto: panelDerechoOpen })
  }, [panelDerechoOpen, isMobile, setPanelDerecho])
  const columnaVisible = !(drawFullscreen || !panelDerechoOpen || (sinColumna && !isMobile))
  // Pantalla completa (4–5 oct 2026, ver pantalla-completa.ts): la pestaña a todo el ancho con el chat montado y a la
  // mano como Levy flotante. Se recuerda entre recargas; sin columna (panel cerrado o todo fuera) se apaga sola.
  const enfoque = useLayoutStore(st => st.enfoquePanel) && columnaVisible && !isMobile
  const conversaciones = useBarras(st => st.conversaciones)
  const chat = usePathname() === '/chat'
  const biblioteca = useLayoutStore(st => st.libraryOpen)
  useBarraFundida(filaDeVentana({ movil: isMobile, lienzo: drawFullscreen, enfoque, conversaciones, chat, biblioteca }))
  useAtajoPantallaCompleta(!isMobile)
  useRecuerdoPantallaCompleta()
  // Ajustes › Mejoras › Panel derecho que se pliega: apagada, sin asas (como antes).
  const plegable = useMejora('panel-plegable')
  const mac = useEsMac()
  const habiaColumna = useRef(false)
  useEffect(() => {
    // Solo al perderla: en la carga la columna aparece un cuadro después del recuerdo y no debe apagarlo.
    if ((habiaColumna.current && !columnaVisible) || isMobile) useLayoutStore.getState().setEnfoquePanel(false)
    habiaColumna.current = columnaVisible
  }, [columnaVisible, isMobile])
  // Plegado: el asa del borde derecho lo despliega, simétrica a la de las conversaciones.
  if (!columnaVisible) return <>
    <AtenderPedidos />
    {plegable && !isMobile && !drawFullscreen && !sinColumna && <button
      onClick={() => setPanelDerecho(true)}
      className="solo-escritorio icon-btn absolute right-1 top-1/2 z-30 flex size-7 -translate-y-1/2"
      title={textoConAtajos(tr('Mostrar el panel (] o ⌘B)'), mac)} aria-label={tr('Mostrar el panel')}>
      <ChevronLeft size={14} />
    </button>}
  </>
  return isMobile ? <><AtenderPedidos /><PestanaTelefono /></> : <>
    <AtenderPedidos />
    <Lateral onCerrar={() => setPanelDerecho(false)} plegable={plegable} />
    {enfoque && <PantallaCompleta />}
  </>
}

/** «Ábreme lo que guardé de…»: Levy deja el pedido en el archivero y esta ventana lo abre como pestaña. En su propio
 *  componente (6 oct 2026): el sondeo de 5 s re-renderizaba la raíz del panel y con ella el calendario entero. */
function AtenderPedidos() {
  useAtenderPedidos()
  return null
}

function Lateral({ onCerrar, plegable }: { onCerrar: () => void; plegable: boolean }) {
  const mac = useEsMac()
  const ref = useRef<HTMLElement>(null)
  const [ancho, setAncho] = useState<number | null>(null)
  const [arrastrando, setArrastrando] = useState(false)
  useLayoutEffect(() => { setAncho(leerGuardado().ancho ?? anchoInicial()) }, [])

  // Si con zoom las tres columnas ya no caben, reservar la esquina en
  // la parte visible de la tira, incluso al desplazar el conjunto.
  useLayoutEffect(() => {
    const panel = ref.current, columnas = panel?.parentElement
    if (!panel || !columnas) return
    const medir = () => {
      const fuera = Math.max(0, columnas.scrollWidth - columnas.clientWidth - columnas.scrollLeft)
      panel.style.setProperty('--panel-fuera', fuera + 'px')
    }
    // Si ni siquiera caben las acciones de la tira, revelar la columna
    // solicitada. Al cerrarla el contenedor recupera su ancho natural.
    if (columnas.clientWidth < 680 && columnas.scrollWidth > columnas.clientWidth && columnas.querySelector('[data-accion-panel]')) {
      columnas.scrollLeft = columnas.scrollWidth - columnas.clientWidth
    }
    const ro = new ResizeObserver(medir)
    ro.observe(columnas)
    ro.observe(panel)
    if (panel.previousElementSibling) ro.observe(panel.previousElementSibling)
    columnas.addEventListener('scroll', medir, { passive: true })
    medir()
    return () => { ro.disconnect(); columnas.removeEventListener('scroll', medir) }
  }, [])

  // Máximo = lo que deja al chat al menos CHAT_MIN px (el chat sigue usable al lado).
  const maximo = useCallback(() => {
    const el = ref.current, main = el?.previousElementSibling as HTMLElement | null
    return el && main ? el.offsetWidth + main.offsetWidth - CHAT_MIN : 900
  }, [])
  const fijar = useCallback((w: number, persistir = true) => {
    const v = Math.round(Math.min(Math.max(w, MIN), Math.max(MIN, maximo())))
    setAncho(v); if (persistir) guardar({ ancho: v })
  }, [maximo])

  const empezar = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    const x0 = e.clientX, w0 = ref.current?.offsetWidth ?? ancho ?? 480
    const barra = e.currentTarget
    barra.setPointerCapture(e.pointerId)
    setArrastrando(true)
    document.documentElement.classList.add(s.redimensionando)
    const mover = (ev: PointerEvent) => fijar(w0 + (x0 - ev.clientX), false)
    const soltar = (ev: PointerEvent) => {
      barra.removeEventListener('pointermove', mover); barra.removeEventListener('pointerup', soltar); barra.removeEventListener('pointercancel', soltar)
      document.documentElement.classList.remove(s.redimensionando)
      setArrastrando(false)
      fijar(w0 + (x0 - ev.clientX))
    }
    barra.addEventListener('pointermove', mover); barra.addEventListener('pointerup', soltar); barra.addEventListener('pointercancel', soltar)
  }
  const teclas = (e: React.KeyboardEvent) => {
    const paso = e.shiftKey ? 96 : 24, w = ref.current?.offsetWidth ?? ancho ?? 480
    if (e.key === 'ArrowLeft') { e.preventDefault(); fijar(w + paso) }
    else if (e.key === 'ArrowRight') { e.preventDefault(); fijar(w - paso) }
    else if (e.key === 'Home') { e.preventDefault(); fijar(maximo()) }
    else if (e.key === 'End') { e.preventDefault(); fijar(MIN) }
  }

  return (
    <aside ref={ref} className={s.lateral} data-panel-derecho data-arrastrando={arrastrando || undefined} style={{ width: ancho ?? undefined, visibility: ancho == null ? 'hidden' : undefined }} aria-label={tr('Panel de tareas')}>
      <div
        className={s.divisor} role="separator" aria-orientation="vertical" tabIndex={0}
        aria-label={tr('Cambiar el ancho del panel')} aria-valuenow={ancho ?? undefined} aria-valuemin={MIN}
        title={tr('Arrastra para cambiar el ancho · doble clic para volver al tamaño inicial')}
        onPointerDown={empezar} onKeyDown={teclas} onDoubleClick={() => fijar(anchoInicial())}
      />
      {/* Plegar, simétrico al de las conversaciones; dentro del borde porque la columna recorta lo que sale. */}
      {plegable && <button onClick={onCerrar} className="icon-btn absolute left-1 top-1/2 z-30 flex size-7 -translate-y-1/2"
        title={textoConAtajos(tr('Esconder el panel (] o ⌘B)'), mac)} aria-label={tr('Esconder el panel')}>
        <ChevronRight size={14} />
      </button>}
      <Contenido modo="lateral" onCerrar={onCerrar} />
    </aside>
  )
}

/**
 * La pestaña a pantalla completa del teléfono (6 oct 2026, Daniel): su vista ocupa todo lo que queda bajo la cabecera y la
 * fila de pestañas, sin hoja ni asa. Va POR ENCIMA del chat, que sigue montado debajo: al volver (el botón izquierdo de la
 * cabecera) su scroll y su borrador son los mismos. Las últimas vistas se quedan montadas y ocultas, como en el escritorio.
 */
function PestanaTelefono() {
  const { fijadas, orden, taller, activa } = usePanelFijadas()
  const claves = clavesTelefono(orden, taller)
  const actual = pestanaActiva(activa, claves)
  const fijada = fijadas.find(f => f.id === actual)
  const vivasRef = useRef<string[]>([])
  vivasRef.current = vivasTras(vivasRef.current, fijada?.id ?? null, claves.filter(c => fijadas.some(f => f.id === c)))
  const vivas = claves.filter(c => vivasRef.current.includes(c)).map(c => fijadas.find(f => f.id === c)!).filter(Boolean)
  // Sin pestañas (se cerró la última, aquí o por Levy) no hay nada que ver a pantalla completa: de vuelta al chat.
  useEffect(() => { if (!actual) useLayoutStore.getState().setPanelDerecho(false) }, [actual])
  // Un cambio de ruta (un aviso que lleva a otra sección) se ve: la pestaña deja el paso.
  const ruta = usePathname()
  const rutaInicial = useRef(ruta)
  useEffect(() => { if (ruta !== rutaInicial.current) useLayoutStore.getState().setPanelDerecho(false) }, [ruta])
  // El lienzo llega hasta el borde inferior (9 oct 2026): su barra de capítulos ya respeta la zona segura por su cuenta.
  return <div className={s.pestanaTelefono} data-pestana-telefono data-hasta-el-borde={fijada?.input.vista === 'lienzo' || undefined}>
    {actual === TALLER ? <TallerPanel />
      : fijada ? null
      : <PanelVacio />}
    {vivas.map(f => <VistaFijada key={f.id} f={f} oculta={f.id !== fijada?.id} />)}
  </div>
}

// ── Pestañas (3 oct 2026): el acomodo de Daniel · Taller fijo a la derecha ──
// 22 dic 2026 (Daniel: «si quitamos el botón de guardado, el más y la X haremos el espacio más eficiente… clic derecho»): la barra
// solo lleva pestañas. Guardar, cerrar, abrir otra y reabrir viven en el clic derecho de la pestaña; el clic derecho en lo vacío
// abre el menú de secciones y la rueda cierra. Con el dedo no hay clic derecho: una tableta conserva Guardar y una × con su zona (`conBotones`).
// Mismo día, ya usándola: vuelven una × mínima en la esquina de cada pestaña y un «+» sutil tras la última; las pestañas
// empiezan a la izquierda y solo el Taller se queda a la derecha.
export function Contenido({ onCerrar, modo, ventana = PRINCIPAL }: { onCerrar: () => void; modo: 'lateral' | 'ventana'; ventana?: string }) {
  const { fijadas, orden, taller, activa, activar, cerrar, cargar, reordenar, moverUno, ancladas, enVentana, anclar } = usePanelFijadas()
  const puede = puedeDesprender(useVentanas(st => st.nativo))
  const tiraRef = useRef<HTMLElement>(null)
  const mac = useEsMac()
  const [menu, setMenu] = useState<{ clave: string; x: number; y: number } | null>(null)
  const [secciones, setSecciones] = useState<{ x: number; y: number; conTeclado?: boolean } | null>(null)
  const conBotones = useIsCoarsePointer()
  const contenidoRef = useRef<HTMLDivElement>(null)
  useEffect(() => { cargar() }, [cargar])
  // Cada ventana pinta su tramo de pestañas.
  const dentro = tiraDe(todasLasClaves(orden, taller), enVentana, ventana)
  const actual = pestanaActiva(activa, dentro)
  const fijada = fijadas.find(f => f.id === actual)
  // Las últimas vistas se quedan montadas y ocultas, como las pestañas de Chrome (vivas.ts). Se calcula en el render
  // (es idempotente) para que la vista anterior no se desmonte ni un cuadro antes de tiempo.
  const vivasRef = useRef<string[]>([])
  vivasRef.current = vivasTras(vivasRef.current, fijada?.id ?? null, dentro.filter(c => fijadas.some(f => f.id === c)))
  // En el orden de la tira, no en el de uso: mover un nodo del DOM recargaría los iframes de los documentos.
  const vivas = dentro.filter(c => vivasRef.current.includes(c)).map(c => fijadas.find(f => f.id === c)!).filter(Boolean)
  const tira = dentro.filter(c => c !== TALLER)
  const dentroRef = useRef(dentro)
  dentroRef.current = dentro
  // Ventana dividida como Visual Studio (8 oct 2026, division.ts): hasta cuatro vistas a la vez. Solo tras montar (la
  // división se lee de este dispositivo) y nunca en el teléfono. La activa es la de la parte con el foco.
  const telefono = useIsMobile()
  const [montado, setMontado] = useState(false)
  useEffect(() => { setMontado(true) }, [])
  const division = useDivision(ventana)
  const estadoDiv = normalizar(division, dentro)
  const celdas = estadoDiv.celdas
  const dividido = montado && !telefono && dividida(celdas)
  const firmaDentro = dentro.join('|')
  useEffect(() => {
    if (!montado) return
    const st = useDivisiones.getState(), d = st.de(ventana)
    let e: EstadoDivision = normalizar(d, dentro), foco = d.foco
    // Elegir otra pestaña (en una tira, por Levy o porque llegó de otra ventana) la deja a la vista en su grupo; una
    // nueva, en el grupo con el foco.
    if (dividida(e.celdas) && actual) ({ estado: e, foco } = alActivar(e, foco, actual))
    // Con la columna derecha escondida, lo que se pide ahí la vuelve a mostrar.
    const oculta = d.oculta && !revelaColumna(e.celdas, d.oculta, actual)
    if (!igualesEstado(e, d) || foco !== d.foco || oculta !== d.oculta) st.poner(ventana, { celdas: e.celdas, grupos: e.grupos, foco, oculta })
  }, [montado, ventana, actual, firmaDentro])
  const colocarDivision = (e: EstadoDivision, clave: string) => {
    const d = useDivisiones.getState().de(ventana)
    useDivisiones.getState().poner(ventana, { celdas: e.celdas, grupos: e.grupos, foco: Math.max(0, e.celdas.indexOf(clave)) as Ranura, oculta: d.oculta && !revelaColumna(e.celdas, d.oculta, clave) })
    activar(clave)
  }
  // ⌘B en una ventana aparte (9 oct 2026): esconde y vuelve a mostrar su columna derecha, como la barra lateral de VS
  // Code. Sus pestañas, su grupo y su ancho no se mueven. El botón de la esquina hace lo mismo.
  const columnaDerecha = dividido && hayColumnaDerecha(celdas)
  const ocultaDerecha = columnaDerecha && division.oculta
  const alternarDerecha = () => {
    const st = useDivisiones.getState(), d = st.de(ventana), c = normalizar(d, dentro).celdas
    const r = alternarColumna(c, d.foco, d.oculta)
    if (!r) return false
    st.poner(ventana, r)
    if (r.foco !== d.foco && c[r.foco]) activar(c[r.foco]!)
    return true
  }
  const alternarRef = useRef(alternarDerecha)
  alternarRef.current = alternarDerecha
  useEffect(() => {
    if (modo !== 'ventana' || telefono) return
    // En captura y deteniéndolo: en esta ventana ⌘B es de la columna antes que de la negrita del lienzo. Sin columna
    // derecha no se toca y la negrita sigue funcionando.
    const k = (e: KeyboardEvent) => {
      if (e.code !== 'KeyB' || !modPrincipal(e) || e.altKey || e.shiftKey || e.isComposing) return
      if (e.repeat) { if (hayColumnaDerecha(normalizar(useDivisiones.getState().de(ventana), dentroRef.current).celdas)) { e.preventDefault(); e.stopPropagation() } return }
      if (alternarRef.current()) { e.preventDefault(); e.stopPropagation() }
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [modo, telefono, ventana])
  // Dar el foco a una parte (clic dentro o en su «+»): lo nuevo que se abra cae en su grupo.
  const enfocarParte = (r: Ranura) => { useDivisiones.getState().poner(ventana, { foco: r }); const c = celdas[r]; if (c) activar(c) }
  const vistaDe = (clave: string) => clave === TALLER ? <TallerPanel /> : (() => { const f = fijadas.find(x => x.id === clave); return f ? <VistaFijada key={f.id} f={f} /> : null })()
  // La activa siempre a la vista en la tira (una vista recién abierta desde «+» o por Levy queda al final).
  useEffect(() => { if (actual) tiraRef.current?.querySelector(`[data-clave="${CSS.escape(actual)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [actual, tira.length])

  useHuecoEnTira(tiraRef)
  // Arrastrar: dentro de la tira reordena; sobre otra ventana la lleva ahí; a un lugar vacío, ventana nueva. Solo con puntero fino.
  // `deTira`: las pestañas de la tira donde está (la de la ventana o la de su grupo), para reordenar dentro de ella.
  const arrastrar = (clave: string, deTira: string[] = tira) => (e: React.PointerEvent<HTMLElement>) => arrastrarPestana(e, clave, s.fantasma, {
    ventana, alReordenar: i => reordenar(clave, indiceEnOrden(orden, deTira.filter(c => c !== TALLER), clave, i)),
    division: telefono ? undefined : { estado: dividido ? estadoDiv : null, visible: actual, tira: dentro, cortes: division.cortes, aplicar: colocarDivision, claseSombra: s.sombraDivision },
  })
  const sugerencia = (t: string) => textoConAtajos(puede ? tr('{titulo} · arrástrala para acomodarla, a otra ventana o fuera para abrirla en una ventana nueva · clic derecho o ⌥↓: guardar, fijar, cerrar · ⌥← ⌥→', { titulo: t }) : tr('{titulo} · arrástrala para acomodarla, a otra ventana · clic derecho o ⌥↓: guardar, fijar, cerrar · ⌥← ⌥→', { titulo: t }), mac)
  const sugerenciaTaller = (t: string) => puede ? tr('{titulo} · arrástrala a otra ventana o fuera para abrirla en una ventana nueva', { titulo: t }) : tr('{titulo} · arrástrala a otra ventana', { titulo: t })
  const menuDe = (clave: string) => (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); setSecciones(null); setMenu({ clave, x: e.clientX, y: e.clientY }) }
  // Lo vacío de la barra: ni una pestaña ni un botón.
  const menuDeBarra = (e: React.MouseEvent) => {
    if ((e.target as Element).closest('button, [data-clave]')) return
    e.preventDefault(); setMenu(null); setSecciones({ x: e.clientX, y: e.clientY })
  }
  // Sin puntero, el menú cuelga de la pestaña a la vista (o de la barra, si no hay ninguna).
  const seccionesDesde = (clave: string | null) => {
    const raiz = contenidoRef.current
    const r = ((clave && raiz?.querySelector(`[data-clave="${CSS.escape(clave)}"]`)) || raiz?.querySelector('header'))?.getBoundingClientRect()
    if (r) { setMenu(null); setSecciones({ x: r.left, y: r.bottom, conTeclado: true }) }
  }
  const seccionesRef = useRef(() => {})
  seccionesRef.current = () => seccionesDesde(actual)
  useTeclasBarra(useCallback(() => seccionesRef.current(), []))
  const teclasMenu = (clave: string) => (e: React.KeyboardEvent<HTMLElement>) => {
    if (!((e.altKey && e.key === 'ArrowDown') || (e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu')) return
    e.preventDefault()
    const r = e.currentTarget.getBoundingClientRect()
    setSecciones(null); setMenu({ clave, x: r.left, y: r.bottom + 4 })
  }
  const teclas = (clave: string) => (e: React.KeyboardEvent) => {
    if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
    e.preventDefault()
    moverUno(clave, e.key === 'ArrowLeft' ? -1 : 1)
    // Al moverse, el nodo cambia de lugar: el foco vuelve a la misma pestaña.
    requestAnimationFrame(() => tiraRef.current?.querySelector<HTMLElement>(`[data-clave="${CSS.escape(clave)}"] [role="tab"]`)?.focus())
  }
  // Cerrar la pestaña que ves a pantalla completa te regresa a donde estabas (chat + panel), nunca a otra pestaña a
  // pantalla completa ni fuera de Arbrain (5 oct 2026).
  const enfoque = useLayoutStore(st => st.enfoquePanel) && modo === 'lateral'
  // El lugar lo decide el shell. Una ventana aparte conserva los nombres incluso estrecha o dividida.
  const soloIconos = modo === 'lateral' && !enfoque && !telefono
  const tamIcono = soloIconos ? 17 : 13
  const numeros = numerosDePestana(fijadas, dentro, soloIconos), homonimas = soloIconos ? numerosDePestana(fijadas, dentro, false) : numeros
  // Barra fundida (13 dic 2026): sin barra de título, la cabecera es de donde se arrastra la ventana (su hueco y la tira
  // vacía; pestañas y botones siguen siendo clics) y doble clic la maximiza, como en Chrome o Safari.
  const arrastraVentana = useLayoutStore(st => st.barraFundida) ? '' : undefined
  const cerrarPestana = (clave: string) => { if (enfoque && clave === actual) salirPantallaCompleta(); cerrar(clave) }

  // Una pestaña de una tira (la de la ventana o la de un grupo). `activaAqui`: la que se ve en esa tira.
  const pestanaDe = (clave: string, activaAqui: boolean, deTira: string[], alElegir: () => void) => {
    const anclada = ancladas.includes(clave)
    if (clave === TALLER) return <Pestana key={clave} clave={TALLER} activa={activaAqui} soloIconos={soloIconos} conBotones={conBotones} nombre={tr('Taller')} icono={<Hammer size={tamIcono} aria-hidden />}
      titulo={tr('Taller')} onElegir={() => { pedirSegmentoTaller('terminales'); alElegir() }} onCerrar={() => cerrarPestana(TALLER)}
      onArrastrar={arrastrar(TALLER, deTira)} onTeclas={teclasMenu(TALLER)} onMenu={menuDe(TALLER)} sugerencia={sugerenciaTaller} />
    const f = fijadas.find(x => x.id === clave)
    if (!f) return null
    return <Pestana key={clave} clave={clave} activa={activaAqui} soloIconos={soloIconos} conBotones={conBotones} numero={numeros.get(clave)} homonima={homonimas.get(clave)}
      nombre={nombrePestana(f)} icono={<IconoPestana input={f.input} size={tamIcono} />} titulo={titulo(f.input)} anclada={anclada}
      onElegir={alElegir} onCerrar={() => cerrarPestana(clave)}
      onArrastrar={arrastrar(clave, deTira)} onTeclas={e => { teclas(clave)(e); teclasMenu(clave)(e) }} onMenu={menuDe(clave)} sugerencia={sugerencia} />
  }
  // Dividida (8 oct 2026, 19:43): cada parte lleva su propia cabecera, igual a la de la ventana (misma altura: las de
  // arriba quedan alineadas), con las pestañas de su grupo, su «+» y sus acciones; los controles de la ventana van en
  // la de arriba a la derecha.
  const arribaDerecha: Ranura = celdas[1] && !ocultaDerecha ? 1 : 0
  const columna = modo === 'ventana' && columnaDerecha ? { oculta: ocultaDerecha, alternar: () => { alternarDerecha() } } : undefined
  const cabeceraDe = (r: Ranura) => {
    const delGrupo = miembros(estadoDiv, r, dentro)
    const visibleAqui = celdas[r]
    const fijadaAqui = fijadas.find(f => f.id === visibleAqui)
    return <header className={s.cabecera} data-solo-iconos={soloIconos || undefined} data-con-botones={conBotones || undefined} data-cabecera-grupo data-ranura={r} data-barra-panel={r === 0 || undefined} data-tauri-drag-region={arrastraVentana} onContextMenu={menuDeBarra}>
      {r === 0 && enfoque && <BotonVolver />}
      <nav className={s.pestanas} role="tablist" aria-label={tr('Pestañas de esta parte')} style={{ flex: '0 1 auto' }} data-tira data-tauri-drag-region={arrastraVentana}>
        {delGrupo.filter(c => c !== TALLER).map(c => pestanaDe(c, c === visibleAqui, delGrupo, () => activar(c)))}
      </nav>
      <MenuSecciones />
      {conBotones && fijadaAqui && <AccionesVista key={fijadaAqui.id} f={fijadaAqui} />}
      {delGrupo.includes(TALLER) && pestanaDe(TALLER, visibleAqui === TALLER, delGrupo, () => activar(TALLER))}
      {r === arribaDerecha && <ControlesPanel modo={modo} ventana={ventana} columna={columna} />}
    </header>
  }

  return (
    <div ref={contenidoRef} className={s.contenido}>
      {!dividido && <header data-barra-panel className={s.cabecera} data-solo-iconos={soloIconos || undefined} data-con-botones={conBotones || undefined} data-tauri-drag-region={arrastraVentana} onContextMenu={menuDeBarra}>
        {enfoque && <BotonVolver />}
        <nav ref={tiraRef} className={s.pestanas} role="tablist" aria-label={tr('Qué ver')} style={{ flex: '0 1 auto' }} data-tira data-tauri-drag-region={arrastraVentana}>
          {tira.map(clave => pestanaDe(clave, actual === clave, tira, () => activar(clave)))}
        </nav>
        <MenuSecciones />
        {conBotones && fijada && <AccionesVista key={fijada.id} f={fijada} />}
        {dentro.includes(TALLER) && pestanaDe(TALLER, actual === TALLER, tira, () => activar(TALLER))}
        <ControlesPanel modo={modo} ventana={ventana} />
      </header>}
      {secciones && <MenuSeccionesEn key={`${secciones.x}|${secciones.y}`} {...secciones} onCerrar={() => setSecciones(null)} />}
      {menu && <MenuPestana key={menu.clave} {...menu} activa={menu.clave === actual} ventana={ventana} fijada={fijadas.find(f => f.id === menu.clave)} onAbrirOtra={() => seccionesDesde(menu.clave)} anclada={ancladas.includes(menu.clave)} puede={puede} enVentana={enVentana}
        onAnclar={si => anclar(menu.clave, si)} onCerrarPestana={() => cerrarPestana(menu.clave)} onListo={() => setMenu(null)} />}
      <div className={s.cuerpoZona} data-zona-division>
        {dividido
          ? <Division celdas={celdas} foco={division.foco} cortes={division.cortes} vista={vistaDe} cabecera={cabeceraDe}
            onFoco={enfocarParte} derechaOculta={ocultaDerecha}
            onCortes={(cortes, persistir) => useDivisiones.getState().poner(ventana, { cortes }, persistir)} />
          : <>
            {actual === TALLER ? <TallerPanel />
              : fijada ? null
              : <PanelVacio conReabrir />}
            {vivas.map(f => <VistaFijada key={f.id} f={f} oculta={f.id !== fijada?.id} />)}
          </>}
      </div>
    </div>
  )
}

/**
 * Lo que enseña el fantasma que cruza monitores (VentanaFantasma.tsx, 5 oct 2026): la pestaña como se ve en la tira
 * y el cuerpo vivo de su vista. El Taller no se duplica (sus terminales viven en un solo lugar): su ícono basta.
 */
export function PestanaDelFantasma({ clave }: { clave: string }) {
  const f = usePanelFijadas(st => st.fijadas.find(x => x.id === clave))
  const [nombre, icono] = clave === TALLER ? [tr('Taller'), <Hammer key="i" size={13} aria-hidden />]
    : f ? [nombrePestana(f), <IconoPestana key="i" input={f.input} size={13} />] : [tr('Pestaña'), null]
  return <span className={`${s.pestana} ${s.pestanaDelFantasma}`} aria-hidden>{icono}<span>{nombre}</span></span>
}

export function CuerpoDelFantasma({ clave }: { clave: string }) {
  const f = usePanelFijadas(st => st.fijadas.find(x => x.id === clave))
  if (f) return <VistaFijada key={f.id} f={f} />
  return <div className={s.cuerpo}><div className={s.vacioPanel}><Hammer size={28} aria-hidden /></div></div>
}

/** La lista de apertura no cambia al reordenar. Con texto se numeran las del mismo nombre; con íconos, las del mismo ícono. */
function numerosDePestana(fijadas: Fijada[], dentro: string[], soloIconos: boolean) {
  const locales = new Set(dentro)
  const grupos = new Map<string, string[]>()
  for (const f of fijadas) {
    if (!locales.has(f.id)) continue
    const grupo = soloIconos ? iconoPropio(f.input)?.clave ?? f.input.vista : nombrePestana(f)
    const ids = grupos.get(grupo)
    if (ids) ids.push(f.id)
    else grupos.set(grupo, [f.id])
  }
  const numeros = new Map<string, number>()
  for (const ids of grupos.values()) if (ids.length > 1) ids.forEach((id, i) => numeros.set(id, i + 1))
  return numeros
}

/** Clic elige, arrastrar acomoda, clic derecho abre su menú y la rueda la cierra (salvo una fijada). La × va en la esquina. */
function Pestana({ clave, nombre, icono, titulo: t, activa, onElegir, onCerrar, onArrastrar, onTeclas, onMenu, sugerencia, anclada, soloIconos, conBotones, numero, homonima }: {
  clave: string; nombre: string; icono: React.ReactNode; titulo: string; activa: boolean; soloIconos: boolean; conBotones: boolean; numero?: number; homonima?: number
  onElegir: () => void; onCerrar: () => void; onMenu: (e: React.MouseEvent) => void
  onArrastrar: (e: React.PointerEvent<HTMLElement>) => void; onTeclas?: (e: React.KeyboardEvent<HTMLElement>) => void; sugerencia: (t: string) => string; anclada?: boolean
}) {
  const { ancla, quitar, gestos } = useRotulo<HTMLButtonElement>()
  const etiqueta = homonima ? `${nombre} · ${homonima}` : nombre
  // La rueda con mousedown + mouseup y no con `auxclick`: WebKit viejo no lo manda. preventDefault quita el desplazamiento automático de Windows.
  const rueda = useRef(false)
  // Con el mouse, la × es chiquita, va montada en la esquina y solo sale al pasar por la pestaña, también en la abierta: no ocupa lugar ni parada de tabulador (con teclado se cierra con Ctrl+Q). Con el dedo conserva su propia zona.
  const conX = !anclada, enEsquina = conX && !conBotones
  const rotulo = anclada ? tr('{nombre} (fijada)', { nombre: etiqueta }) : etiqueta
  return <span className={s.fijada} data-clave={clave} data-activa={activa || undefined} data-anclada={anclada || undefined} data-icono={soloIconos || undefined} data-con-x={(conX && conBotones) || undefined} data-esquina={enEsquina || undefined}
    onMouseDown={e => { rueda.current = e.button === 1; if (rueda.current) e.preventDefault() }} onMouseLeave={() => { rueda.current = false }}
    onMouseUp={e => { if (e.button === 1 && rueda.current && !anclada) onCerrar(); rueda.current = false }}>
    <button role="tab" aria-selected={activa} aria-label={rotulo} aria-description={sugerencia(t)}
      className={s.pestana} data-arrastrable=""
      {...gestos} onClick={onElegir} onPointerDown={e => { quitar(); onArrastrar(e) }}
      onKeyDown={e => { if (e.key === 'Escape') quitar(); onTeclas?.(e) }} onContextMenu={e => { quitar(); onMenu(e) }}>
      {icono}{soloIconos ? <>
        {/* La abierta dice su nombre junto al ícono; las demás, solo el ícono (22 dic 2026). */}
        <i className={s.nombreIcono}><span>{etiqueta}</span></i>
        {numero && !activa && <b className={s.numeroIcono} aria-hidden>{numero}</b>}
      </> : <span>{etiqueta}</span>}
    </button>
    {conX && <span className={s.accionesPestana}>
      <button className={s.soltar} tabIndex={enEsquina ? -1 : undefined} onClick={onCerrar} aria-label={tr('Cerrar {nombre}', { nombre: etiqueta })} title={enEsquina ? undefined : tr('Cerrar (vuelve desde «+»)')}><X size={enEsquina ? 9 : 11} strokeWidth={enEsquina ? 2.75 : 2} /></button>
    </span>}
    {ancla && <NombreFlotante ancla={ancla} nombre={rotulo} />}
  </span>
}

/** Mientras otra ventana arrastra una pestaña sobre esta tira, las vecinas le abren hueco donde caería (5 oct 2026). */
function useHuecoEnTira(tiraRef: React.RefObject<HTMLElement | null>) {
  const { clave, indice, ancho } = useHueco()
  useLayoutEffect(() => {
    const t = tiraRef.current
    if (!t) return
    const hijas = Array.from(t.children).filter((h): h is HTMLElement => h instanceof HTMLElement && h.dataset.clave != null)
    let ranura = t.querySelector<HTMLElement>(':scope > [data-ranura]')
    if (!clave) { t.removeAttribute('data-hueco'); ranura?.remove(); hijas.forEach(h => { h.style.transform = '' }); return }
    t.setAttribute('data-hueco', '')
    hijas.forEach((h, i) => { h.style.transform = i >= indice ? `translateX(${ancho + 2}px)` : '' })
    // La ranura (contorno con el ancho real de la pestaña que viene): donde estaba la de `indice`, o tras la última.
    // offsetLeft es la caja de layout: vale aunque las vecinas estén corridas.
    if (!ranura) { ranura = document.createElement('span'); ranura.setAttribute('data-ranura', ''); ranura.setAttribute('aria-hidden', 'true'); t.appendChild(ranura) }
    const previa = hijas[indice - 1], en = hijas[indice]
    ranura.style.width = `${ancho}px`
    ranura.style.left = `${en ? en.offsetLeft : previa ? previa.offsetLeft + previa.offsetWidth + 2 : 0}px`
  }, [clave, indice, ancho, tiraRef])
}

/** Clic derecho en una pestaña: guardarla, fijarla a la izquierda, llevarla a otra ventana o cerrarla; y abrir otra o reabrir la última. */
function MenuPestana({ clave, x, y, activa, ventana, fijada, anclada, puede, enVentana, onAbrirOtra, onAnclar, onCerrarPestana, onListo }: {
  clave: string; x: number; y: number; activa: boolean; ventana: string; fijada?: Fijada; anclada: boolean; puede: boolean; enVentana: Record<string, string>; onAbrirOtra: () => void
  onAnclar: (si: boolean) => void; onCerrarPestana: () => void; onListo: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const fuera = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) onListo() }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onListo() } }
    window.addEventListener('pointerdown', fuera, true); window.addEventListener('keydown', esc, true); window.addEventListener('blur', onListo)
    const antes = document.activeElement as HTMLElement | null
    ref.current?.querySelector<HTMLElement>('button')?.focus()
    return () => {
      // Con Esc el foco vuelve a la pestaña; si ya está en otro lado (se eligió algo), no se mueve.
      if (!document.activeElement || document.activeElement === document.body) antes?.focus()
      window.removeEventListener('pointerdown', fuera, true); window.removeEventListener('keydown', esc, true); window.removeEventListener('blur', onListo)
    }
  }, [])
  const [eligiendo, setEligiendo] = useState(false)
  const actualizar = usePanelFijadas(st => st.actualizar)
  const reabrir = useReabrir()
  const mac = useEsMac()
  const teclasBarra = mac || isDesktopRuntime()
  const otras = [PRINCIPAL, ...ventanasCon(enVentana)].filter(v => v !== ventana && v !== ventanaDe(enVentana, clave))
  const hacer = (f: () => void) => () => { onListo(); f() }
  const z = zoomUI(), ancho = 268
  const left = aFijo(Math.min(x, window.innerWidth - ancho * z - 8), z), top = aFijo(Math.min(y, window.innerHeight - 290 * z), z)
  return createPortal(<div ref={ref} className={s.menuPestana} style={{ left, top, width: ancho }} role="menu" aria-label={tr('Pestaña')} onKeyDown={flechasDeMenu} onContextMenu={e => e.preventDefault()}>
    {eligiendo && fijada ? <ElegirIcono input={fijada.input} onVolver={() => setEligiendo(false)} onElegir={icono => { onListo(); const { icono: _antes, ...resto } = fijada.input; actualizar(fijada.id, icono ? { ...resto, icono } : resto) }} /> : <>
    {fijada && <ItemGuardar f={fijada} onListo={onListo} />}
    {fijada && llevaIconoPropio(fijada.input) && <button role="menuitem" onClick={() => setEligiendo(true)} aria-haspopup="menu"><IconoPestana input={fijada.input} size={14} />{tr('Cambiar ícono')}</button>}
    {clave !== TALLER && <button role="menuitem" onClick={hacer(() => onAnclar(!anclada))}>{anclada ? <PinOff size={14} aria-hidden /> : <Pin size={14} aria-hidden />}{anclada ? tr('Desfijar pestaña') : tr('Fijar pestaña')}</button>}
    {puede && <button role="menuitem" onClick={hacer(() => void sacarAVentanaNueva(clave))}><AppWindow size={14} aria-hidden />{tr('Mover a una ventana nueva')}</button>}
    {otras.map(v => <button key={v} role="menuitem" onClick={hacer(() => llevarA(clave, v))}><AppWindow size={14} aria-hidden />{v === PRINCIPAL ? tr('Mover al panel principal') : tr('Mover a la ventana {n}', { n: v.replace(/^ventana-/, '') })}</button>)}
    {ventana !== PRINCIPAL && <button role="menuitem" onClick={hacer(() => devolverAlPanel(ventana))} title={textoConAtajos('⌘⌥B', mac)}><PanelRightClose size={14} aria-hidden />{tr('Devolver todas al panel principal')}</button>}
    <button role="menuitem" onClick={hacer(onCerrarPestana)}><X size={14} aria-hidden />{tr('Cerrar pestaña')}{activa && <kbd>Ctrl+Q</kbd>}</button>
    <hr />
    <button role="menuitem" onClick={hacer(onAbrirOtra)} aria-haspopup="menu"><Plus size={14} aria-hidden />{tr('Abrir otra pestaña')}{teclasBarra && <kbd>Ctrl+T</kbd>}</button>
    {reabrir && <button role="menuitem" data-reabrir onClick={hacer(() => { reabrirUltima() })}><RotateCcw size={14} aria-hidden /><span>{reabrir}</span>{teclasBarra && <kbd>{textoConAtajos('Ctrl+⇧+T', mac)}</kbd>}</button>}
    </>}
  </div>, document.body)
}

/** Los íconos a elegir, en el mismo menú. «Automático» vuelve al que se deduce del nombre. */
function ElegirIcono({ input, onElegir, onVolver }: { input: MostrarInput; onElegir: (icono: IconoPropio | null) => void; onVolver: () => void }) {
  const caja = useRef<HTMLDivElement>(null)
  useEffect(() => { (caja.current?.querySelector<HTMLElement>('[aria-checked=true]') ?? caja.current?.querySelector('button'))?.focus() }, [])
  const teclas = (e: React.KeyboardEvent) => {
    const paso = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' ? 7 : e.key === 'ArrowUp' ? -7 : 0
    const l = Array.from(caja.current?.querySelectorAll<HTMLElement>('[role=menuitemradio]') ?? []), i = l.indexOf(e.target as HTMLElement)
    if (!paso || i < 0) return
    e.preventDefault(); e.stopPropagation(); l[Math.max(0, Math.min(l.length - 1, i + paso))].focus()
  }
  return <>
    <button role="menuitem" onClick={onVolver}><ChevronLeft size={14} aria-hidden />{tr('Cambiar ícono')}</button>
    <div ref={caja} className={s.iconos} role="group" aria-label={tr('Íconos')} onKeyDown={teclas}>
      {(Object.keys(TEMAS) as IconoPropio[]).map(id => { const I = TEMAS[id].icono; return <button key={id} role="menuitemradio" aria-checked={input.icono === id} aria-label={tr(TEMAS[id].nombre)} title={tr(TEMAS[id].nombre)} onClick={() => onElegir(id)}><I size={16} aria-hidden /></button> })}
    </div>
    <button role="menuitem" onClick={() => onElegir(null)} aria-disabled={!esIconoPropio(input.icono) || undefined}><RotateCcw size={14} aria-hidden />{tr('Automático, según su nombre')}</button>
  </>
}

/** «Guardar» o «Quitar de Guardadas», en lo que se puede guardar. El menú espera a que el archivero conteste: si falla, dice por qué. */
function ItemGuardar({ f, onListo }: { f: Fijada; onListo: () => void }) {
  const { guardada, alternar, ocupado, error } = useGuardado(f)
  // La que se abrió desde Guardadas y se quitó se puede volver a guardar (4 oct 2026).
  if (!guardable(f) && !guardada && !f.id.startsWith('guardada-')) return null
  return <>
    <button role="menuitem" aria-disabled={ocupado || undefined} onClick={() => { void alternar().then(quedo => { if (quedo) onListo() }) }}>
      {guardada ? <BookmarkCheck size={14} aria-hidden /> : <Bookmark size={14} aria-hidden />}{guardada ? tr('Quitar de Guardadas') : tr('Guardar')}
    </button>
    {error && <p role="alert">{error}</p>}
  </>
}

/** Lo que Levy puede cambiar al pedir de nuevo una vista que sigue montada: el calendario lee su periodo solo al nacer. */
const firmaDe = (f: Fijada) => f.input.vista === 'calendario' ? `${f.input.fecha ?? ''}|${f.input.alcance ?? ''}` : ''

/**
 * Lo que vivía en la cabecera de la vista, ahora en la barra de pestañas (5 oct 2026, Daniel: «el nombre ya está en la
 * pestaña»): Guardar, solo en lo que generó el agente (`guardable`). La pantalla completa conserva su atajo (⌘.).
 * En el teléfono Guardar vive en el menú de mantener presionada la pestaña (FilaPestanas.tsx) y, desde el 22 dic 2026, en
 * escritorio en su clic derecho (ItemGuardar): este botón queda para la tableta.
 */
function AccionesVista({ f }: { f: Fijada }) {
  const { guardada, alternar, ocupado, error } = useGuardado(f)
  // Quitar el guardado no esconde el marcador: se queda para volver a guardar (4 oct 2026).
  const [conMarcador] = useState(() => guardable(f))
  return <>
    {(conMarcador || guardable(f)) && <GuardarVista guardada={guardada} ocupado={ocupado} onAlternar={() => void alternar()} />}
    {error && <p className={s.errorVentana} role="alert">{error}</p>}
  </>
}

/** Memo (6 oct 2026): la cabecera del panel se re-renderiza con cada lectura de sus fuentes; la vista (un calendario
 *  con FullCalendar, una pizarra) solo cuando cambia su fijada o si se oculta. */
export const VistaFijada = memo(function VistaFijada({ f, oculta = false }: { f: Fijada; oculta?: boolean }) {
  const nacimiento = useRef<Nacimiento | null>(null)
  nacimiento.current = siguienteNacimiento(nacimiento.current, f.en, firmaDe(f))
  const raiz = useRef<HTMLDivElement>(null)
  // Oculta no suena: un video o audio de la pestaña que se va se pausa (lo que no se ve no se oye).
  useEffect(() => { if (oculta) raiz.current?.querySelectorAll('video, audio').forEach(m => (m as HTMLMediaElement).pause()) }, [oculta])
  // Sin cabecera propia (5 oct 2026): el contenido empieza justo bajo las pestañas.
  return <div ref={raiz} className={s.cuerpo} data-vista role="tabpanel" data-fijada={f.id} style={oculta ? { display: 'none' } : undefined} aria-hidden={oculta || undefined} inert={oculta || undefined}>
    {f.input.enfoque && <p className={s.enfoque}>{f.input.enfoque}</p>}
    {/* Calendario y Lienzo son secciones vivas (2 oct 2026): se navegan dentro de la pestaña. */}
    {esSeccion(f) ? <CuerpoSeccion key={nacimiento.current.gen} f={f} /> : <div className={s.fijadaCuerpo}>{f.input.vista === 'documento' ? <><EscucharDocumento f={f} /><Cuerpo key={f.id + f.en} input={f.input} grande /></> : <ZoomDoc clave={`vista:${f.input.vista}`}><Cuerpo key={f.id + f.en} input={f.input} grande /></ZoomDoc>}</div>}
  </div>
})

/** Sin pestañas: las secciones en grande y, en escritorio, la última que cerraste. */
function PanelVacio({ conReabrir }: { conReabrir?: boolean }) {
  return <div className={s.cuerpo} role="tabpanel">
    <div className={s.vacioPanel}>
      <h2>{tr('El panel está vacío')}</h2>
      <p>{tr('Abre lo que quieras tener a la vista mientras conversas. También puedes pedírselo a Levy.')}</p>
      <OpcionesPanel grande conReabrir={conReabrir} />
    </div>
  </div>
}

// ── La pestaña Tareas se retiró el 3 dic 2026 (Daniel: «esta seccion de tareas no deberia estar porque añade variedad y las tareas
// ya las manejo en la vista del dia»): las tareas y «Esperan tu toque» viven en el Día del Calendario (DiaVivo). ──
function Cargando({ error }: { error?: string }) {
  return <div className={s.cargando} aria-busy={!error}>
    {error ? <><b>{sinRespuestaDelServidor().replace(/\.$/, '')}</b><span>{error}</span></> : <><span className={s.brillo} /><span className={s.brillo} /><span className={s.brillo} /></>}
  </div>
}

function Pie({ leidoEn, error, data }: { leidoEn?: number; error?: string; data?: Trabajos }) {
  // Edición cliente (29 oct 2026): no hay motor ni Studio; la fuente es su propia Arbrain.
  const cliente = esEdicionCliente()
  const respaldo = !cliente && data && data.fuente && data.fuente !== 'motor'
  // 20 dic 2026: el «En vivo · motor de Arbrain · leído ahora» en verde se fue de la portada. El pie solo aparece cuando
  // hay algo que decir: sin conexión, o la lectura viene de una fuente de respaldo.
  if (!error && !respaldo) return null
  return <footer className={s.pie} role="status">
    <span className={s.vivo} data-error={error ? '' : undefined} data-respaldo={respaldo || undefined} aria-hidden />
    <span>{error ? (cliente ? tr('Sin conexión con tu Arbrain') : tr('Sin conexión con el Studio')) : leidoEn ? tr('En vivo · {fuente} · leído {hace}', { fuente: data ? fuenteEnPalabras(data, cliente) : cliente ? tr('tu Arbrain') : 'Studio', hace: hace(leidoEn) }) : tr('Leyendo…')}</span>
  </footer>
}

// ── Un agente o terminal abierto: su ficha humana (FichaAgente.tsx); la terminal, a voluntad dentro de ella ──

// ── Detalle de una tarea interna de Levy: vive en InternaDetalle.tsx (2 oct 2026) ──

// ── Taller: para quien construye ──
// Registro (5 oct 2026, retiro de /ops): el rastro de turnos, errores y rutinas de `ops_events`.
// El segmento a la vista vive en taller-segmento.ts: `mostrar servidores` y /servidores lo cambian desde fuera.

/** Pone un segmento del Taller (aterrizaje `?panel=taller&taller=registro`, la ruta /servidores). */
export const recordarSegmentoTaller = pedirSegmentoTaller

function enlaceDeFicha(panel: HTMLElement, id: number | string) {
  return panel.querySelector<HTMLButtonElement>(`button[data-ficha-pariente="${CSS.escape(String(id))}"]`)
}

function GitTaller() {
  const ahora = useAhora()
  return <div className={w.vista}><GrafoGit ahora={ahora} /></div>
}

export function TallerPanel() {
  const cuerpo = useRef<HTMLDivElement>(null)
  const { segmento, seleccion, cargar: cargarSegmento, elegir: elegirSegmento } = useSegmentoTaller()
  useEffect(() => { cargarSegmento() }, [cargarSegmento])
  const [detalle, setDetalle] = useState<number | null>(null)
  const [interna, setInterna] = useState<string | null>(null)

  // Solo movemos el foco al navegar aquí. Un pedido externo nunca quita el foco al chat.
  const enfocar = useRef(false)
  const elegir = (v: SegmentoTaller) => { enfocar.current = true; elegirSegmento(v) }
  const ejemplo = useDemoTablero()
  const demo = !!ejemplo
  const lectura = useTrabajosVigentes(demo ? null : urlPanel(false), 4000)
  const data = ejemplo ?? lectura.data
  const enDetalle = detalle != null || interna != null
  // Tu primer día (5 nov 2026, encendido en la edición del alumno, ARBRAIN_PRIMER_DIA=0 lo apaga): al frente mientras la ruta responda activa y no esté oculto.
  const primerDia = usePrimerDia(!demo).data
  const conPrimerDia = !demo && !!(primerDia?.activo && !primerDia.oculto)
  const vista = segmento === 'primer-dia' && !conPrimerDia ? 'terminales' : segmento
  const historial = vista === 'historia' || vista === 'historial'
  // null = ventana sin chat. En /chat, '' es una conversación todavía sin id.
  const hilo = useConversacionActiva('')
  const [alcance, setAlcance] = useState<number | null>(null)
  const todos = alcance === seleccion
  const local = !demo && hilo !== null && !todos
  const lista = local && data ? trabajosDelHilo(data, hilo) : data
  const global = cuentasTaller(lectura.error ? undefined : data)
  const n = local ? cuentasTaller(lectura.error ? undefined : lista) : global
  const verTodos = () => {
    if (vista !== 'terminales') elegir('terminales')
    setAlcance(useSegmentoTaller.getState().seleccion)
  }
  const filaDeOrigen = useRef<number | string | null>(null)
  // Navegación por el equipo (21 dic 2026): abrir un hijo o un juez apila la ficha actual; «Volver» regresa al padre, a su
  // misma posición y con el foco en el hijo del que se vino. Reabrir una ficha que ya está en la pila la recorta ahí: no hay
  // bucles por referencias cruzadas. Al salir a la lista la pila se vacía.
  const pilaFichas = useRef<number[]>([])
  const fichaDeInterna = useRef<number | null>(null)
  const [regresoFicha, setRegresoFicha] = useState<number | string | null>(null)
  // Es el Taller el que se desplaza. Guardar la posición del enlace dentro
  // de este panel conserva la lectura aunque el rastro vuelva plegado.
  const posiciones = useRef(new Map<number, { y: number; revision: boolean }>())
  const recordarEnlace = (id: number | string, revision: boolean) => {
    const panel = cuerpo.current
    if (!panel || detalle == null) return
    const enlace = enlaceDeFicha(panel, id)
    if (enlace) posiciones.current.set(detalle, { y: enlace.offsetTop - panel.scrollTop, revision })
  }
  const abrirFicha = (id: number, revision: boolean) => {
    recordarEnlace(id, revision)
    pilaFichas.current = pilaAlAbrir(pilaFichas.current, detalle, id)
    setRegresoFicha(null); setDetalle(id)
  }
  const volverFicha = () => {
    const anterior = pilaFichas.current.pop()
    setRegresoFicha(anterior != null ? detalle : null)
    setDetalle(anterior ?? null)
  }
  const abrirInternaDesdeFicha = (id: string, revision: boolean) => {
    recordarEnlace(id, revision)
    fichaDeInterna.current = detalle; setDetalle(null); setInterna(id)
  }
  const volverDeInterna = () => {
    const ficha = fichaDeInterna.current
    fichaDeInterna.current = null
    setInterna(null)
    if (ficha != null) { setRegresoFicha(interna); setDetalle(ficha) }
  }
  useLayoutEffect(() => {
    if (detalle == null && interna == null) {
      pilaFichas.current = []; fichaDeInterna.current = null
      posiciones.current.clear()
      setRegresoFicha(null)
    }
  }, [detalle, interna])
  // También al volver a pedir Agentes desde una pregunta en la cabecera.
  useLayoutEffect(() => {
    filaDeOrigen.current = null
    setDetalle(null); setInterna(null)
    if (cuerpo.current) cuerpo.current.scrollTop = 0
    if (enfocar.current) {
      enfocar.current = false
      const selector = vista === 'operaciones' ? 'nav button' : vista === 'terminales' ? '[data-operaciones]' : '[data-volver-agentes]'
      cuerpo.current?.querySelector<HTMLButtonElement>(selector)?.focus({ preventScroll: true })
    }
  }, [vista, seleccion, hilo, todos])
  useLayoutEffect(() => { setAlcance(null) }, [hilo])

  // La lista se desmonta al abrir la ficha. Guardar el id, no el nodo, incluso
  // al visitar después a un hijo. Un cambio externo de vista cancela el regreso.
  useLayoutEffect(() => {
    const panel = cuerpo.current
    if (!panel) return
    if (detalle != null || interna != null) {
      filaDeOrigen.current ??= detalle ?? interna
      const enlace = detalle != null && regresoFicha != null ? enlaceDeFicha(panel, regresoFicha) : null
      const y = detalle != null ? posiciones.current.get(detalle)?.y : undefined
      const destino = enlace ?? panel.querySelector<HTMLButtonElement>('[data-ficha-volver]')
      destino?.focus({ preventScroll: true })
      panel.scrollTop = enlace && y != null ? enlace.offsetTop - y : 0
      return
    }
    const id = filaDeOrigen.current
    filaDeOrigen.current = null
    if (id == null || (document.activeElement !== document.body && !panel.contains(document.activeElement))) return
    const fila = Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-abrir-ficha]')).find(b => b.dataset.abrirFicha === String(id))
    const volver = fila ?? panel.querySelector<HTMLButtonElement>('[data-operaciones], [data-volver-agentes]')
    volver?.focus()
  }, [detalle, interna, regresoFicha])

  return <RegresoTaller.Provider value={filaDeOrigen.current}><div ref={cuerpo} data-cuerpo-taller className={`${s.cuerpo} ${w.taller}`} role="tabpanel" aria-label={tr('Taller')}
    onKeyDown={e => {
      if (e.key !== 'Escape' || e.defaultPrevented || enDetalle || vista === 'terminales') return
      // El lector de Memoria, los menús y las terminales tienen su propio Escape.
      if (vista !== 'operaciones' && !(e.target as HTMLElement).closest('[data-volver-agentes], [data-operaciones]')) return
      e.preventDefault()
      e.stopPropagation()
      elegir('terminales')
    }}>
    <CabeceraTaller vista={vista} elegir={elegir} demo={demo} n={vista === 'terminales' ? n : global} enDetalle={enDetalle}
      alVerTodos={verTodos} alcance={!demo && hilo !== null ? { todos, alternar: () => todos ? setAlcance(null) : verTodos() } : undefined} />
    {demo && vista !== 'terminales' && !historial && vista !== 'operaciones'
      ? <p className={w.nota}>{tr('Vista no disponible en la demostración.')}</p>
      : detalle != null ? <FichaAgente key={detalle} id={detalle} onVolver={volverFicha} onAbrir={abrirFicha} onAbrirInterna={abrirInternaDesdeFicha}
          revisionInicial={regresoFicha != null && posiciones.current.get(detalle)?.revision} anterior={pilaFichas.current.length > 0} />
      : interna != null ? <DetalleInterna id={interna} onVolver={volverDeInterna} />
      : vista === 'primer-dia' && conPrimerDia ? <PrimerDia onRutinas={() => elegir('rutinas')} />
      : vista === 'operaciones' ? <OperacionesTaller elegir={elegir} demo={demo} conPrimerDia={conPrimerDia} />
      : vista === 'git' ? <GitTaller />
      : vista === 'memoria' ? <MemoriaTaller />
      // Las entregas conservan el reparto y sus enlaces incluso sin terminales abiertas.
      : historial ? <div className={w.vista}>
          <h3 className={w.titular}>{tr('Historial')}</h3>
          {data ? <TableroAgentes data={data} historial demo={demo} onAbrir={setDetalle} onAbrirInterna={setInterna} /> : <Cargando error={lectura.error} />}
          {!demo && !esEdicionCliente() && <HistoriaTaller />}
        </div>
      // Rutinas, la vista viva (10 oct 2026): una sola vista con «cómo van» y «qué rinde» juntas; lo programado del Studio, al fondo.
      // Edición cliente (T8, 29 oct 2026): las rutinas de SU daemon, con crear, pausar y borrar (features/rutinas/RutinasCliente.tsx).
      : vista === 'rutinas' && esEdicionCliente() ? <RutinasCliente />
      : vista === 'rutinas' ? <div className={w.rutinas}><VistaRutinasViva fondo={data && <div className={w.vista}><ProgramadosStudio lista={data.servicios} /><p className={w.nota}><button className={w.enlace} onClick={() => elegir('registro')}>{tr('Registro de turnos y errores')}</button></p></div>} /></div>
      // Edición cliente (T16, 29 oct 2026): SU computadora (memoria, disco, reposo, cerrar apps), no el Studio de Daniel.
      : vista === 'maquina' && esEdicionCliente() ? <ComputadoraCliente />
      : vista === 'maquina' ? <MaquinaTaller data={data} onRegistro={() => elegir('registro')} />
      : vista === 'registro' ? <Registro />
      : !lista ? <Cargando error={lectura.error} />
      : <AgentesTaller key={seleccion} data={lista} local={local} n={n} demo={demo} onAbrir={setDetalle} onAbrirInterna={setInterna} />}
    {!demo && (vista === 'terminales' || (vista === 'maquina' && !esEdicionCliente())) && detalle == null && <Pie leidoEn={lectura.leidoEn} error={lectura.error} data={data} />}
  </div></RegresoTaller.Provider>
}
