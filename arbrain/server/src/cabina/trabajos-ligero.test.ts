// La lectura ligera de `trabajos` (14 dic 2026): conserva lo que decide estado y vacía el texto que pesa.
import { describe, it, expect } from 'vitest'
import { gzipSync } from 'node:zlib'
import type { Terminal, Trabajos } from './cuerpo.js'
import { TEXTO_FIRMA, VENTANA_LIGERA_MS, encargoAnterior, terminalLigera, trabajosLigeros } from './trabajos-ligero.js'

/** Una hora después del último latido de los encargos de prueba. */
const AHORA = 1_791_340_373_591 + 3_600_000

// Texto que no se comprime solo (como el real): letras pseudoaleatorias deterministas; `c` fija el primer carácter.
let semilla = 1
const largo = (n: number, c = 'x') => c + Array.from({ length: n - 1 }, () => String.fromCharCode(97 + ((semilla = (semilla * 1103515245 + 12345) % 2147483648) % 26))).join('')

function subagente(id: number, o: Partial<Terminal> = {}, sub: Record<string, unknown> = {}): Terminal {
  return {
    id, pid: 1000 + id, titulo: `Agente ${id} ${largo(40)}`, cwd: `/Users/x/Developer/wt-${id}`, proc: 'claude', estado: 'esperando',
    actividad: 'Leyendo', ultimaAccion: 'Read(src/a.ts)', ultimas: Array.from({ length: 6 }, (_, i) => `línea ${i} ${largo(120)}`), origen: 'sin-pantalla',
    conversacion: {
      harness: 'claude', modelo: 'claude-opus-5-5', esfuerzo: 'high', ctxPct: 12, ctxVentana: 1_000_000, turno: 'terminado', pregunta: false, tokens: 12345,
      mensajes: Array.from({ length: 8 }, (_, i) => ({ rol: i % 2 ? 'assistant' as const : 'user' as const, texto: `mensaje ${id}.${i} ${largo(400, 'm')}`, herramientas: ['Read'] })),
      titulo: 'Un título',
    },
    subagente: { id, nombre: `encargo-${id}`, harness: 'claude', encargo: largo(1800, 'e'), cwd: '/x', creado: '2026-12-14T10:00:00.000Z', origen: `conv-${id % 3}`, dod: largo(300, 'd'), ...sub } as unknown as Terminal['subagente'],
    tablero: { columna: 'listo', motivo: 'Terminó su turno', paso: 'Subiendo sus cambios', desde: 1_791_338_599_422, latido: { ultimaEscritura: 1_791_340_373_591, procesoVivo: false, edadMs: 5, umbralMs: 1_200_000 } },
    ...o,
  }
}

const foto = (terminales: Terminal[]): Trabajos => ({
  fuente: 'motor', sfterm: false, permitidos: { harness: ['claude'], carpetas: ['/x'] }, terminales,
  internas: [
    { id: 'a', tipo: 'subagente', descripcion: 'corre', estado: 'trabajando', desde: '2026-12-14T10:00:00Z', actualizado: '2026-12-14T10:01:00Z', conversacion: 'conv-1', turno: 't1' },
    { id: 'b', tipo: 'comando', descripcion: 'ya terminó', estado: 'completada', desde: '2026-12-14T09:00:00Z', actualizado: '2026-12-14T09:01:00Z', conversacion: 'conv-1', turno: 't1', resumen: largo(300) },
  ] as unknown as Trabajos['internas'],
  servidores: [{ puerto: 3300, proceso: 'node', nombre: 'web' }], servicios: [{ label: 'com.levy.x', pid: 1, estado: 'corriendo', codigo: 0 }] as Trabajos['servicios'],
  leidoEn: '2026-12-14T10:02:00Z',
})

