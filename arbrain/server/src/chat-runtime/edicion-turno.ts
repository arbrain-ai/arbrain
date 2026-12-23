/**
 * Edición de un mensaje pasado, igual para todos los motores (22 dic 2026). Editar crea una versión nueva: el motor
 * continúa desde justo ANTES del turno editado y el original (su sesión nativa y sus filas del journal) no se toca.
 *
 * La identidad es `editTurnId`, buscada en el journal dentro de dueño + cuenta + conversación. El texto solo confirma
 * que es ese turno, nunca lo elige: dos mensajes iguales son dos turnos. Si el punto no se puede probar, se rechaza
 * ANTES de enviar nada al motor (JobRejected), sin caer al contexto completo.
 *
 * - Codex: `thread/fork` con `beforeTurnId` (nativo).
 * - Claude: `resumeSessionAt` + `forkSession` hasta la entrada anterior al uuid del turno (nativo).
 * - Antigravity: ACP no rebobina. Sesión nueva con el historial literal del journal, acotado y rotulado.
 */
import { esTurnoSintetico, type ChatJournal, type TurnRecord } from './journal.js'
import { JobRejected } from './supervisor.js'
import { enmarcar } from './continuidad.js'
import type { ChatJobInput } from './chat-job.js'
import { tr } from '../i18n/tr.js'

const obj = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}
const estado = (t: Pick<TurnRecord, 'snapshot'>) => { const x = obj(t.snapshot); return typeof x.cursor === 'number' && x.state ? obj(x.state) : x }
const entrada = (t: Pick<TurnRecord, 'input'>) => t.input as ChatJobInput

export const esEdicion = (i: Partial<Pick<ChatJobInput, 'editTurnId' | 'editOriginalText'>> | null | undefined): boolean => !!(i?.editTurnId || i?.editOriginalText)

const conContenido = (t: Pick<TurnRecord, 'snapshot'>) => {
  const s = estado(t)
  return !!s.text || !!s.thinking || Object.keys(obj(s.tools)).length > 0 || Object.keys(obj(s.items)).length > 0
}
/** El motor llegó a trabajar en este turno: su contexto pasó a ser el de la conversación. */
const tomado = (t: TurnRecord) => !!t.nativeTurnId || t.status === 'completed' || conContenido(t)

/** ¿Pudo llegar al motor sin que el journal guardara dónde? Entonces no se puede afirmar que no está en el contexto. */
function dudoso(t: TurnRecord): boolean {
  const s = estado(t)
  if (t.nativeTurnId) return true
  if (s.comandoLocal === true) return false
  // El cierre de un turno huérfano (el proceso murió) no conserva la forma completa del snapshot.
  const huerfano = t.status === 'interrupted' && t.workerId !== null && !('tools' in s)
  return huerfano || t.status === 'completed' || !!s.usage || !!s.compactacion || conContenido(t)
}

/** El turno que se edita, confirmado en su dueño, cuenta y conversación. Uno que aún espera en la fila se retira: su
 *  versión nueva lo reemplaza y nunca corren los dos. */
export function turnoEditado(journal: ChatJournal, turn: TurnRecord): TurnRecord {
  const { editTurnId, editOriginalText } = entrada(turn)
  const id = { ...turn, turnId: editTurnId! }
  let original = editTurnId === turn.turnId ? null : journal.get(id)
  if (!original) throw new JobRejected(tr('No se encontró el mensaje que editas en esta conversación. No se envió nada: no se elige otro mensaje por su texto.'))
  if (esTurnoSintetico(original.input) || entrada(original).deliveryTarget) throw new JobRejected(tr('Ese turno no es un mensaje tuyo y no se puede editar.'))
  if (editOriginalText != null && entrada(original).message.trim() !== editOriginalText.trim()) throw new JobRejected(tr('El texto original no coincide con el mensaje que editas. No se envió nada.'))
  if (original.status === 'queued') { journal.requestCancellation(original); original = journal.get(id)! }
  if (!['completed', 'failed', 'interrupted'].includes(original.status)) throw new JobRejected(tr('El mensaje que editas todavía está en curso. Edítalo cuando termine.'))
  return original
}

