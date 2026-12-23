import type { Options, SDKMessage, Query } from '@anthropic-ai/claude-agent-sdk'
import { createHash } from 'node:crypto'
import { ClaudeInteractiveSession, ClaudeSubmissionCancelled, type ClaudeBackgroundEvent } from './claude-session.js'
import { ClaudeQueryAccounting } from './claude-accounting.js'
import { offerSpontaneous } from './spontaneous.js'
import { tr } from '../i18n/tr.js'

export interface ClaudeTurnScope { owner: string; account: string; conversationId: string; turnId: string }
type Entry = { session: ClaudeInteractiveSession; signature: string; configuration: Configuration; canUseTool: Options['canUseTool']; onBackground: (event: ClaudeBackgroundEvent) => void; lastUsed: number; reserved: boolean; accounting: ClaudeQueryAccounting }
type Configuration = Record<string, unknown>
type Lease = { query: Query; events: AsyncIterable<SDKMessage>; session: ClaudeInteractiveSession; release: () => void }
type SessionFactory = (scope: ClaudeTurnScope, options: Options, sink: (event: ClaudeBackgroundEvent) => void) => ClaudeInteractiveSession

/** Margen para que las tareas terminen solas antes de pasar el modelo o el esfuerzo nuevos al proceso vivo. */
export const LIVE_APPLY_AFTER_MS = 10_000
/** Tope de cada intento de aplicar la configuración en vivo. */
export const LIVE_APPLY_TIMEOUT_MS = 10_000
/** Tope de la espera completa: después el turno falla en claro y suelta la conversación (nunca espera para siempre). */
export const MAX_BACKGROUND_WAIT_MS = 90_000

const sign = (configuration: Configuration) => createHash('sha256').update(JSON.stringify(configuration)).digest('hex')
/** Lo único que el CLI cambia a mitad de sesión sin reiniciarse, confirmado con `get_settings`: modelo y esfuerzo.
 * Permisos, herramientas, entorno, carpeta, MCP, ajustes o rebobinado distintos → undefined: exige un proceso nuevo. */
export function liveSelection(from: Configuration, to: Configuration): { model: string; effort: string } | undefined {
  const { model, effort } = to
  if (typeof model !== 'string' || !model || typeof effort !== 'string' || !effort) return undefined
  return sign({ ...from, model: '', effort: '' }) === sign({ ...to, model: '', effort: '' }) ? { model, effort } : undefined
}

/** Process reuse is scoped to the whole conversation identity. Configuration
 * changes replace only an idle process and resume its native transcript; while
 * the process still has background work the message waits in line instead.
 */
export class ClaudeRuntimePool {
  private entries = new Map<string, Entry>()
  inventoryReader(scope: Pick<ClaudeTurnScope, 'owner' | 'account' | 'conversationId'>): { query: Pick<Query, 'accountInfo' | 'supportedCommands' | 'mcpServerStatus'>; isClosed: () => boolean } | undefined {
    const entry = this.entries.get(JSON.stringify([scope.owner, scope.account, scope.conversationId]))
    return entry && !entry.session.closed ? { query: entry.session.query, isClosed: () => entry.session.closed } : undefined
  }
  constructor(private create: SessionFactory = (scope, options, sink) => new ClaudeInteractiveSession(scope, options, sink), private limit = 8) {}

