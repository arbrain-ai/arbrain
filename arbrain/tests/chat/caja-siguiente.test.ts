import test from 'node:test'
import assert from 'node:assert/strict'
import { cajaSiguienteDe, recomendadaDe } from '../../src/features/chat/lib/caja-siguiente.ts'

const msg = (input: unknown, extra: Record<string, unknown> = {}) => ({
  role: 'assistant' as const,
  toolCalls: [{ toolId: 't1', toolName: 'Bash', status: 'done' as const }, { toolId: 't2', toolName: 'mcp__cabina__siguiente', status: 'done' as const }],
  toolInputs: { t1: '{"command":"ls"}', t2: typeof input === 'string' ? input : JSON.stringify(input) },
  ...extra,
})

test('lee la caja del input de siguiente y deja una sola recomendada', () => {
  const caja = cajaSiguienteDe(msg({ resumen: 'Arreglé la alarma.', pregunta: '¿Lo instalo?', opciones: [
    { etiqueta: 'Sí, instálalo', mensaje: 'Va, instálalo en reposo', recomendada: true },
    { etiqueta: 'Mañana', recomendada: true },
    { etiqueta: '' },
  ] }))
  assert.ok(caja)
  assert.equal(caja.pregunta, '¿Lo instalo?')
  assert.equal(caja.opciones.length, 2, 'la etiqueta vacía no entra')
  assert.deepEqual(caja.opciones.map(o => o.recomendada), [true, false])
  assert.equal(caja.opciones[1].mensaje, 'Mañana', 'sin mensaje se envía la etiqueta')
  assert.equal(recomendadaDe(caja)?.mensaje, 'Va, instálalo en reposo')
})

test('no pinta caja sin pregunta, sin opciones, con input roto, con error o en mensajes de Daniel', () => {
  assert.equal(cajaSiguienteDe(msg({ opciones: [{ etiqueta: 'a' }] })), null)
  assert.equal(cajaSiguienteDe(msg({ pregunta: '¿?', opciones: [] })), null)
  assert.equal(cajaSiguienteDe(msg('{"pregunta":"¿a?","opc')), null)
  assert.equal(cajaSiguienteDe(msg({ pregunta: '¿a?', opciones: [{ etiqueta: 'b' }] }, { toolOutputs: { t2: { content: 'x', isError: true } } })), null)
  assert.equal(cajaSiguienteDe({ ...msg({ pregunta: '¿a?', opciones: [{ etiqueta: 'b' }] }), role: 'user' as const }), null)
  assert.equal(cajaSiguienteDe(undefined), null)
})

test('acepta el nombre de Codex y corta a tres opciones', () => {
  const m = { role: 'assistant' as const, toolCalls: [{ toolId: 'c', toolName: 'cabina_siguiente', status: 'done' as const }],
    toolInputs: { c: JSON.stringify({ pregunta: '¿Cuál?', opciones: ['a', 'b', 'c', 'd'].map(etiqueta => ({ etiqueta })) }) } }
  const caja = cajaSiguienteDe(m)
  assert.equal(caja?.opciones.length, 3)
  assert.equal(recomendadaDe(caja), null)
})
