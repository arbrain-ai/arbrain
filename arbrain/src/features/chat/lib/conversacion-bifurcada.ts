import type { ChatMessage } from '../hooks/useChat'
import { mensajeGuardado } from './durable-recovery'
import { ordenarPorTurno } from './orden-turnos'
import { edicionEnVigor, proyectarVersiones } from './versiones-mensaje'

/**
 * Piezas puras de «Bifurcar» (1 oct 2026): título de la copia y metadata de los mensajes copiados.
 * Viven aparte de la ruta para probarlas sin base de datos (tests/chat/bifurcar.test.ts).
 */

const ETIQUETA = 'bifurcada'
/** «Título (bifurcada)» o «Título (bifurcada 3)» al final: lo que hay que quitar para hallar el título de origen. */
const SUFIJO = /\s*\(bifurcada(?:\s+(\d+))?\)\s*$/i
/** Un título de copia no crece sin límite aunque se bifurque una bifurcación de una bifurcación. */
const BASE_MAX = 80

/** Título sin el sufijo de bifurcación, para que bifurcar una copia no apile «(bifurcada) (bifurcada)». */
export function tituloBase(titulo: string): string {
  const limpio = titulo.replace(/\s+/g, ' ').trim() || 'Conversación'
  return limpio.replace(SUFIJO, '').trim() || limpio
}

/**
 * «<título> (bifurcada)»; si ya existe una con ese título, «(bifurcada 2)», «(bifurcada 3)»…
 * `existentes` son los títulos que ya tiene el dueño (la ruta pasa solo los que empiezan igual).
 */
export function tituloBifurcada(titulo: string, existentes: readonly string[]): string {
  const base = tituloBase(titulo).slice(0, BASE_MAX).trim()
  const usados = new Set(existentes.map((t) => t.trim().toLowerCase()))
  const primero = `${base} (${ETIQUETA})`
  if (!usados.has(primero.toLowerCase())) return primero
  for (let n = 2; n < 1000; n += 1) {
    const candidato = `${base} (${ETIQUETA} ${n})`
    if (!usados.has(candidato.toLowerCase())) return candidato
  }
  return `${base} (${ETIQUETA} ${Date.now()})`
}

/** Patrón LIKE para traer los títulos que pueden chocar con el de la copia. Escapa % y _ del título. */
export function patronTitulosParecidos(titulo: string): string {
  const base = tituloBase(titulo).slice(0, BASE_MAX).trim().replace(/[\\%_]/g, (c) => `\\${c}`)
  return `${base} (${ETIQUETA}%`
}

/**
 * Metadata de un mensaje copiado a la bifurcación: igual que la original menos `turnId` y `editTurnId` (que
 * apunta a un turno de la original: en la copia, la versión elegida es la única). `turnId` identifica
 * UN turno de UNA conversación (índice único con el rol): repetirlo en la copia chocaría con la original y,
 * peor, haría que el recobro de turnos confundiera una conversación con la otra.
 */
export function metadataParaCopia(metadata: unknown): Record<string, unknown> | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null
  const { turnId: _turnId, editTurnId: _editTurnId, ...resto } = metadata as Record<string, unknown>
  void _turnId; void _editTurnId
  return Object.keys(resto).length > 0 ? resto : null
}

export interface MensajeOrigen {
  role: 'user' | 'assistant'
  content: string
  created_at: string
  audio_url?: string | null
  image_url?: string | null
  metadata?: unknown
}

/** Fila lista para insertar en la copia (sin id: la base asigna uno nuevo). */
export function mensajeParaCopia(m: MensajeOrigen, sessionId: string) {
  return {
    session_id: sessionId,
    role: m.role,
    content: m.content,
    created_at: m.created_at,
    audio_url: m.audio_url ?? null,
    image_url: m.image_url ?? null,
    metadata: metadataParaCopia(m.metadata),
  }
}

/** Fila de la original tal como la lee la ruta: con id, para volver de la proyección a la fila. */
export interface FilaOrigen extends MensajeOrigen { id: string }

/** La fila como la ve el hilo al recargar (useChat): la proyección decide igual aquí que en pantalla. */
function aMensaje(f: FilaOrigen): ChatMessage {
  const metadata = f.metadata && typeof f.metadata === 'object' && !Array.isArray(f.metadata) ? f.metadata as NonNullable<ChatMessage['metadata']> : null
  return {
    id: f.id, role: f.role, content: f.content, timestamp: new Date(f.created_at), metadata,
    diagnostic: metadata?.error ?? undefined, nativeSessionId: metadata?.nativeSessionId,
    ...(metadata?.runtimeSnapshot ? mensajeGuardado(metadata.runtimeSnapshot, f.content, metadata.error) : {}),
    terminalStatus: metadata?.terminalStatus,
  }
}
const turnoDe = (m: ChatMessage) => m.metadata?.turnId
const editaA = (m: ChatMessage) => m.metadata?.editTurnId

/** Lo que existía al terminar el turno `hasta`, en orden de turno: ni lo que esperaba en fila ni lo que vino después.
 *  Lo inyectado va con el turno que lo leyó. Un mensaje sin turno (copiado de otra conversación) se ubica por su id. */
