import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { leerEntrega, sellar } from './entrega-privada.js'

const dir = mkdtempSync(join(tmpdir(), 'arbrain-entrega-'))
mkdirSync(join(dir, 'salida'))
writeFileSync(join(dir, 'salida', 'informe.md'), 'Listo.\n')
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('sellar', () => {
  it('acepta la ruta relativa con cualquiera de las dos barras', () => {
    for (const nombre of ['salida/informe.md', 'salida\\informe.md']) expect(leerEntrega(dir, nombre, sellar(dir, nombre))).toBe('Listo.\n')
  })
  it('no abre subidas, rutas absolutas ni unidades', () => {
    for (const nombre of ['..\\informe.md', 'salida\\..\\informe.md', '\\salida\\informe.md', '\\\\equipo\\c\\informe.md', 'C:\\informe.md', 'C:informe.md', '/salida/informe.md'])
      expect(() => sellar(dir, nombre), nombre).toThrow('Se requiere un archivo de texto relativo.')
  })
})
