/**
 * Indicaciones al turno vivo de Codex (22 dic 2026): `turn/steer` del App Server con `expectedTurnId` exacto.
 *
 * Que el App Server conteste «ok» NO prueba que el modelo la recibió: solo que quedó en la cola del turno. Medido con
 * los binarios 0.177.3 y 0.153.2 contra un modelo falso: una indicación aceptada mientras corre una herramienta se
 * descarta en silencio si llega un Stop. La prueba es el ítem `userMessage` con NUESTRO `clientId`: ahí entró a la
 * historia que lee la siguiente llamada al modelo. Solo eso la marca como leída.
 *
 * El App Server no deduplica por `clientUserMessageId` (dos steers iguales = dos mensajes), así que un id se escribe
 * una sola vez en la vida. Desenlaces:
 *  - confirmada: llegó su ítem.
 *  - rechazada: el servidor contestó que no la tomó, o nunca se escribió. Puede salir como turno propio.
 *  - ninguno: timeout, conexión caída o aceptada sin ítem al cerrar. No se reenvía; quien llama la deja a la vista.
 */
import type { RuntimeUpdate } from './codex-events.js'
import { RpcError } from './codex-rpc.js'

export interface AvisosIndicacion { confirmada: () => void; rechazada: (motivo: string) => void }
/** Canal de un motor que confirma la entrega de forma asíncrona. `disponible` se consulta justo antes de `enviar`. */
export interface CanalConfirmado {
  readonly disponible: boolean
  enviar: (id: string, texto: string, avisos: AvisosIndicacion) => void
}

/** Rechazos que garantizan que el mensaje no entró: petición inválida, sin método, parámetros inválidos y cola llena
 *  (local o del servidor). Un -32603 pudo fallar a medias: es incierto. */
const NO_ENTRO = new Set([-32600, -32601, -32602, -32001])

export class CanalIndicaciones implements CanalConfirmado {
  private soporta = false
  private cerrado = false
  private enCurso: Promise<void> | null = null
  private readonly escritas = new Set<string>()
  private readonly enVuelo = new Map<string, AvisosIndicacion>()

  constructor(private o: {
    client: { request: (method: string, params?: unknown, timeoutMs?: number) => Promise<unknown>; readonly closed: boolean }
    threadId: string
    turnId: string
    signal?: AbortSignal
    /** Edición cliente: la guardia registra el mensaje de la persona antes de que el modelo lo vea. */
    antes?: (texto: string) => Promise<void>
    timeoutMs?: number
  }) {}

  /** Una petición a la vez (el orden importa), con el turno vivo y un motor que ya demostró que identifica mensajes. */
  get disponible(): boolean {
    return this.soporta && !this.cerrado && !this.enCurso && !this.o.signal?.aborted && !this.o.client.closed
  }

  enviar(id: string, texto: string, avisos: AvisosIndicacion): void {
    if (this.escritas.has(id)) return
    if (!this.disponible) { avisos.rechazada('El turno ya no recibe indicaciones.'); return }
    this.escritas.add(id)
    this.enVuelo.set(id, avisos)
    this.enCurso = this.despachar(id, texto).finally(() => { this.enCurso = null })
  }

  private async despachar(id: string, texto: string): Promise<void> {
    try { await this.o.antes?.(texto) }
    catch { this.rechazar(id, 'La guardia no pudo registrar la indicación.'); return }
    if (this.cerrado || this.o.signal?.aborted) { this.rechazar(id, 'El turno se cerró antes de enviarla.'); return }
    try {
      const r = await this.o.client.request('turn/steer', {
        threadId: this.o.threadId, expectedTurnId: this.o.turnId, clientUserMessageId: id, input: [{ type: 'text', text: texto }],
      }, this.o.timeoutMs ?? 10_000) as { turnId?: unknown } | null
      if (r?.turnId !== this.o.turnId) this.cerrado = true
    } catch (error) {
      if (error instanceof RpcError && NO_ENTRO.has(error.code)) this.rechazar(id, error.message)
      // Incierta: no se manda nada más por aquí, pero su ítem todavía puede llegar y confirmarla.
      else this.cerrado = true
    }
  }

  /** Si una no entra, las de atrás tampoco: adelantarlas cambiaría el orden en que las escribió la persona. */
  private rechazar(id: string, motivo: string): void {
    this.cerrado = true
    const avisos = this.enVuelo.get(id)
    if (!avisos) return // ya confirmada por su ítem
    this.enVuelo.delete(id)
    avisos.rechazada(motivo)
  }

  /** Cada novedad del turno, en orden y antes de publicarla: así la nota cae justo en su lugar del texto. */
  observar(u: RuntimeUpdate): void {
    if (u.type !== 'item' || u.item.kind !== 'userMessage' || !('clientId' in u.item.data)) return
    // El mensaje que abre el turno ya trae el campo (null): una versión sin él nunca podría confirmar y no se usa.
    this.soporta = true
    const id = u.item.data.clientId
    if (u.item.status !== 'completed' || typeof id !== 'string') return
    const avisos = this.enVuelo.get(id)
    if (!avisos) return
    this.enVuelo.delete(id)
    avisos.confirmada()
  }

  /** Fin del turno: espera la respuesta que falte (acotada por el timeout) para distinguir un rechazo de una incierta. */
  async cerrar(): Promise<void> {
    this.cerrado = true
    await this.enCurso
  }
}

const canales = new Map<string, CanalIndicaciones>()
const clave = (account: string, threadId: string, turnId: string) => JSON.stringify([account, threadId, turnId])

export function abrirCanal(account: string, o: ConstructorParameters<typeof CanalIndicaciones>[0]): { canal: CanalIndicaciones; cerrar: () => Promise<void> } {
  const k = clave(account, o.threadId, o.turnId), canal = new CanalIndicaciones(o)
  canales.set(k, canal)
  return { canal, cerrar: async () => { canales.delete(k); await canal.cerrar() } }
}

/** El canal del turno NATIVO exacto que corre en este proceso; null si no hay. */
export function canalCodex(turn: { account: string; nativeThreadId: string | null; nativeTurnId: string | null }): CanalConfirmado | null {
  return turn.nativeThreadId && turn.nativeTurnId ? canales.get(clave(turn.account, turn.nativeThreadId, turn.nativeTurnId)) ?? null : null
}
