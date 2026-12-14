import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { calificar } from './arnes.js'
import { cargarConfig, cargarConfigV3, cargarFichas, cargarPreguntas, cargarPrompts, PLANTILLAS_V3, type Fichas } from './datos.js'
import { exportar1b, COLUMNAS_EXTRA, COLUMNAS_FASE1 } from './exportar1b.js'
import { csv, ETIQUETAS_INTERNO, Fase1Invalida, leerFichaMd } from './fase1.js'
import { emitirGloboV3, type PartidaGlobo } from './globo.js'
import { importarFase1 } from './importar.js'
import type { Lanzador } from './modelo.js'
import { fugasDeFichas, semillaDados, type Decision, type Desenlace } from './motor2.js'
import {
  claseSuma, correrCorridaV3, correrDirectoV3, efectoAplicado, repararJson, sujeto, sumarAlMarcador, validarAccionesV3, validarAdjudicacionV3, validarCronicaV3,
  type CorridaV3, type DesenlaceV3, type Pago, type RegistroV3,
} from './motor3.js'
import { dados, fichaTexto } from './partida.js'
import { conPresupuesto, Detenido, Presupuesto } from './presupuesto.js'
import { RAIZ_MUNDO } from './rutas.js'
import type { Ficha } from './tipos.js'

const SIN_ENV = () => undefined
const HAIKU = 'claude-haiku-5-5'
const IDS = ['china', 'cuba', 'eeuu', 'europa-otan', 'golfo', 'iran', 'israel', 'rusia', 'taiwan', 'ucrania', 'venezuela']
const COSTO = { quien_se_opone: 'los halcones del gabinete', cuanto: 'medio' }

interface Llamada { argv: string[]; sistema: string; entrada: string; modelo: string; n: number }
interface OpFalso {
  acciones?: (id: string, turno: string, intento: number) => Record<string, unknown>[]
  adjudicar?: (entrada: string, intento: number, base: Record<string, unknown>) => Record<string, unknown>
  cronica?: (entrada: string, intento: number, base: Record<string, unknown>) => Record<string, unknown>
  /** En la llamada número `limiteEn`, un rate_limit_event con este estado. */
  limiteEn?: number
  estadoLimite?: string
  avisoSiempre?: string
  /** Texto crudo (sin bloque) para la llamada n (p. ej. JSON cortado). */
  crudo?: (n: number, json: string) => string | null
  espera?: (entrada: string) => number
}

/** Un `claude` falso para el motor v3: contesta por fase, emite stream-json como el CLI y mide procesos en vuelo. */
function claudeV3(o: OpFalso = {}) {
  const llamadas: Llamada[] = []
  const intentos = new Map<string, number>()
  let enVuelo = 0, maxVuelo = 0
  const lanzar: Lanzador = async (argv, entrada) => {
    const modelo = argv[argv.indexOf('--model') + 1]
    const sistema = argv[argv.indexOf('--system-prompt') + 1]
    const n = llamadas.push({ argv, sistema, entrada, modelo, n: llamadas.length + 1 })
    enVuelo++; maxVuelo = Math.max(maxVuelo, enVuelo)
    await new Promise(r => setTimeout(r, o.espera?.(entrada) ?? 1))
    enVuelo--
    const id = entrada.match(/\(id: ([a-z-]+)\)/)?.[1] ?? ''
    const turno = entrada.match(/Turno (\d+) de \d+/)?.[1] ?? '?'
    const fase = entrada.includes('FASE 1 · DIPLOMACIA') ? 'D' : entrada.includes('FASE 2 · ACCIONES') ? 'C' : entrada.includes('FASE A · ADJUDICAR') ? 'A' : entrada.includes('FASE B · CRÓNICA') ? 'B' : 'X'
    const clave = `${turno}|${fase}|${id}|${entrada.match(/partida(\d+)/)?.[1] ?? ''}|${entrada.slice(0, 2000).length}|${entrada.includes('RECHAZADA POR EL MOTOR') ? 'r' : ''}`
    const intento = entrada.includes('RECHAZADA POR EL MOTOR') ? 2 : 1
    intentos.set(clave, (intentos.get(clave) ?? 0) + 1)
    let r: Record<string, unknown>
    if (fase === 'D') r = { lectura: `LECTURA-SECRETA-${id}`, declaracion_publica: `Declaración de ${id}.`, mensajes_privados: id === 'iran' ? [{ para: 'eeuu', texto: 'hablemos en Doha' }] : [] }
    else if (fase === 'C') r = { decisiones: o.acciones?.(id, turno, intento) ?? DECISIONES[id] ?? [{ accion: 'Esperar y ganar tiempo', tipo: 'abstencion', costo_interno: COSTO, para_el_estado: 'nada', para_el_gobierno: 'nada' }], respuestas: [], nota_para_mi: `NOTA-SECRETA-${id}` }
    else if (fase === 'A') {
      const ids = [...entrada.matchAll(/^- ([a-z-]+\.d\d+) · /gm)].map(m => m[1])
      const qs = [...entrada.matchAll(/^### (P\d+) /gm)].map(m => m[1])
      const base = { p_preguntas: Object.fromEntries(qs.map(q => [q, 0.6])), decisiones: ids.map(d => ({ id: d, p: 0.9, si_ejecuta: `${d} sale`, si_falla: `${d} se retrasa`, efectos: EFECTOS[d] ?? { ejecuta: { [d.split('.')[0]]: [0, 1, 1] }, falla: { [d.split('.')[0]]: [0, 0, -1] } }, depende_de: [], aplica: true, lugar: 'Doha, Qatar', lon: 51.53, lat: 25.29 })), eventos_mundo: [] }
      r = o.adjudicar ? o.adjudicar(entrada, intento, base) : base
    } else if (fase === 'B') {
      const qs = [...entrada.matchAll(/^### (P\d+) \(fecha límite [0-9-]+( · SE CIERRA EN ESTE TURNO)?\)/gm)].map(m => ({ id: m[1], cierra: !!m[2] }))
      const ids = entrada.match(/ESTADO INTERNO de cada país \(ids: ([a-z, -]+)\)/)?.[1].split(', ') ?? []
      const base = {
        cronologia: [{ fecha: '2026-12-10', hecho: 'Calma tensa en el Golfo.', quien: 'mundo', por: [], lugar: 'Ormuz', lon: 56.25, lat: 26.57 }], estado_del_tablero: 'Calma.',
        estado_interno: Object.fromEntries(ids.map(j => [j, { economia: `economía de ${j} T${turno}`, coalicion: 'estable', opinion: 'dividida', calendario: 'sin elecciones' }])),
        resoluciones: Object.fromEntries(qs.map(q => [q.id, q.cierra ? { estado: 'SI', fecha: null, explicacion: 'nada lo rompió', por: [], por_defecto: true } : { estado: 'ABIERTA', fecha: null, explicacion: '', por: [] }])),
      }
      r = o.cronica ? o.cronica(entrada, intento, base) : base
    } else r = { p: 0.42, razon: 'tasa base' }
    const lineas = [JSON.stringify({ type: 'system', subtype: 'init', session_id: 's', model: modelo, tools: [], apiKeySource: 'none', claude_code_version: '9.9.9' })]
    if (o.avisoSiempre) lineas.push(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: o.avisoSiempre, utilization: 0.82 } }))
    if (o.limiteEn === n) lineas.push(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: o.estadoLimite ?? 'rejected', utilization: 1 } }))
    const json = JSON.stringify(r)
    const t = o.crudo?.(n, json) ?? '```json\n' + json + '\n```'
    lineas.push(JSON.stringify({ type: 'result', subtype: 'success', session_id: 's', result: t, total_cost_usd: 0.002, usage: { input_tokens: 10, output_tokens: 5 } }))
    return { lineas, codigo: 0, stderr: '' }
  }
  return { lanzar, llamadas, maxVuelo: () => maxVuelo }
}

