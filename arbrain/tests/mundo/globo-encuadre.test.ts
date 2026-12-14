// Ronda 2 del globo: los nombres respetan la interfaz y los bordes, el planeta manda en el panel angosto, y la transición
// pide también lo que el globo esconde tras el horizonte.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { candidatosPaises, candidatosFisicos, colocar, sinRepetidos, ordenarCandidatos, tamanoLetra, type Proyector } from '../../src/features/mundo/etiquetas'
import { zoomGloboEntero, radioDisco, FOV_MAPLIBRE, instalarCobertura, ajustarPlano } from '../../src/features/mundo/transicion'
import type { Pais, Fisico } from '../../src/features/mundo/lugares'

const pais = (clave: string, corto: string, lon: number, lat: number, km2: number): Pais => ({
  clave, nombre: corto, corto, dependencia: false, nombreEn: null, iso3: clave, lon, lat, caja: [lon - 1, lat - 1, lon + 1, lat + 1], km2,
  tipo: 'estado', desde: null, hasta: null, zoomEtiqueta: null,
})
const plano = (zoom: number, ancho = 1000, alto = 600): Proyector => ({ ancho, alto, zoom, proyectar: (lon, lat) => ({ x: lon * 10, y: 300 - lat * 10, borde: 0 }) })

test('vetadas: bajo la cabecera no se rotula, ni siquiera lo iluminado', () => {
  const ps = [pais('MNG', 'Mongolia', 20, 25, 1.5e6), pais('KOR', 'Corea del Sur', 60, 0, 1e5)]
  const cabecera = { x: 100, y: 40, w: 200, h: 40 }
  const libre = colocar(candidatosPaises(ps, new Set()), plano(4), { hayLuz: false })
  assert.ok(libre.some(o => o.c.texto === 'Mongolia'))
  const r = colocar(candidatosPaises(ps, new Set(['MNG'])), plano(4), { hayLuz: true, vetadas: [cabecera] })
  assert.deepEqual(r.map(o => o.c.texto), ['Corea del Sur'])
})

test('bordes: un nombre cortado no se pinta; lo iluminado se recorre hacia adentro', () => {
  const ps = [pais('USA', 'Estados Unidos', 1, 10, 9.8e6)]
  assert.deepEqual(colocar(candidatosPaises(ps, new Set()), plano(2), { hayLuz: false }), [], 'a 10 px del borde, su nombre se saldría')
  const [o] = colocar(candidatosPaises(ps, new Set(['USA'])), plano(2), { hayLuz: true })
  assert.ok(o && o.x >= 4, 'iluminado: entra entero')
})

test('sinRepetidos: el archipiélago «Japón» no se dice junto al país Japón; ordenar una vez da lo mismo', () => {
  const fs: Fisico[] = [{ nombre: 'Japón', nombreEn: null, tipo: 'isla', lon: 138, lat: 36, caja: null, rango: 2, agua: false, zoomMin: 3 },
    { nombre: 'mar del Japón', nombreEn: null, tipo: 'mar', lon: 135, lat: 40, caja: null, rango: 1, agua: true, zoomMin: 2 }]
  const cands = sinRepetidos([...candidatosPaises([pais('JPN', 'Japón', 30, 10, 3.8e5)], new Set()), ...candidatosFisicos(fs)])
  assert.deepEqual(cands.map(c => c.texto).sort(), ['Japón', 'mar del Japón'])
  assert.equal(cands.filter(c => c.texto === 'Japón').length, 1)
  const ps = [pais('A', 'Grande', 30, 10, 5e6), pais('B', 'Chico', 30.5, 10, 2e6), pais('C', 'Otro', 60, 10, 3e6)]
  const a = colocar(candidatosPaises(ps, new Set()), plano(4), { hayLuz: false }).map(o => o.c.id)
  const b = colocar(ordenarCandidatos(candidatosPaises(ps, new Set())), plano(4), { hayLuz: false, ordenados: true }).map(o => o.c.id)
  assert.deepEqual(a, b)
})

