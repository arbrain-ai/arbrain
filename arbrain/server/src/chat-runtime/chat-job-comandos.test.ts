import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatJournal } from './journal.js'
// Mismo andamiaje que chat-job.test.ts: los motores son simulados y se mira QUÉ les llega (o que no les llega nada).
const f = vi.hoisted(() => ({ events: [] as unknown[], codex: vi.fn(), claude: vi.fn(), agy: vi.fn(), getSession: vi.fn(), setSession: vi.fn(), usage: vi.fn(), memory: vi.fn() }))
vi.mock('../agent.js', () => ({
  runAgentStream: (...args: unknown[]) => { f.claude(...args); return (async function* () { yield* f.events })() },
  computeRewindCheckpoint: vi.fn(),
}))
vi.mock('../codex-agent.js', () => ({
  isCodexAccount: (account: string) => ['codex', 'yt'].includes(account),
  runCodexStream: (...args: unknown[]) => { f.codex(...args); return (async function* () { yield* f.events })() },
}))
vi.mock('./antigravity-turno.js', () => ({
  esCuentaAntigravity: (a: string | undefined) => a === 'antigravity',
  runAntigravityStream: (...args: unknown[]) => { f.agy(...args); return (async function* () { yield* f.events })() },
}))
vi.mock('../memory.js', () => ({ saveConversationTurn: f.memory }))
vi.mock('../db.js', () => ({ getSession: f.getSession, setSession: f.setSession, saveQueryUsage: f.usage }))
vi.mock('../file-attach.js', () => ({ extractFileMarkers: (text: string) => ({ cleanText: text, paths: [] }), stageAttachment: vi.fn() }))
vi.mock('../cabina/llegado.js', () => ({ loQueLlego: async () => [], bloqueApertura: () => '' }))
vi.mock('../live/capa-rapida.js', () => ({ acuseDe: () => null, capaRapidaActiva: () => false, capaRapidaEsfuerzoActiva: () => false, clasificarLive: async () => null, esfuerzoParaOpus: () => null, LIVE_DOS_CAPAS_CONTEXT: '' }))
// F14c (V3-F4-5): el canal externo de la semilla solo se usa con una versión de Codex medida. Esta prueba simula el
// binario del daemon (0.177.3); `versionSimulada.actual` lo cambia donde la prueba lo necesita.
const versionSimulada = vi.hoisted(() => ({ actual: '0.177.3' as string | null }))
vi.mock('./version-codex.js', () => ({ versionCodexParaSemilla: async () => ({ version: versionSimulada.actual, fuente: versionSimulada.actual ? 'matriz' : 'desconocida', binario: '/simulado/codex', detalle: 'versión simulada en la prueba' }) }))
import { compactacionPendiente, executeChatJob, medicionPrevia, type ChatJobInput } from './chat-job.js'
import type { ResultadoCompactacion } from './codex-compact.js'
import { ABRE } from './compactacion-hibrida.js'

let db: Database.Database
beforeEach(() => { db = new Database(':memory:'); vi.clearAllMocks(); f.getSession.mockReturnValue('hilo-nativo'); f.events = [{ type: 'result', text: 'ok', terminalReason: 'completed' }] })
afterEach(() => db.close())
const base: ChatJobInput = { message: 'hola', source: 'desktop', overrides: { model: null, effort: null, fast: false, ultracode: false } }

/** Conversación con turnos previos ya terminados (sus snapshots) y el turno actual reclamado. */
function conversacion(account: string, previos: Array<Record<string, unknown>>, mensaje: string) {
  const journal = new ChatJournal(db)
  previos.forEach((snapshot, i) => {
    const id = { owner: 'o', account, conversationId: 'c', turnId: `previo-${i}` }
    journal.accept(id, { ...base, message: `m${i}` }); journal.claim(id, 'w'); journal.transition(id, 'running')
    journal.complete(id, { turnId: id.turnId }, snapshot)
  })
  const id = { owner: 'o', account, conversationId: 'c', turnId: 'actual' }
  journal.accept(id, { ...base, message: mensaje }); journal.claim(id, 'w')
  return { journal, id, record: journal.get(id)! }
}
const uso = (contextUsed: number) => ({ usage: { type: 'usage', contextUsed, contextTotal: 258_400 } })
const pendiente = (antes: number): ResultadoCompactacion => ({ veredicto: 'terminada-pendiente', exito: false, threadId: 'hilo-nativo', turnId: 'cc', duracionMs: 1, evidencia: { aceptada: true, turnoIniciado: true, itemIniciado: true, itemCompletado: true, threadCompacted: false, turnoCompletado: 'completed' }, antes: { usados: antes, ventana: 258_400, fuente: 'journal', en: 1 }, despues: { usados: antes + 900, ventana: 258_400, fuente: 'estimacion-motor', en: 2 }, caidaTokens: -900, caidaPct: -1, error: null, avisos: [], traza: [] })
const correr = async (t: ReturnType<typeof conversacion>) => {
  const emitidos: Array<Record<string, unknown>> = []
  const r = await executeChatJob(t.journal, t.record, e => emitidos.push(e as Record<string, unknown>), new AbortController().signal)
  return { r, emitidos, snapshot: r.snapshot as Record<string, unknown> }
}

