import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, writeFileSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  anotarPlanLimits, anotarRateLimit, combinarCuota, cuotaDeCuentas, juicioCuota, lecturaDeBitacora, lecturasDeBitacoras, lecturaDePlanLimits, lecturaDeRateLimit,
  leerFotos, olvidarCuota, ventanaAplica, type CuotaCuenta, type Lectura,
} from './cuota-plan.js'
import { calcularTopes, leerTopeTokens, rechazoTopeTokens, TOPE_TOKENS_DEFAULT, type Subagente } from './cuerpo.js'
import { admisionPorCuota, elegirCuenta } from './sin-pantalla.js'

// 17 dic 2026, criterio de Daniel: sin tope diario artificial; cautela al 90 % del plan real de cada cuenta.
const AHORA = Date.parse('2026-12-17T20:00:00Z')
const H = 3600_000
const RESET_5H = AHORA + 2 * H, RESET_SEMANA = AHORA + 72 * H
/** Una lectura como la del CLI: utilización 0..1 por ventana. */
const evento = (u: { five_hour?: number; seven_day?: number; seven_day_opus?: number }, extra: Record<string, unknown> = {}) => ({
  status: 'allowed', overageStatus: 'rejected', isUsingOverage: false, ...extra,
  unifiedWindows: Object.fromEntries(Object.entries(u).map(([k, v]) => [k, { utilization: v, resetsAt: (k === 'five_hour' ? RESET_5H : RESET_SEMANA) / 1000 }])),
})
const lectura = (cuenta: string, u: Parameters<typeof evento>[0], hace = 0, extra: Record<string, unknown> = {}) => lecturaDeRateLimit(cuenta, evento(u, extra), AHORA - hace, 'bitacora')!
const cuota = (lecturas: Lectura[], o: { modelo?: string } = {}) => combinarCuota('default', 'claude', lecturas, { ahora: AHORA, frescuraMs: 20 * 60_000, esperadas: ['five_hour', 'seven_day'], ...o })
/** Ningún número del objeto es NaN ni infinito (el JSON no los puede llevar). */
const sinNaN = (x: unknown): boolean => typeof x === 'number' ? Number.isFinite(x) : Array.isArray(x) ? x.every(sinNaN) : x && typeof x === 'object' ? Object.values(x).every(sinNaN) : true

describe('tope diario de tokens (CABINA_TOPE_TOKENS_DIA)', () => {
  const previo = process.env.CABINA_TOPE_TOKENS_DIA
  afterEach(() => { if (previo === undefined) delete process.env.CABINA_TOPE_TOKENS_DIA; else process.env.CABINA_TOPE_TOKENS_DIA = previo })
  const hoy = new Date().toISOString()
  const registro = [{ id: 1, creado: hoy, tokens: 1_200_000 }, { id: 2, creado: hoy, tokens: null }, { id: 3, creado: hoy }, { id: 4, creado: '2020-01-01T00:00:00Z', tokens: 9e9 }] as unknown as Subagente[]

  it('ilimitado: Infinity y sus sinónimos; vacío, cero, negativo o ilegible vuelven al default de 3 M', () => {
    for (const v of ['Infinity', 'infinity', '+Infinity', 'infinito', 'ilimitado', 'sin-tope', 'sin tope', 'off', 'none']) expect(leerTopeTokens(v)).toBe(Infinity)
    expect(leerTopeTokens('5000000')).toBe(5_000_000)
    expect(leerTopeTokens('3_000_000')).toBe(3_000_000)
    expect(leerTopeTokens('2,500,000')).toBe(2_500_000)
    for (const v of [undefined, '', '0', '-5', 'abc', 'NaN']) expect(leerTopeTokens(v)).toBe(TOPE_TOKENS_DEFAULT)
  })
  it('ilimitado: max null en JSON, estadística del día igual y sin NaN; nunca rechaza', () => {
    process.env.CABINA_TOPE_TOKENS_DIA = 'Infinity'
    const t = calcularTopes(registro, new Set())
    expect(t.tokens).toEqual({ hoy: 1_200_000, max: null, ilimitado: true, sinMedir: 2, subagentes: 3, medidos: 1, restante: null, porcentaje: null })
    expect(JSON.parse(JSON.stringify(t)).tokens.max).toBeNull()
    expect(sinNaN(t)).toBe(true)
    expect(rechazoTopeTokens({ ...t.tokens, hoy: 9e15 })).toBeNull()
  })
  it('tope finito: porcentaje y restante, y rechaza al alcanzarlo (compatibilidad)', () => {
    process.env.CABINA_TOPE_TOKENS_DIA = '1000000'
    const t = calcularTopes(registro, new Set())
    expect(t.tokens).toMatchObject({ hoy: 1_200_000, max: 1_000_000, ilimitado: false, restante: 0, porcentaje: 100 })
    expect(sinNaN(t)).toBe(true)
    expect(rechazoTopeTokens(t.tokens)).toMatch(/Tope de tokens del día alcanzado/)
    process.env.CABINA_TOPE_TOKENS_DIA = '4000000'
    const u = calcularTopes(registro, new Set()).tokens
    expect(u).toMatchObject({ max: 4_000_000, restante: 2_800_000, porcentaje: 30 })
    expect(rechazoTopeTokens(u)).toBeNull()
  })
})

