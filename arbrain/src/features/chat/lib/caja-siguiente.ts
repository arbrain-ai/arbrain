/**
 * Caja de siguiente paso (23 nov 2026, paridad con el `wrap_up` de la app de Claude que Daniel vio en vivo).
 * Levy cierra el turno llamando `mcp__cabina__siguiente` (server/src/cabina/tools.ts); el input ES la caja: aquí se
 * lee del último mensaje del asistente y se normaliza. Lógica pura, sin React: la prueba vive en tests/chat.
 */
import type { ChatMessage } from '../hooks/useChat'

export interface OpcionSiguiente { etiqueta: string; mensaje: string; recomendada: boolean }
export interface CajaSiguiente { toolId: string; resumen: string; pregunta: string; opciones: OpcionSiguiente[] }

const NOMBRE = /^(mcp__cabina__|cabina_)siguiente$/

const texto = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** La caja del mensaje, o null si no llamó `siguiente` o su input no se puede leer. Gana la última llamada. */
export function cajaSiguienteDe(msg: Pick<ChatMessage, 'role' | 'toolCalls' | 'toolInputs' | 'toolOutputs'> | undefined | null): CajaSiguiente | null {
  if (!msg || msg.role !== 'assistant' || !msg.toolCalls?.length) return null
  for (let i = msg.toolCalls.length - 1; i >= 0; i--) {
    const call = msg.toolCalls[i]
    if (!NOMBRE.test(call.toolName)) continue
    // Una llamada que el servidor rechazó (sin pregunta u opciones) no pinta caja.
    if (msg.toolOutputs?.[call.toolId]?.isError) continue
    let input: Record<string, unknown>
    try { input = JSON.parse(msg.toolInputs?.[call.toolId] ?? '') as Record<string, unknown> } catch { continue }
    const pregunta = texto(input.pregunta, 200)
    const crudas = Array.isArray(input.opciones) ? input.opciones : []
    const opciones: OpcionSiguiente[] = []
    for (const o of crudas) {
      if (!o || typeof o !== 'object') continue
      const r = o as Record<string, unknown>
      const etiqueta = texto(r.etiqueta, 60)
      if (!etiqueta) continue
      opciones.push({ etiqueta, mensaje: texto(r.mensaje, 2000) || etiqueta, recomendada: r.recomendada === true })
      if (opciones.length === 3) break
    }
    if (!pregunta || opciones.length === 0) continue
    // Una sola recomendada: si el modelo marcó varias, vale la primera.
    let vista = false
    for (const o of opciones) { if (o.recomendada && vista) o.recomendada = false; if (o.recomendada) vista = true }
    return { toolId: call.toolId, resumen: texto(input.resumen, 400), pregunta, opciones }
  }
  return null
}

/** La opción que acepta ⌘↵ con el composer vacío. */
export const recomendadaDe = (caja: CajaSiguiente | null) => caja?.opciones.find(o => o.recomendada) ?? null
