'use client'
// Una línea por turno. El registro agrupa avances públicos y pasos. Las decisiones y los resultados quedan fuera.
import { tr, trn } from '@/shared/i18n'
import { useEffect, useId, useMemo, useState, useSyncExternalStore } from 'react'
import { ChevronRight, Bot } from 'lucide-react'
import type { ChatMessage } from '../hooks/useChat'
import { agentesTrabajando, delegadosDe, lineaViva, plegarTurno, textoAgentes, textoDelegados, textoPasos, type TurnoPlegado } from '../lib/rastro'
import { etiquetaPliegue, inicioTurno } from '../lib/duracion-turno'
import { etiquetaFila } from '../lib/fila-turno'
import { motivoEspera, tituloEspera } from '../lib/espera-turno'
import { suscribirTurnosActivos, turnosActivos, versionTurnosActivos, type MotivoEspera } from '../lib/turnos-activos'
import { useEsperaExplicada } from '../lib/espera-explicada'
import { BotonReintentar } from './BotonReintentar'
import { encargosDelTurno, evaluacionesDelTurno } from '../lib/evaluaciones-turno'
import { useRecientesStore } from '../stores/recientes-store'
import { useTrabajosVigentes } from '../../cabina/useTrabajosVigentes'
import { URL_TRABAJOS_LIGERO } from '../../cabina/trabajos-modelo'
import { tituloHumano } from '../../cabina/panel/titulo-humano'
import { esViva } from '../lib/tareas-turno'
import { abrirTallerDelPanel } from '../lib/abrir-taller'
import { TodoListWidget } from './TodoListWidget'
import { AgentTaskCards } from './AgentTaskCard'
import { Hilo } from './CompactSeparator'
import { RelojTurno } from './RelojTurno'
import { EncargosEnVivo } from './EncargoEnVivo'
import { IconoAccion } from './IconoAccion'
import { MarkdownMessage } from './MarkdownMessage'
import { actividadPublica, mostrarLineaFija, registroPublico, type FilaPublica, type PasoPublico } from '../lib/turno-vivo'
import { useMejora } from '@/features/mejoras/lib/mejoras-store'
import h from './herramientas.module.css'

type Conexion = 'online' | 'offline' | 'reconnecting'

/** Por qué espera este turno, con el journal de respaldo mientras el vivo no lo repite (recarga). */
function useMotivoEspera(msg: ChatMessage | null | undefined): MotivoEspera | null {
  useSyncExternalStore(suscribirTurnosActivos, versionTurnosActivos, versionTurnosActivos)
  const hilo = useRecientesStore(s => s.activaId)
  return msg ? motivoEspera(msg, hilo ? turnosActivos()?.get(hilo) : undefined) : null
}

/** Qué dice la línea viva: los estados de espera del chat mandan; si no, lo que deriva lib/rastro. */
function etiquetaViva(msg: ChatMessage, connection: Conexion, pasos: PasoPublico[], respuesta: string, motivo: MotivoEspera | null): string {
  if (connection === 'offline' && (msg.solicitaCompacto || msg.status === 'compacting')) return tr('Sin conexión. Esperando confirmación.')
  if (connection === 'offline') return tr('Sin conexión · Levy sigue trabajando en el servidor')
  if (connection === 'reconnecting') return tr('Reconectando con el servidor')
  if (motivo) return motivo === 'en_fila_turno' ? etiquetaFila(msg.fila) : tituloEspera(motivo)
  if (msg.solicitaCompacto && !msg.content && !msg.questionPrompts?.some(q => q.status === 'pending')) {
    if (msg.status === 'idle' && msg.compact) return tr('Esperando confirmación')
    if (!msg.status || msg.status === 'requesting') return tr('Solicitando compactación')
  }
  return lineaViva({ ...msg, content: respuesta }, pasos)
}

/** ¿El turno espera algo (pregunta, fila, red) en vez de trabajar? Entonces el giro se queda quieto. */
const enEspera = (msg: ChatMessage, connection: Conexion, motivo: MotivoEspera | null) =>
  !!msg.questionPrompts?.some(q => q.status === 'pending') || connection !== 'online' || !!motivo

