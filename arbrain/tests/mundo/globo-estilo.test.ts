// El estilo del planeta y los datos del manifiesto en el cliente: cada capa nace con su fuente, las URLs van absolutas (el
// worker del mapa no resuelve rutas relativas), la luz se arma sin ids de entidad, el manifiesto a medias no tumba nada y la
// línea de la fuente siempre dice de dónde viene lo que se ve.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ORDEN, CAPAS_DE, capaDe, fuentesDe, fuenteDeCapa, coincide, estiloBase, exageracion, RAMPA_RELIEVE, reticula } from '../../src/features/mundo/estilo'
import { normalizarManifiesto, faltantes, atribuciones, urlHistoria, absoluta } from '../../src/features/mundo/datos'
import { CAPAS } from '../../src/features/mundo/control'
import { radioDisco, suave, zoomGloboEntero, zoomPlanoEntero, bordesTransicion } from '../../src/features/mundo/transicion'
import { validateStyleMin, createPropertyExpression, latest } from '@maplibre/maplibre-gl-style-spec'

const MANIFIESTO = {
  version: 'v1', generado: '2026-12-02T17:00:00Z',
  fuentes: {
    gebco: { nombre: 'GEBCO 2024', url: 'https://www.gebco.net', licencia: 'dominio público', atribucion: 'Relieve: GEBCO 2024' },
    ne: { nombre: 'Natural Earth', url: 'https://www.naturalearthdata.com', licencia: 'dominio público', atribucion: 'Natural Earth' },
    nasa: { nombre: 'NASA Blue Marble', url: 'https://earthobservatory.nasa.gov/features/BlueMarble', licencia: 'dominio público', atribucion: 'Imagen satelital: NASA' },
    cshapes: { nombre: 'CShapes 2.0', url: 'https://icr.ethz.ch/data/cshapes/', licencia: 'CC BY-NC-SA 4.0', atribucion: 'Fronteras históricas: CShapes 2.0' },
  },
  relieve: { teselas: '/api/mundo/dem/{z}/{x}/{y}.png', codificacion: 'terrarium', tamano: 256, minzoom: 0, maxzoom: 6, fuente: 'gebco' },
  satelite: { teselas: '/api/mundo/satelite/{z}/{x}/{y}.jpg', tamano: 256, minzoom: 0, maxzoom: 7, fuente: 'nasa' },
  vectores: {
    tierra: { url: '/api/mundo/v/tierra.geojson', fuente: 'ne' }, costas: { url: '/api/mundo/v/costas.geojson', fuente: 'ne' },
    rios: { url: '/api/mundo/v/rios.geojson', fuente: 'ne' }, lagos: { url: '/api/mundo/v/lagos.geojson', fuente: 'ne' },
    fronteras: { url: '/api/mundo/v/fronteras.geojson', fuente: 'ne' }, paises: { url: '/api/mundo/v/paises.geojson', fuente: 'ne' },
    ciudades: { url: '/api/mundo/v/ciudades.geojson', fuente: 'ne' }, fisico: { url: '/api/mundo/v/fisico.geojson', fuente: 'ne' },
  },
  historia: { rango: [1886, 2019], url: '/api/mundo/historia/{anio}.geojson', propiedades: 'iso_a3?, nombre_es', fuente: 'cshapes' },
}

test('normalizarManifiesto: la forma del contrato; lo roto se ignora sin tumbar lo demás', () => {
  const m = normalizarManifiesto(MANIFIESTO)!
  assert.equal(m.relieve?.codificacion, 'terrarium')
  assert.deepEqual(m.historia?.rango, [1886, 2019])
  assert.equal(Object.keys(m.vectores ?? {}).length, 8)
  const roto = normalizarManifiesto({ ...MANIFIESTO, relieve: { codificacion: 'mapbox' }, historia: { rango: [2019, 1886], url: 'x' }, vectores: { rios: { fuente: 'ne' }, paises: { url: '/p.geojson' } } })!
  assert.equal(roto.relieve, undefined)
  assert.equal(roto.historia, undefined)
  assert.deepEqual(Object.keys(roto.vectores ?? {}), ['paises'])
  assert.equal(normalizarManifiesto(null), null)
  assert.equal(normalizarManifiesto('hola'), null)
})

