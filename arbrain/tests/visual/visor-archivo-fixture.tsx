import './process-shim'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { MarkdownMessage } from '../../src/features/chat/components/MarkdownMessage'
import '../../src/app/globals.css'

// Salir del visor en el teléfono (30 nov 2026, el dueño desde el iPhone: «abrí esto desde el móvil y no pude regresar atrás
// ni salir»). El MarkdownMessage REAL con el mensaje en que Levy compartió la presentación; la app instalada se simula
// (`display-mode: standalone` y `navigator.standalone`) y la firma del archivo responde con la URL que sirve el arnés
// (`/archivo/index.html`, el HTML real de la clase). El script de capturas toca el enlace, sale con el botón, con el gesto
// del borde y con el atrás del sistema, y anota en `window.__registro` lo que pasó.
const q = new URLSearchParams(location.search)
if (q.get('tema') === 'oscuro') document.documentElement.classList.add('dark')
const mm = window.matchMedia.bind(window)
window.matchMedia = ((c: string) => (c.includes('display-mode: standalone') ? { ...mm(c), matches: true, media: c } : mm(c))) as typeof window.matchMedia
Object.defineProperty(window.navigator, 'standalone', { value: true })

const fetchReal = window.fetch.bind(window)
window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input)
  if (url.startsWith('/api/chat/archivo?')) {
    return new Response(JSON.stringify({ url: '/archivo/index.html', nombre: 'index.html', ver: true, bytes: 1 }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  return fetchReal(input, init)
}) as typeof window.fetch

const MENSAJE = `Lista la presentación de la grupal de hoy, «Red caliente y referidos». Ábrela aquí: [la presentación](~/Arbrain/entregas/clase-referidos/index.html).

Son 14 láminas; la primera abre con la pregunta del chat.`

function Chat() {
  return (
    <div className="min-h-dvh bg-background text-foreground" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <header className="sticky top-0 z-10 border-b border-border bg-card/90 px-4 py-3 text-[15px] font-semibold">Chat · Levy</header>
      <main className="px-4 py-4 text-[15px] leading-relaxed">
        <div className="mb-4 ml-auto w-fit max-w-[80%] rounded-2xl bg-card-active px-3 py-2">Pásame la presentación de hoy</div>
        <MarkdownMessage content={MENSAJE} ancho />
      </main>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<Chat />)
