/**
 * Antigravity en la edición cliente (22 dic 2026): el CLI de Google bajo la MISMA guardia que Claude y Codex.
 *
 * Dos capas, como en `guardia-codex.ts`:
 *   1. Contención del kernel: `agy acp` y todo lo que lance corren dentro de un perfil de Seatbelt propio: no leen
 *      llaves, perfiles privados, la carpeta de la app ni los archivos con secretos del cerebro, y escriben solo en el
 *      cerebro (sin los ganchos ni las instrucciones). Sin Seatbelt no hay Antigravity: dentro del proyecto el CLI lee
 *      sin preguntar, así que en Windows y Linux nada frenaría un `.env`. Ahí la fuente no se ofrece.
 *   2. La política: en modo `default` el CLI pide permiso para comandos, escrituras y lecturas fuera del proyecto
 *      (medido con agy 1.5.29). Cada `session/request_permission` se traduce a la herramienta equivalente de Claude y
 *      pasa por `guardiaParaMotor`; lo que no se entiende se niega.
 * Diferencia con Codex: Seatbelt no puede cerrarle la red (el CLI habla con Google), así que ningún comando se da por
 * contenido: la política decide con `sandbox: false` y todo comando pide confirmación salvo lo que permita el modo.
 * El CLI usa una carpeta de datos aparte (`<datos>/antigravity`): sus MCP, plugins, ganchos y reglas de permiso
 * personales no entran, y las conversaciones de Arbrain no se mezclan con las suyas.
 */
import { mkdirSync, realpathSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { contaminadaDe, contextoGuardia, guardiaParaMotor, marcarContaminada, type OpcionesGuardia } from '../guardia-agentes.js'
import { expandirRuta, rutaReal, type ContextoPolitica } from './politica-agentes.js'
import { denyWriteCerebro, lecturaNegadaUsuario, sandboxActivo } from './sandbox.js'
import { MENSAJE_PAUSA, pausado } from './pausa.js'
import { tr, trMarca } from '../i18n/tr.js'

/** ¿Esta máquina puede correr Antigravity contenido? Solo macOS, y solo si Seatbelt de verdad aplica un perfil. */
export const antigravityContenible = (plataforma: NodeJS.Platform = process.platform, activo: () => boolean = sandboxActivo): boolean => plataforma === 'darwin' && activo()

export const MENSAJE_SIN_CONTENCION = trMarca('Antigravity no corre en esta computadora: Arbrain solo lo abre donde el sistema puede impedirle leer tus llaves (hoy, macOS). Usa Claude o ChatGPT.')
const MOTIVO_NO_ENTENDIDO = trMarca('Antigravity pidió permiso para algo que Arbrain no reconoce ({nombre}); sin el literal no se puede confirmar')
const FUENTE_WEB = trMarca('una búsqueda en la web de Antigravity')
const FUENTE_COPIA = trMarca('el historial copiado de otra conversación')

// ---------- Capa 1: Seatbelt ----------

const sb = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
const real = (p: string) => { try { return realpathSync.native(p) } catch { return rutaReal(p) } }

/** Carpeta de datos de Antigravity para el chat de Arbrain. */
export function carpetaAntigravity(env: NodeJS.ProcessEnv = process.env): string {
  return join(env.ARBRAIN_DATA_DIR || join(homedir(), '.config', 'arbrain-cliente'), 'antigravity')
}

/**
 * Perfil de Seatbelt. Manda la última regla que coincide, así que el orden importa: primero lo que se niega leer,
 * luego la carpeta propia de Antigravity (que vive dentro de los datos de la app) y al final lo que nunca se escribe.
 */
export function perfilAntigravity(ctx: ContextoPolitica, datos: string, temporal = real(tmpdir())): string {
  const u = ctx.usuario, home = real(ctx.home), propia = real(datos)
  const sub = (rutas: string[]) => [...new Set(rutas.filter(Boolean))].map(r => `  (subpath ${sb(r)})`).join('\n')
  return [
    '(version 1)', '(allow default)',
    `(deny file-read* file-write*\n${sub([...lecturaNegadaUsuario().map(l => join(u, l)), join(u, '.gemini'), ...ctx.protegidas.map(real)])})`,
    // La sesión de Google vive en el llavero: el CLI necesita abrir ESE archivo (cifrado) y ninguno más.
    `(allow file-read* (literal ${sb(join(u, 'Library/Keychains'))}) (literal ${sb(join(u, 'Library/Keychains/login.keychain-db'))}))`,
    ...(ctx.lecturaExtra.length ? [`(allow file-read*\n${sub(ctx.lecturaExtra.map(real))})`] : []),
    // Secretos dentro del cerebro: el CLI lee el proyecto sin preguntar.
    `(deny file-read* file-write* (require-all (subpath ${sb(home)}) (regex #"/(\\.env(\\.[^/]*)?|\\.envrc|\\.netrc|\\.npmrc|\\.mcp\\.json|\\.git-credentials|settings\\.local\\.json|credentials(\\.json)?|[^/]*\\.(pem|p12|pfx|key|kdbx))$") (require-not (regex #"\\.(example|sample|template)$"))))`,
    `(deny file-read* (literal ${sb(join(home, '.git/config'))}))`,
    '(deny file-write* (require-all',
    ...[home, propia, temporal, ...(ctx.abiertas ?? []).map(real)].map(r => `  (require-not (subpath ${sb(r)}))`),
    '  (require-not (subpath "/dev"))))',
    `(allow file-read* file-write* (subpath ${sb(propia)}))`,
    `(deny file-write*\n${sub(denyWriteCerebro(home))})`,
  ].join('\n') + '\n'
}

/** Cómo lanzar `agy acp` contenido: el prefijo del comando y sus argumentos. Crea su carpeta de datos (0700). */
export function lanzamientoAntigravity(ctx: ContextoPolitica = contextoGuardia(), datos = carpetaAntigravity()): { prefijo: string[]; args: string[] } {
  mkdirSync(datos, { recursive: true, mode: 0o700 })
  return { prefijo: ['/usr/bin/sandbox-exec', '-p', perfilAntigravity(ctx, datos)], args: ['--gemini-dir', real(datos)] }
}

/** Entorno para el CLI: nada con nombre de credencial baja a un proceso cuyos comandos podrían imprimirlo. */
export function entornoAntigravity(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(base).filter(([k]) => !/TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|API_?KEY|_KEY$|^SSH_AUTH_SOCK$|^ARBRAIN_PASE/i.test(k)))
}

