/**
 * Aviso de subagentes (chat vivo, 3 oct 2026).
 *
 * Un encargo largo va al motor con `delegar`: sobrevive a reinicios, pero Levy no se enteraba de que
 * terminó hasta que Daniel preguntaba. Ahora `delegar` anota en el registro la conversación que lo
 * lanzó (`avisarA`) y el agent-server, que vive por launchd, revisa cada pocos segundos a esos
 * subagentes en el motor. Cuando uno queda quieto tras responder (o su proceso muere), deja un aviso
 * que vence YA en la tabla de despertadores: se dispara por el MISMO camino que un despertador
 * (turno normal en el journal → corredor → sesión retomada → respuesta en vivo) y cuenta para su tope
 * de disparos por hora.
 *
 * Preguntas al coordinador (5 oct 2026, Daniel: «un subagente no debería esperar instrucciones mías sino del
 * agente coordinador»). Cuando un subagente lanzado por Levy se detiene en una pregunta (su caja con «…?»,
 * un AskUserQuestion o un permiso), va a la conversación que lo lanzó, con la pregunta textual: Levy la contesta
 * con retomar y, si la decisión es de la persona, se la pregunta ahí, en el chat. Nada la sube solo a la persona
 * (23 dic 2026; antes iba a su campana a los 10 min, o al momento si el encargo no traía a quién volver, y ahí se quedaba
 * aunque ya estuviera contestada):
 *   · en silencio (`avisar:false`): el silencio calla el cierre, no lo que lo detiene. La pregunta llega, una vez;
 *   · sin conversación: se busca quién conduce hoy la de su `origen`. Si no aparece, queda `sinCoordinador`: se ve en el
 *     Taller, Levy la recibe al abrir su siguiente conversación y quien lo retome se queda con él (`adoptar`);
 *   · sin contestar: sigue abierta, sin otro aviso; se le recuerda en su siguiente turno (`preguntasPendientes`).
 *
 * Sin pantalla (6 oct 2026): el subagente es un proceso propio (`./sin-pantalla.ts`), no una PTY del motor. Su fin
 * no se adivina por «30 s quieto»: es su proceso saliendo (marca de salida en su bitácora, con su código). Se observa
 * aunque el motor esté apagado, y al terminar un turno con mensajes en cola, la cola se entrega en vez de avisar.
 *
 * Codex (23 dic 2026): vuelve igual que en Claude, sin pedirlo. Entre el 20 y el 23 dic el default fue el silencio salvo
 * `avisar:true`, un campo que el hilo solo ofrecía si había nacido de cierto tipo de turno: nadie lo pedía y nada volvía.
 * Callar es explícito (`sinAviso`). Lo que quedó marcado en esos días se trata en `Relevos.heredado`. Aquí se decide QUÉ se
 * avisa; cuándo sale, junto con qué y qué pasa si el motor no lo recibe lo decide `chat-runtime/despertadores.ts`.
 */
import { DUENO, DUENO_M } from '../dueno.js'
import { VEREDICTO_EN_PALABRAS, extraerDoD, juezActivo, juzgar, type Juicio } from './juez.js'
import { SIN_PREGUNTA, anotar, estadoDe, leerRegistro, preguntaPendiente, rescatarHuerfanos, dialogoAbierto, tachar, type PreguntaAbierta, type Subagente, type SubagenteOrigen } from './cuerpo.js'

export interface Observacion {
  /** ¿Sigue su terminal en el motor? */
  vivo: boolean
  trabajando: boolean
  /** ms de la última actividad de su conversación (transcript). */
  ultimaActividad: number | null
  detenido?: boolean
  ultimaRespuesta: string | null
  pregunta: string | null
  /** Error con el que cerró su último mensaje (API, límite, crash del CLI), si lo hubo. */
  error?: string | null
  /** Detenido en un diálogo (AskUserQuestion, permiso): no avanza hasta que alguien elige. */
  dialogo?: { pregunta: string; opciones: string[] } | null
  /** Sin pantalla: por qué terminó, en palabras (salió con código N), y tokens medidos de su bitácora. */
  motivo?: string
  tokens?: number | null
  /** Sin pantalla: número del turno observado (el juez lo anota con su veredicto). */
  turno?: number
  /** Sin pantalla: «pediste max · corre medium» si el CLI reportó otra cosa que lo pedido. */
  desajuste?: string | null
}

