// El control del juego (CONTRATO §3 de la etapa 2): OrdenJuego, aplicarOrdenJuego, estadoPartida, listarPartidas y
// EstadoMapa.partida, contra un mapa simulado con su reproductor. Lo que Levy le pida al juego pasa por aquí; la firma de la
// etapa 1 no cambia (globo-control.test.ts sigue verde).
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  aplicarOrdenJuego, estadoPartida, listarPartidas, resolverIdPartida, registrarMapa, describirEstado, _reiniciarRegistro, _fijarLectorIndice,
  type EstadoMapa, type MapaMontado, type JuegoMontado, type EstadoPartida, type OrdenJuego,
} from '../../src/features/mundo/control'
import type { IndicePartidas } from '../../src/features/mundo/partida'

const INDICE: IndicePartidas = { version: 1, partidas: [1, 2, 3, 4, 5, 6].map(n => ({
  id: `fase1-partida-0${n}`, origen: 'fase-1', numero: n, titulo: n === 5 ? 'El dado rompe el alto el fuego Israel–Irán' : `Partida ${n}`, turnos: 3,
  desde: '2026-12-02', hasta: '2027-06-30', pasos: 203, archivo: `/api/mundo/juego/partidas/fase1-partida-0${n}.json?v=x`, huella: 'x',
})) }
const PASOS = [67, 68, 67]

/** Un reproductor simulado que registra lo que le piden y lleva su estado como lo haría usePartida. */
function juegoSimulado() {
  const llamadas: string[] = []
  let e: EstadoPartida | null = null
  const j: JuegoMontado = {
    async cargar(id, d) {
      llamadas.push(`cargar ${id} ${d?.turno ?? '-'} ${d?.paso ?? '-'}`)
      const turno = Math.min(3, Math.max(1, d?.turno ?? 1)), paso = Math.min(PASOS[turno - 1], Math.max(1, d?.paso ?? 1))
      e = { id, titulo: INDICE.partidas.find(p => p.id === id)!.titulo, turno, turnos: 3, paso, pasos: PASOS[turno - 1], fecha: '2026-12-02', reproduciendo: false, actor: 'Israel' }
      return { ok: true, detalle: `Partida «${e.titulo}» cargada: turno ${turno} de 3, paso ${paso} de ${e.pasos}.` }
    },
    async ir(t, p) { llamadas.push(`ir ${t} ${p ?? '-'}`); if (e) e = { ...e, turno: t, paso: p ?? 1, pasos: PASOS[t - 1], reproduciendo: false } },
    reproducir() { llamadas.push('reproducir'); if (e) e = { ...e, reproduciendo: true } },
    pausar() { llamadas.push('pausar'); if (e) e = { ...e, reproduciendo: false } },
    async salir() { llamadas.push('salir'); e = null },
    estado: () => e,
    describir: () => (e ? `Partida «${e.titulo}» · turno ${e.turno} de 3, paso ${e.paso}` : null),
  }
  return { j, llamadas }
}

const ESTADO: EstadoMapa = {
  donde: 'seccion', modo: '3d', anio: null, centro: { lon: 51.7, lat: 32.6 }, zoom: 4.3, inclinacion: 0, rumbo: 0,
  capas: { relieve: true, rios: true, lagos: true, fronteras: true, ciudades: true, fisico: true, etiquetas: true }, iluminados: ['Israel'], visibles: { paises: ['Irán'], ciudades: [] },
}
function mapaSimulado(conJuego = true) {
  const sim = juegoSimulado()
  const m: MapaMontado = {
    donde: 'seccion', rango: () => [1886, 2019], lugares: () => [],
    volar: async () => {}, ponerAnio: async () => {}, iluminar: () => {}, capas: () => {}, modo: async () => {},
    estado: () => ({ ...ESTADO, ...(sim.j.estado() ? { partida: sim.j.estado()! } : {}) }),
    ...(conJuego ? { juego: sim.j } : {}),
  }
  return { m, ...sim }
}

beforeEach(() => { _reiniciarRegistro(); _fijarLectorIndice(async () => INDICE) })

test('resolverIdPartida: el id, «5», «partida 5», «partida-05» o una palabra única del título', () => {
  const l = INDICE.partidas
  assert.equal(resolverIdPartida('fase1-partida-05', l), 'fase1-partida-05')
  assert.equal(resolverIdPartida('5', l), 'fase1-partida-05')
  assert.equal(resolverIdPartida('partida 5', l), 'fase1-partida-05')
  assert.equal(resolverIdPartida('partida-05', l), 'fase1-partida-05')
  assert.equal(resolverIdPartida('alto el fuego', l), 'fase1-partida-05')
  assert.equal(resolverIdPartida('partida', l), null, 'ambiguo: no adivina')
  assert.equal(resolverIdPartida('9', l), null)
})

