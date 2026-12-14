'use client'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { tr } from '@/shared/i18n'
import { useSalidaVisor } from '@/shared/hooks/useSalidaVisor'

interface Props {
  src: string
  alt: string
  onClose: () => void
}

export function AvatarLightbox({ src, alt, onClose }: Props) {
  // El atrás del sistema cierra el visor (30 nov 2026, lib/salida-visor.ts).
  const cerrar = useSalidaVisor(onClose)
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') cerrar() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [cerrar])

  return createPortal(
    <div
      className="fixed inset-0 z-[9998] bg-black/85 backdrop-blur-md flex items-center justify-center"
      onClick={cerrar}
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      {/* Close button */}
      <button
        onClick={cerrar}
        aria-label={tr('Cerrar')}
        className="absolute top-4 right-4 p-2.5 rounded-full bg-card-active border border-border-accent text-foreground/70 hover:text-foreground hover:bg-card-active transition-all"
        style={{ marginTop: 'env(safe-area-inset-top)' }}
      >
        <X size={18} />
      </button>

      {/* Image */}
      <div onClick={(e) => e.stopPropagation()} className="flex flex-col items-center gap-3">
        <img
          src={src}
          alt={alt}
          className="w-72 h-72 rounded-3xl object-cover border-2 border-violet-400/40 shadow-[0_0_60px_rgba(124,58,237,0.4)]"
        />
        <p className="text-xs text-muted/80 font-medium tracking-wide">{alt}</p>
      </div>
    </div>,
    document.body,
  )
}
