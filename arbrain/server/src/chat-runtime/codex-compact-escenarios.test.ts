import { afterEach, describe, expect, it } from 'vitest'
import { compactarCodex, confirmarConTurno, medicionDeUso, type EventoCompactacion, type MedicionContexto, type ResultadoCompactacion } from './codex-compact.js'
import { AppServerSimulado } from './codex-simulador.js'
import { construirSemilla, textoSemilla, verificarSemilla, type TurnoOriginal } from './continuidad.js'

// Escenarios del punto 6 del encargo F4, todos contra el App Server simulado (mismo framing y esquema que 0.177.3).
const sims: AppServerSimulado[] = []
afterEach(() => { for (const s of sims.splice(0)) s.cliente.close() })
const nuevo = (o: ConstructorParameters<typeof AppServerSimulado>[0] = {}) => { const s = new AppServerSimulado({ base: 9_000, ...o }); sims.push(s); return s }

async function turno(s: AppServerSimulado, threadId: string, texto: string, extra: Record<string, unknown> = {}): Promise<{ estado: string; uso: MedicionContexto | null }> {
  let uso: MedicionContexto | null = null
  const fin = new Promise<string>(resolve => {
    const off = s.cliente.onNotification(n => {
      if (n.params.threadId !== threadId) return
      if (n.method === 'thread/tokenUsage/updated') uso = medicionDeUso(n.params)
      if (n.method === 'turn/completed') { off(); resolve(String((n.params.turn as { status: string }).status)) }
    })
  })
  await s.cliente.request('turn/start', { threadId, input: [{ type: 'text', text: texto }], ...extra })
  return { estado: await fin, uso }
}
async function compactar(s: AppServerSimulado, threadId: string, antes: MedicionContexto | null, o: Partial<Parameters<typeof compactarCodex>[1]> = {}): Promise<ResultadoCompactacion> {
  const it = compactarCodex(s.cliente, { threadId, antes, topeMs: 2_000, ...o })
  let r: IteratorResult<EventoCompactacion, ResultadoCompactacion>
  while (!(r = await it.next()).done) { /* fases */ }
  return r.value
}

describe('escenarios de arneses con simuladores', () => {
  it('conversación larga: 200 turnos, compactación y caída confirmada por el turno siguiente', async () => {
    const s = nuevo()
    const { thread } = await s.cliente.request<{ thread: { id: string } }>('thread/start', { model: 'gpt-sim' })
    let ultimo: MedicionContexto | null = null
    for (let i = 0; i < 200; i++) ultimo = (await turno(s, thread.id, `Paso ${i}: ${'x'.repeat(400)}`)).uso
    expect(ultimo!.usados).toBeGreaterThan(30_000)
    const r = await compactar(s, thread.id, ultimo)
    expect(r.veredicto).toBe('terminada-pendiente')
    const final = confirmarConTurno(r, (await turno(s, thread.id, 'sigue')).uso)
    expect(final.veredicto).toBe('verificada')
    expect(final.caidaPct!).toBeGreaterThan(50)
  })

  it('reconexión: el proceso muere a media compactación; la nueva conexión no la reenvía a ciegas y exige recargar el hilo', async () => {
    const s = nuevo({ guionCompactacion: 'desconecta' })
    s.sembrarHilo('h', 50_000)
    const r = await compactar(s, 'h', { usados: 50_000, ventana: 258_400, fuente: 'journal', en: 1 })
    expect(r.veredicto).toBe('incierta')
    // Proceso nuevo: el hilo existe pero no está cargado. Compactar sin reanudar se rechaza limpio.
    const s2 = nuevo()
    s2.sembrarHilo('h', 50_000, { cargado: false })
    expect((await compactar(s2, 'h', null)).veredicto).toBe('rechazada')
    // Reanudar (lo que hace runCodexStream antes de compactar) y entonces sí.
    await s2.cliente.request('thread/resume', { threadId: 'h', excludeTurns: true })
    expect((await compactar(s2, 'h', { usados: 50_000, ventana: 258_400, fuente: 'journal', en: 1 })).veredicto).toBe('terminada-pendiente')
    expect(s2.enviados.filter(m => m.method === 'thread/compact/start')).toHaveLength(2)
  })

  it('cambio de modelo a mitad: la compactación sigue el hilo y la verificación compara tokens, no el modelo', async () => {
    const s = nuevo()
    const { thread } = await s.cliente.request<{ thread: { id: string } }>('thread/start', { model: 'gpt-sim' })
    await turno(s, thread.id, 'a'.repeat(40_000))
    const antes = (await turno(s, thread.id, 'cambia', { model: 'gpt-sim-mini' })).uso
    expect(s.hilos.get(thread.id)!.modelo).toBe('gpt-sim-mini')
    const r = await compactar(s, thread.id, antes)
    expect(confirmarConTurno(r, (await turno(s, thread.id, 'ok', { model: 'gpt-sim' })).uso).veredicto).toBe('verificada')
  })

  it('errores del proveedor: un turno fallido no deja el hilo trabado y la compactación posterior corre; una compactación fallida no se maquilla', async () => {
    const s = nuevo({ guionTurno: 'falla-proveedor' })
    s.sembrarHilo('h', 60_000)
    expect((await turno(s, 'h', 'hola')).estado).toBe('failed')
    expect((await compactar(s, 'h', { usados: 60_000, ventana: 258_400, fuente: 'journal', en: 1 })).veredicto).toBe('terminada-pendiente')
    s.guionCompactacion = 'falla'
    const r = await compactar(s, 'h', null)
    expect(r.veredicto).toBe('fallida')
    expect(r.exito).toBe(false)
  })

  it('herramienta pendiente: con un turno esperando aprobación no se compacta ni se interrumpe ese turno', async () => {
    const s = nuevo({ guionTurno: 'herramienta-pendiente' })
    s.sembrarHilo('h', 60_000)
    const pedidos: string[] = []
    s.cliente.onServerRequest(req => pedidos.push(req.method))
    await s.cliente.request('turn/start', { threadId: 'h', input: [{ type: 'text', text: 'corre algo' }] })
    await new Promise(r => setTimeout(r, 10))
    expect(pedidos).toEqual(['item/commandExecution/requestApproval'])
    const r = await compactar(s, 'h', null)
    expect(r.veredicto).toBe('rechazada')
    expect(r.error).toMatch(/active turn/)
    expect(s.enviados.some(m => m.method === 'turn/interrupt')).toBe(false)
  })

  it('operación interrumpida en un motor sin compactación nativa: la continuidad no abre nada si la semilla no verifica', () => {
    const original: TurnoOriginal[] = [
      { id: 'a:u', rol: 'usuario', autor: 'dueno', texto: 'Sí, dale con la prueba.' },
      { id: 'a:h:1', rol: 'herramienta', autor: 'externo', ok: false, texto: 'Bash: interrumpido' },
    ]
    const s = construirSemilla(original, { proveedor: 'opencode', sesionOriginal: 'ses-1', conversacion: 'c' })
    expect(s.resultados).toEqual([]) // una herramienta interrumpida no es un resultado comprobado
    s.resultados.push({ turno: 'a:h:1', texto: 'Bash: interrumpido', evidencia: 'herramienta-ok' })
    const v = verificarSemilla(s, original)
    expect(v.valida).toBe(false)
    expect(textoSemilla(construirSemilla(original, { proveedor: 'opencode', sesionOriginal: 'ses-1', conversacion: 'c' }), 'ses-1')).toContain('Resultados ya comprobados: ninguno')
  })
})
