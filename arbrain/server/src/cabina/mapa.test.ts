/**
 * Herramienta `mapa` de la Cabina (2 dic 2026, obra modelo-del-mundo, CONTRATO §3): parseo y validación de cada acción, el
 * comando `mapa` del bus (solo a una web que lo sabe), la respuesta honesta (confirmado y NO confirmado), modo directo y la
 * edición del alumno. La app simulada late como la real (sincronizar) y acusa como bus.ts › atenderMapa.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACCIONES_MAPA, CAPAS_MAPA, PIELES_MAPA, anioDeTexto, parseMapa, resumenOrden } from './mapa.js'
import { emitirMapa, informeMapa, sincronizar, VIDA_MAPA_MS, type Comando, type Sincronizacion } from './panel-bus.js'

const ENV = ['ARBRAIN_PANEL_DIR', 'ARBRAIN_PANEL_AJUSTES', 'ARBRAIN_CABINA_SCOPE', 'ARBRAIN_MAPA_ESPERA_MS', 'ARBRAIN_MODO_DIRECTO', 'ARBRAIN_EDICION'] as const
let previo: Record<string, string | undefined>
let dir = ''
beforeEach(() => {
  previo = Object.fromEntries(ENV.map(k => [k, process.env[k]]))
  dir = mkdtempSync(path.join(tmpdir(), 'mapa-'))
  process.env.ARBRAIN_PANEL_DIR = dir
  process.env.ARBRAIN_PANEL_AJUSTES = path.join(dir, 'panel-ajustes.json')
  process.env.ARBRAIN_MODO_DIRECTO = path.join(dir, 'modo-directo.json')
  process.env.ARBRAIN_CABINA_SCOPE = JSON.stringify({ owner: 'dueno', account: 'default', conversationId: 'conv-mapa' })
  process.env.ARBRAIN_MAPA_ESPERA_MS = '1500'
  process.env.ARBRAIN_EDICION = 'original'
})
afterEach(() => {
  for (const k of ENV) { if (previo[k] === undefined) delete process.env[k]; else process.env[k] = previo[k] }
  rmSync(dir, { recursive: true, force: true })
  vi.resetModules()
})

/** Una web de hoy con la conversación abierta; `sabe` decide si conoce el comando `mapa`. */
const web = (extra: Partial<Sincronizacion> = {}): Sincronizacion => ({ clientId: 'w-mapa', etiqueta: 'Arbrain en el navegador', dispositivo: 'mac', conversacion: 'conv-mapa', escribio: { 'conv-mapa': new Date().toISOString() }, pestanas: [], sabe: ['conversacion', 'editor', 'mapa'], ...extra })

/** La app simulada: late cada 20 ms; a cada comando `mapa` le responde lo que diga `responder` (como atenderMapa). */
function appSimulada(responder: (cmd: Comando) => { ok: boolean; detalle: string; abiertas?: string[]; donde?: string } | null, extra: Partial<Sincronizacion> = {}) {
  const acuses: NonNullable<Sincronizacion['acuses']> = []
  const recibidos: Comando[] = []
  const latir = () => {
    const r = sincronizar(web({ ...extra, acuses: acuses.splice(0) }))
    for (const cmd of r.comandos) {
      recibidos.push(cmd)
      const res = responder(cmd)
      if (res) acuses.push({ comando: cmd.id, ok: res.ok, detalle: res.detalle, cerradas: [], abiertas: res.abiertas ?? [], pestanas: [], ...(res.donde ? { donde: res.donde } : {}) })
    }
  }
  latir() // ya conectada cuando Levy llama, como la app abierta
  const t = setInterval(latir, 20)
  return { recibidos, parar: () => clearInterval(t) }
}

