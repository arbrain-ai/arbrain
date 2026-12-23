import type { PasoCronologia } from './rastro'
import type { MetaTurno } from './meta'
import { trMarca } from '@/shared/i18n'
import { vinculoEdicion } from './versiones-mensaje'
import type { ChatMessage, MessageMetadata, CompactMeta, ToolCall, ToolOutput, UsageMeta, QuestionPrompt, AgentTask, FileAttachmentMeta } from '../hooks/useChat'

export interface DurableSnapshot {
  text?: string; thinking?: string; status?: string; error?: string | null
  /** `orden`: índice en que arrancó la herramienta (el JSONB reordena las llaves); `inicio`: ms de su tool_start. */
  tools?: Record<string, { name?: string; input?: string; result?: string; error?: boolean; durationMs?: number; status?: string; orden?: number; inicio?: number }>
  items?: Record<string, Record<string, unknown>>
  /** Pensamiento (offsets sobre `thinking`) y herramientas en el orden en que corrieron (desde el 25 oct 2026). */
  cronologia?: PasoCronologia[]
  usage?: UsageMeta | null
  nativeSessionId?: string | null
  compact?: CompactMeta | null
  // El journal anterior guardaba el resultado nativo, sin proyectar el anillo.
  compactacion?: {
    threadId: string; turnId?: string | null
    evidencia?: { itemCompletado?: boolean; threadCompacted?: boolean }
    antes?: { usados: number } | null
    despues?: { usados: number; ventana?: number | null; fuente: string; turnoNativo?: string } | null
  } | null
  questions?: Record<string, Omit<QuestionPrompt, 'status'>>
  tasks?: Record<string, AgentTask>
  toolSummaries?: string[]; suggestions?: string[]; fileAttachments?: FileAttachmentMeta[]
  persistenceWarnings?: string[]; artifactErrors?: string[]
  branch?: { parentThreadId: string; beforeTurnId: string; threadId: string } | null
  /** La meta de Claude en el turno (27 oct 2026): revisiones y vueltas plegadas (lib/meta). */
  goal?: MetaTurno | null
}

/**
 * Las herramientas en el orden en que corrieron. Con `orden` (turnos desde el 25 oct 2026) se ordena por él; sin él
 * se conservan las llaves como vienen (turnos viejos: no se reconstruyen). Orden estable: los que no lo traen quedan
 * después, en su orden de llaves.
 */
export function herramientasEnOrden(tools: DurableSnapshot['tools']): [string, NonNullable<DurableSnapshot['tools']>[string]][] {
  const lista = Object.entries(tools ?? {})
  if (!lista.some(([, t]) => typeof t?.orden === 'number')) return lista
  return lista.map((e, i) => ({ e, i, o: typeof e[1]?.orden === 'number' ? e[1].orden : Infinity }))
    .sort((a, b) => a.o - b.o || a.i - b.i).map(x => x.e)
}

// Durante una actualización pueden convivir servidores de dos versiones.
// En el formato anterior la ventana llega en native_update, seguida de
// compact con solo los dos totales. Nunca tomarla de otro hilo o turno.
export function compactacionDeSnapshot(state: DurableSnapshot): CompactMeta | undefined {
  const r = state.compactacion
  if (state.compact && (!r || state.compact.contextTotal || state.compact.tokensAfter !== r.despues?.usados
    || (state.compact.nativeSessionId && state.compact.nativeSessionId !== r.threadId))) return state.compact
  if (!r?.evidencia?.itemCompletado && !r?.evidencia?.threadCompacted) return state.compact ?? undefined
  const m = r.despues
  const coincide = m && (!m.turnoNativo || m.turnoNativo === r.turnId)
  return { nativeSessionId: r.threadId, tokensBefore: r.antes?.usados,
    ...(coincide ? { tokensAfter: m.usados, contextTotal: m.ventana ?? undefined, estimated: m.fuente === 'estimacion-motor' } : {}) }
}

export function snapshotMessage(state: DurableSnapshot): Partial<ChatMessage> {
  const toolCalls: ToolCall[] = [], toolInputs: Record<string, string> = {}, toolOutputs: Record<string, ToolOutput> = {}
  for (const [toolId, tool] of herramientasEnOrden(state.tools)) {
    toolCalls.push({ toolId, toolName: tool.name ?? 'Herramienta', status: tool.status === 'completed' ? 'done' : 'running' })
    if (tool.input) toolInputs[toolId] = tool.input
    if (tool.result !== undefined) toolOutputs[toolId] = { content: tool.result, isError: tool.error, durationMs: tool.durationMs }
  }
  return {
    content: state.text ?? '', thinking: state.thinking || undefined,
    ...(state.cronologia?.length ? { cronologia: state.cronologia } : {}),
    toolCalls, toolInputs, toolOutputs, usage: state.usage ?? undefined,
    nativeSessionId: state.nativeSessionId ?? state.branch?.threadId ?? state.compactacion?.threadId,
    compact: compactacionDeSnapshot(state),
    tasks: Object.values(state.tasks ?? {}), toolSummaries: state.toolSummaries ?? [],
    questionPrompts: Object.values(state.questions ?? {}).map(question => ({ ...question, status: 'pending' })),
    // Uploaded URLs may already be in history while the terminal snapshot was
    // recorded before upload. Empty staging state must not erase those URLs.
    ...(state.fileAttachments?.length ? { fileAttachments: state.fileAttachments } : {}),
    error: state.status === 'failed', runtimeItems: state.items ?? {},
    terminalStatus: state.status, diagnostic: state.error ?? undefined,
    persistenceWarnings: state.persistenceWarnings,
    branch: state.branch ?? undefined,
    ...(state.goal ? { meta: state.goal } : {}),
  }
}

