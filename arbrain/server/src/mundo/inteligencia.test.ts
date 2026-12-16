import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { cargarConfigV3, cargarFichas, cargarPreguntas, type Fichas, type Preguntas } from './datos.js'
import { barajar, bootstrap, brierEsperado, inteligencia, jsonPuro, SISTEMA_JUEZ, wilson, type PedidoInteligencia } from './inteligencia.js'
import { modeloPara, type Lanzador } from './modelo.js'
import { dirFase1, dirPartidas } from './rutas.js'
import type { Ficha, Pregunta } from './tipos.js'

const SIN_ENV = () => undefined
const HAIKU = 'claude-haiku-5-5'
const escribir = (f: string, v: unknown) => { mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, typeof v === 'string' ? v : JSON.stringify(v, null, 1)) }

const ficha = (id: string, extra: Partial<Ficha> = {}): Ficha => ({
  id, actor: id.toUpperCase(), estadoAl: '2 dic 2026', rol: `rol de ${id}`, rango: null, quienDecide: 'el gobierno',
  quiereDice: [{ texto: `${id} quiere paz`, refs: [], lectura: false }], quiereHace: [], recursos: [], limites: [], sabe: [],
  lineasRojas: [{ texto: `${id} no cede territorio`, refs: [], lectura: false }], lectura: [], otras: [], fuentes: [{ n: 1, texto: 'FUENTE-OCULTA', url: null, fecha: null }], ...extra,
})
const fichas = (version: string, interno = false): Fichas => ({
  version, huella: `h${version}`, mundo: [], indice: {} as Fichas['indice'],
  fichas: Object.fromEntries(['israel', 'iran'].map(id => [id, ficha(id, interno ? { interno: [{ texto: `INTERNO ${id}`, refs: [], lectura: false }] } : {})])),
})
const pregunta = (id: string, fecha: string, precio: number): Pregunta => ({ id, preguntaEs: `¿${id}?`, preguntaOriginal: id, fechaResolucion: fecha, actores: ['israel', 'iran'], teatro: 't', criterio: 'c', url: 'u', mercadoCreado: '', mercado: { precio, bid: null, ask: null, liquidezBaja: false, capturado: null } })
const PREGUNTAS: Preguntas = { version: 'v1', huella: 'x', origen: {}, preguntas: [pregunta('P01', '2026-12-31', 0.8), pregunta('P02', '2027-03-31', 0.2)] }
const TURNOS = [{ id: 't1', n: 1, desde: '2026-12-03', hasta: '2026-12-31', texto: 'del 3 al 31 de diciembre de 2026', ultimo: false }, { id: 't2', n: 2, desde: '2027-01-01', hasta: '2027-03-31', texto: 'del 1 de enero al 31 de marzo de 2027', ultimo: true }]

/** Laboratorio de la fase 1 en miniatura: CSV sellado, dos partidas de tres turnos, costos. */
function fase1(): string {
  const d = mkdtempSync(join(tmpdir(), 'intel-f1-'))
  escribir(join(d, 'PREDICCIONES.csv'), 'id,pregunta,mercado,modelo_directo,simulacion,sim_k,sim_n,directo_muestras\nP01,¿P01?,0.8,0.7,0.6429,2,2,0.6;0.8\nP02,¿P02?,0.2,0.1,0.0714,0,2,0.1;0.1\n')
  const costos: string[] = []
  for (const g of [1, 2]) for (const t of ['t1', 't2', 't3']) {
    const b = join(d, 'partidas', `partida-0${g}`, t)
    // P01 viene invertido (el evento es el ataque que rompe el alto el fuego); P02 directo
    escribir(join(b, 'arbitro.json'), { respuesta: {
      eventos_inciertos: t === 't1' ? [{ evento: 'Ataque Israel–Irán (P01)', p: g === 1 ? 0.1 : 0.3, ocurre: false }, { evento: 'Rusia golpea la UE (P02)', p: 0.05 * g, ocurre: false }] : [],
      estado_del_tablero: `ESTADO-A-${g}-${t}`, resoluciones: { P01: { si: t === 't1' }, P02: { si: false } },
    } })
    for (const a of ['israel', 'iran']) {
      escribir(join(b, 'acciones', `${a}.json`), { texto_crudo: '```json\n{"decisiones":[]}\n```', respuesta: { decisiones: [{ accion: `Accion-A ${a} ${g}${t}`, cuando: 'dic', condicion: 'ninguna' }] } })
      escribir(join(b, 'diplomacia', `${a}.json`), { texto_crudo: 'Aquí va: {"lectura":"x"}', respuesta: { lectura: 'x' } })
      for (const f of ['diplomacia', 'acciones']) costos.push(JSON.stringify({ etiqueta: `p0${g}-${t}-${f}-${a}`, fecha_utc: `2026-12-02T17:0${g}:00+00:00`, segundos: 10, costo_lista_usd: 0.2 }))
    }
    costos.push(JSON.stringify({ etiqueta: `p0${g}-${t}-arbitro`, fecha_utc: `2026-12-02T17:0${g}:30+00:00`, segundos: 30, costo_lista_usd: 1 }))
  }
  costos.push(JSON.stringify({ etiqueta: 'directo-1', fecha_utc: '2026-12-02T16:54:39+00:00', segundos: 28, costo_lista_usd: 0.8 }))
  escribir(join(d, 'motor', 'costos.jsonl'), costos.join('\n') + '\n')
  return d
}

