'use client'
/**
 * Las secciones como pestañas del panel (2 oct 2026, pedido de Daniel: «unificar sfmap acá, así
 * como sfcal… esto debe ser agent-first»). Él no usa la barra de íconos: habla con Levy y Levy le
 * abre lo que hace falta. Aquí vive lo que lo hace posible a mano también:
 *
 *  · IconoVista   el ícono de la vista, en pestaña y ventana: el mismo de la barra izquierda (3 oct 2026, sin
 *                 submarcas: Calendario y Lienzo ya no llevan el logo de sfcal y sfmap).
 *  · MenuSecciones el «+» de la fila del teléfono (y de una tableta): la entrada manual para abrir cualquier pestaña
 *                 (el Taller incluido). En escritorio es el mismo menú sin botón (MenuSeccionesEn, 22 dic 2026): clic derecho
 *                 en lo vacío de la barra, «Abrir otra pestaña» de una pestaña o Ctrl+T. Trae las vistas y, debajo, «Guardadas» (el archivero, 3 oct 2026). Tareas salió el 3 dic 2026:
 *                 las tareas y «Esperan tu toque» viven en el Día del Calendario (`abrirDia`).
 *  · CuerpoSeccion lo que pinta la pestaña de Calendario o de Lienzo: la vista viva, no la del chat. El Calendario
 *                 es el MISMO editor de la sección (4 oct 2026, «el panel es la experiencia completa»).
 *  · Expandir     vive en la cabecera de la vista (AbrirCompleto, Cabina.tsx): lleva a la sección de la barra izquierda
 *                 en la misma fecha, página o zona. Sacarla a su propia ventana sigue con ⌘⌥B o arrastrando la pestaña.
 */
import { esEdicionCliente } from '@/lib/edicion'
import { useAccesosCasa } from '@/shared/components/AccesosCasa'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as TeclaReact, type PointerEvent as PunteroReact, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, Bookmark, GripVertical, Hammer, Plus, RotateCcw, Shapes, SlidersHorizontal, X } from 'lucide-react'
import { ICONO } from '../Cabina'
import { hoyCivil, NOMBRE, type Alcance, type MostrarInput, type Vista } from '../model'
import { useTituloConversacion } from '../conversaciones'
import { reabrir, sacarDelArchivero, useArchivero, type Entrada } from './archivero'
import { releer, useFuente } from '../datos'
import { useAccionesLienzos } from '@/features/canvas/state/acciones-lienzos'
import type { Carpeta, PaginaResumen as NubeResumen } from '@/features/canvas/state/nube'
import { THEMES } from '@/features/canvas/theme/tokens'
import { ArbolLienzos } from '@/features/canvas/ui/lienzos/ArbolLienzos'
import { useTheme } from '@/shared/contexts/theme-context'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { EVENTO_IR_CALENDARIO } from '@/features/planning/eventos'
import { pedirEnfocarDecisiones } from '@/features/decisiones/FranjaDecisiones'
import type { CalendarMode } from '@/features/planning/types'
import { useAskLevy } from '@/shared/hooks/useAskLevy'
import { esHoy, fechaViva, usePanelFijadas, ventanaPropia, type Fijada } from './fijadas'
import { PRINCIPAL } from './pestanas-fuera'
import { pedirSegmentoTaller } from './taller-segmento'
import { reabrirUltima } from './atajos-panel'
import { NombreFlotante, useRotulo } from './Rotulo'
import { iconoPropio } from './iconos-pestana'
import { nombrePestana } from './nombre-pestana'
import { mostrarPanel } from './ventanas'
import { moverVisible, visibles } from './menu-orden'
import { arrastrarFila } from './arrastre-lista'
import { usePanelAjustes } from './panel-ajustes'
import { useAjustes } from '@/shared/stores/ajustes-store'
import { bajoElAncla, zoomUI } from '@/shared/lib/zoom-ui'
import p from './secciones.module.css'
import { zonaDueno } from '@/shared/lib/zona-dueno'
import { OcultoPorDirecto } from '@/features/modo-directo/ModoDirecto'
import { useDirecto } from '@/shared/stores/modo-directo-store'
import { localeIntl, tr, trMarca } from '@/shared/i18n'
import { textoConAtajos, useEsMac } from '@/shared/navigation/teclas-plataforma'
import { isDesktopRuntime } from '@/lib/local-first/runtime'

