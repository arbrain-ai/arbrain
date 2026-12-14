import { describe, expect, it } from 'vitest'
import { crearFuenteAntigravity, parsearModelos, resumirCuota, type Correr } from './antigravity.js'

/** Salidas reales de agy 1.5.29 (11 dic 2026). */
const MODELOS = 'Fetching available models...\ngemini-4-hydrogen-high\tGemini 4 Hydrogen (High)\ngemini-4-hydrogen-xhigh\tGemini 4 Hydrogen (XHigh)\ngemini-4-hydrogen-medium\tGemini 4 Hydrogen (Medium)\ngemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)\n'
const USO = '{"conversation_id":"","status":"SUCCESS","command":{"name":"usage","data":{"groups":[{"name":"Gemini Models","buckets":[{"id":"gemini-weekly","window":"weekly","remaining_fraction":1,"reset_time":"2026-12-19T01:48:28Z"}]}]}}}'

const fijo = (r: Record<string, { codigo: number | null; stdout?: string; stderr?: string; agotado?: boolean }>): Correr =>
  async (_bin, args) => { const v = r[args.join(' ')]; if (!v) throw new Error(`inesperado: ${args.join(' ')}`); return { stdout: '', stderr: '', agotado: false, ...v } }

describe('parsearModelos', () => {
  it('agrupa las variantes en un modelo con sus niveles en orden', () => {
    expect(parsearModelos(MODELOS)).toEqual([{ id: 'gemini-4-hydrogen', nombre: 'Gemini 4 Hydrogen', descripcion: 'Antigravity · niveles Low, Medium, High, XHigh', esfuerzos: ['low', 'medium', 'high', 'xhigh'], esfuerzoDefault: 'high', ventana: null }])
  })
  it('un modelo sin variantes queda solo y sin niveles; basura se ignora', () => {
    expect(parsearModelos('claude-sonnet-5-5\tClaude Sonnet 5.5\nrota sin tab\n\t\n')).toEqual([{ id: 'claude-sonnet-5-5', nombre: 'Claude Sonnet 5.5', descripcion: 'Antigravity', esfuerzos: [], esfuerzoDefault: null, ventana: null }])
  })
})

describe('resumirCuota', () => {
  it('lee la cuota semanal', () => expect(resumirCuota(USO)).toBe('Gemini 100 % semanal'))
  it('salida rota → null', () => expect(resumirCuota('no json')).toBeNull())
})

describe('fuente antigravity', () => {
  it('cumple el contrato', () => {
    const f = crearFuenteAntigravity({ resolver: () => null })
    expect(f).toMatchObject({ id: 'antigravity', harness: 'antigravity', etiqueta: 'Antigravity', cuenta: 'antigravity', facturacion: 'suscripcion' })
  })
  it('conectado con cuenta y cuota; modelos vivos', async () => {
    const f = crearFuenteAntigravity({ resolver: () => '/x/agy', correr: fijo({ 'login --status': { codigo: 0, stdout: 'Signed in as alguien@ejemplo.com (Google OAuth).\n' }, 'usage --json': { codigo: 0, stdout: USO }, models: { codigo: 0, stdout: MODELOS } }) })
    expect(await f.estado()).toEqual({ conectado: true, plan: 'Gemini 100 % semanal', detalle: 'Cuenta de Google alguien@ejemplo.com', accion: null })
    expect((await f.modelos()).map(m => m.id)).toEqual(['gemini-4-hydrogen'])
  })
  it('estado caído no tumba: sin agy, sin sesión, colgado o el runner lanza → conectado:false con motivo', async () => {
    const sinAgy = await crearFuenteAntigravity({ resolver: () => null }).estado()
    expect(sinAgy).toMatchObject({ conectado: false, accion: { etiqueta: 'Instalar Antigravity' } })
    expect(await crearFuenteAntigravity({ resolver: () => null }).modelos()).toEqual([])

    const sinSesion = await crearFuenteAntigravity({ resolver: () => '/x/agy', correr: fijo({ 'login --status': { codigo: 1, stdout: 'Not signed in.\n' } }) }).estado()
    expect(sinSesion).toMatchObject({ conectado: false, accion: { etiqueta: 'Iniciar sesión con Google', comando: 'agy login' } })

    const colgado = await crearFuenteAntigravity({ resolver: () => '/x/agy', correr: fijo({ 'login --status': { codigo: null, agotado: true } }) }).estado()
    expect(colgado).toMatchObject({ conectado: false, detalle: expect.stringMatching(/no respondió/) })

    const roto = await crearFuenteAntigravity({ resolver: () => '/x/agy', correr: async () => { throw new Error('EACCES') } }).estado()
    expect(roto).toMatchObject({ conectado: false, detalle: expect.stringMatching(/EACCES/) })
  })
  it('cuota ilegible no quita la conexión; modelos que fallan lanzan con motivo (el registro los pinta caídos)', async () => {
    const f = crearFuenteAntigravity({ resolver: () => '/x/agy', correr: fijo({ 'login --status': { codigo: 0, stdout: 'Signed in as a@b.c (Google OAuth).' }, 'usage --json': { codigo: 1, stderr: 'quota api down' }, models: { codigo: 2, stderr: 'SUBSCRIPTION_REQUIRED' } }) })
    expect(await f.estado()).toMatchObject({ conectado: true, plan: null, detalle: 'Cuenta de Google a@b.c' })
    await expect(f.modelos()).rejects.toThrow(/SUBSCRIPTION_REQUIRED/)
  })
  it('cachea el estado 30 s y no cachea un fallo', async () => {
    let llamadas = 0, t = 0
    const correr: Correr = async (_b, args) => { llamadas++; return args[0] === 'login' ? { codigo: 0, stdout: 'Signed in as a@b.c', stderr: '', agotado: false } : { codigo: 0, stdout: USO, stderr: '', agotado: false } }
    const f = crearFuenteAntigravity({ resolver: () => '/x/agy', correr, ahora: () => t })
    await f.estado(); await f.estado()
    expect(llamadas).toBe(2)
    t = 31_000; await f.estado()
    expect(llamadas).toBe(4)
  })
})
