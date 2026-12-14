import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scripts/mundo/geometria.mjs'
import * as C from '../../scripts/mundo/correcciones.mjs'
import * as L from '../../scripts/mundo/lib.mjs'

// Ronda 2 del nodo DATOS (2 dic 2026): la geometría que corrige CShapes y las correcciones declaradas, sobre formas
// sintéticas (sin disco). La prueba sobre los datos reales la hace arbrain/scripts/mundo/verificar.mjs.

type Pt = [number, number]
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Geo = any
type Rasgo = { geometry: Geo; p: { gwcode: number }; desde: string; hasta: string; correcciones?: string[]; tipo_forzado?: string }
const cuadro = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]
const poli = (...anillos: Pt[][]) => ({ type: 'Polygon', coordinates: anillos })
const area = (g: unknown) => G.areaAproximada(g)
const en = (g: unknown, x: number, y: number) => L.puntoEnGeometria(x, y, g)

test('geometría: unión de vecinos que comparten borde cancela el borde común', () => {
  const a = poli(cuadro(0, 0, 1, 1)), b = poli(cuadro(1, 0, 2, 1))
  const r = G.armar([...G.aristas(a), ...G.aristas(b)])
  assert.equal(r.canceladas, 1)
  assert.equal(r.sueltas, 0)
  assert.equal(r.geometria!.type, 'Polygon')
  assert.ok(Math.abs(area(r.geometria) - area(a) - area(b)) < 1e-6)
  // Un borde partido en dos aristas a un lado y entero al otro no cancela: por eso se exige topología compartida.
  const c = poli([[1, 0], [2, 0], [2, 1], [1, 1], [1, 0.5], [1, 0]])
  assert.equal(G.armar([...G.aristas(a), ...G.aristas(c)]).canceladas, 0)
})

test('geometría: diferencia deja el hueco o el pedazo exacto', () => {
  const grande = poli(cuadro(0, 0, 4, 4))
  const esquina = poli(cuadro(3, 3, 4, 4).map(([x, y]) => [x, y] as Pt))
  // La esquina comparte dos lados con el grande solo si el grande tiene esos vértices: se los damos.
  const grandeConVertices = poli([[0, 0], [4, 0], [4, 3], [4, 4], [3, 4], [0, 4], [0, 0]])
  const d = G.diferencia(grandeConVertices, esquina)
  assert.ok(Math.abs(area(d) - (area(grandeConVertices) - area(esquina))) < 1e-6 * area(grande))
  assert.equal(en(d, 3.5, 3.5), false)
  assert.equal(en(d, 1, 1), true)
  // Un agujero: restar algo que no toca el borde deja un anillo interior horario.
  const isla = poli(cuadro(1, 1, 2, 2))
  const conHueco = G.diferencia(grande, isla)!
  assert.equal(conHueco.coordinates.length, 2)
  assert.ok(G.areaFirmada(conHueco.coordinates[1]) < 0)
  assert.equal(en(conHueco, 1.5, 1.5), false)
})

test('geometría: partir por un paralelo y por un meridiano', () => {
  // Una «península» que cruza el paralelo 38 dos veces (como Ongjin): el corte debe dar piezas separadas, sin puentes.
  const pen = poli([[0, 37], [10, 37], [10, 39], [6, 39], [6, 37.5], [4, 37.5], [4, 39], [0, 39], [0, 37]])
  const { menor, mayor } = G.partirPorLinea(pen, 'lat', 38)
  // (los vértices nuevos del corte se interpolan en lon/lat: en la proyección de igual área cambian el área en < 1e-4)
  assert.ok(Math.abs(area(menor) + area(mayor) - area(pen)) < 1e-4 * area(pen))
  assert.equal(G.poligonosDe(mayor).length, 2, 'al norte quedan dos brazos')
  assert.equal(G.poligonosDe(menor).length, 1)
  assert.equal(en(mayor, 5, 38.5), false, 'el hueco entre los brazos no se rellena')
  assert.ok(G.poligonosDe(mayor).every((p: Pt[][]) => p[0].every(([, y]) => y >= 38)))
  // Volver a unir las dos mitades devuelve la forma (los vértices del corte son idénticos a los dos lados).
  const re = G.armar([...G.aristas(menor), ...G.aristas(mayor)])
  assert.ok(re.canceladas >= 2)
  assert.ok(Math.abs(area(re.geometria) - area(pen)) < 1e-4 * area(pen))
  const lon = G.partirPorLinea(poli(cuadro(0, 0, 10, 10)), 'lon', 3)
  assert.ok(Math.abs(area(lon.menor) / area(lon.mayor) - 3 / 7) < 1e-3)
  assert.equal(en(lon.menor, 1, 5), true)
  assert.equal(en(lon.mayor, 1, 5), false)
})

