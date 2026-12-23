/**
 * Sonda ACP sin costo de modelo (F4, 15 dic 2026): `initialize` y, si no pide login, `session/new` en una carpeta vacía
 * de /tmp, y escucha unos segundos el `session/update` → `available_commands_update` (así anuncia sus comandos un
 * agente ACP). Nunca manda `session/prompt`: no hay llamada al modelo. Solo guarda metadatos: versión de protocolo,
 * capacidades, ids de opciones de configuración y nombres de comandos.
 * Sirve a Antigravity (`agy acp`), OpenCode (`opencode acp`), Gemini CLI y Qwen Code (`--acp`).
 */
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AcpConexion, type AcpNotificacion } from '../../chat-runtime/antigravity-acp.js'

export interface ComandoAnunciado { nombre: string; descripcion: string; pista?: string }
export interface OpcionConfig { id: string; categoria?: string; actual?: string; opciones: string[] }
export interface SondaAcp {
  ok: boolean
  protocolo: number | null
  agente: { nombre?: string; version?: string } | null
  capacidades: Record<string, unknown>
  /** Métodos de login que anuncia; si `session/new` los exige, no hay sesión que sondear. */
  login: string[]
  sesion: { ok: boolean; error?: string; modos: string[]; config: OpcionConfig[] }
  /** null = no llegó `available_commands_update` en la espera (desconocido, no «ninguno»). */
  comandos: ComandoAnunciado[] | null
  esperaMs: number
  error?: string
}

const obj = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}
const str = (v: unknown): string | undefined => typeof v === 'string' ? v : undefined

/** Opciones de configuración de una sesión ACP (`configOptions`, en el formato de agy y del borrador estable). */
export function opcionesDeSesion(r: Record<string, unknown>): OpcionConfig[] {
  const lista = Array.isArray(r.configOptions) ? r.configOptions : []
  return lista.map(obj).filter(o => str(o.id)).map(o => ({
    id: str(o.id)!, ...(str(o.category) ? { categoria: str(o.category) } : {}), ...(str(o.currentValue) ? { actual: str(o.currentValue) } : {}),
    opciones: (Array.isArray(o.options) ? o.options : []).flatMap(x => { const v = str(obj(x).value) ?? str(x); return v ? [v] : [] }),
  }))
}

export function comandosDe(update: Record<string, unknown>): ComandoAnunciado[] | null {
  if (update.sessionUpdate !== 'available_commands_update') return null
  const lista = Array.isArray(update.availableCommands) ? update.availableCommands : []
  return lista.map(obj).filter(c => str(c.name)).map(c => ({ nombre: str(c.name)!, descripcion: (str(c.description) ?? '').slice(0, 160), ...(str(obj(c.input).hint) ? { pista: str(obj(c.input).hint) } : {}) }))
}

export async function sondearAcp(bin: string, args: string[], o: { env?: NodeJS.ProcessEnv; esperaMs?: number; topeMs?: number } = {}): Promise<SondaAcp> {
  const cwd = mkdtempSync(path.join(os.tmpdir(), 'f4-sonda-acp-'))
  const esperaMs = o.esperaMs ?? 4_000
  const salida: SondaAcp = { ok: false, protocolo: null, agente: null, capacidades: {}, login: [], sesion: { ok: false, modos: [], config: [] }, comandos: null, esperaMs }
  let hijo
  try { hijo = spawn(bin, args, { cwd, env: o.env ?? process.env, stdio: ['pipe', 'pipe', 'pipe'] }) }
  catch (e) { return { ...salida, error: e instanceof Error ? e.message : String(e) } }
  const con = AcpConexion.desdeProceso(hijo)
  // Un agente puede pedir permisos o archivos: la sonda niega todo.
  con.atender(async p => { throw new Error(`La sonda no atiende ${p.method}`) })
  let comandos: ComandoAnunciado[] | null = null
  con.onNotificacion((n: AcpNotificacion) => {
    if (n.method !== 'session/update') return
    const c = comandosDe(obj(n.params.update))
    if (c) comandos = c
  })
  try {
    const init = await con.pedir<Record<string, unknown>>('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'arbrain-sonda', version: '1' } }, o.topeMs ?? 30_000)
    salida.protocolo = typeof init.protocolVersion === 'number' ? init.protocolVersion : null
    const info = obj(init.agentInfo)
    salida.agente = { ...(str(info.name) ? { nombre: str(info.name) } : {}), ...(str(info.version) ? { version: str(info.version) } : {}) }
    salida.capacidades = obj(init.agentCapabilities)
    salida.login = (Array.isArray(init.authMethods) ? init.authMethods : []).flatMap(m => str(obj(m).id) ? [str(obj(m).id)!] : [])
    salida.ok = true
    try {
      const nueva = await con.pedir<Record<string, unknown>>('session/new', { cwd, mcpServers: [] }, o.topeMs ?? 30_000)
      const modos = obj(nueva.modes)
      salida.sesion = { ok: !!str(nueva.sessionId), modos: (Array.isArray(modos.availableModes) ? modos.availableModes : []).flatMap(m => str(obj(m).id) ? [str(obj(m).id)!] : []), config: opcionesDeSesion(nueva) }
      // Los comandos llegan como notificación después de crear la sesión.
      await new Promise(r => setTimeout(r, esperaMs))
    } catch (e) {
      salida.sesion = { ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 200), modos: [], config: [] }
    }
  } catch (e) {
    salida.error = (e instanceof Error ? e.message : String(e)).slice(0, 200)
  } finally {
    con.cerrar()
  }
  salida.comandos = comandos
  return salida
}
