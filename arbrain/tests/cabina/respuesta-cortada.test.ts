/**
 * El chat del iPhone se caía sin señal (25 nov 2026, 31 caídas desde el 29 oct): `TypeError: undefined is not an object
 * (evaluating 'e.terminales.filter')`. Con la red cayéndose, los encabezados llegaban con 200 y el cuerpo se cortaba;
 * `datos.ts` cambiaba el cuerpo ilegible por `{}` y lo guardaba como lectura buena, y `trabajandoAhora` (botón del
 * panel) tronaba. Además, «Recargar» sin red borraba el service worker y la app ya no podía volver a pintar.
 */
import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { fuenteFresca } from '../../src/features/cabina/datos'
import { trabajandoAhora, trabajandoEn, type Trabajos } from '../../src/features/cabina/trabajos-modelo'
import { cachesQueSeVan } from '../../src/lib/estado-local'

test('un cuerpo cortado con 200 no se guarda como lectura buena', async () => {
  const real = globalThis.fetch
  const url = '/api/cabina/trabajos?lineas=91'
  try {
    globalThis.fetch = (async () => new Response('{"terminales":[{"id":1,', { status: 200 })) as typeof fetch
    assert.equal(await fuenteFresca(url, 0), undefined)
  } finally { globalThis.fetch = real }
})

test('una lectura buena sigue entrando', async () => {
  const real = globalThis.fetch
  try {
    globalThis.fetch = (async () => Response.json({ terminales: [], internas: [] })) as typeof fetch
    assert.deepEqual(await fuenteFresca('/api/cabina/trabajos?lineas=92', 0), { terminales: [], internas: [] })
  } finally { globalThis.fetch = real }
})

test('el modelo aguanta una lectura sin terminales', () => {
  const rara = {} as unknown as Trabajos
  assert.deepEqual(trabajandoAhora(rara), { agentes: 0, procesos: 0, total: 0 })
  assert.equal(trabajandoEn(rara, 'abc'), 0)
})

test('limpiar conserva la caché de estáticos (chunks con hash y avatares 3D)', () => {
  assert.deepEqual(cachesQueSeVan(['mc-sw-v18', 'mc-pages-v16', 'mc-push-prefetch-v1']), ['mc-pages-v16', 'mc-push-prefetch-v1'])
})
