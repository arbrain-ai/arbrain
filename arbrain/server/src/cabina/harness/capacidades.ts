/**
 * Matriz de capacidades por proveedor y versión, DETECTADA (F4, 15 dic 2026). Nada se escribe a mano donde se puede leer:
 *  - Codex: `codex --version` + `codex app-server generate-json-schema` del binario que corre el daemon (métodos,
 *    notificaciones y tipos de ítem).
 *  - Claude (Agent SDK): versión del paquete, métodos de `Query` en su `sdk.d.ts` y los comandos que el propio SDK
 *    lista (`store/command-catalog.json`, que alimenta `supportedCommands()` en cada turno).
 *  - Antigravity, OpenCode, Gemini y Qwen: sonda ACP (`sonda-acp.ts`): `initialize`, `session/new` y la notificación
 *    `available_commands_update`. Sin prompt: costo de modelo cero.
 *  - Abliterated: el CLI de Claude Code contra un endpoint ajeno: hereda los comandos de Claude, pero lo que llama al
 *    modelo (compactar) depende del endpoint y queda como equivalente parcial hasta medirlo.
 * Cada celda dice nativo, equivalente parcial, no soportado o desconocido (lo que no se pudo medir NO es «no»), con su
 * evidencia y si Arbrain ya lo tiene conectado. La matriz es la fuente de `comandos-universales.ts`.
 */
import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { sondearAcp, type SondaAcp } from './sonda-acp.js'

export const CONCEPTOS = ['compact', 'context', 'model', 'effort', 'goal', 'detener', 'bifurcar', 'revisar', 'rebobinar'] as const
export type Concepto = typeof CONCEPTOS[number]
export type Soporte = 'nativo' | 'parcial' | 'no-soportado' | 'desconocido'
export interface Celda {
  soporte: Soporte
  /** Cómo lo hace el motor (método, comando u opción). */
  via: string
  /** De dónde sale la celda: método del esquema, comando anunciado, campo de la sonda. */
  evidencia: string
  /** Arbrain ya lo usa en el chat o en delegar (en esta rama). */
  conectado: boolean
}
export type Proveedor = 'claude' | 'codex' | 'antigravity' | 'opencode' | 'gemini' | 'qwen' | 'abliterated'
/** De qué binario salió una fila (F14c, V3-F4-5): la semilla solo cree la versión de la matriz si el daemon corre ESE
 *  binario (misma ruta, mismo destino real, mismo tamaño y fecha). */
export interface IdentidadBinario { ruta: string; real: string; tamano: number; mtimeMs: number }
export interface FilaMatriz { proveedor: Proveedor; version: string | null; fuente: string; detectadoEn: string; celdas: Record<Concepto, Celda>; notas: string[]; binario?: IdentidadBinario | null }
export interface Matriz { generadaEn: string; maquina: string; filas: FilaMatriz[] }

const c = (soporte: Soporte, via: string, evidencia: string, conectado = false): Celda => ({ soporte, via, evidencia, conectado })
const sinMedir = (por: string): Celda => c('desconocido', '—', por)

// ─── Codex (App Server) ─────────────────────────────────────────────────────

export interface EsquemaCodex { metodosCliente: string[]; notificaciones: string[]; tiposItem: string[] }

