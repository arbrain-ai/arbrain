/**
 * Una sola fuente para «qué corre en el Studio» (unificado, 1 oct 2026).
 *
 * La vista «trabajos» del chat y el panel derecho (En curso y Taller) leen la MISMA
 * respuesta de `/api/cabina/trabajos` → agent-server `trabajos()`: el motor de Arbrain
 * cuando responde y el gate de SFTerm como respaldo (`fuente` lo dice), más las tareas
 * internas de los turnos de Levy (subagentes del SDK y comandos en segundo plano).
 * Aquí viven los tipos y las reglas de lectura que comparten; ninguna de las dos
 * superficies decide por su cuenta qué es un agente o en qué estado está.
 */
import { tr, trMarca } from '@/shared/i18n'

export interface Subagente { evaluacionDe?: number; nombreEvaluado?: string; id: number; nombre: string; harness: string; encargo: string; cwd: string; creado: string; modelo?: string; /** Esfuerzo PEDIDO (lo medido va en `Conversacion.coherencia`). */ esfuerzo?: string; tokens?: number | null; permisos?: 'bypass' | 'auto' | 'acceptEdits'; entrega?: 'entregado' | 'pendiente' | 'falló'; entregaNota?: string
  /** Conversación del chat desde la que Levy lo lanzó (3 oct 2026); null o ausente = «Sin conversación». */
  origen?: string | null
  /** ISO: el dueño lo dio por «Recibido» desde el Taller (11 nov 2026). Sale de su grupo y queda en «Recibidos». */
  recibido?: string
  /** Pregunta abierta que vio el servidor (caja con «?», AskUserQuestion o permiso, 5 oct 2026): es de Levy. */
  pregunta?: { texto: string; tipo: 'dialogo' | 'pregunta'; desde: number }
  /** Su pregunta no llegó a ninguna conversación de Levy (23 dic 2026): el motivo. */
  sinCoordinador?: string
  rescatado?: string
  /** Veredicto del juez separado sobre su último turno (agent-server `cabina/juez.ts`, 27 oct 2026). */
  juicio?: Juicio
  /** De dónde salieron modelo y esfuerzo y contra qué se validaron (agent-server `cabina/catalogo-delegar.ts`). */
  eleccion?: string
  /** Su propio worktree con su rama, o la carpeta pedida (agent-server `cabina/aislamiento.ts`, 29 oct 2026). */
  aislamiento?: 'worktree' | 'carpeta'
  rama?: string
  /** Perfil de permisos (agent-server `cabina/perfiles.ts`, 29 oct 2026): total, codigo o lectura. Sin campo = total. */
  perfil?: 'total' | 'codigo' | 'lectura'
  /** El CLI no acepta la guardia: corre sin lista negra. */
  sinGuardia?: boolean
  /** Plan versionado del que salió (agent-server `cabina/plan.ts`): ruta en el repo y commit aprobado. */
  plan?: { ruta: string; commit: string | null } }