function recortar(mensajes: ChatMessage[], hasta: string): { recorte: ChatMessage[]; ancla: (m: ChatMessage) => boolean; conRespuesta: boolean } | null {
  const inyectadoEn = (m: ChatMessage) => m.metadata?.injectedInto
  const orden = ordenarPorTurno(mensajes.filter(m => !inyectadoEn(m)))
  let ancla = (m: ChatMessage) => turnoDe(m) === hasta
  let fin = orden.findLastIndex(ancla)
  if (fin < 0) {
    fin = orden.findIndex(m => m.id === hasta && !turnoDe(m))
    if (fin < 0) return null
    ancla = m => m.id === hasta
    while (orden[fin + 1]?.role === 'assistant' && !turnoDe(orden[fin + 1])) fin += 1
  }
  const antes = orden.slice(0, fin + 1)
  const turnos = new Set(antes.map(turnoDe).filter(Boolean))
  const dentro = new Set([...antes, ...mensajes.filter(m => { const t = inyectadoEn(m); return !!t && turnos.has(t) })].map(m => m.id))
  // El orden de turno manda también para la proyección.
  const recorte = ordenarPorTurno(mensajes.filter(m => dentro.has(m.id)))
  const desde = orden.findIndex(ancla)
  return { recorte, ancla, conRespuesta: orden.slice(desde, fin + 1).some(m => m.role === 'assistant') }
}

export type PlanCopia =
  | { ok: true; filas: FilaOrigen[]; hasta: string | null }
  | { ok: false; motivo: 'no_encontrado' | 'sin_respuesta' | 'no_visible' }

/**
 * Qué filas lleva la copia (22 dic 2026). Primero se recorta hasta `hasta` y luego se proyecta: así una rama histórica
 * se ve como era entonces y no como quedó tras una edición posterior. `hasta` del plan = el turno donde debe terminar
 * el contexto del motor; null = todo (conversación sin versiones, el camino de siempre).
 */
export function planDeCopia(filas: readonly FilaOrigen[], hasta: string | null): PlanCopia {
  const mensajes = filas.map(aMensaje)
  const corte = hasta ? recortar(mensajes, hasta) : null
  if (hasta && !corte) return { ok: false, motivo: 'no_encontrado' }
  if (corte && !corte.conRespuesta) return { ok: false, motivo: 'sin_respuesta' }
  const base = corte?.recorte ?? mensajes
  const versionada = base.some(editaA)
  if (!hasta && !versionada) return { ok: true, filas: [...filas], hasta: null }
  const proyectados = versionada ? proyectarVersiones(base, {}).visibles : base
  // Una edición rechazada se ve como intento, pero no es parte de la conversación: el motor nunca la recibió.
  const respuestas = new Map(base.filter(m => m.role === 'assistant' && turnoDe(m)).map(m => [turnoDe(m)!, m]))
  const intentos = new Set(proyectados.filter(m => editaA(m) && !edicionEnVigor(respuestas.get(turnoDe(m) ?? ''))).map(turnoDe))
  const visibles = proyectados.filter(m => !turnoDe(m) || !intentos.has(turnoDe(m)) || !!corte?.ancla(m))
  if (corte && !visibles.some(corte.ancla)) return { ok: false, motivo: 'no_visible' }
  const ids = new Set(visibles.map(m => m.id))
  const elegidas = filas.filter(f => ids.has(f.id))
  if (hasta) return { ok: true, filas: elegidas, hasta }
  const ultimo = ordenarPorTurno(visibles.filter(m => turnoDe(m) && !m.metadata?.injectedInto)).at(-1)
  return { ok: true, filas: elegidas, hasta: ultimo ? turnoDe(ultimo)! : null }
}

/** Lo visible de la rama, en el orden del hilo, para sembrar el motor si no hay corte nativo. */
export function mensajesParaMotor(filas: readonly FilaOrigen[]): Array<{ role: 'user' | 'assistant'; content: string; adjuntos?: string }> {
  const porId = new Map(filas.map(f => [f.id, f]))
  const mensajes = filas.map(aMensaje)
  const notas = mensajes.filter(m => m.metadata?.injectedInto)
  // Una nota que entró a mitad de turno va antes de la respuesta que la leyó.
  const orden = ordenarPorTurno(mensajes.filter(m => !m.metadata?.injectedInto))
    .flatMap(m => m.role === 'assistant' && turnoDe(m) ? [...notas.filter(n => n.metadata!.injectedInto === turnoDe(m)), m] : [m])
  return orden.map(m => {
    const f = porId.get(m.id)!
    return { role: f.role, content: f.content, ...(f.image_url ? { adjuntos: f.image_url } : {}) }
  })
}

/** Lo que la ruta le manda al daemon. Antigravity no copia sesiones: también su copia completa nace de lo visible. */
export function puntoParaMotor(plan: Extract<PlanCopia, { ok: true }>, account: string) {
  return { ...(plan.hasta ? { hastaTurnId: plan.hasta } : {}), ...(plan.hasta || account === 'antigravity' ? { mensajes: mensajesParaMotor(plan.filas) } : {}) }
}

/** ¿La copia nace con memoria en su motor? En Antigravity, solo si el daemon confirmó que guardó el historial. */
export const motorRecuerda = (r: { engine?: string; contexto?: string }): boolean =>
  r.engine === 'claude' || r.engine === 'codex' || (r.engine === 'antigravity' && r.contexto === 'semilla')

/** Trozos de `n` elementos (PostgREST tiene tope de cuerpo y de filas por pedido). */
export function trozos<T>(lista: readonly T[], n: number): T[][] {
  const salida: T[][] = []
  for (let i = 0; i < lista.length; i += n) salida.push(lista.slice(i, i + n))
  return salida
}
