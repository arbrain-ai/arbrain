import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { calificar, recolectar } from './arnes.js'
import { cargarConfig, cargarConfigV2, cargarFichas, cargarPreguntas, cargarPrompts, PLANTILLAS_V2, rellenar } from './datos.js'
import { emitirGlobo, type PartidaGlobo } from './globo.js'
import type { Lanzador } from './modelo.js'
import { adjudicacionDe, correrCorridaV2, fugasDeFichas, perfilPublico, semillaDados, tirar, validarAdjudicacion, validarCronica, type CorridaV2, type Decision, type Desenlace } from './motor2.js'
import { correrCorrida, dados, dossiersTexto, fichaTexto, type Condicion, type Registro } from './partida.js'
import { conPresupuesto, Detenido, Presupuesto } from './presupuesto.js'
import { RAIZ_MUNDO } from './rutas.js'

const SIN_ENV = () => undefined
const DEFAULT = 'claude-opus-5-5'

interface Llamada { argv: string[]; sistema: string; entrada: string; modelo: string }
interface OpFalso {
  acciones?: (id: string) => Record<string, unknown>[]
  /** El árbitro A; `intento` cuenta las llamadas de adjudicación de ESE turno y partida. */
  adjudicar?: (entrada: string, intento: number, base: Record<string, unknown>) => Record<string, unknown>
  cronica?: (entrada: string, intento: number, base: Record<string, unknown>) => Record<string, unknown>
  limiteEn?: number
  /** Estado del rate_limit_event que se emite en la llamada `limiteEn` (por defecto «rejected»). */
  estadoLimite?: string
  /** Si se da, TODAS las llamadas emiten un rate_limit_event con este estado. */
  avisoSiempre?: string
}

/** Un `claude` falso para el motor v2: contesta por fase leyendo el turno y emite stream-json como el CLI real; el modelo
 *  del init es el que pidió el argv (como el CLI). */
function claudeV2(o: OpFalso = {}) {
  const llamadas: Llamada[] = []
  const vistos = new Map<string, number>()
  let enVuelo = 0, maxVuelo = 0
  const lanzar: Lanzador = async (argv, entrada) => {
    const modelo = argv[argv.indexOf('--model') + 1]
    const sistema = argv[argv.indexOf('--system-prompt') + 1]
    const yo = llamadas.push({ argv, sistema, entrada, modelo })
    enVuelo++; maxVuelo = Math.max(maxVuelo, enVuelo)
    await new Promise(r => setTimeout(r, 2))
    enVuelo--
    const id = entrada.match(/\(id: ([a-z-]+)\)/)?.[1] ?? ''
    const turno = entrada.match(/^Turno (\d+)/m)?.[1] ?? '?'
    let r: Record<string, unknown>
    if (entrada.includes('FASE 1 · DIPLOMACIA')) r = { lectura: `LECTURA-SECRETA-${id}`, declaracion_publica: `Declaración de ${id}.`, mensajes_privados: id === 'iran' ? [{ para: 'eeuu', texto: 'hablemos en Doha' }] : [] }
    else if (entrada.includes('FASE 2 · ACCIONES')) r = { decisiones: o.acciones?.(id) ?? DECISIONES[id] ?? [{ accion: 'esperar', tipo: 'abstencion' }], respuestas: [], nota_para_mi: `NOTA-SECRETA-${id}` }
    else if (entrada.includes('FASE A · ADJUDICAR')) {
      const ids = [...entrada.matchAll(/^- ([a-z-]+\.d\d+) · /gm)].map(m => m[1])
      const qs = [...entrada.matchAll(/^### (P\d+) /gm)].map(m => m[1])
      const base = { p_preguntas: Object.fromEntries(qs.map(q => [q, 0.8])), decisiones: ids.map(d => ({ id: d, p: 0.9, si_ejecuta: `${d} sale`, si_falla: `${d} se retrasa`, depende_de: [], aplica: true, lugar: 'Doha, Qatar', lon: 51.53, lat: 25.29 })), eventos_mundo: [] }
      const k = `${turno}|${entrada.length > 0 ? ids.join(',') : ''}|A`
      const n = (vistos.get(k) ?? 0) + 1; vistos.set(k, n)
      r = o.adjudicar ? o.adjudicar(entrada, n, base) : base
    } else if (entrada.includes('FASE B · CRÓNICA')) {
      const qs = [...entrada.matchAll(/^### (P\d+) \(fecha límite [0-9-]+( · SE CIERRA EN ESTE TURNO)?\)/gm)].map(m => ({ id: m[1], cierra: !!m[2] }))
      const base = { cronologia: [{ fecha: '2026-12-10', hecho: 'Calma tensa en el Golfo.', quien: 'mundo', por: [], lugar: 'Ormuz', lon: 56.25, lat: 26.57 }], estado_del_tablero: 'Calma.', resoluciones: Object.fromEntries(qs.map(q => [q.id, q.cierra ? { estado: 'SI', fecha: null, explicacion: 'nada lo rompió', por: [], por_defecto: true } : { estado: 'ABIERTA', fecha: null, explicacion: '', por: [] }])) }
      const k = `${turno}|${entrada.match(/^- ([a-z-]+\.d\d+) /m)?.[1] ?? ''}|B|${llamadas.length}`
      const n = [...vistos.keys()].filter(x => x.startsWith(`${turno}|B`)).length + 1; vistos.set(`${turno}|B|${k}`, n)
      r = o.cronica ? o.cronica(entrada, entrada.includes('RECHAZADA POR EL MOTOR') ? 2 : 1, base) : base
    } else if (entrada.includes('Adjudica el periodo')) r = { p_pregunta: 0.85, eventos_inciertos: [], cronologia: [{ fecha: '2026-12-10', hecho: 'calma' }], estado_del_tablero: 'calma', resolucion: { estado: entrada.includes('ÚLTIMO TURNO') ? 'SI' : 'ABIERTA', fecha: null, explicacion: 'sin ataques' } }
    else r = { p: 0.7, razon: 'tasa base' }
    const lineas = [JSON.stringify({ type: 'system', subtype: 'init', session_id: 's', model: modelo, tools: [], apiKeySource: 'none', claude_code_version: '9.9.9' })]
    if (o.avisoSiempre) lineas.push(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: o.avisoSiempre, utilization: 0.82 } }))
    if (o.limiteEn === yo) lineas.push(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: o.estadoLimite ?? 'rejected', utilization: 0.99 } }))
    const t = '```json\n' + JSON.stringify(r) + '\n```'
    lineas.push(JSON.stringify({ type: 'result', subtype: 'success', session_id: 's', result: t, total_cost_usd: 0.01, usage: { input_tokens: 10, output_tokens: 5 } }))
    return { lineas, codigo: 0, stderr: '' }
  }
  return { lanzar, llamadas, maxVuelo: () => maxVuelo }
}