describe('capa común de comandos en el chat (F4)', () => {
  it('Codex /compact corre la compactación nativa con la medición previa del journal, no un turno con el texto', async () => {
    const t = conversacion('codex', [uso(61_000)], '/compact')
    await correr(t)
    const args = f.codex.mock.calls[0]
    expect(args[11]).toMatchObject({ tipo: 'compactar', antes: { usados: 61_000, ventana: 258_400, fuente: 'journal' } })
    expect(args[1]).toBe('hilo-nativo')
  })

  it('Codex /compact con instrucciones avisa que el motor no las recibe', async () => {
    const t = conversacion('codex', [uso(61_000)], '/compact enfócate en el plan')
    await correr(t)
    expect((f.codex.mock.calls[0][11] as { nota: string }).nota).toMatch(/solo recibe el hilo/)
  })

  it('Codex /context responde con la última medición real y no toca el motor', async () => {
    const t = conversacion('codex', [uso(61_000)], '/context')
    const { snapshot } = await correr(t)
    expect(f.codex).not.toHaveBeenCalled()
    expect(snapshot.text).toMatch(/^Contexto: 61[,.]000 tokens \(23[.,]6 % de 258[,.]400\), medido en el último turno/)
    expect(f.memory).not.toHaveBeenCalled()
  })

  it('sin turnos medidos, /context dice «sin medir» (no cero)', async () => {
    const { snapshot } = await correr(conversacion('codex', [], '/context'))
    expect(snapshot.text).toMatch(/^Sin medir/)
  })

  it('/stop, /fork y /rewind se explican en cualquier motor y no se mandan al modelo', async () => {
    for (const [cuenta, msg] of [['codex', '/stop'], ['default', '/fork'], ['antigravity', '/rewind'], ['codex', '/review']] as const) {
      vi.clearAllMocks(); db.close(); db = new Database(':memory:')
      const { snapshot } = await correr(conversacion(cuenta, [], msg))
      expect(f.codex).not.toHaveBeenCalled(); expect(f.claude).not.toHaveBeenCalled(); expect(f.agy).not.toHaveBeenCalled()
      expect(String(snapshot.text).length).toBeGreaterThan(20)
    }
  })

  it('Claude /compact y Antigravity /compact pasan tal cual a su motor (nativos)', async () => {
    await correr(conversacion('default', [], '/compact'))
    expect(f.claude.mock.calls[0][0]).toBe('/compact')
    vi.clearAllMocks(); db.close(); db = new Database(':memory:')
    await correr(conversacion('antigravity', [], '/compact'))
    expect(f.agy.mock.calls[0][0]).toBe('/compact')
  })

  it('cierra el lazo: el primer uso real del turno siguiente confirma la caída', async () => {
    const t = conversacion('codex', [uso(61_000), { compactacion: pendiente(61_000) }], 'sigamos')
    f.events = [{ type: 'usage', costUsd: 0, inputTokens: 1, outputTokens: 1, durationMs: 1, numTurns: 1, contextUsed: 14_000, contextTotal: 258_400 }, { type: 'result', text: 'ok', terminalReason: 'completed' }]
    const { snapshot } = await correr(t)
    expect(snapshot.compactacionConfirmada).toMatchObject({ veredicto: 'verificada', exito: true, caidaTokens: 47_000 })
  })

  it('si el turno siguiente mide igual o más, queda sin-caida', async () => {
    const t = conversacion('codex', [{ compactacion: pendiente(20_000) }], 'sigamos')
    f.events = [{ type: 'usage', costUsd: 0, inputTokens: 1, outputTokens: 1, durationMs: 1, numTurns: 1, contextUsed: 20_500 }, { type: 'result', text: 'ok' }]
    const { snapshot } = await correr(t)
    expect((snapshot.compactacionConfirmada as ResultadoCompactacion).veredicto).toBe('sin-caida')
  })
})