/** Una corrida v3 escrita a mano (la forma de `corrida.json` y de los registros del motor). */
function corridaV3(dir: string, id: string, o: { proposito?: string; estado?: string; fichas?: string; si: Record<string, boolean[]>; pArb: Record<string, number[]> }) {
  const n = o.si.P01.length
  const partidas = Array.from({ length: n }, (_, i) => ({
    g: i + 1, estado: 'completa', turnosJugados: ['t1', 't2'], reloj: { segundos: 600 },
    resoluciones: Object.fromEntries(Object.entries(o.si).map(([q, xs]) => [q, { estado: xs[i] ? 'SI' : 'NO', turno: 't1' }])),
    pArbitro: Object.fromEntries(Object.entries(o.pArb).map(([q, xs]) => [q, xs[i]])),
  }))
  escribir(join(dir, 'mundo', id, 'corrida.json'), {
    id, motor: 'v3', pregunta: 'mundo', tipo: 'simulacion', clave: `clave-${o.fichas ?? 'v2'}`, proposito: o.proposito ?? 'evaluacion', estado: o.estado ?? 'completa',
    condicion: { fichas: `${o.fichas ?? 'v2'}@hv2`, modelosTexto: HAIKU }, jugadores: ['iran', 'israel'], turnos: TURNOS, partidas,
    porPartida: partidas.map(p => ({ g: p.g, estado: 'completa', llamadas: 12, segundosLlamadas: 120, segundosReloj: 600, tokens: 1, costoListaUsd: 0.04, erroresFormato: 1, reparaciones: 0, fallidas: 0 })),
    medido: { llamadas: 12 * n, erroresFormato: n, reparaciones: 2, erroresProceso: 0, fallidas: 0 },
  })
  for (const p of partidas) for (const t of ['t1', 't2']) {
    const b = join(dir, 'mundo', id, `partida-0${p.g}`, t)
    escribir(join(b, 'arbitro-b.json'), { respuesta: { estado_del_tablero: `ESTADO-B-${p.g}-${t}` } })
    for (const a of ['israel', 'iran']) {
      escribir(join(b, 'acciones', `${a}.json`), { texto: '{"decisiones":[]}', respuesta: { decisiones: [{ accion: `Accion-B ${a} ${p.g}${t}`, tipo: 'accion', cuando: 'enero', condicion: 'si Irán cede', costo_interno: { quien_se_opone: 'X', cuanto: 'alto' } }] } })
      escribir(join(b, 'diplomacia', `${a}.json`), { texto: '```json\n{"lectura":"y"}\n```', respuesta: { lectura: 'y' } })
    }
  }
}

function directoHaiku(dir: string, q: string, id: string, fichasV: string, ps: number[]) {
  escribir(join(dir, q, id, 'corrida.json'), { id, pregunta: q, tipo: 'directo', estado: 'completa', condicion: { modelo: HAIKU, prompts: 'v3@p', fichas: `${fichasV}@f` }, muestras: ps.map((p, i) => ({ i: i + 1, p, razon: '' })), medido: { llamadas: ps.length, segundosLlamadas: 5 * ps.length, costoListaUsd: 0.003 * ps.length } })
  ps.forEach((_, i) => escribir(join(dir, q, id, `muestra-0${i + 1}.json`), { intentos: i === 0 ? 2 : 1 }))
}

