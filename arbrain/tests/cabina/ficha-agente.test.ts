/**
 * La ficha de un agente (21 dic 2026): objetivo breve, rastro público, equipo padre-hijo-nieto-juez, tokens propios/equipo,
 * pila de navegación y el pulso ámbar compartido. Datos ficticios; nada de sesiones reales.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { equipoFicha, objetivoBreve, pasosDe, pilaAlAbrir, rastroFicha, sinSensibles, tituloModelo, tokensEquipo } from '../../src/features/cabina/panel/ficha-modelo'
import { aplicar, vacia, type Lectura } from '../../src/features/cabina/panel/actividad-modelo'
import { consumoDe } from '../../src/features/cabina/panel/consumo'
import { seguimientoTaller, type Mision } from '../../src/features/cabina/misiones'
import { demoTablero, filaDe, laten, relojEncargo, type FilaTablero } from '../../src/features/cabina/tablero-modelo'

// ── Objetivo ──

test('objetivo breve: la primera frase humana, nunca la logística del encargo', () => {
  assert.deepEqual(objetivoBreve('Mejora el pulso y la ficha de cada agente. Lee /tmp/x/ENCARGO.md íntegro.', 'Título'), { texto: 'Mejora el pulso y la ficha de cada agente', sintetizado: true })
  for (const e of ['Lee /private/tmp/abc/ENCARGO.md completo. Eres el responsable.', 'Eres el responsable de segundo nivel del chat.', 'Modelo único Opus.', '', null, 'Hazlo.', '[Contexto] algo largo de verdad aquí'])
    assert.deepEqual(objetivoBreve(e, 'Chat · Avances'), { texto: 'Chat · Avances', sintetizado: false }, String(e))
  const largo = objetivoBreve(`Prepara ${'una lista de cosas importantes '.repeat(8)}para el lunes.`, 'T')
  assert.ok(largo.texto.length <= 111 && largo.texto.endsWith('…'))
  assert.ok(!/\s…$/.test(largo.texto), 'corta en palabra')
})

// ── Rastro ──

const lectura = (pasos: Lectura['pasos'], corriendo = true): Lectura => ({ pasos, offset: 1, recortado: false, turnoBase: 0, corriendo, harness: 'claude' })
const SECRETO = 'sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'

test('rastro: agrupa por intención, corta en el fallo y no filtra comandos, rutas, salidas ni razonamiento', () => {
  const a = aplicar(vacia(), lectura([
    { k: 'encargo', texto: 'Lee /private/tmp/x/ENCARGO.md', n: 1 },
    { k: 'pensando', tokens: 900 },
    { k: 'herramienta', id: '1', nombre: 'Bash', que: 'Corre', detalle: `curl -H "x-api-key: ${SECRETO}" https://a.b` },
    { k: 'resultado', id: '1', ok: true, salida: `token=${SECRETO}`, lineas: 1 },
    { k: 'herramienta', id: '2', nombre: 'Bash', que: 'Corre', detalle: 'npm test' },
    { k: 'resultado', id: '2', ok: false, salida: 'boom /Users/x/secret.txt', lineas: 1, codigo: 1 },
    { k: 'progreso', id: '2', seg: 14 },
    { k: 'herramienta', id: '3', nombre: 'Bash', que: 'Corre', detalle: 'ls' },
    { k: 'resultado', id: '3', ok: true, salida: '', lineas: 0 },
    { k: 'herramienta', id: '4', nombre: 'Read', que: 'Lee', detalle: '/Users/x/.env' },
    { k: 'herramienta', id: '5', nombre: 'Edit', que: 'Edita', detalle: '/Users/x/a.ts', cambio: { quita: 3, pone: 40 } },
    { k: 'resultado', id: '5', ok: true, salida: '', lineas: 0 },
    { k: 'herramienta', id: '6', nombre: 'Bash', que: 'Corre', detalle: 'x', sub: true },
    { k: 'entrada', texto: 'Mensaje interno de Levy' },
    { k: 'texto', texto: `Listo el primer corte en /Users/x/wt/a.ts con ${SECRETO}\nsegunda línea` },
    { k: 'herramienta', id: '7', nombre: 'Grep', que: 'Busca', detalle: 'password' },
  ]))
  const r = rastroFicha(a)
  assert.deepEqual(r.map(p => [p.tipo, p.estado, p.texto]), [
    ['herramientas', 'error', 'Corrió 2 comandos · falló con código 1'],
    ['herramientas', 'listo', 'Corrió un comando'],
    ['herramientas', 'corriendo', 'Leyendo un archivo'],
    ['herramientas', 'listo', 'Editó un archivo (+40 −3)'],
    ['avance', 'listo', 'Listo el primer corte en … con •••'],
    ['herramientas', 'corriendo', 'Buscando en el código'],
  ])
  assert.equal(r[0].seg, 14)
  assert.equal(r[1].seg, null, 'sin progreso del CLI no hay tiempo inventado')
  const todo = JSON.stringify(r)
  for (const prohibido of [SECRETO, 'curl', 'npm test', '.env', '/Users', 'password', 'boom', 'Mensaje interno', 'ENCARGO', '900'])
    assert.ok(!todo.includes(prohibido), prohibido)
  assert.equal(pasosDe(r, a), 6, 'el subagente interno de su CLI no cuenta como paso suyo')
})

test('rastro: al terminar nada queda «corriendo» y el fin se dice en palabras', () => {
  const a = aplicar(vacia(), lectura([
    { k: 'herramienta', id: '1', nombre: 'WebSearch', que: 'Busca', detalle: 'q' },
    { k: 'fin', codigo: 0 },
  ], false))
  assert.deepEqual(rastroFicha(a).map(p => [p.estado, p.texto]), [['listo', 'Buscó en la web'], ['listo', 'Terminó su turno']])
  const det = aplicar(vacia(), lectura([{ k: 'fin', codigo: 143, detenido: true }], false))
  assert.deepEqual(rastroFicha(det).map(p => [p.estado, p.texto]), [['error', 'Se detuvo el paso']])
  assert.deepEqual(rastroFicha(vacia()), [])
})

test('sinSensibles quita llaves, rutas y deja solo el dominio de una URL', () => {
  assert.equal(sinSensibles(`ver ~/Developer/wt/a.md y https://x.com/p?token=1 con ghp_${'a'.repeat(20)}`), 'ver … y x.com con •••')
})

test('sinSensibles quita rutas de Windows (unidad y UNC) sin tocar URLs ni «nota: algo»', () => {
  assert.equal(sinSensibles('Edité C:\\Users\\Ana María\\app\\x.ts y pasan las pruebas'), 'Edité … y pasan las pruebas')
  assert.equal(sinSensibles('ver d:/trabajo/plan.md o \\\\equipo\\datos\\a.txt'), 'ver … o …')
  assert.equal(sinSensibles('No encuentro C:\\repo\\x.ts y por eso la prueba login/logout falla'), 'No encuentro … y por eso la prueba login/logout falla')
  assert.equal(sinSensibles('nota: algo en https://x.com/p'), 'nota: algo en x.com')
  assert.equal(objetivoBreve('Revisa el informe de C:\\trabajo y resume', 'Resumen').texto, 'Resumen')
})

test('rastro: PowerShell cuenta como comando, igual que Bash', () => {
  const a = aplicar(vacia(), lectura([{ k: 'herramienta', id: '1', nombre: 'PowerShell', que: 'Corre', detalle: 'dir' }], false))
  assert.deepEqual(rastroFicha(a).map(p => p.texto), ['Corrió un comando'])
})

test('la ficha no expone pensamiento en texto mixto ni acceso incluido en enlaces y diagnósticos', () => {
  const privados = ['<!--thinking-->INTERNO<!--/thinking-->', 'Avance <think>INTERNO', 'Razonamiento privado: INTERNO']
  const act = aplicar(vacia(), lectura([
    ...privados.map(texto => ({ k: 'texto' as const, texto })),
    { k: 'texto', texto: 'Ver https://persona:INTERNO@ejemplo.test/ruta?token=INTERNO' },
    { k: 'error', texto: 'Conexión fallida. Authorization: Bearer INTERNO' },
  ]))
  const r = rastroFicha(act)
  assert.deepEqual(r.map(p => p.texto), ['Ver ejemplo.test', 'Conexión fallida. •••'])
  for (const t of [...privados, 'Prepara un resumen con token=INTERNO'])
    assert.equal(objetivoBreve(t, 'Resumen').texto, 'Resumen')
})

// ── Equipo ──

function escenario() {
  const datos = demoTablero()
  datos.terminales = datos.terminales.filter(t => t.estado === 'trabajando').slice(0, 4)
  for (const [i, t] of datos.terminales.entries()) {
    t.id = i + 1
    Object.assign(t.subagente!, { id: t.id, nombre: `Agente ${t.id}`, origen: 'A', creado: new Date(1000 * t.id).toISOString() })
  }
  Object.assign(datos.terminales[3].subagente!, { evaluacionDe: 1, origen: null, nombre: 'Revisión' })
  const filas: FilaTablero[] = datos.terminales.map(t => ({ ...filaDe(t), origen: 'A' }))
  const reparto: Mision = { id: 'prueba', titulo: '', objetivo: '', miembros: filas.map(f => ({
    id: Number(f.id), nombre: f.nombre, rol: '', creado: f.creado,
    ...(f.id === 2 && { dirigidoPor: 1 }), ...(f.id === 3 && { lanzadoPor: 2 }), ...(f.id === 4 && { evalua: 1 }),
  })) }
  const equipo = (id: number) => equipoFicha(filas, seguimientoTaller([reparto], filas).porFila, id)
  return { filas, reparto, equipo }
}
const ids = (xs: { id: number | string }[]) => xs.map(x => x.id)

test('equipo: padre, hijo, nieto y juez, cada uno con su ficha y sin duplicados', () => {
  const { equipo } = escenario()
  const raiz = equipo(1)
  assert.equal(raiz.padre, null)
  assert.deepEqual(ids(raiz.hijos), [2])
  assert.deepEqual(ids(raiz.jueces), [4])
  assert.equal(raiz.nietos, 1)
  const hijo = equipo(2)
  assert.equal(hijo.padre?.id, 1)
  assert.deepEqual(ids(hijo.hijos), [3])
  assert.deepEqual(ids(hijo.jueces), [])
  const nieto = equipo(3)
  assert.equal(nieto.padre?.id, 2)
  assert.deepEqual(ids(nieto.hijos), [])
  assert.equal(equipo(4).padre?.id, 1, 'el juez sabe a quién evalúa')
  assert.deepEqual(equipo(99), { padre: null, hijos: [], jueces: [], nietos: 0 })
})

test('equipo: otro hilo o un ciclo no crean vínculos', () => {
  const { filas, reparto, equipo } = escenario()
  filas[1].origen = 'B'
  assert.equal(equipo(2).padre, null, 'hilo distinto: no es su hijo')
  assert.deepEqual(ids(equipo(1).hijos), [])
  filas[1].origen = 'A'
  Object.assign(reparto.miembros[0], { dirigidoPor: 3 })
  for (const id of [1, 2, 3]) {
    const e = equipo(id)
    assert.ok(!ids(e.hijos).includes(id) && e.padre?.id !== id, `sin autorreferencia en ${id}`)
  }
})

// ── Tokens y tiempos ──

test('tokens: equipo sin duplicar hijos, sin cifra no es cero, los propios salen de la fuente real', () => {
  assert.deepEqual(tokensEquipo([{ id: 2, tokens: 1000 }, { id: 2, tokens: 1000 }, { id: 'sdk:a', tokens: 500 }, { id: 3, tokens: null }]), { tokens: 1500, medidos: 2, total: 3 })
  assert.deepEqual(tokensEquipo([{ id: 3, tokens: null }, { id: 4, tokens: 0 }]), { tokens: null, medidos: 0, total: 2 })
  assert.deepEqual(tokensEquipo([]), { tokens: null, medidos: 0, total: 0 })
  const base = { harness: 'claude', modelo: 'claude-opus-5-5', ctxPct: null, turno: 'trabajando' as const, pregunta: false, mensajes: [], titulo: null }
  assert.equal(consumoDe({ conversacion: { ...base, tokens: null } }).tokens, null, 'sin lectura: sin dato')
  assert.equal(consumoDe({ conversacion: { ...base, tokens: 48_210 } }).tokens, 48_210)
  // Un nuevo reporte reemplaza al anterior (acumulado de la sesión), no se suma: dos lecturas iguales no duplican.
  const t = { conversacion: { ...base, tokens: 48_210 } }
  assert.equal(consumoDe(t).tokens, consumoDe(t).tokens)
})

test('tiempos: sin creación válida no hay inicio ni total inventados', () => {
  const ahora = Date.parse('2026-12-21T13:20:00Z')
  const f = { tipo: 'encargo' as const, columna: 'trabajando' as const, creado: new Date(ahora - 12 * 60_000).toISOString(), latido: null, inicioTurno: undefined, desde: ahora - 12 * 60_000, fin: ahora }
  const r = relojEncargo(f, ahora)
  assert.equal(r.inicio, ahora - 12 * 60_000)
  assert.equal(r.total, '12 min')
  assert.equal(relojEncargo({ ...f, creado: 'no' }, ahora).total, null)
})

// ── Navegación ──

test('pila de fichas: apila al bajar, recorta al volver a un ancestro, sin crecer sin fin', () => {
  let pila = pilaAlAbrir([], 1, 2)
  assert.deepEqual(pila, [1])
  pila = pilaAlAbrir(pila, 2, 3)
  assert.deepEqual(pila, [1, 2])
  assert.deepEqual(pilaAlAbrir(pila, 3, 1), [], 'abrir al abuelo desde el nieto no forma bucle')
  assert.deepEqual(pilaAlAbrir(pila, 3, 3), [1, 2])
  assert.deepEqual(pilaAlAbrir([], null, 5), [])
  let larga: number[] = []
  for (let i = 0; i < 40; i++) larga = pilaAlAbrir(larga, i, i + 1)
  assert.equal(larga.length, 24)
})

// ── Modelo legible ──

test('el título del modelo dice «pedido, sin medir» una sola vez y con nombre legible', () => {
  const f = { harness: 'codex', coherencia: { modelo: { pedido: 'gpt-6.3-astra', efectivo: null, estado: 'sin-medir' }, esfuerzo: { pedido: 'high', efectivo: null, estado: 'sin-medir' } } } as unknown as FilaTablero
  const t = tituloModelo(f, { texto: 'GPT-6.3 Astra', medido: false })
  assert.equal(t, 'Codex · GPT-6.3 Astra · esfuerzo high (pedido, sin medir)')
  assert.equal(t.match(/sin medir/g)?.length, 1)
})

// ── El pulso ámbar ──

const css = (archivo: string) => readFileSync(join(__dirname, '../../src/features/cabina/panel', archivo), 'utf8')

test('pulso: un solo ritmo de opacidad para punto, robots y ficha; quieto con movimiento reducido', () => {
  const panel = css('panel.module.css'), tablero = css('tablero.module.css')
  const fotograma = /@keyframes pulsoAgente \{([^}]*\}[^}]*)\}/
  const [p, t] = [panel.match(fotograma)?.[1], tablero.match(fotograma)?.[1]]
  assert.ok(p && t)
  assert.equal(p, t, 'mismos fotogramas en los dos módulos')
  assert.ok(!/transform|scale|box-shadow|filter|translate/.test(p), 'solo opacidad')
  const minimo = Number(/--pulso-agente-min, ([\d.]+)/.exec(p)?.[1])
  assert.ok(minimo >= 0.35 && minimo < 1, 'nunca se apaga del todo')
  for (const [hoja, selector] of [[panel, '.puntoVivo'], [panel, ".tipo[data-estado='trabajando'] > .punto[data-estado='trabajando']"], [tablero, '.agenteActivo[data-pulso]']] as const) {
    assert.ok(hoja.includes(`${selector} { animation: pulsoAgente var(--pulso-agente-ritmo, 2.4s) ease-in-out infinite; }`) || hoja.includes(`${selector}, `), selector)
    const reducido = hoja.split('@media (prefers-reduced-motion: reduce)').slice(1).some(b => b.slice(0, 200).includes(selector))
    assert.ok(reducido, `${selector} se queda quieto con movimiento reducido`)
  }
})

test('pulso: solo con señal fresca; detenido, espera o error no laten', () => {
  const ahora = 10 * 60_000
  const fresco = { ultimaEscritura: ahora - 30_000, procesoVivo: true } as FilaTablero['latido']
  assert.equal(laten({ columna: 'trabajando', latido: fresco }, ahora), true)
  assert.equal(laten({ columna: 'trabajando', latido: { ...fresco!, ultimaEscritura: ahora - 5 * 60_000 } }, ahora), false)
  for (const columna of ['detenido', 'te-espera', 'falló', 'murió', 'listo'] as const) assert.equal(laten({ columna, latido: fresco }, ahora), false, columna)
})
