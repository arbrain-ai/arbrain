import Database from 'better-sqlite3'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatJournal } from '../chat-runtime/journal.js'
import { Despertadores, dispararVencidos } from '../chat-runtime/despertadores.js'
import { bloquePreguntas, preguntasPendientes, revisarSubagentes, type Observacion, type PuertoAviso } from './aviso-subagentes.js'
import { adoptar, anotar, dialogoAbierto, enviarSeguimiento, leerAnuncio, leerRegistro, mutarRegistro, podarRegistro, rescatar, rescatarHuerfanos, type Lanzamiento, type PuertoSeguimiento, type Subagente } from './cuerpo.js'

const origen = { owner: 'daniel', account: 'default', conversationId: 'planeacion-mensual' }
const T0 = Date.parse('2026-10-05T23:00:00Z')
const sub = (id: number, extra: Partial<Subagente> = {}): Subagente => ({ id, pid: id * 10, nombre: `s${id}`, harness: 'claude', encargo: 'mide el lienzo', cwd: '/tmp/s', creado: new Date(T0).toISOString(), motor: true, entrega: 'entregado', avisarA: origen, ...extra })

const DIALOGO = `╭──────────────────────────────╮
│ ☐ Enfoque                    │
│ ¿Qué técnica uso para el culling? │
│ ❯ 1. Quadtree                │
│      Más rápido con miles     │
│   2. Rejilla fija            │
│   3. Type something.         │
╰──────────────────────────────╯
 Enter to select · Tab/Arrow keys to navigate · Esc to cancel`

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'cabina-reg-')); process.env.ARBRAIN_CONFIG_DIR = dir })
afterEach(() => { delete process.env.ARBRAIN_CONFIG_DIR })

describe('registro de subagentes: la propiedad no se pierde', () => {
  it('20 escrituras en paralelo no pierden ninguna entrada (candado + escritura atómica)', async () => {
    await Promise.all(Array.from({ length: 20 }, (_, i) => mutarRegistro(l => [...l, sub(100000 + i)])))
    expect((await leerRegistro()).map(s => s.id).sort()).toEqual(Array.from({ length: 20 }, (_, i) => 100000 + i))
  })

  it('un archivo a medio escribir NUNCA se lee como vacío: se usa el respaldo y delegar no lo pisa', async () => {
    await mutarRegistro(() => [sub(100091), sub(100092)])
    writeFileSync(join(dir, 'subagentes.json'), '[{"id": 100091, "nom')
    expect((await leerRegistro()).map(s => s.id)).toEqual([100091, 100092])
    await mutarRegistro(l => [...l, sub(100101)])
    expect(JSON.parse(readFileSync(join(dir, 'subagentes.json'), 'utf8')).map((s: Subagente) => s.id)).toEqual([100091, 100092, 100101])
  })

  it('sin archivo ni respaldo legibles, falla en vez de devolver vacío', async () => {
    writeFileSync(join(dir, 'subagentes.json'), '{roto')
    writeFileSync(join(dir, 'subagentes.json.bak'), '{roto')
    await expect(leerRegistro()).rejects.toThrow(/no se puede leer/)
  })

  it('la poda solo quita cerrados viejos, nunca a un subagente abierto', () => {
    const l = [sub(1), ...Array.from({ length: 60 }, (_, i) => sub(10 + i, { cerrado: 'x' })), sub(2)]
    const p = podarRegistro(l)
    expect(p.filter(s => !s.cerrado).map(s => s.id)).toEqual([1, 2])
    expect(p.filter(s => s.cerrado)).toHaveLength(50)
  })

  it('anotar no pisa lo que otro proceso escribió entre medias', async () => {
    await mutarRegistro(() => [sub(7)])
    await Promise.all([anotar(7, 70, { tokens: 5 }), mutarRegistro(l => [...l, sub(8)])])
    const l = await leerRegistro()
    expect(l.find(s => s.id === 7)?.tokens).toBe(5)
    expect(l.map(s => s.id)).toContain(8)
  })
})

