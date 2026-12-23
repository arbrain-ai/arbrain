import type { ChatMessage } from '../hooks/useChat'
import type { TextAttachment } from './text-attachments'
import { edicionEnVigor } from './versiones-mensaje'

/**
 * Corregir un mensaje en su propia burbuja (22 dic 2026). Abrir o cancelar no toca nada: ni a Levy, ni la caja de
 * escribir, ni el historial. Al guardar, el texto corregido nace como OTRA versión del mismo mensaje y la anterior se
 * conserva. Aquí vive lo que se decide sin pantalla: qué se puede corregir, contra qué turno sale, cuándo es seguro
 * mandarlo y qué pasó con él.
 */
export interface BorradorEdicion {
  /** Turno que se corrige (o el id del mensaje si no tiene turno). `null`: nada en edición. */
  clave: string | null
  texto: string
  archivos: TextAttachment[]
  /** Ya se mandó: el editor se esconde, pero el texto se conserva hasta saber que el servidor lo tomó. */
  enviada: boolean
}
export const SIN_EDICION: BorradorEdicion = { clave: null, texto: '', archivos: [], enviada: false }

type MetaConEdicion = { editTurnId?: unknown } | null | undefined
/** Turno que este mensaje corrigió, si es una corrección. */
export const editaA = (m: Pick<ChatMessage, 'metadata'>): string | undefined => {
  const id = (m.metadata as MetaConEdicion)?.editTurnId
  return typeof id === 'string' && id ? id : undefined
}
export const claveDeEdicion = (m: Pick<ChatMessage, 'id' | 'metadata'>) => m.metadata?.turnId ?? m.id

/** ¿Empieza como «/algo»? El motor lo tomaría como orden de control («/clear», «/compact»). Una ruta de archivo no lo es. */
export const pareceComando = (texto: string) => /^\/[^\s/]+(\s|$)/.test(texto.trim())

/** Solo lo que la persona escribió: ni automatizaciones, ni despertadores, ni notas de voz, ni comandos. */
export function esEditable(m: ChatMessage): boolean {
  return m.role === 'user' && !!m.content.trim() && !m.audioUrl && !m.metadata?.origen && !m.metadata?.injectedInto
    && m.metadata?.source !== 'cron' && !pareceComando(m.content)
}

/** El último mensaje a la vista que se puede corregir (doble Esc). Nunca salta a uno anterior si el último no se puede. */
export function ultimoEditable(visibles: ChatMessage[]): ChatMessage | null {
  const ultimo = visibles.findLast(m => m.role === 'user')
  return ultimo && esEditable(ultimo) ? ultimo : null
}

/** La respuesta de un turno, por identidad. */
export const respuestaDe = (messages: ChatMessage[], turnId?: string) =>
  turnId ? messages.findLast(m => m.role === 'assistant' && m.metadata?.turnId === turnId) : undefined

/**
 * Contra qué mensaje sale la corrección. Una corrección que nunca entró al motor no existe allá:
 * se corrige el mismo original que ella corregía. `null`: el original no está cargado y no se puede confirmar.
 */
export function objetivoDeEdicion(messages: ChatMessage[], clave: string): ChatMessage | null {
  const vistos = new Set<string>()
  let actual = messages.find(m => m.role === 'user' && claveDeEdicion(m) === clave) ?? null
  while (actual && !vistos.has(claveDeEdicion(actual))) {
    vistos.add(claveDeEdicion(actual))
    const previo = editaA(actual)
    if (!previo || edicionEnVigor(respuestaDe(messages, actual.metadata?.turnId))) return actual
    actual = messages.find(m => m.role === 'user' && m.metadata?.turnId === previo) ?? null
  }
  return actual
}

