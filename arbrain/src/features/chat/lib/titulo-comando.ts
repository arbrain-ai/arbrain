import { textMessageTitle } from './text-attachments'

/**
 * Título de una conversación que nació con un comando (22 dic 2026, Daniel: «no sé por qué el nombre effort low»).
 * Elegir modelo o esfuerzo en un chat nuevo crea la conversación con ese comando, y se quedaba llamándose así. Aquí se
 * decide, sin red ni React, cuándo le toca el primer mensaje real y cuál es. Lo usan el chat (useTituloTrasComando) y el
 * script de las que ya existen (scripts/titulos-comando.ts).
 */

/** Comandos que ajustan o consultan, sin pedirle nada a Levy. `/goal`, `/loop`, `/review` y las skills NO: ahí el comando ES el encargo. */
const COMANDOS_SIN_ENCARGO = new Set([
  'model', 'effort', 'fast', 'ultracode', 'compact', 'context', 'stop', 'clear', 'status', 'skills', 'memory', 'mcp', 'todos', 'tasks',
  'agents', 'usage', 'help', 'config', 'cost', 'permissions', 'output-style',
])

export const LARGO_TITULO = 55
/** Una conversación vieja no cambia de nombre sola al abrirla: eso es del script, que primero enseña la lista. */
export const RECIENTE_MS = 60 * 60_000

export function esComandoSinEncargo(texto: string): boolean {
  const t = texto.trim()
  const m = /^\/([a-z][a-z-]*)(?:\s|$)/i.exec(t)
  return !!m && !t.includes('\n') && t.length <= 120 && COMANDOS_SIN_ENCARGO.has(m[1].toLowerCase())
}

/** El mismo recorte de siempre, en una línea y sin la marca de la nota de voz. */
export function tituloDeMensaje(texto: string): string {
  const limpio = textMessageTitle(texto).replace(/^\s*\[Nota de voz\]:\s*/i, '').replace(/\s+/g, ' ').trim()
  return limpio.length > LARGO_TITULO ? limpio.slice(0, LARGO_TITULO).trimEnd() + '…' : limpio
}

/**
 * ¿El título lo puso el comando, y no una persona? Solo si es, letra por letra, un comando que se envió en esta
 * conversación. Un nombre escrito a mano nunca coincide, aunque hable de «/model».
 */
export function tituloLoPusoUnComando(titulo: string, mensajes: readonly string[]): boolean {
  return esComandoSinEncargo(titulo) && mensajes.some((m) => esComandoSinEncargo(m) && m.trim().slice(0, LARGO_TITULO) === titulo.trim())
}

/** Título que le toca, con los mensajes de la persona en orden; null si se queda como está. */
export function tituloTrasComando(titulo: string, mensajes: readonly string[]): string | null {
  if (!tituloLoPusoUnComando(titulo, mensajes)) return null
  const real = mensajes.find((m) => m.trim() && !esComandoSinEncargo(m))
  return (real && tituloDeMensaje(real)) || null
}

/** Lo mismo para el chat abierto: solo si el primer mensaje real acaba de salir (RECIENTE_MS). */
export function tituloEnVivo(
  titulo: string,
  mensajes: readonly { role: string; content: string; timestamp: Date }[],
  ahora: number,
): string | null {
  if (!esComandoSinEncargo(titulo)) return null // lo común: ni se recorre el hilo
  const mios = mensajes.filter((m) => m.role === 'user')
  const real = mios.find((m) => m.content.trim() && !esComandoSinEncargo(m.content))
  if (!real || ahora - real.timestamp.getTime() > RECIENTE_MS) return null
  return tituloTrasComando(titulo, mios.map((m) => m.content))
}
