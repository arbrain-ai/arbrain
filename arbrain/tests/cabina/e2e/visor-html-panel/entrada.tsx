// Arnés del visor HTML sin marco (19 dic 2026). La pestaña REAL del panel (VistaFijada de PanelDerecho) dentro de la
// columna real (`.lateral` + `.cuerpoZona` de panel.module.css), con el zoom real de la app (ZoomController):
//   ?modo=panel&ancho=409   la pestaña fijada, al ancho dado en px de la app
//   ?modo=hilo              la misma vista en el hilo del chat (CabinaDelMensaje), que no debe cambiar
// &ruta=… el .html. El zoom se lee de localStorage `mc-ui-zoom` (el ejecutor lo pone antes de cargar).
import { createRoot } from 'react-dom/client'
import { ThemeProvider } from '@/shared/contexts/theme-context'
import { ZoomController } from '@/shared/components/ZoomController'
import { CabinaDelMensaje, CabinaProvider } from '@/features/cabina/Cabina'
import { VistaFijada } from '@/features/cabina/panel/PanelDerecho'
import s from '@/features/cabina/panel/panel.module.css'
import type { ChatMessage } from '@/features/chat/hooks/useChat'

const q = new URLSearchParams(location.search)
const modo = q.get('modo') ?? 'panel'
const ruta = q.get('ruta') ?? ''
const ancho = Number(q.get('ancho') ?? 409)
const input = { vista: 'documento' as const, ruta }

const MENSAJES: ChatMessage[] = [
  { id: 'u1', role: 'user', content: 'Ábreme el visor.', timestamp: new Date(Date.now() - 60_000) },
  {
    id: 'a1', role: 'assistant', timestamp: new Date(Date.now() - 50_000), content: 'Ahí está.',
    toolCalls: [{ toolId: 'toolu_doc', toolName: 'mcp__cabina__mostrar', status: 'done' }] as ChatMessage['toolCalls'],
    toolInputs: { toolu_doc: JSON.stringify(input) },
  },
]

function Hilo() {
  return <div data-hilo style={{ position: 'absolute', inset: 0, overflowY: 'auto', overflowX: 'hidden' }}>
    <div className="chat-prose" style={{ padding: '16px 12px 40px', maxWidth: 720 }}>
      <CabinaProvider messages={MENSAJES}>
        {MENSAJES.map(m => <div key={m.id} data-msg-id={m.id} className="mt-5">
          {m.role === 'user' ? <p style={{ textAlign: 'right' }}>{m.content}</p>
            : <article>{m.toolCalls?.length ? <CabinaDelMensaje msg={m} /> : null}<p>{m.content}</p></article>}
        </div>)}
      </CabinaProvider>
    </div>
  </div>
}

/** La columna del escritorio: chat a la izquierda, panel a la derecha con su tira de pestañas (64 px) y su zona. */
function Panel() {
  return <div style={{ display: 'flex', height: 'var(--ui-zoomed-app-h, 100dvh)', overflow: 'hidden' }}>
    <main data-chat style={{ flex: 1, minWidth: 0, padding: 24 }}>Chat</main>
    <aside className={s.lateral} data-panel-derecho style={{ width: ancho }}>
      <header data-tira style={{ height: 64, flexShrink: 0, display: 'flex', alignItems: 'center', padding: '0 12px', borderBottom: '1px solid var(--border)' }}>Calima · Modelos 3D</header>
      <div className={s.cuerpoZona} data-zona-division>
        <VistaFijada f={{ id: 'doc-html', input, en: 1 }} />
      </div>
    </aside>
  </div>
}

createRoot(document.getElementById('raiz')!).render(<ThemeProvider><ZoomController />{modo === 'hilo' ? <Hilo /> : <Panel />}</ThemeProvider>)
