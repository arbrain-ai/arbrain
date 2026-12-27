import { describe, expect, it } from 'vitest'
import { expandirHome } from './rutas-so.js'

describe('expandirHome', () => {
  it('acepta las dos barras', () => {
    expect(expandirHome('~/a/b', '/casa')).toBe('/casa/a/b')
    expect(expandirHome('~\\a\\b', 'C:\\casa')).toBe('C:\\casa\\a\\b')
  })
  it('no toca lo que no es la carpeta personal', () => {
    for (const r of ['~', '~otro/a', '/x/~/a', 'C:\\x']) expect(expandirHome(r, '/casa')).toBe(r)
  })
})