/** ¿Lo vigila este aviso? Los del motor (PTY) y los sin pantalla (proceso propio). */
export const vigilable = (s: Subagente) => !s.cerrado && (!!s.motor || s.modo === 'sin-pantalla')

export type EstadoFinal = 'terminó' | 'falló' | 'se cerró'

/** Quieto este tiempo tras su último evento = terminó su turno (no una pausa entre herramientas). */
export const QUIETO_MS = () => Number(process.env.ARBRAIN_AVISO_SUBAGENTE_QUIETO_MS) || 30_000

export type Decision = { avisar: false } | { avisar: true; texto: string; cambio: Partial<Subagente> }

/** ¿El cierre de este turno todavía no se le dice a su conversación? */
const cierrePorAvisar = (sub: Subagente, obs: Observacion) => sub.entrega === 'entregado' && !obs.trabajando && obs.ultimaActividad != null && !!obs.ultimaRespuesta
  && !(sub.avisadoHasta != null && obs.ultimaActividad <= sub.avisadoHasta)

/** Cómo se contesta una pregunta, igual si viaja con el cierre o sola. */
const comoContestar = (id: number, dialogo = false) => [
  dialogo ? `Contéstala con retomar {agenteId:${id}, texto:"<número de la opción>"} (un texto libre cierra el diálogo y le llega como mensaje).` : `Contéstala con retomar {agenteId:${id}, texto:"…"}.`,
  `Es tuya y nadie más la recibe: sigue abierta hasta que la contestes o lo cierres. Si la decisión es de ${DUENO}, pregúntasela aquí y contesta con retomar cuando responda. Un permiso que ${DUENO} no ha dado no lo des tú.`,
].join(' ')

/** Regla pura: ¿hay que despertar a la conversación que lanzó a este subagente? */
export function decidirAviso(sub: Subagente, obs: Observacion, ahora: number, quietoMs = QUIETO_MS()): Decision {
  const no = { avisar: false } as const
  if (!sub.avisarA || !vigilable(sub)) return no
  // sin pantalla, «terminó» es un hecho (su proceso salió), no una espera: no hay ventana de quietud
  if (sub.modo === 'sin-pantalla') quietoMs = 0
  const cabecera = (estado: EstadoFinal, por: string) => `Subagente «${sub.nombre}» (agenteId ${sub.id}, ${sub.harness}) · estado: ${estado.toUpperCase()} · ${por}.`
  const encargo = `Encargo: «${sub.encargo.length > 300 ? sub.encargo.slice(0, 299) + '…' : sub.encargo}» · cwd ${sub.cwd}.`
  if (!obs.vivo) {
    if (sub.avisadoFin) return no
    // recién nacido: su CLI aún no toma el primer plano de la PTY (el shell lo precede un instante)
    if (sub.entrega === 'pendiente' && ahora - Date.parse(sub.creado) < 3 * 60_000) return no
    const fallo = sub.entrega === 'falló'
    return { avisar: true, cambio: { avisadoFin: new Date(ahora).toISOString() }, texto: [
      cabecera(fallo ? 'falló' : 'se cerró', fallo ? `el encargo nunca se confirmó (${sub.entregaNota ?? 'sin nota'}) y su proceso ya no está en el motor` : 'su proceso ya no está en el motor (salió o lo cerraron fuera del chat)'), encargo,
      'Lee su conversación en disco o mira la vista «trabajos» y ciérralo con cerrar para que no ocupe el tope.',
    ].join('\n') }
  }
  if (!cierrePorAvisar(sub, obs) || ahora - obs.ultimaActividad! < quietoMs) return no
  const respuesta = tachar(obs.ultimaRespuesta!.trim())
  const estado: EstadoFinal = obs.error ? 'falló' : 'terminó'
  const por = obs.error ? `su último turno cerró con error: ${tachar(obs.error).slice(0, 200)}${obs.motivo ? ` (${obs.motivo})` : ''}` : obs.motivo ? `${obs.motivo}${obs.pregunta ? ', con una pregunta' : ''}` : obs.pregunta ? 'quieto en su caja con una pregunta' : 'quieto en su caja tras responder'
  return { avisar: true, cambio: { avisadoHasta: obs.ultimaActividad! }, texto: [
    cabecera(estado, por), encargo,
    obs.pregunta ? `Dejó una pregunta para ti (no para ${DUENO}): «${tachar(obs.pregunta)}». ${comoContestar(sub.id)}` : null,
    `Su última respuesta${respuesta.length > 1500 ? ' (recortada)' : ''}:`,
    respuesta.length > 1500 ? respuesta.slice(0, 1500) + '…' : respuesta,
    'Si ya cumplió, ciérralo con cerrar; si falta algo, retomar. Puedes mostrarlo con mostrar {vista:"trabajos", agenteId}.',
  ].filter(Boolean).join('\n') }
}