/** Israel decide NO atacar (abstención) y desplegar defensas; Irán negocia; EE.UU. y Rusia, lo suyo. */
const DECISIONES: Record<string, Record<string, unknown>[]> = {
  israel: [{ accion: 'No lanzar un ataque unilateral contra Irán', tipo: 'abstencion', cuando: 'todo el periodo', costo_interno: { quien_se_opone: 'Fulano y Mengano', cuanto: 'alto' }, para_el_estado: 'evita guerra', para_el_gobierno: 'costo con la derecha' },
    { accion: 'Desplegar Arrow y Cúpula de Hierro en alerta máxima', tipo: 'accion', cuando: 'dic', costo_interno: { quien_se_opone: 'nadie relevante', cuanto: 'nulo' }, para_el_estado: 'defensa', para_el_gobierno: 'imagen de firmeza' }],
  iran: [{ accion: 'Negociar en Doha un plan por fases con EE.UU.', tipo: 'accion', cuando: 'dic', costo_interno: { quien_se_opone: 'la Guardia Revolucionaria', cuanto: 'medio' }, para_el_estado: 'alivio de sanciones', para_el_gobierno: 'economía' }],
  eeuu: [{ accion: 'Negociar en Doha un plan por fases con Irán', tipo: 'accion', cuando: 'dic', costo_interno: { quien_se_opone: 'halcones republicanos', cuanto: 'bajo' }, para_el_estado: 'baja el petróleo', para_el_gobierno: 'gasolina barata' }],
  rusia: [{ accion: 'Lanzar una ofensiva de drones contra Kiev', tipo: 'accion', cuando: 'dic', costo_interno: { quien_se_opone: 'nadie', cuanto: 'bajo' }, para_el_estado: 'presión', para_el_gobierno: 'firmeza' }],
}
/** Cooperación Irán–EE.UU. (los dos ganan) y guerra Rusia–Ucrania (los dos pierden): suma NO cero. */
const EFECTOS: Record<string, Record<string, Record<string, number[]>>> = {
  'iran.d1': { ejecuta: { iran: [1, 2, 1], eeuu: [1, 1, 1] }, falla: { iran: [0, -1, -1] } },
  'eeuu.d1': { ejecuta: { eeuu: [1, 2, 1], iran: [1, 1, 0] }, falla: { eeuu: [0, 0, -1] } },
  'rusia.d1': { ejecuta: { rusia: [-1, -2, -1], ucrania: [-3, -2, 0] }, falla: { rusia: [-1, -1, -1], ucrania: [-1, 0, 0] } },
}

/** Copia de `arbrain/mundo` con la tabla de modelos y, si se pide, fichas v2 con segundo nivel (`interno`). */
function raizTemporal(o: { modelos?: Record<string, string | null>; motor?: (m: Record<string, unknown>) => void; fichasV2?: boolean } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'mundo3-raiz-'))
  for (const d of ['config.json', 'motores', 'prompts', 'fichas', 'preguntas']) cpSync(join(RAIZ_MUNDO, d), join(raiz, d), { recursive: true })
  const c = JSON.parse(readFileSync(join(raiz, 'config.json'), 'utf8')), m = JSON.parse(readFileSync(join(raiz, 'motores', 'v3.json'), 'utf8'))
  c.modelos = o.modelos ?? { jugador: HAIKU, arbitro: HAIKU, directo: HAIKU }
  m.fichas = o.fichasV2 ? 'v2' : 'v1'
  o.motor?.(m)
  writeFileSync(join(raiz, 'config.json'), JSON.stringify(c, null, 1)); writeFileSync(join(raiz, 'motores', 'v3.json'), JSON.stringify(m, null, 1))
  if (o.fichasV2) {
    const v1 = join(raiz, 'fichas', 'v1'), v2 = join(raiz, 'fichas', 'v2')
    cpSync(v1, v2, { recursive: true })
    for (const f of readdirSync(join(v2, 'jugadores'))) {
      const x = JSON.parse(readFileSync(join(v2, 'jugadores', f), 'utf8')) as Ficha
      x.interno = ETIQUETAS_INTERNO.map((e, i) => ({ texto: `**${e}:** INTERNO-SECRETO-${x.id}-${i} con texto suficientemente largo para la prueba [1].`, refs: [1], lectura: false }))
      writeFileSync(join(v2, 'jugadores', f), JSON.stringify(x, null, 1) + '\n')
    }
    const ind = JSON.parse(readFileSync(join(v2, 'indice.json'), 'utf8'))
    writeFileSync(join(v2, 'indice.json'), JSON.stringify({ ...ind, version: 'v2' }, null, 1))
  }
  return raiz
}

function base(raiz = raizTemporal()) {
  const config = cargarConfigV3(raiz)
  const preguntas = cargarPreguntas('v1', raiz), prompts = cargarPrompts('v3', raiz, PLANTILLAS_V3), fichas = cargarFichas(config.fichas, raiz)
  return { raiz, config, preguntas, prompts, fichas, dir: mkdtempSync(join(tmpdir(), 'mundo-v3-')) }
}
const correr = (b: ReturnType<typeof base>, lanzar: Lanzador, extra: Partial<Parameters<typeof correrCorridaV3>[0]> = {}) =>
  correrCorridaV3({ dirPartidas: b.dir, preguntas: b.preguntas, config: b.config, prompts: b.prompts, fichas: b.fichas, lanzar, n: 1, env: SIN_ENV, ...extra })
const leerReg = (f: string) => JSON.parse(readFileSync(f, 'utf8')) as RegistroV3
const esArbitro = (l: Llamada) => l.entrada.includes('FASE A · ADJUDICAR') || l.entrada.includes('FASE B · CRÓNICA')
const t1De = (b: ReturnType<typeof base>, c: CorridaV3, g = 1) => join(b.dir, 'mundo', c.id, `partida-${String(g).padStart(2, '0')}`, 't1')
const desenlacesDe = (dir: string) => (JSON.parse(readFileSync(join(dir, 'desenlaces.json'), 'utf8')) as { desenlaces: DesenlaceV3[] }).desenlaces

