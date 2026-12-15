// El PATH de la unidad de arranque automático no lleva /usr/bin ni /bin en Windows, donde cuelgan de la
// raíz del disco y cualquier usuario puede crear esas carpetas.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathDeArranque } from '../../scripts/servidor/path-arranque.mjs'

test('Windows: solo la carpeta del Node que corre', () => {
  const p = pathDeArranque('win32', 'C:\\Program Files\\nodejs\\node.exe')
  assert.equal(p, 'C:\\Program Files\\nodejs')
  assert.doesNotMatch(p, /usr|[\\/]bin|sbin/)
})

test('macOS y Linux conservan los directorios de siempre', () => {
  assert.equal(pathDeArranque('darwin', '/opt/n/bin/node'), '/opt/n/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin')
  assert.equal(pathDeArranque('linux', '/opt/n/bin/node'), '/opt/n/bin:/usr/bin:/bin:/usr/sbin:/sbin')
})

test('servidor.mjs arma el PATH de la unidad con esa función y no con una lista propia', () => {
  const fuente = readFileSync(join(import.meta.dirname, '..', '..', 'scripts', 'servidor.mjs'), 'utf8')
  assert.match(fuente, /pathDeArranque\(process\.platform, process\.execPath\)/)
  assert.doesNotMatch(fuente, /'\/usr\/bin', '\/bin'/)
})
