import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { catalogoDeUso, leerCuenta } from '../../src/features/uso/lecturas'
import { CUENTAS_USO } from '../../src/features/uso/vista-uso'

const codex = {
  account: 'codex', engine: 'codex', source: 'codex-rate-limits', observedAt: '2026-12-19T00:00:00Z',
  available: true, windows: [{ id: 'codex:primary', label: 'Semanal', percent: 0 }],
}

test('cuatro peticiones independientes, sin caché, sin exponer errores del proceso', async t => {
  const signal = new AbortController().signal
  t.mock.method(globalThis, 'fetch', async (url: string, op: RequestInit) => {
    assert.equal(op.cache, 'no-store')
    assert.equal(op.signal, signal)
    const account = new URL(url, 'https://demo.invalid').searchParams.get('account')
    if (account === 'default') throw new Error('privado')
    if (account === 'bro') return Response.json({ error: 'privado' }, { status: 403 })
    if (account === 'yt') return Response.json({ ...codex, account, available: false, windows: [], reason: 'privado' })
    return Response.json(codex)
  })
  const datos = await Promise.all(CUENTAS_USO.map(id => leerCuenta(id, signal)))
  assert.doesNotMatch(JSON.stringify(datos), /privado/)
  const [principal, otra, c, yt] = datos
  assert.ok(principal && 'error' in principal)
  assert.deepEqual(otra, { oculto: true })
  assert.ok(c && 'limits' in c && c.limits.windows[0].percent === 0)
  assert.ok(yt && 'limits' in yt && !yt.limits.available && yt.limits.account === 'yt')
})

test('rechaza éxito de otra cuenta, motor, fuente o contrato y oculta sesión vencida', async t => {
  for (const cambio of [{account:'yt'}, {engine:'claude'}, {engine:undefined}, {source:'claude-usage'}, {windows: {}}]) {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ ...codex, ...cambio }))
    const r = await leerCuenta('codex', new AbortController().signal)
    assert.ok(r && 'error' in r)
    t.mock.restoreAll()
  }
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 401 }))
  assert.deepEqual(await leerCuenta('yt', new AbortController().signal), { oculto: true })
})

test('alias por espacio y arnés sin retener correo, datos de API o estado privado', () => {
  const fuente = { facturacion: 'suscripcion', harness: 'codex', estado: { conectado: true, detalle: 'privado@example.invalid' } }
  const d = catalogoDeUso({ consultadoEn: codex.observedAt, proveedores: [
    { ...fuente, cuenta: 'yt', id: 'b', alias: 'canal', mismaCuentaQue: 'a' },
    { ...fuente, cuenta: 'codex', id: 'a', alias: 'canal', mismaCuentaQue: 'b' },
    { ...fuente, cuenta: 'bro', alias: 'privado' },
    { ...fuente, cuenta: 'default', harness: 'claude', alias: 'privado@example.invalid' },
    { ...fuente, cuenta: 'deepseek', facturacion: 'por-uso', alias: 'privado' },
    { ...fuente, cuenta: 'antigravity', harness: 'antigravity', estado: { conectado: true, plan: 'Gemini 77 % semanal' } },
  ] })!
  assert.deepEqual(d.identidades.yt, { alias: 'canal', compartida: 'codex' })
  assert.deepEqual(d.identidades.codex, { alias: 'canal', compartida: 'yt' })
  assert.equal(d.identidades.bro, undefined)
  assert.equal(d.antigravity?.restante, 'Gemini 77 % semanal')
  assert.doesNotMatch(JSON.stringify(d), /privado|deepseek|@/)
})