test('la letra crece en medios puntos (cada nombre se dibuja pocas veces al acercarse)', () => {
  const [c] = candidatosPaises([pais('RUS', 'Rusia', 0, 0, 17e6)], new Set())
  for (const z of [1, 1.37, 2.9, 4.444, 6]) assert.equal(tamanoLetra(c, z) * 2 % 1, 0)
})

test('el panel angosto: el disco del planeta (con su perspectiva) toca los dos bordes', () => {
  for (const [ancho, alto, lat] of [[519, 760, 18], [520, 700, 0], [519, 760, 45]] as const) {
    const z = zoomGloboEntero(ancho, alto, 918, lat)
    const mundo = 512 * 2 ** z
    const D = 918 / 2 / Math.tan(FOV_MAPLIBRE / 2 * Math.PI / 180)
    assert.ok(Math.abs(radioDisco(mundo, lat, D) - ancho / 2) < 0.5, `${ancho}×${alto} a ${lat}°`)
  }
  // En un lienzo ancho manda el alto libre.
  const z = zoomGloboEntero(1700, 1200, 1440, 0), D = 1440 / 2 / Math.tan(FOV_MAPLIBRE / 2 * Math.PI / 180)
  assert.ok(Math.abs(radioDisco(512 * 2 ** z, 0, D) - 1200 * 0.44) < 0.5)
})

test('cobertura: a media transición sin horizonte (carga la cara de atrás); quieto, la de MapLibre', () => {
  const llamadas: unknown[][] = []
  class Frustum { static fromInvProjectionMatrix(...a: unknown[]) { llamadas.push(a); return new Frustum() } }
  const propio = new Frustum(), plano0 = [0, 0, 1, 0]
  const inv = Float64Array.from({ length: 16 }, (_, i) => i + 1)
  const tr = { getCameraFrustum: () => propio, getClippingPlane: () => plano0, _verticalPerspectiveTransform: { _globeViewProjMatrixNoCorrectionInverted: inv } }
  const estado = { g: 1 }
  assert.equal(instalarCobertura({ transform: tr } as never, estado), true)
  assert.equal(tr.getClippingPlane(), plano0); assert.equal(tr.getCameraFrustum(), propio)
  estado.g = 0.5
  assert.equal(tr.getClippingPlane(), null)
  const f = tr.getCameraFrustum()
  assert.ok(f instanceof Frustum && f !== propio)
  const [m, , , horizonte, invertido] = llamadas[0] as [Float64Array, number, number, unknown, boolean]
  assert.deepEqual([...m.slice(8, 12)], [-9, -10, -11, -12], 'la z volteada, como la arma MapLibre')
  assert.equal(horizonte, undefined); assert.equal(invertido, true)
  tr.getCameraFrustum()
  assert.equal(llamadas.length, 1, 'misma matriz, mismo frustum (no se rehace en cada consulta)')
  estado.g = 0
  assert.equal(tr.getCameraFrustum(), propio)
  assert.equal(instalarCobertura({} as never, estado), false, 'sin el detalle interno, no hace nada')
})

test('ajustarPlano: la cámara queda donde MapLibre de verdad pinta el plano', () => {
  let saltos: unknown[] = []
  const mapa = { transform: { _mercatorTransform: { center: { lng: -32, lat: 0 }, zoom: 0.94 } }, getCenter: () => ({ lng: -32, lat: 18 }), getZoom: () => 0.9, jumpTo: (o: unknown) => saltos.push(o) }
  assert.equal(ajustarPlano(mapa as never), true)
  assert.deepEqual(saltos, [{ center: [-32, 0], zoom: 0.94 }])
  saltos = []
  const igual = { ...mapa, getCenter: () => ({ lng: -32, lat: 0 }), getZoom: () => 0.94, jumpTo: (o: unknown) => saltos.push(o) }
  assert.equal(ajustarPlano(igual as never), false); assert.deepEqual(saltos, [])
})
