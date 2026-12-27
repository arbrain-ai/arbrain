import { demoTablero } from '../../src/features/cabina/tablero-modelo'
import { releer } from '../../src/features/cabina/datos'
import { urlPanel, urlPanelLigero } from '../../src/features/cabina/panel/datos'

export function tallerHilos() {
  const d = demoTablero()
  const agente = (id: number, nombre: string, origen: string | null, minutos: number, plantilla = 900041) => {
    const t = structuredClone(d.terminales.find(x => x.id === plantilla)!)
    const creado = new Date(Date.now() - minutos * 60000).toISOString()
    t.id = id
    t.titulo = nombre
    Object.assign(t.subagente!, { id, nombre, origen, creado })
    t.tablero!.desde = Date.parse(creado)
    return t
  }
  const autor = agente(11, 'Rutinas · Diagnóstico y recuperación de servicios', 'sdk:lab', 5)
  autor.tablero!.desde = Date.now() - 60000
  autor.conversacion!.coherencia = {
    modelo: { pedido: 'gpt-6.3-astra', efectivo: 'gpt-6.3-astra', estado: 'coincide' },
    esfuerzo: { pedido: null, efectivo: null, estado: 'default' }, desajuste: null,
  }
  autor.proc = autor.subagente!.harness = autor.conversacion!.harness = 'codex'
  const coord = agente(12, 'Coordinación de pruebas de recuperación', 'lab', 4)
  const op = agente(13, 'Pruebas del reinicio programado', 'lab', 3)
  const juez = agente(14, 'Revisión de los resultados', null, 2)
  juez.subagente!.evaluacionDe = 11
  const pregunta = agente(22, 'Elegir recorrido', 'rio', 6, 900063)
  pregunta.subagente!.pregunta = { tipo: 'pregunta', texto: '¿Qué ruta seguimos?', desde: Date.now() }
  d.misiones = [{ id: 'servicios', titulo: 'Servicios', objetivo: 'Recuperación', miembros:
    [autor, coord, op, juez].map(({ id, subagente: s }) => ({
      id, nombre: s!.nombre, creado: s!.creado, rol: ['Dirección', 'Coordinación', 'Operación', 'Verificación'][id - 11],
      ...(id === 11 && { version: 'v1' }), ...(id === 12 && { dirigidoPor: 11 }),
      ...(id === 13 && { lanzadoPor: 12 }), ...(id === 14 && { evalua: 11 }),
    })) }]
  d.terminales = [autor, coord, op, juez, agente(15, 'Panel · Pestañas y espacio', 'lab', 7, 900054),
    agente(21, 'Rutas del río', 'rio', 4), pregunta, agente(31, 'Sin vínculo', null, 9)]
  d.internas = []
  d.planes = []
  d.servicios = [{ estado: 'falló', label: 'prueba', codigo: 1, nombre: 'Prueba local', pid: null }]
  Object.assign(window, { trabajosPrueba: d, releerPrueba: () => Promise.all([releer(urlPanel(false)), releer(urlPanelLigero)]) })
  return d
}