  open(scope: ClaudeTurnScope, options: Options, message: string, onBackground: (event: ClaudeBackgroundEvent) => void, fresh = false): Lease {
    const key = JSON.stringify([scope.owner, scope.account, scope.conversationId])
    const { canUseTool, abortController: _turnAbort, resume: _resume, ...configuration } = options
    // The SDK stamps this into process.env on its first Query. It does not
    // represent a user configuration change or a reason to restart a session.
    if (configuration.env) { configuration.env = { ...configuration.env }; delete configuration.env.CLAUDE_AGENT_SDK_VERSION }
    const signature = sign(configuration)
    let entry = this.entries.get(key)
    const resume = fresh ? undefined : options.resume ?? entry?.session.sessionId
    // Una respuesta espontánea (despertar) no bloquea: el turno de Daniel espera a que termine dentro de session.turn().
    if (entry && (entry.reserved || entry.session.foregroundBusy)) throw new Error(tr('La conversación Claude todavía está ejecutando un turno.'))
    // Rebobinar exige un proceso nuevo siempre: `resume` no entra en la firma, y uno que ya rebobinó tiene su propio turno dentro.
    if (entry && (fresh || options.resumeSessionAt || entry.session.closed || entry.signature !== signature || (options.resume && entry.session.sessionId && options.resume !== entry.session.sessionId))) {
      if (entry.session.hasBackgroundWork || entry.session.backgroundReplyOpen) return this.afterBackground(entry, !fresh && !options.resumeSessionAt && !(options.resume && entry.session.sessionId && options.resume !== entry.session.sessionId) ? configuration : undefined, () => this.open(scope, options, message, onBackground, fresh), options.abortController?.signal)
      entry.session.close(); this.entries.delete(key); entry = undefined
    }
    if (!entry) {
      if (this.entries.size >= this.limit) {
        const idle = [...this.entries.entries()].filter(([, e]) => !e.reserved && !e.session.busy && !e.session.hasBackgroundWork).sort((a, b) => a[1].lastUsed - b[1].lastUsed)[0]
        if (!idle) throw new Error(tr('Todos los procesos Claude están ocupados; el trabajo conserva su identidad para reintentarlo.'))
        idle[1].session.close(); this.entries.delete(idle[0])
      }
      const current = { signature, configuration, canUseTool, onBackground, lastUsed: Date.now(), reserved: false, accounting: new ClaudeQueryAccounting() } as Entry
      current.session = this.create(scope, { ...options, resume, abortController: undefined, canUseTool: async (...args) => {
        if (!current.canUseTool) return { behavior: 'deny', message: tr('No hay controlador de permisos para este turno.') }
        return current.canUseTool(...args)
      } }, event => current.onBackground(event))
      // Respuestas que el CLI da solo (avisos, Bash de fondo, despertadores) se vuelven turnos visibles.
      current.session.adopter = reply => offerSpontaneous({ owner: scope.owner, account: scope.account, conversationId: scope.conversationId }, reply, fn => { current.canUseTool = fn })
      entry = current; this.entries.set(key, entry)
    }
    entry.canUseTool = canUseTool; entry.onBackground = onBackground; entry.lastUsed = Date.now(); entry.reserved = true
    const leased = entry
    let released = false
    const release = () => { if (released) return; released = true; leased.session.detach(scope.turnId); leased.reserved = false }
    const events = (async function* () {
      if (released) throw new Error('Claude turn lease already released')
      try {
        for await (const event of leased.session.turn(scope.turnId, message, options.abortController?.signal)) {
          yield event.type === 'result' ? Object.assign({}, event, { arbrainUsage: leased.accounting.observe(event as unknown as Record<string, unknown>) }) : event
        }
      } finally { release() }
    })()
    return { query: entry.session.query, events, session: entry.session, release }
  }
  /** A real configuration change (model, effort, edit) cannot reach subagents that are still
   * running, and restarting would kill them: the message waits in line, reserving the
   * conversation, until they and the CLI's own reply to them finish. Then the normal
   * replacement resumes the native transcript. Cancelling the wait leaves the process alone.
   *
   * La espera es acotada (22 dic 2026: un Bash que pasó a fondo al agotar 120 s, un Stop 3 s después y un cambio de
   * esfuerzo dejaron la conversación bloqueada 21 min). Si lo único que cambió es el modelo o el esfuerzo, tras
   * LIVE_APPLY_AFTER_MS se aplican al proceso vivo y el mensaje entra sin matar nada. Cualquier otro cambio espera hasta
   * MAX_BACKGROUND_WAIT_MS y entonces el turno falla en claro, sin tocar las tareas.
   */
  private afterBackground(entry: Entry, configuration: Configuration | undefined, reopen: () => Lease, signal?: AbortSignal): Lease {
    entry.reserved = true
    let inner: Lease | undefined, released = false
    const release = () => { if (released) return; released = true; if (inner) inner.release(); else entry.reserved = false }
    const current = () => inner?.session ?? entry.session
    const query = new Proxy({} as Query, { get: (_target, key) => {
      // Cancelling a waiting message must not interrupt the live process it is waiting for.
      if (key === 'interrupt' && !inner) return async () => undefined
      const q = current().query as unknown as Record<PropertyKey, unknown>, value = q[key]
      return typeof value === 'function' ? value.bind(q) : value
    } })
    const events = (async function* () {
      try {
        const since = Date.now()
        let heartbeat = 0, tried = false
        while (!entry.session.closed && (entry.session.hasBackgroundWork || entry.session.backgroundReplyOpen)) {
          // Re-announced every minute: also keeps the turn's inactivity watchdog from cutting the wait.
          if (heartbeat-- <= 0) { heartbeat = 59; yield { type: 'system', subtype: 'status', status: 'esperando_tareas' } as unknown as SDKMessage }
          if (signal?.aborted || released) throw new ClaudeSubmissionCancelled('Cancelado mientras esperaba a que terminaran las tareas.')
          const waited = Date.now() - since
          // Una respuesta del CLI en curso (`busy`) termina primero: no se le cambia el modelo a media respuesta.
          if (configuration && !tried && waited >= LIVE_APPLY_AFTER_MS && !entry.session.busy) {
            tried = true
            if (await applyLive(entry, configuration, signal)) break
            continue
          }
          if (waited >= MAX_BACKGROUND_WAIT_MS) {
            throw new Error(tr('Tu mensaje no se envió: una tarea de fondo de esta conversación sigue corriendo y el cambio de configuración necesita que termine. No la detuve. Reenvíalo cuando termine; si solo cambiaste un ajuste, regresarlo a como estaba suele dejarlo entrar ya.'))
          }
          await new Promise(resolve => setTimeout(resolve, 1000))
        }
        if (signal?.aborted || released) throw new ClaudeSubmissionCancelled('Cancelado mientras esperaba a que terminaran las tareas.')
        entry.reserved = false
        inner = reopen()
        yield* inner.events
      } finally { release() }
    })()
    return { query, events, get session() { return current() }, release }
  }
  /** «Deshacer desde aquí»: el Query del proceso vivo de la conversación si está libre y es de esa sesión nativa. */
  rebobinador(scope: Pick<ClaudeTurnScope, 'owner' | 'account' | 'conversationId'>, sesion: string): Pick<Query, 'rewindFiles'> | undefined {
    const entry = this.entries.get(JSON.stringify([scope.owner, scope.account, scope.conversationId]))
    if (!entry || entry.session.closed || entry.reserved || entry.session.busy || entry.session.hasBackgroundWork) return undefined
    return entry.session.sessionId === sesion ? entry.session.query : undefined
  }
  invalidate(scope: Pick<ClaudeTurnScope, 'owner' | 'account' | 'conversationId'>): void {
    const key = JSON.stringify([scope.owner, scope.account, scope.conversationId])
    const entry = this.entries.get(key)
    if (!entry) return
    if (entry.reserved || entry.session.busy || entry.session.hasBackgroundWork) throw new Error(tr('Esta conversación todavía tiene trabajo en curso.'))
    entry.session.close(); this.entries.delete(key)
  }
  /** Inyección a mitad de turno (7 oct 2026): solo si ESTE proceso corre ahora mismo ese turno.
   * false = no se pudo (otro proceso, turno ya cerrado, respuesta espontánea): va a la fila normal. */
  inject(scope: ClaudeTurnScope, injectionId: string, content: string): boolean {
    const entry = this.entries.get(JSON.stringify([scope.owner, scope.account, scope.conversationId]))
    if (!entry || entry.session.closed) return false
    return entry.session.inject(scope.turnId, injectionId, content)
  }
  /** Desenlace de las inyecciones de un turno ya cerrado en este proceso (leídas / sin leer tras un Stop). */
  injectionOutcome(scope: ClaudeTurnScope): import('./claude-session.js').InjectionOutcome | undefined {
    return this.entries.get(JSON.stringify([scope.owner, scope.account, scope.conversationId]))?.session.injectionOutcome(scope.turnId)
  }
  /** Algún proceso Claude con turno, reserva o tareas de fondo: el corredor no debe retirarse. */
  get busy(): boolean { return [...this.entries.values()].some(e => e.reserved || e.session.busy || e.session.hasBackgroundWork) }
  close(): void { for (const entry of this.entries.values()) entry.session.close(); this.entries.clear() }
  /** Cola por memoria (5 nov 2026): cierra los procesos sin turno, reserva ni tareas de fondo que llevan `ociosoMs` sin
   * uso, del más viejo al más nuevo. Su conversación retoma la sesión nativa con el siguiente mensaje. → cuántos cerró. */
  cerrarOciosos(ociosoMs = 120_000, ahora = Date.now()): number {
    let n = 0
    for (const [key, e] of [...this.entries.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed)) {
      if (e.reserved || e.session.busy || e.session.hasBackgroundWork || e.session.backgroundReplyOpen || ahora - e.lastUsed < ociosoMs) continue
      e.session.close(); this.entries.delete(key); n++
    }
    return n
  }
}

