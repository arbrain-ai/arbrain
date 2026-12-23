import { test, after, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import type { ChatSession } from '../../src/features/chat/hooks/useChatHistory'
import type { OfflineChatEnvelope } from '../../src/features/chat/lib/offline-envelope'
import type { LiveChatController } from '../../src/features/live/controller'

// ChatPanel y useChat reales. Sólo hay DOM en memoria, sin servidor, credenciales ni IndexedDB del dispositivo.
const dom = new Window({ url: 'https://chat.invalid/chat' })
for (const key of [
  'window', 'document', 'localStorage', 'sessionStorage', 'navigator', 'CustomEvent', 'Event', 'HTMLElement',
  'CSS', 'MutationObserver', 'ResizeObserver', 'IntersectionObserver', 'getComputedStyle',
  'requestAnimationFrame', 'cancelAnimationFrame', 'location',
]) {
  Object.defineProperty(globalThis, key, { configurable: true, value: Reflect.get(dom, key) })
}
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const { createRoot } = require('react-dom/client') as typeof import('react-dom/client')
function simular(nombre: string, exports: unknown) {
  const id = require.resolve(nombre)
  require.cache[id] = { id, filename: id, loaded: true, exports } as NodeModule
}
require.extensions['.css'] = mod => { mod.exports = {} }
const nada = () => null
simular('next/dynamic', () => ({ content }: { content: string }) => content)
simular('@/hooks/useAuth', { useAuth: () => ({ profile: { id: 'qa' } }) })
const canal = { on: () => canal, subscribe: () => canal }
simular('@/lib/supabase/client', { createClient: () => ({ channel: () => canal, removeChannel: nada }) })
simular('@/features/chat/components/ChatSessions', { ChatSessions: nada })
simular('@/features/chat/components/VoiceInput', { VoiceInput: nada })
simular('@/features/chat/components/MarkdownMessage', { stripThinking: (s: string) => s })
simular('@/features/cabina/Cabina', { CabinaDelMensaje: nada, CabinaProvider: ({ children }: { children: React.ReactNode }) => children })
simular('@/features/cabina/panel/AgentesTrabajando', { AgentesTrabajando: nada })
simular('@/features/chat/components/ChatDraftStatus', { ChatDraftStatus: nada })
const ahora = new Date().toISOString()
const sessions: ChatSession[] = ['A', 'B'].map(id => ({
  id, profile_id: 'qa', account: 'yt', title: 'Fijada ' + id, is_favorite: true, created_at: ahora, updated_at: ahora,
}))
const pagina = (id: string) => ({
  hasMore: false,
  messages: [{
    session_id: id, id: 'historia-' + id, role: 'assistant', content: 'historia-' + id, created_at: ahora,
    metadata: { usage: { engine: 'codex', contextUsed: id === 'A' ? 11 : 22, contextTotal: 100 } },
  }],
})
const borradores = require('@/features/chat/lib/composer-drafts') as typeof import('../../src/features/chat/lib/composer-drafts')
const drafts = new borradores.ComposerDrafts({
  get: async key => ({ value: { input: key.includes('"A"') ? 'borrador-A' : key.includes('"B"') ? 'borrador-B' : '' } }),
  set: async () => {},
})
simular('@/features/chat/lib/composer-drafts', { ...borradores, composerDrafts: drafts })
const history = {
  sessions, markRead: nada, createSession: async () => sessions[0], loadMessages: async (id: string) => pagina(id),
  fetchSessionWithMessages: async (id: string) => ({ session: sessions.find(s => s.id === id)!, ...pagina(id) }),
}
simular('@/features/chat/hooks/useChatHistory', { useChatHistory: () => history })
const disco = new Map<string, Promise<unknown>>()
const cola: OfflineChatEnvelope[] = []
const sincronizacion = { syncChatQueue: async () => {} }
simular('@/lib/local-first', {
  queueChatPrompt: async ({ localContext }: { localContext: { chatEnvelope: OfflineChatEnvelope } }) => {
    cola.push(localContext.chatEnvelope)
    return { id: 'cola-' + localContext.chatEnvelope.turnId }
  },
  acknowledgeQueuedChat: async () => {}, isOnline: () => true, listSyncQueue: async () => [],
  syncChatQueue: () => sincronizacion.syncChatQueue(),
  getCachedSnapshot: async (key: string) => disco.get(key), cacheSnapshot: async () => {},
})

// El transporte simulado entrega eventos incluso después de abortar. El panel
// debe rechazarlos por identidad aunque la red ya los hubiera entregado.
function flujo() {
  let control!: ReadableStreamDefaultController<Uint8Array>
  let cancelado = false
  const body = new ReadableStream<Uint8Array>({ start(c) { control = c }, cancel() { cancelado = true } })
  return {
    response: new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }),
    emitir: (...eventos: unknown[]) => control.enqueue(new TextEncoder().encode(eventos.map(e => 'data: '+JSON.stringify(e)+'\n\n').join(''))),
    cerrar: () => { if (!cancelado) control.close() },
  }
}
const vivos = new Map<string, Response | Promise<Response>>()
const envios: OfflineChatEnvelope[] = []
globalThis.fetch = async (url, init) => {
  const ruta = new URL(String(url), location.href)
  if (ruta.pathname === '/api/chat/selection') {
    const conversationId = ruta.searchParams.get('session')
    return Response.json({ intent: { version: 1, owner: 'qa', account: ruta.searchParams.get('account'), conversationId,
      model: 'modelo-' + conversationId, effort: 'medium', fast: false, ultracode: false, observedAt: ahora } })
  }
  if (url === '/api/chat/stream') {
    const body = JSON.parse(String(init?.body))
    envios.push(body)
    return vivos.get('envío-' + body.chatSessionId) ?? Response.error()
  }
  if (url === '/api/chat/live') {
    const { chatSessionId } = JSON.parse(String(init?.body))
    return vivos.get(chatSessionId) ?? Response.json({ live: false })
  }
  return Response.json({})
}
dom.fetch = globalThis.fetch as unknown as typeof dom.fetch
const { ChatPanel } = require('@/features/chat/components/ChatPanel') as typeof import('../../src/features/chat/components/ChatPanel')
const { useRecientesStore } = require('@/features/chat/stores/recientes-store') as typeof import('../../src/features/chat/stores/recientes-store')
const { getChatView, clearChatView } = require('@/features/chat/stores/chat-view-cache') as typeof import('../../src/features/chat/stores/chat-view-cache')
const seleccionar = (id: string) => window.dispatchEvent(new CustomEvent('openclaw:open-session', { detail: id }))
const abrir = (id: string) => act(async () => { seleccionar(id) })
async function abrirConDisco(id: string) {
  const espera = Promise.withResolvers<unknown>()
  disco.set('chat:messages:' + id, espera.promise)
  await abrir(id)
  await act(async () => { espera.resolve(pagina(id)) })
}
const meta = (id: string) => ({ type: 'resume_meta', protocol: 'durable-v1', turnId: 'turno-' + id, userMessage: 'pedido-' + id })
const texto = (id: string) => ({ type: 'text_delta', text: 'avance-' + id })