test('faltantes y atribuciones: lo que llega por partes y la fuente visible', () => {
  assert.deepEqual(faltantes(null), ['todo'])
  assert.deepEqual(faltantes(normalizarManifiesto(MANIFIESTO)), [])
  const soloVectores = normalizarManifiesto({ ...MANIFIESTO, relieve: undefined, historia: undefined })
  assert.deepEqual(faltantes(soloVectores), ['relieve', 'historia'])
  const m = normalizarManifiesto(MANIFIESTO)
  assert.deepEqual(atribuciones(m, false).map(a => a.texto), ['Relieve: GEBCO 2024', 'Natural Earth'])
  assert.deepEqual(atribuciones(m, true).map(a => a.texto), ['Relieve: GEBCO 2024', 'Natural Earth', 'Fronteras históricas: CShapes 2.0'])
  assert.equal(atribuciones(m, true)[2].licencia, 'CC BY-NC-SA 4.0')
  assert.equal(urlHistoria(m!, 1950), '/api/mundo/historia/1950.geojson')
})

test('fuentesDe: URLs absolutas, relieve doble (sombreado y terreno), historia vacía hasta elegir año', () => {
  const f = fuentesDe(normalizarManifiesto(MANIFIESTO), 'http://127.0.0.1:3466')
  assert.deepEqual(Object.keys(f).sort(), ['ciudades', 'costas', 'dem', 'dem-terreno', 'fronteras', 'hachuras', 'historia', 'lagos', 'paises', 'rios', 'satelite', 'tierra'])
  // Piel satélite: la foto, absoluta; piel de papel: el grabado a trazos por su protocolo, dos niveles más allá del relieve.
  assert.deepEqual((f.satelite as { tiles: string[] }).tiles, ['http://127.0.0.1:3466/api/mundo/satelite/{z}/{x}/{y}.jpg'])
  assert.deepEqual((f.hachuras as { tiles: string[]; maxzoom: number }).tiles, ['hachura://{z}/{x}/{y}'])
  assert.equal((f.hachuras as { maxzoom: number }).maxzoom, 8)
  assert.deepEqual((f.dem as { tiles: string[] }).tiles, ['http://127.0.0.1:3466/api/mundo/dem/{z}/{x}/{y}.png'])
  assert.equal((f.dem as { encoding: string }).encoding, 'terrarium')
  assert.equal((f.paises as { data: string }).data, 'http://127.0.0.1:3466/api/mundo/v/paises.geojson')
  assert.deepEqual((f.historia as { data: unknown }).data, { type: 'FeatureCollection', features: [] })
  assert.deepEqual(fuentesDe(null), {})
  assert.equal(absoluta('https://x.org/a.png', 'http://h'), 'https://x.org/a.png')
})

test('cada capa del orden existe, es única y apunta a una fuente que el manifiesto sabe dar', () => {
  const ids = new Set<string>()
  const fuentes = new Set([...Object.keys(fuentesDe(normalizarManifiesto(MANIFIESTO), 'http://h')), 'reticula'])
  for (const id of ORDEN) {
    const c = capaDe(id)
    assert.equal(c.id, id)
    assert.ok(!ids.has(id)); ids.add(id)
    const fuente = fuenteDeCapa(id)
    if (fuente) assert.ok(fuentes.has(fuente), `${id} usa ${fuente}`)
  }
  assert.equal(capaDe('relieve-color').type, 'color-relief')
  assert.equal(capaDe('relieve-sombra').type, 'hillshade')
  // Cada capa que nombra Levy gobierna capas reales del orden.
  for (const c of CAPAS) if (c !== 'etiquetas') for (const id of CAPAS_DE[c]) assert.ok(ids.has(id), `${c} → ${id}`)
  // Lo iluminado va encima del velo, y las ciudades encima de todo.
  assert.ok(ORDEN.indexOf('paises-luz-borde') > ORDEN.indexOf('paises-velo'))
  assert.equal(ORDEN.at(-1), 'ciudades')
})

test('estilo base: globo sin atmósfera azul; la rampa sube en elevación y la plataforma es más clara que el abismo', () => {
  const e = estiloBase()
  assert.deepEqual(e.projection, { type: 'globe' })
  assert.equal(e.sky?.['atmosphere-blend'], 0)
  for (let i = 1; i < RAMPA_RELIEVE.length; i++) assert.ok(RAMPA_RELIEVE[i][0] > RAMPA_RELIEVE[i - 1][0])
  const luz = (hex: string) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) & 255) + ((n >> 8) & 255) + (n & 255) }
  const color = (m: number) => RAMPA_RELIEVE.find(([e]) => e >= m)![1]
  assert.ok(luz(color(-100)) > luz(color(-4000)), 'la plataforma continental se ve más clara que la llanura abisal')
  assert.ok(luz(color(6000)) > luz(color(500)), 'las cumbres toman la luz')
})

