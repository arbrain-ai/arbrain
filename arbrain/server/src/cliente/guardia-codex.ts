/**
 * Codex en la edición cliente (14 dic 2026): el motor de OpenAI bajo la MISMA guardia que Claude.
 *
 * Dos capas, como en Claude (sandbox del sistema + hooks de la política):
 *   1. Contención del kernel: un perfil de permisos propio de Codex (`default_permissions`) que lee el disco salvo
 *      llaves, perfiles privados y carpetas de la app (negado leer), escribe solo en el cerebro (sin los ganchos ni las
 *      instrucciones del cerebro) y no tiene red. Lo que Codex corre sin pedir permiso (lecturas «seguras» de su lista)
 *      corre ahí dentro.
 *   2. La política: `approvalPolicy: 'untrusted'`, así que todo lo demás llega como RPC de aprobación
 *      (`item/commandExecution/requestApproval`, `item/fileChange/requestApproval`, sus versiones v1 y
 *      `item/permissions/requestApproval`). Cada una se traduce a la herramienta equivalente de Claude (`Bash {command}`,
 *      `Write`/`Edit {file_path}`) y pasa por `guardiaParaMotor` → el mismo PreToolUse: permitir → accept; negar →
 *      decline y el motivo al modelo; confirmar → tarjeta con el literal (I8) y el clic de la persona.
 * Además: sin MCP del config.toml del alumno, sin apps/plugins/hooks/navegador de Codex, `web_search` marca la sesión
 * contaminada y la pausa bloquea. La instalación original no pasa por aquí.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { RpcNotification, RpcServerRequest } from '../chat-runtime/codex-rpc.js'
import { contaminadaDe, contextoGuardia, guardiaParaMotor, marcarContaminada, type OpcionesGuardia, type VeredictoGuardia } from '../guardia-agentes.js'
import type { ContextoPolitica } from './politica-agentes.js'
import { denyWriteCerebro, lecturaNegadaUsuario, sandboxActivo } from './sandbox.js'
import { MENSAJE_PAUSA, pausado } from './pausa.js'
import { tr, trMarca } from '../i18n/tr.js'

/** Perfil de permisos de Codex que define Arbrain para el alumno. */
export const PERFIL_CODEX_CLIENTE = 'arbrain_alumno'
/** Todo lo que no sea una lectura «segura» de Codex pide permiso; nunca `never`. */
export const APROBACION_CODEX_CLIENTE = 'untrusted'

/** Las RPC de aprobación que esta guardia contesta (cualquier otra se rechaza en `codex-agent.ts`). */
export const METODOS_APROBACION = new Set([
  'item/commandExecution/requestApproval', 'item/fileChange/requestApproval', 'item/permissions/requestApproval',
  'execCommandApproval', 'applyPatchApproval',
])

/**
 * Funciones de Codex que actuarían fuera de la guardia: conectores de ChatGPT (apps), plugins (traen MCP y skills),
 * ganchos propios, navegador y control de pantalla, subagentes (otros hilos cuyas aprobaciones no ve este turno) e
 * instalar dependencias de skills.
 */
export const FUNCIONES_APAGADAS = ['apps', 'plugins', 'remote_plugin', 'hooks', 'browser_use', 'browser_use_external', 'in_app_browser', 'computer_use', 'multi_agent', 'skill_mcp_dependency_install', 'in_app_local_automation'] as const

export const MENSAJE_MCP_ILEGIBLE = trMarca('Codex no arrancó: su config.toml declara servidores MCP que Arbrain no pudo leer para apagarlos. Revisa la sección mcp_servers de tu config de Codex.')
const FUENTE_WEB = trMarca('una búsqueda en la web de Codex')
const FUENTE_MCP = trMarca('una herramienta externa de Codex ({herramienta})')

export type AccesoCodex = 'read' | 'write' | 'none'