/** Plan de encargo por correr (agent-server `cabina/plan.ts`, 29 oct 2026). */
export interface PlanPendiente { ruta: string; abs: string; nombre: string; harness: string; perfil: 'total' | 'codigo' | 'lectura'; propuesto: string | null; resumen: string }
/** Lo pedido contra lo que el CLI reportó que corre (agent-server `cabina/harness/coherencia.ts`, 29 oct 2026). */
export interface ValorCoherencia { pedido: string | null; efectivo: string | null; estado: 'coincide' | 'distinto' | 'sin-medir' | 'default' }
export interface Coherencia { modelo: ValorCoherencia; esfuerzo: ValorCoherencia; desajuste: string | null }
/** Lo que cambió en su rama desde main (lo guardado y lo que aún no guarda). */
export interface CambiosRama { rama: string; mas: number; menos: number; archivos: number }
export type Veredicto = 'cumple' | 'no-cumple' | 'no-verificable' | 'sin-dod'
export interface Juicio { veredicto: Veredicto; razon: string; en: string; turno?: number; modelo?: string }
/** Columna del tablero con su latido medido (agent-server `cabina/tablero.ts`): proceso vivo y última escritura. */
export type Columna = 'trabajando' | 'te-espera' | 'listo' | 'falló' | 'murió' | 'detenido'
export interface EstadoTablero {
  /** Solo para el turno detenido explícitamente. Sin código si nunca llegó la salida. */
  detencion?: { turno: number; codigo: number | null; diagnostico?: string }
  columna: Columna; motivo: string; latido: { ultimaEscritura: number | null; procesoVivo: boolean; edadMs: number | null; umbralMs: number }
  /** Su último paso en humano («Corriendo las pruebas»), de su última herramienta; el servidor viejo no lo manda. */
  paso?: string
  /** ms epoch en que empezó su turno actual. */
  desde?: number
}
export interface Mensaje { rol: 'user' | 'assistant'; texto: string; herramientas: string[] }
export interface Conversacion { harness: string; modelo: string | null; esfuerzo?: string | null; coherencia?: Coherencia; ctxPct: number | null; ctxVentana?: number | null; turno: 'trabajando' | 'terminado' | null; pregunta: boolean; tokens: number | null; mensajes: Mensaje[]; titulo: string | null; error?: string }
export type EstadoTerminal = 'trabajando' | 'esperando' | 'terminal'
/** Los agentes que un subagente lanzó y siguen trabajando (server/src/cabina/hijos.ts, 2 dic 2026). Solo llega con
 *  alguno abierto y su proceso vivo; los otros arneses no lo traen. `desde` = ms epoch estimado de su arranque. */
