import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { mensajeParaCopia, mensajesParaMotor, planDeCopia, type FilaOrigen } from '../../src/features/chat/lib/conversacion-bifurcada'

const T0 = Date.parse('2026-12-22T10:00:00.000Z')
type Extra = Record<string, unknown>
const fila = (role: 'user' | 'assistant', turnId: string | undefined, min: number, extra: Extra = {}, inicio = min): FilaOrigen => ({
  id: `${role[0]}-${turnId ?? min}`, role, content: `${role} ${turnId ?? min}`, created_at: new Date(T0 + min * 60_000).toISOString(),
  metadata: { ...(turnId ? { turnId } : {}), startedAt: T0 + inicio * 60_000, ...extra },
})
/** Par completo: el usuario al empezar y la respuesta un minuto después (con la hora de inicio del turno). */
const par = (turnId: string, min: number, extra: Extra = {}) => [fila('user', turnId, min, extra), fila('assistant', turnId, min + 1, { terminalStatus: 'completed' }, min)]
const ids = (p: ReturnType<typeof planDeCopia>) => { assert.ok(p.ok); return p.filas.map(f => f.id) }

// A, B, C; luego B se editó (B2) y siguió D.
const editada = [...par('A', 0), ...par('B', 10), ...par('C', 20), ...par('B2', 30, { editTurnId: 'B' }), ...par('D', 40)]

test('desde un turno: incluye su respuesta y nada posterior', () => {
  const p = planDeCopia([...par('A', 0), ...par('B', 10), ...par('C', 20)], 'B')
  assert.deepEqual(ids(p), ['u-A', 'a-A', 'u-B', 'a-B'])
  assert.equal(p.ok && p.hasta, 'B')
})

test('desde un turno de la rama histórica: la versión de entonces, sin la edición posterior', () => {
  assert.deepEqual(ids(planDeCopia(editada, 'C')), ['u-A', 'a-A', 'u-B', 'a-B', 'u-C', 'a-C'])
  assert.deepEqual(ids(planDeCopia(editada, 'B')), ['u-A', 'a-A', 'u-B', 'a-B'])
  assert.deepEqual(ids(planDeCopia(editada, 'A')), ['u-A', 'a-A'])
})

test('desde un turno de la rama vigente: sin la versión sustituida ni lo que colgaba de ella', () => {
  assert.deepEqual(ids(planDeCopia(editada, 'B2')), ['u-A', 'a-A', 'u-B2', 'a-B2'])
  assert.deepEqual(ids(planDeCopia(editada, 'D')), ['u-A', 'a-A', 'u-B2', 'a-B2', 'u-D', 'a-D'])
})

test('bifurcar completa con versiones: solo la vigente, y el motor debe terminar en su último turno', () => {
  const p = planDeCopia(editada, null)
  assert.deepEqual(ids(p), ['u-A', 'a-A', 'u-B2', 'a-B2', 'u-D', 'a-D'])
  assert.equal(p.ok && p.hasta, 'D')
})

test('bifurcar completa sin versiones conserva el camino de siempre (todo, sin punto de corte)', () => {
  const filas = [...par('A', 0), ...par('B', 10)]
  assert.deepEqual(planDeCopia(filas, null), { ok: true, filas, hasta: null })
})

test('una edición que el motor rechazó no oculta nada, no viaja a la copia y no decide el corte', () => {
  const filas = [...par('A', 0), ...par('B', 10), fila('user', 'X', 20, { editTurnId: 'A' })]
  const p = planDeCopia(filas, null)
  assert.deepEqual(ids(p), ['u-A', 'a-A', 'u-B', 'a-B'])
  assert.equal(p.ok && p.hasta, 'B')
})

test('un mensaje que esperaba en fila mientras el turno respondía es futuro', () => {
  const filas = [fila('user', 'A', 0), fila('user', 'B', 1), fila('assistant', 'A', 5, {}, 0), fila('assistant', 'B', 9, {}, 1)]
  assert.deepEqual(ids(planDeCopia(filas, 'A')), ['u-A', 'a-A'])
  assert.deepEqual(ids(planDeCopia(filas, 'B')), ['u-A', 'u-B', 'a-A', 'a-B'])
})

test('lo inyectado va con el turno que lo leyó, y al motor llega antes de su respuesta', () => {
  const filas = [fila('user', 'A', 0), fila('user', 'nota', 1, { injectedInto: 'A' }), fila('assistant', 'A', 5, {}, 0),
    fila('user', 'B', 6), fila('user', 'nota2', 7, { injectedInto: 'B' }), fila('assistant', 'B', 9, {}, 6)]
  const p = planDeCopia(filas, 'A')
  assert.deepEqual(ids(p), ['u-A', 'u-nota', 'a-A'])
  assert.ok(p.ok)
  assert.deepEqual(mensajesParaMotor(p.filas).map(m => m.content), ['user A', 'user nota', 'assistant A'])
})

test('un mensaje copiado de otra conversación (sin turno) se ubica por su id, con su respuesta', () => {
  const filas = [fila('user', undefined, 0), fila('assistant', undefined, 1), fila('user', undefined, 2), fila('assistant', undefined, 3), ...par('Z', 10)]
  assert.deepEqual(ids(planDeCopia(filas, 'u-0')), ['u-0', 'a-1'])
  assert.deepEqual(ids(planDeCopia(filas, 'a-3')), ['u-0', 'a-1', 'u-2', 'a-3'])
})

test('un turno ajeno o sin respuesta guardada se rechaza, nunca cae a copiar todo', () => {
  assert.deepEqual(planDeCopia(editada, 'de-otra-conversacion'), { ok: false, motivo: 'no_encontrado' })
  assert.deepEqual(planDeCopia([...par('A', 0), fila('user', 'B', 10)], 'B'), { ok: false, motivo: 'sin_respuesta' })
})

test('la copia no arrastra el vínculo de edición: en ella solo existe la versión elegida', () => {
  const copia = mensajeParaCopia(editada.find(f => f.id === 'u-B2')!, 'nueva')
  assert.deepEqual(copia.metadata, { startedAt: T0 + 30 * 60_000 })
})

test('los adjuntos se nombran para el motor', () => {
  const [u, a] = par('A', 0)
  assert.deepEqual(mensajesParaMotor([{ ...u, image_url: 'https://x/a.png' }, a])[0], { role: 'user', content: 'user A', adjuntos: 'https://x/a.png' })
})
