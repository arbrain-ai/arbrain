'use client'
/**
 * El Taller minimalista (5 oct 2026, Daniel: «quiero hacerlo lo más minimalista: quitar cosas que yo como dueño no debería
 * ver… que sea bonito, como el Calendario y la vista Salud»). La sala de máquinas responde en 3 segundos a
 * «¿qué está trabajando para mí y hay algo roto?»:
 *
 *  · Pulso      actividad y preguntas. Los avisos técnicos se agrupan por destino en Operaciones.
 *  · Agentes    solo lo vivo, por conversación, con su nombre humano y su avance. Lo terminado y las terminales crudas,
 *               en pliegues discretos. Fuera el contador del motor.
 *  · Servidores arriba el semáforo de lo que usan tus miembros; abajo solo lo que tiene DUEÑO (agent-server
 *               `cabina/procesos.ts`): huérfanos con «Apagar» (se confirma y el Studio re-verifica), lo que levantó cada
 *               conversación, la Casa en una sola tarjeta y los servicios por área. Lo del sistema operativo no se ve.
 *  · Servicios  con falla arriba y explicada en español llano; corriendo por área con nombre humano; programados plegados.
 *
 * El movimiento es el de la casa (shared/movimiento): entra escalonado una vez, las cifras cuentan una vez, solo late lo vivo,
 * lo que se apaga se pliega.
 */
import { useMemo, useState, type ReactNode } from 'react'
import {
  AppWindow, ArrowLeft, ArrowUpRight, AudioLines, Bot, BrainCircuit, GitBranch, ChevronRight, CircleAlert, Database, Hand, HeartPulse,
  House, History, SlidersHorizontal, LayoutGrid, Loader2, Power, Repeat, ScrollText, Server, Sparkles, SquareTerminal, Sunrise, Waypoints, type LucideIcon,
} from 'lucide-react'
import { escalon, mov } from '@/shared/movimiento'
import { releer, useFuente } from '../datos'
import type { CronSnapshot } from '@/features/planning/types'
import { estado as estadoRutina } from '@/features/rutinas/model'
import { urlRutinas } from '../vistas/Rutinas'
import { useAbrirConversacion, useTituloConversacion } from '../conversaciones'
import { lineaLimpia } from '../trabajos-modelo'
import { abrirEnNavegador, accionLegible, esAgente, nombreTerminal, servicioCorto, urlPanel, type AreaServicio, type Proceso, type Servicio, type Terminal, type Trabajos } from './datos'
import { TableroAgentes } from './TableroAgentes'
import { armarTablero, cuentas } from '../tablero-modelo'
import { IconoTipo, estadoTerminal, tipoTerminal } from './Tipo'
import { opcionesTaller, type SegmentoTaller } from './taller-segmento'
import { VistaServidores } from '../vistas/Servidores'
import { RecursosTaller } from './RecursosTaller'
import { Reordenables } from './Reordenables'
import s from './panel.module.css'
import w from './taller.module.css'
import { esEdicionCliente } from '@/lib/edicion'
import { textoTallerVacio } from './taller-vacio'
import { ColaMemoriaTaller } from './ColaMemoriaTaller'
import { tr, trn } from '@/shared/i18n'

// ── Íconos de Operaciones y de las áreas ──
export const ICONO_SEGMENTO: Record<SegmentoTaller, LucideIcon> = { terminales: Bot, historia: History, historial: History, git: GitBranch, operaciones: SlidersHorizontal, rutinas: Repeat, memoria: BrainCircuit, maquina: Server, registro: ScrollText, 'primer-dia': Sunrise }
const ICONO_AREA: Record<AreaServicio, LucideIcon> = { Levy: Sparkles, Arbrain: LayoutGrid, Casa: House, Voz: AudioLines, Salud: HeartPulse, 'Túneles': Waypoints, Datos: Database, Manos: Hand, Apps: AppWindow }
const ORDEN_AREAS: AreaServicio[] = ['Levy', 'Arbrain', 'Casa', 'Voz', 'Salud', 'Túneles', 'Datos', 'Manos', 'Apps']
const QUE_AREA: Record<AreaServicio, string> = {
  Levy: 'Su chat, sus crons y su agenda', Arbrain: 'La app, su motor y su mantenimiento', Casa: 'El set físico', Voz: 'Cómo hablan los agentes',
  Salud: 'Lo que llega de tu reloj', 'Túneles': 'Las salidas hacia internet', Datos: 'Bases y respaldos', Manos: 'Cómo Levy usa tu computadora', Apps: 'Apps independientes',
}

