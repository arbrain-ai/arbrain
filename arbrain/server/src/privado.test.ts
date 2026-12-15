import { describe, it, expect, afterEach } from 'vitest'
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { carpetaPrivada, esPrivado, escribirPrivado, protegerRuta, sidDelUsuario } from './privado.js'

const WIN = process.platform === 'win32'
let base = ''
const nueva = () => (base = mkdtempSync(join(tmpdir(), 'privado-')))
afterEach(() => { if (base) rmSync(base, { recursive: true, force: true }); base = '' })

describe('archivos y carpetas privados (A1)', () => {
  it('control negativo: un archivo recién escrito sin protección NO es privado', () => {
    const f = join(nueva(), 'abierto.txt')
    writeFileSync(f, 'x', { mode: 0o644 })
    if (!WIN) chmodSync(f, 0o644)
    expect(esPrivado(f, 0o600)).toBe(false)
  })

  it('escribirPrivado deja el archivo y su carpeta privados y con el contenido íntegro', () => {
    const dir = join(nueva(), 'config', 'daemon')
    const f = join(dir, 'servidor.json')
    escribirPrivado(f, '{"tokenCli":"secreto"}\n')
    expect(readFileSync(f, 'utf8')).toBe('{"tokenCli":"secreto"}\n')
    expect(esPrivado(f, 0o600)).toBe(true)
    expect(esPrivado(dir, 0o700)).toBe(true)
    expect(readdirSync(dir).filter(n => n.endsWith('.tmp'))).toEqual([])
  })

  it('reescribir un archivo ya privado lo mantiene privado', () => {
    const f = join(nueva(), 'a.json')
    escribirPrivado(f, '1')
    escribirPrivado(f, '2')
    expect(readFileSync(f, 'utf8')).toBe('2')
    expect(esPrivado(f, 0o600)).toBe(true)
  })

  it('protegerRuta cierra un archivo que ya existía abierto', () => {
    const f = join(nueva(), 'vieja.json')
    writeFileSync(f, '[]', { mode: 0o644 })
    if (!WIN) chmodSync(f, 0o644)
    expect(esPrivado(f, 0o600)).toBe(false)
    expect(protegerRuta(f)).toBe(true)
    expect(esPrivado(f, 0o600)).toBe(true)
  })

  it('carpetaPrivada es idempotente y la deja privada', () => {
    const dir = join(nueva(), 'x')
    expect(carpetaPrivada(dir)).toBe(true)
    expect(carpetaPrivada(dir)).toBe(true)
    expect(esPrivado(dir, 0o700)).toBe(true)
  })

  it.skipIf(!WIN)('el SID del usuario tiene forma de SID (no un nombre traducible)', () => {
    expect(sidDelUsuario()).toMatch(/^S-1-5-21-[0-9-]+$/)
  })
})
