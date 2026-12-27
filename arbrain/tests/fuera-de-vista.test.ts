import test from 'node:test'
import assert from 'node:assert/strict'
import { cambiaReserva, ESTABLE_MS, listoParaAplazar } from '../src/features/chat/hooks/useFueraDeVista'

test('el eco de la reserva con zoom no encoge cada mensaje en cada medición', () => {
  let reserva = 107.59375
  for (let i = 0; i < 100; i++) {
    const medida = reserva - 1 / 64
    if (cambiaReserva(reserva, medida)) reserva = medida
  }
  assert.equal(reserva, 107.59375)
  assert.equal(cambiaReserva(reserva, reserva + 1 / 32), false)
})

test('la reserva admite cambios fraccionarios reales y conserva su alto al ocultarse', () => {
  assert.equal(cambiaReserva(undefined, 73.578125), true)
  assert.equal(cambiaReserva(73.578125, 0), false)
  assert.equal(cambiaReserva(73.578125, 73.625), true)
  assert.equal(cambiaReserva(1734, 129.25), true)
})

// 11 oct 2026: un mensaje medido antes de tener su contenido final reservaba 129 px para 1734 reales.
test('no se aplaza un mensaje cuyo alto acaba de cambiar', () => {
  assert.equal(listoParaAplazar(1734, ESTABLE_MS - 1, false), false)
  assert.equal(listoParaAplazar(1734, ESTABLE_MS, false), true)
})

test('no se aplaza un mensaje en streaming aunque su alto esté quieto', () => {
  assert.equal(listoParaAplazar(900, ESTABLE_MS * 10, true), false)
})

test('no se aplaza un mensaje sin pintar (alto cero, panel oculto)', () => {
  assert.equal(listoParaAplazar(0, ESTABLE_MS * 10, false), false)
})