export interface HijoVista { id: string; modelo?: string; descripcion: string; tipo: string | null; fondo: boolean; actividad: string | null; desde: number; propios: number }
export interface HijosResumen { trabajando: number; terminados: number; fallaron: number; lista: HijoVista[] }
export interface Terminal { id: number; pid?: number; titulo: string; cwd: string; proc: string; estado: EstadoTerminal; actividad: string | null; ultimaAccion: string | null; ultimas: string[]; origen?: 'motor' | 'sfterm-ptyd' | 'sin-pantalla'; soloLectura?: boolean; conversacion?: Conversacion; subagente?: Subagente; tablero?: EstadoTablero; cambios?: CambiosRama; hijos?: HijosResumen }
export interface Servidor { puerto: number; proceso: string; nombre: string }
export type AreaServicio = 'Casa' | 'Voz' | 'Salud' | 'Arbrain' | 'Levy' | 'Túneles' | 'Datos' | 'Manos' | 'Apps'
/** `nombre`/`area` en palabras de dueño (5 oct 2026); con falla, `explicacion` en español llano, `menor` = su app sí corre, `detalle` = última línea del log. */
export interface Servicio { label: string; pid: number | null; estado: 'corriendo' | 'programado' | 'falló'; codigo: number | null; nombre?: string; area?: AreaServicio; explicacion?: string; menor?: boolean; detalle?: string }
/** Un proceso que escucha, con su dueño (agent-server `cabina/procesos.ts`, 5 oct 2026). Solo `huerfano` se puede apagar. */
export type ClaseProceso = 'sistema' | 'casa' | 'conversacion' | 'huerfano' | 'oculto'
export interface DuenoProceso { tipo: 'agente' | 'sesion' | 'levy' | 'terminal' | 'worktree' | 'nadie'; nombre: string; conversacion?: string; sesion?: string; vivo: boolean; ultimaSenal?: string }
export interface Proceso { pid: number; puertos: number[]; nombre: string; que?: string; clase: ClaseProceso; area?: AreaServicio; dueno?: DuenoProceso; razon?: string; desde: string; web: boolean; publicado?: boolean; firma: string }
export interface Motor { pid: number; relevos: number; propias: number; adoptadas: number; sfterm: 'enlazado' | 'desconectado' | 'sin adopción'; soloLectura: boolean; desde: string }
/** `tokens.max` llega `null` cuando el motor corre sin tope diario local (JSON convierte Infinity en null). */
export interface Topes { paralelo: { vivos: number; max: number }; tokens: { hoy: number; max: number | null; sinMedir: number } }
/** Un tope solo se dibuja como barra si es un número finito y positivo; si no, no hay porcentaje que mostrar. */
export const topeFinito = (max: unknown): max is number => typeof max === 'number' && Number.isFinite(max) && max > 0
export const tokensCortos = (n: number) => n >= 1_000_000 ? `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)} M` : n >= 1000 ? tr('{n} mil', { n: Math.round(n / 1000) }) : String(n)
/** Consumo de tokens de hoy: «n de max» con tope finito; consumo y «sin tope diario local» sin él. */
export function textoTokensHoy(t: { hoy: number; max: number | null; sinMedir: number }) {
  const base = topeFinito(t.max)
    ? tr('{n} de {max}', { n: tokensCortos(t.hoy), max: tokensCortos(t.max) })
    : tr('{n} consumidos · sin tope diario local', { n: tokensCortos(t.hoy) })
  return base + (t.sinMedir ? ` · ${tr('{n} sin medir', { n: t.sinMedir })}` : '')
}
export type TipoInterna = 'subagente' | 'comando' | 'workflow' | 'otra'
export type EstadoInterna = 'trabajando' | 'completada' | 'falló' | 'detenida'
export interface TareaInterna {
  id: string; tipo: TipoInterna
  /** El título: la tarea con la que Levy lanzó al agente (el daemon no la reescribe con la última acción). */
  descripcion: string; detalle?: string; estado: EstadoInterna; segundoPlano?: boolean; desde: string; actualizado: string; fin?: string
  /** Lo que hace ahora según el SDK, en inglés («Running Typecheck arbrain»): pista para `actividadLegible`, no título. */
  actividad?: string
  resumen?: string; ultimaHerramienta?: string; tokens?: number; usos?: number; duracionMs?: number
  /** Id del modelo y tokens en contexto leídos de la transcripción del agente; ausentes si no hay transcripción. */
  modelo?: string; contexto?: number
  salida?: string; conversacion: string; turno: string; nota?: string
  /** Id de la tarea-subagente que la lanzó (SDK `parent_task_id`, 14 oct 2026). Ausente = hilo principal de Levy o registro viejo. */
  padre?: string
}
/** Proceso = un comando en segundo plano (14 oct 2026, Daniel: «muchos son procesos de la terminal… debería decir X agentes
 *  y Y procesos»). No conversa ni gasta tokens: se cuenta aparte y se muestra bajo el agente que lo lanzó. */
export const esProceso = (t: Pick<TareaInterna, 'tipo'>) => t.tipo === 'comando'
export interface Trabajos { errorMisiones?: boolean; misiones?: import('./misiones').Mision[]; fuente?: 'motor' | 'sfterm-gate' | 'ninguna'; sfterm: boolean; motor?: Motor; topes?: Topes; internas?: TareaInterna[]; terminales: Terminal[]; servidores: Servidor[]; servicios: Servicio[]; procesos?: Proceso[]; planes?: PlanPendiente[]; preparando?: Preparando[]; leidoEn: string; error?: string }
/** Un `delegar` que todavía crea su copia y no nace (agent-server `cabina/preparando.ts`, 2 nov 2026). */
export interface Preparando { clave: string; nombre: string; harness: string; desde: string; origen: string | null; aislamiento: 'worktree' | 'carpeta' | null }
/** Lo que el daemon lee de la transcripción de un subagente (`DetalleSubagente` en `arbrain/server/src/cabina/internos.ts`). */
export interface DetalleSubagente {
  encargo?: string; modelo?: string; contexto?: number
  /** Sus últimos mensajes de texto, del más viejo al más nuevo. */
  dicho: string[]
  /** Su último mensaje de texto: el informe final cuando ya terminó. */
  final?: string
  herramientas: { nombre: string; n: number }[]; usos: number
  acciones: { herramienta: string; objetivo?: string }[]
  parcial?: boolean
}
export interface Salida { id: string; descripcion: string; estado: EstadoInterna; texto: string; fuente: 'archivo' | 'resultado' | 'resumen'; detalle?: DetalleSubagente }

