import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cargarEntornoManos } from './registro.js'

const NOMBRES = ['MANOS_JEV_MODELO', 'MANOS_CLAUDE_MODELO', 'MANOS_MODO']
let dir = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'registro-entorno-'))
  for (const n of NOMBRES) delete process.env[n]
})
afterEach(() => {
  for (const n of NOMBRES) delete process.env[n]
  rmSync(dir, { recursive: true, force: true })
})

describe('cargarEntornoManos', () => {
  it('lee las llaves de manos con fin de línea LF', () => {
    const ruta = join(dir, 'entorno-lf')
    writeFileSync(ruta, 'MANOS_JEV_MODELO=modelo-falso-a\nMANOS_MODO="ver"\n')
    cargarEntornoManos(ruta)
    expect(process.env.MANOS_JEV_MODELO).toBe('modelo-falso-a')
    expect(process.env.MANOS_MODO).toBe('ver')
  })

  it('lee las llaves de manos con fin de línea CRLF, sin dejar la \\r en el valor', () => {
    const ruta = join(dir, 'entorno-crlf')
    writeFileSync(ruta, 'MANOS_JEV_MODELO=modelo-falso-b\r\nMANOS_CLAUDE_MODELO="modelo-falso-c"\r\nMANOS_MODO=ver\r\n')
    cargarEntornoManos(ruta)
    expect(process.env.MANOS_JEV_MODELO).toBe('modelo-falso-b')
    expect(process.env.MANOS_CLAUDE_MODELO).toBe('modelo-falso-c')
    expect(process.env.MANOS_MODO).toBe('ver')
  })

  it('lee la primera línea aunque el archivo empiece con BOM UTF-8', () => {
    const ruta = join(dir, 'entorno-bom')
    writeFileSync(ruta, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('MANOS_JEV_MODELO=modelo-falso-d\r\n')]))
    cargarEntornoManos(ruta)
    expect(process.env.MANOS_JEV_MODELO).toBe('modelo-falso-d')
  })
})
