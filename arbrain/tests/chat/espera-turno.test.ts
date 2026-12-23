import { afterEach, test } from 'node:test'
import { strict as assert } from 'node:assert'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Module from 'node:module'
import type { ChatMessage } from '../../src/features/chat/hooks/useChat'
import type { ChatSession } from '../../src/features/chat/hooks/useChatHistory'
import { IndicadorConversacion } from '../../src/features/chat/components/IndicadorConversacion'
import { snapshotMessage } from '../../src/features/chat/lib/durable-recovery'
import { motivoEspera } from '../../src/features/chat/lib/espera-turno'
import { deriveSessionState } from '../../src/features/chat/lib/session-status'
import { turnoSinEnganchar } from '../../src/features/chat/lib/turno-sin-enganchar'
import { fijarHijosVivos, fijarTurnosActivos, reiniciarTurnosActivos, turnosActivos, versionTurnosActivos, type TurnoActivoDto } from '../../src/features/chat/lib/turnos-activos'
import { useRecientesStore } from '../../src/features/chat/stores/recientes-store'

;(Module as unknown as { _extensions: Record<string, (m: { exports: unknown }) => void> })._extensions['.css'] = m => {
  m.exports = new Proxy({}, { get: (_, k) => k === '__esModule' ? false : String(k) })
}
// Después del stub de CSS.
const { LineaFija, LineaReenganche, Razonamiento } = require('../../src/features/chat/components/RastroTurno') as typeof import('../../src/features/chat/components/RastroTurno')

// 22 dic 2026: un grep pasó a segundo plano a los 120 s, el Stop cerró el turno pero no el grep, y los mensajes
// siguientes esperaban detrás con la barra en amarillo «trabajando».
const sesion = { id: 'c1', title: 'x', is_favorite: false, profile_id: null, created_at: '', updated_at: '', last_role: 'assistant', last_message_at: '2026-12-22T10:00:00Z', last_read_at: '2026-12-22T10:01:00Z' } as ChatSession
const barra = (...turnos: TurnoActivoDto[]) => { reiniciarTurnosActivos(); fijarTurnosActivos(turnos); return deriveSessionState(sesion) }
const turno = (extra: Partial<ChatMessage> = {}): ChatMessage => ({ id: 'm1', role: 'assistant', content: '', streaming: true, timestamp: new Date(), metadata: { startedAt: Date.now() - 134_000 }, ...extra })
const pintar = (msg: ChatMessage) => renderToStaticMarkup(createElement(Razonamiento, { msg }))
// `useSyncExternalStore` y zustand leen en el servidor su estado inicial: el hilo activo se fija ahí.
const activar = (id: string | null) => { useRecientesStore.getInitialState().activaId = id; useRecientesStore.setState({ activaId: id }) }
afterEach(() => { reiniciarTurnosActivos(); activar(null) })

test('contrato /chat/active: waitReason separa esperar de trabajar', () => {
  assert.equal(barra({ conversationId: 'c1', status: 'running', waitReason: 'esperando_tareas' }), 'esperando_tareas')
  assert.equal(barra({ conversationId: 'c1', status: 'queued', waitReason: 'en_fila_turno' }), 'en_fila_turno')
  assert.equal(barra({ conversationId: 'c1', status: 'queued' }), 'en_fila_turno', 'daemon sin waitReason')
  for (const status of ['running', 'dispatching', 'uncertain']) assert.equal(barra({ conversationId: 'c1', status }), 'working')
  assert.equal(barra({ conversationId: 'c1', status: 'running', waitReason: 'otro' }), 'working', 'motivo desconocido no inventa espera')
})

test('la pregunta gana siempre; un turno que trabaja gana al que está en fila', () => {
  assert.equal(barra({ conversationId: 'c1', status: 'waiting', waitReason: 'en_fila_turno' }), 'needs_reply')
  const fila = { conversationId: 'c1', status: 'queued' }
  for (const [otro, esperado] of [['waiting', 'needs_reply'], ['running', 'working']] as const) {
    assert.equal(barra(fila, { conversationId: 'c1', status: otro }), esperado)
    assert.equal(barra({ conversationId: 'c1', status: otro }, fila), esperado)
  }
})

test('pasar de esperar a trabajar repinta la barra', () => {
  barra({ conversationId: 'c1', status: 'running', waitReason: 'esperando_tareas' })
  const v = versionTurnosActivos()
  assert.equal(fijarTurnosActivos([{ conversationId: 'c1', status: 'running' }]), true)
  assert.ok(versionTurnosActivos() > v)
  assert.equal(deriveSessionState(sesion), 'working')
})