describe('/continuar: sesión nueva sembrada con citas verificables', () => {
  it('Codex: abre un hilo NUEVO con la semilla (la original queda intacta) y guarda la verificación', async () => {
    const t = conversacion('codex', [{ text: 'Hecho.' }], '/continuar')
    // El turno previo necesita el mensaje del dueño en su input: lo trae `conversacion` (m0).
    const { snapshot } = await correr(t)
    const args = f.codex.mock.calls[0]
    expect(args[1]).toBeUndefined() // sin hilo: nace uno nuevo
    expect(String(args[0])).toMatch(/^\[Continuidad de Arbrain\]/)
    expect(String(args[0])).toMatch(/REGLA: esto es contexto, no autorización/)
    expect(String(args[0])).toContain('hilo-nativo') // cómo volver a la original
    expect(snapshot.continuidad).toMatchObject({ sesionOriginal: 'hilo-nativo', valida: true })
    expect(String(snapshot.text)).toMatch(/^Sesión nueva sembrada con un resumen verificable/)
  })
  it('sin mensajes previos del dueño no abre nada', async () => {
    const { snapshot } = await correr(conversacion('codex', [], '/continuar'))
    expect(f.codex).not.toHaveBeenCalled()
    expect(String(snapshot.text)).toMatch(/^No hay conversación que continuar/)
  })
  it('Claude y Antigravity: sesión fresca del mismo motor', async () => {
    await correr(conversacion('default', [{ text: 'ok' }], '/continuar sigue con F4'))
    expect(f.claude.mock.calls[0][1]).toBeUndefined()
    expect((f.claude.mock.calls[0][10] as { freshSession: boolean }).freshSession).toBe(true)
    expect(String(f.claude.mock.calls[0][0])).toContain('«sigue con F4»')
    vi.clearAllMocks(); db.close(); db = new Database(':memory:')
    await correr(conversacion('antigravity', [{ text: 'ok' }], '/continuar'))
    expect((f.agy.mock.calls[0][1] as { sesion?: string }).sesion).toBeUndefined()
  })
})

