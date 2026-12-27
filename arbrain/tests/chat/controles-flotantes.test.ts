import test from 'node:test'
import assert from 'node:assert/strict'
import { INICIAL, UMBRAL_PX, alDesplazar, alEscribir, type EstadoControles } from '../../src/features/chat/lib/controles-flotantes'

// 20 dic 2026, Daniel: «una interfaz inteligente sabe cuándo desaparecer». Los controles del chat en el teléfono ceden el
// espacio al leer hacia abajo y al escribir, y vuelven al subir, en los extremos del hilo y al soltar la caja.
const MAX = 4000
const mover = (e: EstadoControles, tops: number[], escribiendo = false) => tops.reduce((s, top) => alDesplazar(s, { top, max: MAX, escribiendo }), e)

test('leer hacia abajo cede el espacio solo tras un recorrido real, no por un roce', () => {
  const medio = { visibles: true, top: 1000, acumulado: 0 }
  assert.equal(mover(medio, [1010]).visibles, true, 'un roce de 10 px no los mueve')
  assert.equal(mover(medio, [1010, 1020, 1000 + UMBRAL_PX]).visibles, false)
})

test('subir un poco los devuelve; el rebote corto no', () => {
  const cedidos = { visibles: false, top: 2000, acumulado: 0 }
  assert.equal(mover(cedidos, [1990]).visibles, false)
  assert.equal(mover(cedidos, [1990, 1980, 2000 - UMBRAL_PX]).visibles, true)
  assert.equal(mover(cedidos, [1990, 2005, 1995]).visibles, false, 'cambiar de sentido reinicia la cuenta')
})

test('en los extremos del hilo se ven: el principio, y el final también mientras la respuesta llega', () => {
  const cedidos = { visibles: false, top: 2000, acumulado: 0 }
  assert.equal(mover(cedidos, [3000, MAX - 4]).visibles, true, 'al final, en reposo o pegado al streaming')
  assert.equal(mover(cedidos, [10]).visibles, true)
  assert.equal(alDesplazar(INICIAL, { top: 0, max: 0, escribiendo: false }).visibles, true, 'hilo corto: nada que ceder')
})

test('al escribir ceden y el reacomodo de la caja no los trae; subir a propósito sí, y soltar la caja también', () => {
  let e = alEscribir({ visibles: true, top: MAX, acumulado: 0 }, true)
  assert.equal(e.visibles, false)
  e = mover(e, [MAX - 6, MAX], true)
  assert.equal(e.visibles, false, 'la caja creció y el hilo siguió pegado abajo')
  assert.equal(mover(e, [MAX - 20, MAX - 60], true).visibles, true, 'subió a leer con el teclado abierto')
  assert.equal(alEscribir(e, false).visibles, true)
})

test('un desplazamiento que viene del acomodo (cambió el alto del hilo: teclado, aviso, caja) no esconde ni muestra', () => {
  const e = { visibles: true, top: 1000, acumulado: 0, alto: 600 }
  const acomodo = alDesplazar(e, { top: 1060, max: MAX, alto: 560, escribiendo: false })
  assert.equal(acomodo.visibles, true, 'el aviso de conexión se fue y el hilo se recolocó 60 px')
  assert.equal(alDesplazar(acomodo, { top: 1060 + UMBRAL_PX, max: MAX, alto: 560, escribiendo: false }).visibles, false, 'el dedo después sí cuenta')
})

test('un salto de pantalla en un evento (restaurar posición, ir al final) no es lectura', () => {
  const e = { visibles: true, top: 0, acumulado: 0, alto: 600 }
  assert.equal(alDesplazar(e, { top: 2100, max: MAX, alto: 600, escribiendo: false }).visibles, true)
})
