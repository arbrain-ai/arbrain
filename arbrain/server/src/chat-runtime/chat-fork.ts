import { execFile } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type Database from 'better-sqlite3'
import { scopedControls } from './scoped-controls.js'
import { cuentasChat, ESPACIO_ANTIGRAVITY, rutasApi } from '../modelos/registro.js'
import type { TurnRecord } from './journal.js'
import type { SemillasAcp } from './semilla-acp.js'
import { mensajesSembrables, TOPE_SEMILLA, type MensajeVisible } from './fork-hasta.js'
import { tr } from '../i18n/tr.js'

/**
 * Bifurcar una conversación (1 oct 2026): crea la sesión NATIVA del motor que respalda a la copia, para que
 * Levy recuerde todo el contexto y la original quede intacta. La fila de chat_sessions y sus mensajes los copia
 * la web; aquí solo vive lo que es del motor (mapa conversación → sesión nativa, ajustes por conversación).
 *
 * Todo entra por `ForkDeps` para probarlo sin Claude ni Codex reales; el cableado real está en server.ts.
 * Eager a propósito (no «resume + forkSession» en el primer turno): la copia queda verificable en disco y el
 * primer turno de la copia no puede tocar la sesión de la original.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ACCOUNTS = new Set(cuentasChat())
const TERMINALES = new Set(['completed', 'failed', 'interrupted'])
const CODEX = new Set(['codex', 'yt', ...rutasApi().map(r => r.cuenta)])

export class ForkRejected extends Error {
  constructor(readonly status: number, message: string) { super(message); this.name = 'ForkRejected' }
}

export interface ForkRequest {
  owner: string
  account: string
  sourceId: string
  forkId: string
  title: string
  /** «Crear conversación desde aquí»: la copia llega hasta este turno, incluida su respuesta. Ausente = toda. */
  hastaTurnId?: string
  /** Con `hastaTurnId`, y siempre en Antigravity: lo visible de esa rama, ya recortado y sin versiones sustituidas (lo prepara la web). */
  mensajes?: MensajeVisible[]
}

export interface ForkScope { owner: string; account: string; conversationId: string }

export interface ForkResult {
  /** `none`: la original no tenía sesión del motor (nunca recibió un turno): la copia lleva el historial visible, pero Levy no lo recuerda. */
  engine: 'claude' | 'codex' | 'antigravity' | 'none'
  /** null en Antigravity: su sesión nace con el primer mensaje de la copia. */
  nativeId: string | null
  /** Ya existía la copia (reintento): no se creó otra sesión nativa. */
  reused: boolean
  controlsCopied: boolean
  /** `semilla`: no había corte nativo confirmado; la sesión nueva lleva los mensajes visibles, sin resultados de herramientas. */
  contexto?: 'nativo' | 'semilla'
  motivoSemilla?: string
}

/** Qué se bifurcó con cada id de copia: un reintento con otro origen u otro punto no recibe la copia equivocada. */
export interface RegistroFork { sourceId: string; hasta: string | null; contexto: 'nativo' | 'semilla' }

export interface ForkDeps {
  getSession(key: string): string | undefined
  setSession(key: string, nativeId: string): void
  /** Estado del último turno del journal de esa conversación, o null si no hay. */
  latestStatus(scope: ForkScope): string | null
  /** `hasta`: uuid del último mensaje que conserva la copia, inclusive. */
  forkClaude(nativeId: string, account: string, title: string, hasta?: string): Promise<string>
  forkCodex(nativeId: string, account: string): Promise<string>
  /** Copia model/effort/fast/ultracode de la original a la copia; false si la original no tenía. */
  copyControls(from: ForkScope, to: ForkScope): boolean
  registro?: { leer(clave: string): RegistroFork | undefined; guardar(clave: string, r: RegistroFork): void }
  /** Antigravity: donde queda el historial de la copia hasta su primer mensaje. */
  semillas?: Pick<SemillasAcp, 'leer' | 'guardar'>
  // Solo para `hastaTurnId`:
  turno?(scope: ForkScope, turnId: string): TurnRecord | null
  corteClaude?(turno: TurnRecord, account: string): string | null
  forkCodexHasta?(nativeId: string, account: string, lastTurnId: string): Promise<string>
  sembrarClaude?(mensajes: MensajeVisible[], account: string, title: string): Promise<string>
  sembrarCodex?(mensajes: MensajeVisible[], account: string): Promise<string>
}

/** Misma llave que usa chat-job.ts para ligar una conversación con su sesión nativa. */
export const claveSesion = (s: ForkScope) => `${s.owner}:${s.conversationId}::${s.account}`
const claveLegada = (s: ForkScope) => (s.account === 'default' ? s.conversationId : `${s.conversationId}::${s.account}`)