/** Mención compacta de los agentes que trabajan para este turno: abre el Taller, donde vive su detalle. */
function MencionAgentes({ msg }: { msg: ChatMessage }) {
  const n = agentesTrabajando(msg)
  if (!n) return null
  return <button type="button" onClick={abrirTallerDelPanel} title={tr('Verlos en el Taller')} className={h.agentes}>
    <Bot size={13} aria-hidden />{tr(textoAgentes(n))}<ChevronRight size={13} aria-hidden />
  </button>
}

/** El acceso al Taller no necesita mostrar nombres procedentes de argumentos. */
function LineaDelegados({ msg }: { msg: ChatMessage }) {
  const d = useMemo(() => delegadosDe(msg), [msg])
  if (!d) return msg.streaming && !msg.tasks?.length ? <MencionAgentes msg={msg} /> : null
  return <button type="button" onClick={abrirTallerDelPanel} title={tr('Verlos en el Taller')} className={h.delegados} data-delegados={d.estado}>
    <span className={h.puntoEstado} data-estado={d.estado} aria-hidden />
    <span className={h.abrirTexto}>{textoDelegados({ ...d, nombres: [] })}</span>
    <ChevronRight size={13} aria-hidden />
  </button>
}

function Registro({ msg, filas, id }: { msg: ChatMessage; filas: FilaPublica[]; id: string }) {
  // Solo con el registro abierto. La revisión acompaña a su turno sin crear un paso ni otro contador.
  const ids = encargosDelTurno(msg)
  return <div className={h.registro} id={id} role="region" tabIndex={0}
    aria-label={tr('Lo que hizo Levy en este turno')} data-linea-de-tiempo>
    {ids.size > 0 && <RevisionesTurno ids={ids} />}
    <ol>
      {filas.map((fila, i) => {
        if ('texto' in fila) return <li key={`avance-${i}`} className={h.textoIntermedio} data-tramo="texto" data-selectable>
          <MarkdownMessage content={fila.texto} ancho />
        </li>
        const { paso, numero } = fila
        return <li key={`paso-${paso.id}`} data-paso={numero} data-estado={paso.estado}>
          <IconoAccion tipo={paso.estado === 'error' ? 'error' : paso.tipo} className={h.iconoAccion} />
          <span>{paso.accion}</span>
          <span>{paso.situacion}</span>
          <span>{paso.duracion}</span>
        </li>
      })}
    </ol>
  </div>
}

function RevisionesTurno({ ids }: { ids: Set<number> }) {
  const hilo = useRecientesStore(s => s.activaId)
  const { data } = useTrabajosVigentes(URL_TRABAJOS_LIGERO, 12_000)
  if (!data) return null
  return evaluacionesDelTurno(data, hilo, ids).map(j => {
    const nombres = {
      juez: tituloHumano(j.nombre, tr('Evaluador'), Infinity),
      nombre: tituloHumano(j.objetivo, tr('Agente'), Infinity),
    }
    return <button type="button" key={j.id} data-revision-turno className={h.delegados} onClick={abrirTallerDelPanel}>
      {j.activo ? tr('{juez} evalúa «{nombre}»', nombres) : tr('{juez} · Revisión de «{nombre}»', nombres)}
    </button>
  })
}

function Cuenta({ pasos }: { pasos: PasoPublico[] }) {
  const fallos = pasos.filter(p => p.estado === 'error').length
  return <>
    {fallos > 0 && <span className={h.fallos} role="status">· {trn(fallos, '1 falló', '{n} fallaron')}</span>}
    <span className={h.fijaMeta}>· {textoPasos(pasos.length)}</span>
  </>
}

