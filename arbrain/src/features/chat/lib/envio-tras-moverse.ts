/**
 * Enviar y cambiarte de conversación antes de que el mensaje salga (15 dic 2026).
 *
 * Daniel: «envío el mensaje, me paso a otra conversación, vuelvo y a veces no se envía, vuelve a aparecer en la input bar».
 * Un mensaje con fotos sale DESPUÉS de subirlas (segundos con una captura grande) y uno con una imagen o una nota de voz aún
 * en preparación espera a que entre al borrador. Si en ese lapso abrías otra conversación, el envío se cancelaba y el
 * borrador volvía a la caja de la conversación de origen: Enter no valía.
 *
 * Ahora el mensaje sale en SU conversación por la misma cola durable que lleva el primer mensaje de cada conversación
 * nueva (`deliverOfflineChat`: el servidor lo acepta con su turnId y lo corre aunque la pantalla esté en otra parte). La
 * pantalla que tienes abierta no se toca: la burbuja y la respuesta aparecen en la conversación de origen al volver.
 * Solo vuelve a la caja lo que no puede salir sin la pantalla: editar un mensaje anterior y los comandos («/…»).
 */
import { offlineEnvelope, type ChatIntent, type OfflineChatEnvelope } from './offline-envelope'

export type SalidaDelEnvio = 'enviar-aqui' | 'enviar-en-su-conversacion' | 'devolver'

export interface MomentoDelEnvio {
  /** Desde el toque cambió la conversación abierta (o su cuenta). */
  seMovio: boolean
  editando: boolean
  desdeCola: boolean
  esComando: boolean
}

/** Qué hacer con un envío cuando ya está listo para salir (fotos subidas, imágenes y notas de voz preparadas). */
export function salidaDelEnvio(m: MomentoDelEnvio): SalidaDelEnvio {
  if (!m.seMovio) return 'enviar-aqui'
  // Editar rebobina la conversación que está a la vista y los comandos los ejecuta la pantalla: sin ella, a su caja.
  if (m.editando || m.desdeCola || m.esComando) return 'devolver'
  return 'enviar-en-su-conversacion'
}

export interface PedidoEnSuConversacion {
  owner: string
  chatSessionId: string
  account: string
  message: string
  imageUrl?: string
  effort?: string
  /** La conversación aún no existe en la nube (nueva, o creada aquí y sin confirmar). */
  createConversation?: boolean
  source: 'mobile' | 'desktop'
  route: string
}

type Alcance = { localOwner: string; account: string; conversationId: string | null }

export interface DepsEnSuConversacion {
  turnId: () => string
  isOnline: () => boolean
  cachedSelection: (scope: Alcance) => ChatIntent | undefined
  selectionRevision: (scope: Alcance) => number
  refreshSelection: (scope: Alcance) => Promise<ChatIntent>
  queueChatPrompt: (input: { prompt: string; route: string; contextPackId: null; localContext: { chatEnvelope: OfflineChatEnvelope } }) => Promise<{ id: string }>
  confirmQueuedChatSelection: (id: string, owner: string, intent: ChatIntent) => Promise<{ status: string }>
  syncChatQueue: (owner: string) => Promise<unknown>
  /** Punto amarillo en la barra y presencia del bus: Daniel acaba de escribir en esa conversación. */
  marcar?: (chatSessionId: string) => void
}

export type ResultadoEnSuConversacion =
  | { ok: true; turnId: string; queueId: string; /** false = guardado; espera confirmar modelo en su conversación. */ sale: boolean }
  | { ok: false; motivo: string }

/**
 * Guarda el mensaje en la cola durable con el destino fijado y lo despacha, sin pintar nada en la pantalla abierta.
 * Mismo protocolo que `sendMessage` (useChat): la selección de modelo y esfuerzo se toma de la caché de esa conversación;
 * si no se conoce, se consulta y se adopta solo si nada cambió desde el toque. Sin selección queda como borrador a la
 * vista en su conversación (ChatDraftStatus), nunca perdido. La cola reintenta sola con el mismo turnId.
 */
export async function enviarEnSuConversacion(p: PedidoEnSuConversacion, d: DepsEnSuConversacion): Promise<ResultadoEnSuConversacion> {
  const message = p.message.trim()
  if (!message) return { ok: false, motivo: 'mensaje vacío' }
  const scope: Alcance = { localOwner: p.owner, account: p.account, conversationId: p.createConversation ? null : p.chatSessionId }
  const atSend = d.cachedSelection(scope)
  const revision = d.selectionRevision(scope)
  const conEsfuerzo = (i: ChatIntent): ChatIntent => ({ ...i, ...(p.effort ? { effort: p.effort } : {}) })
  let intent: ChatIntent | undefined = atSend ? conEsfuerzo({ ...atSend, conversationId: atSend.conversationId ?? p.chatSessionId }) : undefined
  const turnId = d.turnId()
  let queued: { id: string }
  try {
    const chatEnvelope = offlineEnvelope({
      version: 2, expectedOwnerId: p.owner, chatSessionId: p.chatSessionId, turnId, ...(intent ? { intent } : {}),
      account: p.account, message, source: p.source, liveWorkspace: false, effort: p.effort, imageUrl: p.imageUrl,
      createConversation: !!p.createConversation,
    })
    queued = await d.queueChatPrompt({ prompt: message, route: p.route, contextPackId: null, localContext: { chatEnvelope } })
  } catch (error) {
    return { ok: false, motivo: error instanceof Error ? error.message : String(error) }
  }
  d.marcar?.(p.chatSessionId)
  if (!intent && d.isOnline()) {
    try {
      const selected = await d.refreshSelection(scope)
      if (d.selectionRevision(scope) !== revision) throw new Error('changed after tap')
      const candidato = conEsfuerzo({ ...selected, conversationId: p.chatSessionId })
      const updated = await d.confirmQueuedChatSelection(queued.id, p.owner, candidato)
      if (updated.status !== 'cancelled') intent = candidato
    } catch { intent = undefined }
  }
  if (!intent) return { ok: true, turnId, queueId: queued.id, sale: false }
  if (d.isOnline()) void d.syncChatQueue(p.owner).catch(() => { /* la revisión de la cola lo reintenta con el mismo turnId */ })
  return { ok: true, turnId, queueId: queued.id, sale: true }
}

/** Mismo criterio que el envío normal: el servidor solo empuja al teléfono si quien escribe es un teléfono. */
export function fuenteDelDispositivo(userAgent: string): 'mobile' | 'desktop' {
  return /Mobi|Android|iPhone|iPad|iPod/i.test(userAgent) ? 'mobile' : 'desktop'
}
