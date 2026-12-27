/**
 * El tablero de agentes por estado (27 oct 2026, BRECHA §2 y 1:3:1 #2 opción B; ronda 2 con el crítico ciego). Puro,
 * sin React ni red.
 *
 * Un renglón por subagente que Levy lanzó con `delegar`, en cinco estados: te espera, trabajando, listo para revisar,
 * falló y murió. El estado lo decide el agent-server con hechos medidos (`tablero`: proceso vivo y última escritura de
 * su bitácora). Los subagentes viejos de pantalla no traen `tablero`: se leen con la regla de siempre.
 *
 * Ronda 2: cada renglón dice en español qué está haciendo (su último paso, sin llamar a un modelo), cuánto lleva y,
 * al terminar, qué entregó y qué dijo el juez. «Ahora» junta lo que trabaja o necesita algo; «Hecho», lo terminado.
 *
 * Ronda 3 (crítico ciego: «el de X se contradice en sus números»): UNA sola fuente de conteo. El tablero junta todo lo
 * que es un agente (encargos de Levy, tareas internas de sus turnos y sesiones abiertas por ti) y `cuentas()` es lo único
 * que leen el encabezado del Taller, la pestaña «Agentes», «Ahora», «Hecho», sus grupos y la píldora del chat.
 * Regla de tiempo (`VENTANA_MS`, 24 h): «Ahora» muestra lo abierto con proceso vivo (te espera, trabajando) y lo que
 * dio señal en las últimas 24 h; lo terminado reciente va a «Hecho»; lo terminado hace más de 24 h y lo abierto sin
 * proceso ni señal en 24 h (28 oct), al pliegue «Anteriores», que no suma a ninguna pestaña. Los comandos en segundo plano no son agentes: van en sus pliegues («En segundo plano» y «Comandos
 * terminados») con su propia cuenta (el viejo «Terminados hoy 82» eran 82 comandos, no agentes).
 *
 * Ronda 4 (crítico ciego: «agrupa por estado de forma más limpia, y aquí hay demasiadas categorías técnicas»): tres
 * grupos visibles, en palabras de quien no programa. «Te espera» junta lo que se detuvo esperando algo (una pregunta, que
 * si es de un encargo la contesta Levy desde el 23 dic 2026; algo que no pudo terminar; algo que se detuvo); «Trabajando»; «Listo», con el veredicto del juez. Lo demás (comandos en
 * segundo plano, tareas rápidas de Levy, comandos terminados y lo de hace más de 24 h) va plegado en «Más actividad».
 * Las cinco columnas del spec siguen en el modelo (y «murió» se sigue detectando); solo cambia cómo se nombran. El
 * detalle técnico (código de salida, modelo, latido) vive tras «Ver detalles».
 *
 * Recibido (11 nov 2026, Daniel: «un botón de palomita como recibido… para que no se acumulen»): un encargo terminado que
 * el dueño marcó sale de su grupo y va a «Recibidos», dentro de «Más actividad». Si después vuelve a trabajar (un turno
 * nuevo escribe en su bitácora después de la marca), regresa solo a su grupo: la marca vale para lo que ya vio.
 */
import { terminalesConOrigen } from './origen-trabajos'
import { detenidoPorLevy, esAgente, esProceso, preguntaAlgo, preguntaSuelta, ultimaRespuesta, type CambiosRama, type Coherencia, type Columna, type EstadoTablero, type HijosResumen, type Juicio, type Preparando, type TareaInterna, type Terminal, type Trabajos, type Veredicto } from './trabajos-modelo'
import { agenteTerminado, resumenInterna, resumenTerminal, unaLinea } from './terminados'
import { actividadLegible, tituloLegible } from './internas-lectura'
import { modelDisplayName } from '../chat/stores/model-store'
import { localeIntl, tr, trMarca, trn } from '@/shared/i18n'

export type { Columna }
// Solo las columnas de la vista por conversación. Las detenciones van al historial.
export const ORDEN_COLUMNAS: Columna[] = ['te-espera', 'trabajando', 'listo', 'falló', 'murió']
/** Cómo se nombra cada estado del modelo. «Falló» y «murió» existen en el modelo; en pantalla se dicen como lo que te toca. */
export const COLUMNA: Record<Columna, { titulo: string; singular: string; plural: string }> = {
  detenido: { titulo: trMarca('Detenido por Levy'), singular: trMarca('detenido'), plural: trMarca('detenidos') },
  'te-espera': { titulo: trMarca('Te pregunta algo'), singular: trMarca('te pregunta algo'), plural: trMarca('te preguntan algo') },
  trabajando: { titulo: trMarca('Trabajando'), singular: trMarca('trabajando'), plural: trMarca('trabajando') },
  listo: { titulo: trMarca('Listo'), singular: trMarca('listo'), plural: trMarca('listos') },
  'falló': { titulo: trMarca('No pudo terminar'), singular: trMarca('no pudo terminar'), plural: trMarca('no pudieron terminar') },
  'murió': { titulo: trMarca('Se detuvo sin terminar'), singular: trMarca('se detuvo'), plural: trMarca('se detuvieron') },
}

/** Los tres grupos visibles (ronda 4). «Te espera» = todo lo que necesita una decisión tuya. */
export type Grupo = 'te-espera' | 'trabajando' | 'listo'
export const ORDEN_GRUPOS: Grupo[] = ['te-espera', 'trabajando', 'listo']
export const GRUPO: Record<Grupo, string> = { 'te-espera': trMarca('Te espera'), trabajando: trMarca('Trabajando'), listo: trMarca('Listo') }
export const GRUPO_DE: Record<Columna, Grupo | 'mas'> = { detenido: 'mas', 'te-espera': 'te-espera', 'falló': 'te-espera', 'murió': 'te-espera', trabajando: 'trabajando', listo: 'listo' }
/** Los renglones de un grupo, en orden de urgencia: primero las preguntas, luego lo que no pudo terminar, luego lo detenido. */
export function filasDeGrupo(t: Tablero, g: Grupo): FilaTablero[] {
  return ORDEN_COLUMNAS.filter(c => GRUPO_DE[c] === g).flatMap(c => t[c])
}

/** El veredicto del juez en palabras de dueño: qué pasó y, si hace falta, qué te toca. Sin siglas. */
export const VEREDICTO: Record<Veredicto, string> = { cumple: trMarca('Cumple lo pedido'), 'no-cumple': trMarca('Le faltó algo · revísalo'), 'no-verificable': trMarca('No se pudo comprobar · revísalo tú'), 'sin-dod': trMarca('Revísalo tú') }
/** Por qué el juez dijo lo que dijo, para el título del veredicto (sin «DoD» ni «criterio»). */
export const VEREDICTO_POR_QUE: Record<Veredicto, string> = {
  cumple: trMarca('Otro agente, que no vio el trabajo, revisó la entrega contra lo pedido.'),
  'no-cumple': trMarca('Otro agente, que no vio el trabajo, revisó la entrega y le faltó algo de lo pedido.'),
  'no-verificable': trMarca('Otro agente no pudo comprobar la entrega con lo que dejó.'),
  'sin-dod': trMarca('El encargo no decía cuándo estaba terminado: nadie lo pudo comprobar por ti.'),
}
/** Lo que se lee mientras el juez no revisa el turno. */
export const SIN_REVISAR = trMarca('Por revisar')

