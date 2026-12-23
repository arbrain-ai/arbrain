import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { esperaALevy, estadoEnPalabras, preguntaAlgo, preguntaSuelta, type Terminal, type Trabajos } from '../../src/features/cabina/trabajos-modelo'
import { armarTablero, cuentas, filaDe, tituloEstado } from '../../src/features/cabina/tablero-modelo'
import { pideRevision } from '../../src/features/cabina/panel/pendientes'

const ahora = new Date().toISOString()
const term = (extra: Partial<Terminal> = {}, pregunta = true): Terminal => ({
  id: 100091, titulo: 'Lienzo', cwd: '~/Developer/wt-lienzo-rendimiento', proc: 'claude', estado: 'esperando', actividad: null, ultimaAccion: null, ultimas: [],
  conversacion: { harness: 'claude', modelo: null, ctxPct: null, turno: 'terminado', pregunta, tokens: null, mensajes: [], titulo: null }, ...extra,
})
const sub = { id: 100091, nombre: 'Lienzo', harness: 'claude', encargo: 'e', cwd: '/tmp', creado: ahora }
const latido = { ultimaEscritura: Date.now(), procesoVivo: false, edadMs: 0, umbralMs: 1000 }
const datos = (...terminales: Terminal[]): Trabajos => ({ sfterm: false, terminales, internas: [], servidores: [], servicios: [], leidoEn: '' })

test('la pregunta de un subagente es de Levy: no le pide nada al dueño, tampoco si la versión anterior la había subido', () => {
  // Una lectura guardada de antes puede traer la marca con la que se la subía a los 10 min.
  for (const extra of [{}, { escalado: ahora, escaladoPor: 'Levy no la atendió en 10 min' }]) {
    const t = term({ subagente: { ...sub, ...extra }, tablero: { columna: 'te-espera', motivo: 'Terminó con una pregunta', latido } })
    assert.equal(preguntaAlgo(t), true)
    assert.equal(esperaALevy(t), true)
    assert.equal(pideRevision(t), false)
    assert.equal(estadoEnPalabras(t), 'Le preguntó a Levy')
    const n = cuentas(armarTablero(datos(t)))
    assert.deepEqual([n.preguntan, n.conLevy, n.sueltas, n.teEspera], [0, 1, 0, 1])
  }
})

test('un diálogo (AskUserQuestion, permiso) también es de Levy aunque el turno siga «trabajando»', () => {
  const t = term({ estado: 'trabajando', subagente: { ...sub, pregunta: { texto: '¿Quadtree o rejilla?', tipo: 'dialogo', desde: Date.now() } } }, false)
  assert.equal(preguntaAlgo(t), true)
  assert.equal(esperaALevy(t), true)
  assert.equal(pideRevision(t), false)
})

test('la que ninguna conversación de Levy tiene se ve como tal, sin atribuírsela al dueño', () => {
  const t = term({ subagente: { ...sub, sinCoordinador: 'No se sabe qué conversación de Levy lo lanzó' } })
  assert.equal(estadoEnPalabras(t), 'Pregunta sin atender')
  assert.equal(pideRevision(t), false)
  const f = filaDe(t)
  assert.ok(f.suelta && f.conLevy)
  assert.equal(tituloEstado(f), 'Pregunta sin atender')
  assert.equal(f.paso, 'Pregunta sin atender')
  const n = cuentas(armarTablero(datos(t)))
  assert.deepEqual([n.preguntan, n.conLevy, n.sueltas], [0, 0, 1])
  // ya contestada: la marca sola no la revive
  assert.equal(preguntaSuelta(term({ subagente: { ...sub, sinCoordinador: 'x' } }, false)), false)
})

test('una sesión que abrió Daniel sigue pidiendo su respuesta como antes', () => {
  assert.equal(pideRevision(term()), true)
  assert.equal(pideRevision(term({}, false)), false)
  assert.equal(estadoEnPalabras(term()), 'Te pregunta algo')
  assert.equal(cuentas(armarTablero(datos(term()))).preguntan, 1)
})
