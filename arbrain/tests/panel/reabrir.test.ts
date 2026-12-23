import { beforeEach, test } from 'node:test'
import { strict as assert } from 'node:assert'
import { usePanelFijadas, type Fijada } from '../../src/features/cabina/panel/fijadas'
import { TALLER } from '../../src/features/cabina/panel/pestanas-fuera'

// Reabrir la última pestaña cerrada (22 dic 2026): sin × en la barra, cerrar por error tiene que tener vuelta.
const doc = (id: string, extra: Partial<Fijada> = {}): Fijada => ({ id, input: { vista: 'documento', ruta: `${id}.pdf` }, en: 1, ...extra })
const st = () => usePanelFijadas.getState()
beforeEach(() => usePanelFijadas.setState({ fijadas: [doc('a'), doc('b'), doc('c')], orden: ['a', 'b', 'c'], taller: true, ancladas: [], enVentana: {}, ajenas: [], cerradas: [], activa: 'b', cargado: true }))

test('vuelve a su lugar y a la vista; después de la última, no hay nada que reabrir', () => {
  st().cerrar('b')
  assert.deepEqual(st().orden, ['a', 'c'])
  assert.equal(st().reabrirCerrada(), 'b')
  assert.deepEqual(st().orden, ['a', 'b', 'c'])
  assert.equal(st().activa, 'b')
  assert.equal(st().reabrirCerrada(), null)
})

test('de la más reciente a la más vieja, el Taller incluido', () => {
  st().cerrar('a'); st().cerrar(TALLER); st().cerrar('c')
  assert.equal(st().reabrirCerrada(), 'c')
  assert.equal(st().reabrirCerrada(), TALLER)
  assert.equal(st().taller, true)
  assert.equal(st().reabrirCerrada(), 'a')
  assert.deepEqual(st().orden, ['a', 'b', 'c'])
})

test('una fijada vuelve fijada y primero', () => {
  st().anclar('c', true)
  st().cerrar('c')
  assert.deepEqual(st().ancladas, [])
  st().reabrirCerrada()
  assert.deepEqual(st().ancladas, ['c'])
  assert.deepEqual(st().orden, ['c', 'a', 'b'])
})

test('si ya se abrió otra vez por otro lado, no se duplica', () => {
  st().cerrar('b')
  const id = st().fijar('mano-otra', { vista: 'documento', ruta: 'b.pdf' })
  assert.equal(st().reabrirCerrada(), id)
  assert.equal(st().fijadas.filter(f => f.input.vista === 'documento' && f.input.ruta === 'b.pdf').length, 1)
})

test('lo de Levy que se reabre a mano ya no se cierra solo al cambiar de conversación', () => {
  usePanelFijadas.setState({ fijadas: [doc('a'), doc('b', { deLevy: true, conversacion: 'c1' })], orden: ['a', 'b'] })
  st().cerrar('b'); st().reabrirCerrada(); st().activar('a')
  st().podarConversacion('c2')
  assert.ok(st().orden.includes('b'))
})

test('lo que cierra Levy o la poda no entra: solo lo que cerró la persona', () => {
  st().soltarVista({ vista: 'documento', ruta: 'a.pdf' })
  assert.equal(st().cerradas.length, 0)
  st().cerrar('no-existe')
  assert.equal(st().cerradas.length, 0)
})
