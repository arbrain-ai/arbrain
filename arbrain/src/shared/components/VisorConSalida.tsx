'use client'
/**
 * Visor de pantalla completa con salida garantizada (30 nov 2026). Lo usa todo visor que tapa la app en el teléfono:
 * un archivo HTML/PDF del chat, la vista HTML en grande, etc. El contenido (casi siempre un iframe) vive DEBAJO de la
 * barra, nunca encima: ni su CSS ni sus scripts pueden tapar la salida (un iframe no pinta fuera de su caja, y el HTML
 * del chat corre en origen opaco).
 *
 * Salidas (lib/salida-visor.ts):
 *   · botón «Volver» arriba a la izquierda, 44 px, respetando el safe-area del iPhone;
 *   · arrastrar la barra hacia abajo, o deslizar desde el borde izquierdo (franja propia sobre el contenido, porque los
 *     toques dentro de un iframe no llegan a la app);
 *   · el «atrás» del sistema y Esc.
 *
 * Es un portal a <body>: un ancestro con `transform` convertiría el `fixed` en «fijo al ancestro» (ver ImageLightbox).
 */
import { useEffect, useRef, useState, type PointerEvent as PEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft } from 'lucide-react'
import { tr } from '@/shared/i18n'
import { useSalidaVisor } from '@/shared/hooks/useSalidaVisor'
import { BORDE_GESTO, desplazamientoArrastre, gestoCierra, type OrigenGesto } from '@/shared/lib/salida-visor'

type Toque = { origen: OrigenGesto; x0: number; y0: number; t0: number; id: number }

export function VisorConSalida({ titulo, icono, acciones, onClose, children, fondo = 'var(--background, #0d0d12)' }: {
  titulo: string
  icono?: ReactNode
  /** Botones a la derecha de la barra (descargar, copiar…). */
  acciones?: ReactNode
  onClose: () => void
  children: ReactNode
  fondo?: string
}) {
  const cerrar = useSalidaVisor(onClose)
  const toque = useRef<Toque | null>(null)
  const [mov, setMov] = useState<{ origen: OrigenGesto; px: number } | null>(null)

  useEffect(() => {
    const previo = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); cerrar() } }
    window.addEventListener('keydown', tecla, true)
    return () => {
      document.body.style.overflow = previo
      window.removeEventListener('keydown', tecla, true)
    }
  }, [cerrar])

  const empezar = (origen: OrigenGesto) => (e: PEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    // En la barra, los botones son botones: el arrastre empieza en la barra, no en «Volver» ni en las acciones.
    if (origen === 'barra' && (e.target as HTMLElement).closest('button, a')) return
    toque.current = { origen, x0: e.clientX, y0: e.clientY, t0: performance.now(), id: e.pointerId }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const mover = (e: PEvent<HTMLElement>) => {
    const t = toque.current
    if (!t || t.id !== e.pointerId) return
    const x0 = t.origen === 'borde' ? Math.min(t.x0, BORDE_GESTO) : t.x0
    const px = desplazamientoArrastre({ x0, y0: t.y0, x: e.clientX, y: e.clientY, ms: 0 }, t.origen)
    setMov(px > 0 ? { origen: t.origen, px } : null)
  }
  const soltar = (e: PEvent<HTMLElement>) => {
    const t = toque.current
    if (!t || t.id !== e.pointerId) return
    toque.current = null
    setMov(null)
    // La franja del borde ya está dentro de BORDE_GESTO por construcción; se normaliza x0 por si el safe-area la corre.
    const x0 = t.origen === 'borde' ? Math.min(t.x0, BORDE_GESTO) : t.x0
    if (gestoCierra({ x0, y0: t.y0, x: e.clientX, y: e.clientY, ms: performance.now() - t.t0 }, t.origen)) cerrar()
  }
  const cancelar = () => { toque.current = null; setMov(null) }

  const transform = mov ? (mov.origen === 'borde' ? `translateX(${mov.px}px)` : `translateY(${mov.px}px)`) : undefined
  const opacidad = mov ? Math.max(0.55, 1 - mov.px / 600) : 1

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={titulo}
      data-testid="visor-salida"
      className="fixed inset-0 z-[10000] flex flex-col"
      style={{ background: fondo, transform, opacity: opacidad, transition: mov ? 'none' : 'transform .2s ease, opacity .2s ease' }}
    >
      <div
        data-testid="visor-salida-barra"
        onPointerDown={empezar('barra')}
        onPointerMove={mover}
        onPointerUp={soltar}
        onPointerCancel={cancelar}
        className="relative z-[2] shrink-0 flex items-center gap-1 border-b border-border bg-card/95 backdrop-blur select-none"
        style={{
          paddingTop: 'max(0.375rem, env(safe-area-inset-top))',
          paddingLeft: 'max(0.25rem, env(safe-area-inset-left))',
          paddingRight: 'max(0.5rem, env(safe-area-inset-right))',
          paddingBottom: '0.375rem',
          touchAction: 'none',
        }}
      >
        {/* Asa: dice «esto se arrastra hacia abajo». */}
        <span aria-hidden className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-1 h-1 w-9 rounded-full bg-foreground/20" />
        <button
          type="button"
          onClick={cerrar}
          data-testid="visor-salida-volver"
          aria-label={tr('Volver')}
          className="flex items-center gap-0.5 min-h-11 min-w-11 pl-1.5 pr-3 rounded-xl text-foreground hover:bg-card-active active:scale-95 transition-transform"
        >
          <ChevronLeft size={24} aria-hidden />
          <span className="text-[15px] font-medium">{tr('Volver')}</span>
        </button>
        <div className="min-w-0 flex-1 flex items-center justify-center gap-1.5 px-1 text-muted">
          {icono}
          <span className="truncate text-[13px] font-medium">{titulo}</span>
        </div>
        <div className="flex items-center gap-0.5 min-w-11 justify-end">{acciones}</div>
      </div>
      <div className="relative z-[1] flex-1 min-h-0" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        {children}
        {/* Franja del borde izquierdo: los toques dentro de un iframe no llegan a la app, así que el gesto de volver
            necesita su propia superficie encima del contenido. */}
        <div
          aria-hidden
          data-testid="visor-salida-borde"
          onPointerDown={empezar('borde')}
          onPointerMove={mover}
          onPointerUp={soltar}
          onPointerCancel={cancelar}
          className="absolute left-0 top-0 bottom-0 z-[3]"
          style={{ width: BORDE_GESTO, touchAction: 'none' }}
        />
      </div>
    </div>,
    document.body,
  )
}