// ── Cuentas del Taller (una sola regla para el pulso y la lista) ──
type CuentasTaller = Pick<ReturnType<typeof cuentas>, 'trabajando' | 'preguntan' | 'espera' | 'conLevy' | 'sueltas'> & { preparando: number; evaluando: number }
export function cuentasTaller(d: Trabajos | undefined): CuentasTaller | null {
  if (!d) return null
  const tablero = armarTablero(d)
  const { trabajando, preguntan, espera, conLevy, sueltas } = cuentas(tablero)
  return { trabajando, preguntan, espera, conLevy, sueltas, evaluando: tablero.trabajando.length - trabajando, preparando: d.preparando?.length ?? 0 }
}

// ── Pulso: la respuesta de 3 segundos ──
/** Rutinas cuya última corrida falló (las pausadas no cuentan): la misma regla que la vista Rutinas. */
export function rutinasFallidas(d: CronSnapshot | undefined) {
  return (d?.jobs ?? []).filter(j => estadoRutina(j, d?.runs ?? []).tono === 'error').length
}

/** Ronda 2 (20 dic 2026): el contador «N agentes trabajando» se fue de la cabecera de la lista; ese resumen vive en el
 *  chat (la píldora junto a Levy). Aquí queda solo lo que pide un gesto: alguien te espera, o una pregunta que ninguna
 *  conversación de Levy tiene. Lo que Levy ya tiene no se cuenta. */
export function PulsoTaller({ n, onIr }: { n: CuentasTaller | null; onIr: (v: SegmentoTaller) => void }) {
  const tuyo = n ? n.espera - n.conLevy - n.sueltas : 0
  if (!n || !(tuyo + n.sueltas)) return null
  return <div className={w.pulso} role="status">
    <button type="button" className={w.espera} onClick={() => onIr('terminales')}>
      <CircleAlert size={14} aria-hidden />
      {n.preguntan ? trn(n.preguntan, '{n} pregunta', '{n} preguntas') : tuyo ? trn(tuyo, '{n} te espera', '{n} te esperan') : trn(n.sueltas, '{n} pregunta sin atender', '{n} preguntas sin atender')}
    </button>
  </div>
}

// Cabecera y lista se suscriben a las mismas lecturas que el panel. En cliente no se consulta el Studio.
function useAvisosOperaciones(demo: boolean) {
  const cliente = esEdicionCliente() || demo
  const panel = useFuente<Trabajos>(cliente ? null : urlPanel(false))
  const rutinas = useFuente<CronSnapshot>(cliente ? null : urlRutinas(), 60_000)
  const fallidas = rutinasFallidas(rutinas.data)
  const servicios = panel.error ? [] : panel.data?.servicios.filter(x => x.estado === 'falló') ?? []
  const menores = servicios.filter(x => x.menor).length
  const fallas = servicios.length - menores
  const libres = panel.error ? 0 : panel.data?.procesos?.filter(p => p.clase === 'huerfano').length ?? 0
  const maquina = [
    panel.error && tr('Sin lectura actual'),
    fallas && trn(fallas, '{n} servicio con falla', '{n} servicios con falla'),
    menores && trn(menores, '{n} aviso menor', '{n} avisos menores'),
    libres && trn(libres, '{n} programa abierto sin usar', '{n} programas abiertos sin usar'),
  ].filter(Boolean).join(' · ')
  const avisoRutinas = rutinas.error ? tr('Sin lectura actual') : fallidas ? trn(fallidas, '{n} rutina con falla', '{n} rutinas con falla') : ''
  return { maquina, rutinas: avisoRutinas }
}

type Navegacion = { elegir: (v: SegmentoTaller) => void; demo: boolean }

