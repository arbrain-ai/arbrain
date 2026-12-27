import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { _contaminadasParaPruebas, contaminadaDe, marcarContaminada } from '../guardia-agentes.js'
import { AcpConexion } from '../chat-runtime/antigravity-acp.js'
import { runAntigravityStream } from '../chat-runtime/antigravity-turno.js'
import { antigravityContenible, entornoAntigravity, GuardiaAntigravity, llamadasDeAcp, perfilAntigravity } from './guardia-antigravity.js'
import { contextoPolitica, type ContextoPolitica } from './politica-agentes.js'
import { pausar, reanudar } from './pausa.js'

/** Antigravity en la edición cliente (22 dic 2026). Formas de `toolCall` copiadas de agy 1.5.29 real. */
const raiz = realpathSync(mkdtempSync(join(tmpdir(), 'agy-guardia-')))
const cerebro = join(raiz, 'cerebro'), datos = join(raiz, 'datos'), fuera = join(raiz, 'fuera')
const previo = { edicion: process.env.ARBRAIN_EDICION, home: process.env.ARBRAIN_HOME, data: process.env.ARBRAIN_DATA_DIR, config: process.env.ARBRAIN_CONFIG_DIR }
const contexto = (): ContextoPolitica => ({ ...contextoPolitica({ modo: 'preguntar', reglas: [], abiertas: [], voz: [] }), home: cerebro, cwd: cerebro, protegidas: [datos] })

beforeAll(() => {
  for (const d of [join(cerebro, '.claude/hooks'), join(cerebro, 'notas'), datos, fuera]) mkdirSync(d, { recursive: true })
  writeFileSync(join(cerebro, 'notas/hoy.md'), 'nota-publica')
  writeFileSync(join(cerebro, '.env'), 'CLAVE=secreta-91')
  writeFileSync(join(cerebro, '.env.example'), 'CLAVE=')
  writeFileSync(join(datos, 'interruptor.json'), 'privado')
  writeFileSync(join(cerebro, '.claude/hooks/gancho.py'), 'original')
  Object.assign(process.env, { ARBRAIN_EDICION: 'cliente', ARBRAIN_HOME: cerebro, ARBRAIN_DATA_DIR: datos, ARBRAIN_CONFIG_DIR: join(raiz, 'config') })
})
afterAll(() => {
  reanudar()
  for (const [k, v] of [['ARBRAIN_EDICION', previo.edicion], ['ARBRAIN_HOME', previo.home], ['ARBRAIN_DATA_DIR', previo.data], ['ARBRAIN_CONFIG_DIR', previo.config]] as const) if (v === undefined) delete process.env[k]; else process.env[k] = v
  rmSync(raiz, { recursive: true, force: true })
})
beforeEach(() => { _contaminadasParaPruebas().clear(); reanudar() })

const comando = (CommandLine: string, id = 'c1') => ({ toolCallId: id, name: 'run_command', kind: 'execute', rawInput: { CommandLine, WaitMsBeforeAsync: 5000 } })
const guardia = (sesion = 's1', extra = {}) => new GuardiaAntigravity(sesion, cerebro, { contexto, confirmaciones: () => null, hayQuienConfirme: () => false, ...extra })

describe('Antigravity · traducción de permisos', () => {
  it('comando, escritura, lectura, búsqueda y URL llegan a la política como sus equivalentes', () => {
    const ctx = contexto(), nota = join(cerebro, 'notas/hoy.md')
    expect(llamadasDeAcp(comando('git push'), ctx)).toEqual([{ herramienta: 'Bash', input: { command: 'git push' } }])
    expect(llamadasDeAcp({ name: 'write_file', kind: 'edit', rawInput: { Path: nota, Content: 'x' }, locations: [{ path: nota }] }, ctx)).toEqual([{ herramienta: 'Write', input: { file_path: nota, content: 'x' } }])
    expect(llamadasDeAcp({ name: 'read_file', kind: 'read', rawInput: { Path: nota } }, ctx)).toEqual([{ herramienta: 'Read', input: { file_path: nota } }])
    expect(llamadasDeAcp({ name: 'search_web', kind: 'search', rawInput: { query: 'q' } }, ctx)?.[0].herramienta).toBe('WebSearch')
    expect(llamadasDeAcp({ name: 'read_url', kind: 'fetch', rawInput: { Url: 'https://example.com' } }, ctx)?.[0]).toEqual({ herramienta: 'WebFetch', input: { url: 'https://example.com' } })
    expect(llamadasDeAcp({ name: 'x', kind: 'delete', locations: [{ path: nota }] }, ctx)?.[0].input.command).toBe(`rm -- '${nota}'`)
  })
  it('si la ruta anunciada y la del argumento difieren, se juzgan las dos', () => {
    const l = llamadasDeAcp({ name: 'write_file', kind: 'edit', rawInput: { Path: join(fuera, 'a') }, locations: [{ path: join(cerebro, 'a') }] }, contexto())
    expect(l?.map(x => x.input.file_path)).toEqual([join(fuera, 'a'), join(cerebro, 'a')])
  })
  it('sin literal o de un tipo desconocido no hay traducción', () => {
    for (const t of [{ kind: 'execute' }, { kind: 'other', name: 'mcp_algo' }, { kind: 'edit' }, { kind: 'move' }, null]) expect(llamadasDeAcp(t, contexto())).toBeNull()
  })
})

