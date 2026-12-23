import Database from 'better-sqlite3'
import { createServer, get } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { streamDurableTurn } from './http-stream.js'
import { ChatJournal, type TurnIdentity } from './journal.js'
import { ChatSupervisor, JobRejected, type JobRunner } from './supervisor.js'

// Edición versionada (22 dic 2026): el vínculo con el mensaje original sale del host en todo desenlace.
const cierre: Array<() => void> = []
afterEach(() => { for (const f of cierre.splice(0).reverse()) f() })
const id = (turnId: string): TurnIdentity => ({ owner: 'o', account: 'codex', conversationId: 'c', turnId })
const edicion = { message: 'corregido', editTurnId: 'original', source: 'desktop' }

function mundo(run: JobRunner) {
  const db = new Database(':memory:'); cierre.push(() => db.close())
  const journal = new ChatJournal(db)
  const entregas: Record<string, unknown>[] = []
  const worker = new ChatSupervisor(journal, { workerId: 'w', run, deliver: async p => { entregas.push(p as Record<string, unknown>); return true }, workerConfirmedDead: () => false })
  cierre.push(() => worker.stop())
  return { journal, worker, entregas }
}

describe('vínculo de edición en las entregas', () => {
  it('turno completado: viaja aunque el ejecutor no lo ponga; un turno normal no lo trae', async () => {
    const { worker, entregas } = mundo(async t => ({ status: 'completed', payload: { turnId: t.turnId }, snapshot: { text: 'ok' } }))
    worker.start(); worker.accept(id('e'), edicion); worker.accept(id('n'), { message: 'normal' })
    await vi.waitFor(() => expect(entregas).toHaveLength(2))
    expect(entregas.find(p => p.turnId === 'e')).toMatchObject({ editTurnId: 'original' })
    expect(entregas.find(p => p.turnId === 'n')).not.toHaveProperty('editTurnId')
  })
  it('edición rechazada: el vínculo viaja con el error y sin texto de respuesta', async () => {
    const { worker, entregas } = mundo(async () => { throw new JobRejected('no se encontró') })
    worker.start(); worker.accept(id('e'), edicion)
    await vi.waitFor(() => expect(entregas).toHaveLength(1))
    expect(entregas[0]).toMatchObject({ editTurnId: 'original', userMessage: 'corregido', assistantMessage: '', terminalStatus: 'failed', error: 'no se encontró' })
  })
  it('cancelada en la fila y huérfana tras un reinicio', () => {
    const { journal } = mundo(async () => ({ status: 'completed', payload: {}, snapshot: {} }))
    const completar = vi.spyOn(journal, 'complete')
    journal.accept(id('cancelada'), edicion); journal.requestCancellation(id('cancelada'))
    expect(completar.mock.calls.at(-1)![1]).toMatchObject({ turnId: 'cancelada', editTurnId: 'original', terminalStatus: 'interrupted', assistantMessage: '' })
    journal.accept(id('huerfana'), edicion); journal.claim(id('huerfana'), 'muerto'); journal.transition(id('huerfana'), 'running'); journal.transition(id('huerfana'), 'uncertain')
    expect(journal.interruptOrphanedUncertain(() => true)).toEqual(['huerfana'])
    expect(completar.mock.calls.at(-1)![1]).toMatchObject({ turnId: 'huerfana', editTurnId: 'original', terminalStatus: 'interrupted' })
  })
  it('reenganche: resume_meta dice a quién sustituye', async () => {
    let soltar!: () => void
    const compuerta = new Promise<void>(r => { soltar = r })
    const { journal, worker } = mundo(async (_t, emit) => { emit({ type: 'text_delta', text: 'x' }); await compuerta; return { status: 'completed', payload: {}, snapshot: {} } })
    worker.start(); worker.accept(id('e'), edicion)
    await vi.waitFor(() => expect(journal.events(id('e')).length).toBeGreaterThan(0))
    const server = createServer((_req, res) => streamDurableTurn(res, worker, journal.get(id('e'))!, 0, 20, true))
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
    cierre.push(() => { soltar(); server.closeAllConnections(); server.close() })
    const primera = await new Promise<string>((resolve, reject) => {
      get(`http://127.0.0.1:${(server.address() as { port: number }).port}/`, res => {
        res.setEncoding('utf8'); let buf = ''
        res.on('data', (c: string) => { buf += c; const l = buf.split('\n').find(x => x.startsWith('data: ')); if (l) { res.destroy(); resolve(l.slice(6)) } })
      }).on('error', reject)
    })
    expect(JSON.parse(primera)).toMatchObject({ type: 'resume_meta', turnId: 'e', editTurnId: 'original' })
  })
})
