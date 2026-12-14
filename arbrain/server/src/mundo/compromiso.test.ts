import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  anclaParaCodificador, calcularPregunta, codificar, entradaCodificador, fiabilidad, mediaPonderada, medianaPonderada, mulberry32, phi, probabilidad, promediar,
  recortar, redactarMercado, validarCodificacion, validarPrerregistro, type ActorCod, type Codificacion, type Prerregistro, type PreguntaPre,
} from './compromiso.js'
import { leerCsv } from './compromiso-cli.js'
import { modeloPara } from './modelo.js'
import { Cupo } from './partida.js'
import type { Pregunta } from './tipos.js'

const SIN_ENV = () => undefined
const actor = (id: string, x: number, s: number, c: number, ancho = 0): ActorCod => ({ id, x, x_min: x - ancho, x_max: x + ancho, s, s_min: s, s_max: s, c, c_min: c, c_max: c, sin_dato: false, base: '' })

describe('fórmula del compromiso (Achen / DEU)', () => {
  it('x̂ = Σ c·s·x / Σ c·s', () => {
    expect(mediaPonderada([{ x: 0, c: 100, s: 100 }, { x: 100, c: 100, s: 100 }])).toBeCloseTo(50, 10)
    // el doble de c·s jala el doble: (2·0 + 1·90) / 3 = 30
    expect(mediaPonderada([{ x: 0, c: 100, s: 80 }, { x: 90, c: 50, s: 80 }])).toBeCloseTo(30, 10)
    // un actor con s = 0 no pesa
    expect(mediaPonderada([{ x: 20, c: 100, s: 50 }, { x: 100, c: 100, s: 0 }])).toBeCloseTo(20, 10)
    expect(() => mediaPonderada([{ x: 20, c: 0, s: 50 }])).toThrow(/Σ c·s = 0/)
  })
  it('mediana ponderada: la posición donde el peso acumulado llega a la mitad', () => {
    expect(medianaPonderada([{ x: 10, c: 40, s: 100 }, { x: 50, c: 30, s: 100 }, { x: 90, c: 30, s: 100 }])).toBe(50)
    expect(medianaPonderada([{ x: 10, c: 100, s: 100 }, { x: 90, c: 10, s: 100 }])).toBe(10)
  })
  it('Φ coincide con la normal estándar', () => {
    expect(phi(0)).toBeCloseTo(0.5, 7)
    expect(phi(1.959964)).toBeCloseTo(0.975, 5)
    expect(phi(-1)).toBeCloseTo(0.158655, 5)
    expect(phi(1) + phi(-1)).toBeCloseTo(1, 7)
  })
  it('sin rango, P(SÍ) = Φ((x̂ − T)/σ) recortado a [0.02, 0.98]', () => {
    const o = { T: 50, sigma: 28, sorteos: 100, recorte: [0.02, 0.98] as [number, number], semilla: 't' }
    const p = probabilidad([actor('a', 22, 80, 100), actor('b', 50, 40, 50)], o)
    const xhat = (22 * 8000 + 50 * 2000) / 10000
    expect(p.xhat).toBeCloseTo(xhat, 10)
    expect(p.p).toBeCloseTo(phi((xhat - 50) / 28), 10)
    expect(probabilidad([actor('a', 0, 100, 100)], o).p).toBeCloseTo(phi(-50 / 28), 10) // 0.037: dentro del recorte
  })
  it('el recorte se aplica después de promediar los sorteos', () => {
    const o = { T: 50, sigma: 10, sorteos: 50, recorte: [0.02, 0.98] as [number, number], semilla: 't' }
    expect(probabilidad([actor('a', 0, 100, 100)], o).p).toBe(0.02)
    expect(probabilidad([actor('a', 100, 100, 100)], o).p).toBe(0.98)
    expect(probabilidad([actor('a', 0, 100, 100)], o).pCruda).toBeLessThan(0.02)
    expect(recortar(0.5, [0.02, 0.98])).toBe(0.5)
  })
  it('con rangos, P es la media de Φ sobre los sorteos y es reproducible por semilla', () => {
    const o = { T: 50, sigma: 28, sorteos: 10_000, recorte: [0.02, 0.98] as [number, number], semilla: 'fase-1c/P01' }
    const as = [actor('a', 30, 90, 100, 20), actor('b', 70, 50, 60, 10)]
    const p1 = probabilidad(as, o), p2 = probabilidad(as, o)
    expect(p1.p).toBe(p2.p)
    // convexidad: con rango simétrico la media de Φ no es Φ del centro, pero queda cerca
    expect(Math.abs(p1.p - phi((p1.xhat - 50) / 28))).toBeLessThan(0.02)
    expect(p1.xhatP5).toBeLessThan(p1.xhat)
    expect(p1.xhatP95).toBeGreaterThan(p1.xhat)
    expect(probabilidad(as, { ...o, semilla: 'otra' }).p).not.toBe(p1.p)
  })
  it('mulberry32 da uniformes en [0, 1) con media ~0.5', () => {
    const r = mulberry32(42)
    let s = 0
    for (let i = 0; i < 20_000; i++) { const u = r(); expect(u).toBeGreaterThanOrEqual(0); expect(u).toBeLessThan(1); s += u }
    expect(s / 20_000).toBeCloseTo(0.5, 2)
  })
})

