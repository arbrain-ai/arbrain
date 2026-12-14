'use client'
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { pilaVisores } from '@/shared/lib/salida-visor'

/**
 * Un visor de pantalla completa abierto deja una entrada en el historial: el «atrás» del sistema (Android, PWA,
 * navegador) lo cierra en vez de sacar a la persona de la app o dejarla atrapada (30 nov 2026, lib/salida-visor.ts).
 *
 * Devuelve `cerrar`: úsalo en el botón y en los gestos del visor; retira la entrada del historial y llama a `onClose`.
 * Si el visor se desmonta por otra vía (navegación, el padre lo quita), la entrada también se retira.
 */
export function useSalidaVisor(onClose: () => void, activo = true): () => void {
  const cb = useRef(onClose)
  useLayoutEffect(() => { cb.current = onClose })
  const idRef = useRef<number | null>(null)

  useEffect(() => {
    if (!activo) return
    const pila = pilaVisores()
    if (!pila) return
    const id = pila.abrir(() => { if (idRef.current === id) idRef.current = null; cb.current() })
    idRef.current = id
    return () => {
      if (idRef.current === id) { idRef.current = null; pila.soltar(id) }
    }
  }, [activo])

  return useCallback(() => {
    const id = idRef.current
    if (id != null) { idRef.current = null; pilaVisores()?.soltar(id) }
    cb.current()
  }, [])
}
