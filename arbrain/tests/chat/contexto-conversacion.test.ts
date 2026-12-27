import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { contextoDeConversacion, detalleTurno, nivelPct, textoPct } from '../../src/features/chat/lib/contexto-conversacion'
import { snapshotMessage, restoreTurnPair, type DurableSnapshot } from '../../src/features/chat/lib/durable-recovery'
import { ordenarPorTurno } from '../../src/features/chat/lib/orden-turnos'
import type { ChatMessage } from '../../src/features/chat/hooks/useChat'

const turno = { costUsd: 0.3253, inputTokens: 520, outputTokens: 4_000, durationMs: 39_600, contextUsed: 80_000, contextTotal: 1_000_000, model: 'claude-opus-5-5[1m]', effort: 'high' }

test('el contexto sale del último turno terminado que lo trae', () => {
  const viejo = { ...turno, contextUsed: 10_000 }
  const c = contextoDeConversacion([
    { role: 'user' }, { role: 'assistant', usage: viejo },
    { role: 'user' }, { role: 'assistant', usage: turno },
    { role: 'user' }, { role: 'assistant', streaming: true },
  ])
  assert.ok(c)
  assert.equal(c.pct, 8)
  assert.equal(c.ventana, 1_000_000)
  assert.equal(c.linea, '8 % de 1M')
})

test('un turno en curso no borra el dato anterior; sin turnos con dato, nada', () => {
  assert.equal(contextoDeConversacion([]), null)
  assert.equal(contextoDeConversacion([{ role: 'user' }, { role: 'assistant' }]), null)
  assert.equal(contextoDeConversacion([{ role: 'assistant', usage: {} }]), null)
  const enCurso = contextoDeConversacion([{ role: 'assistant', usage: turno }, { role: 'assistant', streaming: true, usage: { ...turno, contextUsed: 900_000 } }])
  assert.equal(enCurso?.pct, 8)
})

test('sin ventana reportada no se inventa el %', () => {
  const c = contextoDeConversacion([{ role: 'assistant', usage: { inputTokens: 30_000, outputTokens: 900, model: 'gpt-6-astra' } }])
  assert.equal(c, null)
  const acumulado = { ...turno, engine: 'codex', inputTokens: 13_900_000, outputTokens: 100_000 }
  const medido = contextoDeConversacion([{ role: 'assistant', usage: acumulado }])
  assert.deepEqual(medido, { estado: 'medido', usado: 80_000, ventana: 1_000_000, pct: 8, linea: '8 % de 1M' })
})

test('porcentaje, semáforo y desglose del turno para la hora', () => {
  assert.equal(textoPct(0.4), '<1 %')
  assert.equal(textoPct(8.4), '8 %')
  assert.equal(nivelPct(null), 'sin-dato')
  assert.equal(nivelPct(75), 'aviso')
  assert.equal(nivelPct(92), 'alto')
  assert.equal(detalleTurno(turno), '520 entrada · 4 K salida · 39.6 s · $0.3253')
  assert.equal(detalleTurno({ inputTokens: 100, outputTokens: 0, costUsd: 0 }), '100 entrada')
  assert.equal(detalleTurno(undefined), null)
  assert.equal(detalleTurno({}), null)
})

const ventana = 828_400
const conteo = (contextUsed: number) => ({ ...turno, engine: 'codex' as const, model: 'gpt', numTurns: 1, contextTotal: ventana, contextUsed })
const asistente = (id: string, inicio: number, state: DurableSnapshot): ChatMessage => ({
  id, role: 'assistant', timestamp: new Date(inicio), metadata: { turnId: id, startedAt: inicio },
  content: '', ...snapshotMessage(state),
})
const anterior = asistente('primero', 1, { nativeSessionId: 'h', usage: conteo(779_368) })
const limite = { nativeSessionId: 'h', tokensBefore: 779_368 }
const compact = { ...limite, contextTotal: ventana, tokensAfter: 95_923, estimated: true }
const comprimido = asistente('compactado', 2, { compact, nativeSessionId: 'h' })
const siguiente = asistente('siguiente', 3, { nativeSessionId: 'h', usage: conteo(157_226) })

