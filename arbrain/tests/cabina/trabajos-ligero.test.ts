// La lectura ligera de trabajos (14 dic 2026, datos del iPhone): el punto del chat, la píldora de agentes, el botón del
// panel y la tarjeta de tareas del turno la leen en vez de la completa. Con la MISMA foto, la ligera tiene que dar
// exactamente lo mismo que la completa en todo lo que ellos calculan; si no, alguna vista perdió dato.
import { before, test } from 'node:test'
import { strict as assert } from 'node:assert'
import { gzipSync } from 'node:zlib'
import { armarTablero, cuentas, resumenPildora } from '../../src/features/cabina/tablero-modelo'
import { preguntaSuelta, esperaALevy, URL_TRABAJOS_LIGERO, trabajandoAhora, trabajandoEn, urlTrabajos, type EstadoTablero, type TareaInterna, type Terminal, type Trabajos } from '../../src/features/cabina/trabajos-modelo'
import { urlPanel, urlPanelLigero } from '../../src/features/cabina/panel/datos'
import { firmaRevision, pideRevision } from '../../src/features/cabina/panel/pendientes'
import { hijosEnCursoPorConversacion } from '../../src/features/chat/lib/turnos-activos'
import { reconciliarConPanel } from '../../src/features/chat/lib/tareas-turno'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const fuente = (ruta: string) => readFileSync(fileURLToPath(new URL(`../../${ruta}`, import.meta.url)), 'utf8')

const AHORA = Date.parse('2026-12-14T18:00:00Z')
const HORA = 3_600_000
let semilla = 7
/** Texto que no se comprime solo, como el de verdad. */
const texto = (n: number) => Array.from({ length: n }, () => String.fromCharCode(97 + ((semilla = (semilla * 1103515245 + 12345) % 2147483648) % 26))).join('')

const tab = (columna: EstadoTablero['columna'], horas: number, vivo = false): EstadoTablero => ({
  columna, motivo: texto(30), paso: texto(20), desde: AHORA - horas * HORA - 60_000,
  latido: { ultimaEscritura: AHORA - horas * HORA, procesoVivo: vivo, edadMs: horas * HORA, umbralMs: 20 * 60_000 },
})
const mensajes = () => Array.from({ length: 8 }, (_, i) => ({ rol: i % 2 ? 'assistant' as const : 'user' as const, texto: texto(400), herramientas: ['Read'] }))
function encargo(id: number, origen: string | null, tablero: EstadoTablero, o: Partial<Terminal> = {}, sub: Partial<NonNullable<Terminal['subagente']>> = {}): Terminal {
  return {
    id, pid: id + 10, titulo: texto(50), cwd: `/wt/${id}`, proc: 'claude', estado: tablero.columna === 'trabajando' ? 'trabajando' : 'esperando',
    actividad: texto(30), ultimaAccion: 'Edit(src/a.ts)', ultimas: [texto(120), texto(120)], origen: 'sin-pantalla', tablero,
    conversacion: { harness: 'claude', modelo: 'claude-opus-5-5', ctxPct: 10, turno: 'terminado', pregunta: false, tokens: 9, mensajes: mensajes(), titulo: texto(20) },
    subagente: { id, nombre: `encargo ${id}`, harness: 'claude', encargo: texto(1800), cwd: '/wt', creado: new Date(tablero.desde! - 1000).toISOString(), origen, ...sub },
    ...o,
  }
}
const interna = (id: string, conversacion: string, estado: TareaInterna['estado'], tipo: TareaInterna['tipo'] = 'subagente', nota?: string): TareaInterna => ({
  id, tipo, descripcion: texto(60), estado, desde: new Date(AHORA - 2 * HORA).toISOString(), actualizado: new Date(AHORA - HORA).toISOString(),
  ...(estado !== 'trabajando' ? { fin: new Date(AHORA - HORA).toISOString() } : {}), conversacion, turno: 'turno-1', resumen: texto(200), ...(nota ? { nota } : {}),
})

const conPregunta = encargo(4, 'chat-a', tab('te-espera', 0.2, true), {}, { pregunta: { texto: texto(300), tipo: 'pregunta', desde: AHORA }, sinCoordinador: 'No se sabe qué conversación de Levy lo lanzó' })
const sesionTuya: Terminal = { ...encargo(9, null, tab('listo', 0.1)), subagente: undefined, tablero: undefined, estado: 'esperando' }
sesionTuya.conversacion = { ...sesionTuya.conversacion!, pregunta: true }
const COMPLETA: Trabajos = {
  fuente: 'motor', sfterm: false, leidoEn: new Date(AHORA).toISOString(),
  terminales: [
    encargo(1, 'sdk:chat-a', tab('trabajando', 0, true)),
    encargo(2, 'chat-a', tab('listo', 3)),
    encargo(3, 'chat-a', tab('falló', 5)),
    conPregunta,
    encargo(5, 'chat-b', tab('listo', 2), {}, { recibido: new Date(AHORA - HORA).toISOString() }),
    encargo(6, 'chat-b', tab('murió', 30)),           // anteriores: hace más de un día
    encargo(7, 'chat-a', tab('listo', 24 * 60)),      // de octubre
    encargo(8, null, tab('trabajando', 0.1, true)),
    sesionTuya,
    { ...encargo(10, null, tab('listo', 1)), subagente: undefined, tablero: undefined, conversacion: undefined, proc: 'zsh', estado: 'terminal' },
    { ...encargo(11, null, tab('listo', 1)), subagente: undefined, tablero: undefined, estado: 'trabajando' },
  ],
  internas: [
    interna('i1', 'chat-a', 'trabajando'), interna('i2', 'sdk:chat-b', 'trabajando', 'comando'),
    interna('i3', 'chat-a', 'completada'), interna('i4', 'chat-b', 'falló', 'subagente', 'se cayó la red'), interna('i5', 'chat-a', 'detenida', 'comando'),
  ],
  servidores: [{ puerto: 3300, proceso: 'node', nombre: 'web' }],
  servicios: [{ label: 'com.levy.x', pid: 1, estado: 'corriendo', codigo: 0, explicacion: texto(100) }],
  procesos: [],
}
// Ruta en variable: la proyección vive en el daemon y su cadena de tipos (better-sqlite3, el SDK) no entra al chequeo de la
// web (tests/plataforma/web-sin-daemon.test.ts). La prueba de la proyección sola: server/src/cabina/trabajos-ligero.test.ts.
const RUTA_LIGERO = '../../server/src/cabina/trabajos-ligero.ts'
let LIGERA: Trabajos
before(async () => {
  const { trabajosLigeros } = await import(RUTA_LIGERO) as { trabajosLigeros: (d: Trabajos, ahora: number) => Trabajos }
  LIGERA = trabajosLigeros(COMPLETA, AHORA)
})