/** Tabla `filesystem` del perfil: lectura global, escritura en el cerebro, negado leer lo sensible. */
export function permisosCodex(ctx: ContextoPolitica): Record<string, AccesoCodex> {
  const fs: Record<string, AccesoCodex> = { ':root': 'read', ':tmpdir': 'write', [ctx.home]: 'write' }
  // Dentro del cerebro, lo que un gancho o el CLI cargan como instrucciones se lee pero no se escribe.
  for (const r of denyWriteCerebro(ctx.home)) fs[r] = 'read'
  for (const l of lecturaNegadaUsuario()) fs[join(ctx.usuario, l)] = 'none'
  // El instalador oficial de Codex deja el PROGRAMA dentro de `~/.codex` (`packages/standalone`, y `~/.local/bin/codex`
  // apunta ahí). Con toda la carpeta negada, su propio sandbox no lo puede ejecutar y ningún turno arranca («sandbox-exec:
  // execvp() … Operation not permitted», 22 dic 2026). Se abre solo el programa: la sesión y el historial siguen negados.
  const programa = join(ctx.usuario, '.codex', 'packages')
  if (existsSync(programa)) fs[programa] = 'read'
  for (const p of ctx.protegidas) if (p) fs[p] = 'none'
  return fs
}

const NOMBRE_MCP = /^[A-Za-z0-9_-]+$/

/**
 * Nombres de los servidores MCP que declara un config.toml (tablas `[mcp_servers.x]` y la forma en línea
 * `x = { … }` bajo `[mcp_servers]`). Un nombre raro o una declaración que no se entiende → error (no se arranca).
 */
export function servidoresMcp(toml: string): string[] {
  const nombres = new Set<string>()
  let dentro = false
  let dudoso = false
  for (const linea of toml.split(/\r?\n/)) {
    const l = linea.replace(/^\s+/, '')
    if (!l || l.startsWith('#')) continue
    const t = /^\[\[?\s*([^\]]+?)\s*\]\]?/.exec(l)
    if (t) {
      const clave = t[1]
      dentro = clave === 'mcp_servers'
      const m = /^mcp_servers\s*\.\s*(?:"([^"]*)"|'([^']*)'|([^.\s]+))/.exec(clave)
      if (m) { const n = m[1] ?? m[2] ?? m[3]; if (NOMBRE_MCP.test(n)) nombres.add(n); else dudoso = true }
      else if (!dentro && /mcp_servers/.test(clave)) dudoso = true
      continue
    }
    if (dentro) {
      const m = /^(?:"([^"]*)"|'([^']*)'|([A-Za-z0-9_-]+))\s*(=|\.)/.exec(l)
      if (m) { const n = m[1] ?? m[2] ?? m[3]; if (NOMBRE_MCP.test(n)) nombres.add(n); else dudoso = true }
    } else if (/^mcp_servers\s*[=.]/.test(l)) {
      // `mcp_servers = { … }` o `mcp_servers.x.command = …` en la raíz.
      const m = /^mcp_servers\s*\.\s*([A-Za-z0-9_-]+)/.exec(l)
      if (m) nombres.add(m[1]); else dudoso = true
    }
  }
  if (dudoso) throw new Error(tr(MENSAJE_MCP_ILEGIBLE))
  return [...nombres].sort()
}

const leer = (p: string) => { try { return existsSync(p) ? readFileSync(p, 'utf8') : '' } catch { return '' } }

/**
 * `config` de thread/start y thread/resume en la edición cliente. Un `mcp_servers = {}` no borra lo del config.toml
 * (las capas se fusionan, comprobado con codex 0.177.3): cada servidor declarado se apaga por nombre.
 */
export function configCodexCliente(ctx: ContextoPolitica, codexHome: string, cwd = ctx.cwd): Record<string, unknown> {
  const mcp = new Set([...servidoresMcp(leer(join(codexHome, 'config.toml'))), ...servidoresMcp(leer(join(cwd, '.codex', 'config.toml')))])
  return {
    default_permissions: PERFIL_CODEX_CLIENTE,
    [`permissions.${PERFIL_CODEX_CLIENTE}.filesystem`]: permisosCodex(ctx),
    approvals_reviewer: 'user',
    ...Object.fromEntries(FUNCIONES_APAGADAS.map(f => [`features.${f}`, false])),
    ...Object.fromEntries([...mcp].map(n => [`mcp_servers.${n}.enabled`, false])),
  }
}

