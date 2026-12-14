/**
 * El modelo de los jugadores sale de UN lugar: el adaptador `claude` de la Cabina (`cabina/harness/claude.ts`,
 * `modeloDefault`, que `CABINA_MODELO_CLAUDE` cambia desde el proceso o desde `arbrain/server/.env`). Se corre por el
 * CLI `claude -p` con salida stream-json, la misma suscripción que los subagentes: nunca una API de pago ni una llave.
 * El override (`--modelo`) existe solo para comparar y queda marcado como tal en cada registro.
 *
 * Diferencias con un subagente de la Cabina, a propósito: el jugador no tiene herramientas (`--tools ""`), ni MCP, ni
 * settings del usuario, ni sesión persistente; razona desde su ficha y el estado que le damos.
 */
import { spawn } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { claude } from '../cabina/harness/claude.js'
import { json, str } from '../cabina/harness/tipos.js'
import { readEnvFile } from '../env.js'

export type Lectura = (clave: string) => string | undefined
/** Proceso primero, luego `arbrain/server/.env` (mismo orden que la Cabina). */
export const entornoCasa: Lectura = k => process.env[k] || readEnvFile([k])[k] || undefined

export interface ModeloElegido { modelo: string; origen: string }

/** El modelo de las partidas. Sin override: el default del adaptador claude. */
export function elegirModelo(override?: string | null, env: Lectura = entornoCasa): ModeloElegido {
  if (override) {
    if (!claude.modeloOk(override)) throw new Error(`Modelo inválido: «${override}»`)
    return { modelo: override, origen: 'override --modelo (solo para comparar)' }
  }
  const m = claude.modeloDefault(env)
  if (!m) throw new Error('El adaptador claude no dio modelo por defecto')
  return { modelo: m, origen: env('CABINA_MODELO_CLAUDE') ? 'CABINA_MODELO_CLAUDE (proceso o arbrain/server/.env)' : 'modeloDefault de cabina/harness/claude.ts' }
}

/** `juez`: el juez ciego de `inteligencia.ts` (coherencia de una decisión con su ficha), por la misma tabla.
 *  `compromiso`: el codificador de la fase 1c (`compromiso.ts`: posición, prominencia y capacidad por actor). */
export type Rol = 'jugador' | 'arbitro' | 'directo' | 'juez' | 'compromiso'

/**
 * Lección 3 de la fase 1: el modelo de CADA actor sale de un solo lugar. Orden: `--modelo` del CLI (override para
 * comparar, pisa todo) → `config.json → modelos.<id del actor>` → `modelos.<rol>` → el default del adaptador claude
 * (`modeloDefault` de cabina/harness/claude.ts, que `CABINA_MODELO_CLAUDE` cambia). El origen queda en cada registro.
 */
export function modeloPara(rol: Rol, actor: string | null, tabla: Record<string, string | null | undefined>, override?: string | null, env: Lectura = entornoCasa): ModeloElegido {
  if (override) return elegirModelo(override, env)
  for (const [clave, valor] of [[actor, actor ? tabla[actor] : null], [rol, tabla[rol]]] as const) {
    if (!clave || !valor) continue
    if (!claude.modeloOk(valor)) throw new Error(`config.json → modelos.${clave}: modelo inválido «${valor}»`)
    return { modelo: valor, origen: `config.json → modelos.${clave}` }
  }
  return elegirModelo(null, env)
}

/** argv de un turno de jugador, árbitro o directo: sin herramientas, sin MCP, sin settings, sin sesión. */
export function argvTurno(o: { modelo: string; esfuerzo?: string | null; sistema: string }): string[] {
  return ['-p', '--output-format', 'stream-json', '--verbose', '--model', o.modelo, ...(o.esfuerzo ? ['--effort', o.esfuerzo] : []),
    '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence', '--system-prompt', o.sistema]
}

/** Lo que el hijo NO hereda: marcas de la sesión que lo lanza y `ANTHROPIC_API_KEY` (cobraría por API, no suscripción).
 *  Mismo criterio que `NO_HEREDAR` de `cabina/sin-pantalla.ts`. */
