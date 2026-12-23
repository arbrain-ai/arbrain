import test from 'node:test'
import assert from 'node:assert/strict'
import { esEdicionCliente } from '../../src/lib/edicion'
import { aSegmento, opcionesTaller, operacionesDisponibles, useSegmentoTaller } from '../../src/features/cabina/panel/taller-segmento'

const cliente = esEdicionCliente()

test('Agentes es la entrada y las rutas antiguas conservan sus destinos según la edición', () => {
  assert.equal(useSegmentoTaller.getState().segmento, 'terminales')
  for (const id of ['agentes', 'misiones', 'terminales']) assert.equal(aSegmento(id), 'terminales')
  assert.equal(aSegmento('archivos'), 'memoria')
  assert.equal(aSegmento('servidores'), 'maquina')
  assert.equal(aSegmento('servicios'), 'maquina')
  assert.equal(aSegmento('historial'), cliente ? 'historial' : 'historia')
  for (const id of ['git', 'registro', 'historia']) assert.equal(aSegmento(id), cliente ? 'terminales' : id)
  assert.equal(aSegmento('constructor'), null)
  assert.equal(aSegmento('primer-dia'), 'primer-dia')
  assert.equal(aSegmento('operaciones'), 'operaciones')
})

test('Operaciones ofrece solo los destinos de la edición y conserva la bienvenida activa', () => {
  assert.deepEqual(opcionesTaller(false).map(t => t.etiqueta), cliente
    ? ['Memoria', 'Historial', 'Rutinas', 'Computadora']
    : ['Memoria', 'Historial', 'Git', 'Rutinas', 'Servidores', 'Registro'])
  assert.deepEqual(opcionesTaller(true).map(t => t.id), ['primer-dia', ...operacionesDisponibles.map(t => t.id)])
  for (const { id } of operacionesDisponibles) assert.equal(aSegmento(id), id)
})

test('volver a pedir Agentes desde una pregunta avisa aunque ya esté abierta', () => {
  const { elegir } = useSegmentoTaller.getState()
  elegir('terminales')
  const antes = useSegmentoTaller.getState().seleccion
  elegir('terminales')
  assert.ok(useSegmentoTaller.getState().seleccion > antes)
})
