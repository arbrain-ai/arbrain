import type { SSEEvent } from '../agent.js'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { compactarCodex, confirmarConTurno, medicionDeUso, sseCompactacion, veredictoDe, type EventoCompactacion, type MedicionContexto, type ResultadoCompactacion } from './codex-compact.js'
import { AppServerSimulado, type GuionCompactacion, type OpcionesSimulador } from './codex-simulador.js'

const ESQUEMA = JSON.parse(readFileSync(new URL('./fixtures/codex-app-server-esquema.json', import.meta.url), 'utf8'))
const REQ = ESQUEMA.versiones['0.177.3'].requeridos as Record<string, string[]>
const NOTIF_REQ: Record<string, string> = {
  'turn/started': 'TurnStartedNotification', 'turn/completed': 'TurnCompletedNotification', 'item/started': 'ItemStartedNotification',
  'item/completed': 'ItemCompletedNotification', 'thread/tokenUsage/updated': 'ThreadTokenUsageUpdatedNotification',
  'thread/compacted': 'ContextCompactedNotification', error: 'ErrorNotification',
}

const sims: AppServerSimulado[] = []
afterEach(() => { for (const s of sims.splice(0)) s.cliente.close() })
function sim(o: OpcionesSimulador = {}, contexto = 60_000) {
  const s = new AppServerSimulado({ base: 9_000, ...o })
  s.sembrarHilo('hilo-1', contexto)
  sims.push(s)
  return s
}
const antes = (usados = 60_000): MedicionContexto => ({ usados, ventana: 258_400, fuente: 'journal', en: 1 })

async function correr(s: AppServerSimulado, o: Partial<Parameters<typeof compactarCodex>[1]> = {}) {
  const fases: string[] = []
  const it = compactarCodex(s.cliente, { threadId: 'hilo-1', antes: antes(), topeMs: 2_000, ...o })
  let r: IteratorResult<EventoCompactacion, ResultadoCompactacion>
  while (!(r = await it.next()).done) if (r.value.tipo === 'fase') fases.push(r.value.fase)
  return { fases, r: r.value }
}

async function turnoReal(s: AppServerSimulado, texto = 'hola'): Promise<MedicionContexto | null> {
  let uso: MedicionContexto | null = null
  const fin = new Promise<void>(resolve => {
    const off = s.cliente.onNotification(n => {
      if (n.method === 'thread/tokenUsage/updated') uso = medicionDeUso(n.params)
      if (n.method === 'turn/completed') { off(); resolve() }
    })
  })
  await s.cliente.request('turn/start', { threadId: 'hilo-1', input: [{ type: 'text', text: texto }] })
  await fin
  return uso
}