/** Una URL por nivel de detalle: la vista y el panel con las mismas líneas comparten lectura (useFuente). */
export const urlTrabajos = (lineas = 6) => `/api/cabina/trabajos?lineas=${lineas}`
/** La lectura LIGERA (14 dic 2026, datos del iPhone): misma forma, solo lo que decide estado (quién trabaja, quién pregunta,
 *  de qué conversación, columna y latido); sin encargos, mensajes, pantallas, servidores ni servicios, y sin los encargos de
 *  hace más de un día que nada cuenta (agent-server `cabina/trabajos-ligero.ts`). ~2.5 KB gzip contra ~59 KB. Para los
 *  sondeos que solo cuentan: el punto del chat, la píldora de agentes, el botón del panel y la tarjeta de tareas del turno.
 *  Lo que pinta textos (el Taller, la vista «trabajos») sigue con `urlTrabajos`. */
export const URL_TRABAJOS_LIGERO = '/api/cabina/trabajos?ligero=1'
export const urlSalida = (id: string, lineas = 80) => `/api/cabina/salida?tarea=${encodeURIComponent(id)}&lineas=${lineas}`

const HARNESS = /^(claude|codex|opencode|qwen|gemini|crush|pi|node)$/i
/** Agente = algo que conversa: lo lanzó Levy, el lector encontró su conversación, su TUI
 *  trabaja o espera, o corre un harness conocido. Lo demás es una shell. */
export const esAgente = (t: Terminal) => !!t.subagente || !!t.conversacion || t.estado !== 'terminal' || HARNESS.test(t.proc)
/** «Te pregunta algo» manda sobre «terminó»: el lector ve si el turno acabó en pregunta, y el servidor ve los
 *  diálogos (AskUserQuestion, permisos) de los subagentes de Levy, que dejan el turno «trabajando». */
export const detenidoPorLevy = (t: Terminal) => t.tablero?.columna === 'detenido' ||
  (t.tablero?.columna === 'murió' && !!t.tablero.detencion)
export const preguntaAlgo = (t: Terminal) => !detenidoPorLevy(t) && (!!t.conversacion?.pregunta && t.estado === 'esperando' || !!t.subagente?.pregunta)
/** La pregunta de un subagente es de Levy, nunca del dueño (23 dic 2026): si la decisión le toca, Levy se la pregunta en el
 *  chat. «Te pregunta» queda para las sesiones que él abrió. */
export const esperaALevy = (t: Terminal) => !!t.subagente && preguntaAlgo(t)
/** …y ninguna conversación de Levy la tiene: hay que pasársela a una. */
export const preguntaSuelta = (t: Terminal) => esperaALevy(t) && !!t.subagente?.sinCoordinador
export const estadoEnPalabras = (t: Terminal) => detenidoPorLevy(t) ? tr('Levy detuvo el paso') : preguntaSuelta(t) ? tr('Pregunta sin atender') : esperaALevy(t) ? tr('Le preguntó a Levy') : preguntaAlgo(t) ? tr('Te pregunta algo') : t.estado === 'trabajando' ? tr('Trabajando') : t.estado === 'esperando' ? tr('Terminó') : tr('Terminal lista')
/** Lo último que dijo el agente según su conversación real (no la pantalla). */
export const ultimaRespuesta = (t: Terminal) => t.conversacion ? [...t.conversacion.mensajes].reverse().find(m => m.rol === 'assistant' && m.texto) ?? null : null