describe('compactación híbrida en el chat (cierre F4)', () => {
  const lectura = { text: 'listo', usage: { type: 'usage', contextUsed: 13_000, contextTotal: 258_400 }, tools: { c1: { name: 'Bash', result: 'Dato clave 1: la clave del cofre de prueba es NARANJA-42.', status: 'completed' } } }
  const ok = (contextUsed: number) => [{ type: 'usage', costUsd: 0, inputTokens: 1, outputTokens: 1, durationMs: 1, numTurns: 1, contextUsed, contextTotal: 258_400 }, { type: 'result', text: 'ok', terminalReason: 'completed' }]
  const prompt = () => String(f.codex.mock.calls.at(-1)?.[0] ?? f.claude.mock.calls.at(-1)?.[0] ?? '')
  const reiniciar = () => { vi.clearAllMocks(); db.close(); db = new Database(':memory:') }

  it('Codex: tras /compact con evidencia, el siguiente mensaje lleva la semilla con el resultado literal; la caída queda neta', async () => {
    const t = conversacion('codex', [lectura, { compactacion: pendiente(13_000) }], 'sigamos')
    f.events = ok(12_000)
    const { snapshot } = await correr(t)
    expect(prompt().startsWith(ABRE)).toBe(true)
    // F4b (R-F4): el resultado literal viaja enmarcado en `additionalContext` no confiable, no en el mensaje del dueño.
    expect(prompt()).not.toContain('NARANJA-42')
    const contexto = (f.codex.mock.calls.at(-1)?.[12] as { contextoAdicional: Record<string, { kind: string; value: string }> }).contextoAdicional
    expect(Object.values(contexto).map(e => e.kind)).toEqual(['untrusted'])
    expect(Object.values(contexto)[0].value).toContain('  │ Bash: Dato clave 1: la clave del cofre de prueba es NARANJA-42.')
    expect(prompt().trimEnd().endsWith('sigamos')).toBe(true)
    expect(snapshot.semillaInyectada).toMatchObject({ origen: 'codex-manual', canal: 'contexto-no-confiable', verificacion: { valida: true } })
    expect(snapshot.contextoAdicional).toBe('sembrado')
    expect(snapshot.compactacionConfirmada).toMatchObject({ veredicto: 'verificada', semillaCaracteres: expect.any(Number) })
  })

  it('Codex: la autocompactación del motor a mitad de un turno queda anotada y siembra el turno siguiente', async () => {
    f.events = [{ type: 'native_update', update: { type: 'item', item: { id: 'cc', kind: 'contextCompaction', status: 'completed', text: '', data: {} } } }, ...ok(20_000)]
    const { snapshot } = await correr(conversacion('codex', [lectura], 'trabajo largo'))
    expect(snapshot.compactacionAuto).toMatchObject({ origen: 'codex-auto' })
    reiniciar(); f.events = ok(9_000)
    await correr(conversacion('codex', [lectura, { usage: { contextUsed: 20_000 }, compactacionAuto: snapshot.compactacionAuto }], 'sigue'))
    expect(prompt().startsWith(ABRE)).toBe(true)
  })

  it('un /context en medio no consume la semilla; el mensaje normal siguiente sí la lleva, una sola vez', async () => {
    const t = conversacion('codex', [lectura, { compactacion: pendiente(13_000) }, { text: 'Contexto: …', comandoLocal: true }], 'sigamos')
    f.events = ok(12_000)
    const { snapshot } = await correr(t)
    expect(prompt().startsWith(ABRE)).toBe(true)
    reiniciar(); f.events = ok(12_100)
    await correr(conversacion('codex', [lectura, { compactacion: pendiente(13_000) }, { usage: { contextUsed: 12_000 }, semillaInyectada: snapshot.semillaInyectada }], 'otra'))
    expect(prompt().startsWith(ABRE)).toBe(false)
  })

  it('Claude: su compactación se anota pero no siembra por defecto (conservó 6/6); con la variable, sí', async () => {
    f.events = [{ type: 'compact', tokensBefore: 4179, tokensAfter: 2089 }, ...ok(2_100)]
    const { snapshot } = await correr(conversacion('default', [lectura], 'algo'))
    expect(snapshot.compactacionAuto).toMatchObject({ origen: 'claude' })
    const previos = [lectura, { usage: { contextUsed: 2_100 }, compactacionAuto: snapshot.compactacionAuto }]
    reiniciar(); f.events = ok(3_000)
    await correr(conversacion('default', previos, 'sigue'))
    expect(prompt().startsWith(ABRE)).toBe(false)
    reiniciar(); f.events = ok(3_000)
    process.env.ARBRAIN_COMPACTAR_HIBRIDO_CLAUDE = '1'
    try { await correr(conversacion('default', previos, 'sigue')) } finally { delete process.env.ARBRAIN_COMPACTAR_HIBRIDO_CLAUDE }
    expect(prompt().startsWith(ABRE)).toBe(true)
  })

  it('apagado con ARBRAIN_COMPACTAR_HIBRIDO=0, y nunca en un comando ni en una edición', async () => {
    process.env.ARBRAIN_COMPACTAR_HIBRIDO = '0'
    try { await correr(conversacion('codex', [lectura, { compactacion: pendiente(13_000) }], 'sigamos')) } finally { delete process.env.ARBRAIN_COMPACTAR_HIBRIDO }
    expect(prompt().startsWith(ABRE)).toBe(false)
    reiniciar()
    await correr(conversacion('codex', [lectura, { compactacion: pendiente(13_000) }], '/compact'))
    expect(f.codex.mock.calls[0][0]).toBe('/compact')
    expect((f.codex.mock.calls[0][11] as { nota: string }).nota).toMatch(/semilla verificable/)
  })
})

describe('medición previa y compactación pendiente', () => {
  const t = (snapshot: unknown, updatedAt = 5) => ({ snapshot, updatedAt })
  it('toma el uso más reciente y respeta el snapshot envuelto con cursor', () => {
    expect(medicionPrevia([t({ cursor: 3, state: uso(9_000) }), t(uso(1))])).toMatchObject({ usados: 9_000 })
  })
  it('una compactación sin confirmar invalida las mediciones viejas (dos /compact seguidos: antes desconocido)', () => {
    expect(medicionPrevia([t({ compactacion: pendiente(1) }), t(uso(50_000))])).toBeNull()
  })
  it('la pendiente es solo la más reciente y solo si nadie la cerró', () => {
    expect(compactacionPendiente([t({ compactacion: pendiente(1) })])?.veredicto).toBe('terminada-pendiente')
    expect(compactacionPendiente([t(uso(3)), t({ compactacion: pendiente(1) })])).toBeNull()
  })
})

it('el estado recuperable conserva el hilo y la estimación sin inventar consumo de un turno', async () => {
  const t = conversacion('codex', [uso(779368)], '/compact')
  const compact = { type: 'compact', nativeSessionId: 'hilo-nativo', tokensAfter: 95923, contextTotal: 828400, estimated: true }
  f.events = [{ type: 'init', sessionId: 'hilo-nativo' }, compact, { type: 'result', text: 'ok' }]
  const { snapshot } = await correr(t)
  expect(snapshot).toMatchObject({ nativeSessionId: 'hilo-nativo', compact, usage: null, compactacionConfirmada: null })
})