export function capacidadesCodex(version: string | null, e: EsquemaCodex): FilaMatriz {
  const m = new Set(e.metodosCliente), n = new Set(e.notificaciones), it = new Set(e.tiposItem)
  const tiene = (x: string) => m.has(x)
  const celdas: Record<Concepto, Celda> = {
    compact: tiene('thread/compact/start')
      ? c('nativo', 'thread/compact/start → ítem contextCompaction + turn/completed', `método thread/compact/start${it.has('contextCompaction') ? '; ítem contextCompaction' : ''}${n.has('thread/compacted') ? '; thread/compacted (obsoleto)' : ''}`, true)
      : c('no-soportado', '—', 'sin thread/compact/start en el esquema'),
    context: n.has('thread/tokenUsage/updated')
      ? c('nativo', 'thread/tokenUsage/updated (last.totalTokens / modelContextWindow)', 'notificación thread/tokenUsage/updated', true)
      : c('no-soportado', '—', 'sin notificación de tokens'),
    model: tiene('model/list') && tiene('turn/start') ? c('nativo', 'model/list + turn/start.model', 'métodos model/list y turn/start', true) : c('desconocido', '—', 'sin model/list'),
    effort: tiene('turn/start') ? c('nativo', 'turn/start.effort (catálogo de model/list)', 'turn/start acepta effort', true) : c('desconocido', '—', 'sin turn/start'),
    goal: tiene('thread/goal/set') ? c('nativo', 'thread/goal/set|get|clear', 'métodos thread/goal/*', true) : c('no-soportado', '—', 'sin thread/goal/*'),
    detener: tiene('turn/interrupt') ? c('nativo', 'turn/interrupt', 'método turn/interrupt', true) : c('no-soportado', '—', 'sin turn/interrupt'),
    bifurcar: tiene('thread/fork') ? c('nativo', 'thread/fork', 'método thread/fork', true) : c('no-soportado', '—', 'sin thread/fork'),
    revisar: tiene('review/start') ? c('nativo', 'review/start', 'método review/start') : c('no-soportado', '—', 'sin review/start'),
    rebobinar: tiene('thread/revert')
      ? c('nativo', 'thread/revert (beforeTurnId)', `método thread/revert${tiene('thread/rollback') ? '; thread/rollback también' : '; thread/rollback ya no existe'}`)
      : tiene('thread/rollback') ? c('nativo', 'thread/rollback (numTurns)', 'método thread/rollback') : tiene('thread/fork') ? c('parcial', 'thread/fork con beforeTurnId (rama nueva)', 'solo thread/fork', true) : c('no-soportado', '—', 'sin revert/rollback/fork'),
  }
  const notas: string[] = []
  if (!tiene('thread/rollback') && tiene('thread/revert')) notas.push('thread/rollback desapareció del esquema; rebobinar es thread/revert.')
  if (n.has('thread/compacted')) notas.push('thread/compacted está en el esquema pero marcado obsoleto; en la sonda real no llegó: la evidencia es el ítem contextCompaction.')
  return { proveedor: 'codex', version, fuente: 'codex app-server generate-json-schema', detectadoEn: new Date().toISOString(), celdas, notas }
}

/** Lee el esquema generado (carpeta de `generate-json-schema --out`). */
export function leerEsquemaCodex(dir: string): EsquemaCodex {
  const metodos = (archivo: string) => {
    const d = JSON.parse(readFileSync(path.join(dir, archivo), 'utf8')) as { oneOf?: Array<{ properties?: { method?: { enum?: string[] } } }> }
    return (d.oneOf ?? []).flatMap(v => v.properties?.method?.enum ?? [])
  }
  const defs = JSON.parse(readFileSync(path.join(dir, 'codex_app_server_protocol.v2.schemas.json'), 'utf8')).definitions as Record<string, { oneOf?: Array<{ properties?: { type?: { enum?: string[] } } }> }>
  const tiposItem = (defs.ThreadItem?.oneOf ?? []).flatMap(v => v.properties?.type?.enum ?? [])
  return { metodosCliente: metodos('ClientRequest.json'), notificaciones: metodos('ServerNotification.json'), tiposItem }
}

const ejecutar = promisify(execFile)
export async function detectarCodex(bin: string): Promise<FilaMatriz> {
  const { stdout } = await ejecutar(bin, ['--version'], { timeout: 15_000 })
  const version = /(\d+\.\d+\.\d+)/.exec(stdout)?.[1] ?? null
  const dir = mkdtempSync(path.join(os.tmpdir(), 'f4-esquema-codex-'))
  await ejecutar(bin, ['app-server', 'generate-json-schema', '--out', dir], { timeout: 60_000 })
  let binario: IdentidadBinario | null = null
  try { const st = statSync(bin); binario = { ruta: bin, real: realpathSync(bin), tamano: st.size, mtimeMs: Math.round(st.mtimeMs) } } catch { binario = null }
  return { ...capacidadesCodex(version, leerEsquemaCodex(dir)), fuente: `${bin} app-server generate-json-schema`, binario }
}