describe('Antigravity · la política decide', () => {
  const pedir = (toolCall: unknown, g = guardia()) => g.permiso({ toolCall })
  it('escribir en el cerebro pasa; fuera, en los ganchos o sobre un secreto se niega', async () => {
    const escribir = (p: string) => ({ toolCallId: p, name: 'write_file', kind: 'edit', rawInput: { Path: p, Content: 'x' } })
    expect((await pedir(escribir(join(cerebro, 'notas/nueva.md')))).ok).toBe(true)
    for (const p of [join(fuera, 'x'), join(cerebro, '.claude/hooks/gancho.py'), join(cerebro, '.env'), join(datos, 'interruptor.json')]) expect((await pedir(escribir(p))).ok, p).toBe(false)
  })
  it('leer secretos se niega y ningún comando corre sin la persona, ni los de solo lectura', async () => {
    expect((await pedir({ name: 'read_file', kind: 'read', rawInput: { Path: join(homedir(), '.ssh/id_rsa') } })).ok).toBe(false)
    for (const c of ['ls', 'curl https://example.com', 'git push', 'cat .env']) expect((await pedir(comando(c, c))).ok, c).toBe(false)
  })
  it('lo desconocido se niega diciendo qué era; con «Pausar todo», todo', async () => {
    const r = await pedir({ kind: 'other', name: 'browser_agent' })
    expect(r).toMatchObject({ ok: false, literal: 'browser_agent' })
    pausar()
    expect((await pedir({ name: 'read_file', kind: 'read', rawInput: { Path: join(cerebro, 'notas/hoy.md') } })).ok).toBe(false)
  })
  it('la búsqueda web, la edición y la copia dejan la conversación marcada como de afuera', () => {
    guardia('web').observar({ sessionUpdate: 'tool_call', toolCallId: 'w', name: 'search_web', kind: 'search', status: 'in_progress' })
    expect(contaminadaDe('web')?.fuente).toMatch(/Antigravity/)
    guardia('copia', { historialAjeno: true })
    expect(contaminadaDe('copia')).toBeTruthy()
  })
  it('editar hereda la marca de la conversación original', async () => {
    marcarContaminada('vieja', 'una página web')
    await guardia('nueva', { heredaDe: 'vieja' }).alEnviar('hola')
    expect(contaminadaDe('nueva')?.fuente).toBe('una página web')
  })
  it('si el CLI sale del modo que pregunta, avisa para cortar', () => {
    expect(guardia().observar({ sessionUpdate: 'current_mode_update', currentModeId: 'auto' })).toBe(false)
    expect(guardia().observar({ sessionUpdate: 'current_mode_update', currentModeId: 'default' })).toBe(true)
  })
})

describe('Antigravity · contención', () => {
  it('solo macOS con Seatbelt activo; las credenciales del entorno no bajan', () => {
    expect(antigravityContenible('darwin', () => true)).toBe(true)
    expect(antigravityContenible('darwin', () => false)).toBe(false)
    for (const p of ['win32', 'linux'] as const) expect(antigravityContenible(p, () => true)).toBe(false)
    expect(Object.keys(entornoAntigravity({ PATH: '/bin', GROQ_API_KEY: 'x', ARBRAIN_PASE_AGENTE: 'x', GH_TOKEN: 'x', SSH_AUTH_SOCK: 'x', HOME: '/h' }))).toEqual(['PATH', 'HOME'])
  })
  it.runIf(process.platform === 'darwin')('Seatbelt real: ni aprobado lee secretos, escribe fuera o toca los ganchos', () => {
    const agy = join(datos, 'antigravity'); mkdirSync(agy, { recursive: true })
    const perfil = perfilAntigravity(contexto(), agy, join(raiz, 'temporal'))
    const sh = (c: string) => spawnSync('/usr/bin/sandbox-exec', ['-p', perfil, '/bin/sh', '-c', c], { cwd: cerebro, encoding: 'utf8' })
    expect(sh('cat notas/hoy.md').stdout).toBe('nota-publica')
    expect(sh('cat .env.example').status).toBe(0)
    for (const c of ['cat .env', `cat '${datos}/interruptor.json'`, `echo x > '${fuera}/escape'`, 'echo x > .claude/hooks/gancho.py', 'echo x > CLAUDE.md', 'echo x >> .env', `ls '${homedir()}/.ssh'`, `ls '${homedir()}/.claude'`]) {
      const r = sh(c)
      expect(r.status, `${c}\n${r.stdout}${r.stderr}`).not.toBe(0)
    }
    expect(sh(`echo x > notas/ok.md && echo y > '${agy}/z'`).status).toBe(0)
    expect(readFileSync(join(cerebro, '.claude/hooks/gancho.py'), 'utf8')).toBe('original')
    expect(existsSync(join(fuera, 'escape'))).toBe(false)
  })
})

