import { mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cargarConfig, cargarFichas, cargarPreguntas, cargarPrompts } from './datos.js'
import type { Lanzador } from './modelo.js'
import { auditarDados, claveCondicion, correrCorrida, Cupo, dados, tomarCandado, turnosDe, type Condicion } from './partida.js'

/** Un `claude` falso: contesta por rol leyendo el turno y emite stream-json como el CLI real (init → assistant → result). */
function claudeFalso(o: { modelo?: string; arbitro?: (entrada: string, n: number) => Record<string, unknown>; fallarPrimero?: boolean } = {}) {
  const llamadas: { argv: string[]; entrada: string }[] = []
  let arbitros = 0, enVuelo = 0, maxVuelo = 0, fallo = !!o.fallarPrimero
  const lanzar: Lanzador = async (argv, entrada) => {
    llamadas.push({ argv, entrada })
    enVuelo++; maxVuelo = Math.max(maxVuelo, enVuelo)
    await new Promise(r => setTimeout(r, 5))
    enVuelo--
    const modelo = o.modelo ?? argv[argv.indexOf('--model') + 1]
    let r: Record<string, unknown>
    if (entrada.includes('FASE 1 · DIPLOMACIA')) r = { lectura: 'espero', declaracion_publica: 'Nada cambia.', mensajes_privados: [{ para: 'israel', texto: 'calma' }, { para: 'marte', texto: 'hola' }] }
    else if (entrada.includes('FASE 2 · ACCIONES')) r = { decisiones: [{ accion: 'esperar', cuando: 'dic', condicion: '' }], respuestas: [], nota_para_mi: 'nada' }
    else if (entrada.includes('Adjudica el periodo')) r = o.arbitro ? o.arbitro(entrada, ++arbitros) : { p_pregunta: 0.8, eventos_inciertos: [], cronologia: [{ fecha: '2026-12-10', hecho: 'calma' }], estado_del_tablero: 'calma', resolucion: { estado: entrada.includes('ÚLTIMO TURNO') ? 'SI' : 'ABIERTA', fecha: null, explicacion: 'sin ataques' } }
    else r = { p: 0.7, razon: 'tasa base' }
    if (fallo) { fallo = false; return { lineas: ['{"type":"system","subtype":"init","session_id":"s","model":"' + modelo + '","tools":[],"apiKeySource":"none"}', 'no es json'], codigo: 0, stderr: '' } }
    const texto = '```json\n' + JSON.stringify(r) + '\n```'
    return {
      lineas: [
        JSON.stringify({ type: 'system', subtype: 'init', session_id: 's1', model: modelo, tools: [], apiKeySource: 'none', claude_code_version: '9.9.9' }),
        JSON.stringify({ type: 'assistant', session_id: 's1', message: { content: [{ type: 'text', text: texto }] } }),
        JSON.stringify({ type: 'result', subtype: 'success', session_id: 's1', result: texto, total_cost_usd: 0.01, usage: { input_tokens: 10, output_tokens: 5 } }),
      ], codigo: 0, stderr: '',
    }
  }
  return { lanzar, llamadas, maxVuelo: () => maxVuelo }
}

const base = () => {
  const config = cargarConfig()
  const preguntas = cargarPreguntas('v1'), prompts = cargarPrompts('v1'), fichas = cargarFichas('v1')
  const q = preguntas.preguntas.find(x => x.id === 'P01')!
  const condicion: Condicion = { tipo: 'simulacion', modelo: 'claude-opus-5-5', modeloOrigen: 'prueba', prompts, fichas, preguntas, turnos: 2 }
  return { config, preguntas, prompts, fichas, q, condicion, dir: mkdtempSync(join(tmpdir(), 'mundo-partidas-')) }
}

