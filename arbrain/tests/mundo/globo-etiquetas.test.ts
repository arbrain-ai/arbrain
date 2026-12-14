// Los nombres del globo: qué se rotula, en qué orden y qué cede. Lo iluminado entra siempre y lo demás pasa a penumbra; lo
// que choca no se pinta; lo que está detrás del globo no existe; un microestado espera a que te acerques.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { candidatosPaises, candidatosCiudades, candidatosFisicos, colocar, fuenteDe, type Proyector } from '../../src/features/mundo/etiquetas'
import type { Pais, Ciudad, Fisico } from '../../src/features/mundo/lugares'

const pais = (clave: string, corto: string, lon: number, lat: number, km2: number, extra: Partial<Pais> = {}): Pais => ({
  clave, nombre: corto, corto, dependencia: false, nombreEn: null, iso3: clave, lon, lat, caja: [lon - 1, lat - 1, lon + 1, lat + 1], km2,
  tipo: 'estado', desde: null, hasta: null, zoomEtiqueta: null, ...extra,
})
/** Proyección plana de prueba: 10 px por grado, origen en (0, 0); lo que tenga lon < 0 «está detrás». */
const plano = (zoom: number, ancho = 1000, alto = 600): Proyector => ({
  ancho, alto, zoom, proyectar: (lon, lat) => lon < 0 ? null : { x: lon * 10, y: 300 - lat * 10, borde: 0 },
})

test('países: los grandes desde lejos, el microestado de cerca; lo iluminado siempre', () => {
  const ps = [pais('RUS', 'Rusia', 60, 10, 17e6), pais('AND', 'Andorra', 20, 10, 468), pais('KOR', 'Corea del Sur', 80, 10, 1e5)]
  const lejos = colocar(candidatosPaises(ps, new Set()), plano(1.5), { hayLuz: false })
  assert.deepEqual(lejos.map(o => o.c.texto), ['Rusia'])
  const cerca = colocar(candidatosPaises(ps, new Set()), plano(6), { hayLuz: false })
  assert.deepEqual(cerca.map(o => o.c.texto).sort(), ['Andorra', 'Corea del Sur', 'Rusia'])
  const luz = colocar(candidatosPaises(ps, new Set(['KOR'])), plano(1.5), { hayLuz: true })
  const kor = luz.find(o => o.c.texto === 'Corea del Sur')!
  assert.ok(kor, 'lo iluminado entra aunque su tamaño no alcance a este zoom')
  assert.equal(kor.alfa, 1)
  // Penumbra menos honda desde el 3 dic (0.45 → 0.62: los nombres caían a 2.3:1), pero lo iluminado sigue mandando.
  assert.ok(luz.find(o => o.c.texto === 'Rusia')!.alfa <= 0.65, 'lo demás en penumbra')
  assert.match(kor.fuente, /^700 /)
})

test('colisión: el más importante se queda, el que choca cede; detrás del globo no se pinta', () => {
  const ps = [pais('A', 'Grande', 30, 10, 5e6), pais('B', 'Chico', 30.5, 10, 2e6), pais('C', 'Oculto', -10, 10, 9e6)]
  const r = colocar(candidatosPaises(ps, new Set()), plano(4), { hayLuz: false })
  assert.deepEqual(r.map(o => o.c.texto), ['Grande'])
})

test('colonias en itálica y con su nombre corto; ciudades capitales antes; el agua en serif itálica', () => {
  const [col] = candidatosPaises([pais('Vietnam (Indochina francesa)', 'Vietnam', 106, 16, 3.3e5, { dependencia: true })], new Set())
  assert.equal(col.texto, 'Vietnam')
  assert.match(fuenteDe(col, 12), /^italic /)
  const cs: Ciudad[] = [
    { nombre: 'Busan', nombreEn: null, lon: 129, lat: 35, poblacion: 3.4e6, rango: 2, capital: false, zoomMin: 3 },
    { nombre: 'Seúl', nombreEn: 'Seoul', lon: 127, lat: 37.5, poblacion: 9.9e6, rango: 1, capital: true, zoomMin: 1.7 },
  ]
  const cc = candidatosCiudades(cs)
  assert.ok(cc.find(c => c.texto === 'Seúl')!.prioridad > cc.find(c => c.texto === 'Busan')!.prioridad)
  assert.ok(cc.find(c => c.texto === 'Seúl')!.desde < cc.find(c => c.texto === 'Busan')!.desde)
  const fs: Fisico[] = [
    { nombre: 'océano Pacífico', nombreEn: null, tipo: 'oceano', lon: -150, lat: 0, caja: null, rango: 0, agua: true, zoomMin: 0 },
    { nombre: 'América del Sur', nombreEn: null, tipo: 'continente', lon: -60, lat: -15, caja: null, rango: 0, agua: false, zoomMin: 0 },
  ]
  const cf = candidatosFisicos(fs)
  assert.deepEqual(cf.map(c => c.texto), ['océano Pacífico'], 'los continentes no se rotulan')
  assert.match(fuenteDe(cf[0], 12), /^italic .*serif/i)
})