// El calendario (FullCalendar) y la pizarra (motor del lienzo) solo cargan al abrir su pestaña (6 oct 2026): este
// archivo lo importa el layout de toda la app y los arrastraba a cada ruta aunque nadie abriera esas pestañas.
const PlanningCalendar = dynamic(() => import('@/features/planning/PlanningCalendar').then(m => m.PlanningCalendar), { ssr: false })
const VistaPerro = dynamic(() => import('@/features/perro/VistaPerro').then(m => m.VistaPerro), { ssr: false })
const PizarraEmbebida = dynamic(() => import('../vistas/PizarraEmbebida').then(m => m.PizarraEmbebida), { ssr: false })
// El globo (MapLibre, WebGL) solo carga al abrir su pestaña (2 dic 2026).
const VistaMundo = dynamic(() => import('@/features/mundo/VistaMundo').then(m => m.VistaMundo), { ssr: false })

/** Ancho del menú «+» en px CSS (el mismo de `.menu` en secciones.module.css). */
const ANCHO_MENU = 340

export function IconoVista({ vista, size = 14 }: { vista: Vista; size?: number }) {
  // Segunda capa (27 oct 2026): si una vista desconocida se cuela, la pestaña lleva un ícono genérico y la app sigue en pie.
  const Icono = ICONO[vista] ?? Shapes
  return <Icono size={size} aria-hidden />
}

/** El de una pestaña concreta: un lienzo o un documento lleva el suyo; lo demás, el de su vista. */
export function IconoPestana({ input, size = 14 }: { input: MostrarInput; size?: number }) {
  const propio = iconoPropio(input)
  return propio ? <propio.icono size={size} aria-hidden /> : <IconoVista vista={input.vista} size={size} />
}

/** Lo que el «+» ofrece, en el orden en que Daniel las usa (Calendario arriba, 5 oct 2026). El Taller también: ninguna pestaña es obligatoria (3 oct 2026).
 *  Tareas salió el 3 dic 2026 (Daniel: «esta seccion de tareas no deberia estar porque añade variedad y las tareas ya las manejo en la vista del dia»). */
type Opcion = { vista: Vista; nota: string } | { casa: 'taller'; nota: string }
// Las notas van marcadas para el catálogo (13 nov 2026): se pintan con `tr(nota)`.
const OPCIONES: Opcion[] = [
  { vista: 'calendario', nota: trMarca('Objetivo, tareas y agenda del día, la semana o el mes') },
  // Cohorte (1 nov 2026, de cero): el tablero del director técnico, quién te necesita esta semana y para qué.
  { vista: 'cohorte', nota: trMarca('Quién te necesita esta semana y para qué, con la ficha de cada fundador') },
  { vista: 'lienzo', nota: trMarca('Tus mapas y pizarras') },
  { vista: 'negocio', nota: trMarca('Avatar, oferta, embudo y sistema') },
  // Estrategia (8 nov 2026): la investigación de mercado con el lenguaje de Contenido; El pulso la abre desde su tarjeta.
  { vista: 'estrategia', nota: trMarca('Quién te compra, contra quién te comparan y hacia dónde va') },
  // Business Intelligence (7 nov 2026): se le pregunta en español; la alarma de Beer y el cuello siempre a la vista.
  { vista: 'bi', nota: trMarca('Pregúntale a tu negocio: gráficas vivas, la alarma y el cuello') },
  // Masterclass sale del «+» (11 oct 2026): vive en Guardadas, abajo; Levy la abre con `mostrar {vista:'masterclass'}`.
  { vista: 'reporte', nota: trMarca('Avisos y reportes de los crons') },
  { vista: 'centro', nota: trMarca('Abre Finanzas · Lo que entra') },
  { vista: 'equipo', nota: trMarca('Organigrama: qué le llega a cada quien y su último movimiento') },
  { vista: 'salud', nota: trMarca('Tu cuerpo hoy desde el reloj, contra tu propio normal') },
  { vista: 'contenido', nota: trMarca('Videos del mes contra la meta') },
  // Edición del alumno (26 nov 2026): sus finanzas, no las de la instalación original (features/finanzas-alumno).
  { vista: 'finanzas', nota: esEdicionCliente() ? trMarca('Lo que entró, lo que salió y tu espacio, mes a mes. Sube tus estados de cuenta') : trMarca('Lo que entra (Polar), lo registrado y runway') },
  // La historia de tu cerebro (27 oct 2026) salió del «+» el 28 oct: vive en Taller › Historia.
  // Explorador de archivos (8 oct 2026, Daniel: «principalmente por control»). Visible por defecto; quien no lo quiera lo apaga en Ajustes › Panel.
  { vista: 'explorador', nota: trMarca('El árbol del repo: abre cualquier archivo en solo lectura') },
  // Extensiones (21 nov 2026): la tienda del catálogo curado (skills, tareas y paneles) y el panel de cada una instalada.
  { vista: 'extensiones', nota: trMarca('Skills, tareas y paneles del catálogo para tu cerebro') },
  // El «+» queda solo con negocio y vida (5 oct 2026, Daniel 18:11): Rutinas, Memoria y Servidores viven en el Taller.
  // Casa salió de aquí el 27 oct 2026 (Daniel: «porque esta este de casa arriba… todo bien organizado»): su único hogar en el
  // «+» es «Entorno físico», al pie, junto con Perro.
  { casa: 'taller', nota: trMarca('Tu cerebro por dentro: agentes, historia, rutinas, memoria y máquina') },
  // Mundo (2 dic 2026): el planeta real y sus fronteras en el tiempo.
  { vista: 'mundo', nota: trMarca('El planeta real: relieve, ríos y fronteras en el tiempo') },
  // Marcador (2 dic 2026, etapa 2 del modelo del mundo): las 14 preguntas de la fase 1, el Brier al resolverse y el sello.
  { vista: 'marcador', nota: trMarca('Mercado, IA y simulación contra la realidad: quién predice mejor el mundo') },
]
const idOpcion = (o: Opcion) => 'casa' in o ? o.casa : o.vista
// Las ids del «+» son las de SECCIONES_MENU (menu-orden.ts); un test vigila que no se separen de las del servidor.
const OPCION_DE = new Map<string, Opcion>(OPCIONES.map(o => [idOpcion(o), o]))

