import { strict as assert } from 'node:assert'
import { before, test } from 'node:test'
import { actividadTaller, armarTablero, cuentas, filaDe, resumenPildora, totalTablero } from '../../src/features/cabina/tablero-modelo'
import { agruparPorConversacion } from '../../src/features/cabina/tablero-por-conversacion'
import { estadoEnPalabras, preguntaAlgo, trabajandoAhora, type Terminal, type Trabajos, type EstadoTablero } from '../../src/features/cabina/trabajos-modelo'
import { pideRevision } from '../../src/features/cabina/panel/pendientes'
import { nombreTerminal } from '../../src/features/cabina/panel/datos'

// Importar solo las proyecciones puras. El daemon y los registros del usuario no intervienen.
const mod = (archivo: string) => import(`../../server/src/cabina/${archivo}.ts`)
let paraLectores: (t: EstadoTablero) => EstadoTablero
let medir: (sub: object, e: object, vivo: boolean, pregunta: string | null, tachar: (s: string) => string) => { pregunta: string | null; error: string | null }
let proyectar: (h: object, ahora: number) => EstadoTablero
let ligera: (d: Trabajos, ahora: number) => Trabajos
let marcar: (l: object, turnos: object[], en?: string) => void
before(async () => {
  const lectura = await mod('lectura-turno')
  medir = lectura.hechosDelTurno
  marcar = lectura.marcarSalidas
  proyectar = (await mod('tablero')).estadoTablero
  paraLectores = (await mod('tablero')).paraLectores
  ligera = (await mod('trabajos-ligero')).trabajosLigeros
})
const T = Date.parse('2026-12-20T16:00:00Z')
const iso = (ms: number) => new Date(T + ms).toISOString()
const pregunta = { texto: '¿En cuál carpeta?', tipo: 'pregunta' as const, firma: 'abc', desde: T - 10 }
const turno = (codigo: number, n = 1) => ({ n, inicio: T - 100, salida: { codigo, en: T } })
function caso(id: number, t: object, registro = {}, estado = {}, final: string | null = null) {
  const subagente = { id, nombre: 'Revisión del calendario', creado: iso(-300), origen: 'chat', harness: 'codex', cwd: '/tmp', encargo: '', ...registro }
  const e = { turno: t, terminado: true, corriendo: false, detenido: false, error: null, mtime: T, ...estado }
  const hechos = medir(subagente, e, e.corriendo, final, s => s)
  const tablero = proyectar(hechos, T)
  const terminal: Terminal = { id, subagente, titulo: subagente.nombre, origen: 'sin-pantalla', proc: 'codex', cwd: '/tmp',
    actividad: null, ultimaAccion: null, ultimas: [], estado: e.corriendo ? 'trabajando' : 'esperando', tablero }
  return { terminal, hechos, tablero }
}
const detenido = (codigo: number, id = 1) => caso(id, turno(codigo), { detenidoEn: iso(-50) }, { detenido: true })
for (const codigo of [0, 1, 130]) test(`orden explícita y salida ${codigo} llegan al historial en ambas lecturas`, () => {
  const { terminal, tablero, hechos } = detenido(codigo)
  assert.deepEqual(tablero.detencion, { turno: 1, codigo })
  assert.equal(tablero.columna, 'detenido')
  if (codigo) assert.match(hechos.error!, new RegExp('código ' + codigo))
  const transporte = paraLectores(tablero)
  assert.equal(transporte.columna, 'murió', 'columna válida para lectores anteriores')
  assert.equal(filaDe({ ...terminal, tablero: transporte }).columna, 'detenido')
  const d = { terminales: [{ ...terminal, tablero: transporte }] } as Trabajos
  for (const foto of [d, ligera(d, T)]) {
    const t = foto.terminales[0], f = filaDe(t)
    assert.equal(nombreTerminal(t), 'Revisión del calendario')
    assert.equal(f.nombre, nombreTerminal(t))
    assert.equal(estadoEnPalabras(t), 'Levy detuvo el paso')
    assert.equal(f.paso, estadoEnPalabras(t))
    assert.equal(f.motivo, 'Código de salida ' + codigo)
    assert.ok(!f.puedeDetener && !preguntaAlgo(t) && !pideRevision(t))
    const { actual, terminados } = actividadTaller(foto, T)
    assert.equal(actual.detenido.length, 1)
    assert.equal(cuentas(actual).detenidos, 1)
    assert.equal(terminados.length + cuentas(actual).espera + trabajandoAhora(foto).total, 0)
    assert.deepEqual(agruparPorConversacion(actual), [])
    assert.deepEqual(resumenPildora(actual), [])
    assert.equal(totalTablero(actual), 1)
  }
})
test('el siguiente turno trabaja, pregunta, falla o termina por sus propios hechos', () => {
  const viejo = { detenidoEn: iso(-400) }
  assert.equal(caso(1, { n: 2, inicio: T - 100 }, viejo, { corriendo: true, terminado: false }).tablero.columna, 'trabajando')
  assert.equal(caso(1, turno(0, 2), viejo).tablero.columna, 'listo')
  assert.equal(caso(1, turno(0, 2), viejo, {}, pregunta.texto).tablero.columna, 'te-espera')
  assert.equal(caso(1, turno(1, 2), viejo, { error: 'Sin conexión' }).tablero.columna, 'falló')
})
test('una señal aislada, la prosa y fechas inválidas o ajenas no acreditan la orden', () => {
  for (const detenidoEn of [undefined, 'inválida', iso(-200), iso(20)]) {
    const f = caso(7, { ...turno(130), final: 'Levy detuvo el paso' }, { detenidoEn }, { error: 'SIGINT' })
    assert.equal(f.tablero.columna, 'falló')
    assert.equal(f.tablero.detencion, undefined)
  }
  assert.equal(caso(7, turno(1), { detenidoEn: iso(30) }, { detenido: true }).tablero.columna, 'falló')
  assert.equal(caso(7, { inicio: 0, n: 1 }, { detenidoEn: iso(-1) }, { detenido: true }).tablero.columna, 'murió')
  assert.equal(caso(7, { inicio: T - 100, n: 1 }).tablero.columna, 'murió')
})
test('la bitácora puede confirmar la orden aun sin código ni fecha en el registro', () => {
  assert.equal(caso(1, { n: 1, inicio: T - 100, detenido: true }).tablero.detencion?.codigo, null)
  assert.equal(caso(1, { ...turno(1), salida: { codigo: 1, detenido: true, en: T } }).tablero.columna, 'detenido')
  assert.equal(caso(1, { n: 1, inicio: T - 100, detenido: true }, {}, { corriendo: true, terminado: false }).tablero.columna, 'trabajando')
})
test('el fallo independiente, la entrega fallida y la pregunta vigente conservan su señal', () => {
  const marca = { detenidoEn: iso(-30) }
  assert.equal(caso(1, turno(1), marca, { error: 'Falló el disco' }).tablero.columna, 'falló')
  assert.equal(caso(1, turno(0), { ...marca, entrega: 'falló' }).tablero.columna, 'falló')
  assert.equal(caso(1, turno(1), { ...marca, pregunta }).tablero.columna, 'te-espera')
  assert.equal(caso(1, turno(1), { ...marca, pregunta: { ...pregunta, desde: T - 600 } }).tablero.columna, 'detenido')
})
test('mezcla con dos detenciones, un activo, un fallo y una pregunta real', () => {
  const terminales = [detenido(0, 1), detenido(1, 2), caso(3, { inicio: T - 20, n: 1 }, {}, { corriendo: true, terminado: false }),
    caso(4, turno(1), {}, { error: 'Fallo independiente' }), caso(5, turno(0), { pregunta })].map(x => x.terminal)
  const d = { terminales } as Trabajos
  for (const foto of [d, ligera(d, T)]) {
    const t = armarTablero(foto, undefined, T), n = cuentas(t)
    assert.deepEqual([n.trabajando, n.fallo, n.espera, n.conLevy, n.preguntan, n.mas, n.listos, totalTablero(t)], [1, 1, 2, 1, 0, 2, 0, 5])
    assert.deepEqual(foto.terminales.filter(pideRevision).map(t => t.id), [])
    assert.equal(trabajandoAhora(foto).total, 1)
    assert.equal(agruparPorConversacion(t)[0].filas.length, 3)
  }
})
test('en la actividad incremental la orden se aplica solo a la salida de ese turno', () => {
  const pasos = [{ k: 'fin', codigo: 1 }, { k: 'encargo', n: 2 }, { k: 'fin', codigo: 1 }]
  marcar({ pasos, turnoBase: 2 }, [turno(1), { n: 2, inicio: T + 100, salida: { codigo: 1, en: T + 200 } }], iso(-10))
  assert.deepEqual(pasos, [{ k: 'fin', codigo: 1, detenido: true }, { k: 'encargo', n: 2 }, { k: 'fin', codigo: 1 }])
})
test('un diagnóstico del CLI se conserva en detalle sin cargar ese texto en la lectura ligera', () => {
  const { terminal } = caso(10, { ...turno(1), error: 'Detalle del cierre' }, { detenidoEn: iso(-45) }, { detenido: true })
  assert.equal(filaDe(terminal).motivo, 'Código de salida 1 · Detalle del cierre')
  const foto = ligera({ terminales: [terminal] } as Trabajos, T)
  assert.equal(foto.terminales[0].tablero?.columna, 'detenido')
  assert.equal(filaDe(foto.terminales[0]).motivo, 'Código de salida 1')
  assert.ok(!JSON.stringify(foto).includes('Detalle del cierre'))
})