export function validarFork(req: ForkRequest): void {
  if (!req.owner?.trim() || req.owner.trim() !== req.owner) throw new ForkRejected(400, tr('Falta el propietario de la conversación.'))
  if (!ACCOUNTS.has(req.account)) throw new ForkRejected(400, tr('Cuenta no válida para bifurcar.'))
  if (!UUID.test(req.sourceId) || !UUID.test(req.forkId)) throw new ForkRejected(400, tr('Identificadores de conversación no válidos.'))
  if (req.sourceId.toLowerCase() === req.forkId.toLowerCase()) throw new ForkRejected(400, tr('La copia no puede tener el mismo id que la original.'))
  if (!req.title?.trim()) throw new ForkRejected(400, tr('Falta el título de la copia.'))
  if (req.hastaTurnId === undefined && req.account !== ESPACIO_ANTIGRAVITY) return
  if (req.hastaTurnId !== undefined && (typeof req.hastaTurnId !== 'string' || !req.hastaTurnId.trim())) throw new ForkRejected(400, tr('El punto elegido no es válido.'))
  if (!Array.isArray(req.mensajes) || !req.mensajes.length || req.mensajes.some(m => !m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string'
    || (m.adjuntos !== undefined && typeof m.adjuntos !== 'string'))) throw new ForkRejected(400, tr('Faltan los mensajes de la rama elegida.'))
}

const motivo = (error: unknown) => error instanceof Error ? error.message : 'error desconocido'

/** Todo lo visible o nada: una copia a la que le falta historia aparentaría una memoria que no tiene. */
function sembrablesCompletos(req: ForkRequest) {
  const sembrables = mensajesSembrables(req.mensajes!)
  if (!sembrables.length) throw new ForkRejected(409, tr('No hay contexto que llevar desde ese punto. No se creó nada.'))
  if (sembrables.reduce((n, m) => n + m.texto.length, 0) > TOPE_SEMILLA) throw new ForkRejected(409, tr('El motor no conserva ese punto y la conversación es demasiado larga para reconstruirla completa. No se creó nada.'))
  return sembrables
}

/** Antigravity: ningún motor corre ni se liga una sesión. La copia guarda su historial y lo entrega su primer turno. */
function bifurcarAntigravity(req: ForkRequest, origen: ForkScope, copia: ForkScope, deps: ForkDeps): ForkResult {
  if (!deps.semillas || !deps.registro) throw new Error('Falta el almacén de copias de Antigravity.')
  const clave = claveSesion(copia), hasta = req.hastaTurnId ?? null, mensajes = sembrablesCompletos(req)
  const hecho = { engine: 'antigravity' as const, nativeId: null, contexto: 'semilla' as const }
  const previo = deps.registro.leer(clave)
  if (previo) {
    if (previo.sourceId !== req.sourceId || previo.hasta !== hasta || JSON.stringify(deps.semillas.leer(clave)) !== JSON.stringify(mensajes)) throw new ForkRejected(409, OTRO_PUNTO())
    return { ...hecho, reused: true, controlsCopied: false }
  }
  if (deps.getSession(clave)) throw new ForkRejected(409, OTRO_PUNTO())
  const estados = [deps.latestStatus(origen), hasta ? deps.turno?.(origen, hasta)?.status : null]
  if (estados.some(e => e && !TERMINALES.has(e))) throw new ForkRejected(409, tr('Esta conversación tiene un turno en curso. Espera a que termine para bifurcarla.'))
  // El registro va al final: si el proceso muere en medio, el reintento vuelve a escribir la semilla.
  deps.semillas.guardar(clave, mensajes)
  let controlsCopied = false
  try { controlsCopied = deps.copyControls(origen, copia) } catch { /* ajustes de fábrica */ }
  deps.registro.guardar(clave, { sourceId: req.sourceId, hasta, contexto: 'semilla' })
  return { ...hecho, reused: false, controlsCopied }
}

/** La sesión nativa de la copia hasta un turno: corte nativo del hilo donde ese turno corrió (aunque la conversación
 *  ya siga en otra rama) o, si no se confirma, una sesión nueva sembrada con lo visible. */
