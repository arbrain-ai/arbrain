// Buscador de canales (24 nov 2026, Daniel: «me encantaría un buscador para poder buscar cualquier canal desde esta
// interfaz… ahora que tengo YouTube bloqueado»). Fija lo que se manda a buscar, las búsquedas recientes y la sección.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { recordarBusqueda, textoValido } from '../../src/features/contenido/buscar-modelo'
import { pestanaDe, tabDe } from '../../src/features/contenido/secciones'

test('se busca con dos letras o más, sin espacios de sobra', () => {
  assert.equal(textoValido('  Santiago   Muñoz '), 'Santiago Muñoz')
  assert.equal(textoValido('@santimunozia'), '@santimunozia')
  assert.equal(textoValido('x'), null)
  assert.equal(textoValido(''), null)
  assert.equal(textoValido(42), null)
  assert.equal(textoValido('a'.repeat(201)), null)
})

test('las recientes: la nueva primero, sin repetir por acento o mayúsculas, hasta 6', () => {
  assert.deepEqual(recordarBusqueda(['Santiago Munoz', 'MKBHD'], 'santiago muñoz'), ['santiago muñoz', 'MKBHD'])
  assert.deepEqual(recordarBusqueda(['a1', 'a2', 'a3', 'a4', 'a5', 'a6'], 'nuevo'), ['nuevo', 'a1', 'a2', 'a3', 'a4', 'a5'])
})

test('«Buscar» es una sección con su dirección', () => {
  assert.equal(pestanaDe('buscar'), 'buscar')
  assert.equal(pestanaDe('search'), 'buscar')
  assert.equal(pestanaDe(tabDe('buscar')), 'buscar')
})
