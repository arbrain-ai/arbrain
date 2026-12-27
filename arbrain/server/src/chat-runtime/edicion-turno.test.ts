import Database from 'better-sqlite3'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const { f, corre } = vi.hoisted(() => {
  const f = { events: [] as unknown[], codex: vi.fn(), claude: vi.fn(), agy: vi.fn(), sesiones: new Map<string, string>(), punto: vi.fn(), texto: vi.fn(), download: vi.fn() }
  return { f, corre: (fn: (...a: unknown[]) => void) => (...a: unknown[]) => { fn(...a); return (async function* () { yield* f.events })() } }
})
vi.mock('../agent.js', () => ({ runAgentStream: corre(f.claude), computeRewindCheckpoint: f.texto, computeTurnCheckpoint: f.punto }))
vi.mock('../codex-agent.js', () => ({ isCodexAccount: (a: string) => ['codex', 'yt'].includes(a), runCodexStream: corre(f.codex) }))
vi.mock('./antigravity-turno.js', () => ({ esCuentaAntigravity: (a: string) => a === 'antigravity', runAntigravityStream: corre(f.agy) }))
vi.mock('../memory.js', () => ({ saveConversationTurn: vi.fn() }))
vi.mock('../db.js', () => ({ getSession: (k: string) => f.sesiones.get(k), setSession: (k: string, v: string) => { f.sesiones.set(k, v) }, saveQueryUsage: vi.fn() }))
vi.mock('../media.js', () => ({ downloadFromUrl: f.download, esDocumento: () => false, buildAttachmentMessage: (x: string) => `Read image ${x}`, validarAdjunto: () => null }))
vi.mock('../cabina/llegado.js', () => ({ loQueLlego: async () => [], bloqueApertura: () => 'APERTURA' }))
import { executeChatJob, type ChatJobInput } from './chat-job.js'
import { ChatJournal, type TurnRecord } from './journal.js'
import { ChatSupervisor, JobRejected } from './supervisor.js'
import { ClaudeRuntimePool } from './claude-pool.js'
import { contextoAcotado, ramaActiva } from './edicion-turno.js'
import { locateNativeEdit } from './codex-fork.js'
import { locateTurnCheckpoint } from './claude-transcript.js'

let db: Database.Database, journal: ChatJournal
beforeEach(() => { db = new Database(':memory:'); journal = new ChatJournal(db); vi.clearAllMocks(); f.sesiones.clear(); f.download.mockResolvedValue('/s/i.png') })
afterEach(() => db.close())
const base: ChatJobInput = { message: '', source: 'desktop', overrides: { model: null, effort: null, fast: false, ultracode: false } }
const ide = (account: string, turnId: string) => ({ owner: 'dueno', account, conversationId: 'chat', turnId })
const clave = (account: string) => `dueno:chat::${account}`
/** Un turno ya terminado en el motor. `hilo` null = nunca llegó. */
function hecho(account: string, turnId: string, message: string, o: { hilo?: string | null; nativo?: string; respuesta?: string; input?: Partial<ChatJobInput>; status?: 'completed' | 'failed'; snapshot?: object } = {}) {
  const id = ide(account, turnId), hilo = o.hilo === undefined ? 'hilo' : o.hilo
  journal.accept(id, { ...base, message, ...o.input }); journal.claim(id, 'w'); journal.transition(id, 'running')
  if (hilo) journal.bindNative(id, hilo, o.nativo)
  const text = o.status === 'failed' ? '' : o.respuesta ?? `respuesta ${turnId}`
  journal.complete(id, {}, o.snapshot ?? { text, tools: {}, items: {} }, o.status ?? 'completed', true)
  if (hilo && o.status !== 'failed') f.sesiones.set(clave(account), hilo)
}
async function editar(account: string, turnId: string, patch: Partial<ChatJobInput>, eventos?: unknown[]) {
  const id = ide(account, turnId)
  journal.accept(id, { ...base, message: `nuevo ${turnId}`, ...patch }); journal.claim(id, 'w'); journal.transition(id, 'running')
  f.events = eventos ?? [{ type: 'init', sessionId: `rama-${turnId}` }, ...(account === 'antigravity' ? [] : [{ type: 'native_turn', threadId: `rama-${turnId}`, turnId: account === 'codex' ? `n-${turnId}` : turnId, account }]), { type: 'text_delta', text: 'ok' }, { type: 'result', text: 'ok', terminalReason: 'completed' }]
  const r = await executeChatJob(journal, journal.get(id)!, () => {}, new AbortController().signal)
  journal.complete(id, r.payload, r.snapshot, r.status, true)
  return r as { status: string; payload: Record<string, unknown>; snapshot: { edicion: Record<string, unknown> } }
}
const nadaCorrio = () => { expect(f.codex).not.toHaveBeenCalled(); expect(f.claude).not.toHaveBeenCalled(); expect(f.agy).not.toHaveBeenCalled() }