describe('turnos y dados', () => {
  it('parte el periodo en turnos contiguos que terminan en la fecha de resolución', () => {
    const t = turnosDe('2026-12-02', '2026-12-31', 2)
    expect(t.map(x => [x.desde, x.hasta, x.ultimo])).toEqual([['2026-12-02', '2026-12-16', false], ['2026-12-17', '2026-12-31', true]])
    expect(t[0].texto).toBe('del 2 de diciembre de 2026 al 16 de diciembre de 2026')
    expect(turnosDe('2026-12-02', '2027-06-30', 3).at(-1)!.hasta).toBe('2027-06-30')
    expect(() => turnosDe('2026-12-02', '2026-11-30', 2)).toThrow(/venció/)
  })
  it('los dados son reproducibles por semilla y están en 1..100', () => {
    const a = dados('s|P01|1|t1', 30)
    expect(dados('s|P01|1|t1', 30)).toEqual(a)
    expect(dados('s|P01|2|t1', 30)).not.toEqual(a)
    expect(a.every(x => Number.isInteger(x) && x >= 1 && x <= 100)).toBe(true)
  })
  it('audita al árbitro: dado inexistente, valor cambiado u «ocurre» que contradice dado ≤ 100·p', () => {
    const d = [10, 90]
    expect(auditarDados([{ evento: 'a', p: 0.5, dado: 'D1', valor: 10, ocurre: true }], d)).toEqual([])
    expect(auditarDados([{ evento: 'b', p: 0.5, dado: 'D2', valor: 40, ocurre: true }], d)).toHaveLength(2)
    expect(auditarDados([{ evento: 'c', p: 0.5, dado: 'D9', valor: 1, ocurre: true }], d)[0]).toMatch(/no existe/)
  })
})

