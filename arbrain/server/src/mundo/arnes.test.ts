import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { brier, calificar, construirTabla, filaMercado, logLoss, recolectar, tablaMarkdown, type Fila } from './arnes.js'
import { cargarConfig, cargarFichas, cargarPreguntas, cargarPrompts, PLANTILLAS, rellenar } from './datos.js'
import type { Lanzador } from './modelo.js'
import { correrCorrida, type Condicion } from './partida.js'
import { RAIZ_MUNDO } from './rutas.js'

describe('versiones de prompts y configuración', () => {
  it('la v1 trae todas las plantillas; LEEME no cuenta; la huella cambia si alguien edita sin subir versión', () => {
    const p = cargarPrompts('v1')
    expect(Object.keys(p.plantillas).sort()).toEqual([...PLANTILLAS].sort())
    expect(p.huella).toMatch(/^[0-9a-f]{12}$/)
    const raiz = mkdtempSync(join(tmpdir(), 'mundo-raiz-'))
    cpSync(join(RAIZ_MUNDO, 'prompts'), join(raiz, 'prompts'), { recursive: true })
    expect(cargarPrompts('v1', raiz).huella).toBe(p.huella)
    writeFileSync(join(raiz, 'prompts', 'v1', 'LEEME.md'), 'otro texto')
    expect(cargarPrompts('v1', raiz).huella).toBe(p.huella)
    writeFileSync(join(raiz, 'prompts', 'v1', 'jugador-acciones.md'), p.plantillas['jugador-acciones'] + '\nUna regla más.')
    expect(cargarPrompts('v1', raiz).huella).not.toBe(p.huella)
    mkdirSync(join(raiz, 'prompts', 'v9'))
    expect(() => cargarPrompts('v9', raiz)).toThrow(/falta jugador-sistema\.md/)
  })
  it('rellenar: hueco sin valor falla; valor no usado queda como aviso', () => {
    const avisos: string[] = []
    expect(rellenar('Hola {{nombre}}', { nombre: 'Xi', sobra: 'x' }, 'p', avisos)).toBe('Hola Xi')
    expect(avisos).toEqual(['p: la plantilla no usa {{sobra}}'])
    expect(() => rellenar('{{falta}}', {}, 'p')).toThrow(/\{\{falta\}\} no tiene valor/)
  })
  it('config.json no lleva modelo y el tope de concurrencia es 3; el diseño de cada motor va en motores/<v>.json con huella', () => {
    const raiz = mkdtempSync(join(tmpdir(), 'mundo-cfg-'))
    cpSync(join(RAIZ_MUNDO, 'motores'), join(raiz, 'motores'), { recursive: true })
    const casa = JSON.parse(readFileSync(join(RAIZ_MUNDO, 'config.json'), 'utf8'))
    writeFileSync(join(raiz, 'config.json'), JSON.stringify({ ...casa, concurrencia: 9 }))
    expect(cargarConfig(raiz).concurrencia).toBe(3)
    expect(cargarConfig(raiz).partida.turnos).toBe(2)
    const h = cargarConfig(raiz).motorVersion.huella
    expect(h).toMatch(/^[0-9a-f]{12}$/)
    // editar la nota no cambia el diseño; editar el diseño sí
    const v1 = JSON.parse(readFileSync(join(raiz, 'motores', 'v1.json'), 'utf8'))
    writeFileSync(join(raiz, 'motores', 'v1.json'), JSON.stringify({ ...v1, _leeme: 'otra nota' }))
    expect(cargarConfig(raiz).motorVersion.huella).toBe(h)
    writeFileSync(join(raiz, 'motores', 'v1.json'), JSON.stringify({ ...v1, partida: { ...v1.partida, dados: 31 } }))
    expect(cargarConfig(raiz).motorVersion.huella).not.toBe(h)
    writeFileSync(join(raiz, 'config.json'), JSON.stringify({ ...casa, modelo: 'x' }))
    expect(() => cargarConfig(raiz)).toThrow(/harness\/claude\.ts/)
  })
})