test('indicador en espera: reloj quieto gris pizarra con nombre accesible; ni punto, ni estrella, ni ámbar', () => {
  for (const [estado, frase] of [['esperando_tareas', 'En espera · Una tarea anterior sigue abierta'], ['en_fila_turno', 'En fila · sale cuando termine el turno anterior']] as const) {
    for (const is_starred of [false, true]) {
      const h = renderToStaticMarkup(createElement(IndicadorConversacion, { sesion: { id: 'c1', is_starred, archived_at: null }, estado }))
      assert.match(h, /lucide-clock/)
      assert.match(h, /text-slate-600/)
      assert.doesNotMatch(h, /animate-|yellow|amber|fbbf24|lucide-star|bg-muted|está trabajando/)
      assert.ok(h.includes(`role="img" aria-label="${is_starred ? 'Favorita · ' : ''}${frase}`))
    }
  }
})

test('con agentes vivos la espera no se disfraza de trabajo', () => {
  fijarHijosVivos([{ conversacion: 'c1', estado: 'trabajando' }])
  const h = renderToStaticMarkup(createElement(IndicadorConversacion, { sesion: { id: 'c1', is_starred: false, archived_at: null }, estado: 'esperando_tareas' }))
  assert.match(h, /data-estado="esperando_tareas"/)
  assert.match(h, /Agentes trabajando/)
})

test('motivoEspera: manda el vivo, el journal cubre la recarga y lo ya arrancado no espera', () => {
  assert.equal(motivoEspera(turno({ status: 'esperando_tareas' })), 'esperando_tareas')
  assert.equal(motivoEspera(turno(), 'esperando_tareas'), 'esperando_tareas')
  assert.equal(motivoEspera(turno({ status: 'requesting' }), 'esperando_tareas'), null)
  assert.equal(motivoEspera(turno(), 'working'), null)
  assert.equal(motivoEspera(turno({ status: 'esperando_tareas', content: 'Listo' })), null)
  assert.equal(motivoEspera(turno({ status: 'esperando_tareas', toolCalls: [{ toolId: 't', toolName: 'Bash', status: 'running' }] })), null)
  assert.equal(motivoEspera(turno({ status: 'esperando_tareas', streaming: false })), null)
})

test('el hilo dice por qué espera y cuánto lleva, con el giro quieto', () => {
  for (const h of [pintar(turno({ status: 'esperando_tareas' })), renderToStaticMarkup(createElement(LineaFija, { msg: turno({ status: 'esperando_tareas' }), siempre: true }))]) {
    assert.match(h, /En espera · Una tarea anterior sigue abierta\. Levy aún no empieza tu mensaje/)
    assert.match(h, /data-quieto=""/)
    assert.match(h, /· 2:1\d/)
  }
  assert.match(pintar(turno({ status: 'en_fila_turno', fila: { mensajes: 1, avisos: 0, pregunta: false, cediendo: false } })), /detrás de 1 mensaje tuyo[\s\S]*· 2:1\d/)
  assert.doesNotMatch(pintar(turno({ status: 'requesting' })), /En fila|En espera|data-quieto/)
})

test('la frase es la misma antes, durante y después de recargar', () => {
  const FRASE = 'En espera · Una tarea anterior sigue abierta. Levy aún no empieza tu mensaje'
  activar('c1')
  fijarTurnosActivos([{ conversationId: 'c1', status: 'running', waitReason: 'esperando_tareas' }])
  const antes = pintar(turno({ status: 'esperando_tareas' }))
  const reenganche = renderToStaticMarkup(createElement(LineaReenganche, { motivo: 'esperando_tareas' }))
  const recargado = pintar(turno({ ...snapshotMessage({ text: '', thinking: '', tools: {}, status: 'running' } as never) }))
  for (const h of [antes, reenganche, recargado]) {
    assert.ok(h.includes(FRASE))
    assert.doesNotMatch(h, /tareas de Levy|está trabajando/)
  }
})

test('tras recargar, sin status en el vivo, el hilo toma el motivo del journal', () => {
  activar('c1')
  fijarTurnosActivos([{ conversationId: 'c1', status: 'running', waitReason: 'esperando_tareas' }])
  assert.match(pintar(turno()), /En espera · Una tarea anterior sigue abierta\. Levy aún no empieza tu mensaje/)
  fijarTurnosActivos([{ conversationId: 'c1', status: 'running' }])
  assert.doesNotMatch(pintar(turno()), /En fila|En espera/)
})

test('mientras se reengancha también dice que espera, no que trabaja', () => {
  fijarTurnosActivos([{ conversationId: 'c1', status: 'running', waitReason: 'esperando_tareas' }])
  assert.equal(turnoSinEnganchar({ estado: turnosActivos()?.get('c1'), siguiendo: false, ultimo: { role: 'user' } }), true)
  const h = renderToStaticMarkup(createElement(LineaReenganche, { motivo: 'esperando_tareas', inicio: Date.now() - 5_000 }))
  assert.match(h, /En espera · Una tarea anterior sigue abierta\. Levy aún no empieza tu mensaje[\s\S]*· 0:0\d/)
  assert.doesNotMatch(h, /está trabajando/)
})
