import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { agruparPorDia, senalesDelDia } from '../../src/features/chat/lib/recientes-lista'
import { deriveSessionState, type SessionDotState } from '../../src/features/chat/lib/session-status'
import type { ChatSession } from '../../src/features/chat/hooks/useChatHistory'

// 22 dic 2026: sin grupo «Te necesita». La que te espera queda en su día y el día plegado lo dice con su punto.
const AHORA = new Date(2026, 11, 22, 10, 0).getTime()
const hace = (dias: number, h = 9) => new Date(2026, 11, 22 - dias, h).getTime()

let n = 0
function ses(cuando: number, extra: Partial<ChatSession> = {}): ChatSession {
  const iso = new Date(cuando).toISOString()
  return { id: `s${++n}`, title: `conversación ${n}`, is_favorite: false, profile_id: null, created_at: iso, updated_at: iso, last_message_at: iso, ...extra }
}
const con = (...estados: SessionDotState[]) => {
  const lista = estados.map((_, i) => ses(hace(0, i + 1)))
  return { lista, estadoDe: (s: ChatSession) => estados[lista.indexOf(s)] }
}
const nadie = () => false

test('la que te espera se queda en su día, en su lugar por hora', () => {
  const pregunta = ses(hace(1, 8)), otra = ses(hace(1, 20)), hoy = ses(hace(0))
  const grupos = agruparPorDia([pregunta, otra, hoy], AHORA)
  assert.deepEqual(grupos.map((g) => g.sesiones.map((s) => s.id)), [[hoy.id], [otra.id, pregunta.id]])
})

test('un punto por color; leídas, ninguno', () => {
  for (const [estados, esperado] of [
    [['read', 'read'], []],
    [['read', 'unread'], ['unread']],
    [['needs_reply', 'read'], ['needs_reply']],
    [['unread', 'unread', 'needs_reply'], ['needs_reply', 'unread']],
  ] as [SessionDotState[], string[]][]) {
    const { lista, estadoDe } = con(...estados)
    assert.deepEqual(senalesDelDia(lista, estadoDe, nadie), esperado)
  }
})

test('lo que está trabajando no tapa al morado ni al azul', () => {
  const { lista, estadoDe } = con('unread', 'working', 'needs_reply')
  assert.deepEqual(senalesDelDia(lista, estadoDe, nadie), ['working', 'needs_reply', 'unread'])
  assert.deepEqual(senalesDelDia(lista, estadoDe, (s) => s === lista[0]), ['agentes', 'needs_reply', 'unread'], 'con agentes de fondo, un solo amarillo')
})

test('el reloj de un turno en espera sale solo si no hay ningún punto', () => {
  const solo = con('en_fila_turno', 'read', 'esperando_tareas')
  assert.deepEqual(senalesDelDia(solo.lista, solo.estadoDe, nadie), ['esperando_tareas'])
  const conMorado = con('en_fila_turno', 'unread')
  assert.deepEqual(senalesDelDia(conMorado.lista, conMorado.estadoDe, nadie), ['unread'])
})

test('con el semáforo real: sin ver = morado; al verla se apaga; una pregunta en curso = azul', () => {
  const ultimo = hace(1, 20)
  const sinVer = ses(ultimo, { last_role: 'assistant' })
  const estadoDe = (activos: Map<string, 'waiting'>) => (s: ChatSession) => deriveSessionState(s, AHORA, activos, null, () => 0, () => 0)
  assert.deepEqual(senalesDelDia([sinVer], estadoDe(new Map()), nadie), ['unread'])
  assert.deepEqual(senalesDelDia([{ ...sinVer, last_read_at: new Date(ultimo + 1000).toISOString() }], estadoDe(new Map()), nadie), [])
  assert.deepEqual(senalesDelDia([sinVer], estadoDe(new Map([[sinVer.id, 'waiting']])), nadie), ['needs_reply'])
})

test('la barra ya no tiene el grupo y pasa las señales solo con el día plegado', () => {
  const nav = readFileSync(new URL('../../src/features/chat/components/RecientesNav.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(nav, /Te necesita»|teNecesita|grupo-te-necesita/)
  assert.match(nav, /senales=\{abierto \? undefined : senalesDelDia\(/)
})
