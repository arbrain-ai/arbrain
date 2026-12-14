/**
 * El juego del modelo del mundo con la herramienta `mapa` (3 dic 2026, pendiente 4 de la etapa 2): listar_partidas desde el
 * disco (fase 1 + motores v2/v3), reproducir/saltar/pausar/seguir/salir_partida como OrdenJuego por el bus (solo a una web que
 * declara `mapa-juego`) y marcador como la vista `marcador` fijada. La app simulada late como la real (sincronizar).
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACCIONES_JUEGO, esAccionJuego, parseJuego, parseMapa, resumenOrden } from './mapa.js'
import { listarPartidasDisco, resolverPartida, textoPartidas } from './mapa-partidas.js'
import { emitirMapa, informeMapa, sincronizar, type Comando, type Sincronizacion } from './panel-bus.js'

const ENV = ['ARBRAIN_PANEL_DIR', 'ARBRAIN_PANEL_AJUSTES', 'ARBRAIN_CABINA_SCOPE', 'ARBRAIN_MAPA_ESPERA_MS', 'ARBRAIN_MODO_DIRECTO', 'ARBRAIN_EDICION', 'ARBRAIN_MUNDO_DIR'] as const
let previo: Record<string, string | undefined>
let dir = '', mundo = ''

const V3 = 'v3-mundo-20261203-1538-v3-768d-p01'
const V3_VIEJA = 'v3-mundo-20261203-1526-v3-d320-p01'
const V2 = 'v2-P05-20261202-2330-v2-c9ae-p01'
/** Un DIR_MUNDO de juguete con las tres fuentes: fase 1 (2 partidas), motor v2 (1) y motor v3 (2 corridas). */
function sembrarMundo(raiz: string) {
  const escribir = (rel: string, v: unknown) => { mkdirSync(path.dirname(path.join(raiz, rel)), { recursive: true }); writeFileSync(path.join(raiz, rel), JSON.stringify(v)) }
  const preguntas = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `P${String(i + 1).padStart(2, '0')}` }))
  escribir('juego/partidas/indice.json', { version: 1, partidas: [1, 2].map(n => ({ id: `fase1-partida-0${n}`, origen: 'fase-1', numero: n, titulo: n === 1 ? 'Irán y EE.UU. pactan Ormuz vía Qatar' : 'Venezuela pone fecha', turnos: 3, desde: '2026-12-02', hasta: '2027-06-30', pasos: 200, archivo: `/api/mundo/juego/partidas/fase1-partida-0${n}.json?v=abc`, huella: 'abc' })) })
  for (const n of [1, 2]) escribir(`juego/partidas/fase1-partida-0${n}.json`, { id: `fase1-partida-0${n}`, preguntas: preguntas(14) })
  escribir('partidas/v2/indice.json', { formato: 'arbrain-mundo-partidas/1', origen: 'motor-v2', generado: '2026-12-02T23:40:00Z', partidas: [{ id: V2, origen: 'motor-v2', titulo: 'Motor v2 · P05 · partida 1', turnos: 3, desde: '2026-12-02', hasta: '2027-06-30', archivo: `${V2}.json`, proposito: 'prueba', pregunta: 'P05', corrida: '20261202-2330-v2-c9ae' }] })
  escribir(`partidas/v2/${V2}.json`, { id: V2, preguntas: preguntas(1) })
  // El índice v3 lista la corrida nueva ANTES que la vieja: el orden lo pone la corrida, no el archivo.
  escribir('partidas/v3/indice.json', { formato: 'arbrain-mundo-partidas/1', origen: 'motor-v3', generado: '2026-12-03T16:02:58.920Z', partidas: [V3, V3_VIEJA].map(id => ({ id, origen: 'motor-v3', titulo: 'Motor v3 · mundo completo (14 preguntas, 11 actores) · partida 1', turnos: 3, desde: '2026-12-03', hasta: '2027-06-30', archivo: `${id}.json`, proposito: 'prueba', pregunta: 'mundo', corrida: id.slice(9, -4) })) })
  for (const id of [V3, V3_VIEJA]) escribir(`partidas/v3/${id}.json`, { id, preguntas: preguntas(14) })
}

