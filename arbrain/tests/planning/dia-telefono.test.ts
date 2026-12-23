import test from 'node:test'
import assert from 'node:assert/strict'
import { HORA_ESTIRADA_MAX, REINTENTOS_LECTURA_MS, esperaReintento, objetivoVacio, pxHoraEstirada } from '../../src/features/planning/dia-telefono'

// 20 dic 2026, Daniel (capturas del iPhone): hueco muerto bajo las 22 h, «No se pudo leer el objetivo» con la agenda
// todavía leyendo, y refrescos fallidos sin decir qué se veía.

test('las horas se reparten en el alto real: sin hueco, sin comprimir y sin exagerar', () => {
  // iPhone 393×852: bajo la franja HOY quedan ~620 px para 17 horas (05 a 22). A 30 px eran 510: 110 px de hueco.
  const px = pxHoraEstirada(620, 17, 30)
  assert.ok(px > 30 && px * 17 + 14 <= 620, `llena sin pasarse (${px})`)
  assert.ok(620 - (px * 17 + 14) < 17, 'el hueco que queda es menor a un renglón')
  assert.equal(pxHoraEstirada(400, 17, 30), 30, 'pantalla corta: nunca se comprime, se desplaza como antes')
  assert.equal(pxHoraEstirada(620, 19, 30), 31.8, 'un evento a las 23 h alarga el tramo y sigue entero')
  assert.equal(pxHoraEstirada(2000, 17, 30), HORA_ESTIRADA_MAX)
  assert.equal(pxHoraEstirada(0, 17, 30), 30, 'sin medida: el alto normal')
})

test('el error del objetivo no se declara mientras la agenda sigue leyendo', () => {
  assert.equal(objetivoVacio({ hayDatos: false, errorObjetivo: true, agendaPendiente: true }), 'leyendo')
  assert.equal(objetivoVacio({ hayDatos: false, errorObjetivo: true, agendaPendiente: false }), 'error')
  assert.equal(objetivoVacio({ hayDatos: false, errorObjetivo: false, agendaPendiente: true }), 'leyendo')
  assert.equal(objetivoVacio({ hayDatos: true, errorObjetivo: false, agendaPendiente: false }), 'sin-objetivo', 'leído y vacío no es error')
})

test('una lectura fallida se reintenta dos veces y luego cede al sondeo normal', () => {
  assert.deepEqual([1, 2, 3, 9].map(esperaReintento), [REINTENTOS_LECTURA_MS[0], REINTENTOS_LECTURA_MS[1], null, null])
  assert.equal(esperaReintento(0), null)
})