describe('codificaciones', () => {
  const q: PreguntaPre = { id: 'P99', documentos: ['jugadores/a.md'], continuo: 'c', anclas: { 0: 'a', 25: 'b', 50: 'MÍNIMO SÍ: c', 75: 'd', 100: 'e' }, statu_quo: 0.05, actores: [{ id: 'a', nombre: 'A', ficha: 'jugadores/a.md' }, { id: 'b', nombre: 'B', ficha: 'jugadores/a.md' }] }
  const bien = { pregunta: 'P99', actores: [{ id: 'a', x: 20, x_min: 10, x_max: 30, s: 80, s_min: 70, s_max: 90, c: 100, c_min: 90, c_max: 100, sin_dato: false, base: 'x' }, { id: 'b', x: '60', x_min: 50, x_max: 70, s: 40, s_min: 30, s_max: 50, c: 50, c_min: 40, c_max: 60, base: 'y' }] }
  it('valida actores exactos, números de 0 a 100 y min ≤ centro ≤ max', () => {
    const c = validarCodificacion(bien, q)
    expect(c.actores.map(a => a.x)).toEqual([20, 60])
    expect(() => validarCodificacion({ actores: [bien.actores[0]] }, q)).toThrow(/faltan \[b\]/)
    expect(() => validarCodificacion({ actores: [...bien.actores, { ...bien.actores[0], id: 'z' }] }, q)).toThrow(/sobran/)
    expect(() => validarCodificacion({ actores: [{ ...bien.actores[0], x: 120 }, bien.actores[1]] }, q)).toThrow(/0 a 100/)
    expect(() => validarCodificacion({ actores: [{ ...bien.actores[0], x: 40 }, bien.actores[1]] }, q)).toThrow(/x_min ≤ x ≤ x_max/)
  })
  it('promedia campo por campo y la fiabilidad mide desviación, 50, redondos y sin_dato', () => {
    const c1 = validarCodificacion(bien, q)
    const c2: Codificacion = { pregunta: 'P99', actores: c1.actores.map(a => ({ ...a, x: a.x + 10, x_max: a.x_max + 10, sin_dato: true })) }
    const m = promediar([c1, c2])
    expect(m[0].x).toBe(25)
    expect(m[0].x_max).toBe(35)
    expect(m[0].sin_dato).toBe(false) // empate 1 de 2: no es mayoría
    const f = fiabilidad([c1, c2])
    expect(f.porCampo.x.media).toBeCloseTo(Math.SQRT2 * 5, 6) // desv. muestral de {20, 30}
    expect(f.porCampo.s.media).toBe(0)
    expect(f.sinDato).toBe(0.5)
    expect(f.redondos10).toBe(1) // todos los centros son múltiplos de 10
    expect(f.en50).toBeCloseTo(2 / 12, 10) // c = 50 del actor b en cada una de las dos codificaciones (12 valores)
  })
  it('calcularPregunta une media, codificaciones sueltas, statu quo y etiqueta', () => {
    const pre = { calculo: { T: 50, sigma: 28, sorteos: 500, recorte: [0.02, 0.98], semilla: 's' }, etiquetas: { coercitiva: ['P99'], institucional: [] } } as unknown as Prerregistro
    const c1 = validarCodificacion(bien, q)
    const r = calcularPregunta(q, [c1, c1, c1], pre)
    expect(r.etiqueta).toBe('coercitiva')
    expect(r.statuQuo).toBe(0.05)
    expect(r.porCodificacion).toHaveLength(3)
    expect(r.prob.xhat).toBeCloseTo((20 * 8000 + 60 * 2000) / 10000, 10)
  })
})

