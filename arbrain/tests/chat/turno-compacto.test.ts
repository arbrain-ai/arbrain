import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Module from 'node:module'
import { plegarTurno } from '../../src/features/chat/lib/rastro'
import { actividadPublica, registroPublico } from '../../src/features/chat/lib/turno-vivo'
import type { ChatMessage } from '../../src/features/chat/hooks/useChat'

;(Module as unknown as { _extensions: Record<string, (m: { exports: unknown }) => void> })._extensions['.css'] = m => {
  m.exports = new Proxy({}, { get: (_, k) => k === '__esModule' ? false : String(k) })
}
const panel = import('../../src/features/chat/components/ChatPanel')
const pintar = async (msg: ChatMessage) => renderToStaticMarkup(createElement((await panel).MessageBubble, { msg }))
const base: ChatMessage = {
  id: 'm', role: 'assistant', timestamp: new Date(), content: 'Avance visible', streaming: true,
  thinking: 'PRIVADO', toolSummaries: ['PRIVADO'],
  cronologia: [{ tipo: 'herramienta', toolId: 'a' }, { tipo: 'texto', texto: 'Avance visible' }, { tipo: 'herramienta', toolId: 'b' }],
  toolCalls: [{ toolId: 'a', toolName: 'Bash', status: 'done' }, { toolId: 'b', toolName: 'Read', status: 'running' }],
  toolInputs: { a: '{"command":"node PRIVADO","description":"Revisar la clave PRIVADO"}', b: '{"file_path":"PRIVADO"}' },
  toolOutputs: { a: { content: 'PRIVADO', isError: true } },
}

test('burbuja real con avances, fallo y primera herramienta en vuelo', async () => {
  for (const streaming of [true, false]) {
    const html = await pintar({ ...base, streaming, content: streaming ? base.content : 'Entrega visible' })
    assert.equal(html.match(/aria-expanded="false"/g)?.length, 1)
    assert.doesNotMatch(html, /Avance visible|data-tramo="texto"/)
    assert.match(html, /1 falló/)
    assert.match(html, /2 pasos/)
    assert.match(html, streaming ? /Leyendo archivos/ : /data-tts-content="m"/)
    if (!streaming) assert.equal(plegarTurno({ ...base, streaming, content: 'Entrega visible' }).respuesta, 'Entrega visible')
    assert.doesNotMatch(html, /PRIVADO|data-paso=|data-linea-de-tiempo|data-tramo="segmento"/)
  }
})

test('registro sin etiquetas libres, argumentos, salidas ni razonamiento, también con JSON parcial', () => {
  for (const toolName of ['Bash', 'Read', 'Edit', 'Grep', 'WebSearch', 'Agent', 'mcp__PRIVADO__operar', 'PRIVADO']) {
    const trabajo = plegarTurno({ ...base, toolCalls: [{ toolId: 'a', toolName, status: 'running' }],
      toolInputs: { a: '{"description":"Revisar la clave PRIVADO","file_path":"PRIVADO","query":"PRIVADO' } }).trabajo
    const registro = registroPublico(trabajo, true)
    assert.equal(registro.length, 1)
    assert.doesNotMatch(JSON.stringify(registro), /PRIVADO/)
  }
})

test('historial directo y marcas de pensamiento incompletas no abren un registro vacío', async () => {
  const html = await pintar({ id: 'h', role: 'assistant', content: 'Respuesta<!--thinking-->PRIVADO', timestamp: new Date() })
  assert.match(html, /data-tts-content="h"/)
  assert.equal(plegarTurno({ content: 'Respuesta<!--thinking-->PRIVADO' }).respuesta, 'Respuesta')
  assert.doesNotMatch(html, /PRIVADO|data-pliegue|data-rastro/)
})

