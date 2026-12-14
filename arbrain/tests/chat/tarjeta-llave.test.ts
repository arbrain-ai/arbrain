import test from 'node:test'
import assert from 'node:assert/strict'
import { cuerpoGuardar, problemaDelValor, tarjetasLlaveDe } from '../../src/features/chat/lib/tarjeta-llave.ts'

const INPUT = { nombre: 'STRIPE_SECRET_KEY', etiqueta: 'Llave secreta de Stripe', para: 'Cobrar las reservas', archivo: 'mi-app/.env.local' }
const msg = (status: 'running' | 'done', salida?: { content: string; isError?: boolean }, input: unknown = INPUT) => ({
  role: 'assistant' as const,
  toolCalls: [{ toolId: 't1', toolName: 'Bash', status: 'done' as const }, { toolId: 't2', toolName: 'mcp__cabina__pedir_llave', status }],
  toolInputs: { t1: '{"command":"ls"}', t2: typeof input === 'string' ? input : JSON.stringify(input) },
  ...(salida ? { toolOutputs: { t2: salida } } : {}),
})

test('mientras Levy espera, pinta la tarjeta con etiqueta, para y archivo', () => {
  const [t, ...resto] = tarjetasLlaveDe(msg('running'))
  assert.equal(resto.length, 0)
  assert.deepEqual(t, { toolId: 't2', ...INPUT, estado: 'esperando' })
})

test('el resultado decide el estado: guardada, abierta (Levy dejó de esperar) o no guardada', () => {
  assert.equal(tarjetasLlaveDe(msg('done', { content: 'Guardada en STRIPE_SECRET_KEY (mi-app/.env.local, …)' }))[0].estado, 'guardada')
  assert.equal(tarjetasLlaveDe(msg('done', { content: 'Sigue esperando STRIPE_SECRET_KEY: la tarjeta sigue abierta…', isError: true }))[0].estado, 'abierta')
  assert.equal(tarjetasLlaveDe(msg('done', { content: 'No la guardó: la persona prefirió…', isError: true }))[0].estado, 'no-guardada')
})

test('sin tarjeta: input a medias, nombre inválido, rechazo del servidor o mensaje de la persona', () => {
  assert.deepEqual(tarjetasLlaveDe(msg('running', undefined, '{"nombre":"STRI')), [])
  assert.deepEqual(tarjetasLlaveDe(msg('running', undefined, { ...INPUT, nombre: 'stripe' })), [])
  assert.deepEqual(tarjetasLlaveDe(msg('done', { content: 'archivo no puede salir del proyecto (..).', isError: true })), [])
  assert.deepEqual(tarjetasLlaveDe({ ...msg('running'), role: 'user' as const }), [])
  assert.deepEqual(tarjetasLlaveDe(undefined), [])
})

test('acepta el nombre de Codex y default .env; la etiqueta vacía cae al nombre', () => {
  const m = { role: 'assistant' as const, toolCalls: [{ toolId: 'c', toolName: 'cabina_pedir_llave', status: 'running' as const }], toolInputs: { c: JSON.stringify({ nombre: 'OPENAI_API_KEY', para: 'x' }) } }
  assert.deepEqual(tarjetasLlaveDe(m)[0], { toolId: 'c', nombre: 'OPENAI_API_KEY', etiqueta: 'OPENAI_API_KEY', para: 'x', archivo: '.env', estado: 'esperando' })
})

test('el valor se valida antes de enviarlo y nunca entra en la tarjeta', () => {
  assert.equal(problemaDelValor('   '), 'vacio')
  assert.equal(problemaDelValor('a\nb'), 'lineas')
  assert.equal(problemaDelValor('x'.repeat(8001)), 'largo')
  assert.equal(problemaDelValor(' sk_live_1 '), null)
  assert.deepEqual(cuerpoGuardar('conv-1', 'STRIPE_SECRET_KEY', ' sk_live_1 '), { accion: 'guardar', conversacion: 'conv-1', nombre: 'STRIPE_SECRET_KEY', valor: 'sk_live_1' })
  for (const t of tarjetasLlaveDe(msg('running'))) assert.ok(!('valor' in t))
})
