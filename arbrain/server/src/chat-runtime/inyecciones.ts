/**
 * Inyección a mitad de turno (7 oct 2026, pedido de Daniel: «como Claude Code: le escribo
 * mientras trabaja y lo lee sin que yo lo detenga»).
 *
 * Un mensaje de Daniel que llega con un turno SUYO corriendo en la misma conversación no
 * espera en la fila: queda aquí como `pending`, el worker dueño del turno lo empuja al
 * proceso vivo del motor (Claude: SDKUserMessage con priority 'next', que el CLI pliega en
 * la siguiente frontera de herramienta) y lo marca `sent`. Codex (`codex-indicaciones.ts`) confirma después:
 * la inyección sigue `pending` con `despachada_en` desde que se escribe hasta que el motor prueba que la leyó. En ese
 * estado ni se reenvía, ni se retira, ni se reencola: si el turno cierra sin prueba queda `unread`, a la vista y en pausa.
 *
 * Nunca se pierde: si el turno termina antes de que el worker lo empuje, o el motor no
 * acepta inyecciones, `release` lo convierte en un turno normal de la fila con LA MISMA
 * identidad (turnId = id de la inyección) y el mismo input congelado. La decisión
 * «inyectar o encolar» se toma en una transacción contra el estado del turno, y `release`
 * corre después de `complete`: SQLite serializa ambas, así que no hay hueco entre procesos.
 */
import Database from 'better-sqlite3'
import { ChatJournal, esTurnoSintetico, type TurnIdentity, type TurnRecord } from './journal.js'

/** unread = Daniel detuvo el turno antes de que el modelo lo leyera: no se reencola solo; el cliente lo
 * devuelve a su fila EN PAUSA (decisión del 7 oct: nunca se descarta, nunca sale sin que él lo decida). */
export type InjectionStatus = 'pending' | 'sent' | 'requeued' | 'unread'
export interface Injection {
  id: string
  target: TurnIdentity
  input: unknown
  status: InjectionStatus
  createdAt: number
  sentAt: number | null
  /** Última herramienta del turno cuando el motor lo tomó: ahí se pinta en la actividad. */
  afterToolId: string | null
  /** Ya se escribió al motor y falta su confirmación: reenviarla podría duplicarla. */
  despachadaEn: number | null
}
/** Lo que la web necesita para pintar una inyección dentro de la actividad del turno. */
export interface InjectionView { injectionId: string; message: string; status: InjectionStatus; afterToolId: string | null; at: number; trasTexto?: number; ancla?: string; abierta?: boolean
  /** Fotos del mensaje (1 nov 2026, opción B): el motor no las toma a media vuelta; esperan aquí y salen como su turno. */
  imageUrl?: string }

/** Dónde cae una inyección en el texto de la respuesta: largo del texto (en vivo, sin separadores) y su cola. */
export interface PosicionEnTexto { trasTexto: number; ancla: string; abierta: boolean }
const LARGO_ANCLA = 60
/** Lo que marca que el motor ya tomó lo inyectado: otra llamada al modelo (tras un resultado de herramienta o un
 * `init` con el mensaje) o el fin del turno. Misma regla que la web (`src/features/chat/lib/inyecciones.ts`). */
const CIERRA = new Set(['tool_result', 'init', 'result', 'terminal'])

/**
 * El lugar de cada inyección en el texto (1 nov 2026, captura de las 08:13: el mensaje del dueño se pintaba ARRIBA
 * de la respuesta que Levy ya estaba escribiendo). Recorre los eventos del turno en orden: `user_injected` abre la
 * nota en el largo del texto de ese instante; el texto que llega mientras siga abierta la empuja al final del tramo
 * (el motor la lee en su siguiente llamada, no a media frase); un evento de `CIERRA` la fija. El texto de una vuelta
 * de la meta no cuenta: vive aparte, como en el snapshot (`chat-job.ts`).
 */
export function posicionesEnTexto(eventos: Iterable<unknown>): Map<string, PosicionEnTexto> {
  const out = new Map<string, PosicionEnTexto>()
  const abiertas = new Set<string>()
  let texto = '', enVuelta = false
  const fijar = (id: string, abierta: boolean) => out.set(id, { trasTexto: texto.length, ancla: texto.slice(Math.max(0, texto.length - LARGO_ANCLA)), abierta })
  for (const raw of eventos) {
    const e = raw as { type?: unknown; text?: unknown; injectionId?: unknown; meta?: { vueltas?: unknown[] } } | null
    if (!e || typeof e.type !== 'string') continue
    if (abiertas.size && CIERRA.has(e.type)) { for (const id of abiertas) fijar(id, false); abiertas.clear() }
    if (e.type === 'text_delta' && typeof e.text === 'string') {
      if (enVuelta) continue
      texto += e.text
      for (const id of abiertas) fijar(id, true)
    } else if (e.type === 'goal') enVuelta = Array.isArray(e.meta?.vueltas) && e.meta.vueltas.length > 0
    else if (e.type === 'user_injected' && typeof e.injectionId === 'string') { abiertas.add(e.injectionId); fijar(e.injectionId, true) }
  }
  return out
}
/** Fotos o audio: el motor no los toma a media vuelta (inyeccion-motor.ts). Esperan aquí y salen como su propio turno. */
export function esperaAlTurno(input: unknown): boolean {
  const i = input as { imageUrl?: unknown; audioUrl?: unknown } | null
  return !!i && typeof i === 'object' && !!(i.imageUrl || i.audioUrl)
}

