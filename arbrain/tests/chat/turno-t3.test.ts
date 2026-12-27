// Turno de Levy estilo T3 Code (15 dic 2026, Daniel firmó la propuesta): texto intercalado con las herramientas en orden,
// plegado «Trabajó N min ›» al terminar (en lugar de reemplazar) e íconos lucide por tipo de acción.
// Bug de origen: los textos de bloques distintos se pegaban («Ahora lo configuro.Lo configuro: …») y, al llegar `result`,
// el texto final reemplazaba todo.
import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import {
  anotarHerramienta, anotarPensamiento, anotarTexto, hayTrabajo, lineaDeTiempo, plegarTurno, tipoDeGrupo, tipoDeLlamada,
  agruparHerramientas, type PasoCronologia, type Tramo, type TipoAccion,
} from '../../src/features/chat/lib/rastro'
import { snapshotMessage } from '../../src/features/chat/lib/durable-recovery'
import { etiquetaPliegue } from '../../src/features/chat/lib/duracion-turno'
import type { ChatMessage, ToolCall } from '../../src/features/chat/hooks/useChat'

const leer = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8')
const resumen = (tramos: Tramo[]) => tramos.map(t => t.tipo === 'pensamiento' ? `P:${t.texto}` : t.tipo === 'texto' ? `T:${t.texto}` : `H:${t.grupos.map(g => g.etiqueta + (g.cuenta ? ` · ${g.cuenta}` : '')).join(' | ')}`)

type Evento = ['texto', string] | ['pensar', string] | ['tool', string, string, string]

/** Lo que hace useChat al llegar los eventos, en orden: texto acumulado, pensamiento, herramientas y cronología. */
function vivir(eventos: Evento[]) {
  const cronologia: PasoCronologia[] = []
  let content = '', thinking = ''
  const toolCalls: ToolCall[] = [], toolInputs: Record<string, string> = {}
  for (const e of eventos) {
    if (e[0] === 'texto') content += anotarTexto(cronologia, e[1], content)
    else if (e[0] === 'pensar') { anotarPensamiento(cronologia, thinking.length, e[1].length); thinking += e[1] }
    else { const [, id, toolName, input] = e; toolCalls.push({ toolId: id, toolName, status: 'done' }); toolInputs[id] = input; anotarHerramienta(cronologia, id) }
  }
  return { content, thinking, cronologia, toolCalls, toolInputs }
}

const cmd = (command: string) => JSON.stringify({ command })
/** El turno de las capturas: 2 textos y 3 grupos de herramientas, intercalados. */
const TURNO: Evento[] = [
  ['tool', 'c1', 'Bash', cmd('python3 arbrain/server/scripts/calendar/mc-event.py list --desde hoy')],
  ['tool', 'c2', 'Bash', cmd('python3 arbrain/server/scripts/calendar/mc-event.py free --dia hoy')],
  ['texto', 'Ahora lo '], ['texto', 'configuro.'],
  ['tool', 'r1', 'Read', JSON.stringify({ file_path: '/Users/x/Developer/artificial-brain/.claude/memory/MEMORY.md' })],
  ['tool', 'r2', 'Grep', JSON.stringify({ pattern: 'calendario', path: '/Users/x/Developer/artificial-brain/.claude/memory' })],
  ['texto', 'Lo configuro: bloqueo de 11:00 a 13:00.'],
  ['tool', 'e1', 'Edit', JSON.stringify({ file_path: '/Users/x/Developer/artificial-brain/.claude/plan/horizontes.md' })],
]

test('segmentación: cada bloque de texto es su paso; el texto vivo abre párrafo y nunca pega dos bloques', () => {
  const v = vivir(TURNO)
  assert.equal(v.content, 'Ahora lo configuro.\n\nLo configuro: bloqueo de 11:00 a 13:00.')
  assert.doesNotMatch(v.content, /configuro\.Lo/)
  assert.deepEqual(v.cronologia.filter(p => p.tipo === 'texto'), [
    { tipo: 'texto', texto: 'Ahora lo configuro.' }, { tipo: 'texto', texto: 'Lo configuro: bloqueo de 11:00 a 13:00.' },
  ])
  // Pensar también corta el bloque (texto → pensamiento → texto son dos párrafos).
  const p = vivir([['texto', 'Uno.'], ['pensar', 'hmm'], ['texto', 'Dos.']])
  assert.equal(p.content, 'Uno.\n\nDos.')
  // Si el bloque nuevo ya trae su salto, no se duplica.
  const s = vivir([['texto', 'Uno.\n\n'], ['tool', 'x', 'Bash', cmd('ls')], ['texto', 'Dos.']])
  assert.equal(s.content, 'Uno.\n\nDos.')
})