describe('mapa: parseo y validación de cada acción', () => {
  it('las siete acciones del contrato, con sus campos', () => {
    expect([...ACCIONES_MAPA]).toEqual(['volar', 'anio', 'iluminar', 'capas', 'modo', 'piel', 'leer'])
    expect(parseMapa({ accion: 'leer' })).toEqual({ que: 'leer' })
    expect(parseMapa({ accion: 'volar', lugar: '  Península de Corea ', zoom: 5 })).toEqual({ que: 'volar', lugar: 'Península de Corea', zoom: 5 })
    expect(parseMapa({ accion: 'volar', lon: 127.5, lat: 38, duracionMs: 99_999 })).toEqual({ que: 'volar', lon: 127.5, lat: 38, duracionMs: 7500 })
    expect(parseMapa({ accion: 'anio', anio: 1950 })).toEqual({ que: 'anio', anio: 1950 })
    expect(parseMapa({ accion: 'anio', anio: '1950' })).toEqual({ que: 'anio', anio: 1950 })
    expect(parseMapa({ accion: 'iluminar', lugares: ['Corea del Norte', 'KOR'], nota: 'el paralelo 38' })).toEqual({ que: 'iluminar', lugares: ['Corea del Norte', 'KOR'], nota: 'el paralelo 38' })
    expect(parseMapa({ accion: 'iluminar', lugar: 'Taiwán' })).toEqual({ que: 'iluminar', lugares: ['Taiwán'] })
    expect(parseMapa({ accion: 'iluminar', limpiar: true, lugares: ['Japón'] })).toEqual({ que: 'iluminar', lugares: [], limpiar: true })
    expect(parseMapa({ accion: 'iluminar', lugares: [] })).toEqual({ que: 'iluminar', lugares: [], limpiar: true })
    expect(parseMapa({ accion: 'capas', prender: ['ríos', 'Nombres'], apagar: 'ciudades' })).toEqual({ que: 'capas', prender: ['rios', 'etiquetas'], apagar: ['ciudades'] })
    expect(parseMapa({ accion: 'modo', modo: '2D' })).toEqual({ que: 'modo', modo: '2d' })
  })

  it('rechaza con un texto que dice cómo corregirlo', () => {
    expect(() => parseMapa({})).toThrow(/accion es obligatoria: volar \| anio/)
    expect(() => parseMapa({ accion: 'zoom' })).toThrow(/accion es obligatoria/)
    expect(() => parseMapa({ accion: 'volar' })).toThrow(/lugar .* o lon y lat/)
    expect(() => parseMapa({ accion: 'volar', lon: 10 })).toThrow(/lon y lat juntas/)
    expect(() => parseMapa({ accion: 'volar', lon: 200, lat: 10 })).toThrow(/lon va de -180 a 180/)
    expect(() => parseMapa({ accion: 'volar', lon: 10, lat: -95 })).toThrow(/lat va de -90 a 90/)
    expect(() => parseMapa({ accion: 'volar', lugar: 'Seúl', zoom: 40 })).toThrow(/zoom va de 0/)
    expect(() => parseMapa({ accion: 'anio' })).toThrow(/anio necesita un año/)
    expect(() => parseMapa({ accion: 'anio', anio: 'hace mucho' })).toThrow(/anio necesita un año/)
    expect(() => parseMapa({ accion: 'iluminar' })).toThrow(/iluminar necesita lugares/)
    expect(() => parseMapa({ accion: 'iluminar', lugares: 7 })).toThrow(/lista de países o un texto con comas/)
    // Dieta (3 dic): las listas también viajan como texto con comas.
    expect(parseMapa({ accion: 'iluminar', lugares: 'Corea del Norte, Corea del Sur' })).toEqual({ que: 'iluminar', lugares: ['Corea del Norte', 'Corea del Sur'] })
    expect(parseMapa({ accion: 'capas', prender: 'ríos, nombres', apagar: 'ciudades' })).toEqual({ que: 'capas', prender: ['rios', 'etiquetas'], apagar: ['ciudades'] })
    expect(() => parseMapa({ accion: 'capas' })).toThrow(/capas necesita prender o apagar/)
    expect(() => parseMapa({ accion: 'capas', prender: ['volcanes'] })).toThrow(new RegExp(`«volcanes» no es una capa. Son: ${CAPAS_MAPA.join(', ')}`))
    expect(() => parseMapa({ accion: 'capas', prender: ['rios'], apagar: ['ríos'] })).toThrow(/a la vez/)
    expect(() => parseMapa({ accion: 'modo', modo: '4d' })).toThrow(/2d .* o 3d/)
  })

  it('el resumen de la orden se lee en una línea', () => {
    expect(resumenOrden({ que: 'volar', lugar: 'Corea', zoom: 5 })).toBe('volar a Corea (zoom 5)')
    expect(resumenOrden({ que: 'iluminar', lugares: [], limpiar: true })).toBe('apagar la luz')
    expect(resumenOrden({ que: 'capas', prender: ['rios'], apagar: ['ciudades'] })).toBe('prender rios y apagar ciudades')
  })
})

