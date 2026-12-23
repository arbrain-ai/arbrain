import { useId, useLayoutEffect, useRef } from 'react'
import { localeIntl, tr } from '@/shared/i18n'
import type { CompactMeta } from '../hooks/useChat'
import s from './compacto.module.css'

/** Tres renglones entran entre las dos caras del cristal. Sale un solo hilo. */
export function Hilo({ vivo = false, desde, ancho = 32 }: { vivo?: boolean; desde?: number; ancho?: number }) {
  const ref = useRef<SVGSVGElement>(null)
  const luz = useId()
  useLayoutEffect(() => {
    if (!vivo) return
    // Misma fase en la burbuja y en la fija, incluso si se montan en distintos
    // cuadros. Sin fecha de inicio, ambas usan el origen del documento.
    const sincronizar = () => {
      const inicio = desde == null ? 0 : Math.min(performance.now(), desde - performance.timeOrigin)
      for (const a of ref.current?.getAnimations?.({ subtree: true }) ?? []) a.startTime = inicio
    }
    sincronizar()
    const movimiento = window.matchMedia('(prefers-reduced-motion: no-preference)')
    movimiento.addEventListener('change', sincronizar)
    return () => movimiento.removeEventListener('change', sincronizar)
  }, [vivo, desde])
  return <svg ref={ref} data-hilo={vivo ? 'vivo' : 'quieto'} className={s.hilo} width={ancho} height="20"
    viewBox="0 0 32 20" fill="currentColor" aria-hidden focusable="false">
    <path d="M2 4H8L14 10 8 16H2M4 10H18" fill="none" stroke="currentColor" opacity=".32" />
    <path className={s.renglones} d="M2 4H8M4 10H11M2 16H5M8 16H9" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" vectorEffect={vivo ? 'non-scaling-stroke' : undefined} />
    <g className={s.cristal}>
      <path d="M11 10L18 3 25 10 18 17Z" fill="var(--brand)" opacity=".38" />
      <path d="M11 10L18 3 25 10 18 6ZM11 10L18 17 25 10 18 14Z" />
      <path d="M11 10L18 3V6ZM18 14L25 10 18 17Z" fill="var(--brand)" opacity=".48" />
    </g>
    <path d="M18 10H30" stroke="var(--hilo-luz)" strokeWidth="1.5" strokeLinecap="round" opacity=".72" />
    {vivo && <>
      <radialGradient id={luz}>
        <stop stopColor="var(--gold-bright)" />
        <stop offset="1" stopColor="var(--gold)" stopOpacity="0" />
      </radialGradient>
      <circle className={s.reflejo} cx="18" cy="10" r="8" fill={`url(#${luz})`} />
      <g className={s.salida}>
        <path d="M10 10L18 8.8V11.2Z" fill="var(--gold)" />
        <circle cx="18" cy="10" r="4.5" fill={`url(#${luz})`} />
        <circle cx="18" cy="10" r="1.45" fill="white" stroke="var(--hilo-luz)" />
      </g>
    </>}
    <circle cx="18" cy="10" r="2.3" fill="var(--hilo-luz)" />
    <circle cx="18" cy="9.6" r="1.2" fill="white" />
  </svg>
}

const cantidad = (n?: number) => n != null && Number.isSafeInteger(n) && n > 0 ? n.toLocaleString(localeIntl()) : null

export function CompactSeparator({ tokensBefore, tokensAfter, estimated }: CompactMeta) {
  const antes = cantidad(tokensBefore)
  const despues = cantidad(tokensAfter)
  const lectura = despues && estimated ? tr('≈{n}', { n: despues }) : despues
  return <div className={s.corte} data-contexto-compactado data-tts-exclude>
    <Hilo />
    <span>{tr('Contexto compactado')}</span>
    {lectura && <span className={s.datos}>
      {estimated && <span className="sr-only">{tr('Estimación posterior')}</span>}
      {antes ? tr('{antes} → {despues} tokens', { antes, despues: lectura }) : tr('{n} tokens', { n: lectura })}
    </span>}
    {!lectura && antes && <span className={s.datos}>{tr('Antes, {n} tokens', { n: antes })}</span>}
  </div>
}
