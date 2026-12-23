import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { lineaViva, plegarTurno } from '../../src/features/chat/lib/rastro'
import { mostrarLineaFija, registroPublico } from '../../src/features/chat/lib/turno-vivo'
import { snapshotMessage } from '../../src/features/chat/lib/durable-recovery'
import { fijarIdiomaPrueba } from '../../src/shared/i18n/tr'
import type { ChatMessage } from '../../src/features/chat/hooks/useChat'

test('la fija solo sustituye a una línea que ya salió de la vista', () => {
  for (const vivo of [true, false]) for (const lineaVivaALaVista of [true, false, null]) {
    assert.equal(mostrarLineaFija({ vivo, lineaVivaALaVista }), vivo && lineaVivaALaVista === false)
  }
})

test('reenganche con acciones paralelas y llaves reordenadas, fallo y tiempos reales', () => {
  const msg: ChatMessage = { id: 'a', role: 'assistant', timestamp: new Date(), content: '', streaming: true,
    ...snapshotMessage({ tools: {
      a: { name: 'ViewImage', orden: 2 },
      b: { name: 'Bash', orden: 1, input: '{"command":"git status"}' },
      c: { name: 'Bash', orden: 0, result: '', status: 'completed', error: true, durationMs: 0 },
    } }) }
  const pasos = registroPublico(plegarTurno(msg).trabajo, true)
  assert.deepEqual(pasos.map(p => p.id), ['c', 'b', 'a'])
  assert.deepEqual(pasos.map(p => p.estado), ['error', 'corriendo', 'corriendo'])
  assert.deepEqual(pasos.map(p => p.duracion), ['0 ms', undefined, undefined])
  assert.equal(lineaViva(msg, pasos), 'Revisando una imagen')
  msg.toolOutputs!.a = { content: '', durationMs: 1400 }
  assert.equal(lineaViva(msg), 'Revisando el repositorio')
  const fin = registroPublico(plegarTurno(msg).trabajo, false)
  assert.equal(fin[1].situacion, 'Sin confirmar')
  assert.equal(fin[2].duracion, '1.4 s')
})

test('dos llamadas del mismo grupo, repetición y denegación antes del cierre', () => {
  const msg: ChatMessage = { id: 'a', role: 'assistant', timestamp: new Date(), content: '', streaming: true,
    toolCalls: ['Read', 'Grep', 'Grep'].map((toolName, i) => ({ toolId: i ? 'b' : 'a', toolName, status: 'running' })) }
  assert.equal(lineaViva(msg), 'Buscando en el código')
  msg.toolOutputs = { b: { kind: 'denied', content: '' } }
  const pasos = registroPublico(plegarTurno(msg).trabajo, true)
  assert.equal(pasos.length, 2)
  assert.equal(pasos[1].situacion, 'denegada')
  assert.equal(lineaViva(msg, pasos), 'Leyendo archivos')
})

test('inglés también durante la recuperación y la espera de decisión', () => {
  fijarIdiomaPrueba('en')
  try {
    const msg: ChatMessage = { id: 'a', role: 'assistant', timestamp: new Date(), content: '',
      ...snapshotMessage({ tools: { a: { name: 'ViewImage' }, b: { name: 'Edit', error: true, result: 'x' } } }) }
    const pasos = registroPublico(plegarTurno(msg).trabajo, true)
    assert.equal(lineaViva(msg, pasos), 'Reviewing an image')
    assert.deepEqual(pasos.map(p => p.situacion), ['In progress', 'Failed'])
    assert.equal(lineaViva({ ...msg, questionPrompts: [{ requestId: 'q', questions: [], status: 'pending' }] }), 'Waiting for your answer')
  } finally { fijarIdiomaPrueba(null) }
})
