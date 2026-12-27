// Los controles flotantes no ceden por lo que desplaza la propia app (21 dic 2026). El hilo también baja solo: el lector
// de voz sigue la frase y la app corrige el punto de lectura cuando crece un mensaje de arriba. Antes eso los escondía y
// «Abrir el panel» quedaba sin toque. Las reglas de siempre siguen en tests/chat/controles-flotantes.test.ts.
import test from 'node:test'
import assert from 'node:assert/strict'
import { UMBRAL_PX, alDesplazar, type EstadoControles } from '../../src/features/chat/lib/controles-flotantes'
import { ECO_SCROLL_MS, escritoPorElPrograma, fijarScroll } from '../../src/features/chat/lib/desplazar'

const MAX = 4000
const mover = (e: EstadoControles, tops: number[], programa: boolean, escribiendo = false) =>
  tops.reduce((s, top) => alDesplazar(s, { top, max: MAX, escribiendo, programa }), e)
const medio: EstadoControles = { visibles: true, top: 1000, acumulado: 0 }

test('leer hacia abajo los cede, igual que siempre', () => {
  assert.equal(mover(medio, [1010, 1020, 1000 + UMBRAL_PX], false).visibles, false)
  assert.equal(mover(medio, [1010], false).visibles, true, 'un roce no')
})

test('la app que baja el hilo no los cede: el lector que sigue la voz', () => {
  // Frase a frase, el hilo baja decenas de píxeles sin que nadie lo toque.
  assert.equal(mover(medio, [1040, 1090, 1180, 1400, 2100], true).visibles, true)
})

test('una corrección hacia abajo después de subir no los cede (el caso medido: subir 900 px y +32 px de ajuste)', () => {
  let e = mover(medio, [480, 100], false)
  assert.equal(e.visibles, true)
  e = alDesplazar(e, { top: 132, max: MAX, escribiendo: false, programa: true })
  assert.equal(e.visibles, true)
  assert.equal(alDesplazar(e, { top: 164, max: MAX, escribiendo: false, programa: true }).visibles, true)
})

test('lo que baja la app no se suma al recorrido del dedo', () => {
  // 20 px de la app y luego 20 px del dedo: el dedo aún no recorrió el umbral.
  let e = alDesplazar(medio, { top: 1020, max: MAX, escribiendo: false, programa: true })
  e = alDesplazar(e, { top: 1040, max: MAX, escribiendo: false })
  assert.equal(e.visibles, true)
  assert.equal(alDesplazar(e, { top: 1040 + UMBRAL_PX, max: MAX, escribiendo: false }).visibles, false)
})

test('cedidos se quedan cedidos mientras la app baja, y subir con el dedo los devuelve', () => {
  const cedidos: EstadoControles = { visibles: false, top: 2000, acumulado: 0 }
  assert.equal(mover(cedidos, [2050, 2200], true).visibles, false, 'la app no decide por el dedo')
  assert.equal(mover(cedidos, [1990, 1980, 2000 - UMBRAL_PX], false).visibles, true)
})

test('el final del hilo los muestra también cuando llega la app (la respuesta que crece)', () => {
  const cedidos: EstadoControles = { visibles: false, top: MAX - 60, acumulado: 0 }
  assert.equal(mover(cedidos, [MAX - 40, MAX - 4], true).visibles, true)
  assert.equal(mover(cedidos, [MAX - 40, MAX - 4], true, true).visibles, false, 'salvo que se esté escribiendo: la caja recoloca el hilo')
})

test('subir por programa sigue la regla de siempre', () => {
  const cedidos: EstadoControles = { visibles: false, top: 2000, acumulado: 0 }
  assert.equal(mover(cedidos, [1990, 1980, 2000 - UMBRAL_PX], true).visibles, true)
})

test('fijarScroll deja anotado lo que escribió; otra posición o un eco tardío ya no son suyos', () => {
  const el = { scrollTop: 100, scrollHeight: 5000, clientHeight: 700, querySelectorAll: () => [] } as unknown as HTMLElement
  assert.equal(escritoPorElPrograma(el), false, 'nadie ha escrito todavía')
  fijarScroll(el, 132)
  assert.equal(el.scrollTop, 132)
  assert.equal(escritoPorElPrograma(el), true)
  ;(el as { scrollTop: number }).scrollTop = 190
  assert.equal(escritoPorElPrograma(el), false, 'el dedo lo movió después')
  ;(el as { scrollTop: number }).scrollTop = 132
  assert.equal(escritoPorElPrograma(el, performance.now() + ECO_SCROLL_MS + 50), false, 'el eco caducó')
})

test('el anclaje del navegador (el hilo baja lo mismo que creció el contenido) no los cede', () => {
  // WebKit al 120 %: subí a leer, un mensaje de arriba se materializa 35 px más alto y el navegador baja el hilo 34 px.
  const e: EstadoControles = { visibles: true, top: 3664, acumulado: 0, total: 5180 }
  const s = alDesplazar(e, { top: 3698, max: 4490, escribiendo: false, total: 5215 })
  assert.equal(s.visibles, true)
  assert.equal(s.total, 5215)
  // Y varias seguidas, mientras cargan imágenes.
  assert.equal(alDesplazar(s, { top: 3846, max: 4638, escribiendo: false, total: 5363 }).visibles, true)
})

test('bajar con el dedo mientras llega una respuesta sigue cediendo: el contenido crece por abajo, no lo mismo', () => {
  const e: EstadoControles = { visibles: true, top: 1000, acumulado: 0, total: 5000 }
  // El dedo baja 40 px y la respuesta creció 300 px debajo.
  assert.equal(alDesplazar(e, { top: 1040, max: 4600, escribiendo: false, total: 5300 }).visibles, false)
  // El dedo baja 40 px y nada creció.
  assert.equal(alDesplazar(e, { top: 1040, max: 4300, escribiendo: false, total: 5000 }).visibles, false)
})

test('sin `total` el estado no gana campos: quien no lo manda recibe lo de siempre', () => {
  const s = alDesplazar({ visibles: true, top: 1000, acumulado: 0 }, { top: 1010, max: MAX, escribiendo: false })
  assert.equal('total' in s, false)
})