test('geometría: islas por caja y borde común', () => {
  const multi = { type: 'MultiPolygon', coordinates: [[cuadro(0, 0, 5, 5)], [cuadro(6, 1, 6.5, 1.5)], [cuadro(7, 3, 9, 4)]] }
  const { islas, resto } = G.separarIslas(multi, [[5.9, 0.9, 6.6, 1.6]])
  assert.equal(G.poligonosDe(islas).length, 1)
  assert.equal(G.poligonosDe(resto).length, 2)
  const a = poli(cuadro(0, 0, 1, 1)), b = poli(cuadro(1, 0, 2, 1))
  const borde = G.bordeComun(a, b)
  assert.equal(borde.length, 1)
  assert.ok(Math.abs(G.largoKm(borde) - 111.2) < 1)
})

test('geometría: ráster de igual área e IoU', () => {
  const r = G.rasterizar(poli(cuadro(0, 0, 1, 1)), 0.01)
  assert.ok(Math.abs(G.areaRaster(r) / (111.32 ** 2) - 1) < 0.01, 'un grado cuadrado en el ecuador ≈ 12 392 km²')
  const s = G.rasterizar(poli(cuadro(0.5, 0, 1.5, 1)), 0.01)
  assert.ok(Math.abs(G.interseccionRaster(r, s) / G.areaRaster(r) - 0.5) < 0.02)
  const hueco = G.rasterizar(poli(cuadro(0, 0, 2, 2), cuadro(0.5, 0.5, 1.5, 1.5)), 0.01)
  assert.ok(Math.abs(G.areaRaster(hueco) / G.areaRaster(G.rasterizar(poli(cuadro(0, 0, 2, 2)), 0.01)) - 0.75) < 0.01)
  assert.equal(G.resolucionPara(17e6, 100), 0.004)
  assert.equal(G.resolucionPara(17e6, 9e6), 0.05)
})

// Un mundo de juguete con la forma de las correcciones reales: dos Coreas con una «DMZ» inclinada, Finlandia y Rusia
// con Petsamo, Vietnam partido en 1954.
const R = (gwcode: number, desde: string, hasta: string, anillos: Pt[][], extra: Record<string, unknown> = {}) =>
  ({ geometry: poli(...anillos), p: { gwcode, cntry_name: String(gwcode), ...extra }, desde, hasta })
const dmzN: Pt[] = [[124, 37.6], [126, 37.8], [129, 38.6], [129, 43], [124, 43], [124, 37.6]]
const dmzS: Pt[] = [[124, 33], [129, 33], [129, 38.6], [126, 37.8], [124, 37.6], [124, 33]]