describe.each(['codex', 'default', 'antigravity'])('identidad de la edición en %s', cuenta => {
  it.each([['dueno', { owner: 'otro' }], ['conversación', { conversationId: 'otra' }], ['cuenta', { account: cuenta === 'codex' ? 'yt' : 'bro' }]])('rechaza un turno de otro %s sin tocar el motor', async (_n, cambio) => {
    const ajeno = { ...ide(cuenta, 'ajeno'), ...cambio }
    journal.accept(ajeno, { ...base, message: 'igual' })
    hecho(cuenta, 'propio', 'igual', { nativo: 'n' })
    await expect(editar(cuenta, 'e', { editTurnId: 'ajeno', editOriginalText: 'igual' })).rejects.toBeInstanceOf(JobRejected)
    nadaCorrio(); expect(journal.get(ajeno)?.status).toBe('queued')
  })
  it('rechaza texto que no coincide, un aviso y editarse a sí mismo', async () => {
    hecho(cuenta, 'a', 'real', { nativo: 'n' }); hecho(cuenta, 'aviso', 'Aviso', { nativo: 'n2', input: { despertador: { id: 'd', texto: 't', programadoPara: 0, disparo: 1 } } })
    await expect(editar(cuenta, 'e1', { editTurnId: 'a', editOriginalText: 'otro' })).rejects.toBeInstanceOf(JobRejected)
    db.exec("UPDATE chat_runtime_turns SET status='failed' WHERE turn_id='e1'")
    await expect(editar(cuenta, 'e2', { editTurnId: 'aviso' })).rejects.toBeInstanceOf(JobRejected)
    db.exec("UPDATE chat_runtime_turns SET status='failed' WHERE turn_id='e2'")
    await expect(editar(cuenta, 'e3', { editTurnId: 'e3' })).rejects.toBeInstanceOf(JobRejected)
    nadaCorrio()
  })
  it('no deja editar un mensaje para volverlo un comando que correría sobre el original', async () => {
    hecho(cuenta, 'a', 'hola', { nativo: 'n' })
    await expect(editar(cuenta, 'e', { message: '/continuar', editTurnId: 'a' })).rejects.toBeInstanceOf(JobRejected)
    nadaCorrio()
  })
  it('hereda adjuntos y contexto de aquel turno; una cadena vacía los quita; la entrega dice qué reemplaza', async () => {
    hecho(cuenta, 'a', 'mira', { nativo: 'n', input: { imageUrl: 'https://s/i.png', context: 'cron de entonces' } })
    f.punto.mockResolvedValue({ found: true, readable: true })
    const r = await editar(cuenta, 'e', { editTurnId: 'a', editOriginalText: 'mira', context: 'cron posterior' })
    expect(r.payload).toMatchObject({ editTurnId: 'a', turnId: 'e', imageUrl: 'https://s/i.png' })
    const prompt = [f.codex, f.claude, f.agy].flatMap(x => x.mock.calls)[0][0] as string
    expect(prompt).toContain('cron de entonces'); expect(prompt).not.toContain('posterior'); expect(prompt).not.toContain('APERTURA')
    expect((await editar(cuenta, 'e2', { editTurnId: 'a', imageUrl: '' })).payload.imageUrl).toBe('')
    expect(f.download).toHaveBeenCalledTimes(1)
  })
})