const NO_HEREDAR = /^(CLAUDECODE|CLAUDE_CODE_.*|CLAUDE_AGENT_SDK.*|ARBRAIN_CABINA_SCOPE|MCP_.*|NODE_ENV|ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN)$/
const CARPETAS = () => ['/opt/homebrew/bin', join(homedir(), '.local/bin'), '/usr/local/bin', join(homedir(), '.npm-global/bin'), '/usr/bin', '/bin']

export function entornoHijo(base: NodeJS.ProcessEnv = process.env, leer: Lectura = entornoCasa): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(base)) if (v != null && !NO_HEREDAR.test(k)) env[k] = v
  env.PATH = [...new Set([...(base.PATH ?? '').split(delimiter).filter(Boolean), ...CARPETAS()])].join(delimiter)
  // la cuenta del CLI que declara el adaptador (CABINA_CLAUDE_CONFIG_DIR → CLAUDE_CONFIG_DIR), igual que la Cabina
  for (const [destino, d] of Object.entries(claude.entorno ?? {})) {
    const v = (d.fuentes ?? []).map(f => leer(f)).find(Boolean) ?? d.valor
    if (v) env[destino] = v
  }
  return env
}

export function binarioClaude(env: Record<string, string>): string {
  for (const d of (env.PATH ?? '').split(delimiter)) {
    const p = join(d, claude.binario)
    try { accessSync(p, constants.X_OK); return p } catch { /* sigue */ }
  }
  throw new Error(`No encuentro el CLI «${claude.binario}» en el PATH`)
}

/** Lo que dejó una llamada: el modelo que REPORTÓ el CLI (evento init), la respuesta y lo medido. */
export interface Salida {
  modeloEfectivo: string | null
  apiKeySource: string | null
  herramientas: number | null
  version: string | null
  sesion: string | null
  final: string
  error: string | null
  tokens: number
  costoListaUsd: number | null
  /** Límite de uso que DETIENE el motor: un rate_limit_event con estado distinto de `allowed` y `allowed_warning`
   *  (p. ej. `rejected`), o un error de límite. `allowed_warning` no detiene (3 dic 2026, autorizado por Daniel): solo
   *  queda su `utilizacion`. */
  limite: string | null
  /** Utilización de la ventana que reportó el último rate_limit_event (0..1), o null. */
  utilizacion: number | null
  /** Estado del último rate_limit_event (`allowed`, `allowed_warning`, `rejected`…), o null. */
  estadoLimite: string | null
  ms: number
  codigo: number | null
}

const ERROR_DE_LIMITE = /usage limit|rate limit|limit reached|hit your limit|reached your limit|out of extra usage|l[ií]mite de uso/i

/** Estados de un rate_limit_event que NO detienen el motor. Cualquier otro (`rejected`…) sí. */
export const LIMITE_SIGUE = ['allowed', 'allowed_warning'] as const

/** Lee el stdout stream-json con el lector del adaptador (`leerEvento`) más los campos de init/result que interesan aquí. */
export function leerStream(lineas: string[]): Omit<Salida, 'ms' | 'codigo'> {
  const s: Omit<Salida, 'ms' | 'codigo'> = { modeloEfectivo: null, apiKeySource: null, herramientas: null, version: null, sesion: null, final: '', error: null, tokens: 0, costoListaUsd: null, limite: null, utilizacion: null, estadoLimite: null }
  const textos: string[] = []
  for (const l of lineas) {
    const e = claude.leerEvento(l)
    const d = json(l)
    if (d?.type === 'system' && d.subtype === 'init') {
      s.apiKeySource = str(d.api_key_source) ?? str(d.apiKeySource) ?? null
      s.herramientas = Array.isArray(d.tools) ? d.tools.length : null
      s.version = str(d.claude_code_version) ?? null
    }
    if (d?.type === 'rate_limit_event') {
      const info = (d.rate_limit_info && typeof d.rate_limit_info === 'object' ? d.rate_limit_info : {}) as Record<string, unknown>
      const estado = str(info.status) ?? 'desconocido'
      s.estadoLimite = estado
      if (typeof info.utilization === 'number' && Number.isFinite(info.utilization)) s.utilizacion = info.utilization
      if (!(LIMITE_SIGUE as readonly string[]).includes(estado)) s.limite = `rate_limit_event ${estado}: ${JSON.stringify(info).slice(0, 300)}`
    }
    if (d?.type === 'result' && typeof d.total_cost_usd === 'number') s.costoListaUsd = d.total_cost_usd
    if (!e) continue
    if (e.modelo) s.modeloEfectivo = e.modelo
    if (e.sesion) s.sesion = e.sesion
    if (e.texto) textos.push(e.texto)
    if (e.final) s.final = e.final
    if (e.error) s.error = e.error
    if (e.tokens) s.tokens += e.tokens
  }
  if (!s.final) s.final = textos.at(-1) ?? ''
  if (!s.limite && s.error && ERROR_DE_LIMITE.test(s.error)) s.limite = `error de límite: ${s.error.slice(0, 300)}`
  return s
}