/** La pregunta abierta que se ve AHORA, o null. Un diálogo manda sobre la última frase con «?». */
export function preguntaActual(obs: Observacion): Omit<PreguntaAbierta, 'desde'> | null {
  if (!obs.vivo) return null
  if (obs.dialogo) {
    const texto = `${obs.dialogo.pregunta} · Opciones: ${obs.dialogo.opciones.map((o, i) => `${i + 1}. ${o}`).join(' · ')}`
    return { tipo: 'dialogo', texto: tachar(texto).slice(0, 900), firma: `dialogo:${obs.dialogo.pregunta}:${obs.dialogo.opciones.join('|')}`.slice(0, 300) }
  }
  if (obs.pregunta && !obs.trabajando) return { tipo: 'pregunta', texto: tachar(obs.pregunta).slice(0, 900), firma: `pregunta:${obs.pregunta}`.slice(0, 300) }
  return null
}

export interface DecisionPregunta {
  cambio?: Partial<Subagente>
  /** Lo que se le dice ahora a su conversación. Sin él, la pregunta viaja en el aviso de cierre o ya la tiene. */
  aviso?: string
}

/** La versión anterior no anotaba si ya se la había dicho a Levy: solo subía sin decírselo lo que no traía a quién volver. */
const sabida = (sub: Subagente, p: PreguntaAbierta) => p.avisada !== undefined ? p.avisada : /^(Se lanzó sin|No se sabe|La conversación)/.test(sub.escaladoPor ?? '') ? null : p.desde

/**
 * Regla pura de la ruta de preguntas. La de caja («¿uso A o B?») viaja en el aviso de fin de turno (decidirAviso) y ese aviso
 * la da por dicha; aquí se avisa la que no tiene cierre que la lleve: un DIÁLOGO (el agente no queda «quieto tras responder»:
 * queda detenido), una en silencio, o la de un encargo que acaba de encontrar conversación. Cada pregunta se dice una vez.
 */
export function decidirPregunta(sub: Subagente, obs: Observacion, ahora: number, o: { sinCoordinador?: string; callado?: boolean } = {}): DecisionPregunta {
  if (!vigilable(sub)) return {}
  const actual = preguntaActual(obs)
  if (!actual) return sub.pregunta || sub.sinCoordinador || sub.escalado ? { cambio: SIN_PREGUNTA } : {}
  const previa = sub.pregunta?.firma === actual.firma ? sub.pregunta : undefined
  const pregunta: PreguntaAbierta = { ...actual, desde: previa?.desde ?? ahora, avisada: previa ? sabida(sub, previa) : null }
  const alDia = previa?.avisada !== undefined && !sub.escalado && sub.sinCoordinador === o.sinCoordinador
  if (o.sinCoordinador) return alDia ? {} : { cambio: { ...SIN_PREGUNTA, pregunta: { ...pregunta, avisada: null }, sinCoordinador: o.sinCoordinador } }
  if (pregunta.avisada != null || (actual.tipo === 'pregunta' && !o.callado && cierrePorAvisar(sub, obs))) return alDia ? {} : { cambio: { ...SIN_PREGUNTA, pregunta } }
  return { cambio: { ...SIN_PREGUNTA, pregunta: { ...pregunta, avisada: ahora } }, aviso: [
    `Subagente «${sub.nombre}» (agenteId ${sub.id}, ${sub.harness}) · estado: ${actual.tipo === 'dialogo' ? 'DETENIDO EN UN DIÁLOGO · espera una elección para seguir.' : 'QUIETO CON UNA PREGUNTA PARA TI.'}`,
    `Encargo: «${sub.encargo.length > 300 ? sub.encargo.slice(0, 299) + '…' : sub.encargo}» · cwd ${sub.cwd}.`,
    `Pregunta textual (es para ti, no para ${DUENO}): «${actual.texto}».`,
    comoContestar(sub.id, actual.tipo === 'dialogo'),
    o.callado ? 'Lo lanzaste sin aviso y su cierre sigue sin volver: esto te llega solo porque no puede seguir sin tu respuesta.' : null,
  ].filter(Boolean).join('\n') }
}

