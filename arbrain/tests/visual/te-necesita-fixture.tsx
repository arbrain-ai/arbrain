import React from 'react'
import { createRoot } from 'react-dom/client'
import '../../src/app/globals.css'
import { fijarTurnosActivos } from '../../src/features/chat/lib/turnos-activos'
import type { ChatSession } from '../../src/features/chat/hooks/useChatHistory'

// «Te necesita» (24 nov 2026): la barra REAL (RecientesNav) con conversaciones simuladas (títulos ficticios, sin datos de nadie).
// ?version=antes usa la copia de main que scripts/qa/capturas-te-necesita.mjs deja en antes-te-necesita/.
// ?telefono=1 = el cajón del teléfono (mismo componente, `tactil`). window.__verla(id) simula abrirla (last_read_at).
const q = new URLSearchParams(location.search)
const DIA = 86_400_000
const ahora = Date.now()
const hoyA = (h: number, m = 0) => { const d = new Date(ahora); d.setHours(h, m, 0, 0); return Math.min(d.getTime(), ahora - 60_000) }
const iso = (ms: number) => new Date(ms).toISOString()
const ses = (id: string, title: string, ms: number, extra: Partial<ChatSession> = {}): ChatSession => ({
  id, title, is_favorite: false, profile_id: 'fixture-owner', created_at: iso(ms - 3_600_000), updated_at: iso(ms),
  last_message_at: iso(ms), last_role: 'assistant', last_read_at: iso(ms + 1000), ...extra,
})
const sinVer = (ms: number) => ({ last_read_at: iso(ms - 600_000) })
const SESIONES: ChatSession[] = [
  ses('plan', 'Plan de diciembre', hoyA(7, 10), { is_favorite: true, pinned_position: 0 }),
  ses('guion', 'Guion del video del jueves', hoyA(6, 40), { is_favorite: true, pinned_position: 1 }),
  ses('miniatura', 'Miniatura del video de agentes', hoyA(9, 12), sinVer(hoyA(9, 12))),
  ses('ideas', 'Ideas para el evento de enero', hoyA(9, 30), { last_role: 'user' }),
  ses('embudo', 'Revisar el embudo de la semana', hoyA(8, 5)),
  ses('dudas', 'Dudas técnicas de la cohorte', ahora - DIA),
  ses('precio', 'Precio del bajo ticket', ahora - DIA - 3_600_000),
  ses('titulo', '¿Cambio el título del curso?', ahora - 2 * DIA),
  ses('gym', 'Rutina del gym', ahora - 2 * DIA - 7_200_000),
  ses('libro', 'Resumen del libro de cibernética', ahora - 5 * DIA, sinVer(ahora - 5 * DIA)),
]
// El journal: Levy te preguntó algo en la de anteayer (azul) y trabaja en la de las ideas (amarillo).
const journal = () => fijarTurnosActivos([{ conversationId: 'titulo', status: 'waiting' }, { conversationId: 'ideas', status: 'working' }])
journal(); setInterval(journal, 20_000)

const w = window as unknown as { __verla: (id: string) => void; __registro: { router: string[] } }
w.__registro = { router: [] }
w.__verla = (id) => {
  const s = SESIONES.find((x) => x.id === id)
  if (s) s.last_read_at = iso(Date.now())
  window.dispatchEvent(new Event('openclaw:session-pinned')) // la barra vuelve a pedir la lista
}
const real = window.fetch.bind(window)
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input), location.href)
  const json = (d: unknown) => new Response(JSON.stringify(d), { status: 200, headers: { 'Content-Type': 'application/json' } })
  if (!url.pathname.startsWith('/api/')) return real(input, init)
  if (url.pathname === '/api/chat/sessions') {
    if (url.searchParams.get('rutinas')) return json({ sessions: [] })
    const fijadas = url.searchParams.get('fijadas') === '1'
    return json({ sessions: SESIONES.filter((s) => s.is_favorite === fijadas).map((s) => ({ ...s })) })
  }
  return json({})
}

// La copia de main solo existe mientras corre el script: ruta en variable para que tsc no la busque.
const ANTES = './antes-te-necesita/RecientesNav.tsx'
const { RecientesNav } = (q.get('version') === 'antes'
  ? await import(/* @vite-ignore */ ANTES)
  : await import('../../src/features/chat/components/RecientesNav')) as typeof import('../../src/features/chat/components/RecientesNav')
const tactil = q.get('telefono') === '1'
createRoot(document.getElementById('root')!).render(
  <main className="flex h-dvh w-full overflow-hidden bg-background text-foreground">
    <aside className={`${tactil ? 'w-full' : 'w-[272px] border-r border-border-subtle'} overflow-y-auto bg-surface pt-3`} data-barra>
      <RecientesNav onElegir={() => {}} tactil={tactil} />
    </aside>
    {!tactil && <section className="flex-1" />}
  </main>,
)
