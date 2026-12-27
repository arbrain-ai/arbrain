// Ruta /fork real sobre una base temporal y un daemon falso: dueño, recorte, idempotencia y nada a medias.
import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import Module, { createRequire } from 'node:module'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// `server-only` solo existe dentro de Next: aquí es un módulo vacío.
const interno = Module as unknown as { _load: (id: string, ...r: unknown[]) => unknown }
const cargar = interno._load
interno._load = (id, ...r) => id === 'server-only' ? {} : cargar(id, ...r)

const ORIGEN = '44444444-4444-4444-8444-444444444444'
const AJENA = '55555555-5555-4555-8555-555555555555'
const COPIA = '22222222-2222-4222-8222-222222222222'
const SECRETO = 'x'.repeat(40)

test('crear conversación desde aquí: la ruta real', async () => {
  const antes = { ...process.env }, fetchReal = globalThis.fetch
  Object.assign(process.env, { ARBRAIN_EDICION: 'cliente', ARBRAIN_DATA_DIR: mkdtempSync(join(tmpdir(), 'bifurcar-')), OPENCLAW_GATEWAY_TOKEN: 'prueba',
    MISSION_CONTROL_DESKTOP_EMBED: '1', ARBRAIN_DESKTOP_SECRET: SECRETO, CLAUDECLAW_URL: 'http://127.0.0.1:9' })
  const nextHeaders = createRequire(import.meta.url)('next/headers') as Record<string, unknown>
  let cookie = SECRETO
  nextHeaders.headers = async () => new Headers({ host: 'localhost:3000' })
  nextHeaders.cookies = async () => ({ get: () => ({ value: cookie }), getAll: () => [] })
  const pedidos: Array<Record<string, any>> = []
  let responder = () => Response.json({ engine: 'claude', contexto: 'nativo', reused: false })
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url)
    if (u.endsWith('/health')) return Response.json({ ok: true })
    if (!u.endsWith('/chat/fork')) throw new Error(`red no esperada: ${u}`)
    pedidos.push(JSON.parse(String(init?.body)))
    return responder()
  }) as typeof fetch
  try {
    const { POST } = await import('../../src/app/api/chat/sessions/[sessionId]/fork/route')
    const { createServiceClient } = await import('../../src/lib/supabase/service')
    const { LOCAL_DESKTOP_USER_ID } = await import('../../src/lib/desktop-auth')
    const db = createServiceClient()
    const llamar = async (id: string, body: object) => {
      const r = await POST(new Request(`http://localhost/api/chat/sessions/${id}/fork`, { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ sessionId: id }) })
      return { status: r.status, body: await r.json() as Record<string, any> }
    }
    const filas = async (id: string) => (await db.from('chat_messages').select('*').eq('session_id', id).order('created_at', { ascending: true }).order('role', { ascending: false })).data as Array<Record<string, any>>
    await db.from('chat_sessions').insert([{ id: ORIGEN, title: 'Plan', profile_id: LOCAL_DESKTOP_USER_ID }, { id: AJENA, title: 'Ajena', profile_id: '99999999-9999-4999-8999-999999999999' }])
    let min = 0
    const par = (sesion: string, turnId: string, editTurnId?: string) => (['user', 'assistant'] as const).map(role => ({ session_id: sesion, role, content: `${role} ${turnId}`,
      created_at: new Date(Date.parse('2026-12-22T10:00:00Z') + ++min * 60_000).toISOString(), metadata: { turnId, ...(role === 'user' && editTurnId ? { editTurnId } : {}) } }))
    for (const f of [...par(ORIGEN, 'A'), ...par(ORIGEN, 'B'), ...par(ORIGEN, 'C'), ...par(ORIGEN, 'B2', 'B'), ...par(ORIGEN, 'D'), ...par(AJENA, 'Z')]) {
      const { error } = await db.from('chat_messages').insert(f); assert.equal(error, null)
    }
    const original = JSON.stringify(await filas(ORIGEN))

    // Dueño e hilo: ni una conversación ajena, ni un turno ajeno, ni un punto mal formado llegan al motor.
    assert.equal((await llamar(AJENA, { hastaTurnId: 'Z' })).status, 404)
    assert.equal((await llamar(ORIGEN, { hastaTurnId: 'Z' })).status, 404)
    for (const malo of ['', '  ', 7, null]) assert.equal((await llamar(ORIGEN, { hastaTurnId: malo })).status, 400)
    cookie = 'otra'; assert.equal((await llamar(ORIGEN, { hastaTurnId: 'A' })).status, 401); cookie = SECRETO
    assert.equal(pedidos.length, 0)

    // El motor rechaza: no queda copia.
    responder = () => Response.json({ error: 'no se puede' }, { status: 409 })
    assert.equal((await llamar(ORIGEN, { forkId: COPIA, hastaTurnId: 'C' })).status, 409)
    assert.equal((await db.from('chat_sessions').select('id').eq('id', COPIA)).data!.length, 0)

    // Rama histórica (C colgaba de B, ya sustituido por B2).
    responder = () => Response.json({ engine: 'claude', contexto: 'semilla', reused: false })
    const r = await llamar(ORIGEN, { forkId: COPIA, hastaTurnId: 'C' })
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.deepEqual([r.body.session.id, r.body.contextoMotor, r.body.contexto], [COPIA, true, 'semilla'])
    const esperado = ['user A', 'assistant A', 'user B', 'assistant B', 'user C', 'assistant C']
    assert.deepEqual((await filas(COPIA)).map(f => f.content), esperado)
    assert.deepEqual([pedidos.at(-1)!.hastaTurnId, pedidos.at(-1)!.mensajes.map((m: { content: string }) => m.content)], ['C', esperado])
    assert.ok((await filas(COPIA)).every(f => !f.metadata?.turnId && !f.metadata?.editTurnId))

    // Reintento con el mismo id: la misma copia, sin duplicar mensajes.
    const otra = await llamar(ORIGEN, { forkId: COPIA, hastaTurnId: 'C' })
    assert.deepEqual([otra.status, otra.body.reused], [200, true])
    assert.equal((await filas(COPIA)).length, 6)

    // Bifurcar completa: solo la versión vigente, y el motor recibe el mismo final.
    const completa = await llamar(ORIGEN, {})
    assert.deepEqual((await filas(completa.body.session.id)).map(f => f.content), ['user A', 'assistant A', 'user B2', 'assistant B2', 'user D', 'assistant D'])
    assert.equal(pedidos.at(-1)!.hastaTurnId, 'D')
    assert.equal(JSON.stringify(await filas(ORIGEN)), original)
  } finally {
    globalThis.fetch = fetchReal
    for (const k of Object.keys(process.env)) if (!(k in antes)) delete process.env[k]
    Object.assign(process.env, antes)
  }
})
