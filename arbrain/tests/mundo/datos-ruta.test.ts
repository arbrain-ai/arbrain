import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { resolverRuta } from '../../src/lib/mundo/datos'

// La ruta /api/mundo/[...ruta] sirve datos abiertos del disco del Studio: nunca sale de su carpeta ni sirve otra cosa.
const RAIZ = '/tmp/mundo-prueba'

test('resuelve rutas de datos dentro de la carpeta', () => {
  assert.equal(resolverRuta(['manifiesto.json'], RAIZ), path.resolve(RAIZ, 'manifiesto.json'))
  assert.equal(resolverRuta(['dem', '3', '4', '2.png'], RAIZ), path.resolve(RAIZ, 'dem/3/4/2.png'))
  assert.equal(resolverRuta(['glifos', 'Noto Sans Regular', '0-255.pbf'], RAIZ), path.resolve(RAIZ, 'glifos/Noto Sans Regular/0-255.pbf'))
})

test('rechaza escapes, ocultos y extensiones que no son datos', () => {
  for (const partes of [[], ['..', 'x.json'], ['a', '..', '..', 'x.json'], ['.env'], ['a/b.json'], ['x.ts'], ['x'], ['a\0.json'], ['']])
    assert.equal(resolverRuta(partes, RAIZ), null, JSON.stringify(partes))
})
