import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { agruparPorDia, separarFijadas, separarTeNecesita } from '../../src/features/chat/lib/recientes-lista'
import { deriveSessionState, type SessionDotState } from '../../src/features/chat/lib/session-status'
import type { ChatSession } from '../../src/features/chat/hooks/useChatHistory'

// «Te necesita» (24 nov 2026): arriba de Fijadas, lo que espera tu respuesta (azul) o no has visto (morado).
const AHORA = new Date(2026, 10, 24, 10, 0).getTime() // martes 24 nov 2026
const hace = (dias: number, h = 12) => new Date(2026, 10, 24 - dias, h).getTime()

let n = 0
function ses(cuando: number, extra: Partial<ChatSession> = {}): ChatSession {
  const iso = new Date(cuando).toISOString()
  return { id: `s${++n}`, title: `conversación ${n}`, is_favorite: false, profile_id: null, created_at: iso, updated_at: iso, last_message_at: iso, ...extra }
}
const estados = (m: Record<string, SessionDotState>) => (s: ChatSession) => m[s.id] ?? 'read'

test('entran «te toca» y «sin ver» de cualquier día, lo más reciente primero', () => {
  const pregunta = ses(hace(2, 9)) // anteayer: con los días plegados quedaba enterrada
  const sinVer = ses(hace(0, 8))
  const vieja = ses(hace(9)) // fuera de los tres días de la barra: igual entra
  const trabajando = ses(hace(0, 9))
  const vista = ses(hace(0, 7))
  const { teNecesita, resto } = separarTeNecesita(
    [vieja, vista, pregunta, trabajando, sinVer],
    estados({ [pregunta.id]: 'needs_reply', [sinVer.id]: 'unread', [vieja.id]: 'unread', [trabajando.id]: 'working' }),
  )
  assert.deepEqual(teNecesita.map((s) => s.id), [sinVer.id, pregunta.id, vieja.id])
  assert.deepEqual(resto.map((s) => s.id), [vista.id, trabajando.id], 'trabajando y vista se quedan en sus días')
})

test('sin duplicar: lo que está en el grupo no sale en los días', () => {
  const a = ses(hace(0, 9)), b = ses(hace(0, 8)), c = ses(hace(1))
  const { teNecesita, resto } = separarTeNecesita([a, b, c], estados({ [b.id]: 'needs_reply' }))
  const enDias = agruparPorDia(resto, AHORA).flatMap((g) => g.sesiones.map((s) => s.id))
  assert.deepEqual(teNecesita.map((s) => s.id), [b.id])
  assert.ok(!enDias.includes(b.id))
  assert.deepEqual(enDias.sort(), [a.id, c.id].sort())
})

test('vacío si nada te espera; las fijadas se quedan en Fijadas', () => {
  const fijada = ses(hace(0), { is_favorite: true })
  const suelta = ses(hace(1))
  const r = separarTeNecesita([fijada, suelta], estados({ [fijada.id]: 'needs_reply' }))
  assert.deepEqual(r.teNecesita, [])
  assert.equal(r.resto.length, 2)
})

test('con el semáforo real: abrirla (last_read_at) la saca; la pregunta en curso del journal la mete', () => {
  const ultimo = hace(1, 20)
  const sinVer = ses(ultimo, { last_role: 'assistant' })
  const pregunta = ses(hace(2), { last_role: 'assistant', last_read_at: new Date(hace(2, 13)).toISOString() })
  const activos = new Map([[pregunta.id, 'waiting' as const]])
  const estadoDe = (s: ChatSession) => deriveSessionState(s, AHORA, activos, null, () => 0, () => 0)
  const { resto: lista } = separarFijadas([sinVer, pregunta])

  assert.deepEqual(separarTeNecesita(lista, estadoDe).teNecesita.map((s) => s.id), [sinVer.id, pregunta.id])

  // La ves: last_read_at pasa al último mensaje y vuelve a su día.
  const vista = { ...sinVer, last_read_at: new Date(ultimo + 1000).toISOString() }
  // Contestas la pregunta: el journal deja de reportarla en espera.
  const sinEspera = (s: ChatSession) => deriveSessionState(s, AHORA, new Map(), null, () => 0, () => 0)
  assert.deepEqual(separarTeNecesita([vista, pregunta], sinEspera).teNecesita, [])
})