test('la URL ligera es una sola, distinta de la completa, y los cuatro lectores del chat la usan', () => {
  assert.equal(URL_TRABAJOS_LIGERO, '/api/cabina/trabajos?ligero=1')
  assert.equal(urlPanelLigero, URL_TRABAJOS_LIGERO)
  assert.notEqual(urlPanel(false), urlPanelLigero)
  assert.equal(urlPanel(false), urlTrabajos(6))
  for (const archivo of ['src/features/chat/hooks/useChatHistory.ts', 'src/features/cabina/panel/pendientes.ts', 'src/features/cabina/panel/BotonPanel.tsx', 'src/features/chat/components/AgentTaskCard.tsx']) {
    const f = fuente(archivo)
    assert.match(f, /urlPanelLigero/, archivo)
    assert.doesNotMatch(f, /urlPanel\(false\)/, archivo)
  }
  // La ruta la pasa al daemon y el daemon la proyecta.
  assert.match(fuente('src/app/api/cabina/[que]/route.ts'), /q\.get\('ligero'\) === '1' \? \{ ligero: true \}/)
  assert.match(fuente('server/src/server.ts'), /parsed\.ligero === true \? .*trabajosLigeros\(foto\)/)
})

test('punto del chat: los mismos hijos vivos por conversación', () => {
  const hijos = (d: Trabajos) => [...hijosEnCursoPorConversacion(d.internas ?? [], d.terminales)].sort()
  assert.deepEqual(hijos(LIGERA), hijos(COMPLETA))
  assert.ok(hijos(COMPLETA).length > 0)
})

test('botón del panel y conversación: lo mismo trabajando', () => {
  assert.deepEqual(trabajandoAhora(LIGERA), trabajandoAhora(COMPLETA))
  for (const c of ['chat-a', 'sdk:chat-b', 'otra']) assert.equal(trabajandoEn(LIGERA, c), trabajandoEn(COMPLETA, c), c)
})

test('píldora de agentes: mismas cuentas y mismo resumen en cada conversación', () => {
  for (const c of ['chat-a', 'sdk:chat-a', 'chat-b', 'otra']) {
    const [l, f] = [armarTablero(LIGERA, c, AHORA), armarTablero(COMPLETA, c, AHORA)]
    assert.equal(cuentas(l).trabajando, cuentas(f).trabajando, c)
    assert.deepEqual(resumenPildora(l), resumenPildora(f), c)
    for (const col of ['trabajando', 'te-espera', 'falló', 'murió', 'listo'] as const) assert.deepEqual(l[col].map(x => x.id), f[col].map(x => x.id), `${c} ${col}`)
  }
  assert.ok(resumenPildora(armarTablero(COMPLETA, 'chat-a', AHORA)).length >= 3)
})

test('quién pregunta y a quién: las mismas terminales y la misma firma de revisado', () => {
  const de = (d: Trabajos, regla: (t: Terminal) => boolean) => d.terminales.filter(regla).map(firmaRevision)
  for (const [regla, cuantas] of [[pideRevision, 1], [esperaALevy, 1], [preguntaSuelta, 1]] as const) {
    assert.deepEqual(de(LIGERA, regla), de(COMPLETA, regla))
    assert.equal(de(COMPLETA, regla).length, cuantas)
  }
})

test('tarjeta de tareas del turno: el mismo estado y la misma nota al reconciliar', () => {
  const tareas = ['i1', 'i2', 'i3', 'i4', 'i5', 'desaparecida'].map(taskId => ({ taskId, status: 'running' as const, description: taskId }))
  const r = (d: Trabajos) => reconciliarConPanel(tareas as never, d.internas, AHORA, () => AHORA - HORA)
  assert.deepEqual(r(LIGERA), r(COMPLETA))
})

test('pesa una fracción: sin encargos, mensajes, pantallas ni máquina', () => {
  const [l, f] = [gzipSync(JSON.stringify(LIGERA)).length, gzipSync(JSON.stringify(COMPLETA)).length]
  assert.ok(l * 5 < f, `ligera ${l} B contra completa ${f} B`)
  assert.equal(LIGERA.terminales.find(t => t.id === 1)?.subagente?.encargo, '')
  assert.deepEqual(LIGERA.servicios, [])
  assert.ok(!LIGERA.terminales.some(t => t.id === 6 || t.id === 7), 'lo de hace más de un día que nada cuenta no viaja')
})