/** Lo que Levy tuvo tiempo de contestar y sigue abierto. */
const RECUERDO_MS = 10 * 60_000
const sinPrefijo = (id: string) => id.replace(/^sdk:/, '')

/**
 * Las preguntas de subagentes que Levy no ha contestado, para el turno que empieza en esa conversación: las suyas y, si
 * estrena conversación con el dueño (`huerfanas`), las que no tienen ninguna. Es un recordatorio, no un aviso: viaja en un
 * turno que ya iba a correr y no despierta a nadie.
 */
export const preguntasPendientes = (registro: Subagente[], turno: { owner: string; conversationId: string }, ahora: number, huerfanas = false): Subagente[] =>
  registro.filter(s => s.pregunta && !s.cerrado && (s.sinCoordinador ? huerfanas
    : s.avisarA?.owner === turno.owner && sinPrefijo(s.avisarA.conversationId) === sinPrefijo(turno.conversationId) && ahora - s.pregunta.desde >= RECUERDO_MS))

export function bloquePreguntas(l: Subagente[], ahora: number): string | null {
  if (!l.length) return null
  const hace = (ms: number) => ms < 3_600_000 ? `${Math.max(1, Math.round(ms / 60_000))} min` : ms < 86_400_000 ? `${Math.round(ms / 3_600_000)} h` : `${Math.round(ms / 86_400_000)} días`
  return [
    `[PREGUNTAS DE TUS SUBAGENTES SIN CONTESTAR · contexto automático; ${DUENO} no lo pidió]`,
    ...l.slice(0, 8).map(s => `- «${s.nombre}» (agenteId ${s.id}), hace ${hace(ahora - s.pregunta!.desde)}${s.sinCoordinador ? ', sin conversación que lo atienda' : ''}: «${s.pregunta!.texto.replace(/\s+/g, ' ').slice(0, 400)}»`),
    ...(l.length > 8 ? [`Y ${l.length - 8} más en el Taller.`] : []),
    `Son tuyas: atiende primero el mensaje de ${DUENO} y contéstalas con retomar, o cierra el que ya no haga falta. Si ya le preguntaste algo a ${DUENO}, puede que su mensaje sea la respuesta; no se lo repitas. Un permiso que no ha dado no lo des tú.`,
  ].join('\n')
}

export interface PuertoAviso {
  registro(): Promise<Subagente[]>
  observar(sub: Subagente): Promise<Observacion | null>
  anotar(sub: Subagente, cambio: Partial<Subagente>): Promise<void>
  /** `clave`: el turno del encargo, para retirar el aviso si alguien lo atiende antes de que salga (solo Codex). */
  avisar(origen: SubagenteOrigen, texto: string, clave?: string): void
  relevos?: Pick<import('../chat-runtime/relevo-codex.js').Relevos, 'espera' | 'recibir' | 'reservado' | 'delegando' | 'avisarUnaVez' | 'detener' | 'heredado'>
  /** Un encargo que no se pudo revisar (registro a medias, disco): se anota y los demás siguen. */
  alFallar?(sub: Subagente, error: unknown): void
  /** Sin pantalla: entrega los mensajes encolados como un turno nuevo (el proceso ya salió). */
  entregarCola?(sub: Subagente): Promise<boolean>
  /** ¿Sigue existiendo la conversación que lo lanzó? Sin el dato se asume que sí. */
  origenExiste?(origen: SubagenteOrigen): boolean
  /** Quién conduce hoy la conversación de la que salió, si el encargo no guardó a quién volver. */
  recuperar?(sub: Subagente): SubagenteOrigen | null
  /** Juez separado (27 oct 2026): veredicto del turno que terminó contra su Definición de Terminado. null = sin juez. */
  juzgar?(sub: Subagente, obs: Observacion): Promise<Juicio | null>
}