test('09:03:46 · mismo hilo, 94 % → espera → ≈12 % → 19 % antes de cerrar la respuesta', () => {
  const c = contextoDeConversacion
  assert.equal(nivelPct(c([anterior])!.pct), 'alto')
  const espera = c([anterior, { role: 'assistant', streaming: true, compact: limite }])!
  assert.equal(espera.estado, 'pendiente')
  assert.equal(espera.pct, null)
  assert.doesNotMatch(espera.linea, /[0-9]/)
  const turnoVivo = { role: 'assistant', streaming: true, nativeSessionId: 'h' }
  const despues = c([anterior, comprimido, turnoVivo])!
  assert.equal(despues.estado, 'estimado')
  assert.equal(despues.pct?.toFixed(2), '11.58')
  assert.match(despues.linea, /12 %/)
  for (const streaming of [true, false]) {
    const ultimo = c([anterior, comprimido, { ...siguiente, streaming }])!
    assert.equal(ultimo.estado, 'medido')
    assert.equal(textoPct(ultimo.pct!), '19 %')
  }
})

test('recarga de journal antiguo y reenganche durante el turno conservan la medición posterior', () => {
  const r = { threadId: 'h', turnId: 'cc', evidencia: { itemCompletado: true },
    despues: { usados: 95923, ventana, turnoNativo: 'cc', fuente: 'estimacion-motor' } }
  const restaurado = asistente('c', 2, { compactacion: r })
  const vivos = restoreTurnPair([anterior, restaurado], { turnId: 'c', userMessage: '/compact' }, 'a', 'u')
  assert.equal(contextoDeConversacion(vivos)?.usado, 95923)
  const legado = asistente('c', 2, { compactacion: r, compact: { tokensBefore: 779368, tokensAfter: 95923 } })
  assert.equal(contextoDeConversacion([anterior, legado])?.pct?.toFixed(2), '11.58')
  const tardio = asistente('c', 2, { compactacion: { ...r, turnId: 'otro' } })
  assert.equal(contextoDeConversacion([anterior, tardio])?.estado, 'pendiente')
  const fallo = asistente('c', 2, { compactacion: { ...r, evidencia: {} } })
  assert.equal(contextoDeConversacion([anterior, fallo])?.usado, 779368)
  assert.equal(contextoDeConversacion(ordenarPorTurno([siguiente, comprimido, anterior]))?.usado, 157226)
})

test('rotar de sesión corta el arrastre sin esconder una alarma válida de la sesión nueva', () => {
  const nuevo = asistente('otro', 4, { nativeSessionId: 'nuevo' })
  assert.equal(contextoDeConversacion([anterior, nuevo])?.estado, 'pendiente')
  assert.equal(contextoDeConversacion([comprimido, { ...nuevo, streaming: true }])?.estado, 'pendiente')
  const actual = { ...nuevo, usage: conteo(810000), streaming: true }
  assert.equal(nivelPct(contextoDeConversacion([comprimido, actual])!.pct), 'alto')
  assert.equal(nivelPct(contextoDeConversacion([anterior, { role: 'assistant', usage: { model: 'gpt' } }])!.pct), 'alto')
  assert.equal(nivelPct(contextoDeConversacion([{ ...comprimido, compact: { ...compact, tokensAfter: 820000 } }])!.pct), 'alto')
})

test('sin ventana o sin total positivo, nunca reconstruye el porcentaje anterior ni un cero', () => {
  for (const valor of [{}, { tokensAfter: 95923 }, { ...compact, contextTotal: 0 }, { ...compact, tokensAfter: NaN }, { ...compact, tokensAfter: 0 }]) {
    const c = contextoDeConversacion([anterior, { role: 'assistant', compact: valor }, { role: 'assistant', streaming: true }])
    assert.equal(c?.estado, 'pendiente')
    assert.equal(c?.pct, null)
  }
})