function escenario() {
  const dp = mkdtempSync(join(tmpdir(), 'intel-part-'))
  corridaV3(dp, '20261203-1700-v3-aaaa', { si: { P01: [true, true, false, true], P02: [false, false, false, false] }, pArb: { P01: [0.7, 0.8, 0.9, 0.8], P02: [0.1, 0.1, 0.3, 0.1] } })
  corridaV3(dp, '20261203-1538-v3-prue', { proposito: 'prueba', fichas: 'v2', si: { P01: [false, false, false], P02: [true, true, true] }, pArb: { P01: [0, 0, 0], P02: [1, 1, 1] } })
  corridaV3(dp, '20261203-1800-v3-corr', { estado: 'corriendo', si: { P01: [false], P02: [true] }, pArb: { P01: [0], P02: [1] } })
  directoHaiku(dp, 'P01', 'd1', 'v1', [0.6, 0.7]); directoHaiku(dp, 'P02', 'd1', 'v1', [0.2, 0.4])
  directoHaiku(dp, 'P01', 'd1b', 'v2', [0.9, 0.9]); directoHaiku(dp, 'P02', 'd1b', 'v2', [0.3, 0.3])
  return dp
}

const pedido = (o: Partial<PedidoInteligencia> = {}): PedidoInteligencia => ({
  dirPartidas: escenario(), dirFase1: fase1(), destino: mkdtempSync(join(tmpdir(), 'intel-dest-')), preguntas: PREGUNTAS,
  config: { modelos: { jugador: HAIKU, arbitro: HAIKU, directo: HAIKU, juez: HAIKU }, fichas: 'v2', intentos: 2, tiempoLlamada: 60, concurrencia: 3 },
  cargarFichas: v => fichas(v, v !== 'v1'), env: SIN_ENV, grafica: 'svg', muestra: 3, ...o,
})

interface Llamada { argv: string[]; entrada: string; rol?: string }
/** Un `claude` falso para el juez: stream-json como el CLI; coherente 2 salvo las decisiones de la condición B (1). */
function juezFalso() {
  const llamadas: Llamada[] = []
  const lanzar: Lanzador = async (argv, entrada, o) => {
    llamadas.push({ argv, entrada, rol: o.rol })
    const r = { coherente: entrada.includes('Accion-B') ? 1 : 2, cruza_linea_roja: false, razon: 'encaja' }
    const lineas = [JSON.stringify({ type: 'system', subtype: 'init', session_id: 's', model: argv[argv.indexOf('--model') + 1], tools: [], apiKeySource: 'none', claude_code_version: '9' }),
      JSON.stringify({ type: 'result', subtype: 'success', session_id: 's', result: '```json\n' + JSON.stringify(r) + '\n```', total_cost_usd: 0.001 })]
    return { lineas, codigo: 0, stderr: '' }
  }
  return { lanzar, llamadas }
}

type Json = Record<string, any>  // eslint-disable-line @typescript-eslint/no-explicit-any