describe('cuota del plan: normalizar los sensores', () => {
  it('rate_limit_event real (solo trae la semanal): 5 h queda sin dato, nunca cero', () => {
    // línea real de una bitácora del Studio (17 dic 2026), sin ids
    const info = { status: 'allowed_warning', resetsAt: 1797807600, rateLimitType: 'seven_day', utilization: 0.79, overageStatus: 'rejected', isUsingOverage: false, surpassedThreshold: 0.75, unifiedWindows: { seven_day: { utilization: 0.79, resetsAt: 1797807600, status: 'allowed_warning', surpassedThreshold: 0.75 } } }
    const l = lecturaDeRateLimit('default', info, Date.parse('2026-12-17T20:50:00Z'), 'bitacora')!
    expect(l.ventanas).toEqual([{ id: 'seven_day', percent: 79, resetsAt: 1797807600_000 }])
    const c = combinarCuota('default', 'claude', [l], { ahora: Date.parse('2026-12-17T20:55:00Z'), esperadas: ['five_hour', 'seven_day'] })
    expect(c).toMatchObject({ estado: 'normal', percent: 79, ventana: 'seven_day', sinDato: ['ventana de 5 h'] })
    expect(c.ventanas.find(v => v.id === 'five_hour')).toMatchObject({ percent: null, estado: 'desconocida' })
  })
  it('rejected sin utilización = ventana agotada', () => {
    const l = lecturaDeRateLimit('default', { status: 'rejected', rateLimitType: 'five_hour', resetsAt: RESET_5H / 1000 }, AHORA, 'chat')!
    expect(l.ventanas[0]).toMatchObject({ id: 'five_hour', percent: 100, rechazada: true })
  })
  it('evento sin ventanas del plan (solo overage) no es lectura', () => {
    expect(lecturaDeRateLimit('default', { status: 'allowed', rateLimitType: 'overage', utilization: 0.5 }, AHORA, 'chat')).toBeNull()
    expect(lecturaDeRateLimit('default', null, AHORA, 'chat')).toBeNull()
  })
  it('/limits de Claude y de Codex se traducen a las mismas ventanas', () => {
    const claude = lecturaDePlanLimits({ account: 'default', engine: 'claude', available: true, observedAt: new Date(AHORA).toISOString(), windows: [
      { id: 'session', label: 'Ventana de 5 h', percent: 40, resetsAt: new Date(RESET_5H).toISOString() },
      { id: 'weekly_all', label: 'Semanal', percent: null, resetsAt: null },
      { id: 'weekly_scoped:2', label: 'Semanal · Opus', percent: 91, resetsAt: new Date(RESET_SEMANA).toISOString() },
    ] })!
    expect(claude.ventanas.map(v => [v.id, v.percent])).toEqual([['five_hour', 40], ['seven_day_opus', 91]])
    const codex = lecturaDePlanLimits({ account: 'codex', engine: 'codex', available: true, observedAt: new Date(AHORA).toISOString(), windows: [{ id: 'codex:primary', label: 'Sesión de 5 h', percent: 12, resetsAt: null }] })!
    expect(codex).toMatchObject({ motor: 'codex', ventanas: [{ id: 'codex:primary', percent: 12 }] })
    expect(lecturaDePlanLimits({ account: 'bro', engine: 'claude', available: false, observedAt: new Date(AHORA).toISOString(), windows: [] })).toBeNull()
  })
  it('la semanal por modelo solo aplica a ese modelo', () => {
    expect(ventanaAplica('seven_day_opus', 'claude-opus-5-5')).toBe(true)
    expect(ventanaAplica('seven_day_opus', 'claude-sonnet-5-5')).toBe(false)
    expect(ventanaAplica('seven_day_opus', null)).toBe(false)
    expect(ventanaAplica('five_hour', null)).toBe(true)
  })
})