test('anotarTexto reemplaza el paso, no lo muta: lo que React ya pintó no cambia por debajo', () => {
  const c: PasoCronologia[] = []
  anotarTexto(c, 'Ho', '')
  const pintado = c.slice(), antes = pintado[0]
  anotarTexto(c, 'la', 'Ho')
  assert.deepEqual(antes, { tipo: 'texto', texto: 'Ho' })
  assert.deepEqual(c, [{ tipo: 'texto', texto: 'Hola' }])
})

test('línea de tiempo en vivo: 3 grupos y 2 textos intercalados como ocurrieron', () => {
  const v = vivir(TURNO)
  assert.deepEqual(resumen(lineaDeTiempo({ ...v })), [
    'H:Revisó el calendario · 2 comandos', 'T:Ahora lo configuro.', 'H:Revisó la memoria · 2 pasos',
    'T:Lo configuro: bloqueo de 11:00 a 13:00.', 'H:Editó horizontes.md',
  ])
})

test('plegado en vivo: con una herramienta al final todo es trabajo; el bloque que se escribe después es la respuesta', () => {
  const v = vivir(TURNO)
  const corriendo = plegarTurno({ ...v, streaming: true })
  assert.equal(corriendo.respuesta, '')
  assert.equal(corriendo.trabajo.filter(t => t.tipo === 'texto').length, 2)
  assert.equal(corriendo.trabajo.filter(t => t.tipo === 'herramientas').length, 3)
  const escribiendo = vivir([...TURNO, ['texto', 'Listo: quedó ']])
  const p = plegarTurno({ ...escribiendo, streaming: true })
  assert.equal(p.respuesta, 'Listo: quedó')
  assert.equal(p.trabajo.length, 5)
})

test('plegado al terminar (Claude): `content` es solo el texto final; lo anterior queda en el trabajo, no se pierde', () => {
  const v = vivir([...TURNO, ['texto', 'Listo: quedó bloqueado.']])
  // `result` cambia `content` por el último bloque (el SDK solo trae ese); la cronología conserva los intermedios.
  const p = plegarTurno({ ...v, content: 'Listo: quedó bloqueado.', streaming: false })
  assert.equal(p.respuesta, 'Listo: quedó bloqueado.')
  assert.deepEqual(resumen(p.trabajo), [
    'H:Revisó el calendario · 2 comandos', 'T:Ahora lo configuro.', 'H:Revisó la memoria · 2 pasos',
    'T:Lo configuro: bloqueo de 11:00 a 13:00.', 'H:Editó horizontes.md',
  ])
  assert.ok(hayTrabajo({ ...v, content: 'x' }, p))
})

test('plegado al terminar (Codex): si el resultado une todos los textos, la respuesta no repite los intermedios', () => {
  const v = vivir([...TURNO, ['texto', 'Listo.']])
  const p = plegarTurno({ ...v, content: 'Ahora lo configuro.\n\nLo configuro: bloqueo de 11:00 a 13:00.\n\nListo.', streaming: false })
  assert.equal(p.respuesta, 'Listo.')
})

test('nunca en blanco: terminó tras una herramienta y sin texto final propio → el último texto sale del pliegue', () => {
  const v = vivir(TURNO)
  const p = plegarTurno({ ...v, content: v.content, streaming: false })
  assert.equal(p.respuesta, 'Lo configuro: bloqueo de 11:00 a 13:00.')
  assert.equal(p.trabajo.filter(t => t.tipo === 'texto').length, 1)
})

test('turnos viejos sin pasos de texto: la respuesta es `content` entero, como antes', () => {
  const p = plegarTurno({ content: 'Hola, ya quedó.', thinking: 'pensé', toolCalls: [{ toolId: 'a', toolName: 'Bash', status: 'done' }], toolInputs: { a: cmd('ls') }, streaming: false })
  assert.equal(p.respuesta, 'Hola, ya quedó.')
  assert.deepEqual(resumen(p.trabajo), ['P:pensé', 'H:Revisó archivos'])
  // Sesión CLI con el razonamiento fundido: sigue fuera de la respuesta.
  assert.equal(plegarTurno({ content: '<!--thinking-->Check.<!--/thinking-->Sí corrió.' }).respuesta, 'Sí corrió.')
  // Respuesta directa: no hay nada que plegar.
  assert.equal(hayTrabajo({ content: 'Hola' }), false)
})