/** ¿Este aviso es el cierre de un turno que el juez debe revisar? (terminó bien, sin pregunta abierta). */
export const pideJuicio = (obs: Observacion) => obs.vivo && !obs.trabajando && !obs.error && !obs.pregunta && !!obs.ultimaRespuesta

/** La línea del veredicto para el aviso a Levy. */
export function lineaJuicio(j: Juicio): string {
  const v = VEREDICTO_EN_PALABRAS[j.veredicto].toUpperCase()
  if (j.veredicto === 'sin-dod') return `Juez separado: SIN DoD · el encargo no traía Definición de Terminado; verifícalo tú antes de reportarlo como hecho.`
  const siguiente = j.veredicto === 'cumple' ? 'Puedes reportarlo con su evidencia.' : j.veredicto === 'no-cumple' ? 'No lo reportes como hecho: retomar con lo que falta.' : 'Pídele la evidencia (comando y salida) con retomar antes de reportarlo.'
  return `Juez separado (${j.modelo ?? 'otro modelo'}, sin el contexto del agente): ${v} · ${j.razon} ${siguiente}`
}

/** Una pasada: devuelve cuántos avisos dejó. El aviso se escribe ANTES de marcar el registro: si
 *  el proceso muere entre medias, se repite un aviso (mejor que perderlo). Un encargo que falla al
 *  revisarse no se lleva por delante el retorno de los que siguen: se reintenta en la próxima. */
export async function revisarSubagentes(p: PuertoAviso, ahora = Date.now()): Promise<number> {
  let n = 0
  for (const sub of await p.registro()) {
    if (!vigilable(sub)) continue
    try { n += await revisarUno(p, sub, ahora) } catch (error) { p.alFallar?.(sub, error) }
  }
  return n
}