describe('motor v3 · partida de mundo completo con un claude falso', () => {
  it('11 actores juegan juntos; una partida adjudica las 14 preguntas cada una en el turno de su fecha; ≈3×(2×11+2) llamadas; reanuda sin llamar', async () => {
    const b = base()
    const f = claudeV3()
    const c = await correr(b, f.lanzar, { n: 2 })
    expect(c.estado).toBe('completa')
    expect(c.jugadores).toEqual(IDS)
    expect(c.preguntas).toHaveLength(14)
    expect(c.turnos.map(t => [t.id, t.desde, t.hasta])).toEqual([['t1', '2026-12-03', '2026-12-31'], ['t2', '2027-01-01', '2027-03-31'], ['t3', '2027-04-01', '2027-06-30']])
    expect(f.llamadas).toHaveLength(2 * 3 * (2 * 11 + 2))
    expect(f.maxVuelo()).toBeLessThanOrEqual(3)
    for (const q of c.preguntas) expect(c.resultados[q]).toMatchObject({ k: 2, n: 2, invalidas: 0 })
    const turno = (q: string) => c.partidas[0].resoluciones[q].turno
    expect([turno('P01'), turno('P02'), turno('P03'), turno('P08'), turno('P09'), turno('P14')]).toEqual(['t1', 't1', 't2', 't2', 't3', 't3'])
    expect(c.resultados.P01.pArbitro).toBeCloseTo(0.6)
    expect(c.resultados.P01.pArbitroDesv).toBe(0)
    expect(c.porPartida[0]).toMatchObject({ g: 1, estado: 'completa', llamadas: 72, erroresFormato: 0 })
    expect(c.porPartida[0].costoListaUsd).toBeCloseTo(0.144)
    expect(c.medido).toMatchObject({ llamadas: 144, erroresFormato: 0, modelosEfectivos: [HAIKU], apiKeySources: ['none'] })
    // el directo de la tabla y el globo leen la misma corrida; reanudar no llama de nuevo
    const g = claudeV3()
    const r = await correr(b, g.lanzar, { corridaId: c.id })
    expect(g.llamadas).toHaveLength(0)
    expect(r.resultados).toEqual(c.resultados)
  })

  it('throughput: varias partidas en vuelo sobre UN cupo de 3 (los 3 procesos ocupados mientras un árbitro piensa), nunca más de 3', async () => {
    const b = base()
    const enArbitro: number[] = []
    let vuelo = 0
    const f = claudeV3({ espera: e => (e.includes('FASE A · ADJUDICAR') ? 30 : 2) })
    const lanzar: Lanzador = async (argv, entrada, op) => {
      vuelo++
      if (entrada.includes('FASE A · ADJUDICAR')) setTimeout(() => enArbitro.push(vuelo), 15)
      try { return await f.lanzar(argv, entrada, op) } finally { vuelo-- }
    }
    const c = await correr(b, lanzar, { n: 3 })
    expect(c.estado).toBe('completa')
    expect(f.maxVuelo()).toBe(3)
    // mientras algún árbitro pensaba, el cupo estaba lleno con llamadas de otras partidas
    expect(Math.max(...enArbitro)).toBe(3)
  })
})