beforeEach(() => {
  previo = Object.fromEntries(ENV.map(k => [k, process.env[k]]))
  dir = mkdtempSync(path.join(tmpdir(), 'mapa-juego-'))
  mundo = mkdtempSync(path.join(tmpdir(), 'mundo-juego-'))
  sembrarMundo(mundo)
  process.env.ARBRAIN_PANEL_DIR = dir
  process.env.ARBRAIN_PANEL_AJUSTES = path.join(dir, 'panel-ajustes.json')
  process.env.ARBRAIN_MODO_DIRECTO = path.join(dir, 'modo-directo.json')
  process.env.ARBRAIN_CABINA_SCOPE = JSON.stringify({ owner: 'dueno', account: 'default', conversationId: 'conv-juego' })
  process.env.ARBRAIN_MAPA_ESPERA_MS = '1500'
  process.env.ARBRAIN_EDICION = 'original'
  process.env.ARBRAIN_MUNDO_DIR = mundo
})
afterEach(() => {
  for (const k of ENV) { if (previo[k] === undefined) delete process.env[k]; else process.env[k] = previo[k] }
  rmSync(dir, { recursive: true, force: true }); rmSync(mundo, { recursive: true, force: true })
  vi.resetModules()
})

const ayuda0 = (r: { text: string }) => r.text
const SABE = ['conversacion', 'editor', 'mapa', 'mapa-piel', 'mapa-juego']
const web = (extra: Partial<Sincronizacion> = {}): Sincronizacion => ({ clientId: 'w-juego', etiqueta: 'Arbrain en el navegador', dispositivo: 'mac', conversacion: 'conv-juego', escribio: { 'conv-juego': new Date().toISOString() }, pestanas: [], sabe: SABE, ...extra })

/** La app simulada: late cada 20 ms y acusa cada comando con lo que diga `responder`. */
function appSimulada(responder: (cmd: Comando) => { ok: boolean; detalle: string; abiertas?: string[] } | null, extra: Partial<Sincronizacion> = {}) {
  const acuses: NonNullable<Sincronizacion['acuses']> = []
  const recibidos: Comando[] = []
  const latir = () => {
    for (const cmd of sincronizar(web({ ...extra, acuses: acuses.splice(0) })).comandos) {
      recibidos.push(cmd)
      const res = responder(cmd)
      if (res) acuses.push({ comando: cmd.id, ok: res.ok, detalle: res.detalle, cerradas: [], abiertas: res.abiertas ?? [], pestanas: [] })
    }
  }
  latir()
  const t = setInterval(latir, 20)
  return { recibidos, parar: () => clearInterval(t) }
}

