import { describe, expect, it } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { archivoSemaforo, esperarSemaforo, hayPesado, juicioDelegar, leerSemaforo } from './semaforo-carga.js'

const dir = mkdtempSync(join(tmpdir(), 'cabina-semaforo-'))
const poner = (nombre: string, color: string, hace = 0) => {
  const f = join(dir, nombre)
  writeFileSync(f, JSON.stringify({ color, razones: color === 'verde' ? [] : ['carga 60 (6.0× núcleos)'], cuando: new Date(Date.now() - hace).toISOString() }))
  return f
}

describe('semáforo de carga en delegar', () => {
  it('en vitest no lee el semáforo real del Studio ni asume la fila', () => {
    expect(archivoSemaforo({ VITEST: 'true' })).toBeNull()
    expect(archivoSemaforo({ VITEST: 'true', CABINA_SEMAFORO_ARCHIVO: '/x.json' })).toBe('/x.json')
    expect(hayPesado({ VITEST: 'true' })).toBe(false)
  })

  it('sin dato o con dato viejo no bloquea', () => {
    expect(leerSemaforo(join(dir, 'no-existe.json'))).toBeNull()
    expect(leerSemaforo(poner('viejo.json', 'rojo', 5 * 60_000))).toBeNull()
    expect(juicioDelegar(null, 'x')).toEqual({ lanzar: true })
  })

  it('rojo no lanza y lo dice; amarillo lanza con aviso; verde lanza', () => {
    const r = juicioDelegar(leerSemaforo(poner('rojo.json', 'rojo')), 'Editor')
    expect(r.lanzar).toBe(false)
    if (!r.lanzar) expect(r.error).toMatch(/Studio en rojo \(carga 60.*no lancé «Editor»/)
    const a = juicioDelegar(leerSemaforo(poner('amarillo.json', 'amarillo')), 'Editor')
    expect(a.lanzar && a.aviso).toMatch(/amarillo/)
    expect(juicioDelegar(leerSemaforo(poner('verde.json', 'verde')), 'Editor')).toEqual({ lanzar: true })
  })

  it('en rojo espera hasta su plazo y suelta en cuanto baja', async () => {
    const f = poner('cambia.json', 'rojo')
    setTimeout(() => poner('cambia.json', 'verde'), 120)
    const r = await esperarSemaforo({ archivo: f, maxMs: 2000, cadaMs: 50 })
    expect(r.semaforo?.color).toBe('verde')
    expect(r.esperoMs).toBeLessThan(1500)
    const quieto = await esperarSemaforo({ archivo: poner('quieto.json', 'rojo'), maxMs: 150, cadaMs: 50 })
    expect(quieto.semaforo?.color).toBe('rojo')
  })
})
