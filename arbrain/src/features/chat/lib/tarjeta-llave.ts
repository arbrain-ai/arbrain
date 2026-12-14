/**
 * Tarjeta de llave segura (24 nov 2026; referente: `request_secret` de T3 Code). Levy llama `mcp__cabina__pedir_llave`
 * (server/src/cabina/llave-segura.ts) y el chat pinta una tarjeta con campo oculto: el valor va directo al servidor
 * local, que lo escribe en el .env del proyecto. Aquí solo se lee la LLAMADA (nombre, etiqueta, para, archivo) y su
 * resultado; el valor nunca pasa por el mensaje. Lógica pura, sin React: la prueba vive en tests/chat.
 */
import type { ChatMessage } from '../hooks/useChat'

/** esperando = la herramienta espera la tarjeta · abierta = Levy dejó de esperar pero aún se puede guardar · guardada · no-guardada. */
export type EstadoTarjetaLlave = 'esperando' | 'abierta' | 'guardada' | 'no-guardada'
export interface TarjetaLlave { toolId: string; nombre: string; etiqueta: string; para: string; archivo: string; estado: EstadoTarjetaLlave }

const HERRAMIENTA = /^(mcp__cabina__|cabina_)pedir_llave$/
/** Mismo patrón que el servidor (llave-segura.ts › NOMBRE_LLAVE). */
export const NOMBRE_LLAVE = /^[A-Z][A-Z0-9_]{1,63}$/
export const VALOR_MAX = 8000

const linea = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

function estadoDe(status: 'running' | 'done', salida: { content?: string; isError?: boolean } | undefined): EstadoTarjetaLlave {
  if (status === 'running' || !salida) return 'esperando'
  const texto = salida.content ?? ''
  if (!salida.isError && /^Guardada en /.test(texto)) return 'guardada'
  if (/^Sigue esperando /.test(texto)) return 'abierta'
  return 'no-guardada'
}

/** Las tarjetas de llave de un mensaje de Levy, en orden. Una llamada con input incompleto o nombre inválido no pinta nada. */
export function tarjetasLlaveDe(msg: Pick<ChatMessage, 'role' | 'toolCalls' | 'toolInputs' | 'toolOutputs'> | undefined | null): TarjetaLlave[] {
  if (!msg || msg.role !== 'assistant' || !msg.toolCalls?.length) return []
  const out: TarjetaLlave[] = []
  for (const call of msg.toolCalls) {
    if (!HERRAMIENTA.test(call.toolName)) continue
    let input: Record<string, unknown>
    try { input = JSON.parse(msg.toolInputs?.[call.toolId] ?? '') as Record<string, unknown> } catch { continue }
    const nombre = typeof input.nombre === 'string' ? input.nombre.trim() : ''
    const salida = msg.toolOutputs?.[call.toolId]
    // Lo que el servidor rechazó al instante (nombre o ruta inválidos) no es una tarjeta: es un error de Levy.
    if (!NOMBRE_LLAVE.test(nombre)) continue
    const estado = estadoDe(call.status, salida)
    if (estado === 'no-guardada' && salida?.isError && !/^No la guardó/.test(salida.content ?? '')) continue
    out.push({ toolId: call.toolId, nombre, etiqueta: linea(input.etiqueta, 80) || nombre, para: linea(input.para, 200), archivo: linea(input.archivo, 200) || '.env', estado })
  }
  return out
}

/** Lo que la tarjeta acepta antes de enviarlo (el servidor lo vuelve a validar). null = listo para enviar. */
export function problemaDelValor(valor: string): 'vacio' | 'lineas' | 'largo' | null {
  const v = valor.trim()
  if (!v) return 'vacio'
  if (/[\r\n\0]/.test(v)) return 'lineas'
  if (v.length > VALOR_MAX) return 'largo'
  return null
}

/** El cuerpo que viaja a /api/llave-segura. Único lugar donde el valor existe fuera del campo oculto. */
export function cuerpoGuardar(conversacion: string, nombre: string, valor: string) {
  return { accion: 'guardar' as const, conversacion, nombre, valor: valor.trim() }
}
