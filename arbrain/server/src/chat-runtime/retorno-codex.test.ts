/**
 * El encargo delegado desde Codex vuelve solo a su chat, de punta a punta (23 dic 2026).
 *
 * Nada del retorno está simulado: la herramienta real de la Cabina lanza un CLI falso como proceso desacoplado, el vigía
 * real lee su bitácora, el despertador real deja el turno en el journal y el supervisor real lo corre contra el App
 * Server simulado, por el cliente RPC de verdad. Solo se sustituyen el motor de OpenAI y lo que no es de este camino.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import Database from 'better-sqlite3'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const f = await vi.hoisted(async () => {
  const { tmpdir } = await import('node:os'), { join } = await import('node:path')
  process.env.CLAUDECLAW_STORE_DIR = join(tmpdir(), `arbrain-retorno-store-${process.pid}`)
  return { conectar: vi.fn(), log: vi.fn(), sesiones: new Map<string, string>() }
})
vi.mock('../logger.js', () => ({ logger: { info: f.log, warn: f.log, error: f.log, debug: f.log } }))
vi.mock('../ops-logger.js', () => ({ opsLogger: { log: vi.fn() } }))
vi.mock('../agent.js', () => ({ runAgentStream: vi.fn(), computeRewindCheckpoint: vi.fn(), computeTurnCheckpoint: vi.fn() }))
vi.mock('../memory.js', () => ({ saveConversationTurn: vi.fn() }))
vi.mock('../db.js', () => ({ getSession: (k: string) => f.sesiones.get(k), setSession: (k: string, s: string) => f.sesiones.set(k, s), saveQueryUsage: vi.fn() }))
vi.mock('../cabina/llegado.js', () => ({ loQueLlego: async () => [], bloqueApertura: () => '' }))
vi.mock('../dueno.js', async original => ({ ...(await original<object>()), instalacionOriginal: () => ({ perfil_id: 'persona-ficticia' }) }))
vi.mock('../cuentas-alternas.js', async original => ({ ...(await original<object>()), dirCodexAlterna: () => '/qa-yt', dirCodexPrincipal: () => null }))
vi.mock('../modelos/registro.js', async original => ({ ...(await original<object>()), rutasApi: () => [], rutaDeCuenta: () => null }))
vi.mock('./version-codex.js', () => ({ versionCodexParaSemilla: async () => ({ version: '0.177.3', fuente: 'simulador' }) }))
vi.mock('./codex-pool.js', () => ({ CodexRuntimePool: class { connection = f.conectar; validateSelection = async () => ({}) } }))

import { ChatJournal, type TurnIdentity } from './journal.js'
import { ChatSupervisor } from './supervisor.js'
import { Despertadores, dispararVencidos } from './despertadores.js'
import { AppServerSimulado } from './codex-simulador.js'
import { executeChatJob, type ChatJobInput } from './chat-job.js'
import { puertoMotor, revisarSubagentes } from '../cabina/aviso-subagentes.js'
import { leerRegistro, mutarRegistro, type Subagente } from '../cabina/cuerpo.js'
import { ADAPTADORES } from '../cabina/harness/index.js'
import { leerEstiloClaude } from '../cabina/harness/claude.js'
import { tmpPrincipal } from '../cabina/rutas-so.js'

const raiz = mkdtempSync(join(tmpdir(), 'retorno-codex-'))
const cwd = join(tmpPrincipal(), `arbrain-retorno-${process.pid}`)
const antes = { env: { ...process.env }, opencode: ADAPTADORES.opencode }
const id: TurnIdentity = { owner: 'persona-ficticia', account: 'yt', conversationId: 'sala-A', turnId: 'pedido' }
const clave = `${id.owner}:${id.conversationId}::${id.account}`
const input: ChatJobInput = { message: 'Encárgalo y sigue conmigo.', source: 'desktop', overrides: { model: null, effort: null, fast: false, ultracode: false },
  codexSelection: { model: 'gpt-sim', effort: 'medium', serviceTier: 'default' } }

/** Primera línea del encargo: «<qué hace> [<compuerta>]». Con compuerta, el CLI espera a que exista ese archivo. */
const CLI = `import { existsSync } from 'node:fs'
const a = process.argv.slice(2)
const reanuda = a[0] === '--resume'
const S = reanuda ? a[1] : 's-' + process.pid
console.log(JSON.stringify({ type: 'system', subtype: 'init', session_id: S }))
const [QUE, PUERTA] = (reanuda ? a[2] : a[0]).split('\\n')[0].split(' ')
const cerrar = () => {
  if (PUERTA && !existsSync(PUERTA)) return setTimeout(cerrar, 50)
  if (QUE === 'revienta') { process.stderr.write('sin memoria\\n'); process.exitCode = 3; return }
  const R = QUE === 'duda' ? 'Hay dos rutas. ¿Uso la corta?' : 'entrega de ' + QUE
  console.log(JSON.stringify({ type: 'result', subtype: 'success', session_id: S, result: R, usage: { input_tokens: 10, output_tokens: 5 } }))
}
cerrar()
`

