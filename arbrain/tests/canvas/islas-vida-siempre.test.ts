import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { ESQUEMA_RECETA, leerReceta } from '../../src/features/canvas/islas/receta'
import { decidirVida, seLee, vidaSiempre, enPantalla } from '../../src/features/canvas/islas/vida'

// 1 dic 2026 · vida «siempre»: el calendario del mapa v21 es UNA sola interfaz a cualquier zoom. Daniel: «es un poco molesto
// que esté cambiando como parpadeando entre interfaces. Si podemos dejar solo la original te lo agradecería».

const VP = { width: 1920, height: 1080 }
const CAJA = { x: 13250, y: -3300, width: 7500, height: 16000 }   // la caja del calendario en la v21

test('receta · «vida: siempre» se lee; otro valor se reporta en palabras y no se aplica', () => {
  const base = { esquema: ESQUEMA_RECETA, id: 'mi-tiempo', bloques: [{ tipo: 'calendario', fuente: 'agenda' }] }
  const si = leerReceta({ ...base, vida: 'siempre' })
  assert.ok(si.ok && si.receta.vida === 'siempre')
  const sin = leerReceta(base)
  assert.ok(sin.ok && sin.receta.vida === undefined)
  const mal = leerReceta({ ...base, vida: 'a veces' })
  assert.ok(mal.ok && mal.receta.vida === undefined)
  assert.match(mal.errores.join(' '), /«vida» solo puede ser "siempre"/)
})

test('vidaSiempre · de lejos se VE pero no se toca; quieta y legible se toca; en movimiento nunca se toca', () => {
  const lejos = { x: 0, y: 200, zoom: 0.027 }            // el mapa entero
  const cerca = { x: CAJA.x + CAJA.width / 2, y: CAJA.y + CAJA.height / 2, zoom: 0.064 }
  assert.deepEqual(vidaSiempre(CAJA, lejos, VP, false), { visible: true, tocable: false })
  assert.deepEqual(vidaSiempre(CAJA, cerca, VP, false), { visible: true, tocable: true })
  assert.deepEqual(vidaSiempre(CAJA, cerca, VP, true), { visible: true, tocable: false })
  // fuera de la vista: ni se ve ni se toca (se oculta para no costar)
  assert.deepEqual(vidaSiempre(CAJA, { x: -60000, y: 0, zoom: 0.064 }, VP, false), { visible: false, tocable: false })
})

test('seLee · es la misma regla con la que despierta una isla de foto o vida', () => {
  const cam = { x: CAJA.x + CAJA.width / 2, y: CAJA.y + CAJA.height / 2, zoom: 0.064 }
  const d = decidirVida([], [{ id: 'cal', caja: CAJA }], cam, VP, false)
  assert.equal(d.despiertas.includes('cal'), seLee(enPantalla(CAJA, cam, VP), VP))
  const lejos = { x: 0, y: 200, zoom: 0.027 }
  assert.equal(decidirVida([], [{ id: 'cal', caja: CAJA }], lejos, VP, false).despiertas.includes('cal'), seLee(enPantalla(CAJA, lejos, VP), VP))
})