/** Una línea de pantalla en palabras: sin el árbol del TUI («└ Running…»), sin el reloj
 *  («(15s · timeout 10m)», «(ctrl+o to expand)») y sin las preguntas del propio CLI
 *  («How is Claude doing this session?»), que no son lo que hace el agente. */
const RUIDO_CLI = /How is Claude doing this session|^\s*(Tip:|\? for shortcuts)|bypass permissions on|accept edits on/i
export function lineaLimpia(a: string | null | undefined): string | null {
  if (!a || RUIDO_CLI.test(a)) return null
  const l = a.replace(/[└├│⎿─┌┐┘┬┴]+/g, ' ').replace(/\s*\((?:\d+\s*[sm]\b|ctrl\+o|esc )[^)]*\)\s*$/i, '').replace(/\s+/g, ' ').trim()
  return l.length >= 3 ? l : null
}

export const ESTADO_INTERNA: Record<EstadoInterna, string> = { trabajando: trMarca('Trabajando'), completada: trMarca('Terminó'), 'falló': trMarca('Falló'), detenida: trMarca('Detenida') }
export const hoyMx = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' })
export const esDeHoy = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' }) === hoyMx()

/** Lo que trabaja para Daniel ahora, corra donde corra (terminal del motor, SFTerm o un turno de Levy). */
/** `agentes` = sesiones y subagentes (conversan, gastan tokens); `procesos` = comandos en segundo plano; `total` = algo trabaja. */
export function trabajandoAhora(d: Trabajos | undefined) {
  if (!d) return { agentes: 0, procesos: 0, total: 0 }
  const vivas = (d.internas ?? []).filter(t => t.estado === 'trabajando')
  const procesos = vivas.filter(esProceso).length
  const agentes = (d.terminales ?? []).filter(t => esAgente(t) && !t.subagente?.evaluacionDe && t.estado === 'trabajando').length + vivas.length - procesos
  return { agentes, procesos, total: agentes + procesos }
}

/** Lo que trabaja para UNA conversación (5 oct 2026, Daniel: «solo los agentes de esta conversación»): los agentes que
 *  Levy lanzó desde ella (`subagente.origen`) y los subagentes internos de sus turnos. Los ids pueden venir con `sdk:`. */
export function trabajandoEn(d: Trabajos | undefined, conversacion: string | null | undefined): number {
  if (!d || !conversacion) return 0
  const id = (x: string | null | undefined) => (x ?? '').replace(/^sdk:/, '')
  const esta = id(conversacion)
  const agentes = (d.terminales ?? []).filter(t => t.estado === 'trabajando' && !t.subagente?.evaluacionDe && id(t.subagente?.origen) === esta).length
  // Solo agentes: los comandos en segundo plano son procesos de esos agentes, no agentes (14 oct 2026).
  const internas = (d.internas ?? []).filter(t => t.estado === 'trabajando' && !esProceso(t) && id(t.conversacion) === esta).length
  return agentes + internas
}

/** De dónde salió la lectura, para decirlo en una línea. */
export function fuenteEnPalabras(d: Trabajos, cliente = false): string {
  // Edición cliente (29 oct 2026): sus subagentes los lee su propia Arbrain; no hay motor, SFTerm ni Studio.
  if (cliente) return tr('tu Arbrain')
  if (d.fuente === 'motor') return tr('motor de Arbrain')
  if (d.fuente === 'sfterm-gate') return tr('terminal de respaldo (el motor no respondió)')
  if (d.fuente === 'ninguna') return tr('sin terminales: ni el motor ni el respaldo respondieron')
  return d.sfterm ? tr('terminal de respaldo') : tr('sin terminales')
}
/** Dónde vive una terminal, para la ficha. */
export const dondeVive = (t: Terminal) => t.origen === 'sin-pantalla' ? tr('Proceso propio, sin pantalla') : t.origen === 'motor' ? tr('Motor de Arbrain') : t.origen === 'sfterm-ptyd' ? tr('Abierta en SFTerm, la lleva el motor') : 'SFTerm'