// ---------- Capa 2: la política ----------

export interface Llamada { herramienta: string; input: Record<string, unknown> }
const obj = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}
const texto = (o: Record<string, unknown>, ...claves: string[]) => claves.map(c => o[c]).find((v): v is string => typeof v === 'string' && !!v.trim())
const comillas = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

/** Un `toolCall` de ACP → las herramientas equivalentes de Claude. Sin literal o de un tipo desconocido → null (se niega). */
export function llamadasDeAcp(toolCall: unknown, ctx: ContextoPolitica): Llamada[] | null {
  const t = obj(toolCall), args = { ...obj(t.args), ...obj(t.rawInput) }
  // La ruta que anuncia (`locations`) y la del argumento: si no son la misma, se juzgan las dos.
  const rutas = new Map<string, string>()
  for (const r of [texto(args, 'Path', 'path', 'file_path', 'DirectoryPath', 'SearchPath'), ...(Array.isArray(t.locations) ? t.locations : []).map(l => texto(obj(l), 'path'))])
    if (r) { const n = rutaReal(expandirRuta(r, ctx)); if (!rutas.has(n)) rutas.set(n, r) }
  const porRuta = (herramienta: string, extra: Record<string, unknown> = {}) => rutas.size ? [...rutas.keys()].map(file_path => ({ herramienta, input: { file_path, ...extra } })) : null
  switch (t.kind) {
    case 'execute': {
      const command = texto(args, 'CommandLine', 'command', 'Command')
      const cwd = texto(args, 'Cwd', 'cwd')
      return command ? [{ herramienta: 'Bash', input: { command: cwd && rutaReal(expandirRuta(cwd, ctx)) !== ctx.home ? `cd ${comillas(cwd)} && ${command}` : command } }] : null
    }
    case 'edit': return porRuta(t.name === 'write_file' ? 'Write' : 'Edit', { ...(t.name === 'write_file' ? { content: texto(args, 'Content', 'content') ?? '' } : { old_string: '', new_string: JSON.stringify(args) }) })
    case 'delete': return rutas.size ? [...rutas.keys()].map(r => ({ herramienta: 'Bash', input: { command: `rm -- ${comillas(r)}` } })) : null
    case 'read': return porRuta('Read')
    case 'fetch': { const url = texto(args, 'Url', 'url', 'URL'); return url ? [{ herramienta: 'WebFetch', input: { url } }] : null }
    case 'search': {
      if (t.name === 'search_web') return [{ herramienta: 'WebSearch', input: { query: texto(args, 'query', 'Query') ?? '' } }]
      return rutas.size ? [...rutas.keys()].map(path => ({ herramienta: 'Grep', input: { path, pattern: texto(args, 'Query', 'query', 'Pattern', 'pattern') ?? '' } })) : null
    }
    default: return null
  }
}

