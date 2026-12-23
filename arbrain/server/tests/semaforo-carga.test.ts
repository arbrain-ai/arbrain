import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

// Semáforo de carga del Studio (27 nov 2026): juicio puro de carga.mjs y de la fila pesado.mjs.
const CARGA = resolve(__dirname, '../scripts/system/carga.mjs')
const PESADO = resolve(__dirname, '../scripts/system/pesado.mjs')
const HAY = existsSync(CARGA) && existsSync(PESADO)
const c = HAY ? await import(CARGA) : ({} as Record<string, any>)
const p = HAY ? await import(PESADO) : ({} as Record<string, any>)

const m = (x: Record<string, number | null>) => ({ carga: 10, nucleos: 10, libre: 60, presion: 1, swapoutMBmin: 0, ...x })

describe.skipIf(!HAY)('semáforo de carga', () => {
  it('calibrado con la bitácora del 27 nov: lo sano no es rojo, la caída sí', () => {
    // Muestras reales de ~/.claudeclaw/logs/vigia-recursos.jsonl (carga, % libre, swapout MB/min).
    for (const [carga, libre, sw] of [[8.2, 67, 0], [28.74, 40, 0], [11.98, 42, 316], [29, 53, 0], [13.24, 57, 1627]]) {
      expect(c.colorCarga(m({ carga, libre, swapoutMBmin: sw })).color).not.toBe('rojo')
    }
    for (const [carga, libre, sw] of [[123.04, 50, 256], [259.44, 54, 5569], [92.3, 52, 1126]]) {
      expect(c.colorCarga(m({ carga, libre, swapoutMBmin: sw })).color).toBe('rojo')
    }
  })

  it('amarillo por carga, memoria, presión o swap; rojo por memoria baja', () => {
    expect(c.colorCarga(m({ carga: 31 })).color).toBe('amarillo')
    expect(c.colorCarga(m({ libre: 30 })).color).toBe('amarillo')
    expect(c.colorCarga(m({ presion: 2 })).color).toBe('amarillo')
    expect(c.colorCarga(m({ swapoutMBmin: 900 })).color).toBe('amarillo')
    expect(c.colorCarga(m({ libre: 18 })).color).toBe('rojo')
    expect(c.colorCarga(m({ presion: 4 })).color).toBe('rojo')
    // Swapout alto sin carga es un vaciado suelto, no la caída.
    expect(c.colorCarga(m({ swapoutMBmin: 3000, carga: 10 })).color).toBe('amarillo')
    expect(c.colorCarga(m({ swapoutMBmin: 3000, carga: 26 })).color).toBe('rojo')
  })

  it('histéresis: de rojo no vuelve a verde hasta bajar de 2.5× núcleos', () => {
    expect(c.colorCarga(m({ carga: 27 }), c.UMBRALES_DEFAULT, 'rojo').color).toBe('amarillo')
    expect(c.colorCarga(m({ carga: 27 }), c.UMBRALES_DEFAULT, 'verde').color).toBe('verde')
    expect(c.colorCarga(m({ carga: 20 }), c.UMBRALES_DEFAULT, 'rojo').color).toBe('verde')
  })

  it('lee swapouts de vm_stat', () => {
    const t = 'Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPageouts:      272367.\nSwapins:   100.\nSwapouts:   2048.\n'
    expect(c.swapoutsDeVmStat(t)).toEqual({ paginas: 2048, bytes: 2048 * 16384 })
  })

  it('la fila: cupo, rojo, amarillo con clase vacía y respiro', () => {
    const b = { cupo: 2, enClase: 0, color: 'verde', razones: [], desdeUltimo: 60_000, espaciadoMs: 10_000 }
    expect(p.puedeArrancar(b).ok).toBe(true)
    expect(p.puedeArrancar({ ...b, enClase: 2 }).razon).toMatch(/cupo lleno/)
    expect(p.puedeArrancar({ ...b, color: 'rojo' }).ok).toBe(false)
    expect(p.puedeArrancar({ ...b, color: 'amarillo' }).ok).toBe(true)
    expect(p.puedeArrancar({ ...b, color: 'amarillo', enClase: 1 }).ok).toBe(false)
    expect(p.puedeArrancar({ ...b, desdeUltimo: 3_000 }).razon).toMatch(/respiro/)
    expect(p.puedeArrancar({ ...b, cupo: 0 }).ok).toBe(false)
  })

  it('la fila respeta el orden de llegada y un congelado no la detiene (22 dic)', () => {
    const e = (pid: number, desde: string, sondea = true) => ({ pid, desde, sondea })
    const yo = { pid: 30, desde: '2026-12-22T07:20:00.000Z' }
    const fila = [e(40, '2026-12-22T07:26:00.000Z'), e(20, '2026-12-22T07:02:00.000Z'), e(30, yo.desde), e(10, '2026-12-22T07:01:00.000Z')]
    expect(p.vanAntes(fila, yo).map((x: any) => x.pid)).toEqual([10, 20])
    expect(p.vanAntes(fila, { pid: 10, desde: '2026-12-22T07:01:00.000Z' })).toEqual([])
    expect(p.vanAntes([e(10, '2026-12-22T07:01:00.000Z', false)], yo)).toEqual([])
    // Mismo milisegundo: decide el PID, para que dos no se cedan el paso para siempre.
    expect(p.vanAntes([e(29, yo.desde), e(31, yo.desde)], yo).map((x: any) => x.pid)).toEqual([29])
  })

  it('cuenta la vía vieja que ya corre (turno.sh y lockf de voz), no la que espera', () => {
    const t = p.leerTablaPs([
      '10 1 Fri Nov 27 10:00:00 2026 bash /tmp/render-slots/turno.sh node motor/render.js video 1',
      '11 10 Fri Nov 27 10:00:01 2026 node motor/render.js video 1',
      '20 1 Fri Nov 27 10:00:00 2026 bash /tmp/render-slots/turno.sh node motor/render.js video 2',
      '21 20 Fri Nov 27 10:00:01 2026 sleep 30',
      '30 1 Fri Nov 27 10:00:00 2026 lockf -t 420 /tmp/tts-faraon.lock python voz.py tts 1',
      '31 30 Fri Nov 27 10:00:01 2026 python voz.py tts 1',
      '40 1 Fri Nov 27 10:00:00 2026 lockf /tmp/tts-faraon.lock python voz.py tts 2',
    ].join('\n'))
    expect(t.get(11).inicio).toBe('Fri Nov 27 10:00:01 2026')
    expect(p.legadoActivo('render', t)).toBe(1)
    expect(p.legadoActivo('voz', t)).toBe(1)
    expect(p.legadoActivo('build', t)).toBe(0)
  })

  it('render y voz ceden la CPU; build corre tal cual (lo envuelve compilacion-pesada)', () => {
    expect(p.envoltura('render', 'node', ['a'])).toEqual(['nice', ['-n', '10', 'taskpolicy', '-c', 'utility', 'node', 'a']])
    expect(p.envoltura('voz', 'python', ['b'])).toEqual(['nice', ['-n', '10', 'python', 'b']])
    expect(p.envoltura('build', 'npm', ['run', 'build'])).toEqual(['npm', ['run', 'build']])
  })
})
