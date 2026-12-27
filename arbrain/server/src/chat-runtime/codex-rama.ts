import type { CodexRpcClient } from './codex-rpc.js'
import { codexContextConfig } from './codex-context.js'
import { mensajesSembrables, NOTA_SEMILLA, type MensajeVisible } from './fork-hasta.js'
import { codexConfiguredEffort, codexCurrentModel, codexModelProvider, codexRuntime, ejecucionCodex } from '../codex-agent.js'
import { PROJECT_ROOT } from '../config.js'
import { esEdicionCliente } from '../edicion.js'
import { MENSAJE_PAUSA, pausado } from '../cliente/pausa.js'
import { tr } from '../i18n/tr.js'

/** «Crear conversación desde aquí» (22 dic 2026), lado Codex: rama nativa hasta un turno inclusive, o un hilo nuevo
 *  sembrado con lo visible cuando ese turno no existe en el motor. */

type Cliente = Pick<CodexRpcClient, 'request'>
type Hilo = { thread: { id: string; status?: { type: string } } }

/** `thread/fork` con `lastTurnId` (inclusive). Un App Server que ignorara el parámetro copiaría el futuro: por eso se
 *  lee el último turno de la rama y, si no es el pedido, la rama no se usa. */
export async function forkNativeHasta(client: Cliente, parentThreadId: string, lastTurnId: string, params: Record<string, unknown>): Promise<string> {
  const padre = await client.request<Hilo>('thread/read', { threadId: parentThreadId, includeTurns: false })
  if (padre.thread?.id !== parentThreadId) throw new Error('El motor no confirmó la conversación original.')
  if (padre.thread.status?.type === 'active') throw new Error('Espera a que termine el turno activo antes de bifurcar.')
  const rama = await client.request<Hilo>('thread/fork', { ...params, threadId: parentThreadId, lastTurnId, deferGoalContinuation: true })
  if (!rama.thread?.id || rama.thread.id === parentThreadId) throw new Error('El motor no confirmó una rama independiente.')
  const cola = await client.request<{ data: Array<{ id: string }> }>('thread/turns/list', { threadId: rama.thread.id, sortDirection: 'desc', limit: 1 })
  if (cola.data?.[0]?.id !== lastTurnId) throw new Error('La rama del motor no termina en el turno pedido.')
  return rama.thread.id
}

export async function sembrarHilo(client: Cliente, lista: readonly MensajeVisible[], params: Record<string, unknown>): Promise<string> {
  const hilo = await client.request<Hilo>('thread/start', params)
  if (!hilo.thread?.id) throw new Error('El motor no confirmó un hilo nuevo.')
  const items = [{ role: 'user' as const, texto: NOTA_SEMILLA }, ...mensajesSembrables(lista)].map(m => ({
    type: 'message', role: m.role, content: [{ type: m.role === 'user' ? 'input_text' : 'output_text', text: m.texto }],
  }))
  await client.request('thread/inject_items', { threadId: hilo.thread.id, items })
  return hilo.thread.id
}

/** Mismos parámetros de ejecución que un turno normal de esa cuenta (como `forkCodexThread`). */
async function conexion(account: string): Promise<{ client: Cliente; params: Record<string, unknown> }> {
  if (esEdicionCliente() && pausado()) throw new Error(tr(MENSAJE_PAUSA))
  const pool = codexRuntime(), model = codexCurrentModel(account)
  const runtimeModel = await pool.validateSelection(account, { model, effort: codexConfiguredEffort(account) })
  const client = await pool.connection(account)
  const { config: propia, ...ejecucion } = ejecucionCodex(account)
  const config = { ...(codexContextConfig(runtimeModel) ?? {}), ...(propia ?? {}) }
  return { client, params: { cwd: PROJECT_ROOT, model, modelProvider: codexModelProvider(account), ...ejecucion, ...(Object.keys(config).length ? { config } : {}) } }
}

export async function forkCodexHasta(threadId: string, account: string, lastTurnId: string): Promise<string> {
  const { client, params } = await conexion(account)
  return forkNativeHasta(client, threadId, lastTurnId, params)
}

export async function sembrarCodex(lista: readonly MensajeVisible[], account: string): Promise<string> {
  const { client, params } = await conexion(account)
  return sembrarHilo(client, lista, params)
}
