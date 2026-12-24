/**
 * La lección del manual (23 dic 2026): ¿esta conversación es una lección con «Anatomía de un Cerebro Artificial»?
 *
 * La 0.2.35 le prometió a la persona que lo que contesta en la lección no entra a su memoria sin su sí, y eso dependía
 * solo de la conducta de Levy: de noche la rutina leía sus respuestas, y de día escribir en la memoria no pregunta. Con
 * respuestas sin un «no» explícito, la noche guardó su regla en 11 de 12 corridas con modelos reales. Aquí se decide con
 * lo que el chat ya guarda, sin preguntarle al modelo: la lección empieza en el primer turno donde una herramienta abrió
 * la guía del tutor o el manual, y dura lo que dure esa conversación (cuándo terminó no lo dice ningún dato, y suponerlo
 * sería adivinar).
 *
 * Lo usan `memoria-noche.ts` (no lee esos mensajes) y la guardia (guardar en la memoria, el diario o el plan pide el
 * clic). Vale igual con Claude, ChatGPT y Antigravity: los tres dejan la entrada de cada herramienta en el mismo registro.
 */
import type Database from 'better-sqlite3'
import { getDb } from '../db.js'
import { tr } from '../i18n/tr.js'

/** La guía o el manual dentro de lo que recibió una herramienta (Read, mostrar, un comando), con `/` o con `\`. */
const GUIA = /cerebro[\\/]+manuales[\\/]+anatomia\.(?:md|html)/i
/** La entrada llega en pedazos y la ruta puede quedar partida: se conserva la cola del anterior. */
const COLA = 80

/** Cuándo (ms) empezó la lección en esta conversación: el turno que abrió la guía. null si no es una lección. */
export function inicioDeLeccion(db: Database.Database, owner: string, conversacion: string): number | null {
  const filas = db.prepare(`SELECT t.created_at AS ms, e.event_json AS evento
    FROM chat_runtime_turns t JOIN chat_runtime_events e ON e.turn_id = t.turn_id
    WHERE t.owner = ? AND t.conversation_id = ? AND e.event_json LIKE '%"tool_input_delta"%'
    ORDER BY t.created_at, t.rowid, e.cursor`).iterate(owner, conversacion) as Iterable<{ ms: number; evento: string }>
  const colas = new Map<string, string>()
  for (const f of filas) {
    let e: { type?: unknown; toolId?: unknown; partial?: unknown }
    try { e = JSON.parse(f.evento) } catch { continue }
    if (e.type !== 'tool_input_delta' || typeof e.partial !== 'string') continue
    const id = String(e.toolId), visto = (colas.get(id) ?? '') + e.partial
    if (GUIA.test(visto)) return f.ms
    colas.set(id, visto.slice(-COLA))
  }
  return null
}

/** Para la guardia: ¿el turno que pide permiso corre en una lección? Sin conversación (una rutina), no. */
export function enLeccion(c: { owner: string; conversationId: string } | undefined): boolean {
  if (!c) return false
  try { return inicioDeLeccion(getDb(), c.owner, c.conversationId) !== null } catch { return false }
}

/** Lo que cabe en el detalle de una tarjeta (2000), con lugar para decir dónde sigue. */
const TOPE_A_LA_VISTA = 1_900

/**
 * Lo que esa escritura guarda, como se lee y sin el JSON de la herramienta. En la tarjeta de una lección va a la vista: el
 * «sí» vale porque la persona leyó el texto. Vacío si no escribe texto (o no es una herramienta de archivos). Pura.
 */
export function textoAGuardar(input: unknown): string {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const texto = [i.content, i.new_string, i.new_source, ...(Array.isArray(i.edits) ? i.edits.map(e => (e as { new_string?: unknown } | null)?.new_string) : [])]
    .filter((x): x is string => typeof x === 'string' && !!x.trim()).join('\n…\n').trim()
  return texto.length > TOPE_A_LA_VISTA ? `${texto.slice(0, TOPE_A_LA_VISTA)}…\n${tr('(sigue: ábrelo completo en «Ver el comando»)')}` : texto
}