test('correcciones: Corea sigue el paralelo 38 hasta el armisticio y la línea de 1953 después', () => {
  const rasgos = [R(731, '1945-08-15', '2019-12-31', [dmzN]), R(732, '1945-08-15', '2019-12-31', [dmzS])]
  const corr = C.CORRECCIONES_HISTORIA.filter(c => c.id === 'corea-paralelo-38')
  const { rasgos: salida, informe } = C.aplicarCorrecciones(rasgos, corr)
  const out = salida as Rasgo[]
  assert.equal(informe[0].tramos, 1)
  const en50 = out.filter(r => r.desde <= '1950-07-01' && '1950-07-01' <= r.hasta)
  const en54 = out.filter(r => r.desde <= '1954-07-01' && '1954-07-01' <= r.hasta)
  assert.equal(en50.length, 2)
  assert.equal(en54.length, 2)
  const n50 = en50.find(r => r.p.gwcode === 731)!, s50 = en50.find(r => r.p.gwcode === 732)!
  const borde = G.bordeComun(n50.geometry, s50.geometry)
  assert.ok(borde.length > 0 && borde.flat().every(([, y]: Pt) => y === 38))
  assert.equal(en(s50.geometry, 125, 37.9), true, 'un «Kaesong» entre la DMZ y el paralelo es del Sur en 1950')
  assert.equal(en(n50.geometry, 128.5, 38.3), true, 'un «Sokcho» es del Norte en 1950')
  assert.deepEqual(n50.correcciones, ['corea-paralelo-38'])
  const s54 = en54.find(r => r.p.gwcode === 732)!
  assert.equal(s54.desde, '1953-07-27')
  assert.equal(en(s54.geometry, 125, 37.9), false, 'en 1954, la línea de demarcación')
  assert.equal(en(s54.geometry, 128.5, 38.3), true)
})

test('correcciones: Vietnam sin partir hasta Ginebra y Petsamo de ida y vuelta', () => {
  const viet = [
    R(815, '1893-10-03', '1954-04-30', [cuadro(102, 8, 109, 23)]),
    R(816, '1954-05-01', '1975-04-30', [[[102, 17], [109, 17], [109, 23], [102, 23], [102, 17]]]),
    R(817, '1954-05-01', '1975-04-30', [[[102, 8], [109, 8], [109, 17], [102, 17], [102, 8]]]),
  ]
  const v = C.aplicarCorrecciones(viet, C.CORRECCIONES_HISTORIA.filter(c => c.id === 'vietnam-ginebra-1954')).rasgos as Rasgo[]
  const el54 = v.filter(r => r.desde <= '1954-07-01' && '1954-07-01' <= r.hasta)
  assert.equal(el54.length, 1)
  assert.equal(el54[0].p.gwcode, 815)
  assert.equal(el54[0].tipo_forzado, 'estado')
  assert.equal(v.find(r => r.p.gwcode === 816)!.desde, '1954-07-21')

  // Finlandia 1917–1940 con «Petsamo» (al norte de 68.5) y desde 1940 sin él; Rusia lo tiene desde 1940.
  const fin17: Pt[] = [[20, 60], [30, 60], [30, 68], [32, 68], [32, 70], [28, 70], [28, 69], [20, 69], [20, 60]]
  const fin40: Pt[] = [[20, 60], [30, 60], [30, 68], [30, 69], [28, 69], [20, 69], [20, 60]]
  const rus17: Pt[] = [[30, 50], [40, 50], [40, 72], [32, 72], [32, 70], [32, 68], [30, 68], [30, 60], [30, 50]]
  const rus40: Pt[] = [[30, 50], [40, 50], [40, 72], [32, 72], [32, 70], [28, 70], [28, 69], [30, 69], [30, 68], [30, 60], [30, 50]]
  const finrus = [
    R(375, '1917-12-06', '1940-03-11', [fin17]), R(375, '1940-03-12', '2019-12-31', [fin40]),
    R(365, '1886-01-01', '1940-03-11', [rus17]), R(365, '1940-03-12', '2019-12-31', [rus40]),
  ]
  const f = C.aplicarCorrecciones(finrus, C.CORRECCIONES_HISTORIA.filter(c => c.id.startsWith('petsamo'))).rasgos as Rasgo[]
  const duenio = (anio: number) => f.filter(r => r.desde <= `${anio}-07-01` && `${anio}-07-01` <= r.hasta && en(r.geometry, 31, 69.5)).map(r => r.p.gwcode)
  assert.deepEqual(duenio(1919), [365])
  assert.deepEqual(duenio(1930), [375])
  assert.deepEqual(duenio(1942), [375])
  assert.deepEqual(duenio(1950), [365])
  const fin42 = f.find(r => r.p.gwcode === 375 && r.desde <= '1942-07-01' && '1942-07-01' <= r.hasta)!
  assert.equal(fin42.geometry.type, 'Polygon', 'Petsamo se une a Finlandia sin dejar el borde de 1940 adentro')
})