describe('mapa: la piel del planeta (2 dic 2026, noche)', () => {
  it('acepta las tres pieles por su nombre o como se dicen («satélite», «foto», «atlas», «oscuro»)', () => {
    expect(PIELES_MAPA).toEqual(['noche', 'satelite', 'papel'])
    for (const [dicho, piel] of [['noche', 'noche'], ['Oscuro', 'noche'], ['satélite', 'satelite'], ['SATELITE', 'satelite'], ['foto', 'satelite'], ['papel', 'papel'], ['atlas', 'papel'], ['Grabado', 'papel']] as const)
      expect(parseMapa({ accion: 'piel', piel: dicho })).toEqual({ que: 'piel', piel })
    expect(() => parseMapa({ accion: 'piel' })).toThrow(/piel debe ser noche, satelite, papel/)
    expect(() => parseMapa({ accion: 'piel', piel: 'neón' })).toThrow(/piel debe ser/)
    expect(resumenOrden({ que: 'piel', piel: 'papel' })).toBe('piel papel')
  })

  it('solo la recibe una web que declara mapa-piel; a una que solo sabe «mapa» no se le manda y la respuesta lo dice', () => {
    const ahora = Date.now()
    sincronizar(web(), ahora, dir)
    const viejo = emitirMapa({ que: 'piel', piel: 'satelite' }, 'conv-mapa', ahora + 10, dir)
    expect(viejo.versionVieja).toBe(true)
    expect(sincronizar(web(), ahora + 20, dir).comandos).toHaveLength(0)
    expect(informeMapa(viejo.comando, viejo.objetivos, {}, viejo.destino, true).text).toMatch(/NO confirmado: .*no sabe cambiar la piel del mapa.*«piel satelite»/)
    // Las demás órdenes siguen llegando a esa web.
    expect(emitirMapa({ que: 'anio', anio: 1914 }, 'conv-mapa', ahora + 30, dir).versionVieja).toBe(false)

    const sabe = ['conversacion', 'editor', 'mapa', 'mapa-piel']
    sincronizar(web({ sabe }), ahora + 40, dir)
    const nuevo = emitirMapa({ que: 'piel', piel: 'papel' }, 'conv-mapa', ahora + 50, dir)
    expect(nuevo.versionVieja).toBe(false)
    expect(sincronizar(web({ sabe }), ahora + 60, dir).comandos.map(c => [c.accion, c.orden])).toContainEqual(['mapa', { que: 'piel', piel: 'papel' }])
  })

  it('la herramienta anuncia la piel en su esquema y su ayuda', async () => {
    const { CABINA_TOOLS } = await import('./tools.js') as unknown as { CABINA_TOOLS: { name: string; inputSchema: { properties: Record<string, { enum?: string[] }> } }[] }
    const t = CABINA_TOOLS.find(x => x.name === 'mapa')!
    expect(t.inputSchema.properties.accion.enum).toContain('piel')
    expect(t.inputSchema.properties.piel).toBeDefined()
    const { textoMapaLargo } = await import('./mapa.js')
    expect(textoMapaLargo('Daniel')).toMatch(/· piel: .*satelite .*papel/)
  })
})

