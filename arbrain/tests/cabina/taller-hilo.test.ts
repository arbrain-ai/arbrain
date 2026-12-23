import { test } from 'node:test'
import assert from 'node:assert/strict'
import { trabajosDelHilo } from '../../src/features/cabina/origen-trabajos'
import { actividadTaller, cuentas, demoTablero } from '../../src/features/cabina/tablero-modelo'
import { hijosEnCursoPorConversacion } from '../../src/features/chat/lib/turnos-activos'

test('A → B → A sin adoptar huérfanos ni perder el origen al retomar', () => {
  const d = demoTablero()
  const [a, b, juez, libre] = d.terminales.filter(t => t.estado === 'trabajando')
  d.terminales = [a, b, juez, libre]
  d.internas = []
  a.subagente!.origen = 'sdk:A'
  b.subagente!.origen = 'B'
  libre.subagente!.origen = null
  Object.assign(juez.subagente!, { evaluacionDe: a.id, origen: null, creado: a.subagente!.creado })
  const foto = (hilo: string | null) => actividadTaller(trabajosDelHilo(d, hilo)).actual
  assert.deepEqual(foto('A').trabajando.map(f => f.id).sort(), [a.id, juez.id].sort())
  assert.equal(cuentas(foto('A')).trabajando, 1)
  assert.deepEqual(foto('sdk:B').trabajando.map(f => f.id), [b.id])
  assert.equal(foto(null).trabajando.length, 0)
  assert.equal(foto('A').trabajando.length, 2)
  assert.equal(juez.subagente!.origen, null)
  const puntos = () => hijosEnCursoPorConversacion([], d.terminales)
  assert.deepEqual([...puntos()], [['A',2], ['B',1]])
  a.tablero!.columna = 'detenido'
  juez.tablero!.columna = 'listo'
  assert.deepEqual([...puntos()], [['B',1]])
  assert.equal(foto('A').trabajando.length, 0)
  a.tablero!.columna = 'trabajando'
  a.tablero!.desde = Date.now()
  assert.deepEqual([...puntos()], [['A',1], ['B',1]])
  assert.equal(foto('A').trabajando[0].creado, a.subagente!.creado)
})
