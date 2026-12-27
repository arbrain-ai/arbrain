'use client'
import { PanelLeft } from 'lucide-react'
import { useAlternarBarras } from '@/shared/hooks/useAlternarBarras'
import { tr } from '@/shared/i18n'
import { textoConAtajos, useEsMac } from '@/shared/navigation/teclas-plataforma'

interface Props {
  /** ¿La barra (escritorio) o el cajón (teléfono) está abierto? Cambia el texto y `aria-expanded`, nunca el lugar. */
  abierta: boolean
  /** Teléfono: el botón de la cabecera (`icon-btn` de 36 px, como sus vecinos). Escritorio: fila de la barra (--tam-fila). */
  tactil?: boolean
  /** Avisos sin leer (solo la cabecera del teléfono, `tactil`): un punto en la esquina; la campana vive al pie de la barra. */
  avisos?: number
  /** Posición: la pone quien lo monta (dentro de la barra va en su fila; con la barra cerrada, flota en el mismo punto). */
  className?: string
}

/**
 * Mostrar y esconder la barra de conversaciones (15 dic 2026, Daniel: «lo ponen en la esquina superior izquierda… como lo
 * hacen OpenAI o Anthropic… para ocultar y aparecer no hay necesidad de mover el mouse»). Un solo botón que cae EN EL
 * MISMO PUNTO de la pantalla con la barra abierta y cerrada: abierta vive en la fila de «+ Crear»; cerrada, el shell
 * monta otro igual con la misma posición. Reemplaza a las flechas «<» «>» del borde. En el teléfono es el botón de la
 * cabecera y su gemelo dentro del cajón. Atajo: ⌘⇧B (⌘B es del panel derecho desde el 1 oct), también `[` y ⌘⌃H.
 */
export function BotonBarraLateral({ abierta, tactil = false, avisos = 0, className = '' }: Props) {
  const alternar = useAlternarBarras()
  const mac = useEsMac()
  // En el teléfono no hay teclado que anunciar.
  const texto = tactil
    ? (abierta ? tr('Esconder las conversaciones') : tr('Mostrar las conversaciones'))
    : textoConAtajos(abierta ? tr('Esconder las conversaciones (⌘⇧B)') : tr('Mostrar las conversaciones (⌘⇧B)'), mac)
  const forma = tactil
    ? 'icon-btn relative size-9'
    : 'grid size-[var(--tam-fila)] shrink-0 place-items-center rounded-xl text-muted transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand'
  return (
    <button
      type="button"
      onClick={alternar}
      className={`${forma} ${className}`}
      title={texto}
      aria-label={avisos ? tr('Conversaciones, {n} avisos sin leer', { n: avisos }) : texto}
      aria-expanded={abierta}
      data-boton-barra
    >
      <PanelLeft className={tactil ? 'size-[18px]' : 'size-[var(--tam-icono)]'} aria-hidden />
      {tactil && avisos > 0 && <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-primary ring-2 ring-surface" aria-hidden />}
    </button>
  )
}