/** Nombre, ícono y nota de una sección del «+», para el menú y para Ajustes › Panel (6 oct 2026). En español (son llaves
 *  del catálogo): quien los pinta los pasa por `tr()`. */
export const nombreSeccion = (id: string) => { const o = OPCION_DE.get(id); return !o ? id : 'casa' in o ? trMarca('Taller') : NOMBRE[o.vista] }
export const notaSeccion = (id: string) => OPCION_DE.get(id)?.nota ?? ''
export function IconoSeccion({ id, size = 16 }: { id: string; size?: number }) {
  const o = OPCION_DE.get(id)
  if (!o) return null
  return 'casa' in o ? <Hammer size={size - 1} aria-hidden /> : <IconoVista vista={o.vista} size={size} />
}

const ALCANCES_CAL: { id: Alcance; nombre: string }[] = [{ id: 'dia', nombre: trMarca('Día') }, { id: 'semana', nombre: trMarca('Semana') }, { id: 'mes', nombre: trMarca('Mes') }]

type PaginaResumen = NubeResumen

/** Abre (o trae al frente) una sección como pestaña del panel: queda en la barra, al final (3 oct 2026). */
export function abrirSeccion(input: MostrarInput) {
  const id = usePanelFijadas.getState().fijar(`mano-${input.vista}-${Date.now().toString(36)}`, input)
  aEstaVentana(id)
  mostrarPanel(id)
  return id
}

/** El Taller de vuelta a la barra. */
export function abrirCasa(clave: 'taller') {
  usePanelFijadas.getState().abrirCasa(clave)
  aEstaVentana(clave)
  mostrarPanel(clave)
}

/**
 * El Día de hoy en el Calendario (3 dic 2026): adonde va todo lo que antes abría la pestaña Tareas (`?panel=tareas`, /board,
 * «N pregunta», el tour, los lienzos). Las tareas de hoy y «Esperan tu toque» viven ahí. Con `decisiones`, además abre la
 * tarjeta HOY en esa sección (el mismo pedido que el aviso «N te esperan»).
 */
export function abrirDia({ decisiones = false }: { decisiones?: boolean } = {}) {
  if (decisiones) pedirEnfocarDecisiones()
  return abrirSeccion({ vista: 'calendario', alcance: 'dia' })
}

/** Lo que se abre desde el «+» de una ventana aparte se queda en ESA ventana (5 oct 2026). */
function aEstaVentana(clave: string) {
  const v = ventanaPropia()
  if (v !== PRINCIPAL) usePanelFijadas.getState().moverAVentana(clave, v)
}

