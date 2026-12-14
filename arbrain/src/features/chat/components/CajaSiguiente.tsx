'use client'
/**
 * Caja de siguiente paso bajo la última respuesta (23 nov 2026). Levy la escribe con `mcp__cabina__siguiente`
 * (lib/caja-siguiente lee su input): resumen, pregunta y hasta tres botones; tocar uno envía su mensaje en nombre de
 * Daniel. La recomendada se resalta y se acepta con ⌘↵ con el composer vacío (handleKeyDown de ChatPanel).
 * Referente: la caja de cierre de la app de Claude que Daniel vio en vivo; aquí con la paleta de la casa.
 */
import { X } from 'lucide-react'
import { useState } from 'react'
import type { CajaSiguiente as Caja } from '../lib/caja-siguiente'
import { tr } from '@/shared/i18n'

interface Props {
  caja: Caja
  onElegir: (mensaje: string) => void
}

export function CajaSiguiente({ caja, onElegir }: Props) {
  // Cerrarla es local a esta caja: otra caja (otro toolId) vuelve a aparecer.
  const [cerrada, setCerrada] = useState<string | null>(null)
  if (cerrada === caja.toolId) return null
  const esMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
  return (
    <section aria-label={tr('Siguiente paso')} className="relative mt-3 rounded-xl border border-border-subtle bg-foreground/[0.03] px-4 py-3.5">
      <button
        type="button"
        onClick={() => setCerrada(caja.toolId)}
        className="absolute right-2 top-2 grid size-7 place-items-center rounded-lg text-muted transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
        title={tr('Cerrar')}
        aria-label={tr('Cerrar')}
      >
        <X className="size-3.5" aria-hidden />
      </button>
      {caja.resumen && <p className="pr-8 text-[length:var(--tam-texto)] leading-relaxed text-muted">{caja.resumen}</p>}
      <p className={`pr-8 text-[length:var(--tam-texto)] font-medium leading-snug text-foreground ${caja.resumen ? 'mt-2.5' : ''}`}>{caja.pregunta}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {caja.opciones.map((o) => (
          <button
            key={o.etiqueta}
            type="button"
            onClick={() => onElegir(o.mensaje)}
            title={o.mensaje}
            className={`inline-flex max-w-full items-center gap-2 rounded-lg border px-3 py-1.5 text-[length:var(--tam-texto)] transition-all duration-150 active:scale-[0.98] ${
              o.recomendada
                ? 'border-brand/40 bg-brand/[0.14] text-foreground hover:bg-brand/[0.22]'
                : 'border-border-subtle bg-transparent text-foreground/90 hover:bg-foreground/[0.06]'
            }`}
          >
            <span className="truncate">{o.etiqueta}</span>
            {o.recomendada && (
              <kbd className="shrink-0 rounded border border-foreground/15 px-1 font-sans text-[10px] text-muted" aria-label={tr('atajo')}>
                {esMac ? '⌘↵' : 'Ctrl ↵'}
              </kbd>
            )}
          </button>
        ))}
      </div>
    </section>
  )
}