test('el hilo acompaña solo la compactación activa y queda fuera de la lectura', async () => {
  const turno: ChatMessage = {
    id: 'compacto', role: 'assistant', timestamp: new Date(Date.now() - 37000),
    content: '', streaming: true, solicitaCompacto: true, status: 'compacting',
  }
  const pedido = await pintar({ ...turno, status: 'requesting' })
  assert.match(pedido, /Solicitando compactación/)
  assert.doesNotMatch(pedido, /data-hilo="vivo"/)
  const vivo = await pintar(turno)
  assert.match(vivo, /data-hilo="vivo"[^>]*aria-hidden="true"/)
  assert.match(vivo, /data-chat-activity[^>]*data-tts-exclude/)
  assert.match(vivo, /aria-live="polite"/)
  assert.match(vivo, /role="timer" aria-live="off"/)
  for (const connection of ['offline', 'reconnecting'] as const) {
    const pausa = renderToStaticMarkup(createElement((await panel).MessageBubble, { msg: turno, connection }))
    assert.match(pausa, /data-hilo="quieto"/)
    assert.doesNotMatch(pausa, /data-hilo="vivo"|data-contexto-compactado/)
  }
  const cerrado = { ...turno, streaming: false, compact: { tokensBefore: 92000, tokensAfter: 13000, estimated: true } }
  for (const terminalStatus of ['interrupted', 'failed'] as const) {
    assert.doesNotMatch(await pintar({ ...cerrado, terminalStatus }), /data-hilo="vivo"|data-contexto-compactado/)
  }
  const historico = await pintar({ ...cerrado, terminalStatus: 'completed', content: 'Seguimos.' })
  assert.match(historico, /data-contexto-compactado[^>]*data-tts-exclude/)
  assert.match(historico, /data-hilo="quieto"/)
  assert.doesNotMatch(historico, /data-hilo="vivo"/)
  assert.match(historico, /92,000 → ≈13,000 tokens/)
  assert.match(historico, /data-tts-content="compacto"/)
})

test('dos avances entre siete pasos, una sola entrega y ningún detalle privado', async () => {
  const toolCalls = Array.from({ length: 7 }, (_, i) => ({ toolId: String(i), toolName: 'Read', status: 'done' as const }))
  const cronologia: NonNullable<ChatMessage['cronologia']> = toolCalls.map(({ toolId }) => ({ tipo: 'herramienta', toolId }))
  cronologia.splice(1, 0, { tipo: 'texto', texto: 'Primero' })
  cronologia.splice(5, 0, { tipo: 'texto', texto: 'Segundo' })
  cronologia.push({ tipo: 'texto', texto: 'Entrega' })
  const msg = { ...base, toolCalls, cronologia, streaming: false, thinking: '', content: 'Primero\n\nSegundo\n\nEntrega' }
  const { trabajo, respuesta } = plegarTurno(msg)
  const { filas, pasos } = actividadPublica(trabajo, false)
  assert.equal(respuesta, 'Entrega')
  assert.equal(pasos.length, 7)
  assert.deepEqual(filas.map(f => 'texto' in f ? f.texto : f.numero), [1, 'Primero', 2, 3, 4, 'Segundo', 5, 6, 7])
  const html = await pintar(msg)
  assert.match(html, /7 pasos/)
  assert.equal(html.match(/data-tts-content=/g)?.length, 1)
  assert.doesNotMatch(html, /Primero|Segundo|PRIVADO/)
})

test('sin llamadas se pliegan los avances y nunca el único texto disponible al terminar', async () => {
  const msg: ChatMessage = { id: 'a', timestamp: new Date(), role: 'assistant', content: 'Avance\n\nRespuesta', thinking: 'PRIVADO',
    cronologia: [{ tipo: 'texto', texto: 'Avance' }, { tipo: 'pensamiento', desde: 0, hasta: 7 }, { tipo: 'texto', texto: 'Respuesta' }] }
  const html = await pintar(msg)
  assert.match(html, /aria-expanded="false"/)
  assert.equal(plegarTurno(msg).respuesta, 'Respuesta')
  assert.match(html, /data-tts-content="a"/)
  assert.doesNotMatch(html, /Avance|PRIVADO|0 pasos|disabled="" title="Ver detalles"/)
  for (const terminalStatus of ['failed', 'interrupted']) {
    const parcial = await pintar({ ...msg, content: 'Avance', terminalStatus, error: terminalStatus === 'failed', cronologia: msg.cronologia!.slice(0, 2) })
    assert.match(parcial, /data-tts-content="a"/)
    assert.doesNotMatch(parcial, /data-pliegue|PRIVADO/)
  }
})

test('la copia exacta que Codex añade al diagnóstico no duplica el turno fallido', async () => {
  const content = 'Avance visible\n\nParcial'
  const html = await pintar({ ...base, content, streaming: false, error: true,
    diagnostic: 'Se interrumpió la conexión.\n\nRespuesta parcial:\n' + content,
    cronologia: [...base.cronologia!, { tipo: 'texto', texto: 'Parcial' }] })
  assert.match(html, /Se interrumpió la conexión/)
  assert.match(html, /data-tts-content="m"/)
  assert.doesNotMatch(html, /Avance visible|Respuesta parcial:|PRIVADO/)
})

test('el historial diferido también reserva solo la respuesta', async () => {
  const { LazyMessage } = await import('../../src/features/chat/components/LazyMessage')
  const msg = { ...base, content: 'Avance visible\n\nFinal', streaming: false }
  const html = renderToStaticMarkup(createElement(LazyMessage, { text: msg, children: null }))
  assert.match(html, /Final/)
  assert.doesNotMatch(html, /Avance visible|PRIVADO/)
})