export interface VeredictoPermiso { ok: boolean; razon?: string; literal: string }

/** La guardia de una sesión de Antigravity: `observar` cada `session/update`; `permiso`, cada petición. */
export class GuardiaAntigravity {
  private readonly motor: ReturnType<typeof guardiaParaMotor>
  private readonly ctx: (cwd?: string) => ContextoPolitica
  private readonly vistas = new Set<string>()

  constructor(readonly sesion: string, private readonly cwd: string, op: OpcionesGuardia & { historialAjeno?: boolean } = {}) {
    const { historialAjeno, ...resto } = op
    const base = resto.contexto ?? ((c?: string) => contextoGuardia(c ? { cwd: c } : {}))
    this.ctx = c => ({ ...base(c), sandbox: false })
    this.motor = guardiaParaMotor(() => {}, { ...resto, contexto: this.ctx })
    // Una copia trae texto de otra conversación sin su marca: se trata como de afuera.
    if (historialAjeno && !contaminadaDe(sesion)) marcarContaminada(sesion, tr(FUENTE_COPIA))
  }

  async alEnviar(mensaje: string): Promise<void> { await this.motor.prompt(mensaje, { sesion: this.sesion, cwd: this.cwd }) }

  /** Marca lo que trajo contenido de afuera. Devuelve false si el CLI salió del modo que pregunta: hay que cortar. */
  observar(update: unknown): boolean {
    const u = obj(update)
    if (u.sessionUpdate === 'current_mode_update' && u.currentModeId !== 'default') return false
    if (u.sessionUpdate !== 'tool_call' && u.sessionUpdate !== 'tool_call_update') return true
    if (u.name === 'search_web' && !contaminadaDe(this.sesion)) marcarContaminada(this.sesion, tr(FUENTE_WEB))
    const id = typeof u.toolCallId === 'string' ? u.toolCallId : ''
    if ((u.status === 'completed' || u.status === 'failed') && id && !this.vistas.has(id)) {
      if (this.vistas.size > 500) this.vistas.clear()
      this.vistas.add(id)
      for (const l of llamadasDeAcp(u, this.ctx(this.cwd)) ?? []) void this.motor.despues(l.herramienta, l.input, { sesion: this.sesion, cwd: this.cwd, id })
    }
    return true
  }

  async permiso(params: Record<string, unknown>, signal?: AbortSignal): Promise<VeredictoPermiso> {
    const t = obj(params.toolCall), nombre = String(t.name ?? t.kind ?? '?').slice(0, 80)
    if (pausado()) return { ok: false, razon: tr(MENSAJE_PAUSA), literal: nombre }
    const llamadas = llamadasDeAcp(t, this.ctx(this.cwd))
    if (!llamadas?.length) return { ok: false, razon: tr(MOTIVO_NO_ENTENDIDO, { nombre }), literal: nombre }
    const literal = llamadas.map(l => String(l.input.command ?? l.input.file_path ?? l.input.path ?? l.input.url ?? l.herramienta)).join(' · ').slice(0, 500)
    const id = typeof t.toolCallId === 'string' ? t.toolCallId : undefined
    for (const [i, l] of llamadas.entries()) {
      const v = await this.motor.antes(l.herramienta, l.input, { sesion: this.sesion, cwd: this.cwd, id: id && (i ? `${id}:${i}` : id), signal })
      if (!v.ok) return { ok: false, razon: v.razon, literal }
    }
    return { ok: true, literal }
  }
}
