// Edición versionada (22 dic 2026): qué rama se ve, qué se guarda y qué pasa cuando la edición no entra al motor.
import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { proyectarVersiones } from '../../src/features/chat/lib/versiones-mensaje'
import { fundirGuardado, mensajeDesdeFila, mensajeGuardado, normalizarDetenido, restoreTurnPair } from '../../src/features/chat/lib/durable-recovery'
import type { ChatMessage } from '../../src/features/chat/hooks/useChat'

let reloj = 0
const user = (turnId: string, editTurnId?: string, extra: Partial<ChatMessage> = {}): ChatMessage =>
  ({ id: `u-${turnId}`, role: 'user', content: 'mismo texto', timestamp: new Date(++reloj * 1000), metadata: { turnId, ...(editTurnId ? { editTurnId } : {}) }, ...extra })
const levy = (turnId: string, extra: Partial<ChatMessage> = {}): ChatMessage =>
  ({ id: `a-${turnId}`, role: 'assistant', content: `r-${turnId}`, timestamp: new Date(++reloj * 1000), metadata: { turnId }, ...extra })
const par = (turnId: string, editTurnId?: string) => [user(turnId, editTurnId), levy(turnId)]
const ve = (m: ChatMessage[], s: Record<string, string> = {}) => proyectarVersiones(m, s).visibles.filter(x => x.role === 'user').map(x => x.metadata!.turnId)

test('sin ediciones devuelve la misma lista', () => {
  const m = [...par('a'), ...par('b')]
  const p = proyectarVersiones(m, {})
  assert.equal(p.visibles, m)
  assert.equal(p.versiones.size, 0)
  assert.equal(p.historica, false)
})

test('la última por defecto; la anterior vuelve con su continuación; no muta los mensajes', () => {
  const m = [...par('a'), ...par('b'), ...par('c'), ...par('b2', 'b'), ...par('d')]
  const copia = structuredClone(m)
  assert.deepEqual(ve(m), ['a', 'b2', 'd'])
  assert.equal(proyectarVersiones(m, {}).historica, false)
  const p = proyectarVersiones(m, { b: 'b' })
  assert.deepEqual(p.visibles.map(x => x.id), ['u-a', 'a-a', 'u-b', 'a-b', 'u-c', 'a-c'])
  assert.equal(p.historica, true)
  assert.deepEqual(p.versiones.get('b'), { ids: ['b', 'b2'], indice: 0, raiz: 'b' })
  assert.deepEqual(p.versiones.get('b2'), { ids: ['b', 'b2'], indice: 1, raiz: 'b' })
  assert.deepEqual(m, copia)
  assert.ok(p.visibles.every(x => m.includes(x)))
})

test('editar una edición sigue en el mismo grupo y una selección inválida cae a la última', () => {
  const m = [...par('a'), ...par('a2', 'a'), ...par('a3', 'a2')]
  assert.deepEqual(proyectarVersiones(m, {}).versiones.get('a3'), { ids: ['a', 'a2', 'a3'], indice: 2, raiz: 'a' })
  assert.deepEqual(ve(m, { a: 'a2' }), ['a2'])
  assert.deepEqual(ve(m, { a: 'no-existe' }), ['a3'])
})

test('anidado: cada rama recuerda sus propias versiones', () => {
  const m = [...par('a'), ...par('b'), ...par('b2', 'b'), ...par('c'), ...par('a2', 'a'), ...par('d')]
  assert.deepEqual(ve(m), ['a2', 'd'])
  assert.deepEqual(ve(m, { a: 'a' }), ['a', 'b2', 'c'])
  assert.deepEqual(ve(m, { a: 'a', b: 'b' }), ['a', 'b'])
})

test('editar desde una versión anterior deja esa rama como la vigente, también al recargar', () => {
  const m = [...par('a'), ...par('b'), ...par('a2', 'a'), ...par('b2', 'b')]
  assert.deepEqual(ve(m), ['a', 'b2'])
  assert.equal(proyectarVersiones(m, {}).historica, false)
  assert.equal(proyectarVersiones(m, { a: 'a2' }).historica, true)
})