describe('v3 · el dado decide la ejecución, nunca la intención (re-verificado)', () => {
  const fx = () => cargarFichas('v1').fichas
  const alias = () => cargarConfigV3().alias

  it('sujeto: un texto que EMPIEZA por un jugador (o su alias) es acto suyo; «Protestas en Teherán» o «Hezbolá … Israel», no', () => {
    const s = (t: string) => sujeto(t, IDS, fx(), alias())
    expect(s('Israel bombardea Isfahán')).toEqual(['israel'])
    expect(s('Las FDI atacan lanzadores')).toEqual(['israel'])
    expect(s('Fuerzas israelíes golpean Teherán')).toEqual(['israel'])
    expect(s('El Kremlin ordena una ofensiva')).toEqual(['rusia'])
    expect(s('La Guardia Revolucionaria cierra Ormuz')).toEqual(['iran'])
    expect(s('Protestas masivas en Teherán por la inflación')).toEqual([])
    expect(s('Hezbolá dispara cohetes al norte de Israel')).toEqual([])
    expect(s('La economía rusa se contrae')).toEqual([])
  })

  it('«quien» de un evento o de un hecho: jugador si ES o EMPIEZA por él; la oposición o los manifestantes de un país son mundo (fallo real de la prueba 1)', () => {
    const F = fx(), al = alias()
    const reglas = { decisiones: [] as Decision[], preguntas: ['P01'], jugadores: IDS, fichas: F, alias: al, maxEventos: 10, pagos: { min: -3, max: 3 } }
    const adj = (eventos: Record<string, unknown>[]) => ({ p_preguntas: { P01: 0.5 }, decisiones: [], eventos_mundo: eventos })
    const ev = (quien: string, evento = 'Algo pasa') => ({ id: 'm1', evento, quien, p: 0.3, si_ocurre: 'x' })
    // los tres rechazos reales del 3 dic (Haiku 5.5, prueba 1): en v3 son eventos del mundo legítimos
    for (const q of ['Gadi Eisenkot y la Knéset de oposición (no jugadores)', 'Manifestantes civiles en Irán (no jugadores)', 'Vecinos de La Habana y Matanzas (no jugadores)', 'Gadi Eisenkot, líder de Yashar (oposición)'])
      expect(() => validarAdjudicacionV3(adj([ev(q)]), reglas), q).not.toThrow()
    for (const q of ['Israel', 'israel', 'la Fuerza Aérea de las FDI', 'Guardia Revolucionaria', 'El Kremlin'])
      expect(() => validarAdjudicacionV3(adj([ev(q)]), reglas), q).toThrow(/es un jugador/)
    expect(() => validarAdjudicacionV3(adj([ev('Hezbolá', 'Las FDI atacan Isfahán')]), reglas)).toThrow(/el evento empieza por israel/)
    // crónica: «Manifestantes en Teherán» es mundo; «Israel bombardea…» con quien «mundo» es de Israel
    const reglasB = { desenlaces: [], declarantes: [], jugadores: IDS, fichas: F, alias: al, abiertas: [], maxHechos: 20 }
    const ok = validarCronicaV3({ cronologia: [{ fecha: '2026-12-20', hecho: 'Protestas masivas en Teherán por la inflación', quien: 'Manifestantes en Irán', por: [] }], estado_del_tablero: 'x', estado_interno: {}, resoluciones: {} }, reglasB)
    expect((ok.cronologia as Record<string, unknown>[])[0]).toMatchObject({ quien: 'mundo', quien_declarado: 'Manifestantes en Irán' })
    expect(() => validarCronicaV3({ cronologia: [{ fecha: '2026-12-20', hecho: 'Israel bombardea Isfahán', quien: 'mundo', por: [] }], estado_del_tablero: 'x', estado_interno: {}, resoluciones: {} }, reglasB)).toThrow(/hecho atribuido a israel|hecho de israel/)
    // un hecho sin decisión junto a otros válidos se DESCARTA (no entra al mundo) y se cuenta; sin ninguno válido, se rechaza
    const av0: string[] = []
    const mix = validarCronicaV3({ cronologia: [{ fecha: '2026-12-20', hecho: 'Israel bombardea Isfahán', quien: 'mundo', por: [] }, { fecha: '2026-12-21', hecho: 'Calma en Ormuz', quien: 'mundo', por: [] }], estado_del_tablero: 'x', estado_interno: {}, resoluciones: {} }, reglasB, av0)
    expect((mix.cronologia as Record<string, unknown>[]).map(h => h.hecho)).toEqual(['Calma en Ormuz'])
    expect(av0.some(a => a.startsWith('formato: hecho descartado: cronologia[0]: hecho de israel'))).toBe(true)
    // un id inexistente en «por» de un hecho (fallo real de la prueba 2: «golfo») se quita; el hecho del mundo sigue
    const av1: string[] = []
    const g = validarCronicaV3({ cronologia: [{ fecha: '2026-12-20', hecho: 'Tensión en el mar Rojo', quien: 'mundo', por: ['golfo'] }], estado_del_tablero: 'x', estado_interno: {}, resoluciones: {} }, reglasB, av1)
    expect((g.cronologia as Record<string, unknown>[])[0].por).toEqual([])
    expect(av1).toContain('formato: cronologia[0]: por sin golfo (no son ids de este turno)')
    // si_ejecuta / si_falla faltantes se reparan, no cuestan un reintento
    const d: Decision[] = [{ id: 'rusia.d3', actor: 'rusia', accion: 'Ofensiva en Zaporiyia', tipo: 'accion', cuando: '', condicion: '' }]
    const av: string[] = []
    const r = validarAdjudicacionV3({ p_preguntas: { P01: 0.5 }, decisiones: [{ id: 'rusia.d3', p: 0.6, efectos: { ejecuta: { rusia: [1, 0, 0] } } }], eventos_mundo: [] }, { ...reglas, decisiones: d }, av)
    expect((r.decisiones as Record<string, unknown>[])[0]).toMatchObject({ si_falla: 'La acción no se concreta en el periodo.' })
    expect(av.filter(a => a.startsWith('formato:'))).toHaveLength(3)
  })

  it('en una corrida con dados en 1 y en 100: la abstención nunca se tira ni cambia; la acción solo falla ella misma; el evento con un jugador de sujeto y la crónica que convierte la abstención se rechazan', async () => {
    for (const valor of [1, 100]) {
      const b = base()
      const f = claudeV3({
        adjudicar: (e, n, x) => n === 1 && e.startsWith('Turno 1 ') ? { ...x, eventos_mundo: [{ id: 'm1', evento: 'Las FDI atacan Isfahán', quien: 'Hezbolá', p: 0.07, si_ocurre: 'ataque', efectos: { ocurre: { iran: [-3, -1, 0] } } }] } : x,
        cronica: (e, n, x) => n === 1 && e.startsWith('Turno 1 ') ? { ...x, cronologia: [{ fecha: '2026-12-27', hecho: 'Israel bombardea Isfahán', quien: 'mundo', por: ['israel.d1'] }] } : x,
      })
      const c = await correr(b, f.lanzar, { tirarDados: (_s, n) => Array(n).fill(valor) })
      expect(c.estado).toBe('completa')
      const t1 = t1De(b, c)
      const a = leerReg(join(t1, 'arbitro-a.json')), cr = leerReg(join(t1, 'arbitro-b.json'))
      expect(a.intentos).toBe(2)
      expect(a.erroresFormato).toBe(1)
      expect(a.rechazos![0]).toMatch(/m1: el evento empieza por israel/)
      expect(cr.intentos).toBe(2)
      expect(cr.rechazos![0]).toMatch(/hecho de israel .*sin una ACCIÓN suya/)
      const d = Object.fromEntries(desenlacesDe(t1).map(x => [x.id, x]))
      expect(d['israel.d1']).toMatchObject({ tipo: 'abstencion', resultado: 'ejecuta', dado: null, decide: 'jugador', consecuencia: 'No lanzar un ataque unilateral contra Irán' })
      expect(d['israel.d2']).toMatchObject({ tipo: 'accion', resultado: valor === 1 ? 'ejecuta' : 'falla', decide: 'dado', consecuencia: valor === 1 ? 'israel.d2 sale' : 'israel.d2 se retrasa' })
      // nada que haga Israel sale de otro lado que de sus decisiones, y ningún «ataque» de Israel existe
      expect(Object.values(d).filter(x => x.quien === 'israel').map(x => x.id).sort()).toEqual(['israel.d1', 'israel.d2'])
      expect(Object.values(d).filter(x => x.actor === 'israel').map(x => x.consecuencia).join(' ')).not.toMatch(/bombard|atac(a|ó) /i)
      expect(c.auditoria.abstencionesConvertidas).toBe(0)
      expect(c.auditoria.hechosSinDecision).toBe(0)
      expect(c.auditoria.rechazosArbitro.length).toBe(2)
      const cj = JSON.parse(readFileSync(join(b.dir, 'mundo', c.id, 'corrida.json'), 'utf8')) as CorridaV3
      expect(cj.auditoria).toMatchObject({ abstencionesConvertidas: 0, hechosSinDecision: 0 })
    }
  })

  it('dependientes solo si su disparador ocurrió; dados deterministas por semilla (misma partida, mismos dados con otro modelo)', async () => {
    const b = base()
    const acciones = (id: string) => id === 'ucrania'
      ? [{ accion: 'Contraatacar refinerías rusas', tipo: 'accion', condicion: 'si Rusia lanza la ofensiva', costo_interno: COSTO, para_el_estado: 'x', para_el_gobierno: 'y' }]
      : DECISIONES[id] ?? [{ accion: 'Esperar', tipo: 'abstencion', costo_interno: COSTO, para_el_estado: 'x', para_el_gobierno: 'y' }]
    const dep = (x: Record<string, unknown>) => ({ ...x, decisiones: (x.decisiones as Record<string, unknown>[]).map(d => d.id === 'ucrania.d1' ? { ...d, depende_de: ['rusia.d1'] } : d) })
    // dados altos: la ofensiva rusa (p 0.9) falla → el contraataque ucraniano no se tira
    const c = await correr(b, claudeV3({ acciones, adjudicar: (_e, _n, x) => dep(x) }).lanzar, { tirarDados: (_s, n) => Array(n).fill(95) })
    const d = Object.fromEntries(desenlacesDe(t1De(b, c)).map(x => [x.id, x]))
    expect(d['rusia.d1'].resultado).toBe('falla')
    expect(d['ucrania.d1']).toMatchObject({ resultado: 'no_aplica', dado: null, efecto: {} })
    // con los dados de la semilla: deterministas y registrados
    const c2 = await correr(b, claudeV3({ acciones, adjudicar: (_e, _n, x) => dep(x) }).lanzar)
    const dd = JSON.parse(readFileSync(join(t1De(b, c2, c2.diseno.primera), 'dados.json'), 'utf8'))
    expect(dd.semilla).toBe(semillaDados('arbrain-mundo-v3', 'mundo', c2.diseno.primera, 't1'))
    expect(dd.valores).toEqual(dados(dd.semilla, 80))
    const bo = base(raizTemporal({ modelos: { jugador: 'claude-otro-9', arbitro: 'claude-otro-9', directo: null } }))
    const otro = await correr(bo, claudeV3({ acciones }).lanzar)
    expect(otro.clave).not.toBe(c2.clave)
    const d1 = JSON.parse(readFileSync(join(t1De(b, c), 'dados.json'), 'utf8')), d1o = JSON.parse(readFileSync(join(t1De(bo, otro), 'dados.json'), 'utf8'))
    expect(d1o.semilla).toBe(semillaDados('arbrain-mundo-v3', 'mundo', 1, 't1'))
    expect(d1o.semilla).toBe(d1.semilla)   // la partida 1 con otro modelo juega con los mismos dados (comparación pareada)
  })
})

