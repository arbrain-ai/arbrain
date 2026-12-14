import test from 'node:test'
import assert from 'node:assert/strict'
import { ANCHO_SOLO_ICONO, anchoConNombre, anchoMinimoIconos, estimarTexto, modoPestanas } from '../../src/features/cabina/panel/taller-pestanas-modo'

// La barra del Taller vive con 14 px de aire a cada lado del panel (.taller > .segmentos: 100% - 28px).
const barra = (panel: number) => panel - 28
const nombres = (lista: string[]) => lista.map(estimarTexto)
const DUENO = ['Agentes', 'Historia', 'Rutinas', 'Memoria', 'Computadora']
const ALUMNO = ['Tu primer día', 'Agentes', 'Rutinas', 'Memoria', 'Computadora']

test('a ancho holgado cada pestaña dice su nombre completo', () => {
  assert.equal(modoPestanas(barra(640), nombres(DUENO)), 'nombres')
  assert.equal(modoPestanas(barra(760), nombres(ALUMNO)), 'nombres')
})

test('si los nombres no caben enteros, solo íconos (nunca «Age… His…»)', () => {
  assert.equal(modoPestanas(barra(420), nombres(DUENO)), 'iconos')
  assert.equal(modoPestanas(barra(320), nombres(DUENO)), 'iconos')
  // El caso de la captura: a ~470 px de panel los cinco nombres ya no caben y antes se cortaban.
  assert.equal(modoPestanas(barra(470), nombres(DUENO)), 'iconos')
})

test('la frontera es exacta: un píxel menos de lo que piden los nombres pasa a íconos', () => {
  const t = nombres(DUENO)
  let limite = 0
  for (let w = 200; w <= 900; w++) if (modoPestanas(w, t) === 'nombres') { limite = w; break }
  assert.ok(limite > 0)
  assert.equal(modoPestanas(limite - 1, t), 'iconos')
  // Y es monótona: más ancho nunca quita nombres.
  for (let w = limite; w <= 900; w++) assert.equal(modoPestanas(w, t), 'nombres')
})

test('la cuenta de agentes trabajando cuenta en el ancho del nombre', () => {
  const t = nombres(DUENO)
  let limite = 0
  for (let w = 200; w <= 900; w++) if (modoPestanas(w, t) === 'nombres') { limite = w; break }
  const conCuenta = [t[0] + estimarTexto('12') + 5, ...t.slice(1)]
  assert.equal(modoPestanas(limite, conCuenta), 'iconos')
})

test('en solo íconos, la pestaña activa con su nombre cabe en el panel más angosto (320 px)', () => {
  for (const lista of [DUENO, ALUMNO]) {
    const t = nombres(lista)
    for (let activa = 0; activa < t.length; activa++) assert.ok(anchoMinimoIconos(t, activa) <= barra(320), `${lista[activa]} activa no cabe a 320`)
  }
})

test('sin medidas todavía, no se esconde nada', () => {
  assert.equal(modoPestanas(0, nombres(DUENO)), 'nombres')
  assert.equal(modoPestanas(400, []), 'nombres')
  assert.ok(ANCHO_SOLO_ICONO < anchoConNombre(0))
})
