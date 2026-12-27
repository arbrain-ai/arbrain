import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Module from 'node:module'
import type { ChatMessage } from '../../src/features/chat/hooks/useChat'
import { cierreDelTurno, desenlaceEdicion, esEditable, objetivoDeEdicion, ocurrenciaDesdeElFinal, pareceComando, terminarAntesDeEditar, ultimoEditable } from '../../src/features/chat/lib/edicion-mensaje'

// Corregir un mensaje en su burbuja (22 dic 2026). El recorrido completo vive en scripts/qa/test-edicion-mensaje-browser.mjs.
;(Module as unknown as { _extensions: Record<string, (m: { exports: unknown }) => void> })._extensions['.css'] = (m) => {
  m.exports = new Proxy({}, { get: (_, k) => (k === '__esModule' ? false : String(k)) })
}
const panel = import('../../src/features/chat/components/ChatPanel')
const fuente = readFileSync(new URL('../../src/features/chat/components/ChatPanel.tsx', import.meta.url), 'utf8')
const msg = (role: 'user' | 'assistant', turnId: string, content: string, extra: Record<string, unknown> = {}, meta: Record<string, unknown> = {}) =>
  ({ id: `${role[0]}-${turnId}`, role, content, timestamp: new Date(0), metadata: { turnId, ...meta }, ...extra }) as ChatMessage
const pinta = async (m: ChatMessage, props: Record<string, unknown> = {}) => renderToStaticMarkup(createElement((await panel).MessageBubble, { msg: m, ...props }))

test('solo se corrige lo que escribió la persona', () => {
  assert.ok(esEditable(msg('user', 't', 'hola')))
  assert.ok(esEditable(msg('user', 't', '/Users/yo/archivo.md revísalo')))
  for (const m of [msg('assistant', 't', 'hola'), msg('user', 't', '/compact'), msg('user', 't', 'x', { audioUrl: 'a' }), msg('user', 't', 'x', {}, { source: 'cron' }),
    msg('user', 't', 'x', {}, { origen: { tipo: 'despertador' } })]) assert.equal(esEditable(m), false)
})

test('doble Esc: el último a la vista o nada, y el panel ya no borra filas', () => {
  assert.equal(ultimoEditable([msg('user', '1', 'uno'), msg('assistant', '1', 'r'), msg('user', '2', 'dos')])?.content, 'dos')
  assert.equal(ultimoEditable([msg('user', '1', 'uno'), msg('user', '2', '/compact')]), null)
  assert.doesNotMatch(fuente, /from\('chat_messages'\)\s*\.delete|method: 'DELETE'|removeMessages/)
})

test('un texto corregido que empieza como comando se reconoce', () => {
  for (const t of ['/clear', '  /model opus', '/stop\n\n[Archivo']) assert.ok(pareceComando(t))
  for (const t of ['/Users/yo', 'usa /clear', '1/2']) assert.equal(pareceComando(t), false)
})

test('reintentar un rechazo corrige al original; una versión que sí entró se corrige a sí misma', () => {
  const original = msg('user', '1', 'a')
  const rechazada = [original, msg('assistant', '1', 'r'), msg('user', '2', 'b', {}, { editTurnId: '1' }), msg('assistant', '2', 'No se pudo', { error: true })]
  assert.equal(objetivoDeEdicion(rechazada, '2'), original)
  const buena = [...rechazada.slice(0, 3), msg('assistant', '2', 'listo')]
  assert.equal(objetivoDeEdicion(buena, '2')?.content, 'b')
  assert.equal(objetivoDeEdicion(rechazada.slice(2), '2'), null, 'sin el original cargado no se adivina')
})

test('la ocurrencia cuenta solo lo que está en esa versión', () => {
  const m = [msg('user', '1', 'sigue'), msg('user', '2', 'sigue'), msg('user', '3', 'sigue')]
  assert.equal(ocurrenciaDesdeElFinal(m, m, m[0]), 3)
  assert.equal(ocurrenciaDesdeElFinal(m, [m[0], m[2]], m[0]), 2)
})