/** La respuesta guardada, con su foto del servidor. Un turno detenido sin escribir nada no tiene respuesta: se dice como
 *  diagnóstico, no como texto de Levy (las filas anteriores al 22 dic 2026 traen «Turno interrumpido.» en el contenido). */
export function mensajeGuardado(state: DurableSnapshot, content: string, error?: string | null): Partial<ChatMessage> {
  const diagnostic = error ?? state.error ?? undefined
  const mudo = state.status === 'interrupted' && state.text === ''
  return { ...snapshotMessage({ ...state, text: mudo ? '' : content }), diagnostic: diagnostic || (mudo ? trMarca('Turno interrumpido.') : undefined) }
}

const TEXTO_DETENIDO = 'Turno interrumpido.'

/**
 * Filas anteriores al 22 dic 2026: un turno detenido sin respuesta se guardó con «Turno interrumpido.» como si Levy lo
 * hubiera escrito, y se veía dos veces (texto y aviso). Solo en lo que se carga: contenido vacío y el aviso como
 * diagnóstico; la base no se toca. Pide el texto exacto Y el estado `interrupted`. Si la foto del servidor trae un
 * parcial, se muestra ese; un error guardado manda sobre el aviso.
 */
export function normalizarDetenido<T extends { role: string; content: string; metadata?: MessageMetadata | null; diagnostic?: string }>(m: T): T {
  if (m.role !== 'assistant' || m.metadata?.terminalStatus !== 'interrupted' || (m.content && m.content !== TEXTO_DETENIDO)) return m
  const parcial = m.metadata.runtimeSnapshot?.text ?? ''
  if (parcial === TEXTO_DETENIDO) return m // lo escribió el motor: es respuesta
  return { ...m, content: parcial, diagnostic: m.metadata.error || m.diagnostic || (parcial.trim() ? undefined : trMarca('Turno interrumpido.')) }
}

export interface FilaMensaje { id: string; role: 'user' | 'assistant'; content: string; created_at: string; audio_url?: string | null; image_url?: string | null; metadata?: MessageMetadata | null; diagnostic?: string }

/** Reconstruye un ChatMessage desde la fila persistida, con los extras del turno guardados en metadata. */
export function mensajeDesdeFila(fila: FilaMensaje): ChatMessage {
  const m = normalizarDetenido(fila)
  const meta = m.metadata
  const diagnostic = meta?.error ?? m.diagnostic
  return {
    id: m.id,
    role: m.role,
    content: m.content,
    timestamp: new Date(m.created_at),
    audioUrl: m.audio_url ?? undefined,
    imageUrl: m.image_url ?? undefined,
    metadata: meta ?? undefined,
    fileAttachments: meta?.fileAttachments ?? undefined,
    tasks: meta?.tasks ?? undefined,
    toolSummaries: meta?.toolSummaries ?? undefined,
    questionPrompts: meta?.questionPrompts ?? undefined,
    usage: meta?.usage ?? undefined,
    compact: meta?.compact,
    nativeSessionId: meta?.nativeSessionId,
    downgrade: meta?.downgrade ?? undefined,
    // Tools expandibles en sesiones recargadas (turnos post-30 jul 2026; los
    // viejos no guardaron toolCalls/inputs/outputs y simplemente no traen pills).
    toolCalls: meta?.toolCalls ?? undefined,
    toolInputs: meta?.toolInputs ?? undefined,
    toolOutputs: meta?.toolOutputs ?? undefined,
    diagnostic,
    ...(meta?.runtimeSnapshot ? mensajeGuardado(meta.runtimeSnapshot, m.content, diagnostic) : {}),
    terminalStatus: meta?.terminalStatus,
  }
}