/** `clase`: el botón con otro vestido (en la cabecera del teléfono, el de sus vecinos). */
export function MenuSecciones({ clase }: { clase?: string } = {}) {
  const [abierto, setAbierto] = useState(false)
  const boton = useRef<HTMLButtonElement>(null)
  const { ancla, quitar, gestos } = useRotulo<HTMLButtonElement>()
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const cerrar = () => setAbierto(false)
  useEffect(() => {
    if (!abierto) return
    const r = boton.current?.getBoundingClientRect()
    // Nace del borde izquierdo del «+» hacia la derecha, para no tapar el chat, y se recorre hacia adentro si no cabe (22 dic 2026).
    // Medido en px de pantalla y convertido con el zoom de la UI: sin eso, a ⌘+ el menú salía por la derecha (3 oct 2026).
    const z = zoomUI(), ancho = Math.min(ANCHO_MENU * z, window.innerWidth - 16)
    if (r) setPos(bajoElAncla({ right: r.left + ancho, bottom: r.bottom }, ancho, { ancho: window.innerWidth }, { z }))
  }, [abierto])
  return <>
    <button ref={boton} className={clase ?? p.mas} {...gestos} onClick={() => { quitar(); if (abierto) cerrar(); else setAbierto(true) }} aria-haspopup="menu" aria-expanded={abierto}
      aria-label={tr('Abrir una pestaña en el panel')}><Plus size={17} /></button>
    {ancla && !abierto && <NombreFlotante ancla={ancla} nombre={tr('Abrir otra pestaña')} />}
    {abierto && pos && <CapaSecciones pos={pos} boton={boton} onCerrar={cerrar} />}
  </>
}

/**
 * El mismo menú en un punto de la pantalla, sin botón (22 dic 2026, Daniel: «si quitamos el botón de el más… clic derecho en la
 * barra»). `conTeclado`: se abrió desde el teclado, así que el foco entra al menú y al cerrarlo vuelve a donde estaba.
 */
export function MenuSeccionesEn({ x, y, conTeclado, onCerrar }: { x: number; y: number; conTeclado?: boolean; onCerrar: () => void }) {
  const z = zoomUI(), ancho = Math.min(ANCHO_MENU * z, window.innerWidth - 16)
  // Nace del cursor hacia la derecha y se recorre hacia adentro si no cabe; abajo cuenta su alto máximo (`.menu`), para la
  // barra de una parte inferior del panel dividido.
  const alto = Math.min(window.innerHeight * 0.7, 560) * z
  const pos = bajoElAncla({ right: x + ancho, bottom: Math.max(8, Math.min(y, window.innerHeight - alto - 12)) }, ancho, { ancho: window.innerWidth }, { separacion: 4, z })
  return <CapaSecciones pos={pos} conTeclado={conTeclado} conReabrir onCerrar={onCerrar} />
}

/** ↑ ↓ entre las opciones de un menú (`role=menuitem`), dando la vuelta. Las manijas y los campos conservan sus flechas. */
export function flechasDeMenu(e: TeclaReact<HTMLElement>) {
  if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || (e.target as Element).getAttribute('role') !== 'menuitem') return
  const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)'))
  const i = items.indexOf(e.target as HTMLElement)
  if (i < 0) return
  e.preventDefault(); e.stopPropagation()
  items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus()
}

function CapaSecciones({ pos, boton, conTeclado, conReabrir, onCerrar }: {
  pos: { top: number; left: number }; boton?: RefObject<HTMLButtonElement | null>; conTeclado?: boolean; conReabrir?: boolean; onCerrar: () => void
}) {
  const menu = useRef<HTMLDivElement>(null)
  const cerrarRef = useRef(onCerrar)
  cerrarRef.current = onCerrar
  useEffect(() => {
    if (!conTeclado) return
    const antes = document.activeElement as HTMLElement | null
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    return () => { if (!document.activeElement || document.activeElement === document.body) antes?.focus() }
  }, [conTeclado])
  useEffect(() => {
    const cerrar = () => cerrarRef.current()
    // El ⋯ de un lienzo vive en un portal fuera del menú: tocarlo no es tocar fuera (`data-capa-hija`, 7 nov 2026).
    const fuera = (e: PointerEvent) => { if (!menu.current?.contains(e.target as Node) && !boton?.current?.contains(e.target as Node) && !(e.target as Element | null)?.closest?.('[data-capa-hija]')) cerrar() }
    // Escape durante un arrastre cancela solo el arrastre (arrastre-lista.ts), no cierra el menú. Tampoco el de un campo o menú
    // con su propio Esc (`data-capa-hija`: «Nuevo lienzo», renombrar, el ⋯ de un lienzo; 7 nov 2026): cierra solo lo suyo.
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[data-arrastrando]') && !(e.target as Element | null)?.closest?.('[data-capa-hija]') && !document.querySelector('[role="menu"][data-capa-hija]')) { e.preventDefault(); e.stopPropagation(); cerrar() } }
    window.addEventListener('pointerdown', fuera, true); window.addEventListener('keydown', esc, true)
    return () => { window.removeEventListener('pointerdown', fuera, true); window.removeEventListener('keydown', esc, true) }
  }, [boton])
  return createPortal(<div ref={menu} className={p.menu} style={{ top: pos.top, left: pos.left }} role="menu" aria-label={tr('Abrir en el panel')} onKeyDown={flechasDeMenu}
    onContextMenu={e => { e.preventDefault(); e.stopPropagation() }}>
    <OpcionesPanel onElegido={onCerrar} conReabrir={conReabrir} />
  </div>, document.body)
}