test('un texto igual sin vínculo nunca se toma por edición; un vínculo circular no se cuelga', () => {
  assert.deepEqual(ve([...par('a'), ...par('b'), ...par('b2', 'b'), ...par('igual')]), ['a', 'b2', 'igual'])
  assert.deepEqual(ve([...par('x', 'x')]), ['x'])
  assert.equal(proyectarVersiones([...par('x', 'y'), ...par('y', 'x')], {}).visibles.length > 0, true)
})

test('lo inyectado y lo que no trae identidad se van con su rama', () => {
  const a = par('a'), b = par('b')
  const nota = user('nota', undefined, { metadata: { turnId: 'nota', injectedInto: 'b' } })
  const suelto: ChatMessage = { id: 'cron', role: 'assistant', content: 'aviso', timestamp: new Date(++reloj * 1000) }
  const m = [...a, b[0], nota, b[1], suelto, ...par('b2', 'b')]
  assert.deepEqual(proyectarVersiones(m, {}).visibles.map(x => x.id), ['u-a', 'a-a', 'u-b2', 'a-b2'])
  assert.deepEqual(proyectarVersiones(m, { b: 'b' }).visibles.map(x => x.id), ['u-a', 'a-a', 'u-b', 'u-nota', 'a-b', 'cron'])
})

test('original sin cargar: su rama no se filtra, se pide, y al llegar la página el grupo se completa', () => {
  const original = par('a'), cola = [...par('b'), ...par('a2', 'a'), ...par('a3', 'a')]
  const p = proyectarVersiones(cola, {})
  assert.deepEqual(p.faltantes, ['a'])
  assert.deepEqual(ve(cola), ['a3'])
  assert.deepEqual(ve(cola, { a: 'a' }), ['b'])
  assert.equal(proyectarVersiones(cola, { a: 'a' }).historica, true)
  // Ya no hay páginas: ese original no existe, así que no se esconde historial por él.
  assert.deepEqual(proyectarVersiones(cola, {}, { historialCompleto: true }).visibles.filter(x => x.role === 'user').map(x => x.metadata!.turnId), ['b', 'a3'])
  assert.deepEqual(p.versiones.get('a3'), { ids: ['a2', 'a3'], indice: 1, raiz: 'a' })
  const todo = proyectarVersiones([...original, ...cola], {})
  assert.deepEqual(todo.faltantes, [])
  assert.deepEqual(ve([...original, ...cola]), ['a3'])
  assert.deepEqual(todo.versiones.get('a')!.ids, ['a', 'a2', 'a3'])
})

test('cada corte de página muestra la misma rama que el historial completo, sin filas de otra', () => {
  const m = [...par('a'), ...par('b'), ...par('c'), ...par('c2', 'c'), ...par('d'), ...par('b2', 'b'), ...par('e'), ...par('e2', 'e'), ...par('f'), ...par('a2', 'a'), ...par('g')]
  const casos = [m, m.slice(0, -4), m.slice(0, 10)] // hasta g · antes de editar «a» · solo la primera edición
  for (const todo of casos) {
    const completa = new Set(proyectarVersiones(todo, {}).visibles)
    for (let corte = 0; corte < todo.length; corte++) {
      const pagina = todo.slice(corte)
      const p = proyectarVersiones(pagina, {})
      assert.deepEqual(p.visibles.map(x => x.id), pagina.filter(x => completa.has(x)).map(x => x.id), `corte ${corte} de ${todo.length}`)
      assert.equal(p.historica, false)
    }
  }
})

test('edición rechazada: el original sigue, el intento queda con su texto y su error, y el hilo continúa', () => {
  const casos: Partial<ChatMessage>[] = [
    { content: 'No se pudo confirmar el turno original.', error: true }, // HTTP del envío
    { content: 'x', diagnostic: 'x', error: true, terminalStatus: 'failed' }, // en vivo
    { content: 'x', diagnostic: 'x', error: true, terminalStatus: 'failed', metadata: { turnId: 'b2', terminalStatus: 'failed', runtimeSnapshot: { status: 'failed', text: '', error: 'x' } } }, // recargada
    { content: '', sinAceptar: true }, // borrador en el dispositivo
    { content: '', terminalStatus: 'interrupted' }, // detenida antes de iniciar
  ]
  for (const caso of casos) {
    const m = [...par('a'), ...par('b'), ...par('c'), user('b2', 'b'), levy('b2', caso)]
    const p = proyectarVersiones(m, {})
    assert.deepEqual(p.visibles, m, JSON.stringify(caso))
    assert.equal(p.versiones.size, 0)
    assert.equal(p.historica, false)
    assert.deepEqual(ve([...m, ...par('d')]), ['a', 'b', 'c', 'b2', 'd'])
    // Reintento, sobre el original o sobre el intento fallido: ahora sí sustituye.
    assert.deepEqual(ve([...m, ...par('b3', 'b')]), ['a', 'b3'])
    assert.deepEqual(ve([...m, ...par('b3', 'b2')]), ['a', 'b3'])
  }
})