let db: Database.Database, j: ChatJournal, d: Despertadores, sim: AppServerSimulado, w: ChatSupervisor
let entregas: Record<string, unknown>[], red: ReturnType<typeof vi.fn>, guion: (texto: string, llamar: (t: string, a: unknown) => Promise<boolean>) => Promise<string>
let n = 0

beforeAll(() => {
  mkdirSync(join(raiz, 'bin'), { recursive: true })
  const falso = join(raiz, 'bin', 'cli-retorno-falso.mjs')
  writeFileSync(falso, CLI)
  ADAPTADORES.opencode = { nombre: 'opencode', binario: 'node', modeloDefault: () => null, modeloOk: () => true, sesionPropia: false,
    lanzar: p => [falso, p.encargo], reanudar: p => [falso, '--resume', p.sesion, p.texto],leerEvento: l => leerEstiloClaude(l, u => Number(u.input_tokens) + Number(u.output_tokens)), interactivo: s => ['--resume', s] }
})
beforeEach(() => {
  Object.assign(process.env, { ARBRAIN_CONFIG_DIR: join(raiz, `config-${++n}`), ARBRAIN_MOTOR_SOCK: join(raiz, 'sin-motor.sock'),
    ARBRAIN_REPO: join(raiz, 'sin-repo'), CABINA_MAX_SUBAGENTES: '8', CABINA_TOPE_TOKENS_DIA: 'off', CABINA_DELEGAR_MODO: 'sin-pantalla', ARBRAIN_JUEZ: '0' })
  delete process.env.ARBRAIN_CABINA_SCOPE
  f.sesiones.clear(); f.log.mockClear()
  entregas = []
  // Ni una petición sale de aquí: lo de un subagente nunca llega solo a la campana ni al teléfono de la persona.
  red = vi.fn(async () => { throw new Error('sin red en las pruebas') })
  vi.stubGlobal('fetch', red)
  guion = async () => 'Listo.'
  sim = new AppServerSimulado({ responder: async (p, llamar) => guion((p.input as Array<{ text?: string }>)[0]?.text ?? '', llamar) })
  f.conectar.mockImplementation(async () => sim.cliente)
  abrir()
})
afterEach(() => { w.stop(); sim.cliente.close(); db.close(); vi.unstubAllGlobals(); expect(red).not.toHaveBeenCalled() })
afterAll(() => {
  ADAPTADORES.opencode = antes.opencode
  for (const k of Object.keys(process.env)) if (!(k in antes.env)) delete process.env[k]
  Object.assign(process.env, antes.env)
  for (const x of [raiz, cwd, join(tmpdir(), `arbrain-retorno-store-${process.pid}`)]) rmSync(x, { recursive: true, force: true })
})

