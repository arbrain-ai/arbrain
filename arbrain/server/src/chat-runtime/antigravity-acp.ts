/**
 * Antigravity por ACP (11 dic 2026, Daniel: «configura antigravity para todo esto… usa las mejores prácticas de t3 code»).
 *
 * Igual que T3 Code (MIT, apps/server/src/provider/acp/*): el CLI oficial de Google `agy` corre como servidor del
 * Agent Client Protocol por stdio (`agy acp`), JSON-RPC 2.0 en líneas. Probado contra agy 1.5.29:
 *   initialize → session/new | session/resume → session/set_config_option (model, thought_level, mode)
 *   → session/prompt. Mientras corre llegan `session/update` (agent_message_chunk, agent_thought_chunk, tool_call,
 *   tool_call_update, usage_update) y peticiones `session/request_permission` que el cliente contesta.
 * La sesión de Google vive en el llavero del CLI (`agy login`); Arbrain nunca lee ni copia el token.
 *
 * Este archivo es solo el transporte y la resolución del binario. Qué hace un turno del chat: antigravity-turno.ts.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** Versión mínima que T3 Code exige (1.5.1+, recomendada 1.5.22+). */
export const AGY_VERSION_MINIMA = '1.5.1'
export const COMANDO_INSTALAR_AGY = 'curl -fsSL https://antigravity.google/cli/install.sh | bash'

/**
 * Dónde está `agy`: `AGY_BIN`, luego el instalador oficial (`~/.local/bin/agy`), luego el PATH. El daemon de launchd
 * no trae `~/.local/bin` en su PATH, por eso se busca explícito. null = no instalado.
 */
export function resolverAgy(env: NodeJS.ProcessEnv = process.env, esEjecutable: (ruta: string) => boolean = ejecutable): string | null {
  const candidatos = [
    env.AGY_BIN?.trim(),
    path.join(env.HOME || os.homedir(), '.local', 'bin', 'agy'),
    ...(env.PATH ?? '').split(path.delimiter).filter(Boolean).map(d => path.join(d, 'agy')),
  ].filter((c): c is string => !!c)
  return candidatos.find(c => esEjecutable(c)) ?? null
}

function ejecutable(ruta: string): boolean {
  try { accessSync(ruta, constants.X_OK); return true } catch { return false }
}

/** Entorno del CLI: sin autoactualización a mitad de turno (T3 hace lo mismo) y sin llaves ajenas que cambien el login. */
export function entornoAgy(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {}
  // Una GEMINI_API_KEY de la casa (la usa el arnés `gemini`) cambiaría el método de entrada: aquí manda la cuenta de Google.
  for (const [k, v] of Object.entries(base)) if (!/^(GEMINI_API_KEY|GOOGLE_API_KEY|GOOGLE_GENAI_USE_VERTEXAI|GEMINI_HOME)$/i.test(k)) out[k] = v
  out.AGY_CLI_DISABLE_AUTO_UPDATE = 'true'
  return out
}

/** Corre `agy <args>` con tope de tiempo. Nunca lanza: devuelve código, salida y si se agotó el tiempo. */
export function correrAgy(bin: string, args: string[], topeMs = 20_000, env = entornoAgy()): Promise<{ codigo: number | null; stdout: string; stderr: string; agotado: boolean }> {
  return new Promise(resolve => {
    let stdout = '', stderr = '', agotado = false
    let hijo: ReturnType<typeof spawn>
    try { hijo = spawn(bin, args, { env, stdio: ['ignore', 'pipe', 'pipe'] }) } catch (e) {
      resolve({ codigo: null, stdout: '', stderr: e instanceof Error ? e.message : String(e), agotado: false }); return
    }
    const reloj = setTimeout(() => { agotado = true; hijo.kill('SIGKILL') }, topeMs)
    hijo.stdout?.on('data', d => { if (stdout.length < 1_000_000) stdout += d })
    hijo.stderr?.on('data', d => { if (stderr.length < 100_000) stderr += d })
    hijo.on('error', e => { clearTimeout(reloj); resolve({ codigo: null, stdout, stderr: stderr || e.message, agotado }) })
    hijo.on('close', codigo => { clearTimeout(reloj); resolve({ codigo, stdout, stderr, agotado }) })
  })
}

// ─── JSON-RPC sobre stdio ────────────────────────────────────────────────────

export interface AcpNotificacion { method: string; params: Record<string, unknown> }
export interface AcpPeticion { id: string | number; method: string; params: Record<string, unknown> }
export class AcpError extends Error {
  constructor(message: string, readonly codigo?: number) { super(message) }
}

/** Un proceso `agy acp`. Una conexión por turno del chat: arranca en ~1 s y muere al cerrar el turno. */
export class AcpConexion {
  private sig = 0
  private pendientes = new Map<number, { ok: (v: unknown) => void; mal: (e: Error) => void }>()
  private buffer = ''
  private oyentes: Array<(n: AcpNotificacion) => void> = []
  private atendedor: ((p: AcpPeticion) => Promise<unknown>) | null = null
  private caido: Error | null = null
  private alCaer: Array<(e: Error) => void> = []
  readonly stderr: string[] = []