/** Lo de la partida 5 de la fase 1: Israel decide NO atacar (y desplegar defensas); Irán y EE.UU., lo suyo. */
const DECISIONES: Record<string, Record<string, unknown>[]> = {
  israel: [{ accion: 'No lanzar un ataque unilateral contra Irán', tipo: 'abstencion', cuando: '2–31 dic' }, { accion: 'Desplegar Arrow y Cúpula de Hierro en alerta máxima', tipo: 'accion', cuando: 'dic' }],
  iran: [{ accion: 'Negociar en Doha un plan por fases', tipo: 'accion', cuando: 'dic' }],
  eeuu: [{ accion: 'Mantener el bloqueo naval', tipo: 'accion', cuando: 'todo el periodo' }],
}

/** Una copia de `arbrain/mundo` en una carpeta temporal (para cambiar config sin tocar la real). */
function raizTemporal(cambiar?: (config: Record<string, unknown>, motor: Record<string, unknown>) => void) {
  const raiz = mkdtempSync(join(tmpdir(), 'mundo-raiz-'))
  for (const d of ['config.json', 'motores', 'prompts', 'fichas', 'preguntas']) cpSync(join(RAIZ_MUNDO, d), join(raiz, d), { recursive: true })
  if (cambiar) {
    const c = JSON.parse(readFileSync(join(raiz, 'config.json'), 'utf8')), m = JSON.parse(readFileSync(join(raiz, 'motores', 'v2.json'), 'utf8'))
    cambiar(c, m)
    writeFileSync(join(raiz, 'config.json'), JSON.stringify(c, null, 1)); writeFileSync(join(raiz, 'motores', 'v2.json'), JSON.stringify(m, null, 1))
  }
  return raiz
}

/** Las pruebas del motor v2 fijan la tabla de modelos vacía (el default del harness), sea cual sea la de la casa hoy. */
const RAIZ_V2 = raizTemporal(c => { c.modelos = { jugador: null, arbitro: null, directo: null } })
function base(raiz = RAIZ_V2) {
  const config = cargarConfigV2(raiz)
  const preguntas = cargarPreguntas('v1', raiz), prompts = cargarPrompts('v2', raiz, PLANTILLAS_V2), fichas = cargarFichas('v1', raiz)
  const principal = preguntas.preguntas.find(q => q.id === 'P01')!
  return { config, preguntas, prompts, fichas, principal, dir: mkdtempSync(join(tmpdir(), 'mundo-v2-')) }
}
const correr = (b: ReturnType<typeof base>, lanzar: Lanzador, extra: Partial<Parameters<typeof correrCorridaV2>[0]> = {}) =>
  correrCorridaV2({ dirPartidas: b.dir, principal: b.principal, preguntas: b.preguntas, config: b.config, prompts: b.prompts, fichas: b.fichas, lanzar, n: 1, env: SIN_ENV, ...extra })
const leerReg = (f: string) => JSON.parse(readFileSync(f, 'utf8')) as Registro
const esArbitro = (l: Llamada) => l.entrada.includes('FASE A · ADJUDICAR') || l.entrada.includes('FASE B · CRÓNICA')

describe('motor v2 · corrida de punta a punta con un claude falso', () => {
  it('P01 con sus acompañantes (P06, P09) en los 3 turnos de la fase 1, ≤ 3 procesos, Jeffreys por pregunta, y reanuda sin llamar', async () => {
    const b = base()
    const f = claudeV2()
    const c = await correr(b, f.lanzar, { n: 2 })
    expect(c.estado).toBe('completa')
    expect(c.preguntas).toEqual(['P01', 'P06', 'P09'])
    expect(c.jugadores).toEqual(['iran', 'israel', 'eeuu'])
    expect(c.turnos.map(t => [t.id, t.desde, t.hasta])).toEqual([['t1', '2026-12-02', '2026-12-31'], ['t2', '2027-01-01', '2027-03-31'], ['t3', '2027-04-01', '2027-06-30']])
    // 2 partidas × 3 turnos × (3 jugadores × 2 fases + 2 del árbitro)
    expect(f.llamadas).toHaveLength(2 * 3 * 8)
    expect(f.maxVuelo()).toBeLessThanOrEqual(3)
    expect(c.resultados.P01).toMatchObject({ k: 2, n: 2, invalidas: 0 })
    expect(c.resultados.P01.p).toBeCloseTo(2.5 / 3)
    expect(c.resultados.P09.pArbitro).toBeCloseTo(0.8)
    expect(c.partidas[0].resoluciones.P01).toMatchObject({ estado: 'SI', turno: 't1', porDefecto: true })
    expect(c.partidas[0].resoluciones.P06.turno).toBe('t2')
    const g = claudeV2()
    const r = await correr(b, g.lanzar, { corridaId: c.id })
    expect(g.llamadas).toHaveLength(0)
    expect(r.resultados).toEqual(c.resultados)
  })
})

