import React from 'react'
import { createRoot } from 'react-dom/client'
import { ChatPanel } from '../../src/features/chat/components/ChatPanel'
import { RecientesNav } from '../../src/features/chat/components/RecientesNav'
import { useRecientesStore } from '../../src/features/chat/stores/recientes-store'
import type { ChatSession } from '../../src/features/chat/hooks/useChatHistory'
import '../../src/app/globals.css'

// El chat y la barra REALES con una base de mentira en localStorage: así «recargar» es recargar. Lo corre
// scripts/qa/test-titulo-comando.mjs. El motor contesta «listo» a todo.
interface Mensaje { id: string; session_id: string; role: string; content: string; created_at: string; metadata?: unknown }
interface Base { sesiones: ChatSession[]; mensajes: Mensaje[] }
const CLAVE = 'fixture:base'
const leer = (): Base => JSON.parse(localStorage.getItem(CLAVE) ?? '{"sesiones":[],"mensajes":[]}')
const cambiar = (f: (b: Base) => void) => { const b = leer(); f(b); localStorage.setItem(CLAVE, JSON.stringify(b)) }
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json' } })
const intent = (conversationId: string | null) => ({ version: 1, owner: 'fixture-owner', account: 'default', conversationId, model: 'claude-opus-5-6', effort: 'low', fast: false, ultracode: false, observedAt: new Date().toISOString() })

const real = window.fetch.bind(window)
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input), location.href)
  if (!url.pathname.startsWith('/api/')) return real(input, init)
  const cuerpo = typeof init?.body === 'string' ? JSON.parse(init.body) : {}
  const metodo = init?.method ?? 'GET', ahora = new Date().toISOString()
  const guardar = (id: string, role: string, content: string, turnId?: string) => cambiar((b) => {
    if (b.mensajes.some((m) => m.role === role && (m.metadata as { turnId?: string })?.turnId === turnId)) return
    b.mensajes.push({ id: crypto.randomUUID(), session_id: id, role, content, created_at: new Date().toISOString(), metadata: { turnId } })
    const s = b.sesiones.find((x) => x.id === id)
    if (s) Object.assign(s, { last_message_at: ahora, last_read_at: ahora, last_role: role, updated_at: ahora })
  })
  if (url.pathname === '/api/chat/sessions') {
    if (metodo === 'POST') {
      const s: ChatSession = { id: cuerpo.id ?? crypto.randomUUID(), title: String(cuerpo.title).slice(0, 55), account: null, is_favorite: false, profile_id: 'fixture-owner', created_at: ahora, updated_at: ahora }
      cambiar((b) => { if (!b.sesiones.some((x) => x.id === s.id)) b.sesiones.push(s) })
      return json({ session: leer().sesiones.find((x) => x.id === s.id) })
    }
    if (metodo === 'PATCH') {
      cambiar((b) => { const s = b.sesiones.find((x) => x.id === cuerpo.sessionId); if (s && cuerpo.title) s.title = cuerpo.title })
      return json({ session: leer().sesiones.find((x) => x.id === cuerpo.sessionId) })
    }
    return json({ sessions: url.searchParams.get('fijadas') || url.searchParams.get('rutinas') ? [] : leer().sesiones })
  }
  const una = /^\/api\/chat\/sessions\/([^/]+)(\/messages)?$/.exec(url.pathname)
  if (una) {
    if (una[2] && metodo === 'POST') { for (const m of cuerpo.messages) guardar(una[1], m.role, m.content, m.metadata?.turnId); return json({ ok: true }) }
    const messages = leer().mensajes.filter((m) => m.session_id === una[1])
    const session = leer().sesiones.find((x) => x.id === una[1])
    return session ? json({ session, messages, hasMore: false }) : json({ error: 'no existe' }, 404)
  }
  if (url.pathname === '/api/chat/stream') {
    guardar(cuerpo.chatSessionId, 'user', cuerpo.message, cuerpo.turnId)
    if (cuerpo.acceptOnly) return json({ accepted: true, turnId: cuerpo.turnId })
    return new Response(`data: ${JSON.stringify({ type: 'result', text: 'Listo.', turnId: cuerpo.turnId })}\n\n`, { headers: { 'Content-Type': 'text/event-stream' } })
  }
  if (url.pathname === '/api/chat/intent' || url.pathname === '/api/chat/selection') return json({ intent: intent(url.searchParams.get('session')) })
  if (url.pathname === '/api/chat/model') return json({ model: 'claude-opus-5-6' })
  if (url.pathname === '/api/chat/efforts') return json({ current: 'low', ultracode: false, levels: ['low', 'medium', 'high'] })
  if (url.pathname === '/api/chat/active') return json({ items: [], active: [], turns: [] })
  return json({}, 404)
}
;(window as unknown as { __base: () => Base }).__base = leer
useRecientesStore.setState({ abiertos: { [new Date().toLocaleDateString('sv-SE')]: true } as never })

createRoot(document.getElementById('root')!).render(<main className="flex h-dvh w-full overflow-hidden bg-background text-foreground">
  <aside className="w-[272px] overflow-y-auto border-r border-border-subtle bg-surface pt-3" data-barra><RecientesNav onElegir={() => {}} /></aside>
  <div className="flex min-w-0 flex-1 flex-col"><ChatPanel /></div>
</main>)
