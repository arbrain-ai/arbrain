/**
 * Indicaciones al turno vivo de Codex (22 dic 2026). Cadena completa: ChatInjections → ChatSupervisor → executeChatJob →
 * runCodexStream → CodexRpcClient de verdad, contra un App Server falso que se porta como el real medido ese día.
 * El último bloque repite lo esencial con el binario instalado, un CODEX_HOME temporal y un modelo falso local (sin
 * cuenta, sin red, sin sesiones de nadie): ARBRAIN_CODEX_REAL=1 npx vitest run src/chat-runtime/codex-indicaciones.test.ts
 */
import Database from 'better-sqlite3'
import { createServer, type Server } from 'node:http'
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const f = vi.hoisted(() => ({ conectar: vi.fn(), sesiones: new Map<string, string>() }))
vi.mock('../logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }))
vi.mock('../agent.js', () => ({ runAgentStream: vi.fn(), computeRewindCheckpoint: vi.fn() }))
vi.mock('../memory.js', () => ({ saveConversationTurn: vi.fn() }))
vi.mock('../db.js', () => ({ getSession: (k: string) => f.sesiones.get(k), setSession: (k: string, s: string) => f.sesiones.set(k, s), saveQueryUsage: vi.fn() }))
vi.mock('../cabina/cuerpo.js', () => ({ leerRegistro: async () => [], delegar: vi.fn(), retomar: vi.fn(), cerrar: vi.fn(), harnessPermitidos: async () => ['codex'], tachar: (s: string) => s, agenteDeResultado: () => null }))
vi.mock('../cabina/tools.js', () => ({ ejecutarCabina: vi.fn(), cabinaDynamicTools: () => [] }))
vi.mock('../cabina/llegado.js', () => ({ loQueLlego: async () => [], bloqueApertura: () => '' }))
vi.mock('../cabina/modo-directo.js', () => ({ avisoDirecto: () => '' }))
vi.mock('../cabina/internos.js', () => ({ observarEvento: vi.fn() }))
vi.mock('../ops-logger.js', () => ({ opsLogger: { log: vi.fn() } }))
vi.mock('../cuentas-alternas.js', () => ({ dirCodexAlterna: () => null, dirCodexPrincipal: () => null }))
vi.mock('../modelos/registro.js', () => ({ rutasApi: () => [], rutaDeCuenta: () => null }))
vi.mock('./version-codex.js', () => ({ versionCodexParaSemilla: async () => ({ version: '0.177.3', fuente: 'simulador' }) }))
vi.mock('./codex-pool.js', () => ({ CodexRuntimePool: class { connection = f.conectar; validateSelection = async () => ({}) } }))

import { executeChatJob, type ChatJobInput } from './chat-job.js'
import { CanalIndicaciones } from './codex-indicaciones.js'
import { CodexRpcClient, RpcConnectionError, RpcError, spawnCodexRpc } from './codex-rpc.js'
import { ChatInjections } from './inyecciones.js'
import { canalEnMotor, inyectarEnMotor, sinLeerEnMotor } from './inyeccion-motor.js'
import { ChatJournal, type TurnIdentity } from './journal.js'
import { ChatSupervisor } from './supervisor.js'

type Rpc = { id?: number; method?: string; params: Record<string, any> }
/** App Server falso con lo medido: «ok» solo encola; la lee en la siguiente frontera; un interrupt tira la cola; no
 *  deduplica; expectedTurnId ajeno o turno cerrado = -32600. */
class Motor {
  readonly recibidos: Rpc[] = []
  steer: 'acepta' | 'interno' | 'cae' | 'cierra-antes' = 'acepta'
  sinClientId = false
  /** Lo que el modelo tiene en su historia: aquí se ve un duplicado o una pérdida. */
  readonly historia: string[] = []
  activo: string | null = null
  private cola: Array<{ id: string | null; texto: string }> = []
  private entrada = new PassThrough(); private salida = new PassThrough()
  private cerrar: ((e: Error) => void) | null = null
  private n = 0
  readonly cliente: CodexRpcClient
  constructor() {
    this.entrada.on('data', (b: Buffer) => { for (const l of b.toString().split('\n')) if (l.trim()) this.recibir(JSON.parse(l)) })
    this.cliente = new CodexRpcClient({ input: this.entrada, output: this.salida, onClose: g => { this.cerrar = g; return () => {} }, close: () => {} })
  }
  steers() { return this.recibidos.filter(r => r.method === 'turn/steer') }
  private escribir(m: unknown) { this.salida.write(JSON.stringify(m) + '\n') }
  private avisar(method: string, extra: Record<string, unknown>) { this.escribir({ method, params: { threadId: 'hilo', turnId: this.activo, ...extra } }) }
  private usuario(texto: string, clientId: string | null) {
    this.historia.push(texto)
    const item = { type: 'userMessage', id: `u${++this.n}`, ...(this.sinClientId ? {} : { clientId }), content: [{ type: 'text', text: texto }] }
    this.avisar('item/started', { item }); this.avisar('item/completed', { item })
  }
  /** Frontera: la siguiente llamada al modelo se lleva lo encolado. */
  frontera() { for (const m of this.cola.splice(0)) this.usuario(m.texto, m.id) }
  decir(texto: string) { this.avisar('item/completed', { item: { type: 'agentMessage', id: `a${++this.n}`, text: texto } }) }
  terminar(status = 'completed') {
    const id = this.activo; if (!id) return
    this.avisar('turn/completed', { turn: { id, status, items: [] } }); this.activo = null; this.cola = []
  }
  private recibir(m: Rpc) {
    this.recibidos.push(m)
    const ok = (result: unknown) => this.escribir({ id: m.id, result }), mal = (code: number, message: string) => this.escribir({ id: m.id, error: { code, message } })
    switch (m.method) {
      case 'thread/start': case 'thread/resume': return ok({ thread: { id: 'hilo', status: { type: 'idle' } }, model: 'gpt-sim' })
      case 'turn/start': {
        this.activo = `nativo-${++this.n}`
        ok({ turn: { id: this.activo, status: 'inProgress', items: [] } })
        this.usuario(m.params.input[0].text, null); return
      }
      case 'turn/steer':
        if (this.steer === 'cae') { this.cerrar?.(new RpcConnectionError('proceso caído')); return }
        if (this.steer === 'interno') return mal(-32603, 'internal error')
        if (this.steer === 'cierra-antes') { this.steer = 'acepta'; this.terminar() } // el cierre y la petición se cruzan
        if (!this.activo) return mal(-32600, 'no active turn to steer')
        if (m.params.expectedTurnId !== this.activo) return mal(-32600, 'expected active turn id')
        this.cola.push({ id: m.params.clientUserMessageId ?? null, texto: m.params.input[0].text })
        return ok({ turnId: this.activo })
      case 'turn/interrupt': ok({}); this.terminar('interrupted'); return
      default: if (m.id !== undefined) ok({})
    }
  }
}

const id = (turnId: string, account = 'codex'): TurnIdentity => ({ owner: 'persona-ficticia', account, conversationId: 'sala', turnId })
const entrada = (message: string, extra: object = {}) => ({ message, source: 'desktop', overrides: { model: null, effort: null, fast: false, ultracode: false },
  codexSelection: { model: 'gpt-sim', effort: null, serviceTier: 'default' }, ...extra }) as unknown as ChatJobInput

let db: Database.Database, journal: ChatJournal, inj: ChatInjections, w: ChatSupervisor, entregas: any[]
function montar() {
  db = new Database(':memory:'); journal = new ChatJournal(db); inj = new ChatInjections(db, journal); entregas = []; f.sesiones.clear()
  w = new ChatSupervisor(journal, { workerId: 'w', workerConfirmedDead: () => false, deliver: async p => { entregas.push(p); return true },
    run: (t, emit, signal) => executeChatJob(journal, t, emit, signal), injections: inj, inject: inyectarEnMotor, canal: canalEnMotor, unreadInjections: sinLeerEnMotor, tickMs: 10 })
  w.start()
}
const eventos = (t: string) => journal.events(id(t), 0, 500).map(e => e.event as any)
const estado = (t: string) => journal.get(id(t))?.status
const mandar = (t: string, texto: string, extra = {}) => { const r = inj.tryInject(id(t), entrada(texto, extra)); void w.pump(); return r }
const pausa = (ms = 60) => new Promise(r => setTimeout(r, ms))

describe('Codex: indicación al turno vivo', () => {
  let m: Motor
  const arrancar = async () => {
    w.accept(id('t'), entrada('trabaja'))
    await vi.waitFor(() => expect(journal.get(id('t'))?.nativeTurnId).toBeTruthy())
  }
  beforeEach(() => { m = new Motor(); f.conectar.mockImplementation(async () => m.cliente); montar() })
  afterEach(() => { w.stop(); m.cliente.close(); db.close() })

  it('va con el turno nativo exacto, se marca leída solo con su ítem y queda en su lugar del texto', async () => {
    await arrancar(); m.decir('antes')
    mandar('i1', 'cambia el color')
    await vi.waitFor(() => expect(m.steers()).toHaveLength(1))
    expect(m.steers()[0].params).toEqual({ threadId: 'hilo', expectedTurnId: m.activo, clientUserMessageId: 'i1', input: [{ type: 'text', text: 'cambia el color' }] })
    await pausa() // ya contestó «ok» y pasaron varios pulsos: sigue sin leerse y no se reescribe
    expect(inj.get('i1')).toMatchObject({ status: 'pending', despachadaEn: expect.any(Number) })
    expect(eventos('t').some(e => e.type === 'user_injected')).toBe(false)
    expect(m.steers()).toHaveLength(1)
    m.frontera(); m.decir('después')
    await vi.waitFor(() => expect(inj.get('i1')?.status).toBe('sent'))
    m.terminar()
    await vi.waitFor(() => expect(entregas).toHaveLength(1))
    expect(estado('t')).toBe('completed')
    expect(entregas[0].injectedMessages).toEqual([expect.objectContaining({ turnId: 'i1', message: 'cambia el color', trasTexto: 'antes'.length, ancla: 'antes' })])
    expect(journal.get(id('i1'))).toBeNull()
    expect(m.historia).toEqual(['trabaja', 'cambia el color'])
  })

  it('varias entran en orden y una sola vez cada una', async () => {
    await arrancar(); mandar('i1', 'uno'); mandar('i2', 'dos'); mandar('i1', 'uno')
    await vi.waitFor(() => expect(m.steers()).toHaveLength(2))
    m.frontera(); m.terminar()
    await vi.waitFor(() => expect(estado('t')).toBe('completed'))
    expect(m.historia).toEqual(['trabaja', 'uno', 'dos'])
  })

  it('carrera: el turno acaba de cerrar, el motor la rechaza y sale UNA vez como su propio turno', async () => {
    m.steer = 'cierra-antes'; await arrancar(); mandar('i1', 'tarde')
    await vi.waitFor(() => expect(estado('t')).toBe('completed'))
    expect(m.steers()).toHaveLength(1)
    await vi.waitFor(() => expect(m.historia).toEqual(['trabaja', 'tarde']))
    m.terminar()
    await vi.waitFor(() => expect(estado('i1')).toBe('completed'))
    expect(m.historia).toEqual(['trabaja', 'tarde'])
  })

  it('rechazo con el turno vivo: sigue pendiente, no insiste, no se adelanta la de atrás; ambas salen en orden', async () => {
    await arrancar(); const real = m.activo; m.activo = 'otro-turno'
    mandar('i1', 'uno'); mandar('i2', 'dos'); await pausa()
    expect(m.steers()).toHaveLength(1)
    expect(inj.pending(id('t')).map(i => [i.id, i.despachadaEn])).toEqual([['i1', null], ['i2', null]])
    m.activo = real; m.terminar()
    await vi.waitFor(() => expect(m.historia).toEqual(['trabaja', 'uno'])); m.terminar()
    await vi.waitFor(() => expect(m.historia).toEqual(['trabaja', 'uno', 'dos'])); m.terminar()
    await vi.waitFor(() => expect(estado('i2')).toBe('completed'))
  })

  it('Stop con la indicación aceptada pero sin leer: vuelve a la persona, no se reenvía', async () => {
    await arrancar(); mandar('i1', 'y esto')
    await vi.waitFor(() => expect(m.steers()).toHaveLength(1)); await pausa(20)
    w.interrupt(id('t'))
    await vi.waitFor(() => expect(estado('t')).toBe('interrupted')); await pausa()
    expect(eventos('t').find(e => e.type === 'injections_settled')).toMatchObject({ leidas: [], sinLeer: [{ injectionId: 'i1', message: 'y esto', status: 'unread' }] })
    expect(journal.get(id('i1'))).toBeNull(); expect(m.historia).toEqual(['trabaja'])
  })

  it('sin la app abierta: la dudosa viaja con el resultado marcada sin confirmar, aparte de la leída, y nunca al motor', async () => {
    await arrancar(); mandar('i1', 'leída')
    await vi.waitFor(() => expect(m.steers()).toHaveLength(1)); m.frontera()
    await vi.waitFor(() => expect(inj.get('i1')?.status).toBe('sent'))
    m.steer = 'interno'; mandar('i2', 'dudosa'); await vi.waitFor(() => expect(m.steers()).toHaveLength(2)); await pausa(20)
    m.terminar(); await vi.waitFor(() => expect(entregas).toHaveLength(1)); await pausa()
    expect(entregas[0].injectedMessages).toEqual([expect.objectContaining({ turnId: 'i1', message: 'leída' }), { turnId: 'i2', textoSinConfirmar: 'dudosa', sentAt: expect.any(Number) }])
    expect(m.historia).toEqual(['trabaja', 'leída']); expect(m.steers()).toHaveLength(2); expect(journal.get(id('i2'))).toBeNull()
  })

  it('lo rechazado sale como turno propio y no se guarda además como dudoso', async () => {
    m.steer = 'cierra-antes'; await arrancar(); mandar('i1', 'tarde')
    await vi.waitFor(() => expect(entregas).toHaveLength(1)); expect(entregas[0]).not.toHaveProperty('injectedMessages')
    await vi.waitFor(() => expect(m.historia).toEqual(['trabaja', 'tarde'])); m.terminar()
    await vi.waitFor(() => expect(entregas).toHaveLength(2)); expect(entregas[1]).not.toHaveProperty('injectedMessages')
  })

  it('el proceso murió sin nadie mirando: el cierre de recuperación también entrega la dudosa', async () => {
    w.stop(); journal.accept(id('h'), entrada('x')); journal.claim(id('h'), 'muerto'); journal.transition(id('h'), 'running')
    inj.tryInject(id('i1'), entrada('escrita')); inj.despachar('i1', 'muerto')
    const otro = new ChatSupervisor(journal, { workerId: 'nuevo', workerConfirmedDead: x => x === 'muerto', run: vi.fn(), canClaim: () => false, injections: inj, tickMs: 10, deliver: async p => { entregas.push(p); return true } })
    otro.start(); await vi.waitFor(() => expect(entregas).toHaveLength(1)); otro.stop()
    expect(entregas[0].injectedMessages).toEqual([{ turnId: 'i1', textoSinConfirmar: 'escrita', sentAt: expect.any(Number) }])
    expect(journal.get(id('i1'))).toBeNull()
  })

  it('Stop después de leída: queda como leída, no vuelve a la fila', async () => {
    await arrancar(); mandar('i1', 'y esto')
    await vi.waitFor(() => expect(m.steers()).toHaveLength(1)); m.frontera()
    await vi.waitFor(() => expect(inj.get('i1')?.status).toBe('sent'))
    w.interrupt(id('t'))
    await vi.waitFor(() => expect(estado('t')).toBe('interrupted'))
    expect(eventos('t').find(e => e.type === 'injections_settled')).toMatchObject({ leidas: ['i1'], sinLeer: [] })
  })

  it('respuesta ambigua (error interno) y el turno termina bien: queda a la vista sin reenviarse', async () => {
    m.steer = 'interno'; await arrancar(); mandar('i1', 'dudosa')
    await vi.waitFor(() => expect(m.steers()).toHaveLength(1)); await pausa()
    expect(inj.retirar(id('i1'))).toEqual({ retirada: false, estado: 'pending' })
    m.terminar()
    await vi.waitFor(() => expect(estado('t')).toBe('completed')); await pausa()
    expect(inj.get('i1')?.status).toBe('unread'); expect(journal.get(id('i1'))).toBeNull()
    expect(eventos('t').find(e => e.type === 'injections_settled')).toMatchObject({ sinLeer: [{ injectionId: 'i1' }] })
    expect(m.steers()).toHaveLength(1)
  })

  it('el motor se cae al recibirla: turno incierto, la indicación se devuelve y no se reenvía', async () => {
    m.steer = 'cae'; await arrancar(); mandar('i1', 'dudosa')
    await vi.waitFor(() => expect(estado('t')).toBe('uncertain')); await pausa()
    expect(inj.get('i1')?.status).toBe('unread'); expect(journal.get(id('i1'))).toBeNull()
    const tipos = eventos('t').map(e => e.type)
    expect(tipos.indexOf('injections_settled')).toBeGreaterThan(-1)
    expect(tipos.indexOf('injections_settled')).toBeLessThan(tipos.indexOf('execution_uncertain'))
  })

  it('comando, foto o motor que no identifica mensajes: no se envía a medio turno y espera su turno', async () => {
    m.sinClientId = true; await arrancar(); mandar('i1', 'hola'); await pausa()
    expect(m.steers()).toHaveLength(0); expect(inj.get('i1')).toMatchObject({ status: 'pending', despachadaEn: null })
    m.sinClientId = false; m.terminar()
    await vi.waitFor(() => expect(estado('i1')).toBe('running'))
    await vi.waitFor(() => expect(journal.get(id('i1'))?.nativeTurnId).toBeTruthy())
    mandar('c', '/compact'); mandar('f', 'mira', { imageUrl: 'https://x/y.png' }); mandar('d', 'detrás'); await pausa()
    expect(m.steers()).toHaveLength(0); expect(inj.pending(id('i1'))).toHaveLength(3)
  })

  it('editar nunca se convierte en indicación', async () => {
    await arrancar()
    expect(mandar('e', 'versión nueva', { editOriginalText: 'trabaja' })).toBeNull()
    await pausa(); expect(m.steers()).toHaveLength(0); expect(inj.get('e')).toBeNull()
  })

  it('el proceso dueño muere con una escrita: al recoger el turno queda sin leer, no se reencola', () => {
    journal.accept(id('h'), entrada('x')); journal.claim(id('h'), 'muerto'); journal.transition(id('h'), 'running')
    inj.tryInject(id('i1'), entrada('escrita')); expect(inj.despachar('i1', 'muerto')).toBe(true); expect(inj.despachar('i1', 'w')).toBe(false)
    journal.complete(id('h'), {}, {}, 'failed')
    expect(inj.release(id('h'))).toEqual([]); expect(inj.get('i1')?.status).toBe('unread')
  })
})

describe('otros motores', () => {
  it('Antigravity no tiene canal: espera en la fila; Claude sigue por su camino síncrono', () => {
    const t = { ...id('t', 'antigravity'), nativeThreadId: 'hilo', nativeTurnId: 'n' } as any
    expect(canalEnMotor(t)).toBeUndefined(); expect(canalEnMotor({ ...t, account: 'default' })).toBeUndefined()
    expect(inyectarEnMotor(t, { id: 'i', input: { message: 'x' } } as any)).toBe(false)
    expect(canalEnMotor({ ...t, account: 'codex' })).toBeNull()
  })
  it('una base anterior gana la columna sin perder filas y abrirla dos veces no falla', () => {
    const vieja = new Database(':memory:'), j = new ChatJournal(vieja)
    new ChatInjections(vieja, j); vieja.exec('ALTER TABLE chat_runtime_injections DROP COLUMN despachada_en')
    j.accept(id('t'), entrada('x')); j.claim(id('t'), 'w'); j.transition(id('t'), 'running')
    vieja.prepare(`INSERT INTO chat_runtime_injections (injection_id,target_turn_id,owner,account,conversation_id,input_json,status,created_at) VALUES ('i','t','persona-ficticia','codex','sala','{"message":"m"}','pending',1)`).run()
    new ChatInjections(vieja, j)
    expect(new ChatInjections(vieja, j).get('i')).toMatchObject({ status: 'pending', despachadaEn: null }); vieja.close()
  })
})

describe('canal: timeout y respuestas tardías', () => {
  const item = (clientId: string | null) => ({ type: 'item' as const, item: { id: 'u', kind: 'userMessage', status: 'completed' as const, text: '', data: { clientId } } })
  const canal = (request: () => Promise<unknown>, signal?: AbortSignal) => { const c = new CanalIndicaciones({ client: { request, closed: false }, threadId: 'h', turnId: 'n', signal }); c.observar(item(null)); return c }
  const avisos = () => ({ confirmada: vi.fn(), rechazada: vi.fn() })

  it('timeout: no avisa rechazo ni reescribe, bloquea las de atrás, y su ítem tardío la confirma', async () => {
    const request = vi.fn().mockRejectedValue(new RpcConnectionError('timed out')), c = canal(request), a = avisos(), b = avisos()
    c.enviar('a', 'x', a); await pausa(5)
    expect(a.rechazada).not.toHaveBeenCalled(); expect(c.disponible).toBe(false)
    c.enviar('a', 'x', a); c.enviar('b', 'y', b)
    expect(request).toHaveBeenCalledTimes(1); expect(b.rechazada).toHaveBeenCalledTimes(1); expect(a.rechazada).not.toHaveBeenCalled()
    c.observar(item('a')); c.observar(item('a')); expect(a.confirmada).toHaveBeenCalledTimes(1)
  })
  it('cerrar espera la respuesta en camino: un rechazo llega antes de decidir qué hacer con ella', async () => {
    let falla!: (e: Error) => void; const c = canal(() => new Promise((_, r) => { falla = r })), a = avisos()
    c.enviar('a', 'x', a); await pausa(5); const fin = c.cerrar(); falla(new RpcError('no active turn to steer', -32600)); await fin
    expect(a.rechazada).toHaveBeenCalledTimes(1)
  })
  it('con Stop ya pedido no escribe nada', () => {
    const ac = new AbortController(), request = vi.fn(), c = canal(request, ac.signal), a = avisos(); ac.abort()
    c.enviar('a', 'x', a); expect(request).not.toHaveBeenCalled(); expect(a.rechazada).toHaveBeenCalledTimes(1)
  })
})

describe.skipIf(process.env.ARBRAIN_CODEX_REAL !== '1')('binario real, modelo falso local', () => {
  let dir: string, modelo: Server, cliente: CodexRpcClient
  const pedidos: string[][] = []
  beforeEach(async () => {
    pedidos.length = 0
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'indicaciones-'))); mkdirSync(join(dir, 'home')); mkdirSync(join(dir, 'cwd'))
    modelo = createServer((q, r) => {
      let b = ''; q.on('data', c => { b += c }); q.on('end', async () => {
        if (!q.url?.includes('/responses')) { r.end('{"models":[]}'); return }
        const p = JSON.parse(b), k = `${pedidos.length + 1}`
        pedidos.push(p.input.filter((i: any) => i.role === 'user').map((i: any) => i.content[0].text))
        r.writeHead(200, { 'content-type': 'text/event-stream' })
        const s = (type: string, d: object) => r.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`)
        const fin = () => { s('response.completed', { response: { id: `r${k}`, usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } }); r.end() }
        s('response.created', { response: { id: `r${k}` } })
        if (pedidos.length === 1) { s('response.output_item.done', { output_index: 0, item: { type: 'function_call', id: 'f', call_id: 'c', name: 'exec_command', arguments: JSON.stringify({ cmd: 'sleep 2', yield_time_ms: 10_000 }) } }); fin(); return }
        s('response.output_item.done', { output_index: 0, item: { type: 'message', role: 'assistant', id: `m${k}`, content: [{ type: 'output_text', text: `respuesta ${k}` }] } }); fin()
      })
    })
    await new Promise<void>(res => modelo.listen(0, '127.0.0.1', res))
    writeFileSync(join(dir, 'home/config.toml'), `model="gpt-5.5"\nmodel_provider="openai-falso"\n[model_providers.openai-falso]\nname="falso"\nbase_url="http://127.0.0.1:${(modelo.address() as any).port}/v1"\nwire_api="responses"\nrequest_max_retries=0\nstream_max_retries=0\n`)
    const crudo = spawnCodexRpc({ bin: process.env.CODEX_BIN ?? join(homedir(), '.local/bin/codex'), cwd: join(dir, 'cwd'), home: join(dir, 'home'), env: { PATH: process.env.PATH, HOME: join(dir, 'home') } })
    cliente = crudo
    // El código pide el proveedor de la cuenta; aquí se fuerza el falso para que nada pueda salir de esta máquina.
    const pedir = crudo.request.bind(crudo)
    crudo.request = ((metodo: string, p: any, t?: number) => pedir(metodo, metodo.startsWith('thread/') && p.modelProvider ? { ...p, cwd: join(dir, 'cwd'), modelProvider: 'openai-falso', sandbox: 'read-only', config: {} } : p, t)) as typeof crudo.request
    f.conectar.mockImplementation(async () => crudo); montar()
  })
  afterEach(async () => { w.stop(); cliente.close(); modelo.closeAllConnections(); modelo.close(); db.close(); await pausa(300); rmSync(dir, { recursive: true, force: true }) })
  const real = (t: string) => entrada(t, { codexSelection: { model: 'gpt-5.5', effort: null, serviceTier: 'default' } })
  const conHerramienta = async () => {
    w.accept(id('t'), real('trabaja'))
    await vi.waitFor(() => expect(eventos('t').some(e => e.type === 'tool_start')).toBe(true), 15_000)
    inj.tryInject(id('i1'), real('cambia el color')); void w.pump()
    await vi.waitFor(() => expect(inj.get('i1')?.despachadaEn).toBeTruthy()); await pausa(200)
    expect(inj.get('i1')?.status).toBe('pending')
  }
  it('durante una herramienta: espera, el modelo la recibe una vez y ahí se marca leída', async () => {
    await conHerramienta()
    await vi.waitFor(() => expect(estado('t')).toBe('completed'), 15_000)
    expect(inj.get('i1')?.status).toBe('sent')
    expect(pedidos).toHaveLength(2)
    expect(pedidos[1].filter(t => t.includes('cambia el color'))).toHaveLength(1)
  }, 30_000)
  it('Stop durante la herramienta: el motor la descarta y vuelve sin leer', async () => {
    await conHerramienta(); w.interrupt(id('t'))
    await vi.waitFor(() => expect(estado('t')).toBe('interrupted'), 15_000); await pausa(300)
    expect(inj.get('i1')?.status).toBe('unread')
    expect(pedidos.flat().some(t => t.includes('cambia el color'))).toBe(false)
  }, 30_000)
})