/** El proceso del servidor: base, vigía, pulso y supervisor. Volver a llamarlo es un reinicio sobre la misma base. */
function abrir() {
  if (w) { w.stop(); if (db.open) db.close() }
  db = new Database(join(raiz, `qa-${n}.sqlite`))
  j = new ChatJournal(db); d = new Despertadores(db)
  w = new ChatSupervisor(j, { workerId: `prueba-${Math.random()}`, workerConfirmedDead: () => true, tickMs: 25,
    run: (t, emit, signal) => executeChatJob(j, t, emit, signal), deliver: async p => { entregas.push(p as Record<string, unknown>); return true } })
  w.start()
}
/** Una vuelta del servidor: lo que `server.ts` hace cada 10 s (vigía) y cada 2 s (pulso). */
async function vuelta() {
  const puerto = await puertoMotor((o, texto, ...resto: string[]) => { d.avisar(o, texto, 'subagente', ...resto as []) },
    { relevos: j.relevos, origenExiste: o => !!j.latest(o.owner, o.account, o.conversationId) })
  await revisarSubagentes(puerto)
  dispararVencidos(d, j, { info: f.log, warn: f.log })
  await w.pump()
}
async function hasta(cond: () => boolean, ms = 12_000) {
  const fin = Date.now() + ms
  while (!cond()) { if (Date.now() > fin) return false; await vuelta(); await new Promise(r => setTimeout(r, 40)) }
  return true
}
/** Vueltas de sobra: si algo fuera a repetirse, se repetiría aquí. */
async function reposo() { for (let i = 0; i < 6; i++) { await vuelta(); await new Promise(r => setTimeout(r, 30)) } }
const encargo = (nombre: string, que: string, extra: object = {}) => ({ nombre, harness: 'opencode', cwd: join(cwd, nombre), encargo: que, ...extra })
const pedir = (turnId: string, message = input.message) => w.accept({ ...id, turnId }, { ...input, message })
const respuestas = () => entregas.map(e => e.assistantMessage)
const despertares = () => entregas.filter(e => (e.origen as { tipo?: string } | undefined)?.tipo === 'despertador')
const peticiones = (m: string) => sim.enviados.filter(x => x.method === m)
const abrirPuerta = (ruta: string) => writeFileSync(ruta, '')
const contestar = (texto: string, llamar: Parameters<typeof guion>[1]) => llamar('cabina_retomar', { agenteId: Number(/agenteId (\d+)/.exec(texto)![1]), texto: 'corta' })
const registrado = async (nombre: string) => (await leerRegistro()).find(s => s.nombre === nombre) as Subagente
const bitacoraDe = (s: Subagente) => readFileSync(join(process.env.ARBRAIN_CONFIG_DIR!, 'subagentes', `${s.id}.jsonl`), 'utf8')