async function sesionHasta(req: ForkRequest, origen: ForkScope, codex: boolean, deps: ForkDeps): Promise<{ id: string; contexto: 'nativo' | 'semilla'; padre?: string; motivoSemilla?: string }> {
  const turno = deps.turno?.(origen, req.hastaTurnId!) ?? null
  if (turno && !TERMINALES.has(turno.status)) throw new ForkRejected(409, tr('Esta conversación tiene un turno en curso. Espera a que termine para bifurcarla.'))
  const padre = turno?.nativeThreadId ?? undefined
  let porque = 'el turno no tiene sesión nativa registrada'
  if (turno && padre) {
    try {
      if (codex) {
        if (turno.nativeTurnId && deps.forkCodexHasta) return { id: await deps.forkCodexHasta(padre, req.account, turno.nativeTurnId), contexto: 'nativo', padre }
      } else {
        const corte = deps.corteClaude?.(turno, req.account)
        if (corte) return { id: await deps.forkClaude(padre, req.account, req.title, corte), contexto: 'nativo', padre }
      }
      porque = 'no se confirmó el final del turno en la sesión nativa'
    } catch (error) { porque = motivo(error) }
  }
  sembrablesCompletos(req)
  const id = codex ? await deps.sembrarCodex!(req.mensajes!, req.account) : await deps.sembrarClaude!(req.mensajes!, req.account, req.title)
  return { id, contexto: 'semilla', padre, motivoSemilla: porque }
}

const enCurso = new Map<string, { hasta: string | null; sourceId: string; trabajo: Promise<ForkResult> }>()

/** Dos pedidos simultáneos de la misma copia comparten un solo trabajo: nunca dos sesiones del motor. */
export async function forkConversation(req: ForkRequest, deps: ForkDeps): Promise<ForkResult> {
  validarFork(req)
  const clave = claveSesion({ owner: req.owner, account: req.account, conversationId: req.forkId })
  const hasta = req.hastaTurnId ?? null
  const otro = enCurso.get(clave)
  if (otro) {
    if (otro.hasta !== hasta || otro.sourceId !== req.sourceId) throw new ForkRejected(409, OTRO_PUNTO())
    return { ...await otro.trabajo, reused: true }
  }
  const trabajo = bifurcarUna(req, deps)
  enCurso.set(clave, { hasta, sourceId: req.sourceId, trabajo })
  try { return await trabajo } finally { enCurso.delete(clave) }
}
const OTRO_PUNTO = () => tr('Ese id de copia ya se usó para otra bifurcación. Intenta de nuevo.')

async function bifurcarUna(req: ForkRequest, deps: ForkDeps): Promise<ForkResult> {
  const hasta = req.hastaTurnId ?? null
  const origen: ForkScope = { owner: req.owner, account: req.account, conversationId: req.sourceId }
  const copia: ForkScope = { owner: req.owner, account: req.account, conversationId: req.forkId }

  if (req.account === ESPACIO_ANTIGRAVITY) return bifurcarAntigravity(req, origen, copia, deps)

  // Reintento (la web no alcanzó a leer la respuesta): la copia ya quedó ligada, no se crea otra sesión del motor.
  const yaLigada = deps.getSession(claveSesion(copia))
  const previo = yaLigada ? deps.registro?.leer(claveSesion(copia)) : undefined
  if (previo ? previo.sourceId !== req.sourceId || previo.hasta !== hasta : yaLigada && hasta) throw new ForkRejected(409, OTRO_PUNTO())
  if (yaLigada) return { engine: CODEX.has(req.account) ? 'codex' : 'claude', nativeId: yaLigada, reused: true, controlsCopied: false, ...(previo ? { contexto: previo.contexto } : {}) }

  const estado = deps.latestStatus(origen)
  if (estado && !TERMINALES.has(estado)) throw new ForkRejected(409, tr('Esta conversación tiene un turno en curso. Espera a que termine para bifurcarla.'))

  const nativeId = deps.getSession(claveSesion(origen)) ?? deps.getSession(claveLegada(origen))
  if (!nativeId && !hasta) return { engine: 'none', nativeId: null, reused: false, controlsCopied: false }

  const codex = CODEX.has(req.account)
  let nuevo: string, contexto: 'nativo' | 'semilla' = 'nativo', padre = nativeId, motivoSemilla: string | undefined
  try {
    if (hasta) ({ id: nuevo, contexto, padre = nativeId, motivoSemilla } = await sesionHasta(req, origen, codex, deps))
    else nuevo = codex ? await deps.forkCodex(nativeId!, req.account) : await deps.forkClaude(nativeId!, req.account, req.title)
  } catch (error) {
    if (error instanceof ForkRejected) throw error
    throw new ForkRejected(502, `El motor no pudo bifurcar la conversación: ${motivo(error)}`)
  }
  if (!nuevo || nuevo === nativeId || nuevo === padre) throw new ForkRejected(502, tr('El motor no confirmó una sesión independiente para la copia.'))
  // El registro va antes que la liga: si el proceso muere en medio, el reintento crea otra y no hereda una sin origen.
  deps.registro?.guardar(claveSesion(copia), { sourceId: req.sourceId, hasta, contexto })
  deps.setSession(claveSesion(copia), nuevo)

  // Los ajustes (modelo, esfuerzo) acompañan a la copia; si no se pueden copiar, hereda los de fábrica y la copia sigue válida.
  let controlsCopied = false
  try { controlsCopied = deps.copyControls(origen, copia) } catch { /* ajustes de fábrica */ }
  return { engine: codex ? 'codex' : 'claude', nativeId: nuevo, reused: false, controlsCopied, contexto, ...(motivoSemilla ? { motivoSemilla } : {}) }
}

