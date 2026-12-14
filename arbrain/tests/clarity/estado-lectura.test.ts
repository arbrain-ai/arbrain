// 24 nov 2026, Daniel a las 09:20: la pestaña Ideas se quedó para siempre en «Leyendo…». La pantalla decía «leyendo»
// con `!data`, así que un pedido que falló (el Studio no contestó a tiempo) se veía igual que uno en vuelo y nada lo
// volvía a pedir. Fija que un fallo es «error» (no «leyendo»), que se reintenta sin rendirse y que el motivo se dice.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { estadoLectura, esperaReintento, motivoLectura } from '../../src/features/clarity/estado-lectura'

test('un pedido que falló sin datos es «error», no «leyendo» para siempre', () => {
  assert.equal(estadoLectura({ conDueno: true, data: null, error: 'Fetch is aborted', loading: false }), 'error')
  assert.equal(estadoLectura({ conDueno: true, data: null, error: null, loading: true }), 'leyendo')
  // reintentando: vuelve a «leyendo» mientras el pedido nuevo está en vuelo
  assert.equal(estadoLectura({ conDueno: true, data: null, error: null, loading: true }), 'leyendo')
  // con datos (aunque el refresco falle) manda lo que ya hay
  assert.equal(estadoLectura({ conDueno: true, data: { ideas: [] }, error: 'x', loading: false }), 'lista')
  // sin perfil no se pide nada: no es un pedido colgado
  assert.equal(estadoLectura({ conDueno: false, data: null, error: null, loading: false }), 'sin-dueno')
})

test('reintenta rápido al principio y luego cada minuto, sin rendirse', () => {
  assert.deepEqual([0, 1, 2, 3, 9, 50].map(esperaReintento), [3000, 10000, 30000, 60000, 60000, 60000])
})

test('el motivo de un fallo de red se dice en palabras (WebKit y Chromium)', () => {
  assert.equal(motivoLectura('Fetch is aborted'), 'El Studio no contestó a tiempo.')
  assert.equal(motivoLectura('The operation timed out.'), 'El Studio no contestó a tiempo.')
  assert.equal(motivoLectura('signal timed out'), 'El Studio no contestó a tiempo.')
  assert.equal(motivoLectura('Load failed'), 'Sin conexión con el Studio.')
  assert.equal(motivoLectura('Failed to fetch'), 'Sin conexión con el Studio.')
  assert.equal(motivoLectura('Esta sección es personal.'), 'Esta sección es personal.')
  assert.equal(motivoLectura(null), 'No se pudo leer.')
})
