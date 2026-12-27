import type { RewindCheckpoint } from '../agent.js'
import { tr } from '../i18n/tr.js'

/** Guardias de /chat/stream para editar un mensaje anterior (22 dic 2026): una edición rebobina el contexto, así que
 *  nunca entra como indicación a un turno vivo ni sale al motor con el contexto posterior al punto editado. */

type Cuerpo = Record<string, unknown>
const texto = (v: unknown): string | null => typeof v === 'string' && v.trim() ? v : null

export function esEdicion(parsed: Cuerpo): boolean {
  return !!texto(parsed.editTurnId) || !!texto(parsed.editOriginalText)
}

/** Una edición ignora `inyectar`: se acepta como su propio turno (en fila si hay otro vivo), nunca dentro de él. */
export function debeInyectar(parsed: Cuerpo): boolean {
  return parsed.inyectar === true && !esEdicion(parsed)
}

export type RebobinadoAntiguo = { ok: true; desdeCero: boolean; checkpointUuid?: string } | { ok: false; error: string }

/** Ruta no durable: sin journal solo se puede editar si el transcript de Claude confirma el punto exacto. Se resuelve
 *  ANTES de abrir la respuesta o de tocar el turno vivo. `null` = no es una edición. */
export async function rebobinadoAntiguo(parsed: Cuerpo, o: {
  /** Codex y Antigravity: esta ruta no tiene cómo rebobinarlos. */
  sinRebobinado: boolean
  sessionId: string | undefined
  buscar: (sessionId: string, original: string, ocurrencia: number) => Promise<RewindCheckpoint>
}): Promise<RebobinadoAntiguo | null> {
  if (!esEdicion(parsed)) return null
  const no: RebobinadoAntiguo = { ok: false, error: tr('No se pudo confirmar el punto de edición en esta conversación. El mensaje no se envió. Actualiza la app e intenta de nuevo.') }
  const original = texto(parsed.editOriginalText)
  if (o.sinRebobinado || !o.sessionId || !original) return no
  const n = parsed.editOccurrenceFromEnd
  const punto = await o.buscar(o.sessionId, original, typeof n === 'number' && Number.isInteger(n) && n >= 1 ? n : 1)
  if (!punto.found) return no
  return { ok: true, desdeCero: !punto.checkpointUuid, ...(punto.checkpointUuid ? { checkpointUuid: punto.checkpointUuid } : {}) }
}