describe('rescate de huérfanos desde el diario de turnos', () => {
  const resultado = 'Subagente «Lienzo: que no se trabe (rendimiento)» lanzado en el motor de Arbrain: agenteId 100091 (claude · claude-opus-5-5, permisos bypassPermissions, /Users/alumno/Developer/wt-lienzo-rendimiento). El encargo ya le llegó.'
  const snapshot = JSON.stringify({ items: [{ type: 'tool', name: 'mcp__cabina__delegar', input: JSON.stringify({ nombre: 'Lienzo: que no se trabe (rendimiento)', harness: 'claude', encargo: 'Mide y arregla el lienzo', cwd: '/Users/alumno/Developer/wt-lienzo-rendimiento' }), result: resultado }] })

  it('lee nombre, harness, modelo, carpeta y encargo del anuncio de delegar', () => {
    expect(leerAnuncio(100091, snapshot)).toEqual({ nombre: 'Lienzo: que no se trabe (rendimiento)', harness: 'claude', modelo: 'claude-opus-5-5', cwd: '/Users/alumno/Developer/wt-lienzo-rendimiento', encargo: 'Mide y arregla el lienzo' })
    expect(leerAnuncio(100009, snapshot)).toBeNull()
  })

  const lanz: Lanzamiento = { origen, nombre: 'Lienzo', harness: 'claude', modelo: 'claude-opus-5-5', cwd: '/Users/alumno/Developer/wt-lienzo-rendimiento', encargo: 'Mide', anunciadoMs: T0 - 1000 }
  it('solo adopta terminales propias del motor que el diario anunció, en su misma carpeta', () => {
    const buscar = (id: number) => id === 100091 ? lanz : null
    const terms = [
      { id: 100091, pid: 19306, origin: 'motor', born_ms: T0, cwd: '/Users/alumno/Developer/wt-lienzo-rendimiento' },
      { id: 100092, pid: 1, origin: 'motor', born_ms: T0 },
      { id: 42, pid: 2, origin: 'sfterm-ptyd', born_ms: T0 },
    ]
    const r = rescatar([], terms, buscar, T0)
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ id: 100091, pid: 19306, nombre: 'Lienzo', avisarA: origen, origen: origen.conversationId, motor: true, entrega: 'entregado', avisadoHasta: T0 })
    expect(rescatar([], [{ ...terms[0], cwd: '/Users/alumno/Developer/otra' }], buscar, T0)).toEqual([])
    // ya está en el registro con su pid: no se duplica
    expect(rescatar([sub(100091, { pid: 19306 })], terms, buscar, T0)).toEqual([])
  })

  it('en disco: tras el rescate, retomar y cerrar lo reconocen como de Levy (y no se busca dos veces)', async () => {
    await mutarRegistro(() => [sub(100101)])
    let busquedas = 0
    const buscar = (id: number) => { busquedas++; return id === 100091 ? lanz : null }
    const vistos = new Set<string>()
    const terms = [{ id: 100091, pid: 19306, origin: 'motor', born_ms: T0, cwd: lanz.cwd }]
    expect(await rescatarHuerfanos(terms, vistos, buscar)).toHaveLength(1)
    expect(await rescatarHuerfanos(terms, vistos, buscar)).toHaveLength(0)
    expect(busquedas).toBe(1)
    expect((await leerRegistro()).map(s => s.id)).toEqual([100101, 100091])
  })
})