/** Un lanzador corre el CLI y devuelve sus líneas. Las pruebas inyectan uno falso. `etiqueta` y `rol` solo informan
 *  (el presupuesto los anota en su registro). */
export type Lanzador = (argv: string[], entrada: string, o: { tiempoMs: number; etiqueta?: string; rol?: string; actor?: string | null }) => Promise<{ lineas: string[]; codigo: number | null; stderr: string }>

/** El lanzador real: `claude` con stdin = el turno, en /tmp (sin CLAUDE.md del repo), cortado al tope de tiempo. */
export function lanzadorClaude(env: Record<string, string> = entornoHijo()): Lanzador {
  const bin = binarioClaude(env)
  return (argv, entrada, o) => new Promise(res => {
    const hijo = spawn(bin, argv, { cwd: '/tmp', env, stdio: ['pipe', 'pipe', 'pipe'] })
    let out = '', err = '', cortado = false, listo = false
    const fin = (codigo: number | null) => {
      if (listo) return
      listo = true; clearTimeout(reloj); clearTimeout(remate)
      if (cortado) { hijo.stdout.destroy(); hijo.stderr.destroy() }
      res({ lineas: out.split('\n').filter(l => l.trim()), codigo, stderr: err })
    }
    let remate: NodeJS.Timeout | undefined
    // Al tope: SIGTERM a ESTE hijo (nunca a procesos ajenos) y SIGKILL a los 3 s si sigue; se responde al salir aunque
    // un nieto retenga la tubería.
    const reloj = setTimeout(() => {
      cortado = true; err += `\n[corredor] cortado a los ${o.tiempoMs} ms`; hijo.kill('SIGTERM')
      remate = setTimeout(() => hijo.kill('SIGKILL'), 3000)
    }, o.tiempoMs)
    hijo.stdout.on('data', b => { out += b })
    hijo.stderr.on('data', b => { err += b; if (err.length > 20_000) err = err.slice(-20_000) })
    hijo.on('error', e => { err += String(e); fin(null) })
    hijo.on('exit', codigo => { if (cortado) fin(codigo) })
    hijo.on('close', codigo => fin(codigo))
    hijo.stdin.on('error', () => { /* el hijo pudo salir antes de leer */ })
    hijo.stdin.end(entrada)
  })
}

export async function llamarClaude(lanzar: Lanzador, o: { modelo: string; esfuerzo?: string | null; sistema: string; entrada: string; tiempoMs: number; etiqueta?: string; rol?: string; actor?: string | null }): Promise<Salida> {
  const t0 = Date.now()
  const r = await lanzar(argvTurno(o), o.entrada, { tiempoMs: o.tiempoMs, etiqueta: o.etiqueta, rol: o.rol, actor: o.actor })
  const s = leerStream(r.lineas)
  if (!s.error && r.codigo !== 0) s.error = `claude salió con código ${r.codigo}${r.stderr ? `: ${r.stderr.trim().slice(-300)}` : ''}`
  return { ...s, ms: Date.now() - t0, codigo: r.codigo }
}

/** El JSON de la respuesta: bloque ```json``` o, si no, del primer «{» al último «}». */
export function extraerJson(texto: string): Record<string, unknown> {
  const m = texto.match(/```json\s*([\s\S]*?)```/)
  const cand = m ? m[1] : texto.slice(texto.indexOf('{'), texto.lastIndexOf('}') + 1)
  const v = JSON.parse(cand) as unknown
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('la respuesta no es un objeto JSON')
  return v as Record<string, unknown>
}