describe('corredor con un claude falso', () => {
  it('juega N partidas, agrega con Jeffreys, nunca pasa de 3 procesos y registra el modelo que reportó el CLI', async () => {
    const b = base()
    const f = claudeFalso()
    const c = await correrCorrida({ dirPartidas: b.dir, pregunta: b.q, condicion: b.condicion, config: b.config, prompts: b.prompts, fichas: b.fichas, lanzar: f.lanzar, n: 4 })
    expect(c.estado).toBe('completa')
    expect(c.jugadores).toEqual(['iran', 'israel', 'eeuu'])
    expect(c.resultado).toMatchObject({ k: 4, n: 4, invalidas: 0 })
    expect(c.resultado.p).toBeCloseTo(4.5 / 5)
    expect(c.resultado.pArbitroT1).toBeCloseTo(0.8)
    expect(f.maxVuelo()).toBeLessThanOrEqual(3)
    // 4 partidas × 2 turnos × (3 jugadores × 2 fases + árbitro)
    expect(f.llamadas).toHaveLength(4 * 2 * 7)
    expect(c.medido).toMatchObject({ modelosEfectivos: ['claude-opus-5-5'], apiKeySources: ['none'], herramientas: [0], llamadas: 56 })
    // los jugadores no tienen herramientas ni ven la pregunta ni el precio
    for (const l of f.llamadas) {
      expect(l.argv.slice(l.argv.indexOf('--tools'), l.argv.indexOf('--tools') + 2)).toEqual(['--tools', ''])
      expect(l.argv).toContain('--strict-mcp-config')
      expect(l.argv.join(' ')).not.toMatch(/0\.785|78\.5/)
    }
    const jugadores = f.llamadas.filter(l => l.entrada.includes('FASE'))
    expect(jugadores.some(l => l.entrada.includes('This market will resolve') || l.entrada.includes(b.q.preguntaEs))).toBe(false)
    expect(f.llamadas.filter(l => l.entrada.includes('Adjudica el periodo')).every(l => l.entrada.includes('This market will resolve'))).toBe(true)
    // el mensaje a un id que no juega se descarta y queda el aviso
    const dip = JSON.parse(readFileSync(join(b.dir, 'P01', c.id, 'partida-01', 't1', 'diplomacia', 'iran.json'), 'utf8'))
    expect(dip.respuesta.mensajes_privados).toHaveLength(1)
    expect(dip.avisos[0]).toMatch(/marte/)
    // el buzón le llega a israel en la fase de acciones
    expect(f.llamadas.find(l => l.entrada.includes('Eres: Israel') && l.entrada.includes('FASE 2'))!.entrada).toMatch(/- de iran: calma/)
  })

  it('una partida que se decide NO en el turno 1 no juega el turno 2', async () => {
    const b = base()
    const f = claudeFalso({ arbitro: () => ({ p_pregunta: 0.3, eventos_inciertos: [], cronologia: [], estado_del_tablero: 'ataque', resolucion: { estado: 'no', fecha: '2026-12-09', explicacion: 'impacto' } }) })
    const c = await correrCorrida({ dirPartidas: b.dir, pregunta: b.q, condicion: b.condicion, config: b.config, prompts: b.prompts, fichas: b.fichas, lanzar: f.lanzar, n: 2 })
    expect(c.partidas.map(p => [p.estado, p.turno])).toEqual([['NO', 't1'], ['NO', 't1']])
    expect(c.resultado.p).toBeCloseTo(0.5 / 3)
    expect(f.llamadas).toHaveLength(2 * 7)
  })

  it('reintenta una respuesta ilegible y reanuda una corrida sin repetir llamadas', async () => {
    const b = base()
    const f = claudeFalso({ fallarPrimero: true })
    const c = await correrCorrida({ dirPartidas: b.dir, pregunta: b.q, condicion: b.condicion, config: b.config, prompts: b.prompts, fichas: b.fichas, lanzar: f.lanzar, n: 1 })
    expect(c.estado).toBe('completa')
    expect(f.llamadas).toHaveLength(15)
    const g = claudeFalso()
    const r = await correrCorrida({ dirPartidas: b.dir, pregunta: b.q, condicion: b.condicion, config: b.config, prompts: b.prompts, fichas: b.fichas, lanzar: g.lanzar, corridaId: c.id })
    expect(g.llamadas).toHaveLength(0)
    expect(r.resultado).toEqual(c.resultado)
    // otra condición no puede reanudar esa corrida
    await expect(correrCorrida({ dirPartidas: b.dir, pregunta: b.q, condicion: { ...b.condicion, modelo: 'otro-modelo' }, config: b.config, prompts: b.prompts, fichas: b.fichas, lanzar: g.lanzar, corridaId: c.id })).rejects.toThrow(/otra condición/)
  })

  it('el árbitro que deja ABIERTA en el último turno invalida la partida (no se cuenta), sin tumbar la corrida', async () => {
    const b = base()
    const f = claudeFalso({ arbitro: () => ({ p_pregunta: 0.5, eventos_inciertos: [], cronologia: [], estado_del_tablero: 'x', resolucion: { estado: 'ABIERTA' } }) })
    const c = await correrCorrida({ dirPartidas: b.dir, pregunta: b.q, condicion: b.condicion, config: { ...b.config, intentos: 1 }, prompts: b.prompts, fichas: b.fichas, lanzar: f.lanzar, n: 1 })
    expect(c.estado).toBe('incompleta')
    expect(c.resultado).toMatchObject({ n: 0, p: null, invalidas: 1 })
    expect(c.partidas[0].error).toMatch(/ABIERTA/)
  })

  it('directo: N muestras, p = promedio, con la pregunta y sin el precio', async () => {
    const b = base()
    const f = claudeFalso()
    const c = await correrCorrida({ dirPartidas: b.dir, pregunta: b.q, condicion: { ...b.condicion, tipo: 'directo' }, config: b.config, prompts: b.prompts, fichas: b.fichas, lanzar: f.lanzar, n: 3 })
    expect(c.resultado.n).toBe(3)
    expect(c.resultado.p).toBeCloseTo(0.7)
    expect(f.llamadas[0].entrada).toMatch(/This market will resolve/)
    expect(f.llamadas[0].entrada).not.toMatch(/0\.785/)
    expect(readdirSync(join(b.dir, 'P01', c.id)).filter(x => x.startsWith('muestra-'))).toHaveLength(3)
  })

  it('la clave de condición separa modelo, prompts, fichas y turnos', () => {
    const b = base()
    const k = claveCondicion(b.condicion)
    expect(k).toMatch(/^simulacion\|claude-opus-5-5\|prompts v1@[0-9a-f]{12}\|fichas v1@[0-9a-f]{12}\|T2$/)
    expect(claveCondicion({ ...b.condicion, modelo: 'x' })).not.toBe(k)
    expect(claveCondicion({ ...b.condicion, prompts: { ...b.prompts, huella: '000000000000' } })).not.toBe(k)
    expect(claveCondicion({ ...b.condicion, turnos: 3 })).not.toBe(k)
  })
})

describe('candado: una corrida a la vez por carpeta', () => {
  it('rechaza una segunda corrida viva, reemplaza el candado de un proceso muerto y se suelta', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mundo-candado-'))
    const soltar = tomarCandado(dir)
    expect(() => tomarCandado(dir, process.pid + 999_999)).toThrow(/una a la vez/)
    soltar()
    const otra = tomarCandado(dir, 2_147_483_000)  // pid que no existe: candado viejo
    expect(() => tomarCandado(dir)).not.toThrow()
    otra()
  })
})

describe('Cupo', () => {
  it('nunca deja correr más de n a la vez', async () => {
    const cupo = new Cupo(3)
    let vivos = 0, max = 0
    await Promise.all(Array.from({ length: 10 }, () => cupo.con(async () => { vivos++; max = Math.max(max, vivos); await new Promise(r => setTimeout(r, 3)); vivos-- })))
    expect(max).toBe(3)
  })
})