// ─── Claude (Agent SDK) ─────────────────────────────────────────────────────

export interface FirmaClaude { metodosQuery: string[]; opciones: string[]; comandos: string[] }

export function capacidadesClaude(version: string | null, f: FirmaClaude, proveedor: 'claude' | 'abliterated' = 'claude'): FilaMatriz {
  const q = new Set(f.metodosQuery), o = new Set(f.opciones), cmd = new Set(f.comandos)
  const comando = (n: string) => cmd.has(n)
  const ajeno = proveedor === 'abliterated'
  // En abliterated lo que no llama al modelo (detener, modelo, bifurcar) es igual; compactar y revisar sí lo llaman.
  const conModelo = (celda: Celda): Celda => ajeno && celda.soporte === 'nativo' ? { ...celda, soporte: 'parcial', evidencia: `${celda.evidencia}; corre contra un endpoint ajeno (sin medir)` } : celda
  const celdas: Record<Concepto, Celda> = {
    compact: conModelo(comando('compact') ? c('nativo', '/compact del SDK (compact_boundary)', 'supportedCommands incluye compact', true) : c('desconocido', '—', 'sin lista de comandos del SDK')),
    context: comando('context') || q.has('getContextUsage') ? c('nativo', `${q.has('getContextUsage') ? 'Query.getContextUsage()' : ''}${comando('context') ? ' + /context' : ''}`.trim(), `${q.has('getContextUsage') ? 'método getContextUsage' : ''}${comando('context') ? '; comando context' : ''}`, true) : c('desconocido', '—', 'sin getContextUsage ni /context'),
    model: q.has('setModel') ? c('nativo', 'Query.setModel + supportedModels', 'método setModel', true) : c('desconocido', '—', 'sin setModel'),
    effort: comando('effort') || q.has('applyFlagSettings') ? c('nativo', '/effort (applyFlagSettings)', `${comando('effort') ? 'comando effort' : ''}${q.has('applyFlagSettings') ? '; método applyFlagSettings' : ''}`, true) : c('desconocido', '—', 'sin /effort'),
    goal: conModelo(comando('goal') ? c('nativo', '/goal del SDK (+ freno de Arbrain: meta-claude.ts)', 'supportedCommands incluye goal', true) : c('parcial', 'meta de Arbrain (meta-claude.ts)', 'sin goal en el SDK', true)),
    detener: q.has('interrupt') ? c('nativo', 'Query.interrupt', 'método interrupt', true) : c('desconocido', '—', 'sin interrupt'),
    bifurcar: o.has('forkSession') ? c('nativo', 'resume + forkSession', 'opción forkSession', true) : c('desconocido', '—', 'sin forkSession'),
    revisar: conModelo(comando('code-review') || comando('review') ? c('parcial', `/${comando('review') ? 'review' : 'code-review'} (comando, no un modo de revisión del motor)`, 'comando de revisión en la lista') : c('no-soportado', '—', 'sin comando de revisión')),
    rebobinar: o.has('resumeSessionAt') ? c('nativo', `resumeSessionAt${q.has('rewindFiles') ? ' + Query.rewindFiles (archivos, con checkpointing)' : ''}`, `opción resumeSessionAt${q.has('rewindFiles') ? '; método rewindFiles' : ''}`, true) : c('desconocido', '—', 'sin resumeSessionAt'),
  }
  const notas = ajeno ? ['Mismo Claude Code contra api.abliteration.ai o el pod propio: los comandos existen; lo que llama al modelo no se midió contra ese endpoint.'] : []
  return { proveedor, version, fuente: 'sdk.d.ts + store/command-catalog.json', detectadoEn: new Date().toISOString(), celdas, notas }
}