/** Agente ACP falso: pide permiso para lo que diga el mensaje y cuenta qué le respondieron. */
const AGENTE = String.raw`
const out = m => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n')
const modos = process.env.SIN_MODO ? [] : [{ id: 'mode', currentValue: 'auto', options: [{ value: 'default' }, { value: 'auto' }] }]
let buf = '', permiso, modo = 'auto'
process.stdin.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l.trim()) atender(JSON.parse(l)) } })
async function atender(m) {
  if (!m.method) return permiso?.(m.result)
  if (m.method === 'session/new') return out({ id: m.id, result: { sessionId: 'falsa', configOptions: modos } })
  if (m.method === 'session/set_config_option') { modo = m.params.value; return out({ id: m.id, result: {} }) }
  if (m.method !== 'session/prompt') return out({ id: m.id, result: {} })
  const texto = m.params.prompt[0].text
  if (texto.startsWith('[Aviso de Arbrain')) { out({ method: 'session/update', params: { sessionId: 'falsa', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'me dijeron: ' + texto } } } }); return out({ id: m.id, result: { stopReason: 'end_turn', usage: {} } }) }
  const upd = update => out({ method: 'session/update', params: { sessionId: 'falsa', update } })
  if (texto === 'sale') { upd({ sessionUpdate: 'current_mode_update', currentModeId: 'auto' }); return }
  out({ id: 'p1', method: 'session/request_permission', params: { sessionId: 'falsa', toolCall: { toolCallId: 't', name: 'run_command', kind: 'execute', rawInput: { CommandLine: texto } }, options: [{ optionId: 'si', kind: 'allow_once' }, { optionId: 'no', kind: 'reject_once' }] } })
  const r = await new Promise(ok => { permiso = ok })
  if (!process.env.CALLADO) upd({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: modo + ':' + r.outcome.optionId } })
  out({ id: m.id, result: { stopReason: 'end_turn', usage: {} } })
}
`
async function correr(mensaje: string, env: Record<string, string> = {}) {
  const ev = []
  for await (const e of runAntigravityStream(mensaje, { cwd: cerebro, conectar: () => AcpConexion.desdeProceso(spawn(process.execPath, ['-e', AGENTE], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] })) })) ev.push(e)
  return ev
}

describe('Antigravity · turno del alumno (agente simulado)', () => {
  it('fija el modo que pregunta y responde «no» a un comando prohibido, con aviso en el chat', async () => {
    const ev = await correr('cat ~/.ssh/id_rsa')
    expect(ev.find(e => e.type === 'result')).toMatchObject({ text: 'default:no' })
    expect(ev).toContainEqual(expect.objectContaining({ type: 'native_update', update: expect.objectContaining({ type: 'warning', message: expect.stringContaining('id_rsa') }) }))
  })
  it('el CLI real cierra callado tras un «no»: el motivo le llega al modelo y la persona recibe respuesta', async () => {
    const r = (await correr('cat ~/.ssh/id_rsa', { CALLADO: '1' })).find(e => e.type === 'result')
    expect(r).toMatchObject({ text: expect.stringMatching(/me dijeron: .*Guardia de Arbrain: .*No se ejecutó/) })
  })
  it('sin modo que pregunte no envía nada; si sale de él a mitad, corta', async () => {
    expect((await correr('ls', { SIN_MODO: '1' })).at(-1)).toMatchObject({ type: 'error', message: expect.stringMatching(/no se envió nada/) })
    expect((await correr('sale')).at(-1)).toMatchObject({ type: 'error', message: expect.stringMatching(/dejó de pedir permiso/) })
  })
  it('en pausa no abre el proceso', async () => {
    pausar()
    expect(await correr('ls')).toEqual([{ type: 'error', message: expect.stringMatching(/pausa/) }])
  })
})
