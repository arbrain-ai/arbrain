'use client'

import { useEffect, useState } from 'react'
import { reloj, UMBRAL_MS } from '../lib/duracion-turno'

/**
 * Reloj vivo del turno. Late solo él (no re-renderiza la burbuja ni su markdown cada segundo).
 * Con herramientas se ve desde el primer paso. En una respuesta directa conserva el umbral.
 */
export function RelojTurno({ inicio, inmediato = false }: { inicio: number; inmediato?: boolean }) {
  const [ahora, setAhora] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  const ms = ahora - inicio
  if (!inmediato && ms < UMBRAL_MS) return null
  return <span data-reloj-turno role="timer" aria-live="off" className="tabular-nums text-muted/70 font-normal">· {reloj(ms)}</span>
}
