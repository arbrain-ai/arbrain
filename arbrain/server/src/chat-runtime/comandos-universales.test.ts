import { describe, expect, it } from 'vitest'
import { matrizVigente, resolverComando } from './comandos-universales.js'
describe('la foto de la matriz existe también en dist (15 dic 2026: /compact llegaba como texto)', () => {
  it('matrizVigente() carga sin tocar el store y resuelve /compact en Codex', () => {
    const m = matrizVigente()
    expect(Array.isArray(m.filas)).toBe(true)
    expect(resolverComando('/compact', 'codex', m)?.accion).toBe('compactar-codex')
  })
  it('el build copia las muestras: dist tiene el JSON o el código cae al de src', async () => {
    const { existsSync } = await import('node:fs')
    const { fileURLToPath } = await import('node:url')
    const enSrc = fileURLToPath(new URL('../cabina/harness/muestras/matriz-capacidades-2026-12-15.json', import.meta.url))
    expect(existsSync(enSrc)).toBe(true)
    const copia = fileURLToPath(new URL('../../scripts/copiar-recursos.mjs', import.meta.url))
    expect(existsSync(copia)).toBe(true)
  })
})