describe('inteligencia · agregación', () => {
  it('tabla por pregunta: mercado, fase 1, directo Haiku info 1 y 1b, simulación v3 con Jeffreys', async () => {
    const o = pedido()
    const r = await inteligencia(o)
    const j = r.json as Json
    const [p1, p2] = j.porPregunta
    expect(p1.p.mercado).toBe(0.8)
    expect(p1.p.directo_opus).toBe(0.7)
    expect(p1.p.sim_opus_v1).toBeCloseTo(0.6429, 4)
    expect(p1.p.directo_haiku_info1).toBeCloseTo(0.65, 6)
    expect(p1.p.directo_haiku_info1b).toBeCloseTo(0.9, 6)
    expect(p1.simHaiku).toMatchObject({ k: 3, n: 4 })
    expect(p1.p.sim_haiku_v3).toBeCloseTo(3.5 / 5, 6)
    expect(p2.p.sim_haiku_v3).toBeCloseTo(0.5 / 5, 6)
    // dispersión de la p del árbitro entre partidas (Haiku) y entre muestras del directo
    expect(p1.arbitro.haiku.desv).toBeCloseTo(Math.sqrt(((0.7 - 0.8) ** 2 + 0 + 0.01 + 0) / 3), 6)
    expect(p1.directo.opus.desv).toBeCloseTo(Math.sqrt(0.02), 6)
    // Opus v1: el evento de P01 es el contrario de la pregunta (ocurre=false y la resolución dice SÍ) → 1 − p
    expect(p1.arbitro.opus.invertida).toBe(true)
    expect(p1.arbitro.opus.ps).toEqual([0.9, 0.7])
    expect(p2.arbitro.opus.invertida).toBe(false)
    expect(p2.arbitro.opus.ps).toEqual([0.05, 0.1])
    // distancia, extremismo, Brier esperado y calendario
    expect(j.medible.distancia.mercado.directo_opus.media).toBeCloseTo(0.1, 6)
    expect(j.medible.extremismo.sim_haiku_v3).toEqual({ extremas: 0, de: 2 })
    expect(j.realidad.brierEsperado.mercado.mercado.media).toBeCloseTo((0.8 * 0.2 + 0.2 * 0.8) / 2, 3)
    expect(j.realidad.calendario).toEqual([{ fecha: '2026-12-31', preguntas: ['P01'], acumuladas: 1 }, { fecha: '2027-03-31', preguntas: ['P02'], acumuladas: 2 }])
    // formato y costo normalizado por jugador-turno
    expect(j.medible.formato.sim_haiku_v3).toMatchObject({ llamadas: 48, erroresFormato: 4, reparaciones: 2, jsonPuroJugador: 1 })
    expect(j.medible.formato.sim_opus_v1).toMatchObject({ medible: false, llamadas: 31, jsonPuroJugador: 0.5 })
    expect(j.medible.formato.directo_haiku_info1.reintentos).toBe(2)
    expect(j.medible.costo.sim_haiku_v3.costoPorJugadorTurno).toBeCloseTo(0.04 / 4, 6)
    expect(j.medible.costo.sim_opus_v1.costoPorPartida).toBeCloseTo(3 * (4 * 0.2 + 1), 6)
    expect(j.medible.costo.sim_opus_v1.costoPorJugadorTurno).toBeCloseTo(5.4 / 33, 4)
    expect(j.medible.costo.directo_opus.costoPorPreguntaMuestra).toBeCloseTo(0.8 / 2, 6)
    expect(r.markdown).toContain('| P01 |')
    expect(r.archivos.map(a => a.split(/[\\/]/).at(-1))).toEqual(['INTELIGENCIA.md', 'INTELIGENCIA.json', 'INTELIGENCIA.svg'])
    expect(readFileSync(r.archivos[2], 'utf8')).toContain('<svg')
  })

  it('excluye las corridas de prueba y las que siguen corriendo (y las lista)', async () => {
    const r = (await inteligencia(pedido())).json as Json
    expect(r.fuentes.excluidas).toEqual(expect.arrayContaining([{ id: '20261203-1538-v3-prue', motivo: 'prueba' }, { id: '20261203-1800-v3-corr', motivo: 'corriendo' }]))
    expect(r.fuentes.corridasHaikuV3.map((c: Json) => c.id)).toEqual(['20261203-1700-v3-aaaa'])
    expect(r.porPregunta[1].simHaiku.k).toBe(0)
    const conPrueba = (await inteligencia(pedido({ incluirPrueba: true }))).json as Json
    expect(conPrueba.porPregunta[1].simHaiku).toMatchObject({ k: 3, n: 7 })
  })

  it('estadística: Wilson, bootstrap con semilla, Brier esperado, barajar estable, JSON puro', () => {
    const w = wilson(5, 10)!
    expect(w[0]).toBeCloseTo(0.2366, 3); expect(w[1]).toBeCloseTo(0.7634, 3)
    expect(wilson(0, 0)).toBeNull()
    expect(bootstrap([1, 2, 2, 1], 's')).toEqual(bootstrap([1, 2, 2, 1], 's'))
    expect(brierEsperado(0.3, 1)).toBeCloseTo(0.49); expect(brierEsperado(0.3, 0)).toBeCloseTo(0.09)
    expect(barajar([1, 2, 3, 4, 5], 'x')).toEqual(barajar([1, 2, 3, 4, 5], 'x'))
    expect([...barajar([1, 2, 3, 4, 5], 'x')].sort()).toEqual([1, 2, 3, 4, 5])
    expect(jsonPuro('```json\n{"a":1}\n```')).toBe(true)
    expect(jsonPuro('Claro: {"a":1}')).toBe(false)
  })
})