// ---------- Traducción de las aprobaciones a la herramienta equivalente ----------

export interface Llamada { herramienta: string; input: Record<string, unknown> }
interface CambioArchivo { path: string; kind: { type: 'add' | 'delete' | 'update'; move_path?: string | null }; diff: string }

const comillas = (s: string) => /^[A-Za-z0-9_./:@%+=,-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`
const SHELLS = /(^|\/)(ba|z|da|k)?sh$/

/**
 * Codex manda el comando ya envuelto en la shell (`/bin/zsh -lc 'mkdir -p x && …'`, comprobado con 0.177.3): la
 * política tiene que ver el guion, no el envoltorio. Solo se desenvuelve UN argumento hecho de tramos entre comillas
 * simples y comillas simples escapadas (`'\''`, `"'"`), que es como lo cita Codex; cualquier otra forma queda tal cual
 * (la política la ve completa y, como no la reconoce, pide confirmación).
 */
export function desenvolverShell(command: string): string {
  const m = /^\s*(?:\S*\/)?(?:ba|z|da|k)?sh\s+-l?c\s+(\S[\s\S]*?)\s*$/.exec(command)
  if (!m) return command
  const arg = m[1]
  let out = ''
  let i = 0
  while (i < arg.length) {
    if (arg[i] === "'") {
      const j = arg.indexOf("'", i + 1)
      if (j < 0) return command
      out += arg.slice(i + 1, j)
      i = j + 1
    } else if (arg.startsWith("\\'", i)) { out += "'"; i += 2 }
    else if (arg.startsWith(`"'"`, i)) { out += "'"; i += 3 }
    else return command
  }
  return out.trim() ? out : command
}

/** `["bash","-lc","…"]` → el guion; cualquier otro argv → el comando con comillas (lo que la persona leería). */
export function comandoDeArgv(argv: unknown): string | null {
  if (!Array.isArray(argv) || !argv.length || !argv.every(a => typeof a === 'string')) return null
  const a = argv as string[]
  if (a.length === 3 && SHELLS.test(a[0]) && /^-l?c$/.test(a[1])) return a[2]
  return a.map(comillas).join(' ')
}

function llamadasDeCambios(cambios: CambioArchivo[]): Llamada[] {
  const out: Llamada[] = []
  for (const c of cambios) {
    const tipo = c.kind?.type
    if (tipo === 'add') out.push({ herramienta: 'Write', input: { file_path: c.path, content: c.diff ?? '' } })
    else if (tipo === 'delete') out.push({ herramienta: 'Bash', input: { command: `rm -- ${comillas(c.path)}` } })
    else {
      out.push({ herramienta: 'Edit', input: { file_path: c.path, old_string: '', new_string: c.diff ?? '' } })
      if (c.kind?.move_path) out.push({ herramienta: 'Write', input: { file_path: c.kind.move_path, content: c.diff ?? '' } })
    }
  }
  return out
}

/** v1 (`applyPatchApproval`): `{ ruta: { type, content | unified_diff, move_path } }` → la forma de v2. */
function cambiosV1(fileChanges: unknown): CambioArchivo[] | null {
  if (!fileChanges || typeof fileChanges !== 'object') return null
  return Object.entries(fileChanges as Record<string, Record<string, unknown>>).map(([path, f]) => ({
    path, kind: { type: f?.type === 'add' || f?.type === 'delete' ? f.type : 'update', move_path: typeof f?.move_path === 'string' ? f.move_path : null },
    diff: String(f?.content ?? f?.unified_diff ?? ''),
  }))
}

/** Rutas que pide `item/permissions/requestApproval` (lectura y escritura) y si pide red. */
function pedidoDePermisos(p: Record<string, unknown>): { llamadas: Llamada[]; red: boolean } {
  const perms = (p.permissions ?? {}) as { fileSystem?: { entries?: Array<{ access?: string; path?: { type?: string; path?: string; pattern?: string } }>; read?: string[]; write?: string[] } | null; network?: { enabled?: boolean } | null }
  const llamadas: Llamada[] = []
  for (const r of perms.fileSystem?.read ?? []) llamadas.push({ herramienta: 'Read', input: { file_path: r } })
  for (const w of perms.fileSystem?.write ?? []) llamadas.push({ herramienta: 'Write', input: { file_path: w, content: '' } })
  for (const e of perms.fileSystem?.entries ?? []) {
    const ruta = e.path?.type === 'path' ? e.path.path : e.path?.type === 'glob_pattern' ? e.path.pattern : null
    if (!ruta) { llamadas.push({ herramienta: 'Bash', input: { command: `# permiso especial de Codex: ${JSON.stringify(e).slice(0, 300)}` } }); continue }
    if (e.access === 'write') llamadas.push({ herramienta: 'Write', input: { file_path: ruta, content: '' } })
    else if (e.access === 'read') llamadas.push({ herramienta: 'Read', input: { file_path: ruta } })
  }
  return { llamadas, red: !!perms.network && perms.network.enabled !== false }
}

