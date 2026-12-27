'use client'
import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { AudioLines, PanelRight } from 'lucide-react'
import { useLayoutStore } from '@/shared/stores/layout-store'
import { abrirPanelEnTelefono, useVistaTelefono } from '@/features/cabina/panel/telefono-pestanas'
import { AgentesTrabajando } from '@/features/cabina/panel/AgentesTrabajando'
import { useControlesFlotantes } from '@/features/chat/hooks/useControlesFlotantes'
import { ConservaRenglon } from '@/features/chat/components/ConservaRenglon'
import { BotonBarraLateral } from '@/shared/components/BotonBarraLateral'
import { tr } from '@/shared/i18n'
import { esEdicionCliente } from '@/lib/edicion'

/**
 * La cabecera del teléfono. Desde el 20 dic 2026 (Daniel: «una interfaz inteligente sabe cuándo desaparecer») ya no es una
 * franja que reserva altura:
 *   · En el chat son dos grupos flotantes en las esquinas: a la izquierda el cajón (ahí vive «Crear»), a la derecha la
 *     actividad del Taller (solo si hay), Levy en persona (Live) y el panel. La foto, el nombre, la cuenta, el punto verde
 *     y el «+» se fueron: la cuenta y el modelo viven en la caja. Ceden el espacio al leer hacia abajo o al escribir y
 *     vuelven al subir, al llegar a un extremo o con el foco del teclado (`useControlesFlotantes`).
 *     Con una barra de audio debajo (LectorFijo, GlobalAudioBar) vuelven a ser una fila de verdad, del mismo bloque que la
 *     barra, y solo se cierran al escribir (21 dic 2026; `[data-chat-movil]:has(…[data-barra-fija])` en espacio-chat.css).
 *   · Fuera del chat no pinta nada: la única línea de navegación es la fila de pestañas (FilaPestanas.tsx), que lleva el
 *     cajón a la izquierda y el regreso a Levy a la derecha.
 */
export function Header() {
  const { conversationsDrawerOpen } = useLayoutStore()
  const pathname = usePathname()
  const { vista } = useVistaTelefono()
  const enChat = pathname === '/chat' && vista.tipo !== 'pestana'
  // Con una pestaña del panel encima, el chat sigue montado: la señal queda en `tapados` y el hilo no cambia por dentro.
  const { visibles, escribiendo } = useControlesFlotantes(enChat, pathname === '/chat' && vista.tipo === 'pestana')
  const sinLeer = useAvisosSinLeer()
  if (!enChat) return null
  return <>
    <ConservaRenglon clave={String(escribiendo)} />
    <header data-chat-movil data-cedidos={!visibles || undefined} data-escribiendo={escribiendo || undefined} aria-label={tr('Controles del chat')}>
      <div data-esquina="izquierda">
        <BotonBarraLateral abierta={conversationsDrawerOpen} tactil avisos={sinLeer} />
      </div>
      <div data-esquina="derecha">
        <AgentesTrabajando compacta />
        {/* Edición cliente: sin Levy en persona (Live); misma regla que la cabecera de escritorio. */}
        {!esEdicionCliente() && <button
          onClick={() => window.dispatchEvent(new Event('openclaw:go-live'))}
          // El avatar 3D (29-35 MB) empieza a bajar con la intención, no al abrir el chat (chat/page.tsx escucha).
          onPointerEnter={() => window.dispatchEvent(new Event('openclaw:prepare-live'))}
          onFocus={() => window.dispatchEvent(new Event('openclaw:prepare-live'))}
          onTouchStart={() => window.dispatchEvent(new Event('openclaw:prepare-live'))}
          title={tr('Hablar con Levy en persona')} aria-label={tr('Hablar con Levy en persona')} className="icon-btn size-9" data-boton-live>
          <AudioLines size={18} />
        </button>}
        <button onClick={abrirPanelEnTelefono} title={tr('Abrir el panel')} aria-label={tr('Abrir el panel')} className="icon-btn size-9" data-boton-panel>
          <PanelRight size={18} />
        </button>
      </div>
    </header>
  </>
}

/** Avisos sin leer: la campana vive al pie de la barra lateral y el botón del cajón lleva su punto. */
export function useAvisosSinLeer() {
  const [sinLeer, setSinLeer] = useState(0)
  useEffect(() => {
    const onSinLeer = (e: Event) => setSinLeer(Number((e as CustomEvent<number>).detail) || 0)
    window.addEventListener('avisos:sin-leer', onSinLeer)
    return () => window.removeEventListener('avisos:sin-leer', onSinLeer)
  }, [])
  return sinLeer
}
