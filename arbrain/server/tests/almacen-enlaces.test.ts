// almacen.py repunta los enlaces del dueño hacia lo que mueve al KINGSTON (3 dic 2026: el mover del 13 nov dejó 77
// enlaces rotos en la videoteca). Las pruebas viven junto al script (Python); aquí se corren con la suite.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const prueba = join(fileURLToPath(new URL('.', import.meta.url)), '../scripts/almacen/test_almacen_enlaces.py')

it.skipIf(!existsSync(prueba) || process.platform === 'win32')('almacen.py: mover, regresar y enlaces --reparar repuntan los enlaces', () => {
  const salida = execFileSync('python3', ['-I', prueba], { stdio: ['ignore', 'pipe', 'pipe'] })
  expect(salida).toBeDefined()
}, 120_000)
