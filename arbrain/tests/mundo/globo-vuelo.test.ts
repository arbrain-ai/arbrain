// El vuelo sin duración (ronda 3): la llamada real de Levy (docs/builds/2026-12-02-modelo-del-mundo/nodos/levy/llamada-real.md)
// destapó que `flyTo({ duration: undefined })` deja la cámara en NaN: MapLibre convierte la LLAVE si existe
// (`if ('duration' in options) options.duration = +options.duration`). La raíz se arregla en vueloDe: la duración solo viaja
// si es un número finito y positivo.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { aplicarOrden, registrarMapa, vueloDe, _reiniciarRegistro, CAPAS, type EstadoMapa, type MapaMontado, type CapaMundo } from '../../src/features/mundo/control'

/** Lo que hace MapLibre 5.24 con las opciones de flyTo antes de animar (camera.ts › flyTo). */
function comoMapLibre(o: { center: [number, number]; zoom: number; duration?: number }) {
  const opciones: Record<string, unknown> = { speed: 1.2, curve: 1.42, ...o }
  if ('duration' in opciones) opciones.duration = +(opciones.duration as number)
  return opciones
}

test('vueloDe: sin duración no lleva la llave (MapLibre la volvería NaN)', () => {
  for (const duracionMs of [undefined, NaN, Infinity, -5]) {
    const v = vueloDe({ lon: 127.6, lat: 37.9, zoom: 5, duracionMs }, 2)
    assert.equal(v.saltar, false)
    assert.equal('duration' in v.opciones, false, `duracionMs=${duracionMs}`)
    const ml = comoMapLibre(v.opciones)
    assert.equal(Number.isNaN(ml.duration), false, 'la cámara no queda en NaN')
  }
  // El caso que rompió: la llave presente con undefined.
  assert.ok(Number.isNaN(comoMapLibre({ center: [0, 0], zoom: 1, duration: undefined }).duration as number), 'así fallaba')
})

test('vueloDe: con duración la respeta; 0 salta; sin zoom se queda en el actual', () => {
  assert.equal(vueloDe({ lon: 1, lat: 2, duracionMs: 2500 }, 3).opciones.duration, 2500)
  assert.deepEqual(vueloDe({ lon: 1, lat: 2, duracionMs: 0 }, 3), { saltar: true, opciones: { center: [1, 2], zoom: 3 } })
  assert.equal(vueloDe({ lon: 1, lat: 2, zoom: NaN }, 4.5).opciones.zoom, 4.5)
  assert.equal(vueloDe({ lon: 1, lat: 2, zoom: 6 }, 4.5).opciones.zoom, 6)
})

beforeEach(() => _reiniciarRegistro())

test('aplicarOrden volar sin duración: la orden llega sin duración y la cámara de verdad llega', async () => {
  let camara = { lon: -32, lat: 18, zoom: 1.6 }
  const pedidas: unknown[] = []
  const estado = (): EstadoMapa => ({
    donde: 'seccion', modo: '3d', anio: null, centro: { lon: camara.lon, lat: camara.lat }, zoom: camara.zoom, inclinacion: 0, rumbo: 0,
    capas: Object.fromEntries(CAPAS.map(c => [c, true])) as Record<CapaMundo, boolean>, iluminados: [], visibles: { paises: [], ciudades: [] },
  })
  const mapa: MapaMontado = {
    donde: 'seccion', rango: () => [1886, 2019],
    lugares: () => [{ tipo: 'pais', clave: 'KOR', nombre: 'Corea del Sur', nombres: ['Corea del Sur'], lon: 127.8, lat: 36.4, zoom: 5 }],
    // Como Globo.tsx: vueloDe arma las opciones y la «cámara» hace lo que haría MapLibre con ellas.
    volar: async (d) => {
      pedidas.push(d)
      const v = vueloDe(d, camara.zoom)
      const ml = v.saltar ? v.opciones : comoMapLibre(v.opciones)
      if (Number.isNaN(ml.duration)) return
      camara = { lon: v.opciones.center[0], lat: v.opciones.center[1], zoom: v.opciones.zoom }
    },
    ponerAnio: async () => {}, iluminar: () => {}, capas: () => {}, modo: async () => {}, estado,
  }
  registrarMapa(mapa)
  const r = await aplicarOrden({ que: 'volar', lugar: 'Corea del Sur' })
  assert.equal(r.ok, true)
  assert.equal((pedidas[0] as { duracionMs?: number }).duracionMs, undefined, 'Levy no pidió duración')
  assert.deepEqual(r.estado?.centro, { lon: 127.8, lat: 36.4 }, 'la cámara llegó')
  const r2 = await aplicarOrden({ que: 'volar', lon: 121, lat: 23.7, duracionMs: Number.NaN })
  assert.equal(r2.ok, true)
  assert.deepEqual(r2.estado?.centro, { lon: 121, lat: 23.7 })
})