/** Por qué no pudo terminar, en palabras de dueño. El texto técnico se queda en «Ver detalles». */
const RAZONES: [RegExp, string][] = [
  [/encargo nunca le llegó/i, trMarca('el encargo no le llegó')],
  [/\b(vitest|jest|pytest|tests?|pruebas?)\b/i, trMarca('falló al probar')],
  [/\b(typecheck|tsc|compila\w*)\b/i, trMarca('el código no compila')],
  [/\b(build|construi\w*)\b/i, trMarca('falló al armar la app')],
  [/ENOSPC|espacio en disco|no space|disk full/i, trMarca('se quedó sin espacio en disco')],
  [/llave|api key|\btoken\b|\b40[13]\b|unauthori[sz]ed|venci[óo]/i, trMarca('una llave de acceso venció o no sirve')],
  [/ECONN|ETIMEDOUT|network|sin conexión|timeout/i, trMarca('no pudo conectarse')],
]
export function razonHumana(texto: string | null | undefined): string {
  const s = texto ?? ''
  for (const [re, r] of RAZONES) if (re.test(s)) return tr(r)
  return tr('algo salió mal')
}

/** Ventana de «reciente»: lo terminado hace más de esto sale de los grupos y va a «Anteriores» (dentro de «Más actividad»). */
export const VENTANA_MS = 24 * 3_600_000

/** La columna de una terminal de Levy: la del servidor si la trae; si no, la regla de siempre (pantalla del motor). */
export function columnaDe(t: Terminal): Columna {
  if (detenidoPorLevy(t)) return 'detenido'
  if (t.tablero) return t.tablero.columna
  if (preguntaAlgo(t)) return 'te-espera'
  if (t.estado === 'trabajando') return 'trabajando'
  if (t.conversacion?.error) return 'falló'
  return 'listo'
}

/** Lo que entregó un encargo terminado: un enlace, un archivo o un commit que nombró al cerrar. */
export interface Entregable { tipo: 'enlace' | 'archivo' | 'commit'; valor: string; etiqueta: string }

/** De dónde sale el renglón: un encargo de Levy (`delegar`), una tarea dentro de un turno suyo, una sesión tuya o un comando. */
export type TipoFila = 'encargo' | 'interna' | 'tuya' | 'proceso' | 'preparando'
export interface FilaTablero {
  evaluacionDe?: number
  nombreEvaluado?: string
  padre?: string
  turno?: string
  /** Número de la terminal (encargos y sesiones) o id de la tarea interna. */
  id: number | string; tipo: TipoFila; nombre: string; columna: Columna; motivo: string; harness: string; modelo: string | null
  creado: string; origen: string | null; cwd: string
  /** Qué está haciendo o qué hizo, en una frase en español. Nunca la salida cruda. */
  paso: string
  /** Lo último que dijo, en una línea (para el detalle). */
  linea: string | null
  latido: EstadoTablero['latido'] | null
  /** ms epoch en que empezó su turno actual (o cuando nació). */
  desde: number
  /** Inicio que reportó el servidor, sin suplir con la creación. */
  inicioTurno?: number
  /** ms epoch de su último hecho medido (última escritura, fin de la tarea o nacimiento): decide «reciente» o «anterior». */
  fin: number
  juicio: Juicio | null
  entregables: Entregable[]
  /** Un encargo que espera algo lo atiende Levy; «te espera» es para las sesiones que abrió el dueño. */
  conLevy: boolean
  /** Su pregunta no llegó a ninguna conversación de Levy: hay que pasársela a una. */
  suelta?: boolean
  /** Corta un paso en curso: solo si su proceso trabaja. */
  puedeDetener: boolean
  /** Lo pedido contra lo que su CLI reportó que corre (solo encargos sin pantalla). */
  coherencia: Coherencia | null
  /** Lo que cambió en su rama desde main, si trabaja en un worktree. */
  cambios: CambiosRama | null
  /** Perfil de permisos (29 oct 2026); null en lo que no es encargo. */
  perfil?: 'total' | 'codigo' | 'lectura' | null
  /** El encargo salió de un plan versionado: su ruta y el commit aprobado. */
  plan?: { ruta: string; commit: string | null } | null
  /** ms epoch en que el dueño lo marcó «Recibido»; null si no. */
  recibido?: number | null
  /** Su última respuesta completa (la que el visor resume); null si no dijo nada. */
  respuesta?: string | null
  /** Sus propios agentes trabajando (2 dic 2026): solo mientras él trabaja y tiene alguno abierto. */
  hijos?: HijosResumen | null
}

/** El perfil en palabras para el detalle del renglón. */
export const PERFIL_EN_PALABRAS = { total: trMarca('Total: sin preguntas, con la lista negra encima'), codigo: trMarca('Código: escribe solo en su carpeta'), lectura: trMarca('Lectura: no escribe fuera de /tmp ni publica') } as const

const MAYUS = (x: string) => x.charAt(0).toUpperCase() + x.slice(1)
/** Respaldo para el servidor viejo: su `ultimaAccion` viene en pasado («corrió un comando», «editó src/a.ts»). */
const PASADO: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^corrió un comando$/, () => tr('Corriendo un comando')],
  [/^editó\s*(.*)$/, m => m[1] ? tr('Editando {archivo}', { archivo: m[1].split('/').at(-1) }) : tr('Editando un archivo')],
  [/^escribió\s*(.*)$/, m => m[1] ? tr('Escribiendo {archivo}', { archivo: m[1].split('/').at(-1) }) : tr('Escribiendo un archivo')],
  [/^leyó una página$/, () => tr('Leyendo una página web')],
  [/^leyó\s*(.*)$/, m => m[1] ? tr('Leyendo {archivo}', { archivo: m[1].split('/').at(-1) }) : tr('Leyendo un archivo')],
  [/^buscó en la web$/, () => tr('Buscando en la web')],
  [/^buscó( archivos)?$/, () => tr('Buscando en el código')],
  [/^lanzó un agente$/, () => tr('Pidiendo ayuda a otro agente')],
  [/^anotó pendientes$/, () => tr('Ordenando sus pendientes')],
  // inglés del motor de pantalla: Bash(...), Read(...)
  [/^Bash\b/, () => tr('Corriendo un comando')], [/^(Edit|Write|MultiEdit)\b/, () => tr('Editando un archivo')], [/^Read\b/, () => tr('Leyendo un archivo')], [/^(Grep|Glob)\b/, () => tr('Buscando en el código')],
]
export function pasoDesdeAccion(accion: string | null | undefined): string | null {
  const a = (accion ?? '').trim()
  if (!a) return null
  for (const [re, f] of PASADO) { const m = re.exec(a); if (m) return f(m) }
  // una herramienta de MCP sin traducción («web abrir»): se dice que la usa, sin inventar qué hizo
  return /^[a-z][a-z ]{2,40}$/.test(a) ? tr('Usando {herramienta}', { herramienta: a }) : null
}