// El id del mensaje puede cambiar en un reenganche. Solo se recuerda un bit por turno vivo en esta pestaña.
function usePliegue(msg: ChatMessage) {
  const alTerminar = useMejora('trabajo-plegado')
  const clave = 'chat:registro:' + (msg.metadata?.turnId ?? msg.id)
  const vivo = !!msg.streaming
  const [manual, setManual] = useState(() => {
    try { return vivo && sessionStorage.getItem(clave) === '1' } catch { return false }
  })
  const [historico, setHistorico] = useState<boolean | null>(null)
  const abierto = vivo ? manual : historico ?? (manual && !alTerminar)
  useEffect(() => {
    if (!vivo && manual) {
      try { sessionStorage.removeItem(clave) } catch { /* sin almacenamiento */ }
    }
  }, [clave, vivo, manual])
  const alternar = () => {
    if (!vivo) return setHistorico(!abierto)
    setManual(!abierto)
    try {
      if (abierto) sessionStorage.removeItem(clave)
      else sessionStorage.setItem(clave, '1')
    } catch { /* sin almacenamiento */ }
  }
  return { abierto, alternar }
}

export function Razonamiento({ msg, connection = 'online', plegado }: { msg: ChatMessage; connection?: Conexion; plegado?: TurnoPlegado }) {
  const { abierto, alternar } = usePliegue(msg)
  const id = useId()
  const vivo = !!msg.streaming
  const motivo = useMotivoEspera(msg)
  const quieto = enEspera(msg, connection, motivo)
  const turno = useMemo(() => plegado ?? plegarTurno(msg), [msg, plegado])
  const { pasos, filas } = useMemo(() => actividadPublica(turno.trabajo, vivo), [turno, vivo])
  const hayRegistro = filas.length > 0
  const compactando = vivo && msg.status === 'compacting'
  const espera = useEsperaExplicada(vivo && !compactando && !quieto && !msg.thinking && !pasos.length && !msg.content)
  const hayPasos = pasos.length > 0
  if (!vivo && !hayRegistro && !msg.todos?.length && !msg.tasks?.length) return <LineaDelegados msg={msg} />
  const etiqueta = vivo ? etiquetaViva(msg, connection, pasos, turno.respuesta, motivo) : etiquetaPliegue(msg)
  return (
    <div className={h.rastro} data-rastro data-rastro-vivo={vivo ? msg.id : undefined} data-chat-activity="" data-tts-exclude>
      {(vivo || hayRegistro) && <button type="button" className={`${h.abrir} ${h.abrirVivo} ${h.filaViva}`}
        data-linea-viva={vivo ? msg.id : undefined} data-pliegue={!vivo ? '' : undefined}
        aria-expanded={hayRegistro ? abierto : undefined} aria-controls={hayRegistro && abierto ? id : undefined}
        disabled={!hayRegistro} onClick={alternar}
        title={hayRegistro ? (abierto ? tr('Ocultar detalles') : tr('Ver detalles')) : undefined}>
        {vivo && (compactando ? <Hilo vivo={!quieto} desde={msg.compactandoDesde} /> : <span className={h.giro} data-quieto={quieto ? '' : undefined} aria-hidden />)}
        <span className={h.linea} data-espera={motivo ?? undefined} role="status" aria-live="polite" aria-atomic="true"><span key={etiqueta}>{etiqueta}</span></span>
        {hayPasos && <Cuenta pasos={pasos} />}
        {/* En espera el reloj cuenta desde que enviaste: es lo que llevas esperando. */}
        {vivo && <span className={h.fijaMeta} data-reloj-espera={motivo ?? undefined}><RelojTurno inicio={inicioTurno(msg)} inmediato={pasos.length > 0 || !!motivo} /></span>}
        {hayRegistro && <ChevronRight aria-hidden className={h.flecha} />}
      </button>}
      {abierto && hayRegistro && <Registro msg={msg} filas={filas} id={id} />}
      {!!msg.todos?.length && (!hayPasos || abierto) && <TodoListWidget todos={msg.todos} />}
      {vivo && <EncargosEnVivo msg={msg} />}
      {espera && <p role="status" data-espera-explicada className="-mt-1 mb-2 text-[12px] text-muted">{tr(espera.texto)}{espera.reintentar && <> <BotonReintentar className="ml-1 align-baseline" /></>}</p>}
      {!msg.tasks?.some(esViva) && <LineaDelegados msg={msg} />}
      {!!msg.tasks?.length && <AgentTaskCards tasks={msg.tasks} />}
    </div>
  )
}