export function CabeceraTaller({ vista, elegir, demo, n, enDetalle, alcance, alVerTodos }: Navegacion & {
  alcance?: { todos: boolean; alternar: () => void }
  alVerTodos: () => void
  vista: SegmentoTaller; n: CuentasTaller | null; enDetalle: boolean
}) {
  const avisos = useAvisosOperaciones(demo)
  const titulo = [tr('Operaciones'), avisos.rutinas, avisos.maquina].filter(Boolean).join(' · ')
  const principal = vista === 'terminales' && !enDetalle
  return <>
    <div className={w.cabecera}>
      {principal && alcance && <button type="button" className={w.volver} data-alcance onClick={alcance.alternar}>
        {alcance.todos ? tr('Solo este chat') : tr('Ver todos')}
      </button>}
      {principal ? <PulsoTaller n={n} onIr={alcance?.todos ? alVerTodos : elegir} />
        : <button type="button" className={w.volver} data-volver-agentes onClick={() => elegir('terminales')}>
          <ArrowLeft size={15} aria-hidden />{tr('Volver a Agentes')}
        </button>}
      {vista !== 'operaciones' && <button type="button" className={w.operaciones} data-operaciones title={titulo} aria-label={titulo}
        onClick={() => elegir('operaciones')}>
        <SlidersHorizontal size={15} aria-hidden />{tr('Operaciones')}
        {(avisos.rutinas || avisos.maquina) && <CircleAlert size={14} className={w.aviso} aria-hidden />}
      </button>}
    </div>
    {!enDetalle && !principal && <PulsoTaller n={n} onIr={alVerTodos} />}
  </>
}

export function OperacionesTaller({ elegir, demo, conPrimerDia }: Navegacion & { conPrimerDia: boolean }) {
  const avisos = useAvisosOperaciones(demo)
  const moverFoco = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.altKey || e.metaKey || e.ctrlKey) return
    const botones = Array.from(e.currentTarget.querySelectorAll('button'))
    const i = botones.indexOf(e.target as HTMLButtonElement)
    const destino = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: botones.length - 1 }
    if (!Object.hasOwn(destino, e.key)) return
    e.preventDefault()
    botones[(destino[e.key as keyof typeof destino] + botones.length) % botones.length].focus()
  }
  return <nav className={w.vista} aria-label={tr('Operaciones')} onKeyDown={moverFoco}>
    <h3 className={w.titular}>{tr('Operaciones')}</h3>
    <div className={w.opciones}>
      {opcionesTaller(conPrimerDia).map(({ id, etiqueta, detalle }) => {
        const Icono = ICONO_SEGMENTO[id]
        const aviso = id === 'rutinas' || id === 'maquina' ? avisos[id] : ''
        return <button key={id} type="button" onClick={() => elegir(id)}>
          <Icono size={18} aria-hidden />
          <span>{tr(etiqueta)}<small>{tr(detalle)}</small>
            {aviso && <small className={w.aviso}><CircleAlert size={13} aria-hidden />{aviso}</small>}
          </span>
          <ChevronRight size={15} aria-hidden />
        </button>
      })}
    </div>
  </nav>
}

// ── Agentes: un solo tablero ──
const harness = (t: Terminal) => t.proc.toLowerCase() === 'claude' ? 'Claude' : t.proc.toLowerCase() === 'codex' ? 'Codex' : t.proc

/**
 * Ronda 3 (crítico ciego, 27 oct): un solo diseño. Las tarjetas por conversación, «Abiertas por ti» y el pliegue
 * «Terminados hoy» (otra forma y otra cuenta: «Hecho 5» junto a «Terminados hoy 82») se retiraron; todo lo que es un
 * agente vive en el tablero con la misma cuenta que el encabezado. Aquí solo quedan las terminales de comandos (no son
 * agentes), plegadas.
 */