export const MOTIVO_SIN_RED = trMarca('Codex corre sin red en esta edición; si de verdad hace falta internet, pide el comando concreto (se confirma con la persona)')
export const MOTIVO_SIN_DETALLE = trMarca('Codex pidió permiso sin decir qué va a hacer; sin el literal no se puede confirmar')

/**
 * Qué herramientas equivalentes hay detrás de una aprobación. `cambios` = los fileChange vistos en `item/started` (la
 * v2 no repite las rutas en la petición). Sin detalle → negar (no se aprueba a ciegas).
 */
export function llamadasDeAprobacion(req: Pick<RpcServerRequest, 'method' | 'params'>, cambios: ReadonlyMap<string, CambioArchivo[]> = new Map()): { llamadas: Llamada[]; cwd?: string } | { negar: string } {
  const p = req.params
  const cwd = typeof p.cwd === 'string' ? p.cwd : undefined
  switch (req.method) {
    case 'item/commandExecution/requestApproval': {
      const command = typeof p.command === 'string' && p.command.trim() ? desenvolverShell(p.command) : null
      return command ? { llamadas: [{ herramienta: 'Bash', input: { command } }], ...(cwd ? { cwd } : {}) } : { negar: tr(MOTIVO_SIN_DETALLE) }
    }
    case 'execCommandApproval': {
      const command = comandoDeArgv(p.command)
      return command ? { llamadas: [{ herramienta: 'Bash', input: { command } }], ...(cwd ? { cwd } : {}) } : { negar: tr(MOTIVO_SIN_DETALLE) }
    }
    case 'item/fileChange/requestApproval': {
      const c = cambios.get(String(p.itemId))
      const llamadas = c?.length ? llamadasDeCambios(c) : []
      if (typeof p.grantRoot === 'string' && p.grantRoot) llamadas.push({ herramienta: 'Write', input: { file_path: join(p.grantRoot, '.arbrain-permiso-carpeta'), content: '' } })
      return llamadas.length ? { llamadas } : { negar: tr(MOTIVO_SIN_DETALLE) }
    }
    case 'applyPatchApproval': {
      const c = cambiosV1(p.fileChanges)
      const llamadas = c?.length ? llamadasDeCambios(c) : []
      if (typeof p.grantRoot === 'string' && p.grantRoot) llamadas.push({ herramienta: 'Write', input: { file_path: join(p.grantRoot, '.arbrain-permiso-carpeta'), content: '' } })
      return llamadas.length ? { llamadas } : { negar: tr(MOTIVO_SIN_DETALLE) }
    }
    case 'item/permissions/requestApproval': {
      const { llamadas, red } = pedidoDePermisos(p)
      if (red) return { negar: tr(MOTIVO_SIN_RED) }
      return llamadas.length ? { llamadas, ...(cwd ? { cwd } : {}) } : { negar: tr(MOTIVO_SIN_DETALLE) }
    }
    default: return { negar: tr(MOTIVO_SIN_DETALLE) }
  }
}