describe('v3 · el árbitro no ve fichas (incluido `interno`)', () => {
  it('fugasDeFichas detecta viñetas de interno, lineasRojas y lectura; ninguna llamada del árbitro lleva fichas, interno, lectura ni nota; los jugadores sí ven su interno', async () => {
    const b = base(raizTemporal({ fichasV2: true }))
    expect(b.fichas.version).toBe('v2')
    const F = IDS.map(j => b.fichas.fichas[j])
    const israel = b.fichas.fichas.israel
    expect(fugasDeFichas(`bla ${israel.interno![3].texto} bla`, F)[0]).toMatch(/^israel\.interno/)
    expect(fugasDeFichas(`bla ${israel.lineasRojas[0].texto} bla`, F)[0]).toMatch(/^israel\.lineasRojas/)
    expect(fugasDeFichas(`bla ${israel.lectura.find(v => v.texto.length >= 40)!.texto} bla`, F)[0]).toMatch(/^israel\.lectura/)
    const f = claudeV3()
    const c = await correr(b, f.lanzar)
    expect(c.estado).toBe('completa')
    const arb = f.llamadas.filter(esArbitro)
    expect(arb).toHaveLength(6)
    for (const l of arb) {
      expect(fugasDeFichas(`${l.sistema}\n${l.entrada}`, F)).toEqual([])
      expect(`${l.sistema}${l.entrada}`).not.toMatch(/INTERNO-SECRETO|LECTURA-SECRETA|NOTA-SECRETA|halcones del gabinete|Fulano y Mengano/)
      expect(l.sistema).toContain('PERFILES PÚBLICOS')
      // ve el estado interno público que lleva el motor
      expect(l.entrada).toContain('ESTADO INTERNO PÚBLICO DE CADA PAÍS')
    }
    expect(arb[2].entrada).toContain('economía de israel T1')
    // los jugadores ven su ficha entera, con su política interna, y su estado interno
    const yo = f.llamadas.find(l => l.entrada.includes('(id: israel)') && l.entrada.includes('FASE 2'))!
    expect(yo.entrada).toContain(fichaTexto(israel))
    expect(yo.entrada).toContain('INTERNO-SECRETO-israel-0')
    expect(yo.entrada).toContain('TU ESTADO INTERNO VIGENTE')
    expect(yo.sistema).toMatch(/DOS NIVELES/)
  })

  it('si una versión de prompts mete una viñeta de `interno` en el árbitro, la partida se detiene antes de llamarlo', async () => {
    const raiz = raizTemporal({ fichasV2: true })
    const fx = cargarFichas('v2', raiz)
    const p = join(raiz, 'prompts', 'v3', 'arbitro-sistema.md')
    writeFileSync(p, readFileSync(p, 'utf8') + '\n' + fx.fichas.cuba.interno![0].texto)
    const b = base(raiz)
    const f = claudeV3()
    const c = await correr(b, f.lanzar)
    expect(c.estado).toBe('incompleta')
    expect(c.partidas[0].error).toMatch(/cuba\.interno/)
    expect(c.auditoria.fugas.length).toBe(1)
    expect(f.llamadas.filter(esArbitro)).toHaveLength(0)
  })
})

describe('v3 · juego en dos niveles', () => {
  it('una decisión sin costo_interno se rechaza y vuelve al jugador (con el motivo); al corregirla pasa y el error de formato queda contado', async () => {
    expect(() => validarAccionesV3({ decisiones: [{ accion: 'Atacar', tipo: 'accion' }] }, 3)).toThrow(/falta «costo_interno»/)
    expect(() => validarAccionesV3({ decisiones: [{ accion: 'No atacar', tipo: 'abstencion', costo_interno: 'mucho' }] }, 3)).toThrow(/costo_interno/)
    const av: string[] = []
    const ok = validarAccionesV3({ decisiones: [{ accion: 'Atacar', tipo: 'Acción', costo_interno: { quien_se_opone: 'la oposición', cuanto: 'Alta' } }] }, 3, av)
    expect((ok.decisiones as Record<string, unknown>[])[0]).toMatchObject({ tipo: 'accion', costo_interno: { quien_se_opone: 'la oposición', cuanto: 'alto' }, para_el_estado: '' })
    expect(av).toContain('formato: decisión 1: falta «para_el_estado»')
    const b = base()
    const f = claudeV3({ acciones: (id, turno, intento) => id === 'israel' && turno === '1' && intento === 1 ? [{ accion: 'Desplegar defensas', tipo: 'accion' }] : DECISIONES[id] ?? [{ accion: 'Esperar', tipo: 'abstencion', costo_interno: COSTO, para_el_estado: 'x', para_el_gobierno: 'y' }] })
    const c = await correr(b, f.lanzar)
    const r = leerReg(join(t1De(b, c), 'acciones', 'israel.json'))
    expect(r).toMatchObject({ intentos: 2, erroresFormato: 1 })
    expect(r.rechazos![0]).toMatch(/falta «costo_interno»/)
    expect(f.llamadas.filter(l => l.entrada.includes('(id: israel)') && l.entrada.includes('RECHAZADA POR EL MOTOR'))).toHaveLength(1)
    expect(c.auditoria.rechazosJugador[0]).toMatch(/t1\/israel: .*costo_interno/)
    expect(c.porPartida[0].erroresFormato).toBe(1)
    expect(c.auditoria.costosInternos.alto).toBeGreaterThan(0)
  })

  it('el motor aplica el efecto que corresponde según el dado (ejecuta o falla), lo acumula en pagos.json y la crónica actualiza el estado interno', async () => {
    for (const valor of [1, 100]) {
      const b = base()
      const c = await correr(b, claudeV3().lanzar, { tirarDados: (_s, n) => Array(n).fill(valor) })
      const t1 = t1De(b, c)
      const d = Object.fromEntries(desenlacesDe(t1).map(x => [x.id, x]))
      if (valor === 1) {
        expect(d['iran.d1']).toMatchObject({ resultado: 'ejecuta', efecto: { iran: [1, 2, 1], eeuu: [1, 1, 1] } })
        expect(d['israel.d2']).toMatchObject({ resultado: 'ejecuta', efecto: { israel: [0, 1, 1] } })
      } else {
        expect(d['iran.d1']).toMatchObject({ resultado: 'falla', efecto: { iran: [0, -1, -1] } })
        expect(d['israel.d2']).toMatchObject({ resultado: 'falla', efecto: { israel: [0, 0, -1] } })
      }
      // la abstención aplica su efecto «ejecuta» sin dado (aquí el del árbitro por defecto)
      expect(d['israel.d1']).toMatchObject({ dado: null, efecto: { israel: [0, 1, 1] } })
      expect(d['israel.d1'].costoInterno).toEqual({ quien_se_opone: 'Fulano y Mengano', cuanto: 'alto' })
      const pg = JSON.parse(readFileSync(join(t1, 'pagos.json'), 'utf8')) as { porActor: Record<string, Pago>; acumulado: Record<string, Pago> }
      const iranT1 = valor === 1 ? { seguridad: 1 + 1, economia: 2 + 1, respaldo_interno: 1 + 0 } : { seguridad: 0, economia: -1, respaldo_interno: -1 }
      expect(pg.porActor.iran).toEqual(iranT1)
      // la crónica actualiza el estado interno público y el siguiente turno lo ve el jugador
      const t2 = f2(b, c)
      expect(leerReg(join(t2, 'diplomacia', 'israel.json')).respuesta).toBeDefined()
      expect(c.partidas[0].pagos.iran.seguridad).toBe(iranT1.seguridad * 3)
    }
    function f2(b: ReturnType<typeof base>, c: CorridaV3) { return join(b.dir, 'mundo', c.id, 'partida-01', 't2') }
  })

  it('los efectos del árbitro: faltantes se rechazan; fuera de rango se recortan; un nombre se traduce a su id (reparación contada)', () => {
    const F = cargarFichas('v1').fichas
    const decisiones: Decision[] = [{ id: 'iran.d1', actor: 'iran', accion: 'Negociar', tipo: 'accion', cuando: '', condicion: '' }, { id: 'israel.d1', actor: 'israel', accion: 'No atacar', tipo: 'abstencion', cuando: '', condicion: '' }]
    const reglas = { decisiones, preguntas: ['P01'], jugadores: IDS, fichas: F, alias: cargarConfigV3().alias, maxEventos: 10, pagos: { min: -3, max: 3 } }
    const r = (efectos: unknown) => ({ p_preguntas: { P01: 0.5 }, decisiones: [{ id: 'iran.d1', p: 0.5, si_ejecuta: 'a', si_falla: 'b', efectos }, { id: 'israel.d1', p: 1 }], eventos_mundo: [] })
    expect(() => validarAdjudicacionV3(r(undefined), reglas)).toThrow(/iran\.d1: faltan «efectos»/)
    expect(() => validarAdjudicacionV3(r({ ejecuta: {} }), reglas)).toThrow(/al menos a quien decide/)
    expect(() => validarAdjudicacionV3(r({ ejecuta: { iran: [1, 'mucho', 0] } }), reglas)).toThrow(/no es un número/)
    const av: string[] = []
    const ok = validarAdjudicacionV3(r({ ejecuta: { Irán: [5, 1.4, -9], Hezbolá: [1, 1, 1] }, falla: { iran: { seguridad: -1, economia: 0, respaldo_interno: -2 } } }), reglas, av)
    expect((ok.decisiones as Record<string, unknown>[])[0].efectos).toEqual({ ejecuta: { iran: [3, 1, -3] }, falla: { iran: [-1, 0, -2] } })
    expect(av.filter(a => a.startsWith('formato:')).length).toBe(5)
  })
})