// ─── Claude: forkSession del SDK en un proceso hijo ──────────────────────────
//
// `forkSession` del SDK lee CLAUDE_CONFIG_DIR de process.env y no admite otro por llamada. Cambiarlo en el
// daemon pisaría a los turnos que corren al mismo tiempo en otra cuenta; un proceso hijo con su propio entorno
// no toca a nadie y conserva la lógica del SDK (reasigna ids, recorta ramas, escribe el título).

const RAIZ_AGENT_SERVER = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

const SCRIPT_HIJO = `
import { forkSession } from '@anthropic-ai/claude-agent-sdk'
try {
  const p = JSON.parse(process.env.ARBRAIN_FORK_PAYLOAD ?? '{}')
  const r = await forkSession(p.id, { title: p.title, ...(p.hasta ? { upToMessageId: p.hasta } : {}) })
  process.stdout.write(JSON.stringify({ sessionId: r.sessionId }))
} catch (error) {
  process.stderr.write(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }))
  process.exit(1)
}
`

export function forkClaudeEnHijo(nativeId: string, title: string, configDir: string | undefined, timeoutMs = 60_000, hasta?: string): Promise<string> {
  const env: NodeJS.ProcessEnv = { ...process.env, ARBRAIN_FORK_PAYLOAD: JSON.stringify({ id: nativeId, title, hasta }) }
  if (configDir) env.CLAUDE_CONFIG_DIR = configDir
  else delete env.CLAUDE_CONFIG_DIR
  return new Promise((resolve, reject) => {
    execFile(process.execPath, ['--input-type=module', '-e', SCRIPT_HIJO], { cwd: RAIZ_AGENT_SERVER, env, timeout: timeoutMs, maxBuffer: 1 << 20, windowsHide: true }, (error, stdout, stderr) => {
      if (error) {
        let detalle = ''
        try { detalle = String((JSON.parse(stderr) as { error?: unknown }).error ?? '') } catch { detalle = stderr.trim().split('\n').filter(Boolean).slice(-1).join(' ') }
        reject(new Error(detalle || tr('falló el proceso de bifurcación')))
        return
      }
      try {
        const id = (JSON.parse(stdout) as { sessionId?: unknown }).sessionId
        if (typeof id === 'string' && UUID.test(id)) resolve(id)
        else reject(new Error(tr('el SDK no devolvió el id de la copia')))
      } catch { reject(new Error(tr('respuesta ilegible del proceso de bifurcación'))) }
    })
  })
}

// ─── Registro de copias ──────────────────────────────────────────────────────

export function registroForks(db: Database.Database): NonNullable<ForkDeps['registro']> {
  db.exec(`CREATE TABLE IF NOT EXISTS chat_forks (
    copia TEXT PRIMARY KEY, source_id TEXT NOT NULL, hasta TEXT, contexto TEXT NOT NULL, created_at INTEGER NOT NULL)`)
  return {
    leer: clave => db.prepare('SELECT source_id AS sourceId, hasta, contexto FROM chat_forks WHERE copia=?').get(clave) as RegistroFork | undefined,
    guardar: (clave, r) => { db.prepare('INSERT OR REPLACE INTO chat_forks VALUES (?,?,?,?,?)').run(clave, r.sourceId, r.hasta, r.contexto, Date.now()) },
  }
}

// ─── Ajustes por conversación ────────────────────────────────────────────────

/** Copia los ajustes (modelo, esfuerzo, rápido, ultracode) de la original a la copia. Lee la tabla v2 directo, sin
 *  `read()`: este camino no debe adoptar ajustes legados de una conversación que nadie ha verificado. */
export function copiarAjustes(db: Database.Database, from: ForkScope, to: ForkScope): boolean {
  scopedControls(db) // crea las tablas si faltan
  const fila = db.prepare('SELECT model,effort,fast,ultracode FROM chat_controls_v2 WHERE owner=? AND account=? AND conversation_id=?')
    .get(from.owner, from.account, from.conversationId) as { model: string | null; effort: string | null; fast: number; ultracode: number } | undefined
  if (!fila) return false
  scopedControls(db).patch(to, { key: to.conversationId, verifiedConversation: true },
    { model: fila.model, effort: fila.effort, fast: fila.fast === 1, ultracode: fila.ultracode === 1 })
  return true
}