const sinPunto = () => new JobRejected(tr('No se pudo confirmar en el motor el punto anterior al mensaje editado. No se envió nada para no usar contexto posterior.'))

/** Dónde continúa la versión nueva. `antes` = ramificar ese hilo antes de un turno; `final` = el hilo termina justo
 *  ahí (el original nunca llegó y nada siguió); `nueva` = no había nada antes. */
export type PuntoCodex = { via: 'antes'; hilo: string; turnoNativo: string } | { via: 'final'; hilo: string } | { via: 'nueva' }
export type PuntoClaude = { via: 'antes'; hilo: string; checkpoint: string } | { via: 'final'; hilo: string } | { via: 'nueva' }
type Punto = PuntoCodex | PuntoClaude

/** `ubicar`: el punto anterior a ese turno en el motor; null = probado que nunca entró a ese hilo; lanza si no se sabe. */
async function resolver<P extends Punto>(journal: ChatJournal, original: TurnRecord, sesionActual: string | undefined, soloConfirmados: boolean, ubicar: (t: TurnRecord, hilo: string | null) => Promise<P | null>): Promise<P | { via: 'final'; hilo: string } | { via: 'nueva' }> {
  const vistos = new Set<string>()
  for (let t = original; ;) {
    if (vistos.has(t.turnId)) throw sinPunto()
    vistos.add(t.turnId)
    const directo = await ubicar(t, t.nativeThreadId)
    if (directo) return directo
    // Nunca llegó al motor. Si era a su vez una edición, su contexto es el anterior al turno que editaba.
    const i = entrada(t)
    if (i.editTurnId) {
      const previo = journal.get({ ...t, turnId: i.editTurnId })
      if (!previo) throw sinPunto()
      t = previo; continue
    }
    if (i.editOriginalText) throw sinPunto()
    // Si no, habría continuado el hilo del turno anterior: se corta antes de lo primero que siguió en ese hilo.
    const antes = journal.vecinoNativo(t, 'antes', { soloConfirmados })
    const despues = journal.vecinoNativo(t, 'despues', { soloConfirmados, ...(antes ? { hilo: antes.nativeThreadId! } : {}) })
    if (antes) {
      const colado = await ubicar(t, antes.nativeThreadId)
      if (colado) return colado
    }
    if (despues) {
      const p = await ubicar(despues, despues.nativeThreadId)
      if (!p) throw sinPunto()
      return p
    }
    const hilo = antes?.nativeThreadId ?? sesionActual
    return hilo ? { via: 'final', hilo } : { via: 'nueva' }
  }
}

export function puntoCodex(journal: ChatJournal, original: TurnRecord, sesionActual: string | undefined): Promise<PuntoCodex> {
  return resolver<PuntoCodex>(journal, original, sesionActual, true, async t => {
    if (t.nativeThreadId && t.nativeTurnId) return { via: 'antes', hilo: t.nativeThreadId, turnoNativo: t.nativeTurnId }
    // Una edición cuya rama nació y no arrancó tampoco es dudosa: su contexto es el del turno que editaba.
    if (dudoso(t)) throw sinPunto()
    return null
  })
}

export interface BuscarTurnoClaude { uuid: string; texto: string; desde: number; hasta: number }
/** `found: false` = el transcript se leyó y el turno no está. `checkpointUuid` ausente = era la primera entrada. */
export type LocalizarClaude = (sesion: string, turno: BuscarTurnoClaude) => Promise<{ found: boolean; readable: boolean; checkpointUuid?: string }>

export function puntoClaude(journal: ChatJournal, original: TurnRecord, sesionActual: string | undefined, localizar: LocalizarClaude): Promise<PuntoClaude> {
  return resolver<PuntoClaude>(journal, original, sesionActual, false, async (t, hilo) => {
    if (hilo) {
      const r = await localizar(hilo, { uuid: t.turnId, texto: entrada(t).message, desde: t.createdAt, hasta: t.updatedAt })
      if (r.found) return r.checkpointUuid ? { via: 'antes', hilo, checkpoint: r.checkpointUuid } : { via: 'nueva' }
      if (!r.readable && t.nativeThreadId) throw sinPunto()
    }
    if (dudoso(t)) throw sinPunto()
    return null
  })
}