test('recargar con la edición guardada y sin respuesta: original a la vista; al reengancharse, sustituye', () => {
  const m = [...par('a'), ...par('b'), user('a2', 'a')]
  assert.deepEqual(ve(m), ['a', 'b', 'a2'])
  const vivo = restoreTurnPair(m, { turnId: 'a2', userMessage: 'mismo texto', protocol: 'durable-v1' }, 'viva', 'tmp')
  assert.deepEqual(ve(vivo), ['a2'])
  assert.equal(vivo.find(x => x.id === 'u-a2')!.metadata!.editTurnId, 'a')
})

test('reenganche en otro aparato, sin la fila: el vínculo llega por resume_meta', () => {
  const vivo = restoreTurnPair([...par('a')], { turnId: 'a2', editTurnId: 'a', userMessage: 'z', protocol: 'durable-v1' }, 'viva', 'tmp')
  assert.equal(vivo.find(x => x.id === 'tmp')!.metadata!.editTurnId, 'a')
  assert.deepEqual(ve(vivo), ['a2'])
})

test('un borrador aceptado después deja de estar pendiente', () => {
  const m = [...par('a'), user('a2', 'a'), levy('a2', { content: '', sinAceptar: true })]
  assert.deepEqual(ve(m), ['a', 'a2'])
  const vivo = restoreTurnPair(m, { turnId: 'a2', userMessage: 'z', protocol: 'durable-v1' }, 'viva', 'tmp').map(x => ({ ...x, streaming: false }))
  assert.deepEqual(ve(vivo), ['a2'])
})

test('detenida o fallida a media respuesta: es una versión real con lo que alcanzó a escribir', () => {
  for (const extra of [{ terminalStatus: 'interrupted' }, { error: true, diagnostic: 'se cayó', terminalStatus: 'failed' }] as Partial<ChatMessage>[])
    assert.deepEqual(ve([...par('a'), user('a2', 'a'), levy('a2', { content: 'media resp', ...extra })]), ['a2'])
})

test('detenido sin escribir nada: diagnóstico, nunca una respuesta de Levy (también filas viejas)', () => {
  const g = mensajeGuardado({ status: 'interrupted', text: '' }, 'Turno interrumpido.')
  assert.equal(g.content, '')
  assert.equal(g.diagnostic, 'Turno interrumpido.')
  assert.equal(mensajeGuardado({ status: 'interrupted', text: 'parcial' }, 'parcial').content, 'parcial')
})

