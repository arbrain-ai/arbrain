import React from 'react'
import { createRoot } from 'react-dom/client'
import { ChatPanel } from '../../src/features/chat/components/ChatPanel'
import '../../src/app/globals.css'

// Corregir un mensaje en su burbuja (22 dic 2026): el ChatPanel REAL con datos inventados y un servidor simulado que anota
// cada llamada en `window.__llamadas`. `window.__modo` cambia su conducta: `lento` (el turno no termina hasta detenerlo),
// `sordo` (la detención no se confirma), `rechaza` (el envío falla). Lo recorre scripts/qa/test-edicion-mensaje-browser.mjs.
const w = window as unknown as { __llamadas: { ruta: string; metodo: string; cuerpo: Record<string, unknown> }[]; __modo: string }
w.__llamadas = []; w.__modo = ''
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const FOTO = 'http://127.0.0.1:3429/foto-de-prueba.png'
const t = (min: number) => new Date(Date.UTC(2026, 11, 22, 15, min)).toISOString()
const filas = (id: string) => [
  { id: 'u1', role: 'user', content: 'Resume las ventas de la semana.', image_url: FOTO, created_at: t(0), metadata: { turnId: 'turno-1' } },
  { id: 'a1', role: 'assistant', content: 'Se vendieron 214 piezas. Lo que más salió fue el café molido.', created_at: t(1), metadata: { turnId: 'turno-1' } },
  { id: 'u2', role: 'user', content: 'Ahora prepara el pedido para el proveedor.', created_at: t(2), metadata: { turnId: 'turno-2' } },
  { id: 'a2', role: 'assistant', content: 'Listo, dejé el pedido en la carpeta de compras.', created_at: t(3), metadata: { turnId: 'turno-2',
    toolCalls: [{ toolId: 'e1', toolName: 'Edit', status: 'done' }], toolInputs: { e1: JSON.stringify({ file_path: '/tmp/pedido.md', old_string: 'café 10', new_string: 'café 24' }) }, toolOutputs: { e1: { content: 'ok' } } } },
].map(f => ({ ...f, session_id: id }))
const sesion = (id: string) => ({ id, title: 'Corregir un mensaje', is_favorite: false, profile_id: 'fixture-owner', account: 'default', created_at: t(0), updated_at: t(4) })
const vivos = new Map<string, () => void>()
const terminados = new Map<string, string>()

const real = window.fetch.bind(window)
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input), location.href)
  const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json' } })
  if (!url.pathname.startsWith('/api/')) return url.host === location.host ? real(input, init) : json({}, 404)
  const cuerpo = typeof init?.body === 'string' ? JSON.parse(init.body) : {}
  w.__llamadas.push({ ruta: url.pathname, metodo: init?.method ?? 'GET', cuerpo })
  if (url.pathname === '/api/chat/selection') return json({ intent: { version: 1, owner: 'fixture-owner', account: 'default', conversationId: url.searchParams.get('session'), model: 'claude-opus-5-6', effort: 'medium', fast: false, ultracode: false, observedAt: new Date().toISOString() } })
  const fork = url.pathname.match(/^\/api\/chat\/sessions\/([^/]+)\/fork$/)
  if (fork) return json({ session: { ...sesion('copia'), title: 'Copia' }, contextoMotor: true })
  const abierta = url.pathname.match(/^\/api\/chat\/sessions\/([^/]+)(\/messages)?$/)
  if (abierta) {
    const id = decodeURIComponent(abierta[1])
    return json({ ...(abierta[2] ? {} : { session: sesion(id) }), messages: filas(id), hasMore: false })
  }
  if (url.pathname === '/api/chat/deshacer') return json({ ok: true, archivos: ['/tmp/pedido.md'], inserciones: 1, borrados: 1 })
  if (url.pathname === '/api/chat/live') return json({ live: false })
  if (url.pathname === '/api/chat/interrupt') {
    if (w.__modo === 'sordo') return json({ ok: false }, 503)
    vivos.get(String(cuerpo.turnId))?.(); terminados.set(String(cuerpo.turnId), 'interrupted')
    return json({ ok: true, turnId: cuerpo.turnId, status: 'interrupted' })
  }
  if (url.pathname === '/api/chat/turn') return terminados.has(cuerpo.turnId) ? json({ turn: { turnId: cuerpo.turnId, status: terminados.get(cuerpo.turnId) } }) : json({ turn: null })
  if (url.pathname === '/api/chat/stream') {
    if (w.__modo === 'rechaza') return json({ error: 'No se pudo confirmar el turno original de la edición.' }, 409)
    const lento = w.__modo === 'lento'
    const enc = new TextEncoder()
    const linea = (e: unknown) => enc.encode(`data: ${JSON.stringify(e)}\n\n`)
    return new Response(new ReadableStream({
      start(c) {
        c.enqueue(linea({ type: 'resume_meta', protocol: 'durable-v1', turnId: cuerpo.turnId, userMessage: cuerpo.message, startedAt: Date.now() }))
        c.enqueue(linea({ type: 'text_delta', text: 'Trabajando en eso.' }))
        const cerrar = () => { try { c.close() } catch { /* ya cerrado */ } }
        init?.signal?.addEventListener('abort', () => { try { c.error(new DOMException('abort', 'AbortError')) } catch { /* ya cerrado */ } })
        if (lento) { vivos.set(cuerpo.turnId, cerrar); return }
        window.setTimeout(() => { terminados.set(cuerpo.turnId, 'completed'); c.enqueue(linea({ type: 'result', text: `Respuesta a: ${cuerpo.message}` })); c.enqueue(enc.encode('data: [DONE]\n\n')); cerrar() }, 200)
      },
    }), { headers: { 'Content-Type': 'text/event-stream' } })
  }
  if (url.pathname.startsWith('/api/chat/sessions') || url.pathname === '/api/chat/active') return json({ sessions: [], items: [], active: [] })
  if (url.pathname === '/api/chat/efforts') return json({ current: 'medium', ultracode: false, levels: ['low', 'medium', 'high'] })
  return json({}, 404)
}
// La foto se sirve desde aquí: sin red y sin datos reales.
document.addEventListener('error', e => { const i = e.target; if (i instanceof HTMLImageElement && i.src.includes('foto-de-prueba')) i.src = PNG }, true)

createRoot(document.getElementById('root')!).render(
  <main style={{ height: '100dvh' }} className="flex w-full overflow-hidden bg-background text-foreground"><div className="flex min-w-0 flex-1 flex-col"><ChatPanel /></div></main>,
)