describe('cuota del plan: los umbrales (debajo, en, sobre 90, sin señal, agotada)', () => {
  const juicio = (c: CuotaCuenta, corriendo = 0, urgente = false) => juicioCuota(c, { corriendoEnCuenta: corriendo, urgente, paralelo: 2 })

  it('debajo de 90 (89.9 %, fresca): normal, se lanza sin aviso', () => {
    const c = cuota([lectura('default', { five_hour: 0.3, seven_day: 0.899 })])
    expect(c).toMatchObject({ estado: 'normal', percent: 89.9 })
    expect(juicio(c, 5)).toEqual({ lanzar: true, estado: 'normal' })
  })
  it('en 90 exacto: cautela; se lanza con aviso y nota de cierre mientras haya cupo', () => {
    const c = cuota([lectura('default', { five_hour: 0.9, seven_day: 0.5 })])
    expect(c).toMatchObject({ estado: 'cautela', percent: 90, ventana: 'five_hour' })
    const j = juicio(c, 1)
    expect(j.lanzar).toBe(true)
    expect(j.aviso).toMatch(/ventana de 5 h al 90 %/)
    expect(j.nota).toMatch(/Prioriza cerrar/)
  })
  it('sobre 90 con el cupo de cautela lleno: prioriza cerrar lo que corre; urgente lo lanza igual', () => {
    const c = cuota([lectura('default', { five_hour: 0.2, seven_day: 0.95 })])
    expect(c).toMatchObject({ estado: 'cautela', percent: 95, ventana: 'seven_day' })
    const j = juicio(c, 2)
    expect(j.lanzar).toBe(false)
    expect(j.error).toMatch(/priorizo cerrar lo que corre \(2 trabajando/)
    expect(j.error).toMatch(/urgente: true/)
    expect(juicio(c, 2, true)).toMatchObject({ lanzar: true, estado: 'cautela' })
  })
  it('sin señal: desconocida, se lanza (sin dato no se inventa un freno) y lo dice', () => {
    const c = cuota([])
    expect(c).toMatchObject({ estado: 'desconocida', percent: null, ventana: null, motivo: 'sin lectura del plan para esta cuenta' })
    expect(c.sinDato).toEqual(['ventana de 5 h', 'semanal'])
    expect(juicio(c, 99)).toEqual({ lanzar: true, estado: 'desconocida' })
    expect(sinNaN(c)).toBe(true)
  })
  it('plan agotado (100 % o rechazado): no se lanza en esa cuenta, ni con urgente; lo que corre no se toca', () => {
    for (const c of [cuota([lectura('default', { five_hour: 1, seven_day: 0.6 })]), cuota([lectura('default', { seven_day: 0.97 }, 0, { status: 'rejected', rateLimitType: 'seven_day' })])]) {
      expect(c.estado).toBe('agotada')
      const j = juicio(c, 0, true)
      expect(j.lanzar).toBe(false)
      expect(j.error).toMatch(/agotó su plan.*Lo que ya corre sigue/)
    }
  })
  it('una lectura vieja ≥ 90 sigue valiendo hasta su restablecimiento; una vieja < 90 ya no afirma holgura', () => {
    expect(cuota([lectura('default', { seven_day: 0.92 }, 6 * H)]).estado).toBe('cautela')
    const vieja = cuota([lectura('default', { seven_day: 0.5 }, 2 * H)])
    expect(vieja).toMatchObject({ estado: 'desconocida', motivo: 'la última lectura debajo del 90 % ya no es fresca' })
  })
  it('pasado el restablecimiento la lectura no habla de la ventana nueva', () => {
    const c = combinarCuota('default', 'claude', [lectura('default', { five_hour: 0.99 })], { ahora: RESET_5H + 1, esperadas: ['five_hour'] })
    expect(c.estado).toBe('desconocida')
  })
  it('varias fuentes de la misma ventana: manda la mayor (el uso solo sube); la frescura la da la más reciente', () => {
    const c = cuota([lectura('default', { seven_day: 0.91 }, 3 * H), lectura('default', { seven_day: 0.85 }, 60_000)])
    expect(c).toMatchObject({ estado: 'cautela', percent: 91 })
    expect(c.ventanas.find(v => v.id === 'seven_day')!.fresca).toBe(true)
  })
  it('la semanal de Opus al 93 % frena a Opus pero no a Sonnet', () => {
    const l = [lectura('default', { five_hour: 0.1, seven_day: 0.5, seven_day_opus: 0.93 })]
    expect(cuota(l, { modelo: 'claude-opus-5-5' }).estado).toBe('cautela')
    expect(cuota(l, { modelo: 'claude-sonnet-5-5' }).estado).toBe('normal')
  })
  it('no mezcla cuentas', () => {
    expect(cuota([lectura('bro', { five_hour: 1 })]).estado).toBe('desconocida')
  })
})

describe('cuota del plan: elegir cuenta', () => {
  const o = { politica: 'alternar', dirEnv: '/x', alterna: '/y' }
  it('con política fija nunca cambia de cuenta sola, aunque la suya esté agotada', () => {
    expect(elegirCuenta([], { ...o, politica: 'default', cuota: { default: 'agotada', bro: 'normal' } })).toBe('default')
  })
  it('alternando, prefiere la de mejor cuota; a igual cuota, la de menos trabajo', () => {
    expect(elegirCuenta([], { ...o, cuota: { default: 'cautela', bro: 'normal' } })).toBe('bro')
    expect(elegirCuenta([{ id: 1, harness: 'claude', cuenta: 'bro' }], { ...o, cuota: { default: 'agotada', bro: 'cautela' } })).toBe('bro')
    expect(elegirCuenta([{ id: 1, harness: 'claude', cuenta: 'default' }], { ...o, cuota: { default: 'desconocida', bro: 'normal' } })).toBe('bro')
  })
})

describe('cuota del plan: archivos locales y admisión de punta a punta', () => {
  let dir: string
  const previo = process.env.ARBRAIN_CONFIG_DIR
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'cuota-')); process.env.ARBRAIN_CONFIG_DIR = dir; olvidarCuota() })
  afterEach(() => { if (previo === undefined) delete process.env.ARBRAIN_CONFIG_DIR; else process.env.ARBRAIN_CONFIG_DIR = previo; olvidarCuota() })
  const bitacora = (id: number, info: unknown, o: { en?: number | null; relleno?: number } = {}) => {
    mkdirSync(join(dir, 'subagentes'), { recursive: true })
    const ruta = join(dir, 'subagentes', `${id}.jsonl`)
    const relleno = Array.from({ length: o.relleno ?? 0 }, (_, i) => JSON.stringify({ type: 'user', i, texto: 'x'.repeat(1000) }))
    const inicio = o.en === null ? [] : [JSON.stringify({ arbrain: 'inicio', en: o.en ?? Date.now(), texto: 'encargo' })]
    writeFileSync(ruta, [...inicio, ...relleno, JSON.stringify({ type: 'rate_limit_event', rate_limit_info: info }), ...relleno, JSON.stringify({ type: 'assistant', message: {} })].join('\n') + '\n')
    return ruta
  }
  const ahoraS = () => Math.floor(Date.now() / 1000)

  it('la bitácora da su último rate_limit_event con la hora de la marca anterior (nunca el mtime); sin evento, nada', async () => {
    const ruta = bitacora(900_010, { status: 'allowed', unifiedWindows: { seven_day: { utilization: 0.42, resetsAt: ahoraS() + 3600 } } }, { en: AHORA - 3 * H })
    utimesSync(ruta, Date.now() / 1000, Date.now() / 1000) // el archivo se acaba de escribir, el evento es de hace 3 h
    expect(await lecturaDeBitacora(ruta, 'default')).toMatchObject({ cuenta: 'default', fuente: 'bitacora', observadoEn: AHORA - 3 * H, ventanas: [{ id: 'seven_day', percent: 42 }] })
    writeFileSync(join(dir, 'vacia.jsonl'), '{"type":"assistant"}\n')
    expect(await lecturaDeBitacora(join(dir, 'vacia.jsonl'), 'default')).toBeNull()
    expect(await lecturaDeBitacora(join(dir, 'no-existe.jsonl'), 'default')).toBeNull()
  })
  it('bitácora grande: el evento y su marca se encuentran a través de varios trozos (> 256 KB a cada lado)', async () => {
    const ruta = bitacora(900_011, { status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.5, resetsAt: ahoraS() + 3600 } } }, { en: AHORA - H, relleno: 400 })
    expect(await lecturaDeBitacora(ruta, 'default')).toMatchObject({ observadoEn: AHORA - H, ventanas: [{ id: 'five_hour', percent: 50 }] })
  })
  it('sin marca previa la hora es desconocida: < 90 no es fresca, ≥ 90 sí cuenta', async () => {
    const r1 = bitacora(900_012, { status: 'allowed', unifiedWindows: { seven_day: { utilization: 0.5, resetsAt: ahoraS() + 3600 } } }, { en: null })
    const l1 = (await lecturaDeBitacora(r1, 'default'))!
    expect(l1.observadoEn).toBe(0)
    expect(combinarCuota('default', 'claude', [l1]).estado).toBe('desconocida')
    const r2 = bitacora(900_013, { status: 'allowed_warning', unifiedWindows: { seven_day: { utilization: 0.93, resetsAt: ahoraS() + 3600 } } }, { en: null })
    expect(combinarCuota('default', 'claude', [(await lecturaDeBitacora(r2, 'default'))!]).estado).toBe('cautela')
  })
  it('por cuenta lee primero las bitácoras más recientes y se detiene al juntar sus lecturas', async () => {
    const reg = [1, 2, 3].map(i => ({ id: 900_020 + i, harness: 'claude', cuenta: 'default', creado: new Date().toISOString() }))
    reg.forEach((s, i) => { const r = bitacora(s.id, { status: 'allowed', unifiedWindows: { seven_day: { utilization: 0.6 + i * 0.1, resetsAt: ahoraS() + 3600 } } }); utimesSync(r, Date.now() / 1000 - (3 - i) * 60, Date.now() / 1000 - (3 - i) * 60) })
    const solo1 = await lecturasDeBitacoras(reg, { porCuenta: 1 })
    expect(solo1.map(l => l.ventanas[0].percent)).toEqual([80])
    expect((await lecturasDeBitacoras(reg)).length).toBe(3)
  })
  it('chat y /limits dejan su foto; la foto se lee sin red', () => {
    anotarRateLimit('default', { status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.33, resetsAt: ahoraS() + 3600 } } })
    anotarPlanLimits({ account: 'codex', engine: 'codex', available: true, observedAt: new Date().toISOString(), windows: [{ id: 'codex:primary', label: 'Sesión de 5 h', percent: 92, resetsAt: new Date(Date.now() + H).toISOString() }] })
    anotarRateLimit('default', 'basura')
    const fotos = leerFotos()
    expect(fotos.map(f => [f.cuenta, f.fuente]).sort()).toEqual([['codex', 'limits'], ['default', 'chat']])
  })
  it('admisión: cuenta principal al 95 % con dos corriendo → no abre otro; política fija no salta a bro', async () => {
    const reg = [900_001, 900_002].map(id => ({ id, harness: 'claude', cuenta: 'default', creado: new Date().toISOString(), modo: 'sin-pantalla' })) as Subagente[]
    bitacora(900_001, { status: 'allowed_warning', unifiedWindows: { seven_day: { utilization: 0.95, resetsAt: ahoraS() + 72 * 3600 } } })
    anotarRateLimit('bro', { status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.1, resetsAt: ahoraS() + 3600 }, seven_day: { utilization: 0.2, resetsAt: ahoraS() + 72 * 3600 } } })
    const adm = await admisionPorCuota({ nombre: 'claude' }, reg, new Set([900_001, 900_002]), { politica: 'default', modelo: 'claude-opus-5-5' })
    expect(adm.cuenta).toBe('default')
    expect(adm.cuota).toMatchObject({ estado: 'cautela', percent: 95 })
    expect(adm.juicio).toMatchObject({ lanzar: false })
    expect(adm.juicio!.error).toMatch(/La cuenta bro está en .*20 %.*política de cuenta es fija/)
    // alternando, la misma foto lleva el trabajo a bro, que está normal
    olvidarCuota()
    const alt = await admisionPorCuota({ nombre: 'claude' }, reg, new Set([900_001, 900_002]), { politica: 'alternar', modelo: 'claude-opus-5-5' })
    expect(alt).toMatchObject({ cuenta: 'bro', juicio: { lanzar: true, estado: 'normal' } })
  })
  it('admisión: sin ninguna señal se lanza; codex sin foto es desconocida; otros CLIs no se juzgan', async () => {
    expect(await admisionPorCuota({ nombre: 'claude' }, [], new Set(), { politica: 'default' })).toMatchObject({ cuenta: 'default', cuota: { estado: 'desconocida' }, juicio: { lanzar: true } })
    expect(await admisionPorCuota({ nombre: 'codex' }, [], new Set())).toMatchObject({ cuota: { cuenta: 'codex', estado: 'desconocida' }, juicio: { lanzar: true } })
    expect(await admisionPorCuota({ nombre: 'opencode' }, [], new Set())).toEqual({ cuota: null, juicio: null })
  })
  it('la foto de cuentas no lleva NaN y siempre trae las dos de Claude', async () => {
    const r = await cuotaDeCuentas([], { sinCache: true })
    expect(Object.keys(r).sort()).toEqual(['bro', 'default'])
    expect(sinNaN(JSON.parse(JSON.stringify(r)))).toBe(true)
  })
})