test('fila vieja «Turno interrumpido.»: un solo aviso al cargar y en vivo, sin mutar la fila ni inventar vínculos', () => {
  const AVISO = 'Turno interrumpido.'
  const fila = (metadata: object, content = AVISO, role: 'user' | 'assistant' = 'assistant') =>
    ({ id: 'x', role, content, created_at: '2026-12-01T00:00:00Z', metadata: { turnId: 't', ...metadata } }) as Parameters<typeof mensajeDesdeFila>[0]
  const vacias = [{}, { runtimeSnapshot: { status: 'interrupted' } }, { runtimeSnapshot: { status: 'interrupted', text: '' } }, { runtimeSnapshot: { status: 'running', text: '' } }]
  for (const extra of vacias) {
    const f = fila({ terminalStatus: 'interrupted', ...extra }), copia = structuredClone(f)
    const m = mensajeDesdeFila(f)
    assert.deepEqual([m.content, m.diagnostic, m.terminalStatus], ['', AVISO, 'interrupted'], JSON.stringify(extra))
    assert.deepEqual(f, copia)
    assert.equal(m.metadata!.editTurnId, undefined)
    const entrante: ChatMessage = { id: 'x', role: 'assistant', content: AVISO, timestamp: new Date(), metadata: f.metadata }
    assert.deepEqual([normalizarDetenido(entrante).content, entrante.content], ['', AVISO])
    const conParcial = fundirGuardado(levy('t', { content: 'media resp' }), entrante, false)
    assert.deepEqual([conParcial.id, conParcial.content, conParcial.diagnostic], ['a-t', 'media resp', AVISO])
    assert.equal(fundirGuardado(levy('t', { content: AVISO }), entrante, false).content, '')
  }
  const parcial = mensajeDesdeFila(fila({ terminalStatus: 'interrupted', runtimeSnapshot: { status: 'interrupted', text: 'lo que alcanzó' } }))
  assert.deepEqual([parcial.content, parcial.diagnostic], ['lo que alcanzó', undefined])
  const error = mensajeDesdeFila(fila({ terminalStatus: 'interrupted', error: 'El Mac se reinició' }))
  assert.deepEqual([error.content, error.diagnostic], ['', 'El Mac se reinició'])
  // Lo que no cumple las dos condiciones no se toca.
  for (const f of [fila({ terminalStatus: 'completed' }), fila({}), fila({ terminalStatus: 'interrupted' }, `Dije: ${AVISO}`), fila({ terminalStatus: 'interrupted' }, AVISO, 'user'), fila({ terminalStatus: 'failed', error: 'x' }, 'x')])
    assert.equal(mensajeDesdeFila(f).content, f.content)
})

test('ruta complete real sobre una base temporal: guarda, completa y no pisa el vínculo', async () => {
  const antes = { ...process.env }
  Object.assign(process.env, { ARBRAIN_EDICION: 'cliente', ARBRAIN_DATA_DIR: mkdtempSync(join(tmpdir(), 'versiones-')), OPENCLAW_GATEWAY_TOKEN: 'prueba', DISABLE_CHAT_PUSH: 'true' })
  try {
    const { POST } = await import('../../src/app/api/chat/complete/route')
    const { createServiceClient } = await import('../../src/lib/supabase/service')
    const { NextRequest } = await import('next/server')
    const db = createServiceClient()
    const s = 'sesion'
    await db.from('chat_sessions').insert({ id: s, title: 't' })
    const llamar = async (body: object) => {
      const r = await POST(new NextRequest('http://localhost/api/chat/complete', { method: 'POST', headers: { Authorization: 'Bearer prueba' }, body: JSON.stringify({ chatSessionId: s, userMessage: 'hola', assistantMessage: 'ok', terminalStatus: 'completed', runtimeSnapshot: { status: 'completed', text: 'ok' }, ...body }) }))
      assert.equal(r.status, 200, await r.clone().text())
    }
    const fila = async (turnId: string, role: string) => (await db.from('chat_messages').select('*').eq('session_id', s).eq('metadata->>turnId', turnId).eq('role', role)).data![0]
    await llamar({ turnId: 'n1', editTurnId: 'o' })
    assert.equal((await fila('n1', 'user')).metadata.editTurnId, 'o')
    assert.equal((await fila('n1', 'assistant')).metadata.editTurnId, undefined)
    await db.from('chat_messages').insert({ session_id: s, role: 'user', content: 'hola', metadata: { turnId: 'n2', source: 'x' } })
    await llamar({ turnId: 'n2', editTurnId: 'o' })
    assert.deepEqual((await fila('n2', 'user')).metadata, { turnId: 'n2', source: 'x', editTurnId: 'o' })
    await db.from('chat_messages').insert({ session_id: s, role: 'user', content: 'hola', metadata: { turnId: 'n3', editTurnId: 'o' } })
    await llamar({ turnId: 'n3', editTurnId: 'otro' })
    assert.equal((await fila('n3', 'user')).metadata.editTurnId, 'o')
    await llamar({ turnId: 'n4', assistantMessage: '', terminalStatus: 'interrupted', runtimeSnapshot: { status: 'interrupted', text: '' } })
    assert.equal((await fila('n4', 'assistant')).content, '')
    assert.equal((await fila('n4', 'user')).metadata.editTurnId, undefined)
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in antes)) delete process.env[k]
    Object.assign(process.env, antes)
  }
})