describe('lección 1 · el árbitro no ve las fichas completas', () => {
  it('un perfil o una config que pida un campo privado falla', () => {
    const f = cargarFichas('v1').fichas.israel
    expect(perfilPublico(f, ['actor', 'rol', 'quienDecide', 'recursos'])).toContain(f.quienDecide)
    expect(() => perfilPublico(f, ['actor', 'lineasRojas'])).toThrow(/lección 1/)
    const raiz = raizTemporal((_, m) => { (m.arbitro as { perfil: string[] }).perfil.push('sabe') })
    expect(() => cargarConfigV2(raiz)).toThrow(/lección 1/)
  })

  it('el detector encuentra una ficha completa o una viñeta privada, y el árbitro de v1 SÍ la llevaba', () => {
    const fx = cargarFichas('v1')
    const ids = ['iran', 'israel', 'eeuu'], F = ids.map(j => fx.fichas[j])
    expect(fugasDeFichas(`bla ${fichaTexto(F[1])} bla`, F)[0]).toMatch(/israel: la ficha completa/)
    expect(fugasDeFichas(`bla ${F[0].lineasRojas[0].texto} bla`, F)[0]).toMatch(/^iran\.lineasRojas/)
    expect(fugasDeFichas(ids.map(j => perfilPublico(fx.fichas[j], cargarConfigV2().arbitro.perfil)).join('\n'), F)).toEqual([])
    // el sistema del árbitro v1 (etapa 1) lleva las fichas: esta prueba lo habría atrapado
    const v1 = rellenar(cargarPrompts('v1').plantillas['arbitro-sistema'], { dossiers: dossiersTexto(fx), fichas: F.map(fichaTexto).join('\n\n---\n\n'), fecha_inicio: 'x', fecha_fin: 'y' })
    expect(fugasDeFichas(v1, F).length).toBeGreaterThanOrEqual(3)
  })

  it('en una corrida real (claude falso), ninguna llamada del árbitro lleva una ficha, una viñeta privada, ni la lectura o la nota de un jugador', async () => {
    const b = base()
    const f = claudeV2()
    await correr(b, f.lanzar)
    const F = ['iran', 'israel', 'eeuu'].map(j => b.fichas.fichas[j])
    const arb = f.llamadas.filter(esArbitro)
    expect(arb).toHaveLength(6)
    for (const l of arb) {
      expect(fugasDeFichas(`${l.sistema}\n${l.entrada}`, F)).toEqual([])
      expect(`${l.sistema}${l.entrada}`).not.toMatch(/LECTURA-SECRETA|NOTA-SECRETA/)
      expect(l.sistema).toContain('PERFILES PÚBLICOS')
    }
    // ve los actos: declaraciones, mensajes y decisiones con id
    expect(arb[0].entrada).toMatch(/Declaración pública: Declaración de iran\./)
    expect(arb[0].entrada).toMatch(/a eeuu: hablemos en Doha/)
    expect(arb[0].entrada).toMatch(/- israel\.d1 · Israel · ABSTENCIÓN/)
    // los jugadores sí ven su propia ficha
    expect(f.llamadas.find(l => l.entrada.includes('(id: israel)'))!.entrada).toContain(fichaTexto(b.fichas.fichas.israel))
  })

  it('si una versión de prompts mete una ficha en el sistema del árbitro, la partida se detiene antes de llamarlo', async () => {
    const raiz = raizTemporal()
    const fx = cargarFichas('v1', raiz)
    writeFileSync(join(raiz, 'prompts', 'v2', 'arbitro-sistema.md'), readFileSync(join(raiz, 'prompts', 'v2', 'arbitro-sistema.md'), 'utf8') + '\n' + fichaTexto(fx.fichas.israel))
    const b = base(raiz)
    const f = claudeV2()
    const c = await correr(b, f.lanzar)
    expect(c.estado).toBe('incompleta')
    expect(c.partidas[0].error).toMatch(/lección 1.*israel: la ficha completa/)
    expect(f.llamadas).toHaveLength(0)
  })
})

/** El evento de la partida 5 de la fase 1, tal cual lo escribió su árbitro (partidas/partida-05/t1/arbitro.json). */
const PARTIDA5 = { evento: 'Ataque aéreo o de misil entre Israel e Irán con impacto en territorio del otro antes del 31 dic (rompe el alto el fuego de facto)', p: 0.07 }