/** Pasa modelo y esfuerzo al proceso vivo y exige que el CLI confirme ambos. true = la configuración ya es la pedida.
 * Lee primero lo aplicado: solo cambia lo que difiere, y nada si el CLI no contesta. Tras cada respuesta revisa si venció
 * o se canceló, para no mandar otro cambio tarde. Desde el primer cambio y hasta confirmar, la firma queda vacía: un
 * proceso a medias nunca se reutiliza como si fuera el pedido. */
async function applyLive(entry: Entry, configuration: Configuration, signal?: AbortSignal): Promise<boolean> {
  const wanted = liveSelection(entry.configuration, configuration)
  // `getSettings` existe en el Query del SDK 0.3.354 pero no en sus tipos.
  const query = entry.session.query as Query & { getSettings?: () => Promise<{ applied?: { model?: unknown; effort?: unknown } }> }
  if (!wanted || signal?.aborted || typeof query.setModel !== 'function' || typeof query.applyFlagSettings !== 'function' || typeof query.getSettings !== 'function') return false
  let over = false, finish: () => void = () => {}
  const expired = new Promise<false>(resolve => { finish = () => { over = true; resolve(false) } })
  const timer = setTimeout(finish, LIVE_APPLY_TIMEOUT_MS)
  signal?.addEventListener('abort', finish, { once: true })
  const apply = async (): Promise<boolean> => {
    const before = (await query.getSettings!()).applied
    if (over || !before) return false
    if (before.model !== wanted.model) {
      entry.signature = ''
      await query.setModel(wanted.model)
      if (over) return false
    }
    // Un modelo nuevo puede traer otro esfuerzo: tras cambiarlo, el esfuerzo se fija siempre.
    if (before.model !== wanted.model || before.effort !== wanted.effort) {
      entry.signature = ''
      await query.applyFlagSettings({ effortLevel: wanted.effort as Options['effort'] })
      if (over) return false
    }
    const after = (await query.getSettings!()).applied
    if (over || after?.model !== wanted.model || after?.effort !== wanted.effort) return false
    entry.configuration = configuration; entry.signature = sign(configuration)
    return true
  }
  try { return await Promise.race([apply(), expired]) }
  catch { return false }
  finally { over = true; clearTimeout(timer); signal?.removeEventListener('abort', finish) }
}

export const claudeRuntimePool = new ClaudeRuntimePool()