/** Qué hace o qué hizo, en español y en una frase, según su estado. */
export function pasoDe(t: Terminal, columna: Columna, conLevy: boolean): string {
  const dijo = unaLinea(ultimaRespuesta(t)?.texto) ?? unaLinea(t.ultimas.at(-1))
  if (columna === 'detenido') return tr('Levy detuvo el paso')
  if (columna === 'trabajando') return t.tablero?.paso ?? pasoDesdeAccion(t.ultimaAccion) ?? (t.tablero?.latido.ultimaEscritura == null ? tr('Arrancando') : tr('Pensando'))
  if (columna === 'te-espera') {
    if (!conLevy) return dijo ?? tr('Te hizo una pregunta')
    if (!preguntaAlgo(t)) return tr('Con Levy · {motivo}', { motivo: t.tablero?.motivo || tr('Terminó su turno') })
    if (preguntaSuelta(t)) return dijo ? tr('Pregunta sin atender: {dijo}', { dijo }) : tr('Pregunta sin atender')
    return dijo ? tr('Le preguntó a Levy: {dijo}', { dijo }) : tr('Le preguntó a Levy')
  }
  if (columna === 'falló') return tr('No pudo terminar: {razon}', { razon: razonHumana([t.conversacion?.error, t.tablero?.motivo, dijo].filter(Boolean).join(' ')) })
  if (columna === 'murió') {
    const m = t.tablero?.motivo ?? ''
    if (/nunca arrancó/i.test(m)) return tr('No llegó a arrancar')
    const callado = /no escribe nada hace (.+)$/i.exec(m)
    return callado ? tr('Dejó de dar señales hace {tiempo}', { tiempo: callado[1] }) : tr('Se detuvo sin terminar')
  }
  return dijo ?? tr('Terminó sin dejar un mensaje')
}