/**
 * Línea de estado FIJA sobre el composer mientras Levy trabaja (qué hace · N pasos · tiempo). Solo aparece cuando la
 * línea viva del turno está fuera de la vista (Daniel subió en el hilo); tocarla lleva de vuelta al turno. Se mide la
 * línea viva misma, no el bloque del turno: un turno abierto y largo nunca está «a la mitad en pantalla» y antes la fija
 * salía aunque la línea viva se viera (lib/turno-vivo · mostrarLineaFija). Mientras no se ha medido, no se pinta.
 * `siempre` la deja visible (laboratorio).
 */
export function LineaFija({ msg, connection = 'online', siempre = false }: { msg: ChatMessage | null | undefined; connection?: Conexion; siempre?: boolean }) {
  const vivo = !!msg && msg.role === 'assistant' && !!msg.streaming
  const motivo = useMotivoEspera(msg)
  const [medida, setMedida] = useState<{ id: string; visible: boolean } | null>(null)
  const idTurno = msg?.id
  const aLaVista = medida && medida.id === idTurno ? medida.visible : null
  useEffect(() => {
    setMedida(null)
    if (!vivo || !idTurno || siempre || typeof IntersectionObserver === 'undefined') return
    let io: IntersectionObserver | null = null
    let el: Element | null = null
    // La línea viva del turno puede montarse después (mensaje perezoso): se busca hasta encontrarla.
    const buscar = () => {
      const nuevo = document.querySelector(`[data-linea-viva="${CSS.escape(idTurno)}"]`)
      if (nuevo === el) return
      io?.disconnect(); el = nuevo
      if (!el) { setMedida(null); return }
      io = new IntersectionObserver(entries => setMedida({ id: idTurno, visible: entries[entries.length - 1].isIntersecting }), { threshold: 0 })
      io.observe(el)
    }
    buscar()
    const t = window.setInterval(buscar, 1500)
    return () => { window.clearInterval(t); io?.disconnect() }
  }, [vivo, idTurno, siempre])
  if (!msg || !mostrarLineaFija({ vivo, lineaVivaALaVista: aLaVista, siempre })) return null
  const turno = plegarTurno(msg)
  const pasos = registroPublico(turno.trabajo, true)
  const etiqueta = etiquetaViva(msg, connection, pasos, turno.respuesta, motivo)
  const quieto = enEspera(msg, connection, motivo)
  const irAlTurno = () => document.querySelector(`[data-linea-viva="${CSS.escape(msg.id)}"]`)?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  return (
    <button type="button" className={h.fija} onClick={irAlTurno} data-linea-fija data-tts-exclude title={tr('Levy: {estado}. Ir al turno', { estado: etiqueta })}>
      {msg.status === 'compacting' ? <Hilo vivo={!quieto} desde={msg.compactandoDesde} /> : <span className={h.giro} data-quieto={quieto ? '' : undefined} aria-hidden />}
      <span className={h.linea}>{etiqueta}</span>
      {pasos.length > 0 && <Cuenta pasos={pasos} />}
      <span className={h.fijaMeta}><RelojTurno inicio={inicioTurno(msg)} inmediato={pasos.length > 0 || !!motivo} /></span>
    </button>
  )
}

/** El journal ya tiene el turno (trabajando o en espera) y esta pantalla aún se engancha: se dice, en vez de dejar el hilo mudo. */
export function LineaReenganche({ inicio, motivo }: { inicio?: number; motivo?: MotivoEspera }) {
  return (
    <div className={h.fija} style={{ cursor: "default" }} role="status" aria-live="polite" data-linea-reenganche data-tts-exclude>
      <span className={h.giro} data-quieto={motivo ? '' : undefined} aria-hidden />
      <span className={h.linea}>{motivo ? tituloEspera(motivo) : tr('Levy está trabajando · reconectando')}</span>
      {inicio !== undefined && <span className={h.fijaMeta}><RelojTurno inicio={inicio} inmediato={!!motivo} /></span>}
    </div>
  )
}
