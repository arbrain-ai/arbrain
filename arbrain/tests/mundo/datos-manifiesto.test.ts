import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { DIR_MUNDO, resolverRuta } from '../../src/lib/mundo/datos'
import * as L from '../../scripts/mundo/lib.mjs'

// El manifiesto REAL del disco (si este equipo ya corrió arbrain/scripts/mundo/descargar.mjs) cumple el contrato y cada
// URL que anuncia la sirve /api/mundo; lo crudo (.fuentes) y las herramientas (.herramientas) nunca se sirven.

test('la ruta no sirve las carpetas internas del nodo DATOS', () => {
  const raiz = '/tmp/mundo-prueba'
  assert.equal(resolverRuta(['.fuentes', 'cshapes-2.0', 'CShapes-2.0.geojson'], raiz), null)
  assert.equal(resolverRuta(['.herramientas', 'node', 'package.json'], raiz), null)
  assert.equal(resolverRuta(['vectores', '.sello.json'], raiz), null)
  assert.equal(resolverRuta(['historia', '1950.geojson'], raiz), path.resolve(raiz, 'historia/1950.geojson'))
  assert.equal(resolverRuta(['vectores', 'fisico-areas.geojson'], raiz), path.resolve(raiz, 'vectores/fisico-areas.geojson'))
})

const MF = path.join(DIR_MUNDO(), 'manifiesto.json')
test('manifiesto del disco: cumple el CONTRATO §1 y sus URL se resuelven', { skip: !existsSync(MF) && 'sin datos en este equipo' }, () => {
  const m = JSON.parse(readFileSync(MF, 'utf8'))
  assert.deepEqual(L.validarManifiesto(m), [])
  const urls = [
    ...Object.values(m.vectores ?? {}).map(v => (v as { url: string }).url),
    m.relieve?.teselas.replace('{z}/{x}/{y}', '0/0/0'),
    m.historia?.url.replace('{anio}', String(m.historia.rango[0])),
  ].filter(Boolean) as string[]
  for (const u of urls) {
    const archivo = resolverRuta(L.rutaDeURL(u).split('/'))
    assert.ok(archivo, `la ruta no resuelve ${u}`)
    assert.ok(existsSync(archivo!), `falta en disco ${u}`)
  }
})