const URL_RE = /https?:\/\/[^\s)>\]`'"«»]+/g
const COMMIT_RE = /\bcommits?\s+`?([0-9a-f]{7,40})\b/gi
const RUTA_RE = /(?:~\/|\/(?:Users|tmp|private)\/|\b(?:docs|src|arbrain|server|tests|scripts|capturas|\.claude)\/)[\w.@+\-/]*\.[A-Za-z0-9]{1,6}\b/g
/** Enlaces, commits y rutas que nombró al cerrar, sin repetir y en el orden en que aparecen (máximo 3). */
export function entregablesDe(texto: string | null | undefined, max = 3): Entregable[] {
  const s = texto ?? ''
  const vistos = new Set<string>(), out: { i: number; e: Entregable }[] = []
  const meter = (i: number, e: Entregable) => { if (!vistos.has(e.valor)) { vistos.add(e.valor); out.push({ i, e }) } }
  for (const m of s.matchAll(URL_RE)) { const v = m[0].replace(/[.,;:]+$/, ''); meter(m.index ?? 0, { tipo: 'enlace', valor: v, etiqueta: recortarMedio(v.replace(/^https?:\/\//, '').replace(/\/$/, ''), 24) }) }
  const sinUrls = s.replace(URL_RE, u => ' '.repeat(u.length))
  for (const m of sinUrls.matchAll(COMMIT_RE)) meter(m.index ?? 0, { tipo: 'commit', valor: m[1], etiqueta: tr('Cambios guardados') })
  for (const m of sinUrls.matchAll(RUTA_RE)) { const v = m[0].replace(/[.,;:]+$/, ''); meter(m.index ?? 0, { tipo: 'archivo', valor: v, etiqueta: recortarMedio(v.split('/').at(-1) ?? v) }) }
  return out.sort((a, b) => a.i - b.i).slice(0, max).map(x => x.e)
}

export function filaDe(t: Terminal): FilaTablero {
  if (!t.subagente) return filaDeSesion(t)
  const columna = columnaDe(t)
  const s = t.subagente
  const conLevy = columna === 'te-espera'
  const cierre = columna === 'detenido' ? t.tablero?.detencion : undefined
  const detalle = cierre ? [
    cierre.codigo != null ? tr('Código de salida {codigo}', { codigo: cierre.codigo }) : tr('Sin código de salida'),
    cierre.diagnostico,
  ].filter(Boolean).join(' · ') : null
  const textoFinal = [ultimaRespuesta(t)?.texto, ...t.ultimas].filter(Boolean).join('\n')
  const desde = t.tablero?.desde ?? (Date.parse(s.creado) || Date.now())
  return {
    id: t.id, tipo: 'encargo', inicioTurno: t.tablero?.desde, ...(s.evaluacionDe && { evaluacionDe: s.evaluacionDe, nombreEvaluado: s.nombreEvaluado }), nombre: s.nombre, columna, motivo: detalle ?? t.tablero?.motivo ?? (columna === 'trabajando' ? tr('Trabajando') : columna === 'te-espera' ? tr('Le preguntó a Levy') : columna === 'falló' ? t.conversacion?.error ?? tr('Falló') : tr('Terminó su turno')),
    // el modelo que corre (lo reportó el CLI) manda sobre el pedido; si no lo reportó, el pedido
    harness: s.harness, modelo: t.conversacion?.coherencia?.modelo.efectivo ?? s.modelo ?? t.conversacion?.modelo ?? null, creado: s.creado, origen: s.origen ?? null, cwd: t.cwd,
    paso: pasoDe(t, columna, conLevy),
    linea: unaLinea(ultimaRespuesta(t)?.texto) ?? unaLinea(t.ultimas.at(-1)) ?? null,
    latido: t.tablero?.latido ?? null, desde, fin: t.tablero?.latido.ultimaEscritura ?? desde, juicio: s.juicio ?? null,
    entregables: columna === 'listo' ? entregablesDe(textoFinal) : [], conLevy, ...(preguntaSuelta(t) ? { suelta: true } : {}),
    puedeDetener: t.origen === 'sin-pantalla' && (t.estado === 'trabajando' || !!t.tablero?.latido.procesoVivo) && columna !== 'listo' && columna !== 'falló',
    coherencia: t.conversacion?.coherencia ?? null, cambios: t.cambios ?? null,
    perfil: s.perfil ?? 'total', plan: s.plan ?? null,
    recibido: s.recibido ? Date.parse(s.recibido) || null : null, respuesta: textoFinal || null,
    hijos: columna === 'trabajando' && t.hijos?.trabajando ? t.hijos : null,
  }
}

/** Margen para «volvió a trabajar después de la marca»: la bitácora puede escribir su cierre unos segundos después. */
const MARGEN_RECIBIDO_MS = 60_000
/** ¿Va en «Recibidos»? Solo un encargo que no trabaja ni pregunta y no dio señal nueva después de la marca. */
export function estaRecibido(f: Pick<FilaTablero, 'recibido' | 'columna' | 'fin'>): boolean {
  if (!f.recibido || f.columna === 'trabajando' || f.columna === 'te-espera') return false
  return f.fin <= f.recibido + MARGEN_RECIBIDO_MS
}
/** Las acciones de cierre («Recibido», «Cerrar» y «Ver resultados») van en un encargo que ya no trabaja. */
export const terminoSuEncargo = (f: Pick<FilaTablero, 'tipo' | 'columna' | 'id'>) => f.tipo === 'encargo' && typeof f.id === 'number' && f.columna !== 'trabajando' && f.columna !== 'te-espera'

/** Una sesión de agente que abriste tú (no la lanzó Levy): misma forma de renglón, sin juez ni acciones. */
export function filaDeSesion(t: Terminal): FilaTablero {
  const columna: Columna = preguntaAlgo(t) ? 'te-espera' : t.estado === 'trabajando' ? 'trabajando' : t.conversacion?.error ? 'falló' : 'listo'
  const desde = t.tablero?.desde ?? Date.now()
  return {
    id: t.id, tipo: 'tuya', nombre: t.conversacion?.titulo || t.titulo, columna, motivo: columna === 'trabajando' ? tr('Trabajando') : tr('Sesión abierta por ti'),
    harness: t.proc, modelo: t.conversacion?.modelo ?? null, creado: new Date(desde).toISOString(), origen: null, cwd: t.cwd,
    paso: columna === 'trabajando' ? pasoDesdeAccion(t.ultimaAccion) ?? tr('Trabajando') : columna === 'te-espera' ? unaLinea(ultimaRespuesta(t)?.texto) ?? tr('Te hizo una pregunta') : resumenTerminal(t),
    linea: unaLinea(ultimaRespuesta(t)?.texto) ?? null, latido: t.tablero?.latido ?? null, desde, fin: t.tablero?.latido.ultimaEscritura ?? desde,
    juicio: null, entregables: [], conLevy: false, puedeDetener: false, coherencia: null, cambios: t.cambios ?? null,
  }
}

/** Una tarea dentro de un turno de Levy (o un comando en segundo plano). Sin juez: Levy la recibe en su turno. */
export function filaDeInterna(x: TareaInterna): FilaTablero {
  const columna: Columna = x.estado === 'trabajando' ? 'trabajando' : x.estado === 'falló' ? 'falló' : x.estado === 'detenida' ? 'murió' : 'listo'
  const desde = Date.parse(x.desde) || Date.now()
  const act = actividadLegible(x)
  const nombre = tituloLegible(x)
  // La segunda línea no repite el título (muchos comandos solo traen su descripción): entonces dice cómo terminó.
  const dijo = resumenInterna(x)
  const cerro = dijo && dijo !== unaLinea(nombre) && dijo !== nombre ? dijo : columna === 'listo' ? tr('Terminó') : columna === 'falló' ? tr('No pudo terminar') : tr('Se detuvo antes de terminar')
  return {
    id: x.id, padre: x.padre, turno: x.turno, tipo: esProceso(x) ? 'proceso' : 'interna', nombre, columna,
    motivo: columna === 'trabajando' ? tr('Trabajando') : columna === 'listo' ? tr('Terminó') : columna === 'falló' ? tr('No pudo terminar') : tr('Se detuvo'),
    harness: 'claude', modelo: x.modelo ?? null, creado: new Date(desde).toISOString(), origen: x.conversacion || null, cwd: '',
    paso: columna === 'trabajando' ? (act ? MAYUS(act) : tr('Trabajando')) : cerro,
    linea: null, latido: null, desde, fin: Date.parse(x.fin ?? x.actualizado) || desde,
    juicio: null, entregables: [], conLevy: false, puedeDetener: false, coherencia: null, cambios: null,
  }
}

/**
 * El que todavía nace (2 nov 2026, Daniel: «veo que estás delegando a cuatro subagentes pero no los veo»): `delegar` crea su
 * worktree antes de registrarlo y el Taller decía «Nadie trabaja ahora». Va en «Trabajando» con el paso «Preparando su copia».
 */
export function filaDePreparando(x: Preparando): FilaTablero {
  const desde = Date.parse(x.desde) || Date.now()
  return {
    id: `preparando:${x.clave}`, tipo: 'preparando', nombre: x.nombre, columna: 'trabajando', motivo: tr('Preparando'),
    harness: x.harness, modelo: null, creado: x.desde, origen: x.origen, cwd: '',
    paso: x.aislamiento === 'worktree' ? tr('Preparando su copia del código') : tr('Preparando su carpeta'),
    linea: null, latido: null, desde, fin: desde, juicio: null, entregables: [], conLevy: false, puedeDetener: false, coherencia: null, cambios: null,
  }
}

export interface Tablero extends Record<Columna, FilaTablero[]> {
  /** Tareas internas de Levy y sesiones tuyas que terminaron en las últimas 24 h (en «Hecho», plegadas). */
  cortas: FilaTablero[]
  /** Comandos en segundo plano que siguen corriendo (en «Ahora», plegados; no son agentes). */
  procesos: FilaTablero[]
  /** Comandos que terminaron en las últimas 24 h (en «Hecho», plegados; no suman: no son agentes). */
  comandosHechos: FilaTablero[]
  /** Encargos que terminaron, fallaron o murieron hace más de 24 h (pliegue «Anteriores»; no suman a ninguna pestaña). */
  anteriores: FilaTablero[]
  /** Encargos que el dueño marcó «Recibido» (11 nov 2026): en «Más actividad», no suman a ningún grupo. */
  recibidos: FilaTablero[]
}
const abierta = (c: Columna) => c === 'te-espera' || c === 'trabajando'
/**
 * Abierta Y con vida: su proceso sigue (latido del servidor) o es de pantalla sin latido medido. Lo abierto sin proceso
 * y sin señal en 24 h no es «te espera»: es historia (28 oct 2026, Daniel vio un encargo con 21 d en Te espera; el
 * servidor lo dejaba en `te-espera` 21 días después de que su proceso terminó). Va a «Anteriores», en «Más actividad».
 */
const sigueViva = (f: FilaTablero) => abierta(f.columna) && (f.latido == null || f.latido.procesoVivo)
const vacio = (): Tablero => ({ detenido: [], 'te-espera': [], trabajando: [], listo: [], 'falló': [], 'murió': [], cortas: [], procesos: [], comandosHechos: [], anteriores: [], recibidos: [] })

/**
 * Todo lo que es un agente, por columna; lo más reciente primero. `conversacion` filtra por origen (la píldora del chat):
 * `undefined` = todos (el Taller); `null` o vacío = ninguna conversación abierta (no cuenta nada). Las sesiones tuyas no
 * tienen conversación de Levy: solo entran en el Taller.
 */
export function armarTablero(d: Trabajos | undefined, conversacion?: string | null, ahora = Date.now()): Tablero {
  const t = vacio()
  const id = (x: string | null | undefined) => (x ?? '').replace(/^sdk:/, '')
  if (conversacion !== undefined && !conversacion) return t
  const deAqui = (origen: string | null | undefined) => conversacion === undefined || id(origen) === id(conversacion)
  const reciente = (f: FilaTablero) => ahora - f.fin < VENTANA_MS
  for (const term of terminalesConOrigen(d?.terminales ?? [])) {
    if (term.subagente) {
      if (!deAqui(term.subagente.origen)) continue
      const f = filaDe(term)
      if (estaRecibido(f)) t.recibidos.push(f)
      else if (reciente(f) || sigueViva(f)) t[f.columna].push(f); else t.anteriores.push(f)
    } else if (conversacion === undefined && esAgente(term)) {
      const f = filaDeSesion(term)
      if (!agenteTerminado(term)) t[f.columna].push(f); else if (reciente(f)) t.cortas.push(f)
    }
  }
  for (const x of d?.preparando ?? []) if (deAqui(x.origen)) t.trabajando.push(filaDePreparando(x))
  for (const x of d?.internas ?? []) {
    if (!deAqui(x.conversacion)) continue
    const f = filaDeInterna(x)
    if (f.tipo === 'proceso') { if (x.estado === 'trabajando') t.procesos.push(f); else if (reciente(f)) t.comandosHechos.push(f); continue }
    if (x.estado === 'trabajando') t.trabajando.push(f)
    else if (reciente(f)) t.cortas.push(f)
  }
  const nuevo = (a: FilaTablero, b: FilaTablero) => b.desde - a.desde
  for (const c of ORDEN_COLUMNAS) t[c].sort(nuevo)
  t.detenido.sort((a, b) => b.fin - a.fin)
  t.procesos.sort(nuevo)
  for (const l of [t.cortas, t.comandosHechos, t.anteriores]) l.sort((a, b) => b.fin - a.fin)
  t.recibidos.sort((a, b) => (b.recibido ?? 0) - (a.recibido ?? 0))
  return t
}

/**
 * La única fuente de conteo (ronda 3; grupos de la ronda 4). Encabezado, pestaña «Agentes», cada grupo y la píldora leen
 * de aquí. `trabajando` = renglones de «Trabajando»; `espera` = renglones de «Te espera» (preguntas + no pudo terminar +
 * se interrumpió sin explicación); `listos` = «Listo»; `mas` = lo plegado en «Más actividad» (procesos, tareas rápidas, comandos terminados y
 * anteriores, recibidos y detenidos por Levy), que no suma a los grupos.
 */
export interface Cuentas {
  /** De lo que espera: `preguntan` = tus sesiones; `conLevy` = encargos que atiende Levy; `sueltas` = los que ninguna conversación suya tiene. */
  conLevy: number; sueltas: number
  trabajando: number; teEspera: number; preguntan: number; fallo: number; murio: number; listos: number; cortas: number
  detenidos: number; procesos: number; comandosHechos: number; anteriores: number; recibidos: number; espera: number; mas: number
}
export function cuentas(t: Tablero): Cuentas {
  const n = (c: Columna) => t[c].length
  return {
    trabajando: t.trabajando.filter(f => !f.evaluacionDe).length, teEspera: n('te-espera'), preguntan: t['te-espera'].filter(f => !f.conLevy).length,
    conLevy: t['te-espera'].filter(f => f.conLevy && !f.suelta).length, sueltas: t['te-espera'].filter(f => f.suelta).length,
    detenidos: n('detenido'), fallo: n('falló'), murio: n('murió'), listos: n('listo'), cortas: t.cortas.length, procesos: t.procesos.length, comandosHechos: t.comandosHechos.length, anteriores: t.anteriores.length, recibidos: t.recibidos.length,
    espera: n('te-espera') + n('falló') + n('murió'), mas: t.detenido.length + t.procesos.length + t.cortas.length + t.comandosHechos.length + t.anteriores.length + t.recibidos.length,
  }
}
/** El alcance lo determina la vista antes de separar los cierres. Un cierre pasa al historial
 * sin marcarlo leído, aprobarlo ni esconder preguntas y fallos. */
export function actividadTaller(d: Trabajos | undefined, ahora = Date.now()) {
  const t = armarTablero(d, undefined, ahora)
  return { actual: { ...t, listo: [] as FilaTablero[] }, terminados: t.listo }
}

export const totalTablero = (t: Tablero) => { const c = cuentas(t); return c.espera + t.trabajando.length + c.listos + c.mas }

/** Recorta un nombre largo por el centro y conserva la extensión: «taller-clar…80.png», nunca «taller-claro-1280.pn». */
export function recortarMedio(texto: string, max = 20): string {
  if (texto.length <= max) return texto
  const resto = max - 1, frente = Math.ceil(resto * 0.55)
  return `${texto.slice(0, frente)}…${texto.slice(texto.length - (resto - frente))}`
}

/** El estado de un renglón, dicho completo (lector de pantalla y detalle): lo que espera un encargo es de Levy. */
export const tituloEstado = (f: Pick<FilaTablero, 'columna' | 'conLevy' | 'suelta'>) =>
  f.columna !== 'te-espera' || !f.conLevy ? tr(COLUMNA[f.columna].titulo) : f.suelta ? tr('Pregunta sin atender') : tr('Con Levy')

/** El resumen de la píldora: «2 trabajando · 1 sin terminar · 1 listo», en el orden de lectura y solo lo que hay.
 *  Lo que no pudo terminar y lo detenido se dicen juntos («sin terminar»): los dos piden lo mismo de ti. */
export type PartePildora = 'trabajando' | 'pregunta' | 'sin-terminar' | 'listo'
export function resumenPildora(t: Tablero): { parte: PartePildora; n: number; texto: string }[] {
  const sin = t['falló'].length + t['murió'].length
  const partes: { parte: PartePildora; n: number; texto: (n: number) => string }[] = [
    { parte: 'trabajando', n: t.trabajando.filter(f => !f.evaluacionDe).length, texto: n => tr('{n} trabajando', { n }) },
    { parte: 'pregunta', n: t['te-espera'].filter(f => !f.conLevy).length, texto: n => trn(n, '{n} te pregunta algo', '{n} te preguntan algo') },
    { parte: 'sin-terminar', n: sin, texto: n => tr('{n} sin terminar', { n }) },
    { parte: 'listo', n: t.listo.length, texto: n => trn(n, '{n} listo', '{n} listos') },
  ]
  return partes.filter(p => p.n).map(p => ({ parte: p.parte, n: p.n, texto: p.texto(p.n) }))
}

export const duracion = (ms: number) => ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : ms < 86_400_000 ? `${Math.round(ms / 3_600_000)} h` : `${Math.round(ms / 86_400_000)} d`

/** Señal reciente: escribió en su bitácora hace menos de 2 min. El robot se distingue por el grosor del trazo. */
export const LATIDO_FRESCO_MS = 2 * 60_000
export function laten(f: Pick<FilaTablero, 'latido' | 'columna'>, ahora = Date.now()): boolean {
  if (f.columna !== 'trabajando') return false
  const u = f.latido?.ultimaEscritura
  return u == null ? !f.latido : ahora - u < LATIDO_FRESCO_MS
}

/** El latido en palabras: «latido hace 40 s» o «sin latido hace 25 min · proceso vivo». null sin medición. */
export function latidoEnPalabras(f: Pick<FilaTablero, 'latido' | 'columna'>, ahora = Date.now()): string | null {
  const l = f.latido
  if (!l) return null
  if (l.ultimaEscritura == null) return l.procesoVivo ? tr('proceso vivo, sin bitácora aún') : tr('sin proceso ni bitácora')
  if (!valido(l.ultimaEscritura, ahora)) return null
  const edad = Math.max(0, ahora - l.ultimaEscritura)
  const tiempo = duracion(edad)
  if (f.columna === 'trabajando' || f.columna === 'te-espera') return [edad > l.umbralMs ? tr('sin latido hace {tiempo}', { tiempo }) : tr('latido hace {tiempo}', { tiempo }), l.procesoVivo ? null : tr('proceso terminado')].filter(Boolean).join(' · ')
  return `${tr('última escritura hace {tiempo}', { tiempo })} · ${l.procesoVivo ? tr('proceso vivo') : tr('proceso terminado')}`
}

/** La señal de vida en humano para el renglón: «hace 40 s» si es reciente, «sin señales hace 8 min» si no. */
export function senal(f: Pick<FilaTablero, 'latido' | 'columna'>, ahora = Date.now()): string | null {
  const u = f.latido?.ultimaEscritura
  if (f.columna !== 'trabajando' || !valido(u, ahora)) return null
  const edad = Math.max(0, ahora - u)
  return edad < LATIDO_FRESCO_MS ? null : tr('sin señales hace {tiempo}', { tiempo: duracion(edad) })
}

type FilaConReloj = Pick<FilaTablero, 'columna' | 'desde' | 'fin'> &
  Partial<Pick<FilaTablero, 'tipo' | 'creado' | 'inicioTurno' | 'latido'>>

function intervalo(ms: number): string {
  const minutos = Math.floor(ms / 60_000)
  if (!minutos) return ms < 1000 ? '<1 s' : `${Math.floor(ms / 1000)} s`
  if (minutos < 60) return `${minutos} min`
  return `${Math.floor(minutos / 60)} h ${String(minutos % 60).padStart(2, '0')} min`
}

const valido = (t: unknown, ahora: number): t is number =>
  typeof t === 'number' && t > 0 && t <= ahora && Number.isFinite(new Date(t).getTime())

/** La API da la última escritura, no el tiempo de CPU ni la suma de turnos.
 * No usar fin ni desde de clasificación: en ausencia de datos tienen sustitutos. */
export function relojEncargo(f: FilaConReloj, ahora: number) {
  const activo = f.columna === 'trabajando'
  const origen = Date.parse(f.creado ?? '')
  const inicio = valido(origen, ahora) ? origen : null
  const turno = valido(f.inicioTurno, ahora) && (inicio == null || f.inicioTurno >= inicio) ? f.inicioTurno : null
  const tope = activo ? ahora : f.latido?.ultimaEscritura
  const hasta = valido(tope, ahora) && tope >= (turno ?? inicio ?? 0) ? tope : null
  const lapso = (t: number | null) => t != null && hasta != null ? intervalo(hasta - t) : null
  return { activo, inicio, turno, hasta, total: lapso(inicio), actual: lapso(turno) }
}

export function tiempoDe(f: FilaConReloj, ahora = Date.now()): { texto: string; titulo: string } {
  if (f.tipo === 'encargo') {
    const { total, activo } = relojEncargo(f, ahora)
    if (!total) return { texto: '—', titulo: tr('Sin duración disponible') }
    return { texto: total, titulo: activo
      ? tr('Desde el inicio, incluidas las pausas · {tiempo}', { tiempo: total })
      : tr('Hasta la última señal, incluidas las pausas · {tiempo}', { tiempo: total }) }
  }
  if (f.columna === 'trabajando') return { texto: duracion(Math.max(0, ahora - f.desde)), titulo: tr('Lleva {tiempo} en este turno', { tiempo: duracion(Math.max(0, ahora - f.desde)) }) }
  const t = duracion(Math.max(0, ahora - f.fin))
  return { texto: t, titulo: tr('Hace {tiempo}', { tiempo: t }) }
}

// ── Modelo, esfuerzo y cambios del agente (29 oct 2026, benchmark de orquestación: brechas 1, 4 y 5) ──

// Las tareas internas heredan un «claude» fijo. Solo un encargo o una sesión identifica al arnés.
export function arnesDeFila(f: Pick<FilaTablero, 'tipo' | 'harness'>): string | null {
  return f.tipo === 'encargo' || f.tipo === 'tuya' ? f.harness : null
}

/** El modelo del renglón en dos palabras («Opus 5.5»), a la vista sin abrir el detalle (17 nov 2026, Daniel: «que pueda
 *  ver el modelo que está usando… de forma sutil»). `medido`: lo reportó su CLI o su conversación; un encargo que solo
 *  trae lo pedido se pinta como pedido, nunca como medido. Un comando no corre con modelo. */
export function modeloCorto(f: Pick<FilaTablero, 'tipo' | 'modelo' | 'coherencia'>): { texto: string; medido: boolean } | null {
  if (f.tipo === 'proceso') return null
  const texto = modelDisplayName(f.modelo)
  if (!texto) return null
  const medido = f.coherencia ? f.coherencia.modelo.efectivo != null : f.tipo !== 'encargo' && f.tipo !== 'preparando'
  return { texto, medido }
}

/** El esfuerzo en palabras del detalle: lo medido se dice como medido; lo pedido sin medir, como pedido. Nunca al revés. */
export function esfuerzoEnPalabras(c: Coherencia | null): string | null {
  const e = c?.esfuerzo
  if (!e) return null
  if (e.estado === 'coincide') return tr('esfuerzo {nivel}', { nivel: e.efectivo })
  if (e.estado === 'distinto') return tr('esfuerzo {nivel} (pediste {pedido})', { nivel: e.efectivo, pedido: e.pedido })
  if (e.estado === 'sin-medir') return tr('esfuerzo {nivel} (pedido, sin medir)', { nivel: e.pedido })
  return e.efectivo ? tr('esfuerzo {nivel} (el de su configuración)', { nivel: e.efectivo }) : null
}

const NIVELES = ['low', 'medium', 'high', 'xhigh', 'max'] as const
/** «Reintentar con más esfuerzo»: un nivel arriba de lo que corrió (o se pidió). null si el CLI no recibe esfuerzo o ya está en su techo. */
export function esfuerzoReintento(f: Pick<FilaTablero, 'harness' | 'coherencia'>): string | null {
  if (f.harness !== 'claude' && f.harness !== 'codex') return null
  const actual = f.coherencia?.esfuerzo.efectivo ?? f.coherencia?.esfuerzo.pedido ?? null
  // codex no tiene max: su techo es xhigh
  const techo = f.harness === 'codex' ? 'xhigh' : 'max'
  const i = actual ? (NIVELES as readonly string[]).indexOf(actual) : 1
  if (i < 0 || i >= NIVELES.indexOf(techo)) return null
  return NIVELES[i + 1]
}

/** «+120 −8 en 4 archivos»; sin cambios aún, lo dice. */
export function cambiosEnPalabras(c: CambiosRama): string {
  if (!c.archivos) return tr('Sin cambios todavía')
  return trn(c.archivos, '+{mas} −{menos} en {n} archivo', '+{mas} −{menos} en {n} archivos', { mas: c.mas.toLocaleString(localeIntl()), menos: c.menos.toLocaleString(localeIntl()) })
}

/** Conversaciones del demo (29 oct): tres conversaciones y algo sin conversación, para ver los grupos. Títulos en
 *  `DEMO_TITULOS`; el demo nunca le pide un título a la API. */
const DEMO_ORIGEN: Record<number, string | undefined> = {
  900063: 'demo-cohorte', 900041: 'demo-cohorte', 900055: 'demo-cohorte', 900074: 'demo-cohorte',
  900052: 'demo-taller', 900054: 'demo-taller', 900085: 'demo-taller', 900107: 'demo-taller',
  900096: 'demo-masterclass', 900097: 'demo-masterclass', 900129: 'demo-masterclass',
}
export const DEMO_TITULOS: Record<string, string> = { 'demo-cohorte': 'Plan de la semana 1 de la cohorte', 'demo-taller': 'Rediseño del Taller', 'demo-masterclass': 'Página de la masterclass' }

/** Datos de ejemplo SOLO para el modo de demostración explícito (`?demo-tablero=1`, capturas). Nunca se mezclan con datos reales. */
export function demoTablero(ahora = Date.now()): Trabajos {
  const hace = (min: number) => new Date(ahora - min * 60_000).toISOString()
  const lat = (minEscritura: number | null, vivo: boolean) => ({ ultimaEscritura: minEscritura == null ? null : ahora - minEscritura * 60_000, procesoVivo: vivo, edadMs: minEscritura == null ? null : minEscritura * 60_000, umbralMs: 20 * 60_000 })
  const t = (id: number, nombre: string, estado: Terminal['estado'], tablero: EstadoTablero, extra: Partial<NonNullable<Terminal['subagente']>> = {}, dijo = '', creadoMin = id % 100): Terminal => ({
    id, titulo: nombre, cwd: `~/Developer/wt-${id}`, proc: 'claude', estado, actividad: null, ultimaAccion: null, ultimas: [], origen: 'sin-pantalla', soloLectura: true, tablero,
    conversacion: { harness: 'claude', modelo: 'claude-opus-5-5', ctxPct: null, turno: estado === 'trabajando' ? 'trabajando' : 'terminado', pregunta: false, tokens: null, titulo: null, mensajes: dijo ? [{ rol: 'assistant', texto: dijo, herramientas: [] }] : [] },
    subagente: { id, nombre, harness: 'claude', encargo: 'Ejemplo', cwd: `~/Developer/wt-${id}`, creado: hace(creadoMin), modelo: 'claude-opus-5-5', origen: DEMO_ORIGEN[id], ...extra },
  })
  const interna = (id: string, descripcion: string, estado: TareaInterna['estado'], minDesde: number, minFin: number | null, extra: Partial<TareaInterna> = {}): TareaInterna => ({
    id, tipo: 'subagente', descripcion, estado, desde: hace(minDesde), actualizado: hace(minFin ?? 0), ...(minFin != null ? { fin: hace(minFin) } : {}), conversacion: 'demo-cohorte', turno: 'demo', ...extra,
  })
  const trabajando = (id: number, nombre: string, paso: string, minEscritura: number, minDesde: number) =>
    t(id, nombre, 'trabajando', { columna: 'trabajando', motivo: 'Trabajando', latido: lat(minEscritura, true), paso, desde: ahora - minDesde * 60_000 }, {}, '', minDesde)
  const coh = (pedido: string | null, efectivo: string | null, modelo = 'claude-opus-5-5'): Coherencia => ({
    modelo: { pedido: modelo, efectivo: modelo, estado: 'coincide' },
    esfuerzo: { pedido, efectivo, estado: !pedido ? 'default' : !efectivo ? 'sin-medir' : pedido === efectivo ? 'coincide' : 'distinto' },
    desajuste: pedido && efectivo && pedido !== efectivo ? `pediste ${pedido} · corre ${efectivo}` : null,
  })
  // Un renglón en ámbar (pidió max, su CLI corre medium) y uno con sus cambios: lo que enseñan las capturas del 29 oct.
  const con = (x: Terminal, extra: Partial<Terminal>, conv: Partial<NonNullable<Terminal['conversacion']>> = {}): Terminal => ({ ...x, ...extra, conversacion: { ...x.conversacion!, ...conv } })
  return {
    fuente: 'motor', sfterm: false, servidores: [], servicios: [], leidoEn: new Date(ahora).toISOString(),
    // Planes por correr (29 oct 2026): la captura los abre en el documento; el archivo de ejemplo vive en /tmp.
    planes: [
      { ruta: 'docs/planes/2026-10-29-auditar-los-cobros-de-la-cohorte.md', abs: '/tmp/warp-ideas-demo/docs/planes/2026-10-29-auditar-los-cobros-de-la-cohorte.md', nombre: 'auditar los cobros de la cohorte', harness: 'claude', perfil: 'lectura', propuesto: hace(12), resumen: 'Cruza Polar con arbrain-ht-db y dime quién pagó, quién debe y quién tiene acceso sin pago.' },
      { ruta: 'docs/planes/2026-10-29-pagina-de-la-siguiente-cohorte.md', abs: '/tmp/warp-ideas-demo/docs/planes/2026-10-29-pagina-de-la-siguiente-cohorte.md', nombre: 'página de la siguiente cohorte', harness: 'codex', perfil: 'codigo', propuesto: hace(48), resumen: 'Arma la página de espera de la siguiente cohorte con el copy del dueño, sin publicarla.' },
    ],
    internas: [
      interna('demo-i1', 'revisar los avisos del Studio', 'trabajando', 3, null, { ultimaHerramienta: 'Read' }),
      interna('demo-p1', 'probar el servidor', 'trabajando', 2, null, { tipo: 'comando' }),
      interna('demo-p2', 'subir los cambios', 'completada', 30, 29, { tipo: 'comando', resumen: 'Cambios arriba.' }),
      interna('demo-i2', 'leer la nota del diario', 'completada', 50, 46, { resumen: 'La nota ya estaba procesada; no hubo cambios.' }),
      interna('demo-i3', 'buscar la grabación de ayer', 'falló', 90, 88, { nota: 'No encontró el archivo en Movies.' }),
      // De hace dos días: no cuenta en «Hecho» (ventana de 24 h) y no se lista.
      interna('demo-i4', 'tarea de anteayer', 'completada', 2900, 2890, { resumen: 'Listo.' }),
    ],
    terminales: [
      t(900063, 'borrador del correo de bienvenida', 'esperando', { columna: 'te-espera', motivo: 'Terminó con una pregunta', latido: lat(6, false) }, { pregunta: { texto: '¿Lo firmo con tu nombre o como el equipo de Arbrain?', tipo: 'pregunta', desde: ahora - 6 * 60_000 } }, '¿Lo firmo con tu nombre o como el equipo de Arbrain?', 14),
      trabajando(900041, 'revisar el calendario de la cohorte', 'Leyendo plan-semana-1.md', 0.4, 9),
      ((x: Terminal) => con(x, { proc: 'codex', subagente: { ...x.subagente!, harness: 'codex', modelo: 'gpt-5.6-terra', esfuerzo: 'max', rama: 'migrar-las-memorias-viejas' }, cambios: { rama: 'migrar-las-memorias-viejas', mas: 214, menos: 37, archivos: 6 } },
        { harness: 'codex', modelo: 'gpt-5.6-terra', esfuerzo: 'medium', coherencia: coh('max', 'medium', 'gpt-5.6-terra') }))(trabajando(900052, 'migrar las memorias viejas', 'Editando MEMORY-indice.md', 1, 23)),
      trabajando(900053, 'probar el servidor', 'Corriendo las pruebas', 0.2, 4),
      // Un orquestador con sus propios agentes (2 dic 2026): la píldora de equipo con su número y la lista al desplegarla.
      con(trabajando(900054, 'capturas del tablero', 'Pidiendo ayuda a otro agente', 0.2, 17), { hijos: { trabajando: 3, terminados: 2, fallaron: 0, lista: [
        { id: 'demo-h1', descripcion: 'Capturas a 520 px', tipo: 'general-purpose', fondo: false, actividad: 'Tomando capturas', desde: ahora - 6 * 60_000, propios: 0 },
        { id: 'demo-h2', descripcion: 'Juez ciego del tablero', tipo: 'general-purpose', fondo: true, actividad: 'Leyendo taller-claro-1280.png', desde: ahora - 3 * 60_000, propios: 0 },
        { id: 'demo-h3', descripcion: 'Comparar con el encabezado', tipo: 'general-purpose', fondo: false, actividad: 'Pidiendo ayuda a otro agente', desde: ahora - 90_000, propios: 1 },
      ] } }),
      ((x: Terminal) => con(x, { subagente: { ...x.subagente!, perfil: 'lectura' } }))(trabajando(900055, 'ficha de cada fundador', 'Buscando en el código', 9, 41)),
      con(t(900107, 'armar la app de escritorio', 'esperando', { columna: 'falló', motivo: 'npm test salió con código 1', latido: lat(18, false) }, { esfuerzo: 'medium', rama: 'armar-la-app-de-escritorio' }, '3 pruebas fallan en tests/escritorio.', 30), { cambios: { rama: 'armar-la-app-de-escritorio', mas: 88, menos: 12, archivos: 3 } }, { coherencia: coh('medium', null) }),
      t(900118, 'casa 3D', 'esperando', { columna: 'murió', motivo: 'Se detuvo sin terminar su turno (se cerró o se cayó)', latido: lat(95, false) }, {}, '', 120),
      t(900074, 'dejar las pruebas del servidor pasando', 'esperando', { columna: 'listo', motivo: 'Terminó su turno', latido: lat(12, false) }, { perfil: 'codigo', plan: { ruta: 'docs/planes/2026-10-29-dejar-las-pruebas-del-servidor-pasando.md', commit: '3f2a1c9e' }, juicio: { veredicto: 'cumple', razon: 'Muestra npm test con 0 fallos y el commit.', en: hace(11), modelo: 'claude-sonnet-5-5' } }, 'Listo: 1,214 pruebas pasan. Quedó en el commit 3f2a1c9.', 40),
      t(900085, 'capturas del panel', 'esperando', { columna: 'listo', motivo: 'Terminó su turno', latido: lat(25, false) }, { juicio: { veredicto: 'no-cumple', razon: 'Faltan las capturas a 520 px que pide la definición de terminado.', en: hace(24), modelo: 'claude-sonnet-5-5' } }, 'Tomé las capturas a 1280 en claro y oscuro: docs/builds/capturas/taller-claro-1280.png', 55),
      t(900096, 'investigar precios de la competencia', 'esperando', { columna: 'listo', motivo: 'Terminó su turno', latido: lat(40, false) }, { juicio: { veredicto: 'sin-dod', razon: 'El encargo no dice cuándo está terminado.', en: hace(39) } }, 'Encontré tres referentes; el resumen está en /tmp/warp-ideas-demo/docs/entregas/precios-competencia.md', 70),
      // Falló hace tres días: no se queda en «Ahora»; va a «Anteriores».
      t(900129, 'importar el CSV de Polar', 'esperando', { columna: 'falló', motivo: 'la llave de la API venció', latido: lat(4320, false) }, {}, '', 4330),
      t(900097, 'página de la masterclass', 'esperando', { columna: 'listo', motivo: 'Terminó su turno', latido: lat(3, false) }, {}, 'Dejé la vista previa en https://vista-previa.example/masterclass', 20),
    ],
  }
}
