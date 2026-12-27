import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { identidadBinario } from './version-codex.js'

const dir = mkdtempSync(join(tmpdir(), 'arbrain-version-codex-'))
const ejecutable = join(dir, process.platform === 'win32' ? 'codex-falso.exe' : 'codex-falso')
writeFileSync(ejecutable, 'x')
chmodSync(ejecutable, 0o755)
afterAll(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }) })

describe('identidadBinario', () => {
  it('resuelve un nombre suelto contra el PATH', () => {
    vi.stubEnv('PATH', [join(dir, 'no-existe'), dir].join(delimiter))
    expect(identidadBinario('codex-falso')).toMatchObject({ ruta: ejecutable, tamano: 1 })
    expect(identidadBinario('codex-que-no-esta')).toBeNull()
  })
})