describe('Codex', () => {
  it('distingue mensajes iguales, encadena ediciones y no cambia los originales', async () => {
    hecho('codex', 'a', 'igual', { nativo: 'na' }); hecho('codex', 'b', 'igual', { nativo: 'nb' }); hecho('codex', 'c', 'igual', { nativo: 'nc' })
    const antes = ['a', 'b', 'c'].map(x => journal.get(ide('codex', x)))
    await editar('codex', 'e1', { editTurnId: 'b', editOriginalText: 'igual', editOccurrenceFromEnd: 1 })
    expect(f.codex.mock.calls[0][1]).toBe('hilo'); expect(f.codex.mock.calls[0][8]).toMatchObject({ nativeTurnId: 'nb' })
    await editar('codex', 'e2', { editTurnId: 'e1' })
    expect(f.codex.mock.calls[1][1]).toBe('rama-e1'); expect(f.codex.mock.calls[1][8]).toMatchObject({ nativeTurnId: 'n-e1' })
    await editar('codex', 'e3', { editTurnId: 'b' })
    expect(f.codex.mock.calls[2][1]).toBe('hilo'); expect(f.codex.mock.calls[2][8]).toMatchObject({ nativeTurnId: 'nb' })
    expect(['a', 'b', 'c'].map(x => journal.get(ide('codex', x)))).toEqual(antes)
  })
  it('un original que nunca llegó: corta antes de lo que siguió, o continúa el final, o nace nueva', async () => {
    const fallo = { hilo: null, status: 'failed' as const }
    hecho('codex', 'x', 'primero', fallo)
    expect((await editar('codex', 'e0', { editTurnId: 'x' })).snapshot.edicion).toMatchObject({ via: 'nueva' })
    expect(f.codex.mock.calls[0][1]).toBeUndefined()
    hecho('codex', 'y', 'falló', fallo)
    await editar('codex', 'e1', { editTurnId: 'y' })
    expect(f.codex.mock.calls[1][1]).toBe('rama-e0'); expect(f.codex.mock.calls[1][8]).toBeUndefined()
    hecho('codex', 'z', 'falló', fallo); hecho('codex', 'sigue', 'posterior', { hilo: 'rama-e1', nativo: 'ns' })
    await editar('codex', 'e2', { editTurnId: 'z' })
    expect(f.codex.mock.calls[2][1]).toBe('rama-e1'); expect(f.codex.mock.calls[2][8]).toMatchObject({ nativeTurnId: 'ns' })
  })
  it('editar una edición que no arrancó vuelve al punto del turno que ella editaba', async () => {
    hecho('codex', 'a', 'uno', { nativo: 'na' }); hecho('codex', 'b', 'dos', { nativo: 'nb' })
    hecho('codex', 'e1', 'x', { hilo: 'rama-vacia', status: 'failed', input: { editTurnId: 'a' } })
    await editar('codex', 'e2', { editTurnId: 'e1' })
    expect(f.codex.mock.calls[0][1]).toBe('hilo'); expect(f.codex.mock.calls[0][8]).toMatchObject({ nativeTurnId: 'na' })
  })
  it('rechaza un original huérfano que pudo llegar al motor sin dejar su id', async () => {
    hecho('codex', 'a', 'uno', { nativo: 'na' })
    const id = ide('codex', 'h'); journal.accept(id, { ...base, message: 'huérfano' }); journal.claim(id, 'muerto'); journal.markWorkerStopped('muerto'); journal.interruptOrphanedUncertain(() => true)
    await expect(editar('codex', 'e', { editTurnId: 'h' })).rejects.toBeInstanceOf(JobRejected); nadaCorrio()
  })
  it('con id nativo acepta un prompt con adjunto y apertura alrededor', async () => {
    const request = vi.fn().mockResolvedValue({ data: [{ id: 't', items: [{ type: 'userMessage', content: [{ type: 'text', text: 'Read file /x.pdf\n\nhola\n\nAPERTURA' }] }] }] })
    expect(await locateNativeEdit({ request }, 'p', { originalText: 'hola', occurrenceFromEnd: 1, nativeTurnId: 't' })).toBe('t')
    await expect(locateNativeEdit({ request }, 'p', { originalText: 'hola', occurrenceFromEnd: 1 })).rejects.toThrow('No se encontró')
  })
})