  private constructor(private hijo: ChildProcessWithoutNullStreams) {
    hijo.stdout.setEncoding('utf8')
    hijo.stdout.on('data', (d: string) => this.leer(d))
    hijo.stderr.setEncoding('utf8')
    // stderr solo como diagnóstico, recortado (puede traer la URL de login: nunca se loguea entera).
    hijo.stderr.on('data', (d: string) => { this.stderr.push(d.slice(0, 500)); if (this.stderr.length > 20) this.stderr.shift() })
    hijo.on('error', e => this.caer(new AcpError(`No se pudo lanzar Antigravity: ${e.message}`)))
    hijo.on('close', codigo => this.caer(new AcpError(`Antigravity salió (código ${codigo ?? 'señal'}).`)))
  }

  /** `prefijo`: el comando que contiene al CLI (Seatbelt en la edición cliente, cliente/guardia-antigravity.ts). */
  static lanzar(bin: string, opciones: { cwd: string; env?: NodeJS.ProcessEnv; args?: string[]; prefijo?: string[] }): AcpConexion {
    const [cmd, ...previos] = [...(opciones.prefijo ?? []), bin]
    const hijo = spawn(cmd, [...previos, 'acp', ...(opciones.args ?? [])], { cwd: opciones.cwd, env: opciones.env ?? entornoAgy(), stdio: ['pipe', 'pipe', 'pipe'] })
    return new AcpConexion(hijo)
  }

  /** Para pruebas: cualquier proceso que hable ACP por stdio. */
  static desdeProceso(hijo: ChildProcessWithoutNullStreams): AcpConexion { return new AcpConexion(hijo) }

  onNotificacion(f: (n: AcpNotificacion) => void): () => void {
    this.oyentes.push(f)
    return () => { this.oyentes = this.oyentes.filter(x => x !== f) }
  }
  onCaida(f: (e: Error) => void): void { if (this.caido) f(this.caido); else this.alCaer.push(f) }
  atender(f: (p: AcpPeticion) => Promise<unknown>): void { this.atendedor = f }

  pedir<T = Record<string, unknown>>(method: string, params: Record<string, unknown>, topeMs = 0): Promise<T> {
    if (this.caido) return Promise.reject(this.caido)
    const id = ++this.sig
    return new Promise<T>((ok, mal) => {
      let reloj: NodeJS.Timeout | undefined
      if (topeMs > 0) reloj = setTimeout(() => { this.pendientes.delete(id); mal(new AcpError(`Antigravity no respondió ${method} en ${Math.round(topeMs / 1000)} s.`)) }, topeMs)
      this.pendientes.set(id, { ok: v => { if (reloj) clearTimeout(reloj); ok(v as T) }, mal: e => { if (reloj) clearTimeout(reloj); mal(e) } })
      this.escribir({ jsonrpc: '2.0', id, method, params })
    })
  }

  avisar(method: string, params: Record<string, unknown>): void { this.escribir({ jsonrpc: '2.0', method, params }) }

  cerrar(): void {
    try { this.hijo.stdin.end() } catch { /* ya cerrado */ }
    if (this.hijo.exitCode == null && this.hijo.signalCode == null) {
      this.hijo.kill('SIGTERM')
      setTimeout(() => { if (this.hijo.exitCode == null && this.hijo.signalCode == null) this.hijo.kill('SIGKILL') }, 3000).unref()
    }
  }

  private escribir(m: unknown): void {
    try { this.hijo.stdin.write(JSON.stringify(m) + '\n') } catch (e) { this.caer(new AcpError(`No se pudo escribir a Antigravity: ${e instanceof Error ? e.message : e}`)) }
  }

  private caer(e: Error): void {
    if (this.caido) return
    this.caido = e
    for (const p of this.pendientes.values()) p.mal(e)
    this.pendientes.clear()
    for (const f of this.alCaer) f(e)
    this.alCaer = []
  }

  private leer(d: string): void {
    this.buffer += d
    let i: number
    while ((i = this.buffer.indexOf('\n')) >= 0) {
      const linea = this.buffer.slice(0, i).trim()
      this.buffer = this.buffer.slice(i + 1)
      if (!linea.startsWith('{')) continue
      let m: Record<string, unknown>
      try { m = JSON.parse(linea) } catch { continue }
      this.despachar(m)
    }
  }

  private despachar(m: Record<string, unknown>): void {
    const id = m.id as string | number | undefined
    if (id != null && !m.method && typeof id === 'number' && this.pendientes.has(id)) {
      const p = this.pendientes.get(id)!
      this.pendientes.delete(id)
      if (m.error) {
        const err = m.error as { message?: string; code?: number }
        p.mal(new AcpError(err.message || 'Error de Antigravity', err.code))
      } else p.ok(m.result)
      return
    }
    const method = typeof m.method === 'string' ? m.method : null
    if (!method) return
    const params = (m.params && typeof m.params === 'object' ? m.params : {}) as Record<string, unknown>
    if (id != null) {
      const f = this.atendedor
      if (!f) { this.escribir({ jsonrpc: '2.0', id, error: { code: -32601, message: `No soportado: ${method}` } }); return }
      f({ id, method, params }).then(
        result => this.escribir({ jsonrpc: '2.0', id, result }),
        e => this.escribir({ jsonrpc: '2.0', id, error: { code: -32603, message: e instanceof Error ? e.message : String(e) } }),
      )
      return
    }
    for (const o of this.oyentes) { try { o({ method, params }) } catch { /* un oyente roto no tumba el transporte */ } }
  }
}