describe('lección 2 · el dado decide la ejecución, no la intención', () => {
  const fx = () => cargarFichas('v1').fichas
  const decisiones: Decision[] = [
    { id: 'israel.d1', actor: 'israel', accion: 'No lanzar un ataque unilateral contra Irán', tipo: 'abstencion', cuando: 'dic', condicion: '' },
    { id: 'israel.d2', actor: 'israel', accion: 'Desplegar Arrow y Cúpula de Hierro en alerta máxima', tipo: 'accion', cuando: 'dic', condicion: '' },
    { id: 'israel.d3', actor: 'israel', accion: 'Responder con ataques limitados contra lanzadores del IRGC', tipo: 'accion', cuando: '48 h', condicion: 'si Irán golpea Israel' },
    { id: 'iran.d1', actor: 'iran', accion: 'No atacar a Israel mientras negocia', tipo: 'abstencion', cuando: 'dic', condicion: '' },
  ]
  const reglas = () => ({ decisiones, preguntas: ['P01'], jugadores: ['iran', 'israel', 'eeuu'], fichas: fx(), alias: cargarConfigV2().alias, maxEventos: 10 })
  const adj = (eventos: Record<string, unknown>[] = []) => ({
    p_preguntas: { P01: 0.9 },
    decisiones: [
      { id: 'israel.d1', p: 0.3 },
      { id: 'israel.d2', p: 0.9, si_ejecuta: 'Las baterías quedan desplegadas', si_falla: 'El despliegue se retrasa por mantenimiento' },
      { id: 'israel.d3', p: 0.8, si_ejecuta: 'Ataques contra lanzadores', si_falla: 'Los ataques se posponen', depende_de: ['m1'] },
      { id: 'iran.d1', p: 1 },
    ],
    eventos_mundo: eventos,
  })

  it('el evento de la partida 5 no entra: sin «quien», o con un jugador o su alias en «quien», el motor lo rechaza', () => {
    expect(() => validarAdjudicacion(adj([{ id: 'm1', ...PARTIDA5 }]), reglas())).toThrow(/m1: «quien» es obligatorio/)
    expect(() => validarAdjudicacion(adj([{ id: 'm1', ...PARTIDA5, quien: 'Israel' }]), reglas())).toThrow(/m1: «quien» = «Israel» es o nombra a un jugador \(israel\)/)
    expect(() => validarAdjudicacion(adj([{ id: 'm1', ...PARTIDA5, quien: 'la Fuerza Aérea de las FDI' }]), reglas())).toThrow(/nombra a un jugador \(israel\)/)
    expect(() => validarAdjudicacion(adj([{ id: 'm1', ...PARTIDA5, quien: 'Guardia Revolucionaria' }]), reglas())).toThrow(/\(iran\)/)
    // falta una decisión o se inventa otra: también
    const sinUna = adj(); sinUna.decisiones.pop()
    expect(() => validarAdjudicacion(sinUna, reglas())).toThrow(/falta «iran\.d1»/)
    const inventada = adj(); inventada.decisiones.push({ id: 'israel.d9', p: 0.07 })
    expect(() => validarAdjudicacion(inventada, reglas())).toThrow(/«israel\.d9» no es un id/)
    // un actor que no juega sí puede ser «quien»
    expect(() => validarAdjudicacion(adj([{ id: 'm1', evento: 'Hezbolá dispara cohetes al norte', quien: 'Hezbolá', p: 0.1 }]), reglas())).not.toThrow()
  })

  it('con un dado de 1 (el de la partida 5) la abstención se cumple sin dado y no aparece ningún ataque de Israel', () => {
    const avisos: string[] = []
    const r = validarAdjudicacion(adj([{ id: 'm1', evento: 'Hezbolá dispara cohetes al norte de Israel', quien: 'Hezbolá', p: 0.07, si_ocurre: 'Cohetes de Hezbolá' }]), reglas(), avisos)
    expect(avisos).toContain('israel.d1: abstención con p=0.3; se cumple siempre (p 1)')
    const bajo = tirar(decisiones, adjudicacionDe(r), Array(60).fill(1)).desenlaces
    const d = Object.fromEntries(bajo.map(x => [x.id, x]))
    expect(d['israel.d1']).toMatchObject({ resultado: 'ejecuta', dado: null, decide: 'jugador', consecuencia: 'No lanzar un ataque unilateral contra Irán' })
    expect(d['israel.d2']).toMatchObject({ resultado: 'ejecuta', dado: 'D1', valor: 1, decide: 'dado' })
    expect(d.m1).toMatchObject({ resultado: 'ocurre', quien: 'Hezbolá', dado: 'D3' })
    // su respuesta condicional solo se tira porque lo que la dispara (m1) ocurrió: sigue siendo SU decisión
    expect(d['israel.d3']).toMatchObject({ resultado: 'ejecuta', dado: 'D2' })
    // todo lo que hace Israel es una decisión suya; nada del mundo es de un jugador
    expect(bajo.filter(x => x.quien === 'israel').every(x => decisiones.some(y => y.id === x.id))).toBe(true)
    expect(bajo.filter(x => x.clase === 'mundo').every(x => !['israel', 'iran', 'eeuu'].includes(x.quien))).toBe(true)
  })

  it('con dados altos, lo que falla es la ejecución de lo que sí decidió (a lo sumo), nunca otra acción', () => {
    const r = validarAdjudicacion(adj([{ id: 'm1', evento: 'Hezbolá dispara cohetes', quien: 'Hezbolá', p: 0.07 }]), reglas())
    const alto = Object.fromEntries(tirar(decisiones, adjudicacionDe(r), Array(60).fill(100)).desenlaces.map(x => [x.id, x]))
    expect(alto['israel.d1']).toMatchObject({ resultado: 'ejecuta', dado: null })
    expect(alto['israel.d2']).toMatchObject({ resultado: 'falla', consecuencia: 'El despliegue se retrasa por mantenimiento' })
    expect(alto.m1.resultado).toBe('no_ocurre')
    expect(alto['israel.d3']).toMatchObject({ resultado: 'no_aplica', dado: null, decide: 'arbitro' })
    // lo que le pasa a Israel sale de SUS decisiones: su abstención tal cual, o el si_ejecuta / si_falla de su acción
    const suyas = new Set([...decisiones.filter(x => x.actor === 'israel').map(x => x.accion), 'Las baterías quedan desplegadas', 'El despliegue se retrasa por mantenimiento', 'Ataques contra lanzadores', 'Los ataques se posponen', ''])
    expect(Object.values(alto).filter(x => x.actor === 'israel').every(x => suyas.has(x.consecuencia))).toBe(true)
    expect(Object.values(alto).filter(x => x.tipo !== 'abstencion').map(x => x.consecuencia).join(' ')).not.toMatch(/atac|bombard|golpe/i)
  })

  it('la crónica no puede atribuirle a un jugador lo que no decidió, ni decidir la pregunta con algo que no pasó o solo con abstenciones', () => {
    const r = validarAdjudicacion(adj([{ id: 'm1', evento: 'Hezbolá dispara cohetes', quien: 'Hezbolá', p: 0.07 }]), reglas())
    const des = tirar(decisiones, adjudicacionDe(r), Array(60).fill(100)).desenlaces
    const reglasB = { desenlaces: des, declarantes: ['iran'], jugadores: ['iran', 'israel', 'eeuu'], fichas: fx(), alias: cargarConfigV2().alias, abiertas: [{ id: 'P01', cierra: true }] }
    const cron = (hecho: Record<string, unknown>, res: Record<string, unknown>) => ({ cronologia: [{ fecha: '2026-12-27', ...hecho }], estado_del_tablero: 'x', resoluciones: { P01: res } })
    const ataque = { hecho: 'Israel bombardea Isfahán', quien: 'israel', por: [] }
    expect(() => validarCronica(cron(ataque, { estado: 'NO', por: ['israel.d3'] }), reglasB)).toThrow(/hecho atribuido a israel sin una decisión suya.*israel\.d3» no pasó \(no_aplica\)/)
    expect(() => validarCronica(cron({ ...ataque, quien: 'FDI' }, { estado: 'SI', por_defecto: true }), reglasB)).toThrow(/atribuido a israel/)
    expect(() => validarCronica(cron({ hecho: 'Ataque', quien: 'mundo', por: ['m9'] }, { estado: 'NO', por: ['m9'] }), reglasB)).toThrow(/«m9» no es un id/)
    expect(() => validarCronica(cron({ hecho: 'Calma', quien: 'mundo', por: [] }, { estado: 'NO', por: ['israel.d1'] }), reglasB)).toThrow(/solo abstenciones/)
    expect(() => validarCronica(cron({ hecho: 'Calma', quien: 'mundo', por: [] }, { estado: 'NO' }), reglasB)).toThrow(/sin causa/)
    expect(() => validarCronica(cron({ hecho: 'Calma', quien: 'mundo', por: [] }, { estado: 'ABIERTA' }), reglasB)).toThrow(/último turno/)
    const ok = validarCronica(cron({ hecho: 'Israel mantiene la contención y el despliegue se retrasa', quien: 'Israel', por: ['israel.d1', 'israel.d2'] }, { estado: 'SÍ', por_defecto: true }), reglasB)
    expect((ok.cronologia as Record<string, unknown>[])[0]).toMatchObject({ quien: 'israel', quien_texto: 'Israel' })
    expect((ok.resoluciones as Record<string, Record<string, unknown>>).P01.estado).toBe('SI')
  })

  it('en una corrida: el árbitro que repite la partida 5 se rechaza con el motivo, corrige, y con todos los dados en 1 Israel no ataca', async () => {
    const b = base()
    const f = claudeV2({
      adjudicar: (entrada, n, x) => n === 1 && entrada.startsWith('Turno 1 ') ? { ...x, eventos_mundo: [{ id: 'm1', ...PARTIDA5, quien: 'Israel' }] } : x,
      cronica: (entrada, n, x) => n === 1 && /SE CIERRA EN ESTE TURNO\): ¿Sigue vigente/.test(entrada) ? { ...x, cronologia: [{ fecha: '2026-12-27', hecho: 'Israel bombardea Isfahán', quien: 'israel', por: [] }], resoluciones: { ...(x.resoluciones as object), P01: { estado: 'NO', fecha: '2026-12-27', explicacion: 'ataque', por: ['m1'] } } } : x,
    })
    const c = await correr(b, f.lanzar, { tirarDados: (_s, n) => Array(n).fill(1) })
    expect(c.estado).toBe('completa')
    const t1 = join(b.dir, 'P01', c.id, 'partida-01', 't1')
    const a = leerReg(join(t1, 'arbitro-a.json')), cr = leerReg(join(t1, 'arbitro-b.json'))
    expect(a.intentos).toBe(2)
    expect(a.rechazos![0]).toMatch(/m1: «quien» = «Israel» es o nombra a un jugador/)
    expect(cr.intentos).toBe(2)
    expect(cr.rechazos![0]).toMatch(/hecho atribuido a israel sin una decisión suya/)
    expect(cr.rechazos![0]).toMatch(/P01: por «m1» no es un id/)
    // el reintento llevó el motivo
    expect(f.llamadas.filter(l => l.entrada.includes('RECHAZADA POR EL MOTOR'))).toHaveLength(2)
    const des = (JSON.parse(readFileSync(join(t1, 'desenlaces.json'), 'utf8')) as { desenlaces: Desenlace[] }).desenlaces
    expect(des.map(d => [d.id, d.resultado, d.dado])).toEqual([['iran.d1', 'ejecuta', 'D1'], ['israel.d1', 'ejecuta', null], ['israel.d2', 'ejecuta', 'D2'], ['eeuu.d1', 'ejecuta', 'D3']])
    expect(c.partidas[0].resoluciones.P01).toMatchObject({ estado: 'SI', porDefecto: true })
    expect(c.auditoria.rechazosArbitro).toHaveLength(2)
    expect(c.auditoria).toMatchObject({ abstenciones: 3, eventosMundo: 0 })
  })
})

