// Arranque automático en Windows: el .vbs de la carpeta Inicio tiene que arrancar de verdad aunque la ruta lleve acentos.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { activar, bytesVbs, desactivar, estado } from '../../scripts/servidor/arranque-auto.mjs'

test('bytesVbs: ASCII queda en UTF-8; con acentos va en UTF-16 LE con BOM', () => {
  assert.deepEqual([...bytesVbs('Set sh = 1')], [...Buffer.from('Set sh = 1')])
  const b = bytesVbs('C:\\Users\\José')
  assert.deepEqual([b[0], b[1]], [0xff, 0xfe])
  assert.equal(b.subarray(2).toString('utf16le'), 'C:\\Users\\José')
})

test('Windows: activar escribe la unidad y wscript la ejecuta con una ruta con acentos y espacios', { skip: process.platform !== 'win32' }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'arbrain-arranque-'))
  try {
    const carpeta = join(base, 'María ñandú & co')
    mkdirSync(carpeta, { recursive: true })
    const marca = join(base, 'marca.txt')
    const script = join(carpeta, 'app.js')
    writeFileSync(script, `require('fs').writeFileSync(${JSON.stringify(marca)}, process.argv.slice(2).join('|'))`)
    const entorno = { home: base, env: { APPDATA: join(base, 'AppData') }, plataforma: 'win32' }
    const r = activar({ ...entorno, comando: [process.execPath, script, 'iniciar', 'dos palabras'], path: '', log: '' })
    assert.equal(estado(entorno).activo, true)
    assert.equal(spawnSync('wscript.exe', [r.ruta]).status, 0)
    for (let i = 0; i < 40 && !existsSync(marca); i++) await new Promise(x => setTimeout(x, 250))
    assert.equal(existsSync(marca) ? readFileSync(marca, 'utf8') : null, 'iniciar|dos palabras')
    assert.equal(desactivar(entorno).habia, true)
    assert.equal(estado(entorno).activo, false)
  } finally { rmSync(base, { recursive: true, force: true }) }
})