async function revisarUno(p: PuertoAviso, sub: Subagente, ahora: number): Promise<number> {
  const obs = await p.observar(sub).catch(() => null)
  if (!obs) return 0
  if (sub.modo === 'sin-pantalla') {
    if (obs.tokens != null && obs.tokens !== sub.tokens) { await p.anotar(sub, { tokens: obs.tokens }); sub.tokens = obs.tokens }
    // Terminó su turno con mensajes esperando: se le entregan (turno nuevo) en vez de despertar a Levy por un
    // resultado intermedio; el aviso llegará al terminar ese turno.
    if (!obs.trabajando && sub.cola?.length && p.entregarCola && await p.entregarCola(sub).catch(() => false)) {
      if (obs.ultimaActividad != null) await p.anotar(sub, { avisadoHasta: obs.ultimaActividad })
      return 0
    }
  }
  const marcar = async (cambio: Partial<Subagente>) => { await p.anotar(sub, cambio); Object.assign(sub, cambio) }
  const pregunta = preguntaActual(obs), coordinado = () => !!sub.avisarA && (p.origenExiste?.(sub.avisarA) ?? true)
  if (!pregunta) {
    // La que ya se contestó deja de contar en cuanto se ve, aunque su entrega vaya por otro lado (relevo, detención).
    const { cambio } = decidirPregunta(sub, obs, ahora)
    if (cambio) await marcar(cambio)
  } else if (!coordinado()) {
    // Igual que un rescatado: lo que ya había terminado no se avisa ahora; la pregunta que sigue abierta, sí.
    const quien = p.recuperar?.(sub)
    if (quien) await marcar({ avisarA: quien, origen: quien.conversationId, avisadoHasta: obs.ultimaActividad ?? ahora })
  }
  const o = sub.avisarA
  // Lo que Levy detuvo no lo despierta: ya sabe cómo quedó.
  if (obs.detenido) {
    if (o?.hiloCodex) p.relevos?.detener(o,sub)
    return 0
  }
  if (o?.hiloCodex && obs.turno && sub.turno != null && obs.turno !== sub.turno) return 0
  // Un relevo reservado (compactar y retomar) se queda con esta entrega, también si su aviso ordinario ya estaba anotado y
  // no alcanzó a salir. Si terminó antes de la reserva, la próxima pasada aún verá el fin en la bitácora.
  if (o?.hiloCodex && p.relevos?.espera(o, sub)) {
    const d = decidirAviso({ ...sub, avisadoHasta: undefined, avisadoFin: undefined }, obs, ahora)
    if (!d.avisar && !obs.dialogo) return 0
    const estado = obs.error || !obs.vivo ? 'error' : obs.pregunta || obs.dialogo ? 'pregunta' : 'lista'
    const texto = tachar(obs.dialogo?.pregunta ?? obs.error ?? obs.pregunta ?? obs.ultimaRespuesta ?? 'Sin respuesta')
    if (!p.relevos.recibir(o, { id: sub.id, creado: sub.creado, turno: sub.turno, actividad: obs.ultimaActividad, estado }, texto)) return 0
    if (d.avisar) await p.anotar(sub, d.cambio)
    return 1
  }
  if (o?.hiloCodex && (p.relevos?.reservado(o,sub) || p.relevos?.delegando(o))) return 0
  // Lo que terminó antes de que el retorno fuera el default ya se vio: ni su cierre ni su pregunta se repiten ahora. De una
  // terminal que ya no está no se sabe cuándo murió: cuenta desde que nació.
  const cierre = !obs.vivo ? Date.parse(sub.creado) : obs.trabajando ? null : obs.ultimaActividad
  if (o?.soloOrigen && !p.relevos?.heredado(o, sub, cierre)) return 0
  let n = 0
  const avisar = (texto: string, evento: unknown) => {
    if (!o) return
    if (o.hiloCodex && p.relevos) { if (p.relevos.avisarUnaVez(o,sub,evento,clave => p.avisar(o,texto,clave))) n++ }
    else { p.avisar(o,texto); n++ }
  }
  const sinCoordinador = !pregunta ? undefined : !o ? 'No se sabe qué conversación de Levy lo lanzó' : coordinado() ? undefined : 'La conversación de Levy que lo lanzó ya no existe'
  const q = decidirPregunta(sub, obs, ahora, { ...(sinCoordinador ? { sinCoordinador } : {}), ...(o?.sinAviso ? { callado: true } : {}) })
  if (q.aviso) avisar(q.aviso, ['pregunta',pregunta?.firma])
  if (q.cambio) await marcar(q.cambio)
  if (!o || o.sinAviso || sub.sinCoordinador || (o.hiloCodex && obs.dialogo)) return n
  const d = decidirAviso(sub, obs, ahora)
  if (!d.avisar) return n
  if (sub.pregunta) d.cambio.pregunta = { ...sub.pregunta, avisada: ahora }
  // El juez nunca bloquea el cierre: si falla o tarda, el aviso sale sin veredicto.
  const juicio = p.juzgar && pideJuicio(obs) ? await p.juzgar(sub, obs).catch(() => null) : null
  // Lo que corrió no es lo pedido (29 oct 2026): Levy lo sabe al cerrar el turno, no solo si mira el Taller.
  const desajuste = obs.desajuste ? `\nOjo: ${obs.desajuste} (lo reportó su CLI).` : ''
  avisar((juicio ? `${d.texto}\n${lineaJuicio(juicio)}` : d.texto) + desajuste, ['fin',obs.ultimaActividad])
  await p.anotar(sub, juicio ? { ...d.cambio, juicio } : d.cambio)
  return n
}

/** El puerto real: registro de la Cabina + motor de Arbrain. Sin motor, no observa nada. */
/** Terminales ya revisadas por el rescate en la vida de este proceso (la búsqueda en el diario no se repite). */
const rescateVisto = new Set<string>()