const pct = () => document.querySelector('[data-contexto-pct]')?.getAttribute('data-contexto-pct')
const caja = () => document.querySelector<HTMLTextAreaElement>('[data-chat-composer] textarea')?.value
const emitir = (f: ReturnType<typeof flujo>, ...eventos: unknown[]) => act(async () => {
  f.emitir(...eventos)
  await Promise.resolve()
  await new Promise(resolve => requestAnimationFrame(resolve))
})
after(() => dom.happyDOM.close())
async function montar(t: TestContext) {
  localStorage.clear()
  sessionStorage.clear()
  require('@/features/chat/stores/account-store').useAccountStore.getState().setAccount('yt')
  useRecientesStore.getState().traer([], sessions)
  const main = document.body.appendChild(document.createElement('main'))
  const root = createRoot(main)
  let vista!: LiveChatController
  const flujos: ReturnType<typeof flujo>[] = []
  const vivo = (id: string) => {
    const f = flujo()
    vivos.set(id, f.response)
    flujos.push(f)
    return f
  }
  t.after(async () => {
    await act(async () => { root.unmount(); for (const f of flujos) f.cerrar() })
    main.remove()
    require('@/features/chat/lib/turnos-activos').reiniciarTurnosActivos()
    history.sessions = sessions
    cola.length = envios.length = 0
    vivos.clear()
    disco.clear()
    clearChatView()
  })
  const props = { onLiveController: (c: LiveChatController | null) => { if (c) vista = c } }
  await act(async () => { root.render(createElement<typeof props>(ChatPanel, props)) })
  return { vista: () => vista, vivo }
}