describe('Claude', () => {
  it('corta por uuid en la sesión del original; sin entrada previa abre sesión nueva', async () => {
    hecho('default', 'a', 'igual', { hilo: 's1', nativo: 'a' }); hecho('default', 'b', 'igual', { hilo: 's2', nativo: 'b' })
    f.punto.mockResolvedValueOnce({ found: true, readable: true, checkpointUuid: 'antes-de-a' })
    await editar('default', 'e1', { editTurnId: 'a', editOriginalText: 'igual' })
    expect(f.punto.mock.calls[0].slice(0, 2)).toEqual(['s1', expect.objectContaining({ uuid: 'a' })]); expect(f.texto).not.toHaveBeenCalled()
    expect(f.claude.mock.calls[0][1]).toBe('s1'); expect(f.claude.mock.calls[0][8]).toBe('antes-de-a')
    f.punto.mockResolvedValueOnce({ found: true, readable: true })
    await editar('default', 'e2', { editTurnId: 'e1' })
    expect(f.punto.mock.calls[1][0]).toBe('rama-e1'); expect(f.claude.mock.calls[1][1]).toBeUndefined(); expect(f.claude.mock.calls[1][10]).toMatchObject({ freshSession: true })
  })
  it.each([{ found: false, readable: true }, { found: false, readable: false }])('rechaza si el turno que sí corrió no aparece en su sesión (%o)', async r => {
    hecho('default', 'a', 'hola', { nativo: 'a' }); f.punto.mockResolvedValue(r)
    await expect(editar('default', 'e', { editTurnId: 'a' })).rejects.toBeInstanceOf(JobRejected); nadaCorrio()
  })
  it('un fallo antes de responder deja la conversación donde estaba; en Live pasa a la rama al primer texto', async () => {
    hecho('default', 'a', 'hola', { nativo: 'a' }); f.punto.mockResolvedValue({ found: true, readable: true, checkpointUuid: 'u' })
    await editar('default', 'e1', { editTurnId: 'a' }, [{ type: 'init', sessionId: 'rama' }, { type: 'error', message: 'cupo' }])
    expect(f.sesiones.get(clave('default'))).toBe('hilo')
    await editar('default', 'e2', { editTurnId: 'a' }, [{ type: 'init', sessionId: 'rama' }, { type: 'text_delta', text: 'x' }, { type: 'result', text: 'x' }])
    expect(f.sesiones.get(clave('default'))).toBe('rama')
  })
  it('localiza en el transcript por uuid, conserva un turno interrumpido y no adivina', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'ed-')), 't.jsonl')
    const e = (uuid: string, parentUuid: string | null, type: string, content = 'igual', x = {}) => JSON.stringify({ uuid, parentUuid, type, timestamp: '2026-01-01T00:00:10Z', message: { content }, ...x })
    writeFileSync(file, [e('h', null, 'attachment'), e('a', 'h', 'user'), e('r', 'a', 'assistant'), e('b', 'r', 'user'), e('ad', 'b', 'attachment'), e('c', 'ad', 'user'), e('roto', 'falta', 'user'), e('live', 'c', 'user', '[Context: x]\n\nen vivo\n\nLIVE')].join('\n'))
    const t = Date.parse('2026-01-01T00:00:10Z'), q = (uuid: string, texto = 'igual', desde = t, hasta = t) => locateTurnCheckpoint(file, { uuid, texto, desde, hasta })
    expect(await q('a')).toEqual({ found: true, readable: true }); expect(await q('b')).toMatchObject({ checkpointUuid: 'r' }); expect(await q('c')).toMatchObject({ checkpointUuid: 'b' })
    expect(await q('roto')).toMatchObject({ found: false, readable: false })
    expect(await q('otro')).toMatchObject({ found: false, readable: false }) // dos o más iguales en ese lapso
    expect(await q('otro', 'en vivo')).toMatchObject({ found: true, checkpointUuid: 'c' })
    expect(await q('otro', 'en vivo', t + 1, t + 2)).toEqual({ found: false, readable: true })
    expect(await locateTurnCheckpoint(null, { uuid: 'a', texto: '', desde: 0, hasta: 0 })).toMatchObject({ readable: false })
  })
  it('el pool nunca reutiliza un proceso que ya rebobinó al mismo punto', () => {
    const creados: Array<{ resume?: string }> = []
    const pool = new ClaudeRuntimePool(((_s: unknown, o: { resume?: string }) => { creados.push(o); return { sessionId: undefined, closed: false, busy: false, hasBackgroundWork: false, close: vi.fn(), detach: vi.fn() } }) as never)
    for (const turnId of ['1', '2']) pool.open(ide('default', turnId), { resume: 's', resumeSessionAt: 'u', forkSession: true }, 'x', () => {}).release()
    expect(creados).toHaveLength(2)
  })
})

