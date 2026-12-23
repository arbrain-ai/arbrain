'use client'
/**
 * La barra de abajo de la caja de escribir (15 dic 2026, Daniel: «esta ui me parece anticuada y estorbosa puedes tmb
 * mejorarla?»). Mismas funciones de siempre (adjuntar, modelo, esfuerzo, contexto, voz, enviar, detener); menos peso y
 * más jerarquía. El tamaño NO baja: la escala del chat (11 nov, `--tam-control` 36 px) la pidió él; el peso se quita con
 * tinta y forma. Dos variantes, mismas piezas, elegidas con `data-barra` en la caja (composer-ui.module.css):
 *   · «silencio» (la puesta): todo es tinta sobre el vidrio, sin placas. A la izquierda lo que eliges antes de escribir
 *     (adjuntar y el modelo, con el esfuerzo como glifo de barras y su palabra); a la derecha el estado y las acciones
 *     (el anillo del contexto con su número, la voz y la tecla de enviar, la única pieza encendida). El número va en gris
 *     mientras está bien y toma el color de su nivel cuando pide atención (≥70 % ámbar, ≥90 % rojo).
 *   · «capsula»: modelo, esfuerzo y contexto en una sola cápsula con divisiones finas; el esfuerzo se toca directo.
 * Laboratorio: /chat-lab/caja.
 */
import type { ReactNode, Ref } from 'react'
import { ChevronDown } from 'lucide-react'
import { tr } from '@/shared/i18n'
import css from './composer-ui.module.css'

export type VarianteBarra = 'silencio' | 'capsula'
/** La que va puesta en el chat. La otra queda en el laboratorio para comparar. */
export const VARIANTE_BARRA: VarianteBarra = 'silencio'

/** Barras encendidas del glifo de esfuerzo (de 4): bajo 1 · medio 2 · alto 3 · muy alto o más 4. Sin nivel, ninguna. */
export function barrasDeEsfuerzo(nivel: string | null | undefined): number {
  switch (nivel?.trim()) {
    case 'minimal': case 'low': return 1
    case 'medium': return 2
    case 'high': return 3
    case 'xhigh': case 'max': case 'ultra': case 'persistent': return 4
    default: return 0
  }
}

/** Cuatro barras que suben, como la señal del teléfono: cuánto piensa el modelo, de un vistazo. */
export function GlifoEsfuerzo({ nivel }: { nivel: string | null | undefined }) {
  const n = barrasDeEsfuerzo(nivel)
  return <svg className={css.glifo} width="14" height="14" viewBox="0 0 14 14" aria-hidden data-barras={n}>
    {[0, 1, 2, 3].map(i => <rect key={i} x={1 + i * 3.25} y={10 - i * 2.5} width="2.25" height={3 + i * 2.5} rx="1" fill="currentColor" opacity={i < n ? 1 : 0.26} />)}
  </svg>
}

interface PropsChip {
  ref?: Ref<HTMLElement>
  variante: VarianteBarra
  modelo: string
  /** La palabra del esfuerzo con sus extras («Medio», «Alto · Ultracode», «Medio · ⚡»); `null` sin esfuerzo (sin filtro). */
  esfuerzo: string | null
  /** El nivel del SDK (low, medium…), para el glifo. */
  nivel: string | null
  abierto: 'modelo' | 'esfuerzo' | null
  onModelo: () => void
  onEsfuerzo: () => void
  ariaLabel: string
  title: string
  /** sinFiltro / ultracode: las pieles que ya existían (composer-ui.module.css). */
  piel?: 'sinFiltro' | 'ultracode'
  /** Estado independiente del modelo (Autónomo en la edición cliente). */
  prefijo?: ReactNode
}

/** El chip del modelo y su esfuerzo. Abre el selector anclado a él (⌘⇧M; ⌘⇧E en los niveles). */
export function ChipModelo({ ref, variante, modelo, esfuerzo, nivel, abierto, onModelo, onEsfuerzo, ariaLabel, title, piel, prefijo }: PropsChip) {
  const capsula = variante === 'capsula'
  const etiquetaEsfuerzo = esfuerzo && tr('Esfuerzo: {nivel}', { nivel: esfuerzo })
  return <span ref={ref} className={capsula ? css.capsula : css.selector} data-selector-chip data-sin-filtro={piel === 'sinFiltro' || undefined}>
    {prefijo}
    <button type="button" onClick={onModelo} aria-haspopup="dialog" aria-expanded={abierto === 'modelo' || (!esfuerzo && abierto === 'esfuerzo')} aria-label={ariaLabel} title={title}
      className={`${css.model} ${capsula ? css.segmento : ''} ${piel ? css[piel] : ''}`}>
      <span className={css.nombreModelo}>{modelo}</span>
    </button>
    {capsula && <ChevronDown size={12} className={css.chevron} aria-hidden />}
    {etiquetaEsfuerzo && <button type="button" onClick={onEsfuerzo} aria-haspopup="dialog" aria-expanded={abierto === 'esfuerzo'} aria-label={etiquetaEsfuerzo} title={etiquetaEsfuerzo}
      className={`${css.model} ${capsula ? css.segmento : ''} ${css.esfuerzo} ${piel === 'ultracode' ? css.ultracode : ''}`}>
      <GlifoEsfuerzo nivel={nivel} />
      <span className={css.palabraEsfuerzo}>{esfuerzo}</span>
    </button>}
  </span>
}