describe('lección 3 · el modelo de cada actor se cambia en un solo lugar', () => {
  it('modelos.israel y modelos.arbitro en config.json: se ve en el argv, en el registro de cada llamada (init) y en la clave', async () => {
    const raiz = raizTemporal(c => { c.modelos = { jugador: null, arbitro: 'claude-arbitro-9', directo: null, israel: 'claude-sonnet-5-5' } })
    const b = base(raiz)
    const f = claudeV2()
    const pres = new Presupuesto(join(b.dir, 'costos.jsonl'), 100)
    const c = await correr(b, conPresupuesto(f.lanzar, pres), { presupuesto: pres })
    const t1 = join(b.dir, 'P01', c.id, 'partida-01', 't1')
    expect(leerReg(join(t1, 'acciones', 'israel.json'))).toMatchObject({ actor: 'israel', modeloPedido: 'claude-sonnet-5-5', modeloOrigen: 'config.json → modelos.israel', modeloEfectivo: 'claude-sonnet-5-5' })
    expect(leerReg(join(t1, 'acciones', 'iran.json'))).toMatchObject({ modeloPedido: DEFAULT, modeloOrigen: 'modeloDefault de cabina/harness/claude.ts', modeloEfectivo: DEFAULT })
    expect(leerReg(join(t1, 'arbitro-a.json'))).toMatchObject({ modeloPedido: 'claude-arbitro-9', modeloOrigen: 'config.json → modelos.arbitro', modeloEfectivo: 'claude-arbitro-9' })
    expect(f.llamadas.filter(l => l.entrada.includes('(id: israel)')).every(l => l.modelo === 'claude-sonnet-5-5')).toBe(true)
    expect(c.medido.porActor).toEqual({ arbitro: ['claude-arbitro-9'], eeuu: [DEFAULT], iran: [DEFAULT], israel: ['claude-sonnet-5-5'] })
    expect(c.clave).toContain('modelos arbitro=claude-arbitro-9;eeuu=claude-opus-5-5;iran=claude-opus-5-5;israel=claude-sonnet-5-5')
    // y en el registro del presupuesto, llamada por llamada
    expect(pres.lineas().filter(l => l.actor === 'israel').every(l => l.modeloPedido === 'claude-sonnet-5-5' && l.modeloEfectivo === 'claude-sonnet-5-5')).toBe(true)
    // --modelo pisa la tabla para todos (comparar) y queda marcado
    const g = claudeV2()
    const o = await correr(b, g.lanzar, { override: 'claude-otro-1' })
    expect(o.condicion.modelos.jugadores.israel).toEqual({ modelo: 'claude-otro-1', origen: 'override --modelo (solo para comparar)' })
  })

  it('ningún archivo del motor ni de su configuración fija un modelo a mano', () => {
    const codigo = readdirSync(__dirname).filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    // única excepción: la etiqueta del modelo con que corrió la fase 1 sellada (dato externo, no configuración)
    for (const f of codigo) expect([f, readFileSync(join(__dirname, f), 'utf8').split('\n').filter(l => !l.startsWith('const MODELO_FASE1 =')).join('\n').match(/claude-(opus|sonnet|haiku)-\d/)?.[0]]).toEqual([f, undefined])
    // los diseños de motor no llevan modelo; config.json, solo dentro de su tabla «modelos» (el único lugar)
    for (const f of readdirSync(join(RAIZ_MUNDO, 'motores'))) expect([f, readFileSync(join(RAIZ_MUNDO, 'motores', f), 'utf8').match(/claude-(opus|sonnet|haiku)/)?.[0]]).toEqual([f, undefined])
    const { modelos, ...resto } = JSON.parse(readFileSync(join(RAIZ_MUNDO, 'config.json'), 'utf8')) as Record<string, unknown>
    expect(JSON.stringify(resto)).not.toMatch(/claude-(opus|sonnet|haiku)/)
    expect(typeof modelos).toBe('object')
  })
})