/** «Reabrir «Plan.pdf»»: la última que cerraste en esta ventana. Sin ninguna, no se pinta. */
export function useReabrir() {
  const c = usePanelFijadas(st => st.cerradas.at(-1))
  return c ? tr('Reabrir «{nombre}»', { nombre: c.fijada ? nombrePestana(c.fijada) : tr('Taller') }) : null
}
function FilaReabrir({ onElegido }: { onElegido: () => void }) {
  const texto = useReabrir()
  const mac = useEsMac()
  if (!texto) return null
  return <div className={p.menuFilaCaja}><button role="menuitem" className={p.menuFila} data-reabrir onClick={() => { reabrirUltima(); onElegido() }}>
    <span className={p.menuIcono}><RotateCcw size={15} aria-hidden /></span>
    <span className={p.menuTexto}><b>{texto}</b><small>{tr('La última pestaña que cerraste')}{(mac || isDesktopRuntime()) && textoConAtajos(' · Ctrl+⇧+T', mac)}</small></span>
  </button></div>
}

/** Lo que ofrece el «+» (y, en grande, el panel vacío): las vistas y, debajo, lo guardado. */
export function OpcionesPanel({ grande, onElegido, conReabrir }: { grande?: boolean; onElegido?: () => void; conReabrir?: boolean }) {
  const [paso, setPaso] = useState<'secciones' | 'lienzos'>('secciones')
  const fijadas = usePanelFijadas(st => st.fijadas)
  const taller = usePanelFijadas(st => st.taller)
  const listo = () => { setPaso('secciones'); onElegido?.() }
  const abierta = (o: Opcion) => 'casa' in o ? taller : fijadas.some(f => f.input.vista === o.vista)
  const elegir = (o: Opcion, alcance?: Alcance) => {
    if ('casa' in o) { pedirSegmentoTaller('terminales'); abrirCasa(o.casa); listo(); return }
    if (o.vista === 'lienzo') { setPaso('lienzos'); return }
    abrirSeccion(alcance ? { vista: o.vista, alcance } : { vista: o.vista }); listo()
  }
  // La config del «+» vive en el servidor (panel-ajustes.ts): orden y ocultas, las mismas que ve Levy y que Daniel toca en Ajustes › Panel.
  const ajustes = usePanelAjustes(st => st.ajustes), cargarAjustes = usePanelAjustes(st => st.cargar), guardarAjustes = usePanelAjustes(st => st.guardar)
  useEffect(() => { cargarAjustes() }, [cargarAjustes])
  const ordenMenu = visibles(ajustes.orden, ajustes.ocultas)
  const opciones = ordenMenu.map(id => OPCION_DE.get(id)!).filter(Boolean)
  const cajaRef = useRef<HTMLDivElement>(null)
  const mover = (id: string, destino: number) => { void guardarAjustes({ orden: moverVisible(ajustes.orden, ajustes.ocultas, id, destino) }) }
  const enfocarManija = (id: string) => requestAnimationFrame(() => cajaRef.current?.querySelector<HTMLElement>(`[data-opcion="${id}"] [data-manija]`)?.focus())
  // Arrastre con la manija (arrastre-lista.ts): el DOM no se toca durante el gesto; la fila sigue al cursor, las vecinas abren hueco con resorte.
  const arrastrar = (id: string) => (e: PunteroReact<HTMLButtonElement>) => {
    if (!cajaRef.current) return
    arrastrarFila(e, { lista: cajaRef.current, selector: '[data-opcion]', desde: ordenMenu.indexOf(id), alSoltar: destino => mover(id, destino) })
  }
  const teclas = (id: string) => (e: TeclaReact<HTMLButtonElement>) => {
    const i = ordenMenu.indexOf(id)
    const a = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? ordenMenu.length - 1 : null
    if (a == null) return
    e.preventDefault(); e.stopPropagation()
    if (a >= 0 && a < ordenMenu.length && a !== i) { mover(id, a); enfocarManija(id) }
  }
  if (paso === 'lienzos') return <ElegirLienzo onVolver={() => setPaso('secciones')} onElegir={pg => { abrirSeccion({ vista: 'lienzo', paginaId: pg.id, titulo: pg.nombre }); listo() }} />
  return <div ref={cajaRef} className={p.opciones} data-grande={grande || undefined}>
    {conReabrir && <FilaReabrir onElegido={listo} />}
    {!grande && <p className={p.menuCeja}>{tr('Abrir en el panel')}</p>}
    {opciones.map(o => {
      const nombre = tr(nombreSeccion(idOpcion(o)))
      const icono = <IconoSeccion id={idOpcion(o)} />
      const yaEsta = abierta(o)
      const id = idOpcion(o)
      return <div key={nombre} className={p.menuFilaCaja} data-opcion={id}>
        <button className={p.manija} data-manija onPointerDown={arrastrar(id)} onKeyDown={teclas(id)} onClick={e => e.stopPropagation()}
          aria-label={tr('Mover {seccion} (flechas arriba y abajo)', { seccion: nombre })} title={tr('Arrastra para acomodar · ↑ ↓ con el teclado')}><GripVertical size={14} aria-hidden /></button>
        <button role="menuitem" className={p.menuFila} onClick={() => elegir(o)}>
          <span className={p.menuIcono}>{icono}</span>
          <span className={p.menuTexto}><b>{nombre}{yaEsta && <i className={p.yaAbierta}>{tr('abierta')}</i>}</b><small>{tr(o.nota)}</small></span>
        </button>
        {'vista' in o && o.vista === 'calendario' && <span className={p.alcances} role="group" aria-label={tr('Abrir el calendario en')}>
          {ALCANCES_CAL.map(a => <button key={a.id} role="menuitem" onClick={() => elegir(o, a.id)} title={`${tr('Calendario')} · ${tr(a.nombre)}`}>{tr(a.nombre)}</button>)}
        </span>}
      </div>
    })}
    <button type="button" className={p.ajustesPanel} onClick={() => { onElegido?.(); useAjustes.getState().abrir('panel') }} title={tr('Elegir qué secciones salen aquí, su orden y el organigrama del Equipo')}>
      <SlidersHorizontal size={12} aria-hidden /> {tr('Ajustes del panel')}
    </button>
    <Guardadas onElegido={listo} />
    <EntornoFisico onElegido={listo} />
    {!grande && <p className={p.menuPie}>{tr('O pídeselo a Levy: «ábreme el perro en el panel».')}</p>}
  </div>
}