export function AgentesTaller({ data, demo, n, onAbrir, onAbrirInterna, local }: { local?: boolean; data: Trabajos; demo: boolean; n: CuentasTaller | null; onAbrir: (id: number) => void; onAbrirInterna: (id: string) => void }) {
  const shells = (data.terminales ?? []).filter(t => !esAgente(t) && !t.subagente)
  const hay = n?.trabajando || n?.evaluando || n?.espera || data.planes?.length
  const vacio = textoTallerVacio(esEdicionCliente(), data)
  return <div className={w.vista}>
    {/* Cola por memoria (5 nov 2026): lo que espera aire para salir, arriba de lo que ya trabaja. Solo si algo espera. */}
    {!local && !demo && <ColaMemoriaTaller />}
    <TableroAgentes data={data} local={local} onAbrir={onAbrir} onAbrirInterna={onAbrirInterna} demo={demo} />
    {n && !hay && <div className={`${w.calma} ${mov.entra}`} style={escalon(1)}>
      <Bot size={16} aria-hidden />
      {local ? <p>{tr('Sin agentes activos en este chat.')}</p> : <p><b>{vacio.titulo}</b> {vacio.cuerpo}</p>}
    </div>}
    {!demo && shells.length > 0 && <details className={w.pliegue}>
      <summary><ChevronRight size={12} aria-hidden /><SquareTerminal size={12} aria-hidden />{tr('Terminales')}<small>{shells.length}</small></summary>
      <div className={s.lista}>{shells.map(t => <FilaTerminal key={t.id} t={t} onAbrir={onAbrir} />)}</div>
    </details>}
  </div>
}

function FilaTerminal({ t, onAbrir }: { t: Terminal; onAbrir: (id: number) => void }) {
  const linea = lineaLimpia(accionLegible(t.ultimaAccion)) ?? (t.estado === 'terminal' ? t.ultimas.at(-1) ?? null : null)
  return (
    <button className={s.fila} data-estado={t.estado} onClick={() => onAbrir(t.id)} title={tr('Ver su terminal')}>
      <span className={s.marca}><IconoTipo tipo={tipoTerminal(t)} estado={estadoTerminal(t)} /></span>
      <span className={s.filaTexto}>
        <span className={s.filaNombre}>{nombreTerminal(t)}</span>
        <span className={s.filaMeta}>{harness(t)} · {t.cwd.split('/').filter(Boolean).at(-1) ?? t.cwd}</span>
        {linea && <span className={s.filaMono}>{linea}</span>}
      </span>
      <ChevronRight size={14} className={s.flecha} aria-hidden />
    </button>
  )
}

// ── Servidores: el semáforo de los miembros y, debajo, solo lo que tiene dueño ──
const nombreServicio = (x: Servicio) => x.nombre ?? servicioCorto(x.label)
const areaServicio = (x: Servicio): AreaServicio => x.area ?? 'Arbrain'

/**
 * Máquina · ¿está todo prendido? (5 oct 2026, fusión de Servidores y de lo «corriendo / con falla» de Servicios).
 * Arriba el semáforo de los miembros; luego lo roto (servicios con falla, explicados) y los huérfanos; después lo que
 * levantó cada conversación, la Casa y el sistema por área. Un servicio que ya se ve como proceso con puerto no se
 * repite; los que corren sin puerto (Vigía de OBS, Despliegue automático…) se suman a su área como una línea.
 */