describe('/compact nativo de Codex: el ciclo completo', () => {
  it('aceptar no es terminar: el éxito exige el evento de terminado y la caída medida por un turno real', async () => {
    const s = sim()
    const { fases, r } = await correr(s)
    expect(fases).toEqual(['solicitada', 'aceptada', 'iniciada', 'compactando', 'medida', 'compactada'])
    expect(r.evidencia).toMatchObject({ aceptada: true, turnoIniciado: true, itemIniciado: true, itemCompletado: true, threadCompacted: false, turnoCompletado: 'completed' })
    // La medición del motor al compactar es una estimación: no decide la caída.
    expect(r.despues?.fuente).toBe('estimacion-motor')
    expect(r.veredicto).toBe('terminada-pendiente')
    expect(r.exito).toBe(false)
    const final = confirmarConTurno(r, await turnoReal(s))
    expect(final.veredicto).toBe('verificada')
    expect(final.exito).toBe(true)
    expect(final.caidaTokens).toBeGreaterThan(0)
    expect(final.confirmadoPor).toMatch(/^turno-/)
  })

  it('la petición lleva solo el threadId del esquema y la traza no guarda contenido', async () => {
    const s = sim()
    const { r } = await correr(s)
    const pedido = s.enviados.find(m => m.method === 'thread/compact/start')!
    expect(Object.keys(pedido.params as object).sort()).toEqual(REQ.ThreadCompactStartParams)
    expect(r.traza).toEqual(['→ thread/compact/start', '← {} (aceptada)', 'turn/started', 'item/started:contextCompaction', 'thread/tokenUsage/updated', 'item/completed:contextCompaction', 'turn/completed:completed'])
  })

  it('cada notificación del simulador cumple los campos requeridos del esquema real 0.177.3', async () => {
    for (const guion of ['ok', 'ok-con-deprecado', 'falla', 'reintento-y-ok', 'items-solo-en-cierre'] as GuionCompactacion[]) {
      const s = sim({ guionCompactacion: guion })
      await correr(s)
      await turnoReal(s)
      for (const n of s.emitidas) {
        const def = NOTIF_REQ[n.method]
        expect(def, n.method).toBeTruthy()
        for (const campo of REQ[def]) expect(n.params, `${n.method}.${campo}`).toHaveProperty(campo)
        if (n.method === 'thread/tokenUsage/updated') {
          const u = n.params.tokenUsage as Record<string, Record<string, unknown>>
          for (const c of REQ.ThreadTokenUsage) expect(u).toHaveProperty(c)
          for (const c of REQ.TokenUsageBreakdown) expect(u.last).toHaveProperty(c)
        }
        if (n.method.startsWith('turn/')) for (const c of REQ.Turn) expect(n.params.turn).toHaveProperty(c)
      }
    }
  })

  it('tiempo agotado tras aceptar: incierta, sin reintentar ni interrumpir por su cuenta', async () => {
    const s = sim({ guionCompactacion: 'cuelga' })
    const { r } = await correr(s, { topeMs: 60 })
    expect(r.veredicto).toBe('incierta')
    expect(r.evidencia.aceptada).toBe(true)
    expect(r.error).toMatch(/no se reintentó/)
    expect(s.enviados.filter(m => m.method === 'thread/compact/start')).toHaveLength(1)
    expect(s.enviados.some(m => m.method === 'turn/interrupt')).toBe(false)
  })

  it('abortar con el turno conocido pide turn/interrupt y el veredicto lo da su evento de terminado', async () => {
    const s = sim({ guionCompactacion: 'cuelga' })
    const ctl = new AbortController()
    const it = compactarCodex(s.cliente, { threadId: 'hilo-1', antes: antes(), topeMs: 2_000, signal: ctl.signal })
    let r: IteratorResult<EventoCompactacion, ResultadoCompactacion>
    while (!(r = await it.next()).done) if (r.value.tipo === 'fase' && r.value.fase === 'compactando') ctl.abort()
    expect(s.enviados.some(m => m.method === 'turn/interrupt')).toBe(true)
    expect(r.value.veredicto).toBe('interrumpida')
  })

  it('el motor rechaza la petición: rechazada, nada empezó', async () => {
    const { r } = await correr(sim({ guionCompactacion: 'rechaza' }))
    expect(r.veredicto).toBe('rechazada')
    expect(r.evidencia.aceptada).toBe(false)
    expect(r.error).toMatch(/not loaded/)
  })

  it('el turno cierra completed sin ningún evento de compactación: sin-evidencia, nunca éxito', async () => {
    const { r } = await correr(sim({ guionCompactacion: 'sin-evidencia' }))
    expect(r.veredicto).toBe('sin-evidencia')
    expect(r.exito).toBe(false)
  })

  it('error del proveedor: fallida con su mensaje', async () => {
    const { r } = await correr(sim({ guionCompactacion: 'falla' }))
    expect(r.veredicto).toBe('fallida')
    expect(r.error).toMatch(/compaction failed/)
  })

  it('un error con willRetry es aviso, no terminal', async () => {
    const { r, fases } = await correr(sim({ guionCompactacion: 'reintento-y-ok' }))
    expect(fases).toContain('aviso')
    expect(r.avisos).toEqual(['Reconnecting... 1/5'])
    expect(r.veredicto).toBe('terminada-pendiente')
  })

  it('el proceso muere después de aceptar: incierta (reconectar no reenvía la compactación)', async () => {
    const s = sim({ guionCompactacion: 'desconecta' })
    const { r } = await correr(s)
    expect(r.veredicto).toBe('incierta')
    expect(r.error).toMatch(/no se reintentó/)
    expect(s.cliente.closed).toBe(true)
  })

  it('variantes del protocolo: solo el obsoleto thread/compacted, ítems solo en el cierre, inicio antes de la respuesta', async () => {
    const dep = await correr(sim({ guionCompactacion: 'solo-deprecado' }))
    expect(dep.r.evidencia.threadCompacted).toBe(true)
    expect(dep.r.veredicto).toBe('terminada-pendiente')
    const cierre = await correr(sim({ guionCompactacion: 'items-solo-en-cierre' }))
    expect(cierre.r.evidencia.itemCompletado).toBe(true)
    const pronto = await correr(sim({ guionCompactacion: 'inicio-antes-de-respuesta' }))
    expect(pronto.r.turnId).toMatch(/^compacto-/)
    expect(pronto.r.veredicto).toBe('terminada-pendiente')
  })

  it('sin medición previa nunca puede afirmar la caída', async () => {
    const { r } = await correr(sim(), { antes: null })
    expect(r.veredicto).toBe('terminada-sin-medir')
    expect(confirmarConTurno(r, { usados: 1, ventana: null, fuente: 'turno', en: 2 }).veredicto).toBe('terminada-sin-medir')
  })

  it('el turno real posterior contradice la estimación: sin-caida', async () => {
    const s = sim({ retencion: 1.2 })
    const { r } = await correr(s)
    expect(confirmarConTurno(r, await turnoReal(s)).veredicto).toBe('sin-caida')
  })

  it('la estimación del motor jamás confirma, aunque baje', () => {
    const r = { veredicto: 'terminada-pendiente', antes: antes(), despues: null } as unknown as ResultadoCompactacion
    expect(confirmarConTurno(r, { usados: 10, ventana: null, fuente: 'estimacion-motor', en: 2 }).veredicto).toBe('terminada-pendiente')
    expect(veredictoDe({ aceptada: true, turnoIniciado: true, itemIniciado: true, itemCompletado: true, threadCompacted: false, turnoCompletado: 'completed' }, antes(), { usados: 10, ventana: null, fuente: 'estimacion-motor', en: 2 }, null)).toBe('terminada-pendiente')
  })

  it('ignora eventos de otros hilos', async () => {
    const s = sim()
    s.sembrarHilo('otro', 5_000)
    const p = correr(s)
    s.cliente.onNotification(() => {})
    const { r } = await p
    expect(r.turnId).toMatch(/^compacto-/)
  })

  it('reconoce la estimación del motor tal como llegó en la sonda real', () => {
    const real = { threadId: 'h', turnId: 't', tokenUsage: { total: { totalTokens: 25337, inputTokens: 25289, cachedInputTokens: 21162, outputTokens: 48, reasoningOutputTokens: 0 }, last: { totalTokens: 14199, inputTokens: 0, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 0, reasoningOutputTokens: 0 }, modelContextWindow: 258400 } }
    expect(medicionDeUso(real)).toMatchObject({ usados: 14199, ventana: 258400, fuente: 'estimacion-motor', turnoNativo: 't' })
  })
})