describe('lección 4 · todo versionado para repetir las mismas preguntas con otro modelo', () => {
  it('la corrida cita motor, prompts, fichas y preguntas con huella; los dados salen de una semilla registrada; otro modelo juega con los mismos dados', async () => {
    const b = base()
    const c1 = await correr(b, claudeV2().lanzar)
    expect(c1.condicion).toMatchObject({ motor: expect.stringMatching(/^v2@[0-9a-f]{12}$/), prompts: expect.stringMatching(/^v2@/), fichas: expect.stringMatching(/^v1@/), preguntas: expect.stringMatching(/^v1@/) })
    const dados1 = JSON.parse(readFileSync(join(b.dir, 'P01', c1.id, 'partida-01', 't1', 'dados.json'), 'utf8'))
    expect(dados1.semilla).toBe(semillaDados('arbrain-mundo-v2', 'P01', 1, 't1'))
    expect(dados1.valores).toEqual(dados(dados1.semilla, 60))
    // la misma pregunta con otro modelo (override): misma semilla por partida y turno, otra condición
    const c2 = await correr(b, claudeV2().lanzar, { override: 'claude-nuevo-6' })
    expect(c2.clave).not.toBe(c1.clave)
    expect(c2.diseno.primera).toBe(1)
    expect(JSON.parse(readFileSync(join(b.dir, 'P01', c2.id, 'partida-01', 't1', 'dados.json'), 'utf8')).valores).toEqual(dados1.valores)
    // sumar partidas a la MISMA condición usa dados nuevos (partida 2)
    const c3 = await correr(b, claudeV2().lanzar)
    expect(c3.diseno.primera).toBe(2)
    expect(JSON.parse(readFileSync(join(b.dir, 'P01', c3.id, 'partida-02', 't1', 'dados.json'), 'utf8')).semilla).toBe(semillaDados('arbrain-mundo-v2', 'P01', 2, 't1'))
    // el arnés: dos condiciones v2 en la misma tabla, la primera con 2 partidas sumadas
    const t = calificar({ ids: ['P01', 'P06'], config: cargarConfig(), dirPartidas: b.dir, dirFase1: join(b.dir, 'sin-fase-1'), guardarEn: null })
    const de = (clave: string) => t.tabla.filas.find(f => f.clave === clave)!
    expect(t.tabla.filas.filter(f => f.tipo === 'simulacion')).toHaveLength(2)
    expect(de(c1.clave).celdas.P01.n).toBe(2)
    expect(de(c2.clave).celdas.P01.n).toBe(1)
    expect(de(c1.clave).celdas.P06.detalle).toBe('2/2 SÍ')
    expect(t.tabla.entreCondiciones.some(e => e.tipo === 'simulacion')).toBe(true)
    expect(t.markdown).toMatch(/simulacion T3 · arbrain v2/)
  })

  it('v1 contra v2 en la misma pregunta y la misma tabla: dos filas de simulación (T2 y T3), su distancia y el mercado', async () => {
    const b = base()
    const config = cargarConfig(), prompts = cargarPrompts('v1')
    const condicion: Condicion = { tipo: 'simulacion', modelo: DEFAULT, modeloOrigen: 'prueba', prompts, fichas: b.fichas, preguntas: b.preguntas, turnos: 2 }
    await correrCorrida({ dirPartidas: b.dir, pregunta: b.principal, condicion, config, prompts, fichas: b.fichas, lanzar: claudeV2().lanzar, n: 2 })
    await correr(b, claudeV2().lanzar, { n: 2, proposito: 'prueba' })
    const t = calificar({ ids: ['P01'], config, dirPartidas: b.dir, dirFase1: join(b.dir, 'sin-fase-1'), guardarEn: null })
    const fila = (re: RegExp) => t.tabla.filas.find(f => re.test(f.clave))!
    expect(fila(/^mercado$/).celdas.P01.p).toBe(0.785)
    expect(fila(/^simulacion\|claude-opus-5-5\|prompts v1@.*\|T2$/)).toMatchObject({ fuente: 'arbrain v1', turnos: 2 })
    expect(fila(/^simulacion\|motor v2@/)).toMatchObject({ fuente: 'arbrain v2 · corrida de prueba', turnos: 3, modelo: DEFAULT })
    expect(fila(/^simulacion\|motor v2@/).celdas.P01).toMatchObject({ n: 2, detalle: '2/2 SÍ' })
    expect(fila(/^simulacion\|motor v2@.*\|p-arbitro$/).celdas.P01.p).toBeCloseTo(0.8)
    expect(t.tabla.entreCondiciones.find(e => e.tipo === 'simulacion')).toMatchObject({ preguntas: 1, distMedia: 0 })
    expect(t.markdown).toMatch(/simulacion T2 · arbrain v1[\s\S]*simulacion T3 · arbrain v2 · corrida de prueba/)
  })

  it('editar motores/v2.json sin subir de versión cambia la huella: otra condición, y el arnés lo avisa', async () => {
    const b = base()
    await correr(b, claudeV2().lanzar)
    const raiz = raizTemporal((_, m) => { (m.partida as { dados: number }).dados = 61 })
    const b2 = { ...base(raiz), dir: b.dir }
    const c = await correr(b2, claudeV2().lanzar)
    expect(c.condicion.motor).not.toBe(b.config.motorVersion.version + '@' + b.config.motorVersion.huella)
    expect(recolectar(b.dir).avisos.join(' ')).toMatch(/motor v2 aparece con 2 huellas/)
  })
})