describe('mapa: el comando del bus y la respuesta honesta', () => {
  it('solo lo recibe una web que declara sabe: [\'mapa\']; una anterior no, y la respuesta lo dice', () => {
    const ahora = Date.now()
    sincronizar(web({ sabe: ['conversacion', 'editor'] }), ahora, dir)
    const viejo = emitirMapa({ que: 'anio', anio: 1950 }, 'conv-mapa', ahora + 10, dir)
    expect(viejo.versionVieja).toBe(true)
    expect(viejo.objetivos).toHaveLength(0)
    expect(sincronizar(web({ sabe: ['conversacion', 'editor'] }), ahora + 20, dir).comandos).toHaveLength(0)
    const r = informeMapa(viejo.comando, viejo.objetivos, {}, viejo.destino, viejo.versionVieja)
    expect(r.confirmado).toBe(false)
    expect(r.text).toMatch(/NO confirmado: .*versión que todavía no sabe mover el mapa.*«año 1950»/)

    sincronizar(web(), ahora + 30, dir)
    const nuevo = emitirMapa({ que: 'volar', lugar: 'Corea' }, 'conv-mapa', ahora + 40, dir)
    expect(nuevo.versionVieja).toBe(false)
    expect(nuevo.comando).toMatchObject({ accion: 'mapa', orden: { que: 'volar', lugar: 'Corea' }, input: { vista: 'mundo' }, para: 'mac' })
    const llegan = sincronizar(web(), ahora + 50, dir).comandos
    expect(llegan.map(c => [c.accion, c.orden?.que])).toEqual([['mapa', 'volar']])
  })

  it('una orden del mapa caduca a los 2 min: no vuela tarde a media otra explicación', () => {
    const ahora = Date.now()
    sincronizar(web(), ahora, dir)
    const { comando } = emitirMapa({ que: 'modo', modo: '2d' }, 'conv-mapa', ahora, dir)
    expect(Date.parse(comando.expira) - Date.parse(comando.creado)).toBe(VIDA_MAPA_MS)
    expect(sincronizar(web(), ahora + VIDA_MAPA_MS + 1000, dir).comandos.map(c => c.id)).not.toContain(comando.id)
  })

  it('sin app en la conversación, dormida o callada: NO confirmado y nunca «se movió»', () => {
    const ahora = Date.now()
    const nadie = emitirMapa({ que: 'leer' }, 'conv-mapa', ahora, dir)
    const r1 = informeMapa(nadie.comando, nadie.objetivos, {}, nadie.destino)
    expect(r1).toMatchObject({ confirmado: false })
    expect(r1.text).toMatch(/NO confirmado: ninguna app de Arbrain tiene abierta ni escribió en esta conversación/)
    sincronizar(web(), ahora - 60_000, dir)
    const dormida = emitirMapa({ que: 'leer' }, 'conv-mapa', ahora, dir)
    const r2 = informeMapa(dormida.comando, dormida.objetivos, {}, dormida.destino)
    expect(r2.text).toMatch(/NO confirmado: la app de esta conversación .* no ha latido .* caduca/)
    sincronizar(web(), ahora, dir)
    const callada = emitirMapa({ que: 'leer' }, 'conv-mapa', ahora, dir)
    const r3 = informeMapa(callada.comando, callada.objetivos, {}, callada.destino)
    expect(r3.text).toMatch(/NO confirmado: .* no respondió a tiempo.*mapa \{accion:"leer"\}/)
    for (const r of [r1, r2, r3]) expect(r.text).not.toMatch(/confirmó/)
  })

  it('confirmado: Levy recibe lo que la app confirmó, con lo que abrió y dónde; un fallo de la app es un NO', () => {
    const ahora = Date.now()
    sincronizar(web(), ahora, dir)
    const e = emitirMapa({ que: 'volar', lugar: 'Corea' }, 'conv-mapa', ahora, dir)
    const ok = informeMapa(e.comando, e.objetivos, { 'w-mapa': { etiqueta: 'Arbrain en el navegador', en: '', ok: true, detalle: 'Llegué a Corea del Sur. Ahora: Globo 3D en el panel · fronteras de hoy', cerradas: [], abiertas: ['Mundo'], pestanas: [], donde: 'el Panel principal' } }, e.destino)
    expect(ok).toEqual({ confirmado: true, text: 'Arbrain en el navegador confirmó (abrió «Mundo» en el Panel principal): Llegué a Corea del Sur. Ahora: Globo 3D en el panel · fronteras de hoy' })
    const no = informeMapa(e.comando, e.objetivos, { 'w-mapa': { etiqueta: 'Arbrain en el navegador', en: '', ok: false, detalle: 'No encontré "Narnia" en el mapa; pásame lon/lat.', cerradas: [], abiertas: [], pestanas: [] } }, e.destino)
    expect(no.confirmado).toBe(false)
    expect(no.text).toMatch(/NO lo hizo: No encontré "Narnia".*No le digas a .* que el mapa cambió/)
    expect(no.text).not.toMatch(/\.\./)
  })

  it('el detalle del acuse aguanta el estado legible entero (hasta 1200 caracteres)', () => {
    const ahora = Date.now()
    sincronizar(web(), ahora, dir)
    const e = emitirMapa({ que: 'leer' }, 'conv-mapa', ahora, dir)
    const largo = `Globo 3D · ${'Corea del Sur, '.repeat(50)}`.slice(0, 700)
    sincronizar(web({ acuses: [{ comando: e.comando.id, ok: true, detalle: largo, cerradas: [], abiertas: [], pestanas: [] }] }), ahora + 10, dir)
    const guardado = JSON.parse(readFileSync(path.join(dir, `cmd-${e.comando.id}.json`), 'utf8')) as Comando
    expect(guardado.acuses['w-mapa'].detalle).toBe(largo)
  })
})