describe('diálogos del subagente', () => {
  it('reconoce AskUserQuestion y permisos, no la caja normal', () => {
    expect(dialogoAbierto(DIALOGO)).toEqual({ pregunta: '¿Qué técnica uso para el culling?', opciones: ['Quadtree', 'Rejilla fija', 'Type something.'] })
    expect(dialogoAbierto(' Do you want to proceed?\n ❯ 1. Yes\n   2. Yes, and don\'t ask again\n   3. No (esc)')?.pregunta).toBe('Do you want to proceed?')
    expect(dialogoAbierto('⏺ Listo. ¿Arranco con la fase 2?\n────\n❯ \n────\n  ⏵⏵ bypass permissions on')).toBeNull()
  })

  const puerto = (pantallas: string[]) => {
    const escrito: string[] = []
    let i = 0
    const p: PuertoSeguimiento = {
      estado: async () => ({ enCaja: !dialogoAbierto(pantallas[Math.min(i, pantallas.length - 1)]), trabajando: false }),
      pantalla: async () => pantallas[Math.min(i, pantallas.length - 1)],
      escribir: async d => { escrito.push(d); if (d === '\r' || d === '\x1b') i++ },
      consta: async t => escrito.some(e => e.includes(t)),
      dialogo: async () => dialogoAbierto(pantallas[Math.min(i, pantallas.length - 1)]),
    }
    return { p, escrito }
  }

  it('retomar con un número elige esa opción (flechas + Enter) y confirma que el diálogo se fue', async () => {
    const { p, escrito } = puerto([DIALOGO, '⏺ Uso Rejilla fija.\n❯ \n? for shortcuts'])
    const r = await enviarSeguimiento('2', p, { pausaMs: 5, confirmaMs: 200 })
    expect(r).toEqual({ encolado: false, confirmado: true, eligio: 2 })
    expect(escrito).toEqual(['\x1b[B', '\r'])
  })

  it('retomar con texto libre cierra el diálogo con Esc y lo manda como mensaje', async () => {
    const { p, escrito } = puerto([DIALOGO, '❯ \n? for shortcuts'])
    const r = await enviarSeguimiento('Usa la rejilla, es más simple', p, { pausaMs: 5, confirmaMs: 200 })
    expect(escrito[0]).toBe('\x1b')
    expect(escrito.some(e => e.includes('Usa la rejilla'))).toBe(true)
    expect(r.confirmado).toBe(true)
  })
})

