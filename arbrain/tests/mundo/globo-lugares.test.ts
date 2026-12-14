// Lugares a partir de los GeoJSON del manifiesto: la clave de cada país (ISO3 real o su nombre), el punto del nombre dentro
// de su polígono, el zoom para verlo entero, y la lista que usa el control para resolver «Corea del Sur» o «Seoul».
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clavePais, puntoEtiqueta, paisesDe, ciudadesDe, fisicosDe, lugaresDe, tipoFisico, zoomPara } from '../../src/features/mundo/lugares'
import { resolverLugar } from '../../src/features/mundo/control'

const cuadro = (w: number, s: number, e: number, n: number) => [[[w, s], [e, s], [e, n], [w, n], [w, s]]]
const rasgo = (props: Record<string, unknown>, coordinates: number[][][] | number[][][][], tipo: 'Polygon' | 'MultiPolygon' = 'Polygon') =>
  ({ type: 'Feature' as const, properties: props, geometry: { type: tipo, coordinates } as GeoJSON.Geometry })

test('clavePais: ISO3 real; «-99» y vacíos caen al nombre', () => {
  assert.equal(clavePais({ iso_a3: 'kor', nombre_es: 'Corea del Sur' }), 'KOR')
  assert.equal(clavePais({ iso_a3: '-99', nombre_es: 'Kosovo', nombre_en: 'Kosovo' }), 'Kosovo')
  assert.equal(clavePais({ nombre_es: 'Imperio otomano' }), 'Imperio otomano')
  assert.equal(clavePais({ nombre_en: 'Ottoman Empire' }), 'Ottoman Empire')
})

test('puntoEtiqueta: el centroide si cae dentro; si no, dentro del polígono', () => {
  assert.deepEqual(puntoEtiqueta(cuadro(0, 0, 10, 4)).map(v => +v.toFixed(3)), [5, 2])
  // Una «C»: el centroide cae en el hueco; el nombre debe ir sobre tierra.
  const c = [[[0, 0], [10, 0], [10, 2], [2, 2], [2, 8], [10, 8], [10, 10], [0, 10], [0, 0]]]
  const [x, y] = puntoEtiqueta(c)
  const enC = (x >= 0 && x <= 10 && ((y >= 0 && y <= 2) || (y >= 8 && y <= 10))) || (x >= 0 && x <= 2 && y >= 0 && y <= 10)
  assert.ok(enC, `(${x}, ${y}) debería quedar sobre la C`)
})

test('paisesDe: un país por clave, el punto en su polígono mayor y el área total', () => {
  const geo = { features: [
    rasgo({ iso_a3: 'IDN', nombre_es: 'Indonesia', nombre_en: 'Indonesia' }, [cuadro(95, -6, 106, 6), cuadro(110, -4, 118, 4), cuadro(130, -8, 141, -1)], 'MultiPolygon'),
    rasgo({ iso_a3: 'TWN', nombre_es: 'Taiwán', nombre_en: 'Taiwan' }, cuadro(120, 22, 122, 25.3)),
    rasgo({ iso_a3: '-99', nombre_es: 'Kosovo' }, cuadro(20, 42, 21.5, 43.2)),
    { type: 'Feature' as const, properties: { nombre_es: 'Sin geometría' }, geometry: null },
  ] }
  const ps = paisesDe(geo)
  assert.deepEqual(ps.map(p => p.clave), ['IDN', 'TWN', 'Kosovo'])
  const idn = ps[0]
  assert.ok(idn.lon >= 95 && idn.lon <= 106, 'Indonesia rotulada en su isla mayor (Sumatra aquí)')
  assert.ok(idn.km2 > 1e6)
  assert.equal(ps[2].iso3, null)
  assert.equal(ps[1].nombreEn, 'Taiwan')
})

test('ciudades y rasgos físicos: ordenados por importancia; el tipo se reduce a lo que cambia el dibujo', () => {
  const ciudades = ciudadesDe({ features: [
    { type: 'Feature', properties: { nombre_es: 'Busan', poblacion: 3.4e6, rango: 3 }, geometry: { type: 'Point', coordinates: [129, 35.1] } },
    { type: 'Feature', properties: { nombre_es: 'Seúl', nombre_en: 'Seoul', poblacion: 9.9e6, rango: 1 }, geometry: { type: 'Point', coordinates: [127, 37.6] } },
  ] })
  assert.deepEqual(ciudades.map(c => c.nombre), ['Seúl', 'Busan'])
  assert.equal(tipoFisico('Océano'), 'oceano')
  assert.equal(tipoFisico('sea'), 'mar')
  assert.equal(tipoFisico('Range/mtn'), 'cordillera')
  assert.equal(tipoFisico('Estrecho'), 'golfo')
  assert.equal(tipoFisico('Desierto'), 'desierto')
  const fis = fisicosDe({ features: [
    { type: 'Feature', properties: { nombre_es: 'Mar Amarillo', nombre_en: 'Yellow Sea', tipo: 'mar', rango: 3 }, geometry: { type: 'Point', coordinates: [123, 36] } },
    rasgo({ nombre_es: 'Himalaya', tipo: 'cordillera', rango: 1 }, cuadro(75, 27, 95, 35)),
  ] })
  assert.deepEqual(fis.map(f => [f.nombre, f.tipo, f.agua]), [['Himalaya', 'cordillera', false], ['Mar Amarillo', 'mar', true]])
})

test('zoomPara: más grande, más lejos; dentro de los topes', () => {
  assert.ok(zoomPara(150) < zoomPara(20))
  assert.ok(zoomPara(20) < zoomPara(2))
  assert.equal(zoomPara(0.0001), 7.5)
  assert.equal(zoomPara(360 * 50), 1)
  assert.ok(zoomPara(10, 1500) > zoomPara(10, 520), 'un lienzo más ancho acerca')
})

test('lugaresDe + resolverLugar: «Seoul», «Taiwan», «Yellow Sea» resuelven sobre los datos', () => {
  const paises = paisesDe({ features: [rasgo({ iso_a3: 'TWN', nombre_es: 'Taiwán', nombre_en: 'Taiwan' }, cuadro(120, 22, 122, 25.3))] })
  const ciudades = ciudadesDe({ features: [{ type: 'Feature', properties: { nombre_es: 'Seúl', nombre_en: 'Seoul', poblacion: 9.9e6, rango: 1 }, geometry: { type: 'Point', coordinates: [127, 37.6] } }] })
  const fis = fisicosDe({ features: [{ type: 'Feature', properties: { nombre_es: 'Mar Amarillo', nombre_en: 'Yellow Sea', tipo: 'mar' }, geometry: { type: 'Point', coordinates: [123, 36] } }] })
  const lugares = lugaresDe(paises, ciudades, fis)
  assert.equal(resolverLugar('Seoul', lugares)?.nombre, 'Seúl')
  assert.equal(resolverLugar('taiwan', lugares)?.tipo, 'pais')
  assert.equal(resolverLugar('TWN', lugares)?.nombre, 'Taiwán')
  assert.equal(resolverLugar('yellow sea', lugares)?.nombre, 'Mar Amarillo')
  const twn = lugares.find(l => l.clave === 'TWN')!
  assert.ok(twn.zoom > 4 && twn.zoom < 7.5, `Taiwán se ve entera a zoom ${twn.zoom}`)
})