test('dos fijadas de yt: el parcial de A no se pinta en B mientras llega su historial', async t => {
  const { vista, vivo } = await montar(t)
  const a = vivo('A')
  await abrirConDisco('A')
  await emitir(a, meta('A'), texto('A'))
  assert.equal(vista().account, 'yt')
  assert.match(document.body.textContent!, /pedido-A.*avance-A/)
  assert.equal(vista().loading, true)
  assert.equal(caja(), 'borrador-A')
  const espera = Promise.withResolvers<unknown>()
  disco.set('chat:messages:B', espera.promise)
  await abrir('B')
  assert.equal(useRecientesStore.getState().activaId, 'B')
  assert.equal(caja(), 'borrador-B')
  assert.doesNotMatch(document.body.textContent!, /pedido-A|avance-A/)
  assert.deepEqual(vista().messages, [])
  assert.equal(pct(), undefined)
  await emitir(a, texto('tardío'))
  const regreso = vivo('A')
  await abrir('A')
  assert.equal(getChatView('B'), null)
  await act(async () => { espera.resolve(pagina('B')) })
  assert.equal(vista().sessionId, 'A')
  assert.equal(caja(), 'borrador-A')
  assert.match(document.body.textContent!, /avance-A/)
  await emitir(regreso, meta('A'), { type: 'resume_snapshot', cursor: 2, state: { text: 'recuperado-A' } })
  assert.equal(vista().loading, true)
  assert.match(document.body.textContent!, /recuperado-A/)
  assert.doesNotMatch(document.body.textContent!, /historia-B|tardío/)
  assert.equal(vista().messages.filter(m => m.content === 'pedido-A').length, 1)
  assert.equal(pct(), '11.0')
})

test('llega el primer evento de A cuando B ya tiene su propio contexto', async t => {
  const { vista, vivo } = await montar(t)
  const a = vivo('A')
  await abrirConDisco('A')
  assert.equal(a.response.body?.locked, true)
  assert.equal(vista().loading, false)
  await abrirConDisco('B')
  assert.equal(vista().sessionId, 'B')
  assert.equal(vista().account, 'yt')
  assert.equal(pct(), '22.0')
  await emitir(a, meta('A'), texto('A'))
  assert.equal(pct(), '22.0')
  assert.doesNotMatch(document.body.textContent!, /pedido-A|avance-A/)
  assert.equal(vista().loading, false)
  assert.deepEqual(vista().messages.map(m => m.content), ['historia-B'])
})

test('envío local de A antes del primer token: conserva turno y selección al cambiar a B y regresar', async t => {
  const { vista, vivo } = await montar(t)
  const envio = vivo('envío-A')
  await abrir('A')
  await act(async () => { vista().send('pedido-A') })
  assert.equal(vista().loading, true)
  assert.equal(cola[0]?.chatSessionId, 'A')
  assert.equal(cola[0].intent?.model, 'modelo-A')
  assert.equal(envios[0]?.chatSessionId, 'A')
  assert.equal(envios[0].account, 'yt')
  assert.equal(envios[0].turnId, cola[0].turnId)
  const b = vivo('B')
  await abrirConDisco('B')
  await emitir(b, meta('B'), texto('B'))
  await emitir(envio, texto('tardío'), { type: 'usage', engine: 'codex', contextUsed: 99, contextTotal: 100 })
  assert.equal(vista().loading, true)
  assert.equal(caja(), 'borrador-B')
  assert.equal(pct(), '22.0')
  assert.match(document.body.textContent!, /pedido-B.*avance-B/)
  assert.doesNotMatch(document.body.textContent!, /pedido-A|tardío/)
  const regreso = vivo('A')
  await abrir('A')
  assert.match(document.body.textContent!, /pedido-A/)
  assert.doesNotMatch(document.body.textContent!, /pedido-B|avance-B/)
  await emitir(regreso, { ...meta('A'), turnId: envios[0].turnId }, texto('A'))
  assert.equal(vista().messages.filter(m => m.content === 'pedido-A').length, 1)
  assert.equal(pct(), '11.0')
  assert.equal(envios.length, 1)
})