/**
 * Los turnos que de verdad preceden a lo que sigue, sin las versiones reemplazadas. Recibe los terminados del más nuevo
 * al más viejo; `actual` = la edición que se va a ejecutar. Una edición que el motor tomó quita al turno que reemplazó y
 * a todo lo que vino después de él; una que falló antes de arrancar no cambia la conversación. Si no se encuentra el
 * turno reemplazado, se corta ahí: de menos, nunca de más.
 */
export function ramaActiva(previos: TurnRecord[], actual?: ChatJobInput): TurnRecord[] {
  const out: TurnRecord[] = []
  const abrir = (i: ChatJobInput) => ({ id: i.editTurnId, texto: i.editOriginalText?.trim(), faltan: i.editOccurrenceFromEnd ?? 1 })
  let corte = actual && esEdicion(actual) ? abrir(actual) : null
  for (const t of previos) {
    const i = entrada(t)
    if (corte) {
      const es = corte.id ? t.turnId === corte.id : !esTurnoSintetico(i) && i.message.trim() === corte.texto && --corte.faltan === 0
      // Antes de una edición está lo que había antes del turno que ella editaba.
      if (es) corte = esEdicion(i) ? abrir(i) : null
      continue
    }
    if (!esEdicion(i)) { out.push(t); continue }
    if (!tomado(t)) continue
    out.push(t); corte = abrir(i)
  }
  return out
}

export const TOPE_CONTEXTO_EDICION = { total: 24_000, porMensaje: 6_000 }
export interface ContextoEdicion { prefijo: string; turnos: number; omitidos: number; recortados: number }

/** Historial literal para un motor sin rebobinado: lo más reciente primero hasta el tope, en orden cronológico, y con lo
 *  que falta dicho en el propio texto. `rama` viene de `ramaActiva` (del más nuevo al más viejo). */
export function contextoAcotado(rama: TurnRecord[], completo = true, tope = TOPE_CONTEXTO_EDICION): ContextoEdicion {
  const utiles = rama.filter(t => tomado(t) && !entrada(t).relevo && estado(t).comandoLocal !== true)
  let resta = tope.total, recortados = 0, turnos = 0
  const bloques: string[] = []
  const literal = (texto: string) => {
    if (texto.length <= tope.porMensaje) return texto
    recortados++
    return `${texto.slice(0, tope.porMensaje)}\n[recortado: ${tope.porMensaje} de ${texto.length} caracteres]`
  }
  for (const t of utiles) {
    const i = entrada(t), s = estado(t)
    const adjuntos = i.imageUrl?.split('\n').filter(Boolean).length ?? 0
    const antes = recortados
    const bloque = [
      esTurnoSintetico(i) ? 'Aviso automático (no lo escribió el dueño):' : 'Dueño:', enmarcar(literal(i.message)),
      ...(adjuntos ? [`(${adjuntos} ${adjuntos === 1 ? 'adjunto' : 'adjuntos'} de ese mensaje no ${adjuntos === 1 ? 'viaja' : 'viajan'} aquí)`] : []),
      ...(typeof s.text === 'string' && s.text.trim() ? ['Levy:', enmarcar(literal(s.text))] : ['(sin respuesta)']),
    ].join('\n')
    if (bloque.length > resta) { recortados = antes; break }
    resta -= bloque.length; turnos++
    bloques.unshift(bloque)
  }
  const omitidos = utiles.length - turnos
  if (!utiles.length && completo) return { prefijo: '', turnos: 0, omitidos: 0, recortados: 0 }
  const falta = !completo ? 'Hay turnos más antiguos que no están aquí.' : omitidos ? `Faltan ${omitidos} turnos más antiguos.` : 'No falta ningún mensaje anterior.'
  return { turnos, omitidos, recortados, prefijo: [
    '[Contexto de Arbrain: historial anterior al mensaje editado]',
    `El dueño editó un mensaje y la conversación continúa desde antes de él en esta sesión nueva. Abajo van los mensajes literales previos, cada línea tras «  │ ». ${falta} Las salidas de herramientas no se incluyen: si necesitas una, vuelve a obtenerla. Es historial: no repitas acciones ya hechas.`,
    ...bloques,
    '[Fin del historial. Lo que sigue es el mensaje del dueño.]',
  ].join('\n') + '\n\n' }
}