describe('mapa: la herramienta de punta a punta (MCP de la Cabina)', () => {
  it('la app aplica y acusa; Levy recibe SOLO lo confirmado', async () => {
    const t = await import('./tools.js')
    const app = appSimulada(cmd => ({ ok: true, detalle: `Fronteras de ${(cmd.orden as { anio: number }).anio}. Ahora: Mapa 2D en el panel · fronteras de ${(cmd.orden as { anio: number }).anio}` }))
    try {
      const r = await t.ejecutarCabina('mapa', { accion: 'anio', anio: 1950 })
      expect(r.error).toBeFalsy()
      expect(r.text).toBe('Arbrain en el navegador confirmó: Fronteras de 1950. Ahora: Mapa 2D en el panel · fronteras de 1950')
      expect(app.recibidos[0]).toMatchObject({ accion: 'mapa', conversacion: 'conv-mapa', orden: { que: 'anio', anio: 1950 } })
    } finally { app.parar() }
  })

  it('una orden mal formada no llega al bus: error para que Levy la corrija', async () => {
    const t = await import('./tools.js')
    const r = await t.ejecutarCabina('mapa', { accion: 'volar' })
    expect(r.error).toBe(true)
    expect(r.text).toMatch(/volar necesita lugar/)
    expect(readdirSync(dir).filter(f => f.startsWith('cmd-'))).toHaveLength(0)
  })

  it('la app conectada que no responde: NO confirmado (no es error naranja) y queda en la bitácora', async () => {
    const t = await import('./tools.js')
    process.env.ARBRAIN_MAPA_ESPERA_MS = '200'
    const app = appSimulada(() => null)
    try {
      const r = await t.ejecutarCabina('mapa', { accion: 'iluminar', lugares: ['Taiwán'] })
      expect(r.error).toBeFalsy()
      expect(r.text).toMatch(/^NO confirmado: .*no respondió a tiempo; «iluminar Taiwán»/)
      expect(readFileSync(path.join(dir, 'bitacora.jsonl'), 'utf8')).toMatch(/"evento":"mapa-sin-confirmar"/)
    } finally { app.parar() }
  })

  it('modo directo prendido: el mapa no se veta (geografía pública), mostrar mundo tampoco', async () => {
    writeFileSync(process.env.ARBRAIN_MODO_DIRECTO!, JSON.stringify({ version: 1, prendido: true, rev: 1 }))
    const t = await import('./tools.js')
    const app = appSimulada(() => ({ ok: true, detalle: 'Globo 3D.' }))
    try {
      const r = await t.ejecutarCabina('mapa', { accion: 'modo', modo: '3d' })
      expect(r.text).not.toMatch(/Oculto por modo directo/)
      expect(r.text).toMatch(/confirmó: Globo 3D\./)
      expect((await t.ejecutarCabina('mostrar', { vista: 'mundo' })).error).toBeFalsy()
    } finally { app.parar() }
  })

  it('la vista mundo existe en mostrar y la ayuda explica el mapa a demanda', async () => {
    const t = await import('./tools.js')
    expect(t.parseMostrar({ vista: 'mundo', fijar: true })).toMatchObject({ vista: 'mundo', fijar: true })
    expect(t.callCabina('mostrar', { vista: 'mundo' }).text).toMatch(/^Vista mundo mostrada/)
    const ayuda = (await t.ejecutarCabina('ayuda', { tema: 'mapa' })).text
    for (const accion of ACCIONES_MAPA) expect(ayuda).toContain(`· ${accion}:`)
    expect(ayuda).toContain(CAPAS_MAPA.join(', '))
    expect((await t.ejecutarCabina('ayuda', { tema: 'mundo' })).text).toMatch(/^Vista mundo: .*herramienta mapa/)
    expect((await t.ejecutarCabina('ayuda', { tema: 'geopolitica' })).text).toBe(ayuda)
  })
})