export async function puertoMotor(avisar: PuertoAviso['avisar'], extra: Pick<PuertoAviso, 'origenExiste' | 'recuperar' | 'relevos' | 'alFallar'> & { alRescatar?: (s: Subagente[]) => void } = {}): Promise<PuertoAviso> {
  const [{ motor }, { leer }] = await Promise.all([import('../motor/cliente.js'), import('../motor/lector.js')])
  let terms: Awaited<ReturnType<typeof motor.info>>['terms'] | null = null
  return {
    relevos: extra.relevos,
    ...(extra.origenExiste ? { origenExiste: extra.origenExiste } : {}),
    ...(extra.recuperar ? { recuperar: extra.recuperar } : {}),
    ...(extra.alFallar ? { alFallar: extra.alFallar } : {}),
    registro: async () => {
      terms = await motor.info().then(r => r.terms, () => null)
      if (terms) {
        // Huérfanos (5 oct 2026): un subagente vivo que se perdió del registro vuelve a ser de Levy.
        const rescatados = await rescatarHuerfanos(terms, rescateVisto).catch(() => [])
        if (rescatados.length) extra.alRescatar?.(rescatados)
      }
      // sin motor, los del motor no se pueden observar; los sin pantalla sí (no dependen de él)
      return (await leerRegistro()).filter(s => vigilable(s) && (s.modo === 'sin-pantalla' || !!terms))
    },
    entregarCola: async sub => (await import('./sin-pantalla.js')).entregarCola(sub.id),
    // Juez separado: la DoD guardada al delegar, la del encargo o la del primer turno de su bitácora (encargo completo).
    ...(juezActivo() ? { juzgar: async (sub: Subagente, obs: Observacion) => {
      // Con plan versionado (plan.ts), la DoD sale del archivo en su commit aprobado: la que Daniel dejó, no la que se recuerde.
      let dod = sub.plan ? extraerDoD(await (await import('./plan.js')).textoAprobado(sub.plan)) : null
      dod ??= sub.dod ?? extraerDoD(sub.encargo)
      if (!dod && sub.modo === 'sin-pantalla') dod = extraerDoD((await (await import('./sin-pantalla.js')).bitacora(sub)).b.turnos[0]?.texto)
      return juzgar({ dod, informe: tachar(obs.ultimaRespuesta ?? ''), ...(obs.turno != null ? { turno: obs.turno } : {}) })
    } } : {}),
    observar: async sub => {
      if (sub.modo === 'sin-pantalla') return (await import('./sin-pantalla.js')).observarSinPantalla(sub)
      const t = terms?.find(x => x.id === sub.id)
      // id + pid: un motor nuevo reusa ids; sin su pid, ese subagente ya no existe
      if (!t || (sub.pid != null && t.pid !== sub.pid)) return { vivo: false, trabajando: false, ultimaActividad: null, ultimaRespuesta: null, pregunta: null }
      // la PTY sigue pero su CLI ya salió (queda el shell): eso también es «se cerró»
      if (!t.fg || !/claude|codex|node/i.test(t.fg.name)) return { vivo: false, trabajando: false, ultimaActividad: null, ultimaRespuesta: null, pregunta: null }
      const pantalla = await motor.screen(sub.id, 40).catch(() => '')
      const conv = t.fg ? await leer(t.fg).catch(() => null) : null
      const turno = conv?.parsed.turn
      const ultima = [...(conv?.parsed.msgs ?? [])].reverse().find(m => m.role === 'assistant' && !m.sys)
      const texto = ultima ? (ultima.parts?.filter(x => x.type === 'text').map(x => (x as { text: string }).text).join('\n') || ultima.text) : null
      return {
        vivo: true,
        trabajando: turno?.state === 'working' || estadoDe(t.fg?.name ?? '', pantalla) === 'trabajando',
        ultimaActividad: turno?.lastEventAt ?? null,
        ultimaRespuesta: texto?.trim() ? texto : null,
        pregunta: preguntaPendiente(sub.harness, pantalla),
        dialogo: dialogoAbierto(pantalla),
        error: ultima?.error ?? null,
      }
    },
    anotar: (sub, cambio) => anotar(sub.id, sub.pid, cambio),
    avisar,
  }
}
