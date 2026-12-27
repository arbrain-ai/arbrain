import { afterEach, test } from 'node:test'
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { esComandoSinEncargo, tituloDeMensaje, tituloEnVivo, tituloTrasComando } from '../../src/features/chat/lib/titulo-comando'
import { titularTrasComando } from '../../src/features/chat/lib/acciones-conversacion'
import { useRecientesStore } from '../../src/features/chat/stores/recientes-store'
import type { ChatSession } from '../../src/features/chat/hooks/useChatHistory'
import { correr, type Base } from '../../scripts/titulos-comando'

// 22 dic 2026: «no sé por qué el nombre effort low». Todo con datos de mentira: ni red ni base.

test('qué es un comando sin encargo: ajustes y consultas sí; encargos, rutas y texto no', () => {
  for (const t of ['/effort low', '/model claude-opus-5-6', '  /ultracode on ', '/fast', '/compact']) assert.equal(esComandoSinEncargo(t), true, t)
  for (const t of ['/goal termina el guion', '/loop 5m revisa', '/code-review high', '/Users/usuario/foto.png', '/modelo', 'usa /effort low', '/effort low\ny haz un plan', '']) {
    assert.equal(esComandoSinEncargo(t), false, t)
  }
})

test('el primer mensaje real da el título, aunque antes haya varios comandos', () => {
  assert.equal(tituloTrasComando('/effort low', ['/effort low', '/model opus', 'Ayúdame con el plan', 'y otra cosa']), 'Ayúdame con el plan')
  assert.equal(tituloTrasComando('/model opus', ['/model opus', '/goal termina el guion']), '/goal termina el guion')
  assert.equal(tituloTrasComando('/effort low', ['/effort low']), null, 'sin mensaje real se queda')
})

test('un título puesto a mano no se pisa', () => {
  assert.equal(tituloTrasComando('Mis pruebas', ['/effort low', 'Ayúdame con el plan']), null)
  assert.equal(tituloTrasComando('/model apuntes', ['/effort low', 'Ayúdame con el plan']), null, 'parece comando, pero nadie lo envió aquí')
  assert.equal(tituloTrasComando('/effort low', ['Ayúdame con el plan', 'sigue']), null)
})

test('recorte: una línea, 55 caracteres, sin la marca de la nota de voz ni el adjunto', () => {
  assert.equal(tituloDeMensaje('[Nota de voz]: hola\n  qué tal'), 'hola qué tal')
  const largo = tituloDeMensaje('palabra '.repeat(20))
  assert.ok(largo.endsWith('…') && largo.length <= 56, largo)
})

test('en vivo solo cuenta lo que acaba de salir: una vieja no cambia de nombre al abrirla', () => {
  const ahora = Date.UTC(2026, 11, 22, 14)
  const hilo = (min: number) => [
    { role: 'user', content: '/effort low', timestamp: new Date(ahora - 90 * 60_000) },
    { role: 'assistant', content: 'Listo', timestamp: new Date(ahora - 90 * 60_000) },
    { role: 'user', content: 'Ayúdame con el plan', timestamp: new Date(ahora - min * 60_000) },
  ]
  assert.equal(tituloEnVivo('/effort low', hilo(1), ahora), 'Ayúdame con el plan')
  assert.equal(tituloEnVivo('/effort low', hilo(80), ahora), null)
})

// ── La escritura, con un servidor de mentira que recuerda (así se prueba «tras recargar») ──
const ISO = '2026-12-22T14:00:00.000Z'
const ses = (title: string): ChatSession => ({ id: 'c1', title, is_favorite: false, profile_id: null, created_at: ISO, updated_at: ISO, last_message_at: ISO })
const fetchReal = globalThis.fetch
afterEach(() => { globalThis.fetch = fetchReal; useRecientesStore.setState({ traidas: [], sesiones: [], fijadas: [] }) })
function servidor(titulo: string, { falla = false } = {}) {
  const st = { titulo, escrituras: 0 }
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      if (falla) return new Response('{"error":"caído"}', { status: 503 })
      st.escrituras++
      st.titulo = (JSON.parse(String(init.body)) as { title: string }).title
    }
    return Response.json({ session: ses(st.titulo) })
  }) as typeof fetch
  useRecientesStore.setState({ traidas: [ses(titulo)] })
  return st
}
const enPantalla = () => useRecientesStore.getState().traidas[0].title

