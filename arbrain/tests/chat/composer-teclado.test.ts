import test from 'node:test'
import assert from 'node:assert/strict'
import { capConTeclado, composerInputCap, hayTecladoEnPantalla } from '../../src/features/chat/lib/composer-size'

// 20 dic 2026, Daniel: «dar prioridad al texto en escritura». Con el teclado en pantalla la caja crece hasta ~60 % del
// alto libre; antes topaba en ~34 % menos adjuntos y mandos (dos renglones con tres imágenes).
test('con teclado la caja entera usa hasta ~60 % del alto libre y el texto se queda con lo que no es fijo', () => {
  // iPhone 393×852 con teclado: quedan ~430 px. Tres imágenes en carril (48) + mandos (56) = 104 fijos.
  const cap = capConTeclado(430, 104, 24, 8)
  assert.equal(cap, 154)
  assert.ok(cap + 104 <= 430 * .6 + 1)
  assert.ok(cap >= 6 * 24, 'al menos seis renglones con tres adjuntos; antes eran dos')
  assert.ok(cap > Math.min(composerInputCap(430, true), Math.floor(430 * .34 - 104)))
  assert.equal(capConTeclado(300, 290), 56, 'nunca menos de dos renglones')
  assert.equal(capConTeclado(180, 115), 32, 'horizontal con teclado: un renglón para que la caja quepa')
})

test('teclado en pantalla: solo táctil y con recorte real del alto', () => {
  assert.equal(hayTecladoEnPantalla(852, 430, true), true)
  assert.equal(hayTecladoEnPantalla(852, 852, true), false, 'teclado externo: el alto no cambia')
  assert.equal(hayTecladoEnPantalla(900, 500, false), false, 'escritorio')
  assert.equal(hayTecladoEnPantalla(852, 780, true), false, 'barra de accesorios o zoom, no teclado')
})