describe('calificación', () => {
  it('Brier y log', () => {
    expect(brier(0.8, 1)).toBeCloseTo(0.04)
    expect(brier(0.8, 0)).toBeCloseTo(0.64)
    expect(logLoss(0.5, 1)).toBeCloseTo(Math.log(2))
    expect(Number.isFinite(logLoss(1, 0))).toBe(true)
  })

  const preguntas = () => cargarPreguntas('v1').preguntas
  const fila = (clave: string, tipo: string, p: Record<string, number>): Fila => ({ clave, tipo, modelo: clave, prompts: 'v1@a', fichas: 'v1@b', turnos: 2, fuente: 'arbrain', celdas: Object.fromEntries(Object.entries(p).map(([id, x]) => [id, { p: x, n: 3, detalle: '', corridas: [] }])) })

  it('tabla: pendiente sin resolución; Brier con resolución; distancia al mercado y entre condiciones del mismo tipo', () => {
    const qs = preguntas().filter(q => ['P01', 'P02'].includes(q.id))
    const filas = [filaMercado(qs), fila('A', 'simulacion', { P01: 0.875, P02: 0.125 }), fila('B', 'simulacion', { P01: 0.625 }), fila('D', 'directo', { P01: 0.8 })]
    const t = construirTabla(filas, qs, {})
    const a = t.filas.find(f => f.clave === 'A')!
    expect(a.resumen.brier).toBeNull()
    expect(a.resumen.pendientes).toBe('pendiente: 2 sin resolver (la primera resuelve 2026-12-31)')
    expect(a.resumen.distMercado).toBeCloseTo((Math.abs(0.875 - 0.785) + Math.abs(0.125 - 0.161)) / 2)
    expect(t.entreCondiciones).toEqual([{ a: 'A', b: 'B', tipo: 'simulacion', distMedia: 0.25, preguntas: 1 }])
    const r = construirTabla(filas, qs, { P01: { resultado: 1, fecha: '2026-12-31', fuente: 'u' } })
    expect(r.filas.find(f => f.clave === 'A')!.resumen).toMatchObject({ resueltas: 1 })
    expect(r.filas.find(f => f.clave === 'A')!.resumen.brier).toBeCloseTo(brier(0.875, 1))
    expect(r.filas.find(f => f.clave === 'mercado')!.resumen.brier).toBeCloseTo(brier(0.785, 1))
    const md = tablaMarkdown(t, ['npx tsx src/mundo/cli.ts evaluar P01 --modelo <otro>'])
    expect(md).toMatch(/pendiente hasta 2026-12-31/)
    expect(md).toMatch(/\| mercado \| — \| — \| — \| 78\.5 %/)
    expect(md).toMatch(/--modelo <otro>/)
  })

  it('de punta a punta con un claude falso: dos modelos, corridas que se suman, re-calificación sin llamar al modelo y Brier al resolver', async () => {
    const config = cargarConfig(), prompts = cargarPrompts('v1'), fichas = cargarFichas('v1'), pq = cargarPreguntas('v1')
    const q = pq.preguntas.find(x => x.id === 'P01')!
    const dir = mkdtempSync(join(tmpdir(), 'mundo-partidas-'))
    // un «modelo» que siempre ve romperse el alto el fuego y otro que nunca
    const falso = (rompe: boolean): Lanzador => async (argv, entrada) => {
      const modelo = argv[argv.indexOf('--model') + 1]
      const r = entrada.includes('FASE 1') ? { lectura: '', declaracion_publica: '', mensajes_privados: [] }
        : entrada.includes('FASE 2') ? { decisiones: [{ accion: 'x' }], nota_para_mi: '' }
          : entrada.includes('Adjudica') ? { p_pregunta: rompe ? 0.3 : 0.9, eventos_inciertos: [], cronologia: [], estado_del_tablero: 'e', resolucion: { estado: rompe ? 'NO' : (entrada.includes('ÚLTIMO') ? 'SI' : 'ABIERTA') } }
            : { p: rompe ? 0.4 : 0.85 }
      const t = JSON.stringify(r)
      return { lineas: [JSON.stringify({ type: 'system', subtype: 'init', session_id: 's', model: modelo, tools: [], apiKeySource: 'none' }), JSON.stringify({ type: 'result', subtype: 'success', session_id: 's', result: t })], codigo: 0, stderr: '' }
    }
    const cond = (modelo: string): Condicion => ({ tipo: 'simulacion', modelo, modeloOrigen: 'prueba', prompts, fichas, preguntas: pq, turnos: 2 })
    await correrCorrida({ dirPartidas: dir, pregunta: q, condicion: cond('modelo-viejo'), config, prompts, fichas, lanzar: falso(true), n: 2 })
    await correrCorrida({ dirPartidas: dir, pregunta: q, condicion: cond('modelo-viejo'), config, prompts, fichas, lanzar: falso(true), n: 1 })
    await correrCorrida({ dirPartidas: dir, pregunta: q, condicion: cond('modelo-nuevo'), config, prompts, fichas, lanzar: falso(false), n: 3 })
    await correrCorrida({ dirPartidas: dir, pregunta: q, condicion: { ...cond('modelo-nuevo'), tipo: 'directo' }, config, prompts, fichas, lanzar: falso(false), n: 2 })
    const { filas } = recolectar(dir)
    const viejo = filas.find(f => f.modelo === 'modelo-viejo')!, nuevo = filas.find(f => f.modelo === 'modelo-nuevo' && f.tipo === 'simulacion')!
    expect(viejo.celdas.P01).toMatchObject({ n: 3, detalle: '0/3 SÍ' })
    // segundo estimador de las mismas partidas: la p del árbitro en t1, como fila propia
    const arbViejo = filas.find(f => f.tipo === 'simulacion-arbitro' && f.modelo === 'modelo-viejo')!
    expect(arbViejo.clave).toBe(`${viejo.clave}|p-arbitro-t1`)
    expect(arbViejo.celdas.P01.p).toBeCloseTo(0.3)
    expect(viejo.celdas.P01.corridas).toHaveLength(2)
    expect(viejo.celdas.P01.p).toBeCloseTo(0.5 / 4)
    expect(nuevo.celdas.P01.p).toBeCloseTo(3.5 / 4)

    // re-calificar: sin lanzador (no hay modelo), con una fase 1 falsa y una raíz temporal donde P01 ya se resolvió SÍ
    const raiz = mkdtempSync(join(tmpdir(), 'mundo-raiz-'))
    cpSync(join(RAIZ_MUNDO, 'preguntas'), join(raiz, 'preguntas'), { recursive: true })
    const fase1 = mkdtempSync(join(tmpdir(), 'fase1-'))
    mkdirSync(join(fase1, 'directo'))
    writeFileSync(join(fase1, 'directo', 'agregado.json'), JSON.stringify({ P01: { p_promedio: 0.806, muestras: [0.8] } }))
    const pend = calificar({ ids: ['P01'], config, dirPartidas: dir, dirFase1: fase1, raiz, guardarEn: null })
    expect(pend.tabla.filas.map(f => f.clave)).toEqual(['mercado', 'fase1-directo', ...filas.map(f => f.clave)])
    expect(pend.tabla.filas.every(f => f.resumen.brier === null)).toBe(true)
    expect(pend.markdown).toMatch(/simulacion\|modelo-viejo/)
    // la fase 1 anota su resolución en RESOLUCIONES.csv y ya califica sola…
    writeFileSync(join(fase1, 'RESOLUCIONES.csv'), 'id,resultado,fecha,fuente\nP01,0,2026-12-31,https://lab\n')
    const delLab = calificar({ ids: ['P01'], config, dirPartidas: dir, dirFase1: fase1, raiz, guardarEn: null })
    expect(delLab.tabla.preguntas[0].resolucion).toMatchObject({ resultado: 0, fuente: 'https://lab' })
    // …y si Arbrain anota otra cosa, manda Arbrain y queda el aviso
    writeFileSync(join(raiz, 'preguntas', 'resoluciones.json'), JSON.stringify({ resoluciones: { P01: { resultado: 1, fecha: '2026-12-31', fuente: 'u' } } }))
    const res = calificar({ ids: ['P01'], config, dirPartidas: dir, dirFase1: fase1, raiz, guardarEn: dir })
    expect(res.tabla.avisos).toContain('P01: la fase 1 dice 0 y Arbrain 1; manda Arbrain')
    const b = (clave: string) => res.tabla.filas.find(f => f.clave === clave)!.resumen.brier!
    expect(b(nuevo.clave)).toBeCloseTo(brier(3.5 / 4, 1))
    expect(b(viejo.clave)).toBeCloseTo(brier(0.5 / 4, 1))
    expect(b(nuevo.clave)).toBeLessThan(b(viejo.clave))
    expect(b('fase1-directo')).toBeCloseTo(brier(0.806, 1))
    expect(res.archivos.some(a => a.endsWith('calificaciones/tabla-ultima.md'))).toBe(true)
    expect(res.tabla.entreCondiciones.find(e => e.tipo === 'simulacion')!.distMedia).toBeCloseTo(0.75)
  })
})