/** Respuesta nativa de cada RPC. Nunca «para la sesión» ni enmiendas de política: cada llamada se decide sola. */
export function respuestaAprobacion(req: Pick<RpcServerRequest, 'method' | 'params'>, ok: boolean): unknown {
  switch (req.method) {
    case 'execCommandApproval': case 'applyPatchApproval': return { decision: ok ? 'approved' : 'denied' }
    case 'item/permissions/requestApproval': {
      const fs = (req.params.permissions as { fileSystem?: unknown } | undefined)?.fileSystem
      return ok && fs ? { permissions: { fileSystem: fs }, scope: 'turn' } : { permissions: {}, scope: 'turn' }
    }
    default: return { decision: ok ? 'accept' : 'decline' }
  }
}

// ---------- La guardia de un turno ----------

export interface ResultadoAprobacion { respuesta: unknown; ok: boolean; razon?: string; llamadas: Llamada[] }

/**
 * La guardia de un hilo de Codex. `observar` recibe las notificaciones del hilo (antes que las peticiones: el
 * `item/started` de un fileChange llega antes que su aprobación); `aprobar`, cada RPC de aprobación; `herramienta`, las
 * herramientas dinámicas de la Cabina.
 */
export class GuardiaCodex {
  private readonly cambios = new Map<string, CambioArchivo[]>()
  /** itemId → cómo se aprobó la primera vez: `persona` (corrió lo que vio) o `politica` (dentro del sandbox). */
  private readonly aprobados = new Map<string, 'persona' | 'politica'>()
  private readonly comandos = new Map<string, string>()
  private readonly enSandbox: ReturnType<typeof guardiaParaMotor>
  private readonly sinSandbox: ReturnType<typeof guardiaParaMotor>

  constructor(readonly sesion: string, private readonly cwd: string, registrar: (e: Record<string, unknown>) => void = () => {}, op: OpcionesGuardia = {}) {
    const ctx = op.contexto ?? ((c?: string) => contextoGuardia(c ? { cwd: c } : {}))
    // Primera vez: Codex lo corre dentro de su sandbox (el perfil). Reintento fuera del sandbox o con red: sin él.
    this.enSandbox = guardiaParaMotor(registrar, { ...op, contexto: c => ({ ...ctx(c), sandbox: op.contexto ? ctx(c).sandbox : sandboxActivo() || process.platform === 'darwin' }) })
    this.sinSandbox = guardiaParaMotor(registrar, { ...op, contexto: c => ({ ...ctx(c), sandbox: false }) })
  }

  /** El mensaje de la persona: URLs que escribió ella y textos pegados (marca de contaminada), como UserPromptSubmit. */
  async alEnviar(texto: string): Promise<void> { await this.enSandbox.prompt(texto, { sesion: this.sesion, cwd: this.cwd }) }

  observar(n: RpcNotification): void {
    if (n.method !== 'item/started' && n.method !== 'item/completed') return
    const item = n.params.item as { id?: string; type?: string; changes?: CambioArchivo[]; command?: string; cwd?: string; query?: string; server?: string; tool?: string } | undefined
    if (!item?.id) return
    if (item.type === 'fileChange' && Array.isArray(item.changes)) this.cambios.set(item.id, item.changes)
    else if (item.type === 'webSearch') this.contaminar(tr(FUENTE_WEB))
    else if (item.type === 'mcpToolCall') this.contaminar(tr(FUENTE_MCP, { herramienta: `${item.server ?? '?'}/${item.tool ?? '?'}` }))
    else if (item.type === 'commandExecution' && typeof item.command === 'string') {
      const command = desenvolverShell(item.command)
      if (!this.comandos.has(item.id)) this.comandos.set(item.id, command)
      // Lo que corrió (pedido o no) puede haber traído afuera adentro: el PostToolUse lo decide igual que con Claude.
      if (n.method === 'item/completed') void this.enSandbox.despues('Bash', { command }, { sesion: this.sesion, cwd: item.cwd ?? this.cwd, id: item.id })
    }
    if (this.cambios.size > 500) this.cambios.delete(this.cambios.keys().next().value as string)
  }