test('historial: snapshotMessage restaura los textos y el plegado sale igual que en vivo (con su JSON de ida y vuelta)', () => {
  const v = vivir([...TURNO, ['texto', 'Listo.']])
  const tools = Object.fromEntries(v.toolCalls.map((t, i) => [t.toolId, { name: t.toolName, input: v.toolInputs[t.toolId], status: 'completed', orden: i }]))
  const restaurado = snapshotMessage(JSON.parse(JSON.stringify({ text: 'Listo.', thinking: '', tools, cronologia: v.cronologia, status: 'completed' })))
  const p = plegarTurno({ ...restaurado, streaming: false })
  assert.equal(p.respuesta, 'Listo.')
  assert.deepEqual(resumen(p.trabajo), resumen(plegarTurno({ ...v, content: 'Listo.', streaming: false }).trabajo))
})

test('voz: los textos intermedios viven bajo data-tts-exclude; la respuesta sale del mismo plegado', () => {
  const rastro = leer('src/features/chat/components/RastroTurno.tsx')
  assert.match(rastro, /data-rastro data-rastro-vivo=\{vivo \? msg\.id : undefined\} data-chat-activity="" data-tts-exclude/)
  const panel = leer('src/features/chat/components/ChatPanel.tsx')
  assert.match(panel, /const plegado = useMemo\(\(\) => isUser \? null : plegarTurno\(msg\)/)
  assert.match(panel, /const respuesta = plegado\?\.respuesta \?\? ''/)
  assert.match(panel, /data-tts-content=\{anterior \? undefined : msg\.id\}/)
  assert.match(panel, /data-tts-exclude=\{anterior \? '' : undefined\}/)
  assert.match(panel, /<CopyBtn text=\{stripThinking\(visible\)\}/)
})

test('pliegue: «Trabajó N min», «Trabajó» sin dato y «Se detuvo tras…» si Daniel lo paró', () => {
  const t = new Date()
  assert.equal(etiquetaPliegue({ timestamp: t, usage: { durationMs: 192_000 } }), 'Trabajó 3 min 12 s')
  assert.equal(etiquetaPliegue({ timestamp: t, usage: { durationMs: 4_000 } }), 'Trabajó 4 s')
  assert.equal(etiquetaPliegue({ timestamp: t }), 'Trabajó')
  assert.equal(etiquetaPliegue({ timestamp: t, usage: { durationMs: 40_000 }, terminalStatus: 'interrupted' }), 'Se detuvo tras 40 s')
})

test('íconos: un tipo de acción por llamada y por grupo (mapa de T3)', () => {
  const l = (toolName: string, input: unknown = {}) => ({ tool: { toolId: toolName, toolName, status: 'done' as const }, input: JSON.stringify(input) })
  const casos: [ReturnType<typeof l>, TipoAccion][] = [
    [l('Bash', { command: 'npm test' }), 'comando'],
    [l('Bash', { command: 'cd x && cat a.md' }), 'leer'],
    [l('Bash', { command: 'rg -n foo src' }), 'buscar'],
    [l('PowerShell', { command: 'npm test' }), 'comando'],
    [l('PowerShell', { command: 'rg -n foo src' }), 'buscar'],
    [l('Read', { file_path: 'a.ts' }), 'leer'],
    [l('Grep', { pattern: 'x' }), 'buscar'],
    [l('Glob', { pattern: '*.ts' }), 'buscar'],
    [l('Edit', { file_path: 'a.ts' }), 'editar'],
    [l('Write', { file_path: 'a.ts' }), 'editar'],
    [l('WebSearch', { query: 'q' }), 'web'],
    [l('WebFetch', { url: 'https://a.com' }), 'web'],
    [l('mcp__manos__web_abrir'), 'web'],
    [l('Agent', { description: 'x' }), 'agente'],
    [l('mcp__cabina__delegar'), 'agente'],
    [l('TodoWrite'), 'tareas'],
    [l('mcp__polar__execute'), 'otro'],
  ]
  for (const [llamada, tipo] of casos) assert.equal(tipoDeLlamada(llamada), tipo, llamada.tool.toolName)
  const v = vivir(TURNO)
  const grupos = agruparHerramientas(v)
  assert.deepEqual(grupos.map(g => tipoDeGrupo(g)), ['comando', 'mezcla', 'editar'])
  assert.equal(tipoDeGrupo({ ...grupos[0], estado: 'error' }), 'error')
  // Cada tipo tiene su ícono lucide, con el nombre del mapa de T3.
  const iconos = leer('src/features/chat/components/IconoAccion.tsx')
  for (const [tipo, icono] of [['comando', 'Terminal'], ['leer', 'Eye'], ['editar', 'SquarePen'], ['web', 'Globe'], ['buscar', 'Search'], ['agente', 'Bot'], ['razonamiento', 'Brain'], ['mezcla', 'Hammer'], ['otro', 'Wrench'], ['tareas', 'ListTodo'], ['error', 'CircleAlert']]) {
    assert.match(iconos, new RegExp(`\\b${tipo}: ${icono},`), tipo)
  }
})

test('mensaje en vivo completo (forma de ChatMessage): el plegado lee también la cronología restaurada sin `streaming`', () => {
  const v = vivir(TURNO)
  const msg: Partial<ChatMessage> = { ...v, role: 'assistant', streaming: undefined }
  // Sin `streaming` es un turno terminado: la respuesta nunca queda en blanco.
  assert.ok(plegarTurno(msg).respuesta.length > 0)
})

test('Codex marca el avance desde el primer delta, incluso sin herramientas y en el historial', () => {
  const item = (text: string) => ({ kind: 'agentMessage', phase: 'commentary', text })
  const vivo = { ...vivir([['texto', 'Inicio']]), streaming: true, runtimeItems: { a: item('Inicio') } }
  assert.equal(plegarTurno(vivo).respuesta, '')
  assert.equal(plegarTurno({ ...vivo, streaming: false }).respuesta, 'Inicio')
  const texto = 'Inicio\n\nAvance\n\nRespuesta parcial'
  const items = { b: item('Avance'), a: item('Inicio'), c: { ...item('Respuesta parcial'), phase: 'final_answer' },
    privado: { kind: 'reasoning', phase: 'commentary', text: 'PRIVADO' } }
  const snapshot = { cronologia: vivir([['texto', texto]]).cronologia, items, text: texto }
  const antes = JSON.stringify(snapshot)
  for (const streaming of [true, false]) {
    const p = plegarTurno({ ...snapshotMessage(snapshot), streaming })
    assert.equal(p.respuesta, 'Respuesta parcial')
    assert.deepEqual(resumen(p.trabajo), ['T:Inicio', 'T:Avance'])
  }
  assert.equal(JSON.stringify(snapshot), antes)
  assert.equal(plegarTurno({ ...vivo, runtimeItems: {}, streaming: true }).respuesta, 'Inicio')
  assert.equal(plegarTurno({ content: texto, runtimeItems: items }).respuesta, texto)
})

test('un prefijo repetido no recorta la respuesta ni convierte un texto ambiguo en avance', () => {
  for (const respuesta of ['Hola de nuevo', 'Hola\n\nOtro párrafo']) {
    const turno = vivir([['texto', 'Hola'], ['tool', 'a', 'Read', '{}'], ['texto', respuesta]])
    const runtimeItems = { a: { kind: 'agentMessage', phase: 'commentary', text: 'Hola' } }
    assert.equal(plegarTurno({ ...turno, content: respuesta }).respuesta, respuesta)
    assert.equal(plegarTurno({ ...turno, runtimeItems, streaming: true }).respuesta, respuesta)
  }
})

test('un espacio antes del salto de párrafo no devuelve avances a la voz y la copia', () => {
  const turno = vivir([['texto', 'Revisión. \n\n'], ['tool', 'a', 'Read', '{}'], ['texto', 'Conclusión.']])
  assert.equal(plegarTurno(turno).respuesta, 'Conclusión.')
})

test('un snapshot con pensamiento sin posición conserva la respuesta al escribir', () => {
  const turno = vivir([['texto', 'Primero'], ['tool', 'a', 'Read', '{}'], ['texto', 'Respuesta en curso']])
  const p = plegarTurno({ ...turno, streaming: true, thinking: 'PRIVADO' })
  assert.equal(p.respuesta, 'Respuesta en curso')
  assert.deepEqual(p.trabajo.filter(t => t.tipo === 'texto'), [{ tipo: 'texto', texto: 'Primero' }])
})