describe('proyección al chat', () => {
  it('terminada-pendiente pinta el compacto y el texto, pero no pinta la estimación como contexto medido', async () => {
    const { r } = await correr(sim())
    const sse = sseCompactacion({ tipo: 'resultado', resultado: r }, 'gpt-sim', Date.now())
    expect(sse.map(e => e.type)).toEqual(['status', 'compact', 'result'])
    expect(sse.find(e => e.type === 'result')).toMatchObject({ terminalReason: 'completed' })
    expect((sse.find(e => e.type === 'result') as { text: string }).text).toMatch(/próximo mensaje/)
  })

  it('incierta llega como error incierto (el journal no la marca como terminada)', async () => {
    const { r } = await correr(sim({ guionCompactacion: 'cuelga' }), { topeMs: 30 })
    const sse = sseCompactacion({ tipo: 'resultado', resultado: r }, null, Date.now())
    expect(sse.at(-1)).toMatchObject({ type: 'error', uncertain: true })
  })
})

it('09:03:46 · avisa al compactar en el mismo hilo, actualiza con el total inmediato y rechaza eventos ajenos', async () => {
  const eventos: SSEEvent[] = []
  let avisar: Parameters<Parameters<typeof compactarCodex>[0]['onNotification']>[0]
  const cliente: Parameters<typeof compactarCodex>[0] = {
    onNotification(f) { avisar = f; return () => {} },
    onDisconnect: () => () => {},
    request: async <T,>() => {
      const enviar = (method: string, extra = {}) => avisar({ method, params: { threadId: 'h', turnId: 'c', ...extra } })
      const uso = (totalTokens: number, ids = {}) => enviar('thread/tokenUsage/updated', {
        ...ids, tokenUsage: { modelContextWindow: 828400, last: { totalTokens, inputTokens: 0, outputTokens: 0 } },
      })
      uso(779368, { turnId: 'anterior' })
      enviar('turn/started')
      enviar('thread/compacted')
      uso(95923)
      uso(779368, { turnId: 'anterior' })
      uso(779368, { threadId: 'otro' })
      uso(0)
      enviar('turn/completed', { turn: { id: 'c', status: 'completed' } })
      return {} as T
    },
  }
  const ciclo = compactarCodex(cliente, { threadId: 'h', antes: { ...antes(779368), ventana: 828400 }, topeMs: 1000 })
  let paso = await ciclo.next()
  while (!paso.done) {
    eventos.push(...sseCompactacion(paso.value, 'gpt', Date.now()))
    paso = await ciclo.next()
  }
  expect(eventos.filter(e => e.type === 'compact')).toEqual([
    { type: 'compact', nativeSessionId: 'h', tokensBefore: 779368 },
    { type: 'compact', nativeSessionId: 'h', tokensBefore: 779368, tokensAfter: 95923, contextTotal: 828400, estimated: true },
  ])
  expect(eventos.some(e => e.type === 'usage')).toBe(false)
  expect(paso.value.veredicto).toBe('terminada-pendiente')
  expect(confirmarConTurno(paso.value, { usados: 157226, ventana: 828400, fuente: 'turno', en: 3 }).veredicto).toBe('verificada')
})