export function MaquinaTaller({ data, onRegistro }: { data: Trabajos | undefined; onRegistro: () => void }) {
  const procs = data?.procesos
  const [apagados, setApagados] = useState<Set<string>>(() => new Set())
  const visibles = useMemo(() => (procs ?? []).filter(p => p.clase !== 'oculto' && !apagados.has(p.firma)), [procs, apagados])
  const huerfanos = visibles.filter(p => p.clase === 'huerfano')
  const deConversaciones = visibles.filter(p => p.clase === 'conversacion')
  const casa = visibles.filter(p => p.clase === 'casa'), sistema = visibles.filter(p => p.clase === 'sistema')
  const porDueno = useMemo(() => {
    const m = new Map<string, Proceso[]>()
    for (const p of deConversaciones) { const k = p.dueno?.conversacion ?? p.dueno?.sesion ?? p.dueno?.nombre ?? '?'; m.set(k, [...(m.get(k) ?? []), p]) }
    return [...m.values()]
  }, [deConversaciones])
  const servicios = data?.servicios ?? []
  const fallaron = servicios.filter(x => x.estado === 'falló').sort((p, q) => Number(!!p.menor) - Number(!!q.menor))
  const conPuerto = new Set((procs ?? []).map(p => p.pid))
  const sinPuerto = servicios.filter(x => x.estado === 'corriendo' && x.pid != null && !conPuerto.has(x.pid))
  const casaSinPuerto = sinPuerto.filter(x => areaServicio(x) === 'Casa')
  const porArea = ORDEN_AREAS.filter(a => a !== 'Casa').map(a => ({ area: a, lista: sistema.filter(p => (p.area ?? 'Arbrain') === a), solos: sinPuerto.filter(x => areaServicio(x) === a) })).filter(x => x.lista.length || x.solos.length)
  const nSistema = porArea.reduce((n, x) => n + x.lista.length + x.solos.length, 0)
  const marcar = (firma: string) => setApagados(prev => new Set(prev).add(firma))
  let i = 2
  // Las secciones se acomodan a gusto del dueño (15 oct 2026): «El taller hoy» arriba por defecto; cada una con su manija.
  const cargando = <div className={s.cargando} aria-busy><span className={s.brillo} /><span className={s.brillo} /></div>
  return <div className={w.vista}>
    <Reordenables lista="maquina" items={[
      { id: 'taller', nombre: 'El taller hoy', nodo: <RecursosTaller /> },
      { id: 'miembros', nombre: 'Lo que usan tus miembros', nodo: <div className={w.semaforo}><VistaServidores grande soloMiembros /></div> },
      { id: 'encendido', nombre: 'Encendido en el Studio', nodo: !data ? cargando : <>
        <h3 className={w.titular}>Encendido en el Studio</h3>
        {fallaron.map(x => <FallaServicio key={x.label} x={x} i={i++} />)}
        {!procs && <p className={w.nota}>El Studio todavía no sabe de quién es cada puerto (su servidor es de antes del 5 oct). Se verá al desplegarse.</p>}
        {huerfanos.length > 0 && <Huerfanos lista={huerfanos} onApagado={marcar} i={i++} />}
        {porDueno.map(l => <TarjetaDueno key={l[0].firma} lista={l} i={i++} />)}
        {!fallaron.length && !huerfanos.length && !porDueno.length && <p className={w.nota}>Ninguna conversación tiene nada encendido ahora.</p>}
      </> },
      { id: 'casa', nombre: 'La Casa', nodo: data && (casa.length > 0 || casaSinPuerto.length > 0) ? <section className={`${w.tarjeta} ${mov.entra}`} style={escalon(i++)} aria-label="La Casa">
        <div className={w.tarjetaCabeza}><span className={w.areaIcono} data-area="Casa"><House size={14} aria-hidden /></span><span className={w.tarjetaTitulo}>La Casa</span><span className={w.tarjetaCuenta}>{casa.length + casaSinPuerto.length} encendidos</span></div>
        <div className={w.chips}>
          {casa.map(p => <Chip key={p.firma} p={p} />)}
          {casaSinPuerto.map(x => <span key={x.label} className={w.chip} title={x.label}><i className={w.chipLuz} aria-hidden /><span>{nombreServicio(x)}</span></span>)}
        </div>
      </section> : null },
      { id: 'sistema', nombre: 'Del sistema', nodo: data && porArea.length > 0 ? <section className={`${w.tarjeta} ${mov.entra}`} style={escalon(i++)} aria-label="Servicios del sistema">
        <div className={w.tarjetaCabeza}><span className={w.tarjetaTitulo}>Del sistema</span><span className={w.tarjetaCuenta}>{nSistema} corriendo</span></div>
        <div className={w.areas}>{porArea.map(({ area, lista, solos }) => {
          const Icono = ICONO_AREA[area]
          return <div key={area} className={w.area}>
            <p className={w.areaNombre}><span className={w.areaIcono} data-area={area}><Icono size={13} aria-hidden /></span>{area}</p>
            {lista.map(p => <FilaProceso key={p.firma} p={p} />)}
            {solos.length > 0 && <ul className={w.solos}>{solos.map(x => <li key={x.label} title={`${x.label} · pid ${x.pid}`}><i aria-hidden />{nombreServicio(x)}</li>)}</ul>}
          </div>
        })}</div>
      </section> : null },
    ]} />
    {data && <p className={w.nota}>Solo se muestra lo que tiene dueño: una conversación, un agente, la Casa o un servicio. Lo del sistema operativo queda fuera. Acomoda las secciones con su manija (a la izquierda, al pasar el cursor). <button className={w.enlace} onClick={onRegistro}>Registro de turnos y errores</button></p>}
  </div>
}