test('coincide: la luz por clave, con lista vacía válida para MapLibre', () => {
  const e = coincide(['KOR', 'PRK'], 0.16, 0) as unknown as unknown[]
  assert.equal(e[0], 'match'); assert.deepEqual(e[2], ['KOR', 'PRK']); assert.equal(e[3], 0.16); assert.equal(e[4], 0)
  assert.deepEqual((coincide([], 1, 0) as unknown as unknown[])[2], ['__nadie__'])
})

test('transición y geometría del disco', () => {
  assert.equal(suave(0), 0); assert.equal(suave(1), 1); assert.equal(suave(0.5), 0.5)
  assert.ok(suave(0.25) < 0.25 && suave(0.75) > 0.75, 'arranca y llega suave')
  assert.ok(zoomGloboEntero(520, 900) < zoomGloboEntero(2560, 1440))
  assert.ok(Math.abs(zoomPlanoEntero(512)) < 1e-9)
  // Con la cámara muy lejos, el radio del disco tiende al radio del globo (mundo / 2π).
  const mundo = 512 * 2 ** 1.5
  assert.ok(Math.abs(radioDisco(mundo, 0, 1e7) - mundo / (2 * Math.PI)) < 0.5)
  assert.ok(radioDisco(mundo, 0, 600) < mundo / (2 * Math.PI), 'la perspectiva lo achica')
  assert.ok(radioDisco(mundo, 60, 600) > radioDisco(mundo, 0, 600), 'hacia los polos MapLibre agranda el globo')
  // El terreno se exagera más de lejos.
  assert.ok(exageracion(1) > exageracion(4) && exageracion(4) > exageracion(8))
})

// ── Contra el motor de MapLibre (su especificación de estilo, la misma que valida el mapa al cargar) ──

test('el estilo completo (todas las capas con todas sus fuentes) es válido para MapLibre 5, en las tres pieles', () => {
  const base = estiloBase()
  for (const piel of ['noche', 'satelite', 'papel'] as const) {
    const estilo = { ...base, sources: { ...fuentesDe(normalizarManifiesto(MANIFIESTO), 'http://h'), reticula: { type: 'geojson', data: reticula() } }, layers: ORDEN.map(id => capaDe(id, piel)) }
    const errores = validateStyleMin(estilo as never).map(e => e.message)
    assert.deepEqual(errores, [], piel)
  }
})

test('la luz y el velo evalúan por clave: ISO3 real, «-99» y colonias sin ISO (como Vietnam en 1950)', () => {
  const evaluar = (expr: unknown, props: Record<string, unknown>) => {
    const e = createPropertyExpression(expr as never, latest.paint_fill['fill-opacity'] as never)
    assert.equal(e.result, 'success', JSON.stringify(e.value))
    return (e.value as { evaluate: (g: unknown, f: unknown) => number }).evaluate({ zoom: 3 }, { type: 'Polygon', properties: props })
  }
  const claves = ['PRK', 'KOR', 'TWN', 'Vietnam (Indochina francesa: Tonkín, Annam y Cochinchina)', 'Kosovo']
  const luz = coincide(claves, 0.16, 0), velo = coincide(claves, 0, 0.42)
  assert.equal(evaluar(luz, { iso_a3: 'PRK', nombre_es: 'Corea del Norte' }), 0.16)
  assert.equal(evaluar(luz, { iso_a3: 'twn', nombre_es: 'Taiwán (República de China)' }), 0.16)
  assert.equal(evaluar(luz, { iso_a3: null, nombre_es: 'Vietnam (Indochina francesa: Tonkín, Annam y Cochinchina)', tipo: 'dependencia' }), 0.16)
  assert.equal(evaluar(luz, { iso_a3: '-99', nombre_es: 'Kosovo' }), 0.16)
  assert.equal(evaluar(luz, { iso_a3: 'CHN', nombre_es: 'República Popular China' }), 0)
  assert.equal(evaluar(velo, { iso_a3: 'CHN', nombre_es: 'República Popular China' }), 0.42, 'lo demás pasa a penumbra')
  assert.equal(evaluar(velo, { iso_a3: 'KOR', nombre_es: 'Corea del Sur' }), 0)
})

test('bordes de la transición: del plano (±85°) al limbo del globo', () => {
  const o = { alto: 900, mundo: 512 * 2 ** 1.5, latCentro: 0, radio: 300 }
  const globo = bordesTransicion(1, o), plano = bordesTransicion(0, o), medio = bordesTransicion(0.5, o)
  assert.ok(Math.abs(globo.arriba - 150) < 1e-6 && Math.abs(globo.abajo - 750) < 1e-6, 'en globo, el limbo')
  assert.ok(Math.abs((plano.abajo - 450) - (450 - plano.arriba)) < 1e-6, 'en plano, simétrico al ecuador')
  assert.ok(medio.arriba > plano.arriba && medio.arriba < globo.arriba)
})
