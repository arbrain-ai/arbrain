import type { ChatMessage } from '../hooks/useChat'
import type { Trabajos } from '../../cabina/trabajos-modelo'
import { trabajosDelHilo } from '../../cabina/origen-trabajos'

/** Solo el identificador del acuse de Cabina, nunca el título, el encargo ni la
 * salida del modelo. El formato de texto es el de cabina/tools.ts (delegar). */
export function encargosDelTurno(msg: Pick<ChatMessage, 'toolCalls' | 'toolInputs' | 'toolOutputs'>) {
  const ids = new Set<number>()
  for (const t of msg.toolCalls ?? []) {
    if (t.status !== 'done' || !/^(mcp__cabina__|cabina_)(delegar|retomar)$/.test(t.toolName)) continue
    const salida = msg.toolOutputs?.[t.toolId]
    if (!salida || salida.isError || salida.kind) continue
    const retomar = t.toolName.endsWith('retomar')
    const dato = retomar ? msg.toolInputs?.[t.toolId] : salida.content
    if (!dato) continue
    try {
      const o = JSON.parse(dato)
      const id = o?.agenteId
      if (Number.isSafeInteger(id) && id > 0) ids.add(id)
    } catch {
      const m = !retomar && /^(?:Subagente «[^»]+» lanzado [^\n]*?|Plan [^\n]+ aprobado[^\n]* y lanzado): agenteId (\d+) \(/.exec(dato)
      if (m && Number.isSafeInteger(Number(m[1])) && Number(m[1]) > 0) ids.add(Number(m[1]))
    }
  }
  return ids
}

export function evaluacionesDelTurno(d: Trabajos, hilo: string | null, ids: Set<number>) {
  const { terminales } = trabajosDelHilo(d, hilo)
  const nombres = new Map(terminales.map(t => [t.id, t.subagente!.nombre]))
  return terminales.flatMap(t => {
    const s = t.subagente!
    if (!s.evaluacionDe || (!ids.has(s.evaluacionDe) && !ids.has(t.id))) return []
    const objetivo = s.nombreEvaluado ?? nombres.get(s.evaluacionDe)
    if (!objetivo) return []
    return [{ id: t.id, nombre: s.nombre, objetivo, activo: t.tablero ? t.tablero.columna === 'trabajando' : t.estado === 'trabajando' }]
  })
}
