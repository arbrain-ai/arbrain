import { afterAll, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { esPrivado } from '../privado.js'

describe('el chat en vivo guarda sus archivos con secretos solo para su usuario', () => {
  const almacen = mkdtempSync(join(tmpdir(), 'live-store-'))
  process.env.CLAUDECLAW_STORE_DIR = almacen
  let cerrar: (() => void) | undefined
  afterAll(() => cerrar?.())

  it('el puente de capacidad (lleva el token del turno) queda privado y se borra al cerrar', async () => {
    const { registerLiveCapability } = await import('./capability.js')
    const ac = new AbortController()
    const cap = registerLiveCapability({ signal: ac.signal, call: async () => ({}) } as never, 3099)
    expect(esPrivado(cap.file, 0o600)).toBe(true)
    const contenido = JSON.parse(readFileSync(cap.file, 'utf8'))
    expect(contenido.url).toBe('http://127.0.0.1:3099/live/tool')
    expect(contenido.token).toMatch(/^[0-9a-f]{64}$/)
    cap.close()
    expect(existsSync(cap.file)).toBe(false)
  })

  it('la base de los espacios en vivo y sus archivos WAL quedan privados', async () => {
    vi.resetModules()
    const { liveStore } = await import('./runtime.js')
    const store = liveStore()
    cerrar = () => store.db.close()
    for (const sufijo of ['', '-wal', '-shm']) {
      const ruta = join(almacen, `live-workspaces.db${sufijo}`)
      expect(existsSync(ruta)).toBe(true)
      expect(esPrivado(ruta, 0o600)).toBe(true)
    }
  })
})