test('el borrador solo se suelta cuando el servidor tomó la corrección', () => {
  const base = [msg('user', '1', 'a'), msg('assistant', '1', 'r')]
  const con = (r?: ChatMessage) => [...base, msg('user', '2', 'b', {}, { editTurnId: '1' }), ...(r ? [r] : [])]
  assert.equal(desenlaceEdicion(base, '1', 'b'), 'ausente')
  assert.equal(desenlaceEdicion(con(), '1', 'b'), 'pendiente')
  assert.equal(desenlaceEdicion(con(msg('assistant', '2', '', { streaming: true })), '1', 'b'), 'pendiente')
  assert.equal(desenlaceEdicion(con(msg('assistant', '2', 'causa', { error: true })), '1', 'b'), 'fallida')
  assert.equal(desenlaceEdicion(con(msg('assistant', '2', 'listo')), '1', 'b'), 'aceptada')
})

test('fin seguro: solo «listo» con el fin confirmado y la conversación libre', async () => {
  const esperar = async () => {}
  let veces = 0
  const base = { detener: async () => { veces++ }, estadoLocal: () => undefined as string | undefined, confirmar: async () => null as string | null, ocupado: () => false, esperar }
  assert.equal(await terminarAntesDeEditar(base), 'sin-confirmar')
  assert.equal(await terminarAntesDeEditar({ ...base, estadoLocal: () => 'interrupted' }), 'listo')
  assert.equal(await terminarAntesDeEditar({ ...base, confirmar: async () => 'completed' }), 'listo')
  assert.equal(await terminarAntesDeEditar({ ...base, confirmar: async () => 'interrupted', ocupado: () => true }), 'sin-confirmar')
  assert.equal(await terminarAntesDeEditar({ ...base, detener: async () => { throw new Error('red') } }), 'sin-confirmar')
  assert.equal(veces, 4, 'cada intento pide detener una vez')
})

test('detenido por ti: una palabra, sin tarjeta; un error real: causa y Reintentar', async () => {
  const detenido = msg('assistant', '1', 'Iba en esto.', { terminalStatus: 'interrupted', diagnostic: 'Turno detenido. Lo ya ejecutado se conserva.' })
  assert.equal(cierreDelTurno(detenido), 'detenido')
  const html = await pinta(detenido)
  const alaVista = html.replace(/<[^>]*>/g, ' ')
  assert.equal(alaVista.match(/[Dd]eten|[Dd]etuv/g)?.length, 1); assert.doesNotMatch(html, /chat-falla/)
  const reinicio = msg('assistant', '1', '', { terminalStatus: 'interrupted', diagnostic: 'El servidor se reinició mientras se generaba esta respuesta.' })
  assert.equal(cierreDelTurno(reinicio), 'fallo')
  const falla = await pinta(reinicio, { retryText: 'a', onRetry: () => {} })
  assert.match(falla, /El servidor se reinició/); assert.match(falla, /Reintentar/)
  assert.equal(cierreDelTurno(msg('assistant', '1', 'ok', { terminalStatus: 'completed' })), null)
})

test('las versiones van en el pie y la corrección ocupa la misma burbuja', async () => {
  const html = await pinta(msg('user', '2', 'b'), { version: { indice: 1, total: 2, raiz: '1', onIr: () => {} } })
  assert.match(html, /2\/2/); assert.match(html, /aria-label="Versión anterior"/)
  const editando = await pinta(msg('user', '2', 'b', { imageUrl: 'http://x/foto.png' }), { editor: createElement('i', { 'data-editor': '' }) })
  assert.match(editando, /data-burbuja-usuario[^>]*><i data-editor/); assert.match(editando, /foto\.png/)
})

test('la caja pregunta a turnoInyectable, sin decidir por la cuenta: Codex entra al turno cuando el hook lo permita', () => {
  assert.match(fuente, /motorCodex: !turnoInyectable\(\)/)
  const enviar = fuente.slice(fuente.indexOf('const handleSend = async'), fuente.indexOf('const handleKeyDown'))
  assert.doesNotMatch(enviar, /'codex'|esEspacioClaude/)
  assert.match(enviar, /if \(await inyectar\(msg\)\) return[\s\S]{0,200}cola\.encolar/, 'si no aplica, espera a la vista en la fila')
})
