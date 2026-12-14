// Herramienta `mapa` (2 dic 2026, CONTRATO §3): el servidor (arbrain/server/src/cabina/mapa.ts) repite la forma de la orden
// del contrato porque el daemon no importa código de la web; esta prueba vigila que las dos orillas no se separen y corre el
// lazo completo: el bus REAL del servidor (panel-bus.ts) deja el comando, la app REAL (bus.ts › atenderMapa) lo aplica sobre un
// mapa simulado y acusa, y la respuesta para Levy es lo que la app confirmó.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const mem = new Map<string, string>()
const g = globalThis as unknown as Record<string, unknown>
g.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v) }, removeItem: (k: string) => { mem.delete(k) }, clear: () => mem.clear(), key: () => null, length: 0 }
g.sessionStorage = g.localStorage

import { CAPAS, PIELES, registrarMapa, _reiniciarRegistro, type CapaMundo, type EstadoMapa, type MapaMontado } from '../../src/features/mundo/control'

const leer = (ruta: string) => readFileSync(join(process.cwd(), ruta), 'utf8')
const lista = (fuente: string, re: RegExp) => [...(re.exec(fuente)?.[1] ?? '').matchAll(/'([^']+)'/g)].map(m => m[1])

test('las acciones y las capas del servidor son las del contrato (control.ts)', () => {
  const servidor = leer('server/src/cabina/mapa.ts')
  const control = leer('src/features/mundo/control.ts')
  assert.deepEqual(lista(servidor, /export const CAPAS_MAPA = \[([^\]]*)\]/), [...CAPAS])
  // Las pieles (2 dic, noche): las mismas tres en las dos orillas.
  assert.deepEqual(lista(servidor, /export const PIELES_MAPA = \[([^\]]*)\]/), [...PIELES])
  const tipoOrden = /export type OrdenMapa =([\s\S]*?)\n\n/.exec(control)![1]
  const queDelContrato = [...tipoOrden.matchAll(/que: '(\w+)'/g)].map(m => m[1])
  assert.deepEqual(lista(servidor, /export const ACCIONES_MAPA = \[([^\]]*)\]/), queDelContrato)
  // Los campos de cada orden del contrato los acepta el servidor (y los anuncia la herramienta, salvo duracionMs).
  for (const campo of ['lugar', 'lon', 'lat', 'zoom', 'duracionMs', 'anio', 'lugares', 'nota', 'limpiar', 'prender', 'apagar', 'modo', 'piel']) {
    assert.ok(tipoOrden.includes(`${campo}`), `contrato: ${campo}`)
    assert.ok(servidor.includes(`o.${campo}`), `servidor: ${campo}`)
  }
})

test('la vista mundo existe del lado del servidor, en mostrar y en el «+»', () => {
  const tools = leer('server/src/cabina/tools.ts')
  assert.match(/export const VISTAS = \[([^\]]*)\]/.exec(tools)![1], /'mundo'/)
  assert.doesNotMatch(/export const VISTAS_CLIENTE = \[([^\]]*)\]/.exec(tools)![1], /'mundo'/, 'el alumno no la tiene')
  assert.match(/export const SECCIONES = \[([^\]]*)\]/.exec(leer('server/src/cabina/panel-ajustes.ts'))![1], /'mundo'/)
})

test('lazo completo: el bus del servidor, la app que atiende y la respuesta a Levy', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mapa-lazo-'))
  process.env.ARBRAIN_PANEL_DIR = dir
  process.env.ARBRAIN_PANEL_AJUSTES = join(dir, 'panel-ajustes.json')
  try {
    const servidor = await import('../../server/src/cabina/panel-bus')
    const { parseMapa } = await import('../../server/src/cabina/mapa')
    const { atenderMapa, SABE_BUS } = await import('../../src/features/cabina/panel/bus')
    _reiniciarRegistro()
    let estado: EstadoMapa = { donde: 'panel', modo: '3d', anio: null, centro: { lon: 0, lat: 20 }, zoom: 1.5, inclinacion: 0, rumbo: 0, capas: Object.fromEntries(CAPAS.map(c => [c, true])) as Record<CapaMundo, boolean>, iluminados: [], visibles: { paises: ['Corea del Norte', 'Corea del Sur'], ciudades: [] } }
    const m: MapaMontado = {
      donde: 'panel', rango: () => [1886, 2019], lugares: () => [{ tipo: 'pais', clave: 'PRK', nombre: 'Corea del Norte', nombres: ['Corea del Norte', 'North Korea', 'PRK'], lon: 127.2, lat: 40.1, zoom: 4 }, { tipo: 'pais', clave: 'KOR', nombre: 'Corea del Sur', nombres: ['Corea del Sur', 'South Korea', 'KOR'], lon: 127.8, lat: 36.4, zoom: 4 }],
      volar: async d => { estado = { ...estado, centro: { lon: d.lon, lat: d.lat }, zoom: d.zoom ?? estado.zoom } }, ponerAnio: async a => { estado = { ...estado, anio: a } },
      iluminar: c => { estado = { ...estado, iluminados: c.map(x => x === 'PRK' ? 'Corea del Norte' : 'Corea del Sur') } }, capas: c => { estado = { ...estado, capas: { ...estado.capas, ...c } } }, modo: async x => { estado = { ...estado, modo: x } }, estado: () => estado,
    }
    registrarMapa(m)
    const latido = (acuses: unknown[] = []) => servidor.sincronizar({ clientId: 'w-1', etiqueta: 'App de escritorio de Arbrain', dispositivo: 'studio', conversacion: 'conv-mapa', pestanas: [], sabe: [...SABE_BUS], acuses: acuses as never })
    latido()
    for (const [raw, espera] of [
      [{ accion: 'anio', anio: 1950 }, /^App de escritorio de Arbrain confirmó: Fronteras de 1950\. Ahora: Globo 3D en el panel · fronteras de 1950/],
      [{ accion: 'iluminar', lugares: ['Corea del Norte', 'Corea del Sur'] }, /confirmó: Iluminé Corea del Norte, Corea del Sur\. Ahora: .*iluminados: Corea del Norte, Corea del Sur/],
      [{ accion: 'leer' }, /confirmó: Globo 3D en el panel · fronteras de 1950 · .*iluminados: Corea del Norte, Corea del Sur · en pantalla: Corea del Norte, Corea del Sur$/],
    ] as const) {
      const { comando, objetivos, destino, versionVieja } = servidor.emitirMapa(parseMapa(raw), 'conv-mapa')
      assert.equal(versionVieja, false)
      const [llega] = latido().comandos
      assert.equal(llega.id, comando.id)
      const r = await atenderMapa(llega)
      latido([{ comando: llega.id, ...r, cerradas: [], pestanas: [] }])
      const acuses = await servidor.esperarAcuses(comando.id, objetivos, { esperaMs: 500, dir })
      const texto = servidor.informeMapa(comando, objetivos, acuses, destino, versionVieja)
      assert.equal(texto.confirmado, true, texto.text)
      assert.match(texto.text, espera)
    }
  } finally {
    delete process.env.ARBRAIN_PANEL_DIR; delete process.env.ARBRAIN_PANEL_AJUSTES
    rmSync(dir, { recursive: true, force: true })
  }
})