test('correcciones: notas visibles y cada corrección trae su fuente', () => {
  assert.ok(C.notasDe(732, '1950-07-01').some(n => n.texto.includes('25 jun 1950')))
  assert.equal(C.notasDe(732, '1955-07-01').length, 0)
  assert.ok(C.notasDe(815, '1950-07-01').some(n => n.texto.includes('República Democrática de Vietnam')))
  for (const c of C.CORRECCIONES_HISTORIA) {
    assert.ok(c.antes && c.despues, c.id)
    assert.ok(c.fuentes.length && c.fuentes.every(f => /^https:\/\//.test(f.url) && f.consultado === '2026-12-02'), c.id)
  }
  for (const c of C.CIUDADES_RENOMBRADAS) assert.ok(/^https:\/\//.test(c.fuente.url), c.nombre_ne)
  assert.ok(C.PENDIENTES.length >= 3)
})

test('hoy: Astana y los renombres oficiales; los exónimos españoles se quedan', () => {
  const astana = C.renombrarCiudad({ nombre: 'Nur-Sultan', nombre_en: 'Nur-Sultan', nombre_es: 'Nur-Sultán', pais_a3: 'KAZ', region: 'Aqmola' })
  assert.equal(astana.nombre_es, 'Astana')
  assert.equal(astana.nombre_anterior, 'Nur-Sultán')
  assert.match(astana.renombrada.fuente, /^https:\/\/en\.wikipedia\.org\/wiki\/Astana$/)
  const bihar = { nombre: 'Aurangabad', nombre_en: 'Aurangabad', nombre_es: 'Aurangabad', pais_a3: 'IND', region: 'Bihar' }
  assert.equal(C.renombrarCiudad(bihar), bihar, 'solo la de Maharashtra cambió de nombre')
  const bombay = { nombre: 'Mumbai', nombre_en: 'Mumbai', nombre_es: 'Bombay', pais_a3: 'IND', region: 'Maharashtra' }
  assert.equal(C.renombrarCiudad(bombay), bombay)
})

test('hoy: un estado no se rotula después que una dependencia menor de su subregión', () => {
  const { paises, cambios } = C.etiquetasSoberanas([
    { nombre_es: 'Puerto Rico', tipo: 'dependencia', subregion: 'Caribbean', poblacion: 3.2e6, min_etiqueta: 3 },
    { nombre_es: 'Haití', tipo: 'estado', subregion: 'Caribbean', poblacion: 11e6, min_etiqueta: 4 },
    { nombre_es: 'Dominica', tipo: 'estado', subregion: 'Caribbean', poblacion: 7e4, min_etiqueta: 4 },
    { nombre_es: 'Francia', tipo: 'estado', subregion: 'Western Europe', poblacion: 6.7e7, min_etiqueta: 1.7 },
  ])
  assert.equal(paises[1].min_etiqueta, 3)
  assert.equal(paises[1].min_etiqueta_ne, 4)
  assert.equal(paises[2].min_etiqueta, 4, 'Dominica tiene menos gente que Puerto Rico: no se adelanta')
  assert.equal(paises[3].min_etiqueta, 1.7)
  assert.equal(cambios.length, 1)
})