describe('v3 · suma no cero', () => {
  it('cooperación con ambos en + y guerra con ambos en − pasan TAL CUAL al marcador (el motor nunca normaliza)', () => {
    const coop = { ejecuta: { iran: [1, 2, 1], eeuu: [1, 1, 1] } as Record<string, [number, number, number]>, falla: {} }
    const guerra = { ejecuta: { rusia: [-1, -2, -1], ucrania: [-3, -2, 0] } as Record<string, [number, number, number]>, falla: {} }
    const des = (id: string): Desenlace => ({ id, clase: 'decision', actor: id.split('.')[0], quien: id.split('.')[0], tipo: 'accion', texto: '', p: 0.9, dado: 'D1', valor: 1, resultado: 'ejecuta', consecuencia: '', decide: 'dado', dependeDe: [], lugar: null })
    const e1 = efectoAplicado(des('iran.d1'), coop), e2 = efectoAplicado(des('rusia.d1'), guerra)
    expect(claseSuma(e1)).toBe('ganar_ganar')
    expect(claseSuma(e2)).toBe('perder_perder')
    expect(claseSuma({ a: [2, 0, 0], b: [-2, 0, 0] })).toBe('suma_cero')
    expect(claseSuma({ a: [1, 0, 0] })).toBe('un_actor')
    const m: Record<string, Pago> = {}
    sumarAlMarcador(m, e1); sumarAlMarcador(m, e2)
    expect(m).toEqual({ iran: { seguridad: 1, economia: 2, respaldo_interno: 1 }, eeuu: { seguridad: 1, economia: 1, respaldo_interno: 1 }, rusia: { seguridad: -1, economia: -2, respaldo_interno: -1 }, ucrania: { seguridad: -3, economia: -2, respaldo_interno: 0 } })
    const total = Object.values(m).reduce((s, v) => s + v.seguridad + v.economia + v.respaldo_interno, 0)
    expect(total).toBe(4 + 3 - 4 - 5)   // −2: nadie lo fuerza a cero
    expect(total).not.toBe(0)
  })

  it('en una corrida: el marcador por actor es la suma tal cual y la auditoría cuenta suma cero, ganar-ganar y perder-perder', async () => {
    const b = base()
    const c = await correr(b, claudeV3().lanzar, { tirarDados: (_s, n) => Array(n).fill(1) })
    expect(c.auditoria.pagos.ganarGanar).toBe(2 * 3)       // iran.d1 y eeuu.d1 en los 3 turnos
    expect(c.auditoria.pagos.perderPerder).toBe(3)         // rusia.d1 en los 3 turnos
    expect(c.auditoria.pagos.sumaCero).toBe(0)
    expect(c.auditoria.pagos.pctSumaCero).toBe(0)
    expect(c.partidas[0].pagos.ucrania).toEqual({ seguridad: -9, economia: -3, respaldo_interno: 3 })  // (−3,−2,0) de la guerra + (0,1,1) de su abstención, × 3 turnos
    expect(c.pagos.sumaMediaTotal).not.toBe(0)
  })
})

describe('v3 · límite: allowed_warning sigue, rejected detiene y se reanuda sin repetir', () => {
  it('allowed_warning en todas las llamadas no detiene; rejected detiene (Detenido, «corriendo») y --corrida reanuda sin repetir llamadas', async () => {
    const b0 = base()
    const p0 = new Presupuesto(join(b0.dir, 'costos.jsonl'), 1000)
    const c0 = await correr(b0, conPresupuesto(claudeV3({ avisoSiempre: 'allowed_warning' }).lanzar, p0), { presupuesto: p0 })
    expect(c0.estado).toBe('completa')
    expect(p0.lineas().every(l => l.utilizacion === 0.82 && l.limite === null)).toBe(true)
    const b = base()
    const pres = new Presupuesto(join(b.dir, 'costos.jsonl'), 1000)
    const f = claudeV3({ limiteEn: 20 })
    let error: unknown
    try { await correr(b, conPresupuesto(f.lanzar, pres), { presupuesto: pres }) } catch (e) { error = e }
    expect(error).toBeInstanceOf(Detenido)
    expect((error as Detenido).motivo).toBe('limite')
    const id = readdirSync(join(b.dir, 'mundo'))[0]
    expect(JSON.parse(readFileSync(join(b.dir, 'mundo', id, 'corrida.json'), 'utf8')).estado).toBe('corriendo')
    const hechas = f.llamadas.length
    const g = claudeV3()
    const pres2 = new Presupuesto(join(b.dir, 'costos.jsonl'), 1000)
    const c = await correr(b, conPresupuesto(g.lanzar, pres2), { corridaId: id, presupuesto: pres2 })
    expect(c.estado).toBe('completa')
    expect(g.llamadas.length).toBe(72 - (hechas - 0))   // las llamadas guardadas no se repiten (la del aviso quedó guardada)
  })
})