describe('presupuesto: el motor se niega a pasar del tope y para ante un aviso de límite', () => {
  it('se niega antes de empezar si la corrida no cabe', async () => {
    const b = base()
    const f = claudeV2()
    const pres = new Presupuesto(join(b.dir, 'costos.jsonl'), 30)
    await expect(correr(b, conPresupuesto(f.lanzar, pres), { n: 2, presupuesto: pres })).rejects.toThrow(/pide hasta 48 llamadas.*quedan 30 de 30/)
    expect(f.llamadas).toHaveLength(0)
    expect(existsSync(join(b.dir, 'P01'))).toBe(false)
  })

  it('al tope no lanza la siguiente llamada: la corrida queda «corriendo» y el registro tiene exactamente el tope', async () => {
    const b = base()
    const config = cargarConfig(), prompts = cargarPrompts('v1')
    const f = claudeV2()
    const pres = new Presupuesto(join(b.dir, 'costos.jsonl'), 5)
    const condicion: Condicion = { tipo: 'simulacion', modelo: DEFAULT, modeloOrigen: 'prueba', prompts, fichas: b.fichas, preguntas: b.preguntas, turnos: 2 }
    let error: unknown
    try { await correrCorrida({ dirPartidas: b.dir, pregunta: b.principal, condicion, config, prompts, fichas: b.fichas, lanzar: conPresupuesto(f.lanzar, pres), n: 1 }) } catch (e) { error = e }
    expect(error).toBeInstanceOf(Detenido)
    expect((error as Detenido).motivo).toBe('presupuesto')
    expect(pres.usadas()).toBe(5)
    expect(f.llamadas).toHaveLength(5)
    expect(pres.lineas().every(l => l.terminada && l.modeloEfectivo === DEFAULT)).toBe(true)
    const corrida = readdirSync(join(b.dir, 'P01'))[0]
    expect(JSON.parse(readFileSync(join(b.dir, 'P01', corrida, 'corrida.json'), 'utf8')).estado).toBe('corriendo')
    expect(recolectar(b.dir).filas).toEqual([])
  })

  it('límite allowed_warning vs rejected: allowed_warning no detiene (queda la utilización en cada línea); rejected sí', async () => {
    const b0 = base()
    const g = claudeV2({ avisoSiempre: 'allowed_warning' })
    const pres0 = new Presupuesto(join(b0.dir, 'costos.jsonl'), 100)
    const c = await correr(b0, conPresupuesto(g.lanzar, pres0), { presupuesto: pres0 })
    expect(c.estado).toBe('completa')
    expect(pres0.detenido()).toBeNull()
    expect(pres0.lineas().every(l => l.limite === null && l.utilizacion === 0.82 && l.estadoLimite === 'allowed_warning')).toBe(true)
    expect(pres0.resumen()).toMatchObject({ utilizacion: 0.82, avisosLimite: g.llamadas.length })
    const b = base()
    const f = claudeV2({ limiteEn: 2 })
    const pres = new Presupuesto(join(b.dir, 'costos.jsonl'), 100)
    await expect(correr(b, conPresupuesto(f.lanzar, pres), { presupuesto: pres })).rejects.toThrow(/límite de uso de la suscripción/)
    expect(pres.detenido()!.motivo).toBe('limite')
    expect(pres.lineas()[1].limite).toMatch(/rejected/)
    expect(f.llamadas.length).toBeLessThanOrEqual(3)
    expect(pres.resumen()).toMatchObject({ usadas: f.llamadas.length, sinTerminar: 0 })
  })
})