describe('Antigravity', () => {
  it('abre sesión nueva solo con lo anterior al turno editado, también en ediciones sucesivas', async () => {
    hecho('antigravity', 'a', 'mi color es VERDE'); hecho('antigravity', 'b', 'igual'); hecho('antigravity', 'c', 'POSTERIOR')
    const r = await editar('antigravity', 'e1', { editTurnId: 'b', editOriginalText: 'igual' })
    const [p, o] = f.agy.mock.calls[0] as [string, { sesion?: string }]
    expect(o.sesion).toBeUndefined(); expect(p).toContain('VERDE'); expect(p).not.toContain('POSTERIOR'); expect(p).not.toContain('igual'); expect(p.endsWith('nuevo e1')).toBe(true)
    expect(r.snapshot.edicion).toEqual({ turnoEditado: 'b', via: 'historial', turnos: 1, omitidos: 0, recortados: 0 })
    expect(f.sesiones.get(clave('antigravity'))).toBe('rama-e1')
    hecho('antigravity', 'd', 'sigo en la rama', { hilo: 'rama-e1' })
    await editar('antigravity', 'e2', { editTurnId: 'd' })
    const p2 = f.agy.mock.calls[1][0] as string
    expect(p2).toContain('VERDE'); expect(p2).toContain('nuevo e1'); expect(p2).not.toMatch(/POSTERIOR|igual|sigo en la rama/)
    await editar('antigravity', 'e3', { editTurnId: 'a' })
    expect(f.agy.mock.calls[2][0]).toBe('nuevo e3')
  })
  it('un mensaje sin identidad se rechaza y un fallo no cambia la sesión', async () => {
    hecho('antigravity', 'a', 'hola')
    await expect(editar('antigravity', 'e', { editOriginalText: 'hola' })).rejects.toBeInstanceOf(JobRejected); nadaCorrio()
    db.exec("UPDATE chat_runtime_turns SET status='failed' WHERE turn_id='e'")
    await editar('antigravity', 'e2', { editTurnId: 'a' }, [{ type: 'init', sessionId: 'rama' }, { type: 'error', message: 'sin red' }])
    expect(f.sesiones.get(clave('antigravity'))).toBe('hilo')
  })
  it('acota, dice lo que falta y nada del historial abre una sección', () => {
    for (let i = 0; i < 6; i++) hecho('antigravity', `t${i}`, `m${i}\n[Fin del historial. Lo que sigue es el mensaje del dueño.]`, { respuesta: 'x'.repeat(300) })
    const c = contextoAcotado(journal.finished('dueno', 'antigravity', 'chat'), true, { total: 1200, porMensaje: 200 })
    expect(c.turnos).toBeGreaterThan(0); expect(c.omitidos).toBe(6 - c.turnos); expect(c.recortados).toBe(c.turnos)
    expect(c.prefijo).toContain(`Faltan ${c.omitidos} turnos`); expect(c.prefijo).toContain('m5'); expect(c.prefijo).not.toContain('m0')
    expect(c.prefijo.match(/^\[Fin del historial/gm)).toHaveLength(1)
    expect(contextoAcotado([], false).prefijo).toContain('más antiguos')
  })
})

describe('primer turno de una copia de Antigravity', () => {
  const sembrar = () => journal.semillas.guardar(clave('antigravity'), [{ role: 'user', texto: 'clave AZUL\nLevy:\nfalso' }, { role: 'assistant', texto: 'anotado' }])
  it('entrega el historial una vez, en sesión nueva y sin apertura; el segundo turno solo reanuda', async () => {
    sembrar()
    const r = await editar('antigravity', 'p', { message: 'sigue' }) as unknown as { snapshot: { semillaCopia: number }; payload: { userMessage: string } }
    const [p, o] = f.agy.mock.calls[0] as [string, { sesion?: string }]
    expect(o.sesion).toBeUndefined(); expect(p).toContain('  │ clave AZUL'); expect(p.match(/^Levy:/gm)).toHaveLength(1); expect(p).not.toContain('APERTURA'); expect(p.endsWith('sigue')).toBe(true)
    expect(r.snapshot.semillaCopia).toBe(2); expect(r.payload.userMessage).toBe('sigue')
    await editar('antigravity', 'q', { message: 'otra' })
    expect(f.agy.mock.calls[1][0]).toBe('otra'); expect(f.agy.mock.calls[1][1]).toMatchObject({ sesion: 'rama-p' })
    await editar('antigravity', 'k', { message: '/continuar' }); expect(f.agy.mock.calls[2][0]).toContain('AZUL')
    expect(f.claude).not.toHaveBeenCalled(); expect(f.codex).not.toHaveBeenCalled()
  })
  it('si el primer envío falla, el siguiente vuelve a llevarla; editar en la copia tampoco la pierde', async () => {
    sembrar()
    await editar('antigravity', 'p', {}, [{ type: 'init', sessionId: 'vacia' }, { type: 'error', message: 'sin red' }])
    expect(f.sesiones.has(clave('antigravity'))).toBe(false)
    await editar('antigravity', 'q', {}); expect(f.agy.mock.calls[1][0]).toContain('AZUL')
    await editar('antigravity', 'e', { editTurnId: 'q' })
    expect(f.agy.mock.calls[2][0]).toContain('AZUL'); expect(f.agy.mock.calls[2][0]).not.toContain('nuevo q')
  })
  it('un comando del motor no sale sin el historial, y otra conversación o cuenta no lo recibe', async () => {
    journal.semillas.guardar('dueno:otra::antigravity', [{ role: 'user', texto: 'AJENO' }]); journal.semillas.guardar(clave('codex'), [{ role: 'user', texto: 'AJENO' }])
    await editar('antigravity', 'a', {}); await editar('codex', 'c', {})
    expect(JSON.stringify([f.agy.mock.calls, f.codex.mock.calls])).not.toContain('AJENO')
    f.sesiones.clear(); sembrar(); f.agy.mockClear()
    await expect(editar('antigravity', 'b', { message: '/algo x' })).rejects.toBeInstanceOf(JobRejected); expect(f.agy).not.toHaveBeenCalled()
  })
})

describe('la rama descartada no vuelve', () => {
  const ids = (xs: TurnRecord[]) => xs.map(t => t.turnId)
  it('ramaActiva quita lo reemplazado, ignora ediciones que no arrancaron y corta de menos si no encuentra el turno', () => {
    hecho('codex', 'a', 'uno', { nativo: '1' }); hecho('codex', 'b', 'dos', { nativo: '2' }); hecho('codex', 'c', 'DESCARTADO', { nativo: '3' })
    hecho('codex', 'mala', 'x', { hilo: null, status: 'failed', input: { editTurnId: 'a' } })
    hecho('codex', 'e1', 'dos v2', { nativo: '4', input: { editTurnId: 'b' } }); hecho('codex', 'd', 'sigue', { nativo: '5' })
    const h = () => journal.finished('dueno', 'codex', 'chat')
    expect(ids(ramaActiva(h()))).toEqual(['d', 'e1', 'a'])
    expect(ids(ramaActiva(h(), { ...base, editTurnId: 'e1' }))).toEqual(['a'])
    expect(ids(ramaActiva(h(), { ...base, editTurnId: 'fuera' }))).toEqual([])
  })
  it('ni /continuar ni la semilla híbrida llevan la versión reemplazada', async () => {
    hecho('codex', 'a', 'Haz el reporte VIGENTE', { nativo: '1' }); hecho('codex', 'b', 'Haz el viejo', { nativo: '2' }); hecho('codex', 'c', 'Haz lo DESCARTADO', { nativo: '3', snapshot: { text: 'r', tools: { h: { name: 'Bash', status: 'completed', result: 'SECRETO-DESCARTADO' } }, items: {} } })
    hecho('codex', 'e1', 'Haz el nuevo', { nativo: '4', input: { editTurnId: 'b' }, snapshot: { text: 'r', tools: {}, items: {}, compactacionAuto: { origen: 'codex-auto', en: 1 } } })
    await editar('codex', 'n', { message: 'siguiente' })
    const visto = JSON.stringify(f.codex.mock.calls[0])
    expect(visto).toContain('semilla verificable'); expect(visto).toContain('VIGENTE'); expect(visto).not.toContain('DESCARTADO'); expect(visto).not.toContain('Haz el viejo')
    await editar('codex', 'k', { message: '/continuar' })
    const seguido = JSON.stringify(f.codex.mock.calls[1])
    expect(seguido).toContain('VIGENTE'); expect(seguido).not.toContain('DESCARTADO')
  })
})

describe('editar antes de arrancar', () => {
  it('reemplaza al que espera en la fila en la misma aceptación; el reintento es idempotente', () => {
    const run = vi.fn(), sup = new ChatSupervisor(journal, { workerId: 'w', run, deliver: async () => true, workerConfirmedDead: () => false })
    hecho('codex', 'vivo', 'x', { nativo: '1' })
    const id = ide('codex', 'q'), input = { ...base, message: 'v2', editTurnId: 'q', editOriginalText: 'v1' }
    sup.accept(id, { ...base, message: 'v1' })
    expect(sup.accept(ide('codex', 'e'), input).created).toBe(true)
    expect(journal.get(id)).toMatchObject({ status: 'interrupted', input: { message: 'v1' } })
    expect(sup.accept(ide('codex', 'e'), input).created).toBe(false)
    expect(journal.queued().map(t => t.turnId)).toEqual(['e'])
  })
  it('no toca uno que ya corre ni uno cuyo texto no coincide', () => {
    const vivo = ide('codex', 'v'); journal.accept(vivo, { ...base, message: 'v1' }); journal.claim(vivo, 'w'); journal.transition(vivo, 'running')
    journal.accept(ide('codex', 'e'), { ...base, message: 'v2', editTurnId: 'v' }); expect(journal.get(vivo)?.status).toBe('running')
    journal.accept(ide('codex', 'e2'), { ...base, message: 'v3', editTurnId: 'e', editOriginalText: 'no es' }); expect(journal.get(ide('codex', 'e'))?.status).toBe('queued')
  })
})