test('se guarda en el servidor y se ve al momento; al recargar sigue ahí', async () => {
  const st = servidor('/effort low')
  assert.equal(await titularTrasComando('c1', '/effort low', 'Ayúdame con el plan'), true)
  assert.equal(enPantalla(), 'Ayúdame con el plan')
  const { session } = await (await fetch('/api/chat/sessions/c1')).json() as { session: ChatSession }
  assert.equal(session.title, 'Ayúdame con el plan')
  assert.equal(st.escrituras, 1)
})

test('si la renombraron desde otro aparato, gana ese nombre y no se escribe', async () => {
  const st = servidor('/effort low')
  st.titulo = 'Mi nombre'
  assert.equal(await titularTrasComando('c1', '/effort low', 'Ayúdame con el plan'), false)
  assert.equal(st.escrituras, 0)
  assert.equal(enPantalla(), 'Mi nombre')
})

test('si el servidor falla, la pantalla no promete un nombre que no se guardó', async () => {
  servidor('/effort low', { falla: true })
  assert.equal(await titularTrasComando('c1', '/effort low', 'Ayúdame con el plan'), false)
  assert.equal(enPantalla(), '/effort low')
})

test('el chat abierto usa la regla con el título vigente y el hilo completo', () => {
  const panel = readFileSync(new URL('../../src/features/chat/components/ChatPanel.tsx', import.meta.url), 'utf8')
  assert.match(panel, /useTituloTrasComando\(\{ sesion: activeSession, titulo: tituloVigente, mensajes: messages, completo: !loadingSession && !hasMoreHistory \}\)/)
})

// ── El script de las que ya existen ──
function baseFalsa() {
  const filas = new Map<string, { title: string; mensajes: string[] }>([
    ['a', { title: '/effort low', mensajes: ['/effort low', 'Ideas para el evento'] }],
    ['b', { title: '/model opus', mensajes: ['/model opus'] }],
    ['c', { title: '/model apuntes', mensajes: ['/effort low', 'Otra cosa'] }],
    ['d', { title: '/goal cerrar el mes', mensajes: ['/goal cerrar el mes'] }],
    ['e', { title: 'Plan de enero', mensajes: ['/effort low', 'Otra cosa'] }],
    ['f', { title: '/fast on', mensajes: ['/fast on', 'Revisa el embudo'] }],
  ])
  const escritas: string[] = []
  const base: Base = {
    conBarra: async () => [...filas].filter(([, f]) => f.title.startsWith('/')).map(([id, f]) => ({ id, title: f.title })),
    mensajes: async (id) => filas.get(id)!.mensajes,
    renombrar: async (id, anterior, nuevo) => {
      const f = filas.get(id)!
      if (f.title !== anterior) return false
      f.title = nuevo; escritas.push(id)
      return true
    },
  }
  return { base, filas, escritas }
}

test('script: por defecto es simulacro, lista id, actual y propuesto, y no escribe', async () => {
  const { base, escritas } = baseFalsa(), lineas: string[] = []
  const { propuestas } = await correr(base, [], (l) => lineas.push(l))
  assert.deepEqual(propuestas, [
    { id: 'a', actual: '/effort low', propuesto: 'Ideas para el evento' },
    { id: 'f', actual: '/fast on', propuesto: 'Revisa el embudo' },
  ])
  assert.deepEqual(escritas, [])
  assert.match(lineas[0], /^a .*«\/effort low».*«Ideas para el evento»/)
  assert.match(lineas.at(-1)!, /Simulacro: 2 .*No se escribió nada/)
})

test('script: solo --aplicar escribe, y respeta la que cambió de nombre a media corrida', async () => {
  const { base, filas, escritas } = baseFalsa()
  const mensajes = base.mensajes
  base.mensajes = async (id) => { if (id === 'f') filas.get('a')!.title = 'La nombré yo'; return mensajes(id) }
  const { cambiadas } = await correr(base, ['--aplicar'], () => {})
  assert.equal(cambiadas, 1)
  assert.deepEqual(escritas, ['f'])
  assert.equal(filas.get('a')!.title, 'La nombré yo')
  assert.equal(filas.get('c')!.title, '/model apuntes')
})
