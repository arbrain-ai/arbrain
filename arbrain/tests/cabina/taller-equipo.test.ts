import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contieneFila, equipoTaller } from '../../src/features/cabina/equipo-taller'
import { seguimientoTaller, type Mision } from '../../src/features/cabina/misiones'
import { demoTablero, filaDe } from '../../src/features/cabina/tablero-modelo'
import { encargosDelTurno, evaluacionesDelTurno } from '../../src/features/chat/lib/evaluaciones-turno'
import { caducarHijos, fijarHijosVivos, hijosTerminaronEn, hijosVivos, TURNOS_CADUCAN_MS } from '../../src/features/chat/lib/turnos-activos'

function escenario() {
  const datos = demoTablero()
  datos.terminales = datos.terminales.filter(t => t.estado === 'trabajando').slice(0, 4)
  for (const [i,t] of datos.terminales.entries()) {
    t.id = i + 1
    Object.assign(t.subagente!, { id: t.id, nombre: 'Mismo título', origen: 'A', creado: new Date(1000*t.id).toISOString() })
  }
  Object.assign(datos.terminales[3].subagente!, { evaluacionDe: 1, origen: null, nombre: 'Revisión' })
  const filas = datos.terminales.map(t => ({...filaDe(t), origen: 'A'}))
  const reparto: Mision = { id: 'prueba', titulo: '', objetivo: '', miembros: filas.map(f => ({
    id: Number(f.id), nombre: f.nombre, rol: '', creado: f.creado,
    ...(f.id === 2 && { dirigidoPor: 1 }), ...(f.id === 3 && { lanzadoPor: 2 }), ...(f.id === 4 && { evalua: 1 }),
  })) }
  return { datos, filas, reparto, arbol: () => equipoTaller(filas, seguimientoTaller([reparto], filas).porFila) }
}

test('el reparto une tres niveles y el juez queda aparte una sola vez', () => {
  const { filas, arbol } = escenario()
  const [raiz, otra] = arbol()
  assert.equal(otra, undefined)
  assert.deepEqual(raiz.jueces.map(r => r.fila.id), [4])
  assert.deepEqual(raiz.equipo.map(r => r.fila.id), [2])
  assert.equal(raiz.equipo[0].equipo[0].fila, filas[2])
  assert.ok(contieneFila(raiz, 3))
  filas[2].columna = 'te-espera'
  assert.deepEqual(arbol().map(r => r.fila.id), [1, 3])
  filas[2].columna = 'falló'
  assert.deepEqual(arbol().map(r => r.fila.id), [1, 3])
})

test('sin reparto los nombres no unen, tampoco un id reciclado o de otro hilo', () => {
  const { filas, arbol, reparto } = escenario()
  assert.equal(equipoTaller(filas, new Map()).length, 3)
  filas[1].origen = 'B'
  assert.equal(arbol().length, 3)
  filas[1].origen = 'A'
  reparto.miembros[1].creado = 'otra ejecución'
  assert.equal(arbol().length, 3)
})

test('las tareas internas respetan el turno y no forman ciclos', () => {
  const { filas } = escenario()
  const internas = filas.slice(0,3).map(f => ({ ...f, tipo:'interna' as const, id:String(f.id), turno:'t', padre: String(Number(f.id)-1) }))
  const arbol = () => equipoTaller(internas, new Map())
  assert.equal(arbol()[0].equipo[0].equipo[0].fila.id, '3')
  internas[0].padre = '3'
  assert.equal(arbol().length, 1)
  internas[0].turno = 'otro'
  assert.equal(arbol().length, 2)
})

test('rastro mínimo, solo el acuse de este turno en su propio hilo', () => {
  const { datos } = escenario()
  const llamada = { toolId: 'x', toolName: 'cabina_delegar', status: 'done' as const }
  const acuse = 'Subagente «Ejemplo» lanzado sin pantalla (proceso propio): agenteId 1 (codex)'
  const ids = encargosDelTurno({ toolCalls: [llamada], toolOutputs: { x: { content: acuse } } })
  assert.deepEqual(evaluacionesDelTurno(datos, 'sdk:A', ids), [{id:4, nombre:'Revisión', objetivo:'Mismo título', activo:true}])
  assert.deepEqual(evaluacionesDelTurno(datos, 'B', ids), [])
  assert.deepEqual(evaluacionesDelTurno(datos, 'A', new Set([2])), [])
  assert.equal(encargosDelTurno({toolCalls:[llamada], toolOutputs:{x:{content:acuse, isError:true}}}).size,0)
  assert.equal(encargosDelTurno({toolCalls:[{...llamada,toolName:'otra'}], toolOutputs:{x:{content:acuse}}}).size,0)
  assert.equal(encargosDelTurno({toolCalls:[llamada], toolOutputs:{x:{content:'Mismo título, agenteId 1'}}}).size,0)
  assert.deepEqual(encargosDelTurno({toolCalls:[llamada], toolOutputs:{x:{content:'Plan ejemplo aprobado y lanzado: agenteId 1 (codex)'}}}),ids)
  assert.deepEqual(encargosDelTurno({toolCalls:[{...llamada,toolName:'mcp__cabina__retomar'}], toolInputs:{x:'{"agenteId":1}'}, toolOutputs:{x:{content:'ok'}}}),ids)
})

test('la lectura vencida apaga la marca sin simular un fin o una entrega', () => {
  const ahora = Date.now() - TURNOS_CADUCAN_MS
  fijarHijosVivos([{conversacion:'caduca',estado:'trabajando'}], ahora)
  assert.equal(hijosVivos(ahora + TURNOS_CADUCAN_MS-1)?.get('caduca'),1)
  assert.equal(hijosVivos(ahora + TURNOS_CADUCAN_MS),null)
  caducarHijos()
  assert.equal(hijosTerminaronEn('caduca'),0)
})