describe('mapa · juego: parseo de cada acción', () => {
  it('las siete acciones del juego y la orden que produce cada una', () => {
    expect([...ACCIONES_JUEGO]).toEqual(['listar_partidas', 'reproducir', 'saltar', 'pausar', 'seguir', 'salir_partida', 'marcador'])
    expect(parseJuego({ accion: 'listar_partidas' })).toEqual({ tipo: 'listar' })
    expect(parseJuego({ accion: 'marcador' })).toEqual({ tipo: 'marcador' })
    expect(parseJuego({ accion: 'reproducir', partida: ' ultima ', turno: 2 })).toEqual({ tipo: 'orden', consulta: 'ultima', orden: { que: 'partida', id: 'ultima', turno: 2, reproducir: true } })
    expect(parseJuego({ accion: 'reproducir', partida: '5', turno: '1', paso: 3 })).toEqual({ tipo: 'orden', consulta: '5', orden: { que: 'partida', id: '5', turno: 1, paso: 3, reproducir: true } })
    expect(parseJuego({ accion: 'saltar', turno: 2 })).toEqual({ tipo: 'orden', orden: { que: 'turno', turno: 2 } })
    expect(parseJuego({ accion: 'saltar', turno: 3, paso: 10 })).toEqual({ tipo: 'orden', orden: { que: 'turno', turno: 3, paso: 10 } })
    expect(parseJuego({ accion: 'pausar' })).toEqual({ tipo: 'orden', orden: { que: 'pausar' } })
    expect(parseJuego({ accion: 'seguir' })).toEqual({ tipo: 'orden', orden: { que: 'reproducir' } })
    expect(parseJuego({ accion: 'salir_partida' })).toEqual({ tipo: 'orden', orden: { que: 'salir_partida' } })
    for (const a of ACCIONES_JUEGO) expect(esAccionJuego({ accion: a })).toBe(true)
    expect(esAccionJuego({ accion: 'volar' })).toBe(false)
  })

  it('rechaza con un texto que dice cómo corregirlo', () => {
    expect(() => parseJuego({ accion: 'reproducir' })).toThrow(/reproducir necesita partida.*listar_partidas/)
    expect(() => parseJuego({ accion: 'saltar' })).toThrow(/turno es obligatorio/)
    expect(() => parseJuego({ accion: 'saltar', turno: 0 })).toThrow(/turno es un entero desde 1/)
    expect(() => parseJuego({ accion: 'saltar', turno: 2.5 })).toThrow(/turno es un entero desde 1/)
    expect(() => parseJuego({ accion: 'reproducir', partida: 'ultima', paso: -1 })).toThrow(/paso es un entero desde 1/)
    // parseMapa avisa de todas las acciones, también las del juego.
    expect(() => parseMapa({ accion: 'zoom' })).toThrow(/accion es obligatoria: volar \| .* \| listar_partidas \| reproducir \| saltar/)
  })

  it('el resumen de cada orden se lee en una línea', () => {
    expect(resumenOrden({ que: 'partida', id: V3, turno: 2, reproducir: true })).toBe(`reproducir la partida ${V3} desde el turno 2`)
    expect(resumenOrden({ que: 'turno', turno: 2, paso: 4 })).toBe('saltar al turno 2, paso 4')
    expect(resumenOrden({ que: 'reproducir' })).toBe('seguir la partida')
    expect(resumenOrden({ que: 'pausar' })).toBe('pausar la partida')
    expect(resumenOrden({ que: 'salir_partida' })).toBe('salir de la partida')
  })
})

describe('mapa · juego: las partidas del disco', () => {
  it('fase 1, motor v2 y motor v3 en un índice; los motores por corrida; la última es la más reciente', () => {
    const l = listarPartidasDisco(mundo)
    expect(l.map(p => [p.numero, p.id, p.origen, p.turnos, p.preguntas])).toEqual([
      [1, 'fase1-partida-01', 'fase-1', 3, 14], [2, 'fase1-partida-02', 'fase-1', 3, 14],
      [3, V2, 'motor-v2', 3, 1], [4, V3_VIEJA, 'motor-v3', 3, 14], [5, V3, 'motor-v3', 3, 14],
    ])
    expect(l[4].titulo).toBe('Motor v3 · mundo completo (14 preguntas, 11 actores) · partida 1 · corrida 3 dic 15:38 (prueba)')
    expect(l[3].titulo).toMatch(/corrida 3 dic 15:26 \(prueba\)$/)
    const t = textoPartidas(l)
    expect(t).toMatch(/^5 partida\(s\), de la más vieja a la más nueva:/)
    expect(t).toContain('· 1 · fase1-partida-01 · «Irán y EE.UU. pactan Ormuz vía Qatar» · fase 1 · 3 turnos · 14 preguntas · 2026-12-02 → 2027-06-30')
    expect(t).toContain(`· 5 · ${V3} · «Motor v3 · mundo completo (14 preguntas, 11 actores) · partida 1 · corrida 3 dic 15:38 (prueba)» · motor v3 · 3 turnos · 14 preguntas · 2026-12-03 → 2027-06-30 ← la más reciente`)
    expect(t.match(/la más reciente/g)).toHaveLength(1)
    expect(textoPartidas([])).toMatch(/^No hay partidas/)
    expect(listarPartidasDisco(path.join(mundo, 'no-existe'))).toEqual([])
  })

  it('resolver: «ultima», «la más reciente», el número, el id o una palabra única del título', () => {
    const l = listarPartidasDisco(mundo)
    expect(resolverPartida('ultima', l)?.id).toBe(V3)
    expect(resolverPartida('la más reciente', l)?.id).toBe(V3)
    expect(resolverPartida('Última partida', l)?.id).toBe(V3)
    expect(resolverPartida('4', l)?.id).toBe(V3_VIEJA)
    expect(resolverPartida('partida 2', l)?.id).toBe('fase1-partida-02')
    expect(resolverPartida(V2, l)?.id).toBe(V2)
    expect(resolverPartida('Ormuz', l)?.id).toBe('fase1-partida-01')
    expect(resolverPartida('Motor v3', l)).toBeNull() // dos corridas: ambiguo
    expect(resolverPartida('Narnia', l)).toBeNull()
  })
})