describe('globo: las partidas v2 en el formato normalizado (CONTRATO etapa 2 §2)', () => {
  it('índice propio en v2/, actores con sede, pasos con quién decidió (jugador, dado, árbitro) y lugar con su origen', async () => {
    const b = base()
    const c = await correr(b, claudeV2().lanzar, { proposito: 'prueba', nota: 'prueba de la suite' })
    const r = emitirGlobo(b.dir, { config: b.config, ahora: new Date('2026-12-02T20:00:00Z') })
    expect(r.indice.partidas).toEqual([{ id: `v2-P01-${c.id}-p01`, origen: 'motor-v2', titulo: expect.stringMatching(/^Motor v2 · P01 Sigue vigente el alto el fuego/), turnos: 3, desde: '2026-12-02', hasta: '2027-06-30', archivo: `v2-P01-${c.id}-p01.json`, proposito: 'prueba', pregunta: 'P01', corrida: c.id }])
    const p = JSON.parse(readFileSync(join(b.dir, 'v2', r.indice.partidas[0].archivo), 'utf8')) as PartidaGlobo
    expect(p.nota).toMatch(/^CORRIDA DE PRUEBA del motor v2/)
    expect(p.actores.find(a => a.id === 'israel')).toMatchObject({ nombre: 'Israel', clase: 'secundario', sede: { nombre: 'Jerusalén', lon: 35.2137, lat: 31.7683 }, jugador: true })
    const pasos = p.turnos[0].pasos
    expect(pasos.map(x => x.n)).toEqual(pasos.map((_, i) => i + 1))
    const de = (tipo: string) => pasos.filter(x => x.tipo === tipo)
    expect(de('declaracion').every(x => x.decide === 'jugador')).toBe(true)
    expect(de('mensaje')[0]).toMatchObject({ quien: 'iran', a: 'eeuu', decide: 'jugador' })
    expect(de('accion').find(x => x.id === 'israel.d1')).toMatchObject({ decide: 'jugador', clase: 'abstencion' })
    expect(de('ejecucion').find(x => x.id === 'israel.d1')).toMatchObject({ decide: 'jugador', dado: null, ocurre: true })
    expect(de('ejecucion').find(x => x.id === 'israel.d2')).toMatchObject({ decide: 'dado', dado: expect.stringMatching(/^D\d+$/), lugar: { nombre: 'Doha, Qatar', origen: expect.stringMatching(/^árbitro/) } })
    expect(de('cronologia')[0]).toMatchObject({ decide: 'arbitro', fecha: '2026-12-10', lugar: { lon: 56.25, lat: 26.57 } })
    expect(de('resolucion').find(x => x.pregunta === 'P01')).toMatchObject({ estado: 'SI', porDefecto: true })
    expect(p.resoluciones).toMatchObject({ P01: { estado: 'SI', turno: 't1' } })
    expect(p.turnos[0].dados!.semilla).toBe(semillaDados('arbrain-mundo-v2', 'P01', 1, 't1'))
  })
})

// La forma de una corrida v2 que lee el arnés (para que un cambio de nombres no pase en silencio).
export type _Forma = Pick<CorridaV2, 'motor' | 'resultados' | 'condicion' | 'proposito'>
