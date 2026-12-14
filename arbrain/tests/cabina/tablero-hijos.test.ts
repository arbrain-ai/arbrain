// Los agentes de un agente en el Taller (2 dic 2026): la fila lleva sus hijos solo mientras él trabaja y tiene alguno
// abierto; sin el dato (otros arneses, servidor viejo) la fila no trae nada y la píldora no se pinta.
import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { demoTablero, filaDe } from '../../src/features/cabina/tablero-modelo'
import type { EstadoTablero, HijosResumen, Terminal } from '../../src/features/cabina/trabajos-modelo'

const T = Date.parse('2026-12-02T17:00:00Z')
const tab = (columna: EstadoTablero['columna'], vivo = true): EstadoTablero => ({ columna, motivo: 'x', latido: { ultimaEscritura: T - 60_000, procesoVivo: vivo, edadMs: 60_000, umbralMs: 20 * 60_000 } })
const hijos: HijosResumen = { trabajando: 2, terminados: 1, fallaron: 0, lista: [
  { id: 'a', descripcion: 'Nodo DATOS', tipo: 'general-purpose', fondo: false, actividad: 'Corriendo un comando', desde: T - 300_000, propios: 0 },
  { id: 'b', descripcion: 'Nodo GLOBO', tipo: 'general-purpose', fondo: true, actividad: null, desde: T - 60_000, propios: 1 },
] }
const term = (extra: Partial<Terminal>): Terminal => ({ id: 901136, titulo: 'orquestador', cwd: '/tmp', proc: 'claude', estado: 'trabajando', actividad: null, ultimaAccion: null, ultimas: [], origen: 'sin-pantalla',
  subagente: { id: 901136, nombre: 'modelo-del-mundo', harness: 'claude', encargo: 'e', cwd: '/tmp', creado: new Date(T - 600_000).toISOString() }, ...extra })

test('un orquestador trabajando lleva sus hijos a su fila', () => {
  const f = filaDe(term({ tablero: tab('trabajando'), hijos }))
  assert.equal(f.columna, 'trabajando')
  assert.equal(f.hijos?.trabajando, 2)
  assert.deepEqual(f.hijos?.lista.map(h => h.descripcion), ['Nodo DATOS', 'Nodo GLOBO'])
})

test('sin hijos trabajando, o si él ya no trabaja, la fila no trae nada', () => {
  assert.equal(filaDe(term({ tablero: tab('trabajando') })).hijos, null)
  assert.equal(filaDe(term({ tablero: tab('trabajando'), hijos: { ...hijos, trabajando: 0, lista: [] } })).hijos, null)
  assert.equal(filaDe(term({ estado: 'esperando', tablero: tab('listo', false), hijos })).hijos, null)
})

test('un codex sin el dato no falla ni trae hijos', () => {
  const f = filaDe(term({ proc: 'codex', tablero: tab('trabajando'), subagente: { id: 1, nombre: 'c', harness: 'codex', encargo: 'e', cwd: '/tmp', creado: new Date(T).toISOString() } }))
  assert.equal(f.hijos, null)
})

test('el demo trae un orquestador con tres hijos para las capturas', () => {
  const d = demoTablero(T)
  const con = d.terminales.map(filaDe).filter(f => f.hijos)
  assert.equal(con.length, 1)
  assert.equal(con[0].hijos?.trabajando, 3)
})
