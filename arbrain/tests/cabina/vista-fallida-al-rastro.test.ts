// Un intento fallido de mostrar no se pinta en el hilo (3 dic 2026, dos avisos naranjas «Levy intentó mostrar una vista y
// falló…»; Daniel: «resuelve esto no debio pasar»). Levy ya recibe el error en la herramienta y reintenta; el fallo va
// plegado en «Razonamiento». Telemetría a bitácora, nunca a la vista del dueño.
import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { vistasDelHilo } from '../../src/features/cabina/model'
import { agruparHerramientas, contarPasos, entraAlRastro, hayRastro } from '../../src/features/chat/lib/rastro'
import type { ChatMessage } from '../../src/features/chat/hooks/useChat'

const ERROR = 'El enlace apunta fuera de lo permitido: Solo puedo mostrar archivos del repo, de ~/Developer, de /tmp o de las carpetas del dueño…'
const RUTA = '~/Developer/videoteca-explicativa/00-volver-a-estudiar-beer.mp4'
function turno(): ChatMessage {
  return {
    id: 'a', role: 'assistant', content: 'Listo, ahí lo tienes.', timestamp: new Date(0),
    toolCalls: [
      { toolId: 'f1', toolName: 'mcp__cabina__mostrar', status: 'done' },
      { toolId: 'f2', toolName: 'mcp__cabina__mostrar', status: 'done' },
      { toolId: 'b1', toolName: 'Bash', status: 'done' },
      { toolId: 'ok', toolName: 'mcp__cabina__mostrar', status: 'done' },
    ],
    toolInputs: {
      f1: JSON.stringify({ vista: 'documento', ruta: RUTA }), f2: JSON.stringify({ vista: 'documento', ruta: RUTA }),
      b1: JSON.stringify({ command: 'cp a b', description: 'Copiar los videos a local' }), ok: JSON.stringify({ vista: 'documento', ruta: '/tmp/local.mp4' }),
    },
    toolOutputs: { f1: { content: ERROR, isError: true }, f2: { content: ERROR, isError: true }, b1: { content: '' }, ok: { content: 'Vista mostrada.' } },
  }
}

test('el hilo solo pinta la vista que salió; los intentos fallidos no', () => {
  const invs = vistasDelHilo(turno())
  assert.deepEqual(invs.map(i => i.toolId), ['ok'])
})

test('los intentos fallidos entran plegados al rastro, con lo que intentó y su ruta', () => {
  const m = turno()
  const grupos = agruparHerramientas(m)
  const fallos = grupos.filter(g => g.clave === 'cabina:mostrar')
  assert.equal(fallos.length, 1)
  assert.equal(fallos[0].estado, 'error')
  assert.equal(fallos[0].llamadas.length, 2)
  assert.match(fallos[0].etiqueta, /Intentó mostrar una vista/)
  assert.match(fallos[0].llamadas[0].detalle ?? '', /videoteca-explicativa/)
  assert.match(String(fallos[0].llamadas[0].output?.content), /fuera de lo permitido/)
  // La que salió bien sigue siendo respuesta, no rastro.
  assert.ok(!grupos.some(g => g.llamadas.some(l => l.tool.toolId === 'ok')))
  assert.equal(contarPasos(m), 3)
  assert.equal(hayRastro(m), true)
})

test('entraAlRastro: vista sana fuera, vista fallida dentro, internas fuera', () => {
  assert.equal(entraAlRastro('mcp__cabina__mostrar'), false)
  assert.equal(entraAlRastro('mcp__cabina__mostrar', { isError: false }), false)
  assert.equal(entraAlRastro('mcp__cabina__mostrar', { isError: true }), true)
  assert.equal(entraAlRastro('mcp__cabina__abrir', { isError: true }), true)
  assert.equal(entraAlRastro('ToolSearch', { isError: true }), false)
})

test('Cabina.tsx ya no pinta el aviso naranja de una vista fallida', () => {
  const src = readFileSync(new URL('../../src/features/cabina/Cabina.tsx', import.meta.url), 'utf8')
  assert.ok(!src.includes('Levy intentó mostrar una vista y falló'))
  assert.ok(!src.includes('No se pudo preparar la navegación'))
  assert.match(src, /vistasDelHilo\(msg\)/)
})