function FallaServicio({ x, i }: { x: Servicio; i: number }) {
  return <section className={`${w.tarjeta} ${w.falla} ${mov.entra}`} style={escalon(i)} data-menor={x.menor || undefined} aria-label={`${nombreServicio(x)} con falla`}>
    <div className={w.tarjetaCabeza}>
      <span className={w.areaIcono} data-tono={x.menor ? 'atencion' : 'falla'}><CircleAlert size={14} aria-hidden /></span>
      <span className={w.tarjetaTitulo}>{nombreServicio(x)}</span>
      <span className={w.fallaEtiqueta}>{x.menor ? 'Aviso menor' : 'Con falla'} · {areaServicio(x)}</span>
    </div>
    <p className={w.explicacion}>{x.explicacion ?? (x.codigo != null ? `Terminó con el código ${x.codigo}.` : 'Se detuvo.')}</p>
    <details className={w.tecnico}>
      <summary><ChevronRight size={11} aria-hidden />Detalle técnico</summary>
      <dl><div><dt>servicio</dt><dd>{x.label}</dd></div><div><dt>salida</dt><dd>{x.codigo ?? '—'}</dd></div>{x.detalle && <div><dt>último log</dt><dd>{x.detalle}</dd></div>}</dl>
    </details>
  </section>
}

const puertos = (p: Proceso) => p.puertos.map(x => `:${x}`).join(' ')
const abrir = (p: Proceso) => void abrirEnNavegador(`http://127.0.0.1:${p.puertos[0]}`)

function FilaProceso({ p, lado }: { p: Proceso; lado?: ReactNode }) {
  const cuerpo = <>
    <span className={w.procTexto}>
      <span className={w.procNombre}>{p.nombre}{p.publicado && <i className={w.publico} title="Lo publica Tailscale hacia afuera">público</i>}</span>
      {p.que && <span className={w.procQue}>{p.que}</span>}
    </span>
    <code className={w.puerto}>{puertos(p)}</code>
    {p.web ? <ArrowUpRight size={14} className={w.procFlecha} aria-hidden /> : <span className={w.procFlechaVacia} />}
  </>
  if (lado) return <div className={w.proc} data-estatico>
    {p.web ? <button className={w.procAbrir} onClick={() => abrir(p)} title={`Verlo antes: abrir http://127.0.0.1:${p.puertos[0]}`}>
      <span className={w.procTexto}><span className={w.procNombre}>{p.nombre}</span>{p.que && <span className={w.procQue}>{p.que}</span>}</span>
      <code className={w.puerto}>{puertos(p)}</code>
    </button> : <><span className={w.procTexto}><span className={w.procNombre}>{p.nombre}</span>{p.que && <span className={w.procQue}>{p.que}</span>}</span><code className={w.puerto}>{puertos(p)}</code></>}
    {lado}
  </div>
  return p.web
    ? <button className={w.proc} onClick={() => abrir(p)} title={`Abrir http://127.0.0.1:${p.puertos[0]} en el navegador`}>{cuerpo}</button>
    : <div className={w.proc} data-estatico>{cuerpo}</div>
}

function Chip({ p }: { p: Proceso }) {
  const contenido = <><i className={w.chipLuz} aria-hidden /><span>{p.nombre}</span><code>{puertos(p)}</code></>
  return p.web
    ? <button className={w.chip} onClick={() => abrir(p)} title={`${p.que ?? p.nombre} · abrir en el navegador`}>{contenido}</button>
    : <span className={w.chip} title={p.que}>{contenido}</span>
}

function TarjetaDueno({ lista, i }: { lista: Proceso[]; i: number }) {
  const d = lista[0].dueno!
  // Una conversación de Levy se nombra con su título vivo; una sesión de Claude Code, con el título que leyó el Studio.
  const titulo = useTituloConversacion(d.conversacion ?? (d.tipo === 'levy' ? d.sesion ?? '' : ''))
  const nombre = d.conversacion || (d.tipo === 'levy' && d.sesion) ? titulo : d.nombre
  const abrirConv = useAbrirConversacion()
  const tipo = d.tipo === 'agente' ? 'Agente' : d.tipo === 'levy' ? 'Levy' : d.tipo === 'worktree' ? 'Worktree' : d.tipo === 'terminal' ? 'Terminal' : 'Sesión'
  return <section className={`${w.tarjeta} ${mov.entra}`} style={escalon(i)} aria-label={nombre}>
    <div className={w.tarjetaCabeza}>
      <span className={w.duenoVivo} aria-hidden />
      {d.conversacion
        ? <button className={w.tarjetaTituloBoton} onClick={() => abrirConv(d.conversacion!)} title={`Abrir «${nombre}» en el chat`}>{nombre}</button>
        : <span className={w.tarjetaTitulo} title={nombre}>{nombre}</span>}
      <span className={w.duenoTipo}>{tipo}{d.tipo === 'agente' && d.conversacion && d.nombre !== nombre ? ` · ${d.nombre}` : ''}</span>
    </div>
    <div className={s.lista}>{lista.map(p => <FilaProceso key={p.firma} p={p} />)}</div>
  </section>
}