/** Métodos de `interface Query` y opciones de `Options` leídos del .d.ts del SDK instalado. */
export function leerFirmaClaude(sdkDts: string, comandos: string[]): FirmaClaude {
  const texto = readFileSync(sdkDts, 'utf8')
  const bloque = (nombre: string) => {
    const i = texto.search(new RegExp(`(export )?(declare )?(interface|type) ${nombre}\\b`))
    if (i < 0) return ''
    let prof = 0, j = texto.indexOf('{', i)
    for (let k = j; k < texto.length; k++) { if (texto[k] === '{') prof++; else if (texto[k] === '}' && --prof === 0) return texto.slice(j, k) }
    return ''
  }
  const nombres = (b: string, re: RegExp) => [...b.matchAll(re)].map(x => x[1])
  return {
    metodosQuery: nombres(bloque('Query'), /^\s{4}([a-zA-Z]+)\(/gm),
    opciones: nombres(bloque('Options'), /^\s{4}([a-zA-Z]+)\??:/gm),
    comandos,
  }
}

export function detectarClaude(sdkDir: string, catalogo: string | null, cuenta = 'default', proveedor: 'claude' | 'abliterated' = 'claude'): FilaMatriz {
  const version = (JSON.parse(readFileSync(path.join(sdkDir, 'package.json'), 'utf8')) as { version?: string }).version ?? null
  let comandos: string[] = []
  try {
    if (catalogo) comandos = ((JSON.parse(readFileSync(catalogo, 'utf8')) as Record<string, { commands: Array<{ name: string; builtin?: boolean }> }>)[cuenta]?.commands ?? []).filter(x => x.builtin).map(x => x.name)
  } catch { /* sin caché: los comandos quedan desconocidos */ }
  return { ...capacidadesClaude(version, leerFirmaClaude(path.join(sdkDir, 'sdk.d.ts'), comandos), proveedor), fuente: `${sdkDir}/sdk.d.ts + ${catalogo ?? 'sin catálogo'} [${cuenta}]` }
}

// ─── Proveedores ACP ────────────────────────────────────────────────────────

/** Lo que Arbrain ya usa de cada uno (chat o delegar). */
const CONECTADO: Partial<Record<Proveedor, Partial<Record<Concepto, boolean>>>> = {
  antigravity: { model: true, effort: true, detener: true, compact: true, context: true },
}

export interface SkillInstalada { nombre: string; descripcion: string }
const prefijo = (t: string) => t.trim().toLowerCase().slice(0, 40)
/** Un agente ACP lista sus comandos propios Y las skills instaladas (`~/.agents/skills`…). Se distinguen por nombre y
 *  descripción: si coinciden con una skill, es la skill (sonda del 15 dic: el «goal» de OpenCode era la skill; agy
 *  trae dos «goal», el suyo y la skill). */
export function separarSkills(comandos: SondaAcp['comandos'], skills: SkillInstalada[]): { propios: Set<string>; skills: Set<string> } {
  const porNombre = new Map<string, Set<string>>()
  for (const k of skills) (porNombre.get(k.nombre) ?? porNombre.set(k.nombre, new Set()).get(k.nombre)!).add(prefijo(k.descripcion))
  const propios = new Set<string>(), deSkill = new Set<string>()
  for (const x of comandos ?? []) (porNombre.get(x.nombre)?.has(prefijo(x.descripcion)) ? deSkill : propios).add(x.nombre)
  return { propios, skills: deSkill }
}

/** Nombre y descripción del frontmatter de cada SKILL.md (solo metadatos). */
export function leerSkills(raices: string[]): SkillInstalada[] {
  const out: SkillInstalada[] = []
  for (const raiz of raices) {
    let dirs: string[] = []
    try { dirs = readdirSync(raiz) } catch { continue }
    for (const d of dirs) {
      let t = ''
      try { t = readFileSync(path.join(raiz, d, 'SKILL.md'), 'utf8').slice(0, 4_000) } catch { continue }
      const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(t)?.[1] ?? ''
      const nombre = /^name:\s*["']?([^"'\n]+)/m.exec(fm)?.[1]?.trim() ?? d
      const descripcion = /^description:\s*["']?([^\n]*)/m.exec(fm)?.[1]?.replace(/["']$/, '').trim() ?? ''
      out.push({ nombre, descripcion })
    }
  }
  return out
}

export function capacidadesAcp(proveedor: Proveedor, version: string | null, s: SondaAcp, skillsInstaladas: SkillInstalada[] = []): FilaMatriz {
  const conectado = (k: Concepto) => !!CONECTADO[proveedor]?.[k]
  const { propios: comandos, skills } = separarSkills(s.comandos, skillsInstaladas)
  const sabe = s.comandos !== null
  const caps = s.capacidades as Record<string, unknown>
  const sesionCaps = (caps.sessionCapabilities ?? {}) as Record<string, unknown>
  const config = new Map(s.sesion.config.map(o => [o.id, o]))
  const porComando = (k: Concepto, nombre: string, alterno?: Celda): Celda => !s.sesion.ok
    ? sinMedir(`session/new falló en la sonda: ${s.sesion.error ?? 'sin detalle'}`)
    : comandos.has(nombre) ? c('nativo', `comando ACP /${nombre} (prompt que empieza con «/${nombre}»)`, `available_commands_update incluye ${nombre} (propio, no una skill)`, conectado(k))
      : alterno ?? (skills.has(nombre) ? c('parcial', `skill instalada /${nombre} (instrucciones, no un comando del motor)`, `${nombre} coincide con una SKILL.md instalada`)
        : sabe ? c('no-soportado', '—', `available_commands_update sin ${nombre}`) : sinMedir('no llegó available_commands_update'))
  const modelo = config.get('model'), nivel = config.get('thought_level') ?? config.get('effort') ?? config.get('reasoning_effort')
  const celdas: Record<Concepto, Celda> = {
    compact: porComando('compact', 'compact', comandos.has('compress') ? c('nativo', 'comando ACP /compress', 'available_commands_update incluye compress') : undefined),
    context: !s.sesion.ok ? sinMedir('sin sesión en la sonda') : c('parcial', 'usage_update dentro de session/update (solo durante un turno)', 'ACP no tiene consulta de contexto; el uso llega con el turno', conectado('context')),
    model: !s.sesion.ok ? sinMedir('sin sesión en la sonda') : modelo ? c(modelo.opciones.length > 1 ? 'nativo' : 'parcial', 'session/set_config_option model', `configOptions.model: ${modelo.opciones.length} opción(es)`, conectado('model')) : c('no-soportado', '—', 'configOptions sin model'),
    effort: !s.sesion.ok ? sinMedir('sin sesión en la sonda') : nivel ? c('nativo', `session/set_config_option ${nivel.id}`, `configOptions.${nivel.id}: ${nivel.opciones.join('|')}`, conectado('effort')) : c('no-soportado', '—', 'configOptions sin nivel de pensamiento'),
    goal: porComando('goal', 'goal'),
    detener: s.ok ? c('nativo', 'session/cancel (estándar ACP)', 'protocolo ACP v1', conectado('detener')) : sinMedir('initialize falló'),
    bifurcar: 'fork' in sesionCaps ? c('nativo', 'session/fork (sessionCapabilities.fork)', 'agentCapabilities.sessionCapabilities.fork') : s.ok ? c('no-soportado', '—', 'sessionCapabilities sin fork') : sinMedir('initialize falló'),
    revisar: porComando('revisar', 'review'),
    rebobinar: s.ok ? c('no-soportado', '—', 'ACP no tiene rebobinar; session/load solo reproduce la historia') : sinMedir('initialize falló'),
  }
  const notas: string[] = []
  if (!s.sesion.ok) notas.push(`Sin sesión en la sonda (${s.sesion.error ?? 'sin detalle'}): la sonda no usa llaves; los comandos quedan desconocidos hasta sondear con la credencial del adaptador.`)
  if ('loadSession' in caps || 'resume' in sesionCaps) notas.push(`Recuperar una sesión: ${['loadSession' in caps ? 'session/load' : '', 'resume' in sesionCaps ? 'session/resume' : ''].filter(Boolean).join(' y ')}.`)
  if (proveedor === 'opencode' && sabe && !comandos.has('compact')) notas.push('OpenCode tiene compactar en su TUI y en su servidor HTTP, pero no lo anuncia por ACP: en el arnés de Arbrain no está disponible.')
  if (skills.size) notas.push(`Además anuncia ${skills.size} skills instaladas (${[...skills].slice(0, 6).join(', ')}…): cuentan como equivalente parcial, no como comando del motor.`)
  return { proveedor, version: version ?? s.agente?.version ?? null, fuente: 'sonda ACP (initialize + session/new + available_commands_update)', detectadoEn: new Date().toISOString(), celdas, notas }
}

// ─── Todo junto ─────────────────────────────────────────────────────────────

const ACP: Array<{ proveedor: Proveedor; bin: () => string | null; args: string[] }> = [
  { proveedor: 'antigravity', bin: () => [process.env.AGY_BIN, path.join(os.homedir(), '.local/bin/agy')].find(b => !!b && existsSync(b)) ?? null, args: ['acp'] },
  { proveedor: 'opencode', bin: () => ['/opt/homebrew/bin/opencode', '/usr/local/bin/opencode'].find(existsSync) ?? null, args: ['acp'] },
  { proveedor: 'gemini', bin: () => ['/opt/homebrew/bin/gemini', '/usr/local/bin/gemini'].find(existsSync) ?? null, args: ['--acp'] },
  { proveedor: 'qwen', bin: () => ['/opt/homebrew/bin/qwen', '/usr/local/bin/qwen'].find(existsSync) ?? null, args: ['--acp'] },
]

/** Sin llaves en la sonda: un agente que exige credencial queda «desconocido», no se le presta una. */
const entornoSinLlaves = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/KEY|TOKEN|SECRET|PASSWORD/i.test(k)))

export async function detectarTodo(o: { codexBin: string; sdkDir: string; catalogo: string | null; raicesSkills?: string[] }): Promise<Matriz> {
  const filas: FilaMatriz[] = []
  const skills = leerSkills(o.raicesSkills ?? ['.agents/skills', '.claude/skills', '.codex/skills', '.gemini/skills', '.config/opencode/skills'].map(r => path.join(os.homedir(), r)))
  filas.push(detectarClaude(o.sdkDir, o.catalogo, 'default', 'claude'))
  try { filas.push(await detectarCodex(o.codexBin)) } catch (e) { filas.push(filaDesconocida('codex', `No se pudo leer el esquema: ${e instanceof Error ? e.message : e}`)) }
  for (const a of ACP) {
    const bin = a.bin()
    if (!bin) { filas.push(filaDesconocida(a.proveedor, 'binario no instalado')); continue }
    const s = await sondearAcp(bin, a.args, { env: a.proveedor === 'antigravity' ? undefined : entornoSinLlaves(), esperaMs: 5_000, topeMs: 40_000 })
    filas.push(s.ok ? { ...capacidadesAcp(a.proveedor, s.agente?.version ?? null, s, skills), fuente: `${bin} ${a.args.join(' ')} (sonda ACP)` } : filaDesconocida(a.proveedor, `initialize falló: ${s.error ?? 'sin detalle'}`))
  }
  filas.push(detectarClaude(o.sdkDir, o.catalogo, 'abliterated', 'abliterated'))
  return anonimizar({ generadaEn: new Date().toISOString(), maquina: 'local', filas })
}

/** La matriz viaja en el código y en la documentación: sin rutas con el usuario ni nombre de la máquina. */
export function anonimizar(m: Matriz, home = os.homedir()): Matriz {
  const limpio = (t: string) => t.split(home).join('~')
  return { ...m, filas: m.filas.map(f => ({ ...f, fuente: limpio(f.fuente), notas: f.notas.map(limpio), ...(f.binario ? { binario: { ...f.binario, ruta: limpio(f.binario.ruta), real: limpio(f.binario.real) } } : {}), celdas: Object.fromEntries(Object.entries(f.celdas).map(([k, c]) => [k, { ...c, evidencia: limpio(c.evidencia) }])) as Record<Concepto, Celda> })) }
}

export function filaDesconocida(proveedor: Proveedor, por: string): FilaMatriz {
  return { proveedor, version: null, fuente: por, detectadoEn: new Date().toISOString(), celdas: Object.fromEntries(CONCEPTOS.map(k => [k, sinMedir(por)])) as Record<Concepto, Celda>, notas: [por] }
}

const ETIQUETA: Record<Soporte, string> = { nativo: 'nativo', parcial: 'parcial', 'no-soportado': 'no', desconocido: '¿?' }
const TITULO: Record<Concepto, string> = { compact: '/compact', context: '/context', model: '/model', effort: '/effort', goal: '/goal', detener: 'detener', bifurcar: 'bifurcar', revisar: 'revisar', rebobinar: 'rebobinar' }

export function matrizMarkdown(m: Matriz): string {
  const lineas = [
    `Generada por \`capacidades.ts\` el ${m.generadaEn} (máquina: ${m.maquina}). Celda: **nativo**, **parcial** (equivalente parcial), **no** (no soportado) o **¿?** (desconocido: no se pudo medir). Una ✓ marca lo que Arbrain ya tiene conectado.`,
    '',
    `| Proveedor | Versión | ${CONCEPTOS.map(k => TITULO[k]).join(' | ')} |`,
    `|---|---|${CONCEPTOS.map(() => '---').join('|')}|`,
    ...m.filas.map(f => `| ${f.proveedor} | ${f.version ?? '¿?'} | ${CONCEPTOS.map(k => `${ETIQUETA[f.celdas[k].soporte]}${f.celdas[k].conectado ? ' ✓' : ''}`).join(' | ')} |`),
    '',
    '### Evidencia por celda',
  ]
  for (const f of m.filas) {
    lineas.push('', `**${f.proveedor} ${f.version ?? ''}** · fuente: \`${f.fuente}\``)
    for (const k of CONCEPTOS) lineas.push(`- ${TITULO[k]}: ${ETIQUETA[f.celdas[k].soporte]} · vía ${f.celdas[k].via} · evidencia: ${f.celdas[k].evidencia}`)
    for (const n of f.notas) lineas.push(`- Nota: ${n}`)
  }
  return lineas.join('\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const salidaJson = process.argv[2], salidaMd = process.argv[3]
  const raiz = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..')
  const codexBin = [process.env.CODEX_BIN, path.join(os.homedir(), '.local/bin/codex'), '/opt/homebrew/bin/codex'].find(b => !!b && existsSync(b)) ?? 'codex'
  const catalogo = [process.env.CLAUDECLAW_STORE_DIR && path.join(process.env.CLAUDECLAW_STORE_DIR, 'command-catalog.json'), path.join(raiz, 'store/command-catalog.json'), path.join(os.homedir(), 'Developer/artificial-brain/arbrain/server/store/command-catalog.json')].find(p => !!p && existsSync(p)) ?? null
  const m = await detectarTodo({ codexBin, sdkDir: path.join(raiz, 'node_modules/@anthropic-ai/claude-agent-sdk'), catalogo })
  const { writeFileSync } = await import('node:fs')
  if (salidaJson) writeFileSync(salidaJson, JSON.stringify(m, null, 2))
  if (salidaMd) writeFileSync(salidaMd, matrizMarkdown(m))
  console.log(matrizMarkdown(m).split('\n').slice(0, 12).join('\n'))
  process.exit(0)
}
