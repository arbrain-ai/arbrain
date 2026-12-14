'use client'
import { useCallback } from 'react'
import { BarChart3 } from 'lucide-react'
import { tr } from '@/shared/i18n'
import { etiquetaTecla, useEsMac } from '@/shared/navigation/teclas-plataforma'
import { anclaUso, useUso } from './uso-store'

/** Botón «Uso» del pie de la barra (24 nov 2026): barras, tooltip con su atajo y la vista anclada encima. */
export function BotonUso({ tactil = false }: { tactil?: boolean }) {
  const abierto = useUso((s) => s.abierto)
  const mac = useEsMac()
  const registrar = useCallback((el: HTMLButtonElement | null) => {
    if (el) anclaUso.current = el
    else if (anclaUso.current && !anclaUso.current.isConnected) anclaUso.current = null
  }, [])
  const atajo = etiquetaTecla('⌘U', mac)
  return (
    <button
      ref={registrar}
      type="button"
      data-boton-uso
      onClick={() => useUso.getState().alternar()}
      className={`icon-btn-ghost ${tactil ? 'size-9' : 'size-[var(--tam-icono-boton)]'} ${abierto ? 'text-primary' : ''}`}
      title={tr('Uso ({atajo})', { atajo })}
      aria-label={tr('Ver el uso del plan')}
      aria-haspopup="dialog"
      aria-expanded={abierto}
    >
      <BarChart3 className="size-[var(--tam-icono)]" aria-hidden />
    </button>
  )
}