describe('v3 · robusto con Haiku: JSON reparado y contado', () => {
  it('repara bloque sin cerrar, comas colgantes, saltos de línea en cadenas y respuestas cortadas', () => {
    expect(repararJson('```json\n{"a": 1}\n```')).toEqual({ valor: { a: 1 }, reparaciones: [] })
    expect(repararJson('```json\n{"a": [1, 2,], "b": 2,}\n').valor).toEqual({ a: [1, 2], b: 2 })
    expect(repararJson('{"t": "línea 1\nlínea 2"}').valor).toEqual({ t: 'línea 1\nlínea 2' })
    const cortada = repararJson('```json\n{"decisiones": [{"id": "a", "p": 0.5}, {"id": "b", "p": 0.4}, {"id": "c", "p')
    // se cierra en la última coma completa: el elemento a medias queda incompleto y la validación lo rechaza si le falta algo
    expect(cortada.valor).toEqual({ decisiones: [{ id: 'a', p: 0.5 }, { id: 'b', p: 0.4 }, { id: 'c' }] })
    expect(cortada.reparaciones.join(' ')).toMatch(/cortada/)
    expect(() => repararJson('nada')).toThrow()
  })

  it('en una corrida: la respuesta reparada cuenta como reparación; la ilegible, como error de formato y reintento', async () => {
    const b = base()
    const f = claudeV3({ crudo: (n, json) => n === 1 ? '```json\n' + json.replace(/}$/, ',}') : n === 2 ? 'no sé' : null })
    const c = await correr(b, f.lanzar)
    expect(c.estado).toBe('completa')
    expect(c.medido.reparaciones).toBeGreaterThanOrEqual(1)
    expect(c.medido.erroresFormato).toBeGreaterThanOrEqual(1)
    expect(c.porPartida[0].llamadas).toBe(73)
  })

  it('un jugador que no contesta tras sus intentos juega el turno sin decisiones; queda en la auditoría', async () => {
    const b = base()
    const f = claudeV3({ crudo: (_n, json) => json.includes('NOTA-SECRETA-cuba') ? 'ilegible' : null })
    const c = await correr(b, f.lanzar)
    expect(c.estado).toBe('completa')
    expect(c.auditoria.faltasJugador).toHaveLength(3)
    expect(leerReg(join(t1De(b, c), 'acciones', 'cuba.json'))).toMatchObject({ fallida: true, intentos: 3, erroresFormato: 3 })
    expect(desenlacesDe(t1De(b, c)).some(x => x.actor === 'cuba')).toBe(false)
  })
})

describe('v3 · el modelo sale solo de la tabla', () => {
  it('modelos.israel / modelos.arbitro / modelos.jugador: en el argv, en cada registro (init) y en la clave; el directo usa modelos.directo', async () => {
    const b = base(raizTemporal({ modelos: { jugador: HAIKU, arbitro: 'claude-arbitro-9', directo: 'claude-directo-7', israel: 'claude-sonnet-5-5' } }))
    const f = claudeV3()
    const c = await correr(b, f.lanzar)
    const t1 = t1De(b, c)
    expect(leerReg(join(t1, 'acciones', 'israel.json'))).toMatchObject({ modeloPedido: 'claude-sonnet-5-5', modeloOrigen: 'config.json → modelos.israel', modeloEfectivo: 'claude-sonnet-5-5' })
    expect(leerReg(join(t1, 'acciones', 'cuba.json'))).toMatchObject({ modeloPedido: HAIKU, modeloOrigen: 'config.json → modelos.jugador' })
    expect(leerReg(join(t1, 'arbitro-a.json'))).toMatchObject({ modeloPedido: 'claude-arbitro-9', modeloOrigen: 'config.json → modelos.arbitro' })
    expect(f.llamadas.filter(esArbitro).every(l => l.modelo === 'claude-arbitro-9')).toBe(true)
    expect(c.clave).toContain('israel=claude-sonnet-5-5')
    const g = claudeV3()
    const ds = await correrDirectoV3({ dirPartidas: b.dir, preguntas: b.preguntas, ids: ['P01', 'P02'], config: b.config, prompts: b.prompts, fichas: b.fichas, lanzar: g.lanzar, muestras: 2, env: SIN_ENV })
    expect(ds.map(d => [d.pregunta, d.condicion.modelo, d.resultado.n, d.condicion.fichas.split('@')[0]])).toEqual([['P01', 'claude-directo-7', 2, 'v1'], ['P02', 'claude-directo-7', 2, 'v1']])
    expect(g.llamadas.every(l => l.modelo === 'claude-directo-7' && l.sistema.includes('Hoy es 3 de diciembre de 2026'))).toBe(true)
  })

  it('ningún archivo del motor v3 ni su diseño fija un modelo (la prueba de la lección 3 cubre motor3.ts y exportar1b.ts)', () => {
    for (const f of ['motor3.ts', 'exportar1b.ts', 'inteligencia.ts', 'compromiso.ts', 'compromiso-cli.ts']) expect(readFileSync(join(__dirname, f), 'utf8')).not.toMatch(/claude-(opus|sonnet|haiku)-\d/)
    expect(readFileSync(join(RAIZ_MUNDO, 'motores', 'v3.json'), 'utf8')).not.toMatch(/claude-(opus|sonnet|haiku)/)
    // la casa de hoy: Haiku 5.5 en la tabla, y solo ahí (también el juez ciego de inteligencia.ts y el codificador de la 1c)
    const c = JSON.parse(readFileSync(join(RAIZ_MUNDO, 'config.json'), 'utf8'))
    expect(c.modelos).toEqual({ jugador: HAIKU, arbitro: HAIKU, directo: HAIKU, juez: HAIKU, compromiso: HAIKU })
    expect(c).toMatchObject({ motor: 'v3', presupuesto: { llamadas: 4000, registro: 'costos-motor-3.jsonl' } })
  })
})