type Fase = { tipo: 'preguntando' } | { tipo: 'apagando' } | { tipo: 'apagado' } | { tipo: 'error'; texto: string }

async function apagarProceso(firma: string): Promise<string | null> {
  try {
    const r = await fetch('/api/cabina/apagar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ firma }), cache: 'no-store' })
    if (r.ok) return null
    return ((await r.json().catch(() => ({}))) as { error?: string }).error ?? `El Studio respondió ${r.status}.`
  } catch (e) { return e instanceof Error ? e.message : 'No se pudo llegar al Studio.' }
}

/** Huérfanos iguales (mismo programa, mismo dueño) van en una sola fila: cinco «Chrome invisible» de una misma prueba son uno. */
function juntar(lista: Proceso[]): Proceso[][] {
  const m = new Map<string, Proceso[]>()
  for (const p of lista) { const k = `${p.nombre}|${p.que ?? ''}|${p.dueno?.tipo}:${p.dueno?.nombre}`; m.set(k, [...(m.get(k) ?? []), p]) }
  return [...m.values()]
}

function Huerfanos({ lista, onApagado, i }: { lista: Proceso[]; onApagado: (firma: string) => void; i: number }) {
  const [todos, setTodos] = useState<'no' | 'preguntando' | 'apagando'>('no')
  const [fallos, setFallos] = useState<string[]>([])
  const [fases, setFases] = useState<Record<string, Fase>>({})
  const grupos = juntar(lista)
  const fijar = (k: string, f: Fase | null) => setFases(prev => { const n = { ...prev }; if (f) n[k] = f; else delete n[k]; return n })
  /** Apaga un grupo proceso por proceso; el Studio re-verifica cada uno. Devuelve cuántos no se pudieron. */
  const apagarGrupo = async (g: Proceso[]) => {
    const k = g[0].firma
    fijar(k, { tipo: 'apagando' })
    const errores: string[] = []
    for (const p of g) { const e = await apagarProceso(p.firma); if (e) errores.push(e); else onApagadoLuego(p.firma) }
    if (errores.length) { fijar(k, { tipo: 'error', texto: errores[0] }); return false }
    fijar(k, { tipo: 'apagado' })
    return true
  }
  // Se pliega (380 ms) y después sale del árbol; la relectura confirma que ya no escucha.
  const onApagadoLuego = (firma: string) => setTimeout(() => { onApagado(firma); void releer(urlPanel(false)) }, 420)
  const apagarTodos = async () => {
    setTodos('apagando'); setFallos([])
    const malos: string[] = []
    for (const g of grupos) if (!(await apagarGrupo(g))) malos.push(g[0].nombre)
    setFallos(malos); setTodos('no')
  }
  return <section className={`${w.tarjeta} ${w.huerfanos} ${mov.entra}`} style={escalon(i)} aria-label="Huérfanos">
    <div className={w.tarjetaCabeza}>
      <span className={w.areaIcono} data-tono="atencion"><Power size={13} aria-hidden /></span>
      <span className={w.tarjetaTitulo}>Huérfanos</span>
      <span className={w.tarjetaCuenta}>{lista.length} sin dueño</span>
      {lista.length > 1 && todos === 'no' && <button className={w.apagarTodos} onClick={() => setTodos('preguntando')}>Apagar los {lista.length}</button>}
    </div>
    <p className={w.huerfanosNota}>Quien los encendió ya cerró. Apagarlos no afecta a nada vivo: el Studio vuelve a comprobarlo antes de cada uno.</p>
    {todos !== 'no' && <div className={`${w.confirmar} ${mov.aparece}`} role="alertdialog" aria-label="Confirmar apagar todos">
      <span>{todos === 'apagando' ? 'Apagando uno por uno…' : `¿Apagar los ${lista.length} huérfanos?`}</span>
      {todos === 'preguntando' && <><button className={w.confirmarSi} onClick={() => void apagarTodos()}>Sí, apagarlos</button><button className={w.confirmarNo} onClick={() => setTodos('no')}>Cancelar</button></>}
      {todos === 'apagando' && <Loader2 size={14} className={w.gira} aria-hidden />}
    </div>}
    {fallos.length > 0 && <p className={w.error}>No se apagaron: {fallos.join(', ')}. Mira la razón en cada uno.</p>}
    <div className={s.lista}>{grupos.map(g => {
      const p = g[0], f = fases[p.firma], varios = g.length > 1
      const fila: Proceso = varios ? { ...p, nombre: `${p.nombre} ×${g.length}`, puertos: g.flatMap(x => x.puertos) } : p
      return <div key={p.firma} className={mov.pliega} data-plegada={f?.tipo === 'apagado' || undefined}>
        <div className={w.huerfano}>
          <FilaProceso p={fila} lado={
            f?.tipo === 'preguntando' ? <span className={w.confirmarFila}>
              <button className={w.confirmarSi} onClick={() => void apagarGrupo(g)} autoFocus>{varios ? `Apagar ${g.length}` : 'Apagar'}</button>
              <button className={w.confirmarNo} onClick={() => fijar(p.firma, null)}>Cancelar</button>
            </span>
            : f?.tipo === 'apagando' || todos === 'apagando' ? <span className={w.apagando}><Loader2 size={13} className={w.gira} aria-hidden />Apagando</span>
            : <button className={w.apagar} onClick={() => fijar(p.firma, { tipo: 'preguntando' })} disabled={todos !== 'no'} title={`Apagar ${fila.nombre} (${puertos(fila)})`}><Power size={12} aria-hidden />Apagar</button>
          } />
          <p className={w.razon}>{p.razon}</p>
          {f?.tipo === 'error' && <p className={w.error}>{f.texto}</p>}
        </div>
      </div>
    })}</div>
  </section>
}

// ── Rutinas del Studio: lo de launchd que espera su hora (los «programados» de Servicios, 5 oct 2026) ──
export function ProgramadosStudio({ lista }: { lista: Servicio[] }) {
  const programados = lista.filter(x => x.estado === 'programado')
  if (!programados.length) return null
  const porArea = ORDEN_AREAS.map(a => ({ area: a, lista: programados.filter(x => areaServicio(x) === a).sort((p, q) => nombreServicio(p).localeCompare(nombreServicio(q), 'es')) })).filter(x => x.lista.length)
  return <details className={w.pliegue}>
    <summary><ChevronRight size={12} aria-hidden />Tareas programadas del Studio<small>{programados.length}</small><span className={w.pliegueNota}>esperan su hora, no están caídas</span></summary>
    <div className={w.rejillaAreas}>{porArea.map(({ area: a, lista: l }) => <TarjetaArea key={a} area={a} lista={l} nombre={nombreServicio} quieto />)}</div>
  </details>
}

function TarjetaArea({ area, lista, nombre, i, quieto }: { area: AreaServicio; lista: Servicio[]; nombre: (x: Servicio) => string; i?: number; quieto?: boolean }) {
  const Icono = ICONO_AREA[area]
  return <section className={`${w.tarjeta} ${w.tarjetaArea}${i != null ? ` ${mov.entra}` : ''}`} style={i != null ? escalon(i) : undefined} aria-label={area}>
    <div className={w.tarjetaCabeza}>
      <span className={w.areaIcono} data-area={area}><Icono size={13} aria-hidden /></span>
      <span className={w.tarjetaTitulo}>{area}</span>
      <span className={w.tarjetaCuenta}>{lista.length}</span>
    </div>
    {!quieto && <p className={w.areaQue}>{QUE_AREA[area]}</p>}
    <ul className={w.servicios}>{lista.map(x => <li key={x.label} data-quieto={quieto || undefined} title={`${x.label}${x.pid ? ` · pid ${x.pid}` : ''}`}><i aria-hidden />{nombre(x)}</li>)}</ul>
  </section>
}
