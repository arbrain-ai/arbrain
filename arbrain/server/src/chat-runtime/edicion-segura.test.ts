import { describe, expect, it, vi } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { debeInyectar, rebobinadoAntiguo } from './edicion-segura.js'
import { ChatInjections } from './inyecciones.js'
import { ChatJournal } from './journal.js'

describe('una edición nunca entra a un turno vivo', () => {
  const montar = () => {
    const db = new Database(':memory:'), journal = new ChatJournal(db), iny = new ChatInjections(db, journal)
    const id = (turnId: string) => ({ owner: 'o', account: 'default', conversationId: 'c', turnId })
    journal.accept(id('vivo'), { message: 'trabaja' }); journal.claim(id('vivo'), 'w')
    // Lo mismo que hace /chat/stream al aceptar.
    const enviar = (turnId: string, parsed: Record<string, unknown>) => (debeInyectar(parsed) ? iny.tryInject(id(turnId), parsed) : null) ?? journal.accept(id(turnId), parsed)
    return { journal, iny, id, enviar }
  }
  it('con turno activo, la edición queda como su propio turno en fila', () => {
    for (const edicion of [{ editTurnId: 'viejo' }, { editOriginalText: 'antes' }, { editTurnId: 'viejo', editOriginalText: 'antes' }]) {
      const m = montar()
      expect(m.enviar('e', { message: 'después', inyectar: true, ...edicion })).toMatchObject({ created: true, turn: { turnId: 'e', status: 'queued' } })
      expect(m.iny.ofTurn({ turnId: 'vivo' })).toEqual([])
    }
  })
  it('una indicación normal sigue entrando al turno vivo', () => {
    for (const vacio of [{}, { editTurnId: undefined, editOriginalText: null }, { editOriginalText: '' }]) {
      const m = montar()
      expect(m.enviar('n', { message: 'ojo con esto', inyectar: true, ...vacio })).toMatchObject({ into: { turnId: 'vivo' }, injection: { id: 'n' } })
      expect(m.journal.get(m.id('n'))).toBeNull()
    }
  })
  it('sin `inyectar` nadie inyecta', () => { expect(debeInyectar({ message: 'x' })).toBe(false); expect(debeInyectar({ inyectar: 'true' })).toBe(false) })
})

describe('edición por la ruta no durable', () => {
  const edicion = { editOriginalText: 'antes', editOccurrenceFromEnd: 2 }
  const base = { sinRebobinado: false, sessionId: 's' }
  it('un mensaje normal no pasa por la guardia', async () => {
    const buscar = vi.fn()
    expect(await rebobinadoAntiguo({ message: 'hola' }, { ...base, sinRebobinado: true, sessionId: undefined, buscar })).toBeNull()
    expect(buscar).not.toHaveBeenCalled()
  })
  it('con el punto confirmado rebobina ahí, o empieza de cero si era el primer mensaje', async () => {
    const buscar = vi.fn(async () => ({ found: true, checkpointUuid: 'u' }))
    expect(await rebobinadoAntiguo(edicion, { ...base, buscar })).toEqual({ ok: true, desdeCero: false, checkpointUuid: 'u' })
    expect(buscar).toHaveBeenCalledWith('s', 'antes', 2)
    expect(await rebobinadoAntiguo(edicion, { ...base, buscar: async () => ({ found: true }) })).toEqual({ ok: true, desdeCero: true })
  })
  it('rechaza Codex, Antigravity, sin sesión, sin texto original o sin punto', async () => {
    const si = async () => ({ found: true, checkpointUuid: 'u' })
    for (const [p, o] of [[edicion, { ...base, sinRebobinado: true, buscar: si }], [edicion, { ...base, sessionId: undefined, buscar: si }],
      [{ editTurnId: 'viejo' }, { ...base, buscar: si }], [edicion, { ...base, buscar: async () => ({ found: false }) }]] as const)
      expect(await rebobinadoAntiguo(p, o)).toMatchObject({ ok: false, error: expect.stringContaining('no se envió') })
  })
  it('server.ts la aplica antes de abrir la respuesta y de detener el turno vivo', () => {
    const s = readFileSync(new URL('../server.ts', import.meta.url), 'utf8')
    const guardia = s.indexOf('await rebobinadoAntiguo(parsed'), reemplazo = s.indexOf("'replacing active stream for same session'")
    expect(guardia).toBeGreaterThan(0)
    expect(s.indexOf("'Content-Type': 'text/event-stream'", guardia)).toBeLessThan(reemplazo)
    expect(s.slice(s.lastIndexOf('return\n    }\n', guardia), guardia)).not.toContain('writeHead')
    expect(s).toContain('debeInyectar(parsed) ? chatInjections')
    expect(s).not.toContain('checkpoint not found, continuing normally')
  })
})