describe('sin precios de mercado', () => {
  it('quita paréntesis, oraciones y referencias que mencionan Polymarket, y conserva lo demás', () => {
    const t = [
      '- **OTAN, 2 dic.** Rubio advirtió en Bruselas. Polymarket P02 (ataque ruso antes del 31 dic) subió de 16,1% a 23% entre el 2 y el 3 dic [63]. No encontré un nuevo impacto ruso.',
      '- **Qué gana:** la guerra cuesta €70.000 millones [24] y el riesgo de impactos (mercado P02 de Polymarket subió del 16,1% al 23% entre el 2 y el 3 dic) [29].',
      '63. Polymarket (API gamma, solo lectura) — Russia military action — capturado 3 dic 2026',
      '- **Petróleo.** El 2 dic, Brent por encima de US$96 y WTI algo arriba de US$87 (CBS) [47].',
    ].join('\n')
    const r = redactarMercado(t)
    expect(r.texto).not.toMatch(/polymarket|mercado P\d\d|16,1%|23%/i)
    expect(r.texto).toContain('Rubio advirtió en Bruselas.')
    expect(r.texto).toContain('No encontré un nuevo impacto ruso.')
    expect(r.texto).toContain('la guerra cuesta €70.000 millones [24] y el riesgo de impactos [29].')
    expect(r.texto).toContain('WTI algo arriba de US$87 (CBS) [47]')
    expect(r.texto.split('\n')).toHaveLength(3)
    expect(r.quitadas).toBe(3)
  })
  it('la entrada del codificador no trae mercado ni la marca «MÍNIMO SÍ»', () => {
    const q: PreguntaPre = { id: 'P99', documentos: ['jugadores/a.md'], continuo: 'cont', anclas: { 0: 'cero', 25: 'v', 50: 'MÍNIMO SÍ: el umbral', 75: 'z', 100: 'cien' }, statu_quo: 0.05, actores: [{ id: 'a', nombre: 'A', ficha: 'jugadores/a.md' }] }
    const pregunta = { id: 'P99', preguntaEs: '¿Pasa?', fechaResolucion: '2027-03-31', criterio: 'Resolves Yes if…', mercado: { precio: 0.4321 } } as unknown as Pregunta
    const docs = { 'jugadores/a.md': { archivo: 'jugadores/a.md', texto: 'Ficha de A.', sha256: 'x', quitadas: 0 } }
    const e = entradaCodificador({ q, pregunta, documentos: docs, plantilla: '{{documentos}}\n{{id}} {{pregunta}} {{fecha_resolucion}} {{fecha}}\n{{criterio}}\n{{continuo}}\n{{anclas}}\n{{actores}}', fecha: '2026-12-03' })
    expect(e).toContain('- 50 = el umbral')
    expect(e).not.toMatch(/MÍNIMO SÍ|0\.4321|43 ?%/)
    expect(anclaParaCodificador('MÍNIMO SÍ: algo')).toBe('algo')
    expect(() => entradaCodificador({ q, pregunta, documentos: { 'jugadores/a.md': { ...docs['jugadores/a.md'], texto: 'Polymarket dice 40%' } }, plantilla: '{{documentos}}{{id}}{{pregunta}}{{fecha_resolucion}}{{fecha}}{{criterio}}{{continuo}}{{anclas}}{{actores}}', fecha: 'f' })).toThrow(/mercado/)
  })
})

describe('el prerregistro real de la 1c', () => {
  const f = join(process.env.ARBRAIN_MUNDO_FASE1 ?? join(process.env.HOME ?? '', 'Developer/labs/mapa-mundo-ia/2026-12-02-fase-1'), 'fase-1c', 'PRERREGISTRO-1c.json')
  let texto: string | null = null
  try { texto = readFileSync(f, 'utf8') } catch { /* sin laboratorio en esta máquina */ }
  it.skipIf(!texto)('es válido: 14 preguntas, una etiqueta cada una, T = 50, σ = 28, recorte [0.02, 0.98], 10 000 sorteos', () => {
    const p = JSON.parse(texto!) as Prerregistro
    expect(validarPrerregistro(p)).toEqual([])
    expect(p.calculo).toMatchObject({ T: 50, sigma: 28, recorte: [0.02, 0.98], sorteos: 10000 })
    expect(p.preguntas.filter(q => q.statu_quo === 0.95).map(q => q.id)).toEqual(['P01'])
    for (const id of ['P06', 'P07', 'P09', 'P11', 'P13']) expect(p.preguntas.find(q => q.id === id)!.actores.some(a => a.id.includes('-'))).toBe(true)
  })
})