describe('mapa · juego: la herramienta de punta a punta (MCP de la Cabina)', () => {
  it('listar_partidas contesta desde el disco, sin bus ni app', async () => {
    const t = await import('./tools.js')
    const r = await t.ejecutarCabina('mapa', { accion: 'listar_partidas' })
    expect(r.error).toBeFalsy()
    expect(r.text).toContain(`${V3} · «Motor v3`)
    expect(r.text).toMatch(/← la más reciente/)
    expect(readdirSync(dir).filter(f => f.startsWith('cmd-'))).toHaveLength(0)
  })

  it('cada acción produce su orden en el bus y Levy recibe lo que la app confirmó', async () => {
    const t = await import('./tools.js')
    const app = appSimulada(cmd => ({ ok: true, detalle: `hecho: ${resumenOrden(cmd.orden!)}` }))
    try {
      const casos: [Record<string, unknown>, unknown][] = [
        [{ accion: 'reproducir', partida: 'ultima', turno: 2 }, { que: 'partida', id: V3, turno: 2, reproducir: true }],
        [{ accion: 'reproducir', partida: '1' }, { que: 'partida', id: 'fase1-partida-01', reproducir: true }],
        [{ accion: 'saltar', turno: 2 }, { que: 'turno', turno: 2 }],
        [{ accion: 'saltar', turno: 3, paso: 5 }, { que: 'turno', turno: 3, paso: 5 }],
        [{ accion: 'pausar' }, { que: 'pausar' }],
        [{ accion: 'seguir' }, { que: 'reproducir' }],
        [{ accion: 'salir_partida' }, { que: 'salir_partida' }],
      ]
      for (const [raw, orden] of casos) {
        const antes = app.recibidos.length
        const r = await t.ejecutarCabina('mapa', raw)
        expect(r.error, r.text).toBeFalsy()
        expect(r.text).toMatch(/^Arbrain en el navegador confirmó: hecho: /)
        const nuevos = app.recibidos.slice(antes)
        expect(nuevos).toHaveLength(1)
        expect(nuevos[0]).toMatchObject({ accion: 'mapa', conversacion: 'conv-juego', input: { vista: 'mundo' }, orden })
      }
    } finally { app.parar() }
  })

  it('una partida que no existe o un turno de más no llegan al bus: error para que Levy corrija', async () => {
    const t = await import('./tools.js')
    const r1 = await t.ejecutarCabina('mapa', { accion: 'reproducir', partida: 'Narnia' })
    expect(r1).toMatchObject({ error: true })
    expect(r1.text).toMatch(/No encontré la partida «Narnia».*listar_partidas/)
    const r2 = await t.ejecutarCabina('mapa', { accion: 'reproducir', partida: 'ultima', turno: 9 })
    expect(r2.text).toMatch(/tiene 3 turnos; turno va de 1 a 3/)
    expect(readdirSync(dir).filter(f => f.startsWith('cmd-'))).toHaveLength(0)
  })

  it('una web que sabe mover el mapa pero no el juego no lo recibe, y la respuesta lo dice', () => {
    const ahora = Date.now()
    const vieja = ['conversacion', 'editor', 'mapa', 'mapa-piel']
    sincronizar(web({ sabe: vieja }), ahora, dir)
    const e = emitirMapa({ que: 'partida', id: V3, reproducir: true }, 'conv-juego', ahora + 10, dir)
    expect(e.versionVieja).toBe(true)
    expect(sincronizar(web({ sabe: vieja }), ahora + 20, dir).comandos).toHaveLength(0)
    expect(informeMapa(e.comando, e.objetivos, {}, e.destino, true).text).toMatch(/NO confirmado: .*no sabe reproducir partidas en el mapa.*«reproducir la partida v3-mundo/)
    // Las órdenes del mapa siguen llegando a esa web.
    expect(emitirMapa({ que: 'anio', anio: 1950 }, 'conv-juego', ahora + 30, dir).versionVieja).toBe(false)
  })

  it('marcador abre la vista marcador fijada en el panel (comando fijar), con el acuse de la app', async () => {
    const t = await import('./tools.js')
    const app = appSimulada(cmd => (cmd.accion === 'fijar' ? { ok: true, detalle: '', abiertas: ['Marcador · quién predice mejor el mundo'] } : null))
    try {
      const r = await t.ejecutarCabina('mapa', { accion: 'marcador' })
      expect(r.error).toBeFalsy()
      expect(app.recibidos[0]).toMatchObject({ accion: 'fijar', input: { vista: 'marcador' } })
      expect(r.text).toMatch(/confirmó: dejó abierta «Marcador · quién predice mejor el mundo»/)
      expect(t.parseMostrar({ vista: 'marcador' })).toMatchObject({ vista: 'marcador' })
    } finally { app.parar() }
  })

  it('la herramienta anuncia las acciones del juego en su esquema y en su ayuda; el alumno no tiene la vista marcador', async () => {
    const t = await import('./tools.js') as unknown as { CABINA_TOOLS: { name: string; inputSchema: { properties: Record<string, { enum?: string[] }> } }[]; ejecutarCabina: (n: string, r: unknown) => Promise<{ text: string }> }
    const m = t.CABINA_TOOLS.find(x => x.name === 'mapa')!
    for (const a of ACCIONES_JUEGO) expect(m.inputSchema.properties.accion.enum).toContain(a)
    for (const campo of ['partida', 'turno']) expect(m.inputSchema.properties[campo]).toBeDefined()
    // paso se acepta sin anunciarse (dieta de contexto); la ayuda lo explica.
    expect(ayuda0(await t.ejecutarCabina('ayuda', { tema: 'mapa' }))).toMatch(/· saltar: turno \(desde 1\) y paso opcional/)
    const ayuda = (await t.ejecutarCabina('ayuda', { tema: 'mapa' })).text
    for (const a of ACCIONES_JUEGO) expect(ayuda).toContain(`· ${a}:`)
    expect((await t.ejecutarCabina('ayuda', { tema: 'marcador' })).text).toMatch(/^Vista marcador: .*14 preguntas/)
    const { VISTAS_CLIENTE } = await import('./tools.js')
    expect(VISTAS_CLIENTE as readonly string[]).not.toContain('marcador')
  })
})

describe('mapa · juego: archivo de comando legible', () => {
  it('la orden del juego queda en el comando tal cual (lo que la app lee)', () => {
    const ahora = Date.now()
    sincronizar(web(), ahora, dir)
    const { comando } = emitirMapa({ que: 'turno', turno: 2 }, 'conv-juego', ahora, dir)
    const guardado = JSON.parse(readFileSync(path.join(dir, `cmd-${comando.id}.json`), 'utf8')) as Comando
    expect(guardado).toMatchObject({ accion: 'mapa', orden: { que: 'turno', turno: 2 }, input: { titulo: 'Mundo · saltar al turno 2' } })
  })
})