/**
 * «Entorno físico» (27 oct 2026, Daniel: «ese botón pudiera estar dentro de un panel, hasta abajo tipo "entorno-físico"»).
 * Hasta abajo del «+», en escritorio y teléfono: Perro y Casa. Desde la tarde del 27 se abren como pestañas del panel
 * (Daniel: «todo esto puede abrirse en los paneles de la derecha??»); «Expandir» dentro de cada una lleva a /perro o /casa.
 */
function EntornoFisico({ onElegido }: { onElegido: () => void }) {
  const { visibles } = useAccesosCasa()
  const fijadas = usePanelFijadas(st => st.fijadas)
  if (!visibles.length) return null
  return <section className={p.guardadas} aria-label={tr('Entorno físico')} data-entorno-fisico>
    <p className={p.menuCeja}>{tr('Entorno físico')}</p>
    {visibles.map(({ vista, label, nota, icon: Icono }) => <div key={vista} className={p.menuFilaCaja} data-entorno={vista}>
      <button role="menuitem" className={p.menuFila} onClick={() => { abrirSeccion({ vista }); onElegido() }} title={tr('Abrir {nombre} en el panel', { nombre: label })}>
        <span className={p.menuIcono}><Icono size={16} aria-hidden /></span>
        <span className={p.menuTexto}><b>{label}{fijadas.some(f => f.input.vista === vista) && <i className={p.yaAbierta}>{tr('abierta')}</i>}</b><small>{nota}</small></span>
      </button>
    </div>)}
  </section>
}

/** «Guardadas»: el archivero (lo comparten la app y Levy). Un clic la reabre como pestaña. */
function Guardadas({ onElegido }: { onElegido: () => void }) {
  const { data, error } = useArchivero()
  const [quitando, setQuitando] = useState<string | null>(null)
  const entradas = data?.entradas ?? []
  return <section className={p.guardadas} aria-label={tr('Guardadas')}>
    <p className={p.menuCeja}><Bookmark size={11} aria-hidden /> {tr('Guardadas')}{entradas.length > 0 && <small>{entradas.length}</small>}</p>
    {error && !data && <p className={p.menuPie}>{tr('No se pudo leer el archivero: {error}', { error: tr(error) })}</p>}
    {data && !entradas.length && <p className={p.menuPie}>{tr('Nada guardado. Clic derecho en una pestaña (en el teléfono, mantenla presionada) y elige Guardar.')}</p>}
    {entradas.map(e => <div key={e.id} className={p.menuFilaCaja}>
      <button role="menuitem" className={p.menuFila} onClick={() => { reabrir(e); onElegido() }} title={e.input.vista === 'documento' ? e.input.ruta : undefined}>
        <span className={p.menuIcono}><IconoPestana input={e.input} size={15} /></span>
        <span className={p.menuTexto}><b>{tr(e.nombre)}</b><small><OrigenGuardada e={e} /></small></span>
      </button>
      <button className={p.quitarGuardada} disabled={quitando === e.id} onClick={() => { setQuitando(e.id); void sacarDelArchivero(e.id).finally(() => setQuitando(null)) }}
        aria-label={tr('Quitar {nombre} de Guardadas', { nombre: e.nombre })} title={tr('Quitar de Guardadas (no borra el archivo)')}><X size={12} /></button>
    </div>)}
  </section>
}