  private contaminar(fuente: string): void { if (!contaminadaDe(this.sesion)) marcarContaminada(this.sesion, fuente) }

  async aprobar(req: Pick<RpcServerRequest, 'method' | 'params'>, signal?: AbortSignal): Promise<ResultadoAprobacion> {
    const no = (razon: string, llamadas: Llamada[] = []): ResultadoAprobacion => ({ respuesta: respuestaAprobacion(req, false), ok: false, razon, llamadas })
    if (pausado()) return no(tr(MENSAJE_PAUSA))
    const t = llamadasDeAprobacion(req, this.cambios)
    if ('negar' in t) return no(`Guardia de Arbrain: ${t.negar}. No se ejecutó.`)
    const itemId = typeof req.params.itemId === 'string' ? req.params.itemId : typeof req.params.callId === 'string' ? req.params.callId : undefined
    const previa = itemId ? this.aprobados.get(itemId) : undefined
    const red = !!req.params.networkApprovalContext
    // Codex vuelve a pedir el MISMO item para correrlo fuera del sandbox (falló dentro). Si la persona ya vio y aprobó
    // ese literal, corre (como «fuera del sandbox» en Claude); si solo lo dejó pasar la política, se decide sin sandbox.
    const mismo = !!previa && !!itemId && t.llamadas.length === 1 && t.llamadas[0].herramienta === 'Bash' && this.comandos.get(itemId) === t.llamadas[0].input.command
    if (previa === 'persona' && mismo && !red) return { respuesta: respuestaAprobacion(req, true), ok: true, llamadas: t.llamadas }
    const guardia = previa || red || req.method === 'item/permissions/requestApproval' ? this.sinSandbox : this.enSandbox
    let porPersona = false
    for (const [i, l] of t.llamadas.entries()) {
      const v: VeredictoGuardia = await guardia.antes(l.herramienta, l.input, { sesion: this.sesion, cwd: t.cwd ?? this.cwd, id: itemId ? (i ? `${itemId}:${i}` : itemId) : undefined, signal })
      if (!v.ok) return no(v.razon, t.llamadas)
      if (v.porPersona) porPersona = true
    }
    if (itemId) {
      if (this.aprobados.size > 500) this.aprobados.clear()
      this.aprobados.set(itemId, porPersona ? 'persona' : 'politica')
      if (t.llamadas[0]?.herramienta === 'Bash') this.comandos.set(itemId, String(t.llamadas[0].input.command))
    }
    return { respuesta: respuestaAprobacion(req, true), ok: true, llamadas: t.llamadas }
  }

  /** Herramientas de Google del chat (18 dic 2026): la política las ve como `mcp__google__<nombre>`, igual que en Claude. */
  async herramientaGoogle(nombre: string, args: unknown, signal?: AbortSignal): Promise<VeredictoGuardia> {
    if (pausado()) return { ok: false, razon: tr(MENSAJE_PAUSA) }
    return this.sinSandbox.antes(`mcp__google__${nombre}`, args ?? {}, { sesion: this.sesion, cwd: this.cwd, signal })
  }

  /** Tras leer Google: lo de afuera marca la conversación como contaminada (PostToolUse, igual que en Claude). */
  async despuesGoogle(nombre: string, args: unknown): Promise<void> {
    await this.sinSandbox.despues(`mcp__google__${nombre}`, args ?? {}, { sesion: this.sesion, cwd: this.cwd })
  }

  /** Herramientas dinámicas de la Cabina: la política las ve como `mcp__cabina__<accion>`, igual que en Claude. */
  async herramienta(accion: string, args: unknown, signal?: AbortSignal): Promise<VeredictoGuardia> {
    if (pausado()) return { ok: false, razon: tr(MENSAJE_PAUSA) }
    return this.sinSandbox.antes(`mcp__cabina__${accion}`, args ?? {}, { sesion: this.sesion, cwd: this.cwd, signal })
  }
}
