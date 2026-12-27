'use client'
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ChatMessage } from '../hooks/useChat'
import { plegarTurno } from '../lib/rastro'
import { stripThinking } from './MarkdownMessage'
import { sonda } from '../lib/tts-probe'

// ─── Render diferido de mensajes lejos del viewport (20 jul 2026) ────────────
//
// El costo real de abrir una conversación larga en móvil NO era la red (hay
// snapshot local + paginación por cursor): era el PARSEO — react-markdown +
// rehype-highlight + widgets de N mensajes de golpe en el CPU del teléfono.
//
// Patrón Claude iOS: solo la cola visible paga el render completo. El resto
// pinta un placeholder de TEXTO PLANO (mismo contenido → altura ≈ la real, así
// el pin al fondo y la compensación de prepend no saltan) y se materializa al
// ACERCARSE por scroll — IntersectionObserver con margen generoso, para que al
// subir leyendo ya esté montado antes de entrar a pantalla. Una vez montado,
// montado se queda (no des-materializa: el estado de widgets/audio sobrevive).
/** Evento: materializar el mensaje diferido con este `data-msg-id` (detail = id). */
export const MATERIALIZAR_MENSAJE = 'arbrain:materializar-mensaje'

export const LazyMessage = memo(function LazyMessage({
  text,
  eager = false,
  children,
}: {
  /** El turno diferido reserva espacio solo para la respuesta. */
  text: string | ChatMessage
  /** Cola de la conversación: se pinta completo desde el inicio. Va por prop y no cambiando la envoltura (5 nov 2026):
   *  `eager ? bubble : <LazyMessage>` REMONTABA el mensaje al salir de la cola (llega otro turno), y con él sus vistas de
   *  la Cabina, que volvían a cargarse y encogían el hilo. Una vez montado, montado se queda. */
  eager?: boolean
  children: ReactNode
}) {
  const largo = typeof text === 'string' ? text.length : text.content.length
  const ref = useRef<HTMLDivElement>(null)
  const [mounted, setMounted] = useState(eager)
  const resumen = useMemo(() => {
    if (mounted) return ''
    return stripThinking(typeof text === 'string' ? text : plegarTurno(text).respuesta)
  }, [mounted, text])
  useEffect(() => { if (eager && !mounted) setMounted(true) }, [eager, mounted])

  useEffect(() => {
    if (mounted) return
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          // Sospechoso: materializar un mensaje = parseo markdown + highlight + widgets.
          sonda.mark(`lazy-mount(${largo}c)`)
          setMounted(true)
          io.disconnect()
        }
      },
      // ~2 pantallas de anticipación: materializa antes de que el ojo llegue.
      { rootMargin: '1200px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [mounted])

  // El lector restaura su punto en un mensaje que puede seguir diferido (sin párrafos que
  // leer): el evento lo materializa sin mover el scroll. Lo emite LectorPosicion.
  useEffect(() => {
    if (mounted) return
    const h = (e: Event) => {
      const id = (e as CustomEvent<string>).detail
      const dueño = ref.current?.closest<HTMLElement>('[data-msg-id]')?.dataset.msgId
      if (id && dueño === id) setMounted(true)
    }
    window.addEventListener(MATERIALIZAR_MENSAJE, h)
    return () => window.removeEventListener(MATERIALIZAR_MENSAJE, h)
  }, [mounted])

  if (mounted) return <>{children}</>

  return (
    <div
      ref={ref}
      className="chat-serif px-1 py-2 text-[15px] leading-relaxed text-foreground/60 whitespace-pre-wrap break-words"
    >
      {resumen}
    </div>
  )
})