function OrigenGuardada({ e }: { e: Entrada }) {
  const fecha = new Date(e.guardadaEn).toLocaleDateString(localeIntl(), { day: 'numeric', month: 'short', timeZone: zonaDueno() })
  return <>{e.conversacion ? <TituloDe id={e.conversacion} /> : tr('Sin conversación')} · {fecha}</>
}
function TituloDe({ id }: { id: string }) { return <>{useTituloConversacion(id)}</> }

/**
 * «¿Qué lienzo?» (6 oct 2026): el MISMO árbol que la sección Lienzo (`ArbolLienzos`): Fijados (la carpeta fijada primero),
 * carpetas plegables, «Sin carpeta» y el pliegue «Archivados». Cada lienzo con su miniatura y su menú ⋯ (abrir, renombrar,
 * mover, duplicar, fijar, archivar, eliminar). Arriba (7 nov 2026): «＋ Nuevo lienzo», carpeta nueva con nombre y «Recientes». Todo vive en la base de lienzos; nada se borra de golpe.
 * Un lienzo que ya está abierto como pestaña NO se oculta: lleva la etiqueta «abierta» (la del menú «+») y tocarlo activa su
 * pestaña (una pestaña por lienzo desde el 14 oct 2026: `abrirSeccion` reusa la de ese lienzo; otro lienzo abre otra).
 */
function ElegirLienzo({ onVolver, onElegir }: { onVolver: () => void; onElegir: (p: PaginaResumen) => void }) {
  const url = '/api/canvas/pages', urlCarpetas = '/api/canvas/folders'
  const { data, error } = useFuente<{ paginas: PaginaResumen[] }>(url)
  const { data: dc } = useFuente<{ carpetas: Carpeta[] }>(urlCarpetas)
  // La lectura compartida manda; las acciones cambian aquí al instante y confirman con la base (luego se relee).
  const [paginas, setPaginas] = useState<PaginaResumen[]>([])
  const [carpetas, setCarpetas] = useState<Carpeta[]>([])
  useEffect(() => { if (data) setPaginas(data.paginas) }, [data])
  useEffect(() => { if (dc) setCarpetas(dc.carpetas) }, [dc])
  const { resolvedTheme } = useTheme()
  const a = useAccionesLienzos({
    paginas, carpetas, setPaginas, setCarpetas,
    alTerminar: () => { void releer(url); void releer(urlCarpetas) },
    miniaturas: { activo: true, tema: THEMES[resolvedTheme === 'dark' ? 'oscuro' : 'claro'] },
  })
  const fijadas = usePanelFijadas(st => st.fijadas)
  const abiertas = useMemo(() => new Set(fijadas.flatMap(f => f.input.vista === 'lienzo' && f.input.paginaId ? [f.input.paginaId] : [])), [fijadas])

  return <>
    <div className={p.menuCabecera}>
      <button className={p.menuVolver} onClick={onVolver} aria-label={tr('Volver a las secciones')}><ArrowLeft size={14} /></button>
      <IconoVista vista="lienzo" size={14} /><b>{tr('¿Qué lienzo?')}</b>
    </div>
    <div className={p.lienzos}>
      <ArbolLienzos variante="panel" autoFoco paginas={paginas} carpetas={carpetas} a={a} abiertas={abiertas} onAbrir={onElegir}
        estado={!data ? (error ?? tr('Leyendo tus lienzos…')) : null} />
    </div>
  </>
}