describe('trabajos ligeros', () => {
  it('conserva estado, origen, columna y latido; vacía encargo, mensajes y pantalla', () => {
    const l = terminalLigera(subagente(7, { estado: 'trabajando' }))
    expect(l).toMatchObject({ id: 7, pid: 1007, proc: 'claude', estado: 'trabajando', origen: 'sin-pantalla', ultimas: [], titulo: '', cwd: '' })
    expect(l.subagente).toMatchObject({ id: 7, nombre: 'encargo-7', origen: 'conv-1', creado: '2026-12-14T10:00:00.000Z', encargo: '' })
    expect(l.subagente).not.toHaveProperty('dod')
    expect(l.conversacion).toMatchObject({ turno: 'terminado', pregunta: false, mensajes: [] })
    expect(l.tablero).toMatchObject({ columna: 'listo', desde: 1_791_338_599_422, latido: { ultimaEscritura: 1_791_340_373_591, procesoVivo: false, umbralMs: 1_200_000 } })
  })

  it('quien pregunta conserva la pregunta y su última respuesta, recortadas a lo que usa la firma de revisado', () => {
    const conPregunta = subagente(8, {}, { pregunta: { texto: largo(500, 'p'), tipo: 'pregunta', desde: 5 }, sinCoordinador: 'No se sabe', recibido: '2026-12-14T12:00:00Z' })
    conPregunta.conversacion = { ...conPregunta.conversacion!, pregunta: true }
    const l = terminalLigera(conPregunta)
    expect(l.subagente?.pregunta).toEqual({ texto: conPregunta.subagente!.pregunta!.texto.slice(0, TEXTO_FIRMA), tipo: 'pregunta', desde: 5 })
    expect(l.subagente).toMatchObject({ sinCoordinador: 'No se sabe', recibido: '2026-12-14T12:00:00Z' })
    const ultima = conPregunta.conversacion!.mensajes.filter(m => m.rol === 'assistant').at(-1)!.texto
    expect(l.conversacion?.mensajes).toEqual([{ rol: 'assistant', texto: ultima.slice(0, TEXTO_FIRMA), herramientas: [] }])
  })

  it('las internas terminadas viajan solo con estado y fechas; la máquina (servidores, servicios) no viaja', () => {
    const l = trabajosLigeros(foto([subagente(1)]), AHORA)
    expect(l.ligero).toBe(true)
    expect(l.internas.map(x => [x.id, x.estado])).toEqual([['a', 'trabajando'], ['b', 'completada']])
    expect(l.internas[0].descripcion).toBe('corre')
    expect(l.internas[1]).toEqual({ id: 'b', tipo: 'comando', descripcion: '', estado: 'completada', desde: '2026-12-14T09:00:00Z', actualizado: '2026-12-14T09:01:00Z', conversacion: 'conv-1', turno: '' })
    expect(l.servidores).toEqual([]); expect(l.servicios).toEqual([])
    expect(l.leidoEn).toBe('2026-12-14T10:02:00Z')
  })

  it('43 terminales como las del Studio el 14 dic: menos de 5 KB gzip y la quinta parte de la completa', () => {
    const terms = Array.from({ length: 43 }, (_, i) => subagente(i + 1))
    const completa = gzipSync(JSON.stringify(foto(terms))).length
    const ligera = gzipSync(JSON.stringify(trabajosLigeros(foto(terms), AHORA))).length
    expect(trabajosLigeros(foto(terms), AHORA).terminales).toHaveLength(43)
    expect(completa).toBeGreaterThan(10_000)
    expect(ligera * 5).toBeLessThan(completa)
    expect(ligera).toBeLessThan(5_000)
  })

  it('el encargo de hace más de un día que ya nada cuenta no viaja; el que trabaja, pregunta o sigue abierto, sí', () => {
    const despues = AHORA + VENTANA_LIGERA_MS
    const viejo = subagente(1)
    expect(encargoAnterior(viejo, AHORA)).toBe(false)
    expect(encargoAnterior(viejo, despues)).toBe(true)
    expect(encargoAnterior(subagente(2, { estado: 'trabajando' }), despues)).toBe(false)
    expect(encargoAnterior(subagente(3, {}, { pregunta: { texto: '¿sigo?', tipo: 'pregunta', desde: 1 } }), despues)).toBe(false)
    const abierto = subagente(4); abierto.tablero = { ...abierto.tablero!, columna: 'te-espera' }
    expect(encargoAnterior(abierto, despues)).toBe(false)
    const tuya: Terminal = { ...subagente(5), subagente: undefined }
    expect(encargoAnterior(tuya, despues)).toBe(false)
    expect(trabajosLigeros(foto([viejo, subagente(2, { estado: 'trabajando' }), tuya]), despues).terminales.map(t => t.id)).toEqual([2, 5])
  })
})
