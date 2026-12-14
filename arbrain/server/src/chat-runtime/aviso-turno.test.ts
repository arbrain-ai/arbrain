/**
 * Aviso del sistema cuando Levy termina, falla o te pregunta (24 nov 2026). La decisión es pura: cuándo avisar, con qué
 * texto, una por conversación mientras la persona sigue fuera, solo sin foco y nada en modo directo. Nada se lanza de
 * verdad (`avisar` falso).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fijarIdiomaPrueba } from '../i18n/tr.js'
import {
  _avisoTurnoParaPruebas, avisarTurno, decidirAvisoTurno, etiquetaDe, eventoDeCierre, eventosDeEspera, hayFoco, primeraLinea,
  recordarTitulo, reportarVentana, textoAviso, VIGENCIA_FOCO_MS, type EventoTurno,
} from './aviso-turno.js'

const CONV = '11111111-2222-3333-4444-555555555555'
const fuera = { visto: false, directo: false, conFoco: false }
const termino: EventoTurno = { clave: 'fin:t1', conversationId: CONV, tipo: 'termino', linea: '## Listo\n\nYa quedó el **reporte**.' }

beforeEach(() => { fijarIdiomaPrueba('es'); _avisoTurnoParaPruebas() })
afterEach(() => fijarIdiomaPrueba(null))

describe('cuándo avisar', () => {
  it('sin foco avisa; con foco, en modo directo o ya decidido, no', () => {
    expect(decidirAvisoTurno(termino, fuera)).toMatchObject({ avisar: true })
    expect(decidirAvisoTurno(termino, { ...fuera, conFoco: true })).toEqual({ avisar: false, motivo: 'con_foco' })
    expect(decidirAvisoTurno(termino, { ...fuera, directo: true })).toEqual({ avisar: false, motivo: 'directo' })
    // Transmitiendo manda aunque además no haya foco ni aviso previo.
    expect(decidirAvisoTurno({ ...termino, tipo: 'pregunta' }, { ...fuera, directo: true })).toEqual({ avisar: false, motivo: 'directo' })
    expect(decidirAvisoTurno(termino, { ...fuera, visto: true })).toEqual({ avisar: false, motivo: 'repetido' })
  })

  it('una por conversación mientras sigue fuera: solo reemplaza lo que pesa más (pregunta > falló > terminó)', () => {
    const pregunta = { ...termino, tipo: 'pregunta' as const }, fallo = { ...termino, tipo: 'fallo' as const }
    expect(decidirAvisoTurno(termino, { ...fuera, previo: 'termino' })).toEqual({ avisar: false, motivo: 'ya_avisada' })
    expect(decidirAvisoTurno(termino, { ...fuera, previo: 'pregunta' })).toEqual({ avisar: false, motivo: 'ya_avisada' })
    expect(decidirAvisoTurno(fallo, { ...fuera, previo: 'termino' })).toMatchObject({ avisar: true })
    expect(decidirAvisoTurno(pregunta, { ...fuera, previo: 'fallo' })).toMatchObject({ avisar: true })
    expect(decidirAvisoTurno(pregunta, { ...fuera, previo: 'pregunta' })).toEqual({ avisar: false, motivo: 'ya_avisada' })
  })

  it('el foco cuenta solo con una ventana activa y un reporte vigente', () => {
    const ahora = 1_000_000
    expect(hayFoco(new Map(), ahora)).toBe(false)
    expect(hayFoco(new Map([['a', { estado: 'activa' as const, at: ahora - 5_000 }]]), ahora)).toBe(true)
    expect(hayFoco(new Map([['a', { estado: 'activa' as const, at: ahora - VIGENCIA_FOCO_MS - 1 }]]), ahora)).toBe(false)
    expect(hayFoco(new Map([['a', { estado: 'sin-foco' as const, at: ahora }], ['b', { estado: 'oculta' as const, at: ahora }]]), ahora)).toBe(false)
    expect(hayFoco(new Map([['a', { estado: 'sin-foco' as const, at: ahora }], ['b', { estado: 'activa' as const, at: ahora }]]), ahora)).toBe(true)
  })
})

describe('qué dice', () => {
  it('título = la conversación; cuerpo = una línea limpia; etiqueta por conversación; sonido solo al preguntar', () => {
    const d = decidirAvisoTurno(termino, { ...fuera, titulo: '  Plan de\nla semana ' })
    expect(d).toEqual({ avisar: true, titulo: 'Plan de la semana', cuerpo: 'Levy terminó: Listo', etiqueta: etiquetaDe(CONV), sonido: false })
    expect(decidirAvisoTurno(termino, fuera)).toMatchObject({ titulo: 'Conversación con Levy' })
    expect(decidirAvisoTurno({ ...termino, tipo: 'pregunta', linea: '¿Lo publico hoy?' }, fuera)).toMatchObject({ cuerpo: 'Levy te pregunta: ¿Lo publico hoy?', sonido: true })
    expect(textoAviso('fallo', 'Error: ECONNRESET at socket')).toBe('Levy se detuvo por un error. Ábrela para retomarla.')
    expect(textoAviso('termino', '')).toBe('Levy terminó.')
    expect(textoAviso('pregunta', '')).toBe('Levy te hizo una pregunta.')
  })

  it('primera línea: sin Markdown, sin separadores y recortada', () => {
    expect(primeraLinea('\n\n---\n> **Hecho:** [el informe](https://x.y/z) está `listo`')).toBe('Hecho: el informe está listo')
    expect(primeraLinea('1. Primero\n2. Segundo')).toBe('Primero')
    const larga = primeraLinea('a'.repeat(400))
    expect(larga.length).toBe(140)
    expect(larga.endsWith('…')).toBe(true)
    expect(primeraLinea(null)).toBe('')
  })

  it('en inglés con Ajustes en inglés', () => {
    fijarIdiomaPrueba('en')
    expect(textoAviso('termino', 'Done')).toBe('Levy finished: Done')
    expect(textoAviso('pregunta', 'Ship it?')).toBe('Levy is asking you: Ship it?')
  })
})

describe('del turno al hecho', () => {
  const cierre = (extra: Record<string, unknown> = {}) => ({ turnId: 't1', chatSessionId: CONV, terminalStatus: 'completed', assistantMessage: 'Listo.', source: 'desktop', runtimeSnapshot: { tools: {} }, ...extra })

  it('terminó, falló o cerró con la caja de siguiente paso (pregunta); detenido a mano, nada', () => {
    expect(eventoDeCierre(cierre())).toEqual({ clave: 'fin:t1', conversationId: CONV, tipo: 'termino', linea: 'Listo.' })
    expect(eventoDeCierre(cierre({ terminalStatus: 'failed', error: 'boom' }))).toMatchObject({ tipo: 'fallo' })
    expect(eventoDeCierre(cierre({ terminalStatus: 'interrupted' }))).toBeNull()
    const siguiente = { tools: { a: { name: 'mcp__cabina__siguiente', input: JSON.stringify({ pregunta: '¿Corro la prueba?', opciones: [{ etiqueta: 'Sí' }] }), status: 'completed' } } }
    expect(eventoDeCierre(cierre({ runtimeSnapshot: siguiente }))).toMatchObject({ tipo: 'pregunta', linea: '¿Corro la prueba?' })
    // Una caja que falló o llegó a medias no cuenta como pregunta.
    expect(eventoDeCierre(cierre({ runtimeSnapshot: { tools: { a: { name: 'mcp__cabina__siguiente', input: '{"pregu', status: 'running' } } } }))).toMatchObject({ tipo: 'termino' })
  })

  it('teléfono, Consejo y respuestas espontáneas no avisan en el escritorio', () => {
    expect(eventoDeCierre(cierre({ source: 'mobile' }))).toBeNull()
    expect(eventoDeCierre(cierre({ deliveryTarget: 'consejo' }))).toBeNull()
    expect(eventoDeCierre(cierre({ origen: { tipo: 'espontanea' } }))).toBeNull()
    expect(eventoDeCierre(cierre(), { spontaneous: { kind: 'aviso' } })).toBeNull()
    // Un despertador (terminó un subagente y Levy siguió) sí es la conversación que dejaste corriendo.
    expect(eventoDeCierre(cierre({ origen: { tipo: 'despertador' } }))).toMatchObject({ tipo: 'termino' })
    expect(eventoDeCierre(null)).toBeNull()
  })

  it('turno en espera (AskUserQuestion): un hecho por pregunta abierta, leído del snapshot del journal', () => {
    const snapshot = { cursor: 9, state: { questions: { q1: { type: 'ask_user_question', requestId: 'q1', questions: [{ question: '¿Azul o violeta?', header: 'Color' }] } } } }
    expect(eventosDeEspera({ turnId: 't2', conversationId: CONV, snapshot })).toEqual([{ clave: 'pregunta:t2:q1', conversationId: CONV, tipo: 'pregunta', linea: '¿Azul o violeta?' }])
    expect(eventosDeEspera({ turnId: 't2', conversationId: CONV, snapshot: null })).toEqual([])
    expect(eventosDeEspera({ turnId: 't2', conversationId: CONV, snapshot, input: { source: 'mobile' } })).toEqual([])
  })
})

describe('avisarTurno (estado del proceso)', () => {
  const lanzados: Array<{ clave: string; titulo: string; cuerpo: string; etiqueta?: string }> = []
  const avisar = ((clave: string, titulo: string, cuerpo: string, op?: { etiqueta?: string }) => { lanzados.push({ clave, titulo, cuerpo, etiqueta: op?.etiqueta }); return 'enviado' }) as never
  const op = (ahora: number, directo = false) => ({ ahora, avisar, directo: () => directo })
  beforeEach(() => { lanzados.length = 0 })

  it('reemplazo por conversación: no se amontonan; al volver la ventana al frente la cuenta empieza de cero', () => {
    recordarTitulo(CONV, 'Lanzamiento')
    reportarVentana('w1', 'sin-foco', 0)
    expect(avisarTurno({ clave: 'fin:a', conversationId: CONV, tipo: 'termino', linea: 'Uno' }, op(1_000))).toMatchObject({ avisar: true })
    expect(avisarTurno({ clave: 'fin:b', conversationId: CONV, tipo: 'termino', linea: 'Dos' }, op(2_000))).toEqual({ avisar: false, motivo: 'ya_avisada' })
    expect(avisarTurno({ clave: 'pregunta:c:q', conversationId: CONV, tipo: 'pregunta', linea: '¿Sigo?' }, op(3_000))).toMatchObject({ avisar: true })
    // Otra conversación tiene su propio aviso.
    expect(avisarTurno({ clave: 'fin:d', conversationId: 'otra', tipo: 'termino', linea: 'Tres' }, op(3_500))).toMatchObject({ avisar: true })
    // El mismo hecho nunca dos veces (el sondeo de preguntas lo ve cada 2 s).
    expect(avisarTurno({ clave: 'pregunta:c:q', conversationId: CONV, tipo: 'pregunta', linea: '¿Sigo?' }, op(4_000))).toEqual({ avisar: false, motivo: 'repetido' })
    reportarVentana('w1', 'activa', 5_000)
    expect(avisarTurno({ clave: 'fin:e', conversationId: CONV, tipo: 'termino', linea: 'Cuatro' }, op(6_000))).toEqual({ avisar: false, motivo: 'con_foco' })
    reportarVentana('w1', 'oculta', 7_000)
    expect(avisarTurno({ clave: 'fin:f', conversationId: CONV, tipo: 'termino', linea: 'Cinco' }, op(8_000))).toMatchObject({ avisar: true })
    expect(lanzados.map(l => l.cuerpo)).toEqual(['Levy terminó: Uno', 'Levy te pregunta: ¿Sigo?', 'Levy terminó: Tres', 'Levy terminó: Cinco'])
    expect(lanzados[0]).toMatchObject({ titulo: 'Lanzamiento', etiqueta: etiquetaDe(CONV) })
  })

  it('una ventana activa que dejó de latir (app cerrada) ya no tapa el aviso', () => {
    reportarVentana('w1', 'activa', 0)
    expect(avisarTurno({ clave: 'fin:g', conversationId: CONV, tipo: 'termino', linea: 'x' }, op(VIGENCIA_FOCO_MS - 1))).toEqual({ avisar: false, motivo: 'con_foco' })
    expect(avisarTurno({ clave: 'fin:h', conversationId: CONV, tipo: 'termino', linea: 'y' }, op(VIGENCIA_FOCO_MS + 1))).toMatchObject({ avisar: true })
  })

  it('modo directo: nada, y ese hecho no vuelve a avisar al apagarlo', () => {
    expect(avisarTurno({ clave: 'fin:i', conversationId: CONV, tipo: 'termino', linea: 'x' }, op(1_000, true))).toEqual({ avisar: false, motivo: 'directo' })
    expect(avisarTurno({ clave: 'fin:i', conversationId: CONV, tipo: 'termino', linea: 'x' }, op(2_000))).toEqual({ avisar: false, motivo: 'repetido' })
    expect(lanzados).toEqual([])
  })

  it('reportes inválidos no cambian nada; sin hecho no hay decisión', () => {
    reportarVentana('', 'activa', 0)
    reportarVentana('w1', 'rara' as never, 0)
    expect(avisarTurno({ clave: 'fin:j', conversationId: CONV, tipo: 'termino', linea: 'x' }, op(1_000))).toMatchObject({ avisar: true })
    expect(avisarTurno(null, op(1_000))).toBeNull()
  })
})