/** El cuerpo de la pestaña Calendario, Lienzo o Perro; null para las demás vistas (pintan su vista del chat). */
export function CuerpoSeccion({ f }: { f: Fijada }) {
  const actualizar = usePanelFijadas(st => st.actualizar)
  const router = useRouter(), ask = useAskLevy()
  // Modo directo (7 nov 2026): la cámara y el mapa de la casa no salen en la transmisión.
  const directo = useDirecto()
  // Perro (27 oct 2026): el mando completo a lo alto de la pestaña, con el STOP fijo abajo fuera del scroll.
  if (f.input.vista === 'perro') return <div className={`${p.seccionLlena} ${p.editor}`}>{directo ? <OcultoPorDirecto que="Perro" /> : <VistaPerro llena />}</div>
  // Mundo (2 dic 2026): el globo a lo alto de la pestaña; «Expandir» (dentro del globo) lleva a /mundo con la misma cámara.
  if (f.input.vista === 'mundo') return <div className={`${p.seccionLlena} ${p.editor}`}><VistaMundo llena /></div>
  // Lienzo (4 oct 2026): el editor completo de la sección, no solo mirar. Sus atajos, solo con el foco dentro.
  if (f.input.vista === 'lienzo' && f.input.paginaId) return <div className={`${p.seccionLlena} ${p.editor}`}>
    <PizarraEmbebida paginaId={f.input.paginaId} zona={f.input.zona} soloConFoco
      // Cambió de lienzo por dentro (selector del título, Ctrl+L): ESTA pestaña pasa a mostrar el nuevo, sin abrir otra (6 oct 2026).
      alCambiarPagina={(id, nombre) => { if (id !== f.input.paginaId) { const { zona: _zona, titulo: _titulo, icono: _icono, ...resto } = f.input; actualizar(f.id, { ...resto, paginaId: id, ...(nombre ? { titulo: nombre } : {}) }) } }} />
  </div>
  // Calendario y Objetivos son UNA vista (4 oct 2026): objetivo, tareas y calendario del día, la semana o el mes. «objetivos» llega
  // normalizado a «calendario» (fijadas.ts, `alias`), así que esta pestaña es la de los dos.
  if (f.input.vista === 'calendario') return <div className={`${p.seccionLlena} ${p.editor}`}>
    {/* La fecha de la pestaña, solo si sigue viva (fechaViva): una navegada hace horas o días, o en otro aparato, abre en hoy. */}
    <PlanningCalendar donde="panel" inicio={{ fecha: fechaViva(f.input).fecha, modo: MODO_DE[f.input.alcance ?? 'semana'] }}
      onConversar={ask}
      onAbrirDocumento={(ruta, titulo) => abrirSeccion({ vista: 'documento', ruta, titulo })} onNavegar={url => router.push(url)}
      onCambio={(dia, modo) => {
        // En el periodo de hoy la pestaña no guarda fecha: así mañana abre en mañana (5 oct 2026, el «Hoy» que no avanzaba).
        const alcance = ALCANCE_DE[modo] ?? f.input.alcance, fecha = esHoy(alcance, dia) ? undefined : dia
        // La fecha navegada lleva su hora: vale dentro de la sesión viva y luego la pestaña vuelve a hoy (fechaViva, 2 nov 2026).
        if (fecha !== f.input.fecha || alcance !== f.input.alcance) { const { fecha: _vieja, fechaEn: _cuando, ...resto } = f.input; actualizar(f.id, { ...resto, alcance, ...(fecha ? { fecha, fechaEn: Date.now() } : {}) }) }
      }} />
  </div>
  return null
}

const MODO_DE: Record<Alcance, CalendarMode> = { dia: 'day', semana: 'week', mes: 'month' }
/** La pestaña recuerda día, semana o mes; 4 días y agenda cuentan como semana y el año como mes (Expandir abre ahí). */
const ALCANCE_DE: Partial<Record<CalendarMode, Alcance>> = { day: 'dia', fourDays: 'semana', week: 'semana', agenda: 'semana', month: 'mes', year: 'mes' }

/** «Abrir en su sección» (opción secundaria; Expandir es el modo enfoque, 4 oct 2026): la pestaña NO se cierra, nada del panel se pierde. Con la sección del calendario ya abierta, el Link a la misma
 *  ruta no la remonta: se le avisa la fecha y vista para que se ponga igual. */
export function alExpandir(f: Fijada) {
  if (f.input.vista === 'calendario' || f.input.vista === 'objetivos') window.dispatchEvent(new CustomEvent(EVENTO_IR_CALENDARIO, { detail: { fecha: f.input.fecha ?? hoyCivil(), modo: MODO_DE[f.input.alcance ?? 'semana'] } }))
}

export const esSeccion = (f: Fijada) => f.input.vista === 'perro' || f.input.vista === 'mundo' || f.input.vista === 'calendario' || f.input.vista === 'objetivos' || (f.input.vista === 'lienzo' && !!f.input.paginaId)