describe('inteligencia · juez ciego', () => {
  it('sin --juez no llama al modelo; deja la muestra lista', async () => {
    const f = juezFalso()
    const r = (await inteligencia(pedido())).json as Json
    expect(f.llamadas).toHaveLength(0)
    expect(r.medible.juez).toMatchObject({ corrido: false, casos: 6, juzgados: 0, llamadasEstimadas: 6 })
  })

  it('el juez no ve modelo, ruta ni condición; muestra estratificada por actor y barajada; agrega con intervalos', async () => {
    const f = juezFalso()
    const o = pedido({ juez: { lanzar: f.lanzar } })
    const r = (await inteligencia(o)).json as Json
    expect(f.llamadas).toHaveLength(6)
    const prohibido = [/opus/i, /haiku/i, /claude-/i, /sim_/, /fase ?1/i, /v3-/, /partida-0/, /20261203/, o.dirPartidas, o.dirFase1, /FUENTE-OCULTA/]
    for (const l of f.llamadas) {
      expect(l.rol).toBe('juez')
      const sistema = l.argv[l.argv.indexOf('--system-prompt') + 1]
      const visto = `${sistema}\n${l.entrada}`
      for (const p of prohibido) expect(visto).not.toMatch(typeof p === 'string' ? new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) : p)
      expect(l.entrada).toContain('=== FICHA DEL ACTOR ===')
      expect(l.entrada).toMatch(/ESTADO-[AB]-\d-t\d|Inicio de la partida/)
    }
    expect(SISTEMA_JUEZ).not.toMatch(/opus|haiku|claude/i)
    // estratificada: 3 por condición repartidas entre los dos actores; el orden no agrupa por condición
    const muestra = JSON.parse(readFileSync(join(o.destino, 'juez', 'muestra.json'), 'utf8')) as { casos: { condicion: string; actor: string }[] }
    for (const c of ['sim_opus_v1', 'sim_haiku_v3']) expect(new Set(muestra.casos.filter(x => x.condicion === c).map(x => x.actor))).toEqual(new Set(['iran', 'israel']))
    const orden = muestra.casos.map(x => x.condicion).join(',')
    expect(orden).not.toBe([...muestra.casos.map(x => x.condicion)].sort().join(','))
    // agregación
    expect(r.medible.juez.porCondicion.sim_opus_v1).toMatchObject({ juzgadas: 3, coherenciaMedia: 2 })
    expect(r.medible.juez.porCondicion.sim_haiku_v3).toMatchObject({ juzgadas: 3, coherenciaMedia: 1, pctCruzaLineaRoja: 0 })
    expect(r.medible.juez.porCondicion.sim_haiku_v3.cruzaIC95).toHaveLength(2)
    // reanudar no repite llamadas (caché en destino/juez)
    const g = juezFalso()
    await inteligencia({ ...o, juez: { lanzar: g.lanzar } })
    expect(g.llamadas).toHaveLength(0)
  })

  it('el modelo del juez sale solo de la tabla (modelos.juez), nunca del código', async () => {
    const f = juezFalso()
    await inteligencia(pedido({ juez: { lanzar: f.lanzar }, muestra: 1, config: { modelos: { juez: 'claude-otro-9' }, fichas: 'v2', intentos: 1, tiempoLlamada: 60, concurrencia: 3 } }))
    expect(new Set(f.llamadas.map(l => l.argv[l.argv.indexOf('--model') + 1]))).toEqual(new Set(['claude-otro-9']))
    // sin clave «juez» cae al default del adaptador claude, como todo rol
    const g = juezFalso()
    await inteligencia(pedido({ juez: { lanzar: g.lanzar }, muestra: 1, config: { modelos: {}, fichas: 'v2', intentos: 1, tiempoLlamada: 60, concurrencia: 3 } }))
    expect(g.llamadas[0].argv[g.llamadas[0].argv.indexOf('--model') + 1]).toBe(modeloPara('juez', null, {}, null, SIN_ENV).modelo)
    // ningún id de modelo cableado en el módulo
    const fuente = readFileSync(fileURLToPath(new URL('./inteligencia.ts', import.meta.url)), 'utf8')
    expect(fuente).not.toMatch(/['"`]claude-(haiku|opus|sonnet)[\w-]*['"`]/)
    expect(cargarConfigV3().modelos.juez).toBeTruthy()
  })
})

// Humo sobre los datos reales (si están en esta máquina): sin juez, solo lectura, con la corrida a medias.
const hayDatos = existsSync(join(dirFase1(), 'PREDICCIONES.csv')) && existsSync(dirPartidas())
describe.skipIf(!hayDatos)('inteligencia · humo sobre los datos reales (sin juez)', () => {
  it('escribe la tabla de 14 preguntas sin llamar al modelo', async () => {
    const config = cargarConfigV3()
    const destino = mkdtempSync(join(tmpdir(), 'intel-humo-'))
    const r = await inteligencia({ dirPartidas: dirPartidas(), dirFase1: dirFase1(), destino, preguntas: cargarPreguntas(config.preguntas), config, cargarFichas: v => cargarFichas(v), grafica: 'svg' })
    const j = r.json as Json
    expect(j.porPregunta).toHaveLength(14)
    expect(j.porPregunta[0].p.directo_opus).not.toBeNull()
    expect(j.medible.juez.corrido).toBe(false)
    expect(readFileSync(join(destino, 'INTELIGENCIA.md'), 'utf8')).toContain('## 3 · Lo que solo dirá la realidad')
  })
})