/** La fila que llega (realtime, relectura) sobre el mensaje del mismo turno que ya está en pantalla. */
export function fundirGuardado(existing: ChatMessage, entrante: ChatMessage, cargando: boolean): ChatMessage {
  const msg = normalizarDetenido(entrante)
  const foto = msg.metadata?.runtimeSnapshot
  const fundido: ChatMessage = {
    ...existing, ...msg,
    ...(foto ? mensajeGuardado(foto, msg.content, msg.metadata?.error ?? msg.diagnostic) : {}),
    // The stream closure still addresses this ID. Changing it to a DB
    // UUID mid-stream would detach all subsequent deltas from the row.
    id: existing.id, timestamp: existing.timestamp,
    streaming: existing.streaming && cargando,
    audioUrl: msg.audioUrl ?? existing.audioUrl, imageUrl: msg.imageUrl ?? existing.imageUrl,
    fileAttachments: msg.fileAttachments ?? msg.metadata?.fileAttachments
      ?? (foto?.fileAttachments?.length ? foto.fileAttachments : existing.fileAttachments),
    metadata: { ...existing.metadata, ...msg.metadata },
  }
  // Detenido y guardado sin texto: lo que la pantalla alcanzó a recibir no se borra.
  if (msg.role === 'assistant' && msg.metadata?.terminalStatus === 'interrupted' && !fundido.content && existing.content !== TEXTO_DETENIDO) fundido.content = existing.content
  return fundido
}

export interface ResumeMeta { editTurnId?: string | null; turnId: string | null; userMessage: string; audioUrl?: string | null; imageUrl?: string | null; startedAt?: number; protocol?: string; origen?: { tipo: 'espontanea' | 'despertador'; etiqueta?: string; despertadorId?: string } }

/** Turn identity, never message text, identifies a recovered pair. This also
 * replaces a previously saved assistant in place without duplicating the user. */
export function restoreTurnPair(messages: ChatMessage[], meta: ResumeMeta, assistantId: string, userId: string): ChatMessage[] {
  // Mensaje del user de este turno que llegó SIN identidad (1 oct 2026): el transcript de una sesión solo-SDK
  // lo trae sin turnId y, al reenganchar, se insertaba el par OTRA VEZ (el mensaje duplicado con «Razonando» en
  // medio). Solo se adopta el ÚLTIMO mensaje del user, sin turnId, con el mismo texto y a menos de 2 min del
  // inicio del turno: dos «ok» seguidos no se confunden porque el anterior ya trae su turnId.
  const adoptado = !!meta.turnId && !messages.some(m => m.role === 'user' && m.metadata?.turnId === meta.turnId)
    ? [...messages].reverse().find(m => m.role === 'user')
    : undefined
  const adoptable = adoptado && !adoptado.metadata?.turnId && adoptado.content.trim() === meta.userMessage.trim()
    && (meta.startedAt === undefined || Math.abs(adoptado.timestamp.getTime() - meta.startedAt) < 2 * 60_000)
    ? adoptado : undefined
  const owns = (message: ChatMessage) => !!meta.turnId && (message.metadata?.turnId === meta.turnId || message === adoptable)
  const existingUser = messages.find(message => owns(message) && message.role === 'user')
  const existingAssistant = messages.find(message => owns(message) && message.role === 'assistant')
  const timestamp = new Date(meta.startedAt ?? Date.now())
  // startedAt (1 oct 2026): el orden del hilo es por inicio de turno, no por la hora de la fila (que puede ser la de su final).
  const inicio = meta.startedAt !== undefined ? { startedAt: meta.startedAt } : {}
  const user: ChatMessage = { ...existingUser, id: existingUser?.id ?? userId, role: 'user', content: meta.userMessage, timestamp: existingUser?.timestamp ?? timestamp, audioUrl: meta.audioUrl ?? undefined, imageUrl: meta.imageUrl ?? undefined, metadata: { ...existingUser?.metadata, ...vinculoEdicion(meta.editTurnId, meta.turnId), turnId: meta.turnId ?? undefined, ...inicio } }
  // A reattached turn is live again: a stale connection diagnostic would lie.
  const assistant: ChatMessage = { ...existingAssistant, id: assistantId, role: 'assistant', content: existingAssistant?.content ?? '', timestamp: existingAssistant?.timestamp ?? timestamp, streaming: true, sinAceptar: undefined, diagnostic: undefined, metadata: { ...existingAssistant?.metadata, turnId: meta.turnId ?? undefined, ...inicio } }
  const origen = meta.origen ? { origen: meta.origen } : {}
  if (meta.origen) { user.metadata = { ...user.metadata, ...origen }; assistant.metadata = { ...assistant.metadata, ...origen } }
  const first = messages.findIndex(owns)
  const remaining = messages.filter(message => !owns(message) && message.id !== assistantId && message.id !== userId)
  // Respuesta espontánea (chat vivo): Daniel no escribió nada; no se inventa su burbuja.
  remaining.splice(first < 0 ? remaining.length : first, 0, ...(meta.origen?.tipo === 'espontanea' ? [assistant] : [user, assistant]))
  return remaining
}