test('la página tardía de una fijada que sólo está en Recientes no cambia la nueva selección', async t => {
  history.sessions = [sessions[0]]
  const paginaB = Promise.withResolvers<Awaited<ReturnType<typeof history.fetchSessionWithMessages>>>()
  const combo = t.mock.method(history, 'fetchSessionWithMessages', () => paginaB.promise)
  const { vista } = await montar(t)
  await abrir('A')
  await abrir('B')
  assert.equal(combo.mock.callCount(), 1)
  assert.equal(useRecientesStore.getState().activaId, 'B')
  assert.equal(caja(), 'borrador-B')
  assert.deepEqual(vista().messages, [])
  await abrir('A')
  await act(async () => { paginaB.resolve({ session: sessions[1], ...pagina('B') }) })
  assert.deepEqual(vista().messages.map(m => m.content), ['historia-A'])
  assert.equal(getChatView('B'), null)
  assert.equal(pct(), '11.0')
  assert.equal(caja(), 'borrador-A')
})

test('A → B → A: una respuesta /live anterior no puede adoptar el turno de la nueva visita', async t => {
  const { vista, vivo } = await montar(t)
  const pendiente = Promise.withResolvers<Response>()
  const vieja = vivo('A')
  vivos.set('A', pendiente.promise)
  await abrirConDisco('A')
  await abrirConDisco('B')
  const nueva = vivo('A')
  await abrir('A')
  await act(async () => { pendiente.resolve(vieja.response) })
  assert.equal(vieja.response.body?.locked, false)
  await emitir(nueva, meta('A'), texto('A'))
  assert.equal(vista().loading, true)
  assert.match(document.body.textContent!, /pedido-A.*avance-A/)
  assert.doesNotMatch(document.body.textContent!, /historia-B/)
})

test('si A espera el despacho local, B puede recibir su página y empezar su propio turno', async t => {
  history.sessions = [{ ...sessions[0], pendingCreation: true }, sessions[1]]
  const { vista, vivo } = await montar(t)
  await abrir('A')
  const despacho = Promise.withResolvers<void>()
  t.mock.method(sincronizacion, 'syncChatQueue', () => despacho.promise)
  await act(async () => { vista().send('pedido-A') })
  assert.equal(cola[0]?.createConversation, true)
  await abrir('B')
  assert.equal(pct(), '22.0')
  const b = vivo('envío-B')
  await act(async () => { vista().send('pedido-B') })
  assert.equal(envios[0]?.chatSessionId, 'B')
  await act(async () => { despacho.resolve() })
  await emitir(b, texto('B'))
  assert.equal(vista().loading, true)
  assert.match(document.body.textContent!, /pedido-B.*avance-B/)
  assert.doesNotMatch(document.body.textContent!, /pedido-A/)
})

test('crear A en segundo plano no recupera la selección después de abrir B', async t => {
  const { vista } = await montar(t)
  const creacion = Promise.withResolvers<ChatSession>()
  t.mock.method(history, 'createSession', () => creacion.promise)
  await act(async () => { vista().send('primer pedido') })
  await abrir('B')
  await act(async () => { creacion.resolve({ ...sessions[0], pendingCreation: true }) })
  assert.equal(cola[0]?.chatSessionId, 'A')
  assert.equal(vista().sessionId, 'B')
  assert.equal(sessionStorage.getItem('mc_activeChatSessionId'), 'B')
  assert.equal(caja(), 'borrador-B')
  assert.equal(pct(), '22.0')
})

test('dos clics antes de repintar: al volver a A gana la respuesta completada en su ausencia', async t => {
  const { vista, vivo } = await montar(t)
  const a = vivo('A')
  await abrirConDisco('A')
  await emitir(a, meta('A'), texto('A'))
  vivos.delete('A')
  const completa = { ...pagina('A').messages[0], id: 'final', content: 'completa-A', metadata: { turnId: 'turno-A' } }
  t.mock.method(history, 'loadMessages', async () => ({ hasMore: false, messages: [completa] }))
  await act(async () => { seleccionar('B'); seleccionar('A') })
  assert.equal(useRecientesStore.getState().activaId, 'A')
  assert.equal(getChatView('B'), null)
  assert.deepEqual(vista().messages.map(m => m.content), ['completa-A'])
  assert.equal(vista().loading, false)
  assert.equal(caja(), 'borrador-A')
})