test('listarPartidas: del índice, sin globo montado; [] si no hay índice', async () => {
  assert.equal((await listarPartidas()).length, 6)
  assert.deepEqual((await listarPartidas())[4], { id: 'fase1-partida-05', titulo: 'El dado rompe el alto el fuego Israel–Irán', numero: 5, origen: 'fase-1', turnos: 3 })
  _fijarLectorIndice(async () => null)
  assert.deepEqual(await listarPartidas(), [])
})

test('sin globo o con un globo viejo: no finge', async () => {
  let r = await aplicarOrdenJuego({ que: 'partida', id: '5' })
  assert.equal(r.ok, false); assert.match(r.detalle, /No hay mapa abierto/); assert.equal(r.estado, null)
  registrarMapa(mapaSimulado(false).m)
  r = await aplicarOrdenJuego({ que: 'reproducir' })
  assert.equal(r.ok, false); assert.match(r.detalle, /versión vieja/)
  assert.equal(estadoPartida(), null)
})

test('partida → turno → reproducir → pausar → salir, contando turnos y pasos desde 1', async () => {
  const { m, llamadas } = mapaSimulado()
  registrarMapa(m)
  let r = await aplicarOrdenJuego({ que: 'partida', id: 'partida 5', turno: 1, paso: 23 })
  assert.equal(r.ok, true); assert.match(r.detalle, /El dado rompe/)
  assert.deepEqual(r.estado && { turno: r.estado.turno, paso: r.estado.paso, pasos: r.estado.pasos }, { turno: 1, paso: 23, pasos: 67 })
  assert.equal(estadoPartida()?.id, 'fase1-partida-05')
  r = await aplicarOrdenJuego({ que: 'turno', turno: 2, paso: 38 })
  assert.equal(r.ok, true); assert.equal(r.estado?.turno, 2); assert.equal(r.estado?.paso, 38)
  r = await aplicarOrdenJuego({ que: 'reproducir' })
  assert.equal(r.estado?.reproduciendo, true)
  r = await aplicarOrdenJuego({ que: 'pausar' })
  assert.equal(r.estado?.reproduciendo, false); assert.match(r.detalle, /^En pausa/)
  r = await aplicarOrdenJuego({ que: 'salir_partida' })
  assert.equal(r.ok, true); assert.equal(r.estado, null); assert.equal(estadoPartida(), null)
  assert.deepEqual(llamadas, ['cargar fase1-partida-05 1 23', 'ir 2 38', 'reproducir', 'pausar', 'salir'])
})

test('órdenes que no aplican: dicen por qué y no tocan el juego', async () => {
  const { m, llamadas } = mapaSimulado()
  registrarMapa(m)
  assert.match((await aplicarOrdenJuego({ que: 'turno', turno: 1 })).detalle, /No hay partida cargada/)
  assert.match((await aplicarOrdenJuego({ que: 'reproducir' })).detalle, /No hay partida cargada/)
  assert.equal((await aplicarOrdenJuego({ que: 'salir_partida' })).ok, true, 'salir sin partida no es un error')
  assert.match((await aplicarOrdenJuego({ que: 'partida', id: 'la de ayer' })).detalle, /No encontré la partida "la de ayer". Hay: fase1-partida-01/)
  await aplicarOrdenJuego({ que: 'partida', id: '5' })
  assert.match((await aplicarOrdenJuego({ que: 'turno', turno: 4 })).detalle, /El turno va de 1 a 3/)
  assert.match((await aplicarOrdenJuego({ que: 'turno', turno: 1, paso: 0 })).detalle, /El paso es un entero desde 1/)
  assert.match((await aplicarOrdenJuego({ que: 'volar' } as unknown as OrdenJuego)).detalle, /desconocida/)
  _fijarLectorIndice(async () => ({ version: 1, partidas: [] }))
  assert.match((await aplicarOrdenJuego({ que: 'partida', id: '5' })).detalle, /No hay partidas en este equipo/)
  assert.deepEqual(llamadas, ['cargar fase1-partida-05 - -'])
})

test('EstadoMapa.partida: el estado del mapa la lleva y describirEstado la dice primero', async () => {
  const { m } = mapaSimulado()
  registrarMapa(m)
  assert.equal(m.estado().partida, undefined)
  assert.doesNotMatch(describirEstado(m.estado()), /Partida/)
  await aplicarOrdenJuego({ que: 'partida', id: '5', turno: 1, paso: 23 })
  const e = m.estado()
  assert.equal(e.partida?.paso, 23)
  assert.match(describirEstado(e), /^Partida «El dado rompe el alto el fuego Israel–Irán» · turno 1 de 3, paso 23 de 67 · 2 dic 2026 · en pausa · Globo 3D/)
})

test('un juego que falla al cargar: el detalle honesto, sin lanzar', async () => {
  const { m } = mapaSimulado()
  m.juego!.cargar = async () => { throw new Error('red caída') }
  registrarMapa(m)
  const r = await aplicarOrdenJuego({ que: 'partida', id: '5' })
  assert.equal(r.ok, false); assert.match(r.detalle, /El juego no pudo: red caída/)
})
