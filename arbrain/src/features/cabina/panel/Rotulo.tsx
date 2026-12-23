'use client'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { aFijo, zoomUI } from '@/shared/lib/zoom-ui'
import s from './panel.module.css'

/**
 * El rótulo de lo que solo tiene ícono en la barra del panel: las pestañas y el «+» usan el mismo.
 * 22 dic 2026 (el dueño: «mejora la animación… usa mejores prácticas»): con el mouse espera a que te detengas, y si acabas de leer
 * otro sale enseguida; con el teclado, siempre enseguida. Nace dentro del panel: antes caía encima del chat.
 */
const ESPERA_MS = 500, CALIENTE_MS = 300
let ultimo = 0

export function useRotulo<T extends HTMLElement>() {
  const [ancla, setAncla] = useState<T | null>(null)
  const reloj = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const quitar = useCallback(() => { clearTimeout(reloj.current); setAncla(null) }, [])
  const mostrar = useCallback((el: T, yaMismo: boolean) => {
    clearTimeout(reloj.current)
    if (yaMismo || Date.now() - ultimo < CALIENTE_MS) setAncla(el)
    else reloj.current = setTimeout(() => setAncla(el), ESPERA_MS)
  }, [])
  useEffect(() => () => clearTimeout(reloj.current), [])
  // Al alternar teclado y puntero solo debe quedar un rótulo, aunque el foco no cambie.
  useEffect(() => {
    if (!ancla) return
    const salir = (e: Event) => { if (!ancla.contains(e.target as Node)) quitar() }
    window.addEventListener('focusin', salir)
    window.addEventListener('pointerover', salir)
    return () => {
      ultimo = Date.now()
      window.removeEventListener('focusin', salir)
      window.removeEventListener('pointerover', salir)
    }
  }, [ancla, quitar])
  return { ancla, quitar, gestos: {
    onPointerEnter: (e: React.PointerEvent<T>) => { if (!e.buttons && e.pointerType === 'mouse') mostrar(e.currentTarget, false) },
    onPointerLeave: quitar,
    onFocus: (e: React.FocusEvent<T>) => { if (e.currentTarget.matches(':focus-visible')) mostrar(e.currentTarget, true) },
    onBlur: quitar,
  } }
}

/** Fuera de la máscara y el scroll de la tira. Las coordenadas fijas compensan el zoom de la raíz. */
export function NombreFlotante({ ancla, nombre }: { ancla: HTMLElement; nombre: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const colocar = () => {
      const r = ancla.getBoundingClientRect(), z = zoomUI()
      const ancho = el.offsetWidth * z // sin la escala de la entrada, que getBoundingClientRect sí cuenta
      const borde = ancla.closest('[data-barra-panel], [data-cabecera-grupo]')?.getBoundingClientRect().left ?? 0
      const x = Math.max(6, Math.min(Math.max(borde + 6, r.left + (r.width - ancho) / 2), window.innerWidth - ancho - 6))
      el.style.left = aFijo(x, z) + 'px'
      el.style.top = aFijo(r.bottom + 6, z) + 'px'
    }
    colocar()
    window.addEventListener('resize', colocar)
    window.addEventListener('scroll', colocar, true)
    window.addEventListener('arbrain:ui-zoom', colocar)
    return () => {
      window.removeEventListener('resize', colocar)
      window.removeEventListener('scroll', colocar, true)
      window.removeEventListener('arbrain:ui-zoom', colocar)
    }
  }, [ancla, nombre])
  return createPortal(<div ref={ref} role="tooltip" className={s.nombreFlotante}>{nombre}</div>, document.body)
}
