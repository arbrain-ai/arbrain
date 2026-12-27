import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appManos, manosListas, RUTAS_PROGRAMA } from '../../scripts/servidor/programa.mjs'
import { infoPlist } from '../../scripts/empaquetar-manos-mac.mjs'
import { entornoLimpio } from '../../scripts/servidor/rutas.mjs'

test('el programa de servidor comprueba el ejecutable y la identidad Mac dentro de SU daemon', () => {
  const daemon = mkdtempSync(join(tmpdir(), 'programa con espacios-'))
  assert.ok(!manosListas(daemon, 'darwin'))
  for (const so of ['win32', 'linux'] as const) assert.ok(manosListas(daemon, so))
  const contents = join(appManos(daemon), 'Contents')
  assert.equal(contents, join(daemon, 'manos', 'ArbrainManos.app', 'Contents'))
  const exe = join(contents, 'MacOS', 'ArbrainManos')
  mkdirSync(join(contents, 'MacOS'), { recursive: true })
  writeFileSync(exe, 'simulado')
  chmodSync(exe, 0o755)
  for (const marca of ['', infoPlist('1').replace('ai.arbrain.manos.cliente', 'otro'), infoPlist('1').replace('>cliente<', '>otra<')]) {
    writeFileSync(join(contents, 'Info.plist'), marca)
    assert.ok(!manosListas(daemon, 'darwin'))
  }
  writeFileSync(join(contents, 'Info.plist'), infoPlist('1'))
  if (process.platform !== 'win32') {
    assert.ok(manosListas(daemon, 'darwin'))
    chmodSync(exe, 0o644)
    assert.ok(!manosListas(daemon, 'darwin'))
  }
})

test('el supervisor descarta la ruta heredada y el programa depende de las fuentes de las manos y la matriz', () => {
  assert.ok(!('MANOS_CASA_APP' in entornoLimpio({ MANOS_CASA_APP: '/otro' })))
  for (const ruta of ['arbrain/server/manos-casa', 'arbrain/scripts/empaquetar-manos-mac.mjs', 'arbrain/server/empaquetado.json'])
    assert.ok(RUTAS_PROGRAMA.includes(ruta))
  const supervisor = readFileSync(join(__dirname, '../../scripts/servidor.mjs'), 'utf8')
  assert.match(supervisor, /MANOS_CASA_APP: appManos\(S\.daemonDir\)/)
  assert.match(supervisor, /empaquetarManosMac\(\{ daemon: tmp/)
  const server = join(__dirname, '../../server')
  const { extras } = JSON.parse(readFileSync(join(server, 'empaquetado.json'), 'utf8'))
  const matriz = extras.find((p: string) => p.includes('matriz-capacidades'))
  const texto = readFileSync(join(server, matriz), 'utf8')
  assert.doesNotMatch(texto, /~\/|\/Users\/|\/opt\/homebrew\//)
  assert.equal(JSON.parse(texto).filas.find((f: { proveedor: string }) => f.proveedor === 'codex').celdas.compact.soporte, 'nativo')
})