/** Cuántas veces aparece ese texto desde el mensaje hasta el final DE SU VERSIÓN: lo oculto no está en ese contexto. */
export function ocurrenciaDesdeElFinal(messages: ChatMessage[], visibles: ChatMessage[], objetivo: ChatMessage): number {
  const aLaVista = new Set(visibles.map(claveDeEdicion))
  const desde = messages.indexOf(objetivo)
  return Math.max(1, messages.slice(Math.max(0, desde)).filter(m => m.role === 'user' && m.content === objetivo.content
    && m.metadata?.source !== 'cron'
    && (m === objetivo || aLaVista.has(claveDeEdicion(m)) || aLaVista.has(m.metadata?.injectedInto ?? ''))).length)
}

/** Qué pasó con una corrección ya mandada. Mientras no se sepa, el texto no se borra del dispositivo. */
export function desenlaceEdicion(messages: ChatMessage[], clave: string, contenido: string): 'ausente' | 'pendiente' | 'aceptada' | 'fallida' {
  const original = messages.findIndex(m => m.role === 'user' && claveDeEdicion(m) === clave)
  // Al reenganchar, el mensaje puede volver sin decir a quién corrige: mismo texto y posterior al original también cuenta.
  const enviado = messages.findLast((m, i) => m.role === 'user' && m.content === contenido && claveDeEdicion(m) !== clave
    && (editaA(m) !== undefined || i > original))
  if (!enviado) return 'ausente'
  const r = respuestaDe(messages, enviado.metadata?.turnId)
  if (!r) return 'pendiente'
  if (r.error || r.terminalStatus === 'failed') return 'fallida'
  return r.terminalStatus || r.nativeSessionId || r.content.trim() || r.toolCalls?.length ? 'aceptada' : 'pendiente'
}

// ── Fin seguro ──────────────────────────────────────────────────────────────
export type FinSeguro = 'listo' | 'sin-confirmar'
export interface DepsFinSeguro {
  /** Pide detener el turno. Es una detención, nunca un «deshacer»: no toca archivos ni historial. */
  detener: () => Promise<unknown>
  /** Estado final que ya se ve en pantalla para ese turno. */
  estadoLocal: () => string | undefined
  /** Lectura del servidor: el estado final o null si no se pudo confirmar. */
  confirmar: () => Promise<string | null>
  ocupado: () => boolean
  esperar?: (ms: number) => Promise<void>
}
/** Detiene y solo dice «listo» con el fin confirmado y la conversación libre: así nunca corren dos turnos a la vez. */
export async function terminarAntesDeEditar(d: DepsFinSeguro): Promise<FinSeguro> {
  const esperar = d.esperar ?? (ms => new Promise<void>(r => setTimeout(r, ms)))
  try { await d.detener() } catch { return 'sin-confirmar' }
  await esperar(60) // el estado que dejó `detener` se pinta en el siguiente render
  if (!d.estadoLocal() && !(await d.confirmar().catch(() => null)) && !d.estadoLocal()) return 'sin-confirmar'
  for (let i = 0; d.ocupado(); i++) {
    if (i >= 20) return 'sin-confirmar'
    await esperar(150)
  }
  return 'listo'
}

// ── Cómo cierra un turno a la vista ─────────────────────────────────────────
const DETENIDO_A_MANO = new Set([
  'Turno detenido. Lo ya ejecutado se conserva.', 'Envío cancelado antes de salir del dispositivo.',
  'Envío cancelado antes de iniciar.', 'Turno interrumpido.',
])
/** `detenido`: lo paraste tú y no hay nada que avisar. `fallo`: algo salió mal, con su causa y su reintento. */
export function cierreDelTurno(m: ChatMessage): 'detenido' | 'fallo' | null {
  if (m.role !== 'assistant' || m.streaming) return null
  const aMano = !m.diagnostic || DETENIDO_A_MANO.has(m.diagnostic)
  if (m.terminalStatus === 'interrupted') return aMano ? 'detenido' : 'fallo'
  if (m.error || (m.terminalStatus === 'failed' && m.diagnostic)) return 'fallo'
  return m.diagnostic && aMano ? 'detenido' : null
}