describe('ruta de preguntas: siempre a Levy, nunca sola a la persona', () => {
  const MIN = 60_000
  const dialogo: Observacion = { vivo: true, trabajando: true, ultimaActividad: T0, ultimaRespuesta: null, pregunta: null, dialogo: { pregunta: '¿Qué técnica uso?', opciones: ['Quadtree', 'Rejilla'] } }
  const caja = (pregunta: string, ultimaActividad = T0): Observacion => ({ vivo: true, trabajando: false, ultimaActividad, ultimaRespuesta: `Medí 18 fps. ${pregunta}`, pregunta })
  const trabaja: Observacion = { vivo: true, trabajando: true, ultimaActividad: null, ultimaRespuesta: null, pregunta: null }
  const sinPantalla = (id: number, extra: Partial<Subagente> = {}) => sub(id, { motor: undefined, modo: 'sin-pantalla', turno: 1, ...extra })

  let registro: Subagente[], obs: Observacion, avisos: { a: string; texto: string }[], conversaciones: Set<string>
  let red: ReturnType<typeof vi.fn>
  beforeEach(() => {
    obs = dialogo; avisos = []; conversaciones = new Set([origen.conversationId])
    red = vi.fn(async () => { throw new Error('sin red en las pruebas') })
    vi.stubGlobal('fetch', red)
  })
  // Pase lo que pase, el vigía no toca la campana ni el teléfono de nadie.
  afterEach(() => { expect(red).not.toHaveBeenCalled(); vi.unstubAllGlobals() })
  const puerto = (extra: Partial<PuertoAviso> = {}): PuertoAviso => ({
    // cada pasada lee el registro del disco: lo que no se guardó, no existe
    registro: async () => JSON.parse(JSON.stringify(registro)), observar: async () => obs,
    anotar: async (s, c) => { registro = JSON.parse(JSON.stringify(registro.map(x => x.id === s.id ? { ...x, ...c } : x))) },
    avisar: (o, texto) => { avisos.push({ a: o.conversationId, texto }) }, origenExiste: o => conversaciones.has(o.conversationId), ...extra,
  })
  const pasada = (en = T0, extra?: Partial<PuertoAviso>) => revisarSubagentes(puerto(extra), en)

  it('origen válido: un diálogo despierta a su conversación con la pregunta textual y cómo contestarla', async () => {
    registro = [sub(1)]
    expect(await pasada()).toBe(1)
    expect(avisos[0].a).toBe('planeacion-mensual')
    expect(avisos[0].texto).toMatch(/DETENIDO EN UN DIÁLOGO[\s\S]*¿Qué técnica uso\? · Opciones: 1\. Quadtree · 2\. Rejilla[\s\S]*retomar \{agenteId:1, texto:"<número/)
    expect(registro[0].pregunta).toMatchObject({ tipo: 'dialogo', desde: T0, avisada: T0 })
  })

  it('sin contestar sigue abierta y es de Levy: ni el tiempo ni un reinicio la suben ni la repiten', async () => {
    registro = [sub(1), sinPantalla(2)]
    obs = caja('¿Sigo?')
    expect(await pasada(T0 + MIN)).toBe(2)
    for (const s of registro) expect(s.pregunta).toMatchObject({ texto: '¿Sigo?', avisada: T0 + MIN })
    for (const en of [T0 + 5 * MIN, T0 + 11 * MIN, T0 + 26 * 60 * MIN]) expect(await pasada(en)).toBe(0)
    for (const s of registro) { expect(s.pregunta?.desde).toBe(T0 + MIN); expect(s).not.toHaveProperty('escalado') }
    for (const { texto } of avisos) { expect(texto).toMatch(/pregunta para ti \(no para /); expect(texto).not.toMatch(/sube a|Espera tu decisión/) }
  })

  it('un permiso, sea diálogo o pregunta, viaja con su límite: Levy no lo da por la persona', async () => {
    registro = [sub(1), sub(2)]
    const observar: PuertoAviso['observar'] = async s => s.id === 1 ? { ...dialogo, dialogo: { pregunta: 'Do you want to proceed with rm -r build?', opciones: ['Yes', "Yes, and don't ask again", 'No'] } } : caja('¿Autorizas que suelte el candado?')
    expect(await pasada(T0 + MIN, { observar })).toBe(2)
    for (const { texto } of avisos) expect(texto).toMatch(/Si la decisión es de .+, pregúntasela aquí[\s\S]*Un permiso que .+ no ha dado no lo des tú/)
  })

  it('en silencio calla su cierre, no lo que lo detiene: la pregunta llega una vez y lo demás sigue callado', async () => {
    registro = [sinPantalla(1, { avisarA: { ...origen, sinAviso: true } })]
    obs = caja('¿Uso la ruta corta?')
    expect(await pasada()).toBe(1)
    expect(avisos[0].texto).toMatch(/QUIETO CON UNA PREGUNTA PARA TI[\s\S]*«¿Uso la ruta corta\?»[\s\S]*Lo lanzaste sin aviso/)
    expect(await pasada(T0 + MIN)).toBe(0)
    // Levy contestó y terminó: sin pregunta, sin aviso
    obs = trabaja
    expect(await pasada(T0 + 2 * MIN)).toBe(0)
    expect(registro[0]).not.toHaveProperty('pregunta')
    obs = { ...caja(''), pregunta: null, ultimaActividad: T0 + 3 * MIN }
    expect(await pasada(T0 + 4 * MIN)).toBe(0)
    expect(avisos).toHaveLength(1)
  })

  describe('huérfano', () => {
    it('sin conversación que lo atienda queda a la vista con su motivo, sin avisar a nadie ni atribuírsela a la persona', async () => {
      registro = [sinPantalla(1, { avisarA: undefined }), sinPantalla(2, { avisarA: { ...origen, conversationId: 'borrada' } })]
      obs = caja('¿Publico el borrador?')
      expect(await pasada()).toBe(0)
      expect(await pasada(T0 + 60 * MIN)).toBe(0)
      expect(avisos).toEqual([])
      expect(registro.map(s => [s.pregunta?.texto, s.pregunta?.avisada, s.sinCoordinador])).toEqual([
        ['¿Publico el borrador?', null, 'No se sabe qué conversación de Levy lo lanzó'],
        ['¿Publico el borrador?', null, 'La conversación de Levy que lo lanzó ya no existe'],
      ])
      for (const s of registro) expect(s).not.toHaveProperty('escalado')
    })

    it('si se sabe de dónde salió, la recibe quien conduce hoy esa conversación, una vez y sin repetir lo ya terminado', async () => {
      const db = new Database(':memory:'), journal = new ChatJournal(db, () => T0)
      const turno = (turnId: string, account: string) => journal.accept({ owner: 'daniel', account, conversationId: 'sala-1', turnId }, { message: turnId, source: 'desktop', overrides: { model: null, effort: null, fast: false, ultracode: false } })
      turno('viejo', 'default'); turno('nuevo', 'yt'); journal.claim({ owner: 'daniel', account: 'yt', conversationId: 'sala-1', turnId: 'nuevo' }, 'w'); journal.bindNative({ owner: 'daniel', account: 'yt', conversationId: 'sala-1', turnId: 'nuevo' }, 'hilo-1', 'n-1')
      expect(journal.conduce('sdk:sala-1')).toEqual({ owner: 'daniel', account: 'yt', conversationId: 'sala-1', hilo: 'hilo-1' })
      expect(journal.conduce('otra')).toBeNull()
      registro = [sinPantalla(1, { avisarA: undefined, origen: null })]
      obs = caja('¿Sigo?')
      expect(await pasada()).toBe(0)
      registro[0].origen = 'sala-1'; conversaciones.add('sala-1')
      const recuperar: PuertoAviso['recuperar'] = s => { const c = s.origen ? journal.conduce(s.origen) : null; return c && { owner: c.owner, account: c.account, conversationId: c.conversationId } }
      expect(await pasada(T0 + MIN, { recuperar })).toBe(1)
      expect(avisos).toEqual([{ a: 'sala-1', texto: expect.stringMatching(/QUIETO CON UNA PREGUNTA PARA TI[\s\S]*¿Sigo\?/) }])
      expect(registro[0]).toMatchObject({ avisarA: { owner: 'daniel', account: 'yt', conversationId: 'sala-1' }, avisadoHasta: T0, pregunta: { desde: T0, avisada: T0 + MIN } })
      expect(registro[0]).not.toHaveProperty('sinCoordinador')
      expect(await pasada(T0 + 2 * MIN, { recuperar })).toBe(0)
      db.close()
    })

    it('quien lo retoma se queda con él; el que ya tiene conversación no cambia de manos', () => {
      const quien = { owner: 'daniel', account: 'yt', conversationId: 'sala-2', hiloCodex: 'h' }
      expect(adoptar(sub(1, { avisarA: undefined, sinCoordinador: 'x' }), quien)).toEqual({ avisarA: quien, origen: 'sala-2', sinCoordinador: undefined })
      expect(adoptar(sub(1, { sinCoordinador: 'La conversación…' }), quien)).toMatchObject({ avisarA: quien })
      expect(adoptar(sub(1), quien)).toEqual({})
      expect(adoptar(sub(1, { avisarA: { ...origen, sinAviso: true } }), quien)).toEqual({})
      expect(adoptar(sub(1, { avisarA: undefined }))).toEqual({}) // la persona, desde el Taller
    })
  })

  it('un rescatado no repite su «terminó» viejo, pero su pregunta abierta sí llega a Levy (una vez)', async () => {
    registro = [sub(100091, { avisadoHasta: T0 })]
    obs = caja('¿Sigo con el culling?', T0 - MIN)
    expect(await pasada(T0 + MIN)).toBe(1)
    expect(avisos[0].texto).toMatch(/QUIETO CON UNA PREGUNTA PARA TI[\s\S]*«¿Sigo con el culling\?»/)
    expect(await pasada(T0 + 2 * MIN)).toBe(0)
  })

  it('una pregunta que ningún cierre va a llevar se avisa sola: el encargo nunca se confirmó, pero él pregunta', async () => {
    registro = [sub(1, { entrega: 'falló' })]
    obs = caja('¿Qué carpeta es?')
    expect(await pasada(T0 + MIN)).toBe(1)
    expect(await pasada(T0 + 2 * MIN)).toBe(0)
    expect(avisos[0].texto).toContain('¿Qué carpeta es?')
  })

  it('si el servidor muere entre avisar y anotar, la dice otra vez antes que perderla', async () => {
    registro = [sinPantalla(1, { avisarA: { ...origen, sinAviso: true } })]
    obs = caja('¿Sigo?')
    await pasada(T0, { anotar: async () => { throw new Error('murió') }, alFallar: () => {} })
    expect(registro[0]).not.toHaveProperty('pregunta')
    expect(await pasada(T0 + MIN)).toBe(1)
    expect(await pasada(T0 + 2 * MIN)).toBe(0)
  })

  it.each<[string, Partial<Subagente>, Partial<Observacion>]>([
    ['Levy contestó y sigue', {}, {}],
    ['Levy la contestó y lo detuvo', {}, { trabajando: false, detenido: true }],
    ['venía sin conversación', { avisarA: undefined, sinCoordinador: 'No se sabe qué conversación de Levy lo lanzó' }, {}],
    ['la versión anterior la había subido', { escalado: 'ayer', escaladoPor: 'Levy no la atendió en 10 min' }, {}],
  ])('resuelta: %s, y no queda nada pendiente', async (_caso, extra, cambio) => {
    registro = [sinPantalla(1, { pregunta: { tipo: 'pregunta', texto: '¿Sigo?', firma: 'pregunta:¿Sigo?', desde: T0, avisada: T0 }, ...extra })]
    obs = { ...trabaja, ...cambio }
    expect(await pasada(T0 + MIN)).toBe(0)
    for (const k of ['pregunta', 'sinCoordinador', 'escalado', 'escaladoPor']) expect(registro[0]).not.toHaveProperty(k)
  })

  it('lo que Levy detuvo no lo despierta aunque haya quedado en una pregunta', async () => {
    registro = [sinPantalla(1)]
    obs = { ...caja('¿Sigo?'), detenido: true }
    expect(await pasada(T0 + MIN)).toBe(0)
    expect(avisos).toEqual([])
  })

  it.each([['Levy no la atendió en 10 min', 0], ['No se sabe qué conversación de Levy lo lanzó', 1], ['Se lanzó sin aviso a su conversación', 1]])
  ('una abierta que la versión anterior subió («%s») vuelve a ser de Levy sin repetírsela', async (escaladoPor, veces) => {
    registro = [sinPantalla(1, { avisadoHasta: T0, pregunta: { tipo: 'pregunta', texto: '¿Sigo?', firma: 'pregunta:¿Sigo?', desde: T0 }, escalado: 'ayer', escaladoPor })]
    obs = caja('¿Sigo?')
    expect(await pasada(T0 + 60 * MIN)).toBe(veces)
    expect(await pasada(T0 + 61 * MIN)).toBe(0)
    expect(registro[0]).not.toHaveProperty('escalado')
    expect(registro[0].pregunta).toMatchObject({ desde: T0, avisada: expect.any(Number) })
  })

  it('de punta a punta: la pregunta llega como turno a «Planeación mensual» y ahí se queda', async () => {
    const db = new Database(':memory:')
    let ahora = T0
    const clock = () => ahora
    const journal = new ChatJournal(db, clock), despertadores = new Despertadores(db, clock)
    journal.accept({ ...origen, turnId: 'previo' }, { message: 'lanza el lienzo', source: 'desktop', overrides: { model: 'claude-opus-5-5', effort: null, fast: false, ultracode: false } })
    registro = [sub(100091)]
    const p = { avisar: (o: typeof origen, texto: string) => { despertadores.avisar(o, texto) }, origenExiste: (o: typeof origen) => !!journal.latest(o.owner, o.account, o.conversationId) }
    expect(await pasada(ahora, p)).toBe(1)
    ahora += 1
    expect(dispararVencidos(despertadores, journal, { info: () => {}, warn: () => {} })).toBe(1)
    const turno = journal.latest(origen.owner, origen.account, origen.conversationId)!
    expect((turno.input as { message: string }).message).toMatch(/^\[Aviso del motor s-[0-9a-f]{8} · un subagente que lanzaste desde esta conversación te pregunta algo\][\s\S]*¿Qué técnica uso\?/)
    for (const en of [5, 10, 600]) expect(await pasada(T0 + en * MIN, p)).toBe(0)
    expect(registro[0].pregunta).toMatchObject({ texto: expect.stringContaining('¿Qué técnica uso?') })
    db.close()
  })

  describe('recordatorio en el turno siguiente', () => {
    const abierta = (id: number, extra: Partial<Subagente> = {}) => sinPantalla(id, { pregunta: { tipo: 'pregunta', texto: `¿Sigo con ${id}?`, firma: `f${id}`, desde: T0, avisada: T0 }, ...extra })
    const ids = (l: Subagente[]) => l.map(s => s.id)
    it('solo lo que Levy no contestó en minutos, solo en su conversación y para su dueño', () => {
      const l = [abierta(1), abierta(2, { avisarA: { ...origen, conversationId: 'otra' } }), abierta(3, { avisarA: { ...origen, owner: 'otra-persona' } }), abierta(4, { cerrado: 'ya' }), sinPantalla(5), abierta(6, { avisarA: { ...origen, conversationId: 'sdk:planeacion-mensual' } })]
      expect(ids(preguntasPendientes(l, origen, T0 + 9 * MIN))).toEqual([])
      expect(ids(preguntasPendientes(l, origen, T0 + 10 * MIN))).toEqual([1, 6])
      expect(ids(preguntasPendientes(l, origen, T0 + 10 * MIN, true))).toEqual([1, 6])
    })
    it('las que nadie coordina las recibe quien estrena conversación, no las que ya están en curso', () => {
      const l = [abierta(1, { avisarA: undefined, sinCoordinador: 'No se sabe…' })]
      expect(ids(preguntasPendientes(l, { owner: 'daniel', conversationId: 'nueva' }, T0, true))).toEqual([1])
      expect(ids(preguntasPendientes(l, { owner: 'daniel', conversationId: 'vieja' }, T0 + 60 * MIN))).toEqual([])
    })
    it('dice cuál, desde cuándo y cómo se cierra; sin nada pendiente no dice nada', () => {
      expect(bloquePreguntas([], T0)).toBeNull()
      const t = bloquePreguntas([abierta(1), abierta(2, { sinCoordinador: 'x' })], T0 + 3 * 60 * MIN)!
      expect(t).toMatch(/«s1» \(agenteId 1\), hace 3 h: «¿Sigo con 1\?»/)
      expect(t).toMatch(/«s2» \(agenteId 2\), hace 3 h, sin conversación que lo atienda/)
      expect(t).toMatch(/contéstalas con retomar[\s\S]*Un permiso que no ha dado no lo des tú/)
      expect(bloquePreguntas(Array.from({ length: 11 }, (_, i) => abierta(i + 1)), T0)).toMatch(/Y 3 más en el Taller/)
    })
  })
})
