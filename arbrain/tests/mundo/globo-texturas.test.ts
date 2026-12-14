// El relieve sin resubir (texturas.ts): la elevación de una tesela se sube a la GPU una vez y otra vez solo si cambió su
// borde (MapLibre lo rellena con la vecina sobre el mismo búfer) o si es otro búfer. Lo demás pasa intacto.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { firmaBorde, envolverTexturas } from '../../src/features/mundo/texturas'

const tesela = (lado: number, relleno = 7) => { const d = new Uint8Array(lado * lado * 4); d.fill(relleno); return d }

test('firmaBorde: cambia con el borde, no con el interior', () => {
  const d = tesela(10)
  const a = firmaBorde(d, 10)
  d[(5 * 10 + 5) * 4] = 99
  assert.equal(firmaBorde(d, 10), a, 'el interior no cuenta (no cambia sobre el mismo búfer)')
  d[(0 * 10 + 3) * 4] = 99
  assert.notEqual(firmaBorde(d, 10), a, 'la fila de arriba sí')
  const b = firmaBorde(d, 10)
  d[(4 * 10 + 9) * 4 + 2] = 42
  assert.notEqual(firmaBorde(d, 10), b, 'la columna derecha también')
  assert.equal(firmaBorde(new Uint8Array(8), 10), -1, 'un búfer corto no se firma')
})

test('envolverTexturas: misma tesela = una subida; borde nuevo, otro búfer, parcial o premultiplicado = sube', () => {
  const subidas: string[] = []
  class Textura { size?: [number, number]; update(img: { width: number; height: number; data: Uint8Array | null }, op?: { premultiply?: boolean } | null, pos?: unknown) { this.size = [img.width, img.height]; subidas.push(pos ? 'parcial' : op?.premultiply === false ? 'dem' : 'otra') } }
  assert.equal(envolverTexturas(Textura.prototype as never), true)
  assert.equal(envolverTexturas(Textura.prototype as never), true, 'dos veces no envuelve dos veces')
  const t = new Textura(), d = tesela(6), img = { width: 6, height: 6, data: d }
  t.update(img, { premultiply: false }); t.update({ ...img }, { premultiply: false }); t.update({ ...img }, { premultiply: false })
  assert.deepEqual(subidas, ['dem'], 'el mismo búfer con el mismo borde no se vuelve a subir')
  d[4] = 200
  t.update({ ...img }, { premultiply: false })
  assert.equal(subidas.length, 2, 'el borde rellenado sí se sube')
  t.update({ width: 6, height: 6, data: tesela(6) }, { premultiply: false })
  assert.equal(subidas.length, 3, 'otro búfer (la textura reciclada para otra tesela) se sube')
  t.update(img, { premultiply: false }, { x: 0, y: 0 }); t.update(img, null); t.update(img, { premultiply: false })
  assert.deepEqual(subidas.slice(3), ['parcial', 'otra', 'dem'], 'lo parcial y lo premultiplicado pasan intactos y olvidan la marca')
})