describe('codificar con un claude falso', () => {
  let dir = ''
  afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }) })
  it('tres codificaciones por pregunta, por la tabla de modelos (rol compromiso), reintento con el motivo y caché en disco', async () => {
    dir = mkdtempSync(join(tmpdir(), 'compromiso-'))
    const q: PreguntaPre = { id: 'P99', documentos: ['jugadores/a.md'], continuo: 'c', anclas: { 0: 'a', 25: 'b', 50: 'MÍNIMO SÍ: c', 75: 'd', 100: 'e' }, statu_quo: 0.05, actores: [{ id: 'a', nombre: 'A', ficha: 'jugadores/a.md' }] }
    const pre = { fase: '1c', fecha: '2026-12-03', codificacion: { esfuerzo: 'medium', codificaciones_por_pregunta: 3 }, calculo: { T: 50, sigma: 28, recorte: [0.02, 0.98], sorteos: 10, semilla: 's' }, etiquetas: { coercitiva: ['P99'], institucional: [] }, preguntas: [q] } as unknown as Prerregistro
    const llamadas: { argv: string[]; entrada: string }[] = []
    const lanzar = async (argv: string[], entrada: string) => {
      llamadas.push({ argv, entrada })
      // la primera respuesta viene mal (x fuera del rango); el motor la devuelve con el motivo
      const x = llamadas.length === 1 ? 99 : 20
      const json = JSON.stringify({ pregunta: 'P99', actores: [{ id: 'a', x, x_min: 10, x_max: 30, s: 50, s_min: 40, s_max: 60, c: 100, c_min: 100, c_max: 100, sin_dato: false, base: 'b' }] })
      return { lineas: [JSON.stringify({ type: 'system', subtype: 'init', model: 'claude-haiku-5-5' }), JSON.stringify({ type: 'result', subtype: 'success', result: '```json\n' + json + '\n```', total_cost_usd: 0.001 })], codigo: 0, stderr: '' }
    }
    const modelo = modeloPara('compromiso', null, { compromiso: 'claude-haiku-5-5' }, null, SIN_ENV)
    expect(modelo.origen).toBe('config.json → modelos.compromiso')
    const pregunta = { id: 'P99', preguntaEs: '¿?', fechaResolucion: '2027-01-01', criterio: 'c' } as unknown as Pregunta
    const o = { pre, preguntas: [pregunta], documentos: { 'jugadores/a.md': { archivo: 'jugadores/a.md', texto: 'A', sha256: 'h', quitadas: 0 } }, plantillas: { sistema: 'Hoy {{fecha}}', pregunta: '{{documentos}}{{id}}{{pregunta}}{{fecha_resolucion}}{{fecha}}{{criterio}}{{continuo}}{{anclas}}{{actores}}' }, modelo, intentos: 2, dirSalida: dir, cx: { lanzar, cupo: new Cupo(3), config: { tiempoLlamada: 10 } } }
    const r = await codificar(o)
    expect(r.P99).toHaveLength(3)
    expect(llamadas).toHaveLength(4)
    expect(llamadas.every(l => l.argv[l.argv.indexOf('--model') + 1] === 'claude-haiku-5-5')).toBe(true)
    expect(llamadas.some(l => l.entrada.includes('RECHAZADA') && l.entrada.includes('x_min ≤ x ≤ x_max'))).toBe(true)
    expect(r.P99.reduce((s, x) => s + x.erroresFormato, 0)).toBe(1)
    await codificar(o) // ya está en disco: no llama otra vez
    expect(llamadas).toHaveLength(4)
  })
})

describe('leerCsv', () => {
  it('lee comillas, comas y comillas dobles', () => {
    expect(leerCsv('a,b\n1,"x, ""y"""\n')).toEqual([{ a: '1', b: 'x, "y"' }])
  })
})