describe('un encargo delegado desde Codex vuelve a su chat', () => {
  it('sin pedir nada especial: una vez, en el mismo hilo, con su entrega y sin compactar', async () => {
    guion = async (texto, llamar) => {
      if (texto.includes('Subagente «ficha»')) return 'Revisé la ficha.'
      return await llamar('cabina_delegar', encargo('ficha', 'ficha')) ? 'Quedó encargada.' : 'No se pudo.'
    }
    pedir('pedido')
    await hasta(() => respuestas().includes('Revisé la ficha.'))
    await reposo()
    expect(respuestas()).toEqual(['Quedó encargada.', 'Revisé la ficha.'])
    expect(despertares()).toHaveLength(1)
    expect(String(entregas[1].userMessage)).toMatch(/un subagente que lanzaste desde esta conversación terminó[\s\S]*Subagente «ficha»[\s\S]*TERMINÓ[\s\S]*entrega de ficha/)
    expect(entregas[1]).toMatchObject({ ownerId: id.owner, account: id.account, chatSessionId: id.conversationId, terminalStatus: 'completed' })
    // el mismo hilo nativo, sin compactar
    const hilo = f.sesiones.get(clave)
    expect((peticiones('turn/start').map(x => (x.params as { threadId: string }).threadId))).toEqual([hilo, hilo])
    expect(peticiones('thread/compact/start')).toHaveLength(0)
    // otro arranque del servidor no lo repite
    abrir(); await reposo()
    expect(entregas).toHaveLength(2)
  }, 30_000)

  it('un encargo que revienta vuelve con su causa; uno que duda le pregunta a Levy, no a la persona', async () => {
    guion = async (texto, llamar) => {
      if (texto.includes('Aviso del motor')) return 'Enterado.'
      await llamar('cabina_delegar', encargo('render', 'revienta')); await llamar('cabina_delegar', encargo('ruta', 'duda'))
      return 'Van dos.'
    }
    pedir('pedido')
    const textos = () => despertares().map(e => String(e.userMessage)).join('\n')
    await hasta(() => textos().includes('«render»') && textos().includes('«ruta»'))
    await reposo()
    expect(textos()).toMatch(/Subagente «render»[^\n]*estado: FALLÓ · su último turno cerró con error: el CLI salió con código 3 sin respuesta/)
    expect(textos()).toMatch(/Subagente «ruta»[^\n]*estado: TERMINÓ[^\n]*con una pregunta/)
    expect(textos()).toMatch(/Dejó una pregunta para ti[^\n]*¿Uso la corta\?/)
    expect(textos().match(/Subagente «render»/g)).toHaveLength(1)
    expect(textos().match(/Subagente «ruta»/g)).toHaveLength(1)
    // la pregunta sigue abierta y nadie la contestó por él: su sesión no tuvo otro turno
    expect(await registrado('ruta')).toMatchObject({ turno: 1, pregunta: { texto: expect.stringContaining('¿Uso la corta?'), avisada: expect.any(Number) } })
  }, 30_000)

  it('Levy la contesta con retomar: el encargo sigue en su sesión, vuelve con el resultado y no queda pregunta pendiente', async () => {
    guion = async (texto, llamar) => {
      if (/pregunta para ti/i.test(texto)) return await contestar(texto, llamar) ? 'Le dije que la corta.' : 'No se pudo.'
      if (texto.includes('Aviso del motor')) return 'Quedó con la corta.'
      await llamar('cabina_delegar', encargo('ruta', 'duda', { avisar: true }))
      return 'Va.'
    }
    pedir('pedido')
    await hasta(() => respuestas().includes('Quedó con la corta.'))
    await reposo(); abrir(); await reposo()
    expect(respuestas()).toEqual(['Va.', 'Le dije que la corta.', 'Quedó con la corta.'])
    const s = await registrado('ruta')
    expect(s.turno).toBe(2)
    for (const k of ['pregunta', 'sinCoordinador', 'escalado']) expect(s).not.toHaveProperty(k)
  }, 30_000)

  it('en silencio, la pregunta que lo detiene llega a Levy; al contestarla, su cierre sigue sin volver', async () => {
    guion = async (texto, llamar) => {
      if (/pregunta para ti/i.test(texto)) return await contestar(texto, llamar) ? 'Le dije que la corta.' : 'No se pudo.'
      await llamar('cabina_delegar', encargo('ruta', 'duda', { avisar: false }))
      return 'Va callado.'
    }
    pedir('pedido')
    await hasta(() => respuestas().includes('Le dije que la corta.'))
    for (const fin = Date.now() + 8000; Date.now() < fin && !/entrega de corta/.test(bitacoraDe(await registrado('ruta')));) await vuelta()
    await reposo(); abrir(); await reposo()
    expect(bitacoraDe(await registrado('ruta'))).toContain('entrega de corta')
    expect(respuestas()).toEqual(['Va callado.', 'Le dije que la corta.'])
    expect(await registrado('ruta')).not.toHaveProperty('pregunta')
  }, 30_000)

  it('lo que Levy dejó sin contestar se le recuerda en su siguiente turno, sin otro aviso', async () => {
    const oidos: string[] = []
    guion = async (texto, llamar) => {
      oidos.push(texto)
      if (texto.includes('Aviso del motor')) return 'Luego la veo.'
      if (texto.includes('Otra cosa')) return 'Dime.'
      if (texto.includes('La corta')) return 'Va.'
      await llamar('cabina_delegar', encargo('ruta', 'duda'))
      return 'Encargado.'
    }
    pedir('pedido')
    await hasta(() => respuestas().includes('Luego la veo.'))
    pedir('otra', 'Otra cosa')
    await hasta(() => respuestas().includes('Dime.'))
    expect(oidos.at(-1)).not.toContain('SIN CONTESTAR') // la acaba de recibir
    await mutarRegistro(l => l.map(s => ({ ...s, pregunta: { ...s.pregunta!, desde: s.pregunta!.desde - 20 * 60_000 } })))
    await reposo()
    expect(despertares()).toHaveLength(1)
    pedir('respuesta', 'La corta')
    await hasta(() => respuestas().includes('Va.'))
    expect(oidos.at(-1)).toMatch(/^La corta[\s\S]*\[PREGUNTAS DE TUS SUBAGENTES SIN CONTESTAR[\s\S]*«ruta» \(agenteId \d+\), hace 20 min: «[^»]*¿Uso la corta\?»/)
    expect(entregas.at(-1)!.userMessage).toBe('La corta') // en el chat, solo lo que escribió la persona
  }, 30_000)

  it('si Levy no lo contesta donde se lo contaron, no se repite en la siguiente conversación: se queda ahí y ahí se le recuerda', async () => {
    const oidos: string[] = []
    guion = async texto => { oidos.push(texto); return `Oído ${oidos.length}.` }
    const { ejecutarCabina } = await import('../cabina/tools.js')
    await ejecutarCabina('delegar', encargo('suelto', 'duda'))
    for (const fin = Date.now() + 8000; Date.now() < fin && !(await registrado('suelto')).sinCoordinador;) await vuelta()
    // la conversación de un perfil de prueba ni la oye ni se la queda
    w.accept({ ...id, owner: 'perfil-qa', conversationId: 'sala-qa', turnId: 'qa' }, { ...input, message: 'Prueba' })
    await hasta(() => respuestas().length === 1)
    expect(oidos.splice(0)).toEqual(['Prueba'])
    entregas.length = 0
    pedir('saludo', 'Buenos días')
    await hasta(() => respuestas().length === 1)
    expect(oidos[0]).toContain('sin conversación que lo atienda')
    const suelto = await registrado('suelto')
    expect(suelto).toMatchObject({ turno: 1, pregunta: { avisada: expect.any(Number) }, avisarA: { owner: id.owner, account: id.account, conversationId: id.conversationId, hiloCodex: f.sesiones.get(clave) } })
    expect(suelto).not.toHaveProperty('sinCoordinador')
    // otra conversación nueva no la oye, y nadie recibe un aviso por ella
    w.accept({ ...id, conversationId: 'sala-B', turnId: 'otra' }, { ...input, message: 'Hola en otra' })
    await hasta(() => respuestas().length === 2)
    await reposo()
    expect(oidos[1]).toBe('Hola en otra')
    expect(entregas).toHaveLength(2)
    await mutarRegistro(l => l.map(s => ({ ...s, pregunta: { ...s.pregunta!, desde: s.pregunta!.desde - 20 * 60_000 } })))
    pedir('sigue', 'Sigamos')
    await hasta(() => respuestas().length === 3)
    expect(oidos[2]).toMatch(/^Sigamos[\s\S]*SIN CONTESTAR[\s\S]*«suelto»/)
  }, 30_000)

  it('un encargo que ninguna conversación atiende lo recibe Levy al estrenar una, y al retomarlo se queda con él', async () => {
    guion = async (texto, llamar) => {
      if (texto.includes('sin conversación que lo atienda')) return await contestar(texto, llamar) ? 'Le contesté a uno que andaba suelto.' : 'No se pudo.'
      if (texto.includes('Aviso del motor')) return 'Volvió conmigo.'
      return 'Hola.'
    }
    // lo lanzó algo sin conversación (una rutina, un guion): nadie a quién volver
    const { ejecutarCabina } = await import('../cabina/tools.js')
    expect((await ejecutarCabina('delegar', encargo('suelto', 'duda'))).error).toBeUndefined()
    for (const fin = Date.now() + 8000; Date.now() < fin && !(await registrado('suelto')).sinCoordinador;) await vuelta()
    await reposo()
    expect(await registrado('suelto')).toMatchObject({ sinCoordinador: 'No se sabe qué conversación de Levy lo lanzó', pregunta: { avisada: null } })
    expect(entregas).toEqual([])
    pedir('saludo', 'Buenos días')
    await hasta(() => respuestas().includes('Volvió conmigo.'))
    await reposo()
    expect(respuestas()).toEqual(['Le contesté a uno que andaba suelto.', 'Volvió conmigo.'])
    const s = await registrado('suelto')
    expect(s).toMatchObject({ turno: 2, avisarA: { owner: id.owner, account: id.account, conversationId: id.conversationId } })
    for (const k of ['pregunta', 'sinCoordinador']) expect(s).not.toHaveProperty(k)
  }, 30_000)

  it('el silencio es explícito y solo calla a ese: el de al lado vuelve', async () => {
    guion = async (texto, llamar) => {
      if (texto.includes('Aviso del motor')) return 'Enterado.'
      await llamar('cabina_delegar', encargo('callado', 'nota', { avisar: false })); await llamar('cabina_delegar', encargo('normal', 'nota'))
      return 'Van dos.'
    }
    pedir('pedido')
    await hasta(() => despertares().length > 0)
    await reposo(); abrir(); await reposo()
    expect(despertares()).toHaveLength(1)
    expect(String(despertares()[0].userMessage)).toContain('«normal»')
    expect(String(despertares()[0].userMessage)).not.toContain('«callado»')
    expect(d.listar(id, true).map(x => x.texto).join()).not.toContain('«callado»')
    expect((await registrado('callado')).avisarA).toMatchObject({ conversationId: id.conversationId, sinAviso: true })
    expect((await registrado('normal')).avisarA).not.toHaveProperty('sinAviso')
  }, 30_000)

  it('varios cierres mientras Levy conversa: esperan, viajan juntos en un turno y un reinicio no los repite', async () => {
    const puerta = join(raiz, `puerta-${n}`)
    let soltar!: () => void
    const charla = new Promise<void>(ok => { soltar = ok })
    guion = async (texto, llamar) => {
      if (texto.includes('Aviso del motor')) return 'Revisé los tres.'
      if (texto.includes('Otro tema')) { await charla; return 'Hablemos de eso.' }
      for (const x of ['uno', 'dos', 'tres']) await llamar('cabina_delegar', encargo(x, `${x} ${puerta}`))
      return 'Van tres.'
    }
    pedir('pedido')
    await hasta(() => respuestas().includes('Van tres.'))
    pedir('charla', 'Otro tema mientras trabajan')
    await hasta(() => j.get({ ...id, turnId: 'charla' })?.status === 'running')
    abrirPuerta(puerta)
    await hasta(() => d.listar(id).length === 3)
    // Levy sigue con la persona: los tres esperan sin colarse en la fila, también si el servidor se reinicia
    await reposo()
    expect(j.queued()).toEqual([])
    expect(respuestas()).toEqual(['Van tres.'])
    soltar()
    await hasta(() => respuestas().includes('Revisé los tres.'))
    await reposo(); abrir(); await reposo()
    expect(respuestas()).toEqual(['Van tres.', 'Hablemos de eso.', 'Revisé los tres.'])
    const [aviso] = despertares()
    expect(String(aviso.userMessage)).toMatch(/3 subagentes que lanzaste desde esta conversación cerraron su turno/)
    for (const x of ['uno', 'dos', 'tres']) expect(String(aviso.userMessage).match(new RegExp(`Subagente «${x}»`, 'g'))).toHaveLength(1)
    expect((aviso.origen as { etiqueta: string }).etiqueta).toMatch(/^3 subagentes: /)
  }, 30_000)

  it('si la persona compactó mientras tanto, vuelve al mismo hilo, no compacta otra vez y le deja su semilla al siguiente mensaje', async () => {
    const puerta = join(raiz, `puerta-${n}`)
    guion = async (texto, llamar) => {
      if (texto.includes('Aviso del motor')) return 'Revisé la nota.'
      if (texto.includes('¿Qué sigue?')) return 'Publicarla.'
      await llamar('cabina_delegar', encargo('nota', `nota ${puerta}`))
      return 'Encargado.'
    }
    pedir('pedido')
    await hasta(() => respuestas().includes('Encargado.'))
    pedir('compacta', '/compact')
    await hasta(() => j.get({ ...id, turnId: 'compacta' })?.status === 'completed')
    abrirPuerta(puerta)
    await hasta(() => respuestas().includes('Revisé la nota.'))
    pedir('sigue', '¿Qué sigue?')
    await hasta(() => respuestas().includes('Publicarla.'))
    await reposo()
    expect(despertares()).toHaveLength(1)
    expect(peticiones('thread/compact/start')).toHaveLength(1)
    const [, vuelta, siguiente] = peticiones('turn/start').map(x => x.params as { threadId: string; additionalContext?: object })
    expect(new Set(peticiones('turn/start').map(x => (x.params as { threadId: string }).threadId)).size).toBe(1)
    expect(JSON.stringify(vuelta)).not.toContain('semilla verificable')
    expect(JSON.stringify(siguiente)).toContain('semilla verificable')
  }, 30_000)

  it('una conversación que nace de un mensaje de Levy desde otra tiene las mismas herramientas, y sus encargos vuelven', async () => {
    guion = async (texto, llamar) => {
      if (texto.includes('Aviso del motor')) return 'Lo revisé aquí.'
      await llamar('cabina_delegar', encargo('nota', 'nota'))
      return 'Encargado.'
    }
    // un hilo conserva de por vida las herramientas con las que nace: `thread/resume` no acepta otras
    w.accept(id, { ...input, despertador: { id: 'c-1', texto: 'Sigue esto aquí', programadoPara: 1, disparo: 1, tipo: 'conversacion', desde: { id: 'sala-Z', titulo: 'Otra sala' } } })
    await hasta(() => respuestas().includes('Lo revisé aquí.'))
    const herramientas = (peticiones('thread/start')[0].params as { dynamicTools: Array<{ name: string; inputSchema: { properties: Record<string, unknown> } }> }).dynamicTools
    expect(herramientas.map(h => h.name)).toContain('cabina_compactar_y_retomar')
    expect(herramientas.find(h => h.name === 'cabina_delegar')!.inputSchema.properties.avisar).toMatchObject({ type: 'boolean', description: expect.stringMatching(/^false = silencio/) })
    expect(peticiones('thread/start')).toHaveLength(1)
    expect(despertares().map(e => String(e.userMessage)).filter(t => t.includes('«nota»'))).toHaveLength(1)
  }, 30_000)

  it('lo que Levy delega al despertar también vuelve, y su mensaje siempre va primero', async () => {
    const puerta = join(raiz, `puerta-${n}`)
    guion = async (texto, llamar) => {
      if (texto.includes('Subagente «revisión»')) return 'Cerrado el ciclo.'
      if (texto.includes('Subagente «borrador»')) return await llamar('cabina_delegar', encargo('revisión', `revisar ${puerta}`)) ? 'Mandé a revisar el borrador.' : 'No se pudo.'
      if (texto.includes('Interrumpo')) return 'Dime.'
      await llamar('cabina_delegar', encargo('borrador', 'borrador'))
      return 'Empieza el borrador.'
    }
    pedir('pedido')
    await hasta(() => respuestas().includes('Mandé a revisar el borrador.'))
    expect((await registrado('revisión')).avisarA).toMatchObject({ owner: id.owner, account: id.account, conversationId: id.conversationId, hiloCodex: f.sesiones.get(clave) })
    abrirPuerta(puerta)
    pedir('interrumpo', 'Interrumpo un segundo')
    await hasta(() => respuestas().includes('Cerrado el ciclo.'))
    await reposo()
    expect(respuestas()).toEqual(['Empieza el borrador.', 'Mandé a revisar el borrador.', 'Dime.', 'Cerrado el ciclo.'])
  }, 30_000)
})