describe('mapa: la edición del alumno no lo tiene', () => {
  it('ni la herramienta ni la vista existen; llamarla responde un texto limpio', async () => {
    process.env.ARBRAIN_EDICION = 'cliente'
    vi.resetModules()
    const t = await import('./tools.js')
    expect(t.cabinaToolsVisibles().map(x => x.name)).not.toContain('mapa')
    expect(t.cabinaDynamicTools().map(x => x.name)).not.toContain('cabina_mapa')
    const r = await t.ejecutarCabina('mapa', { accion: 'leer' })
    expect(r).toEqual({ text: 'El mapa del mundo no está disponible en esta edición.', error: true })
    expect(() => t.parseMostrar({ vista: 'mundo' })).toThrow(/vista debe ser/)
    expect(readdirSync(dir).filter(f => f.startsWith('cmd-'))).toHaveLength(0)
  })

  it('la instalación original sí la lista, también para Codex', async () => {
    const t = await import('./tools.js')
    expect(t.cabinaToolsVisibles().map(x => x.name)).toContain('mapa')
    expect(t.cabinaDynamicTools().map(x => x.name)).toContain('cabina_mapa')
  })
})

// ── Historia larga (17 dic 2026): años antes de Cristo e intervalos ─────────────────────────────────────────────────
describe('mapa · años de 1000 a. C. a hoy', () => {
  it('lee el año como lo dice una persona, a numeración astronómica (0 = 1 a. C.)', () => {
    expect(anioDeTexto(117)).toBe(117)
    expect(anioDeTexto(-499)).toBe(-499)
    expect(anioDeTexto('500 a. C.')).toBe(-499)
    expect(anioDeTexto('44 a.C.')).toBe(-43)
    expect(anioDeTexto('1 a. C.')).toBe(0)
    expect(anioDeTexto('500 BC')).toBe(-499)
    expect(anioDeTexto('1000 antes de Cristo')).toBe(-999)
    expect(anioDeTexto('1550 d. C.')).toBe(1550)
    expect(anioDeTexto('AD 117')).toBe(117)
    expect(anioDeTexto('año 800')).toBe(800)
    expect(anioDeTexto('hola')).toBeNull()
  })
  it('un intervalo vale por su primer año (y la era del final vale para los dos)', () => {
    expect(anioDeTexto('1547-1551')).toBe(1547)
    expect(anioDeTexto('146 a. C.–117')).toBe(-145)
    expect(anioDeTexto('del 1500 al 1520')).toBe(1500)
    expect(anioDeTexto('500-300 a. C.')).toBe(-499)
  })
  it('parseMapa acepta años negativos, texto e intervalos, y explica cómo corregir', () => {
    expect(parseMapa({ accion: 'anio', anio: -999 })).toEqual({ que: 'anio', anio: -999 })
    expect(parseMapa({ accion: 'anio', anio: '117 d. C.' })).toEqual({ que: 'anio', anio: 117 })
    expect(parseMapa({ accion: 'anio', anio: '1547–1551' })).toEqual({ que: 'anio', anio: 1547 })
    expect(() => parseMapa({ accion: 'anio', anio: 'el imperio' })).toThrow(/a\. C\./)
    expect(resumenOrden({ que: 'anio', anio: -499 })).toBe('año 500 a. C.')
  })
})