/** Editar reemplaza un mensaje ya enviado (rama nueva); una indicación se suma al turno. Nunca se confunden. */
const esEdicion = (input: unknown) => !!(input as { editOriginalText?: unknown } | null)?.editOriginalText

/** El texto que puede viajar como indicación; null = adjuntos, comando o edición: sale como su propio turno. */
export function textoIndicacion(input: unknown): string | null {
  const message = (input as { message?: unknown } | null)?.message
  return typeof message === 'string' && message.trim() && !message.trim().startsWith('/') && !esperaAlTurno(input) && !esEdicion(input) ? message : null
}

/** La inyección quedó registrada contra el turno vivo `into`. */
export interface Injected { into: TurnRecord; injection: Injection }

const VIVO = ['dispatching', 'running', 'waiting']

export class ChatInjections {
  constructor(private db: Database.Database, private journal: ChatJournal, private clock: () => number = Date.now) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS chat_runtime_injections (
        injection_id TEXT PRIMARY KEY,
        target_turn_id TEXT NOT NULL REFERENCES chat_runtime_turns(turn_id),
        owner TEXT NOT NULL,
        account TEXT NOT NULL,
        conversation_id TEXT NOT NULL,
        input_json TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('pending','sent','requeued','unread')),
        created_at INTEGER NOT NULL,
        sent_at INTEGER,
        sent_by TEXT,
        after_tool_id TEXT
      );
      CREATE INDEX IF NOT EXISTS chat_runtime_injections_target ON chat_runtime_injections(target_turn_id, status, created_at);
    `)
    // Columna de la entrega confirmada (22 dic 2026). El agent-server y el corredor abren la misma base a la vez.
    if (!this.tieneDespacho()) try { db.exec('ALTER TABLE chat_runtime_injections ADD COLUMN despachada_en INTEGER') } catch (error) { if (!this.tieneDespacho()) throw error }
  }

  private tieneDespacho(): boolean {
    return (this.db.pragma('table_info(chat_runtime_injections)') as Array<{ name: string }>).some(c => c.name === 'despachada_en')
  }

  /** Lo que el endpoint intenta antes de `accept` cuando el cliente pide «inyectar si se puede».
   * Inyecta solo en un turno HUMANO vivo de la misma conversación. null = no se inyectó y no se
   * escribió nada: quien llama hace el `accept` normal (que además cede los avisos ante Daniel).
   * Idempotente por id: un reintento de una inyección ya registrada devuelve la misma. */
  tryInject(id: TurnIdentity, input: unknown): Injected | null {
    if (esEdicion(input)) return null
    return this.db.transaction((): Injected | null => {
      const previa = this.get(id.turnId)
      if (previa) {
        if (previa.target.owner !== id.owner || previa.target.account !== id.account || previa.target.conversationId !== id.conversationId) throw new Error('Injection id conflicts with an existing request')
        const into = this.journal.get(previa.target)
        // Ya se reencoló: el reintento es el turno normal que nació de ella (accept idempotente).
        if (previa.status === 'requeued') return null
        return { into: into!, injection: previa }
      }
      // Ya es turno, o se retiró antes de llegar (`retirar` dejó la lápida): el accept normal lo resuelve sin duplicar.
      if (this.journal.get(id) || this.journal.cancellationRequested(id)) return null
      const vivo = this.db.prepare(`SELECT turn_id FROM chat_runtime_turns WHERE owner = ? AND account = ? AND conversation_id = ? AND status IN (${VIVO.map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 1`)
        .get(id.owner, id.account, id.conversationId, ...VIVO) as { turn_id: string } | undefined
      const into = vivo ? this.journal.get({ ...id, turnId: vivo.turn_id }) : null
      // Con mensajes humanos esperando delante, inyectar rompería el orden: va detrás de ellos.
      if (!into || esTurnoSintetico(into.input) || this.journal.cancellationRequested(into) || this.humanoEnFila(id)) return null
      const now = this.clock()
      this.db.prepare(`INSERT INTO chat_runtime_injections (injection_id, target_turn_id, owner, account, conversation_id, input_json, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`)
        .run(id.turnId, into.turnId, id.owner, id.account, id.conversationId, JSON.stringify(input), now)
      this.journal.relevos.invalidar(into, true, input)
      return { into, injection: this.get(id.turnId)! }
    }).immediate()
  }

  get(injectionId: string): Injection | null {
    const row = this.db.prepare('SELECT * FROM chat_runtime_injections WHERE injection_id = ?').get(injectionId) as Record<string, unknown> | undefined
    return row ? decode(row) : null
  }

  /** Pendientes de un turno, en orden de llegada. */
  pending(target: Pick<TurnIdentity, 'turnId'>): Injection[] {
    return (this.db.prepare(`SELECT * FROM chat_runtime_injections WHERE target_turn_id = ? AND status = 'pending' ORDER BY created_at, rowid`).all(target.turnId) as Record<string, unknown>[]).map(decode)
  }

  /** Todas las que alcanzaron el turno (para el payload de entrega y la UI). */
  sent(target: TurnIdentity): Injection[] {
    return (this.db.prepare(`SELECT * FROM chat_runtime_injections WHERE target_turn_id = ? AND status = 'sent' ORDER BY sent_at, rowid`).all(target.turnId) as Record<string, unknown>[]).map(decode)
  }

  /** El worker dueño ya la empujó al motor. false = otro la reencoló primero (no se cuenta dos veces).
   * Guarda la última herramienta del turno en ese instante: es «el punto donde el motor lo tomó». */
  markSent(injectionId: string, workerId: string): boolean {
    const row = this.db.prepare('SELECT target_turn_id FROM chat_runtime_injections WHERE injection_id = ?').get(injectionId) as { target_turn_id: string } | undefined
    const afterToolId = row ? this.lastToolId(row.target_turn_id) : null
    return this.db.prepare(`UPDATE chat_runtime_injections SET status = 'sent', sent_at = ?, sent_by = ?, after_tool_id = ? WHERE injection_id = ? AND status = 'pending'`)
      .run(this.clock(), workerId, afterToolId, injectionId).changes === 1
  }

  /** Reclama la única escritura al motor. false = ya se escribió, se retiró o se reencoló. */
  despachar(injectionId: string, workerId: string): boolean {
    return this.db.prepare(`UPDATE chat_runtime_injections SET despachada_en = ?, sent_by = ? WHERE injection_id = ? AND status = 'pending' AND despachada_en IS NULL`)
      .run(this.clock(), workerId, injectionId).changes === 1
  }

  /** El motor confirmó que NO la tomó: vuelve a ser una pendiente normal. */
  desistir(injectionId: string): void {
    this.db.prepare(`UPDATE chat_runtime_injections SET despachada_en = NULL, sent_by = NULL WHERE injection_id = ? AND status = 'pending'`).run(injectionId)
  }

  /** Stop antes de que el modelo las leyera (enviadas o aún pendientes): no se reencolan solas. */
  markUnread(target: Pick<TurnIdentity, 'turnId'>, injectionIds: string[]): Injection[] {
    return this.db.transaction(() => {
      const marked: Injection[] = []
      for (const id of injectionIds) {
        const changed = this.db.prepare(`UPDATE chat_runtime_injections SET status = 'unread' WHERE injection_id = ? AND target_turn_id = ? AND status IN ('pending','sent')`).run(id, target.turnId).changes
        if (changed === 1) marked.push(this.get(id)!)
      }
      return marked
    }).immediate()
  }

  /** Escritas al motor de un turno YA CERRADO y nunca confirmadas: no se sabe si las leyó. */
  dudosas(target: Pick<TurnIdentity, 'turnId'>): Injection[] {
    return (this.db.prepare(`SELECT * FROM chat_runtime_injections WHERE target_turn_id = ? AND despachada_en IS NOT NULL AND status IN ('pending','unread') ORDER BY created_at, rowid`).all(target.turnId) as Record<string, unknown>[]).map(decode)
  }

  /** Todas las inyecciones de un turno, para el reenganche (`resume_meta`) y la entrega. */
  ofTurn(target: Pick<TurnIdentity, 'turnId'>): InjectionView[] {
    return (this.db.prepare('SELECT * FROM chat_runtime_injections WHERE target_turn_id = ? ORDER BY created_at, rowid').all(target.turnId) as Record<string, unknown>[])
      .map(decode).map(view)
  }

  private lastToolId(turnId: string): string | null {
    const row = this.db.prepare(`SELECT json_extract(event_json, '$.toolId') AS tool FROM chat_runtime_events WHERE turn_id = ? AND json_extract(event_json, '$.type') = 'tool_start' ORDER BY cursor DESC LIMIT 1`).get(turnId) as { tool: string | null } | undefined
    return row?.tool ?? null
  }

  /** El motor no la tomó (turno cerrándose, Codex): vuelve a pendiente para la fila. */
  unmarkSent(injectionId: string): void {
    this.db.prepare(`UPDATE chat_runtime_injections SET status = 'pending', sent_at = NULL, sent_by = NULL WHERE injection_id = ? AND status = 'sent'`).run(injectionId)
  }

  /**
   * El dueño quita o edita un mensaje que espera aquí (1 nov 2026, opción B: fotos en fila por el servidor). Solo se
   * retira lo que sigue `pending`: queda `unread` (vuelve a ser del dispositivo y nunca sale sola). Si el id aún no
   * llegó (el POST va en camino), deja una lápida en el journal: cuando llegue, ni se inyecta ni se acepta.
   * `salio` = ya es su propio turno (o el motor la tomó): no se toca.
   */
  retirar(id: TurnIdentity): { retirada: boolean; estado: InjectionStatus | 'desconocida' } {
    return this.db.transaction(() => {
      const previa = this.get(id.turnId)
      if (previa) {
        if (previa.target.owner !== id.owner || previa.target.account !== id.account || previa.target.conversationId !== id.conversationId) throw new Error('Injection id conflicts with an existing request')
        // Escrita al motor sin confirmar: pudo entrar; decir «retirada» sería mentira.
        if (previa.status !== 'pending' || previa.despachadaEn !== null) return { retirada: previa.status === 'unread', estado: previa.status }
        this.db.prepare(`UPDATE chat_runtime_injections SET status = 'unread' WHERE injection_id = ? AND status = 'pending'`).run(id.turnId)
        return { retirada: true, estado: 'unread' as const }
      }
      if (this.journal.get(id)) return { retirada: false, estado: 'requeued' as const }
      this.journal.requestCancellation(id)
      return { retirada: true, estado: 'desconocida' as const }
    }).immediate()
  }

  /** El turno terminó con inyecciones sin empujar: cada una vuelve a la fila como turno normal, con su
   * propia identidad e input. Llamar DESPUÉS de cerrar el turno en el journal. Si el turno se detuvo
   * (`stopped`), o el motor pudo haberla leído sin confirmarlo, no salen solas: quedan `unread` y el cliente las ofrece en su fila en pausa. */
  release(target: Pick<TurnIdentity, 'turnId'>, stopped = false): TurnRecord[] {
    if (stopped) { this.markUnread(target, this.pending(target).map(i => i.id)); return [] }
    this.markUnread(target, this.pending(target).filter(i => i.despachadaEn !== null).map(i => i.id))
    return this.db.transaction(() => {
      const turnos: TurnRecord[] = []
      for (const injection of this.pending(target)) {
        const changed = this.db.prepare(`UPDATE chat_runtime_injections SET status = 'requeued' WHERE injection_id = ? AND status = 'pending'`).run(injection.id).changes
        if (changed !== 1) continue
        // Una lápida de `retirar` nunca debe tumbar la transacción (y con ella a las demás): esa no sale.
        if (this.journal.cancellationRequested({ ...injection.target, turnId: injection.id })) { this.db.prepare(`UPDATE chat_runtime_injections SET status = 'unread' WHERE injection_id = ?`).run(injection.id); continue }
        turnos.push(this.journal.accept({ ...injection.target, turnId: injection.id }, injection.input).turn)
      }
      return turnos
    }).immediate()
  }

  private humanoEnFila(id: TurnIdentity): boolean {
    const rows = this.db.prepare(`SELECT input_json FROM chat_runtime_turns WHERE owner = ? AND account = ? AND conversation_id = ? AND status = 'queued'`)
      .all(id.owner, id.account, id.conversationId) as Array<{ input_json: string }>
    return rows.some(row => !esTurnoSintetico(JSON.parse(row.input_json)))
  }
}

export function view(injection: Injection): InjectionView {
  const { message, imageUrl } = (injection.input ?? {}) as { message?: unknown; imageUrl?: unknown }
  return { injectionId: injection.id, message: typeof message === 'string' ? message : '', status: injection.status, afterToolId: injection.afterToolId, at: injection.sentAt ?? injection.createdAt,
    ...(typeof imageUrl === 'string' && imageUrl ? { imageUrl } : {}) }
}

function decode(row: Record<string, unknown>): Injection {
  return {
    id: String(row.injection_id),
    target: { owner: String(row.owner), account: String(row.account), conversationId: String(row.conversation_id), turnId: String(row.target_turn_id) },
    input: JSON.parse(String(row.input_json)),
    status: row.status as InjectionStatus,
    createdAt: Number(row.created_at),
    sentAt: row.sent_at == null ? null : Number(row.sent_at),
    afterToolId: typeof row.after_tool_id === 'string' ? row.after_tool_id : null,
    despachadaEn: row.despachada_en == null ? null : Number(row.despachada_en),
  }
}