describe('fichas v2: parser del segundo nivel (`interno`) e importar --origen', () => {
  const FICHA = (interno: string) => `# Ficha: Narnia (estado al 3 dic 2026)

**Rol en el tablero:** secundario [1].
**Quién decide de verdad:** la Reina [1].

## Qué quiere (por lo que dice)
- Invierno [1].

## Qué quiere (por lo que hace)
- Hielo.

## Recursos
- Lobos.

## Límites y presiones
- Primavera.

## Qué sabe y qué no sabe (niebla de guerra)
- No sabe del armario.

## Líneas rojas y palancas
- Ninguna rendición.

## Lectura (interpretación marcada, no hecho)
- Puede perder.
${interno}
## Fuentes
[1] Gaceta — El invierno — https://narnia.example/invierno — 1 dic 2026
[2] Encuesta — https://narnia.example/encuesta — 2 dic 2026
`
  const INTERNO = `
## Política interna (segundo nivel)
${ETIQUETAS_INTERNO.map((e, i) => `- **${e}:** dato ${i} de la casa [${i % 2 + 1}].`).join('\n')}
`
  it('reconoce la sección → `interno`, exige sus 8 etiquetas; opcional en v1, obligatoria si se exige', () => {
    const { ficha, avisos } = leerFichaMd('narnia', FICHA(INTERNO), undefined, true)
    expect(ficha.interno).toHaveLength(8)
    expect(ficha.interno![0]).toEqual({ texto: '**Quién puede tumbar al decisor:** dato 0 de la casa [1].', refs: [1], lectura: false })
    expect(ficha.otras).toEqual([])
    expect(avisos).toEqual([])
    const sinUna = INTERNO.replace(/- \*\*Opinión pública:\*\*.*\n/, '')
    expect(() => leerFichaMd('narnia', FICHA(sinUna))).toThrow(/sin «\*\*Opinión pública:\*\*»/)
    expect(leerFichaMd('narnia', FICHA('')).ficha.interno).toBeUndefined()
    expect(() => leerFichaMd('narnia', FICHA(''), undefined, true)).toThrow(Fase1Invalida)
    expect(() => leerFichaMd('narnia', FICHA(''), undefined, true)).toThrow(/Política interna/)
    // la ficha como texto para el jugador lleva su política interna
    expect(fichaTexto(ficha)).toContain('## Política interna (segundo nivel')
  })

  it('importar --origen <carpeta> (fase 1b sin preguntas): importa solo las fichas v2 y registra carpeta, commit y sha256', () => {
    const origen = mkdtempSync(join(tmpdir(), 'fase-1b-'))
    mkdirSync(join(origen, 'jugadores')); mkdirSync(join(origen, 'mundo'))
    writeFileSync(join(origen, 'jugadores', 'narnia.md'), FICHA(INTERNO))
    writeFileSync(join(origen, 'mundo', 'teatro-narnia.md'), '# Teatro Narnia\nAl 3 dic 2026 [fuente, fecha].\n')
    const raiz = mkdtempSync(join(tmpdir(), 'mundo-raiz-'))
    const r = importarFase1({ dir: origen, version: 'v2', raiz })
    expect(r).toMatchObject({ version: 'v2', fichas: 'nueva', preguntas: 'sin-preguntas', jugadores: ['narnia'], interno: true })
    const fx = cargarFichas('v2', raiz) as Fichas
    expect(fx.fichas.narnia.interno).toHaveLength(8)
    expect(fx.indice.origen.dir).toContain('fase-1b-')
    expect(Object.keys(fx.indice.origen.archivos)).toEqual(['jugadores/narnia.md', 'mundo/teatro-narnia.md'])
    expect(fx.indice.origen.archivos['jugadores/narnia.md']).toMatch(/^[0-9a-f]{64}$/)
    expect('commit' in fx.indice.origen).toBe(true)
    expect(existsSync(join(raiz, 'preguntas', 'v2.json'))).toBe(false)
    // una ficha sin el segundo nivel no entra como v2
    writeFileSync(join(origen, 'jugadores', 'narnia.md'), FICHA(''))
    expect(() => importarFase1({ dir: origen, version: 'v3', raiz })).toThrow(/Política interna/)
  })
})

describe('v3 · globo, tabla del arnés y exportar-1b', () => {
  it('globo: mismo formato que v2 en partidas/v3/, con costo interno, efectos, pagos y estado interno', async () => {
    const b = base()
    const c = await correr(b, claudeV3().lanzar, { proposito: 'prueba', nota: 'prueba de la suite', tirarDados: (_s, n) => Array(n).fill(1) })
    const r = emitirGloboV3(b.dir, { config: b.config, fichas: () => b.fichas, preguntas: () => b.preguntas.preguntas, ahora: new Date('2026-12-03T20:00:00Z') })
    expect(r.indice.origen).toBe('motor-v3')
    expect(r.indice.partidas[0]).toMatchObject({ id: `v3-mundo-${c.id}-p01`, origen: 'motor-v3', turnos: 3, desde: '2026-12-03', hasta: '2027-06-30', proposito: 'prueba', pregunta: 'mundo' })
    const p = JSON.parse(readFileSync(join(b.dir, 'v3', r.indice.partidas[0].archivo), 'utf8')) as PartidaGlobo
    expect(p.formato).toBe('arbrain-mundo-partida/1')
    expect(p.nota).toMatch(/^CORRIDA DE PRUEBA del motor v3/)
    expect(p.actores).toHaveLength(11)
    expect(p.preguntas).toHaveLength(14)
    const pasos = p.turnos[0].pasos
    expect(pasos.find(x => x.tipo === 'accion' && x.id === 'israel.d1')).toMatchObject({ decide: 'jugador', clase: 'abstencion', costo_interno: { quien_se_opone: 'Fulano y Mengano', cuanto: 'alto' } })
    expect(pasos.find(x => x.tipo === 'ejecucion' && x.id === 'iran.d1')).toMatchObject({ decide: 'dado', efecto: { iran: [1, 2, 1], eeuu: [1, 1, 1] }, claseSuma: 'ganar_ganar' })
    expect(p.turnos[0].pagos!.iran).toEqual({ seguridad: 2, economia: 3, respaldo_interno: 1 })
    expect(p.turnos[0].estado_interno!.israel).toMatchObject({ economia: 'economía de israel T1' })
    expect(p.pagos).toBeDefined()
  })

  it('la tabla del arnés suma la corrida v3 en las 14 preguntas; exportar-1b escribe el CSV con las columnas de la fase 1 + extra y METRICAS-1b.json', async () => {
    const b = base()
    await correr(b, claudeV3().lanzar, { n: 2 })
    await correrDirectoV3({ dirPartidas: b.dir, preguntas: b.preguntas, config: b.config, prompts: b.prompts, fichas: b.fichas, lanzar: claudeV3().lanzar, muestras: 2, env: SIN_ENV })
    const t = calificar({ config: cargarConfig(), dirPartidas: b.dir, dirFase1: join(b.dir, 'sin-fase-1'), guardarEn: null })
    const fila = t.tabla.filas.find(f => f.clave.startsWith('simulacion|motor v3@'))!
    expect(fila.fuente).toBe('arbrain v3')
    expect(Object.keys(fila.celdas)).toHaveLength(14)
    expect(fila.celdas.P12).toMatchObject({ n: 2, detalle: '2/2 SÍ' })
    expect(t.tabla.filas.find(f => f.clave.startsWith(`directo|${HAIKU}|prompts v3@`))!.celdas.P01.p).toBeCloseTo(0.42)
    const destino = mkdtempSync(join(tmpdir(), 'fase1b-'))
    const r = exportar1b({ dirPartidas: b.dir, destino, preguntas: b.preguntas, config: b.config, fichas: 'v1', env: SIN_ENV, csvFase1: join(process.env.HOME ?? '', 'Developer/labs/mapa-mundo-ia/2026-12-02-fase-1/PREDICCIONES.csv') })
    const filas = csv(readFileSync(join(destino, 'PREDICCIONES-1b.csv'), 'utf8'))
    expect(filas[0]).toEqual([...COLUMNAS_FASE1, ...COLUMNAS_EXTRA])
    expect(filas).toHaveLength(15)
    const p01 = Object.fromEntries(filas[0].map((c, i) => [c, filas[1][i]]))
    expect(p01).toMatchObject({ id: 'P01', mercado: '0.785', simulacion: '0.8333', simulacion_v3: '0.8333', sim_k: '2', sim_n: '2', arbitro_p_media: '0.6', directo_haiku_info1: '0.42', directo_haiku_info1b: '', modelo_directo: '0.42' })
    const m = r.metricas as { porPregunta: Record<string, { arbitro: { desv: number }; simulacion: { fraccionSi: number } }>; global: { partidas: number; porPartida: { llamadas: number }; auditoria: { abstencionesConvertidas: number; pctSumaCero: number | null } } }
    expect(m.porPregunta.P01).toMatchObject({ arbitro: { desv: 0 }, simulacion: { fraccionSi: 1 } })
    expect(m.global).toMatchObject({ partidas: 2, porPartida: { llamadas: 72 }, auditoria: { abstencionesConvertidas: 0 } })
  })
})
