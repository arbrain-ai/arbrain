'use client'
import { useEffect, useState } from 'react'
import { tr } from '@/shared/i18n'
import { useFuente } from './datos'
import type { Trabajos } from './trabajos-modelo'

/** Conserva la última lectura durante un corte breve, sin dejar marcas perpetuas
 * si la próxima petición queda en vuelo o falla. No renueva la edad al renderizar. */
export function useTrabajosVigentes(url: string | null, cada: number) {
  const lectura = useFuente<Trabajos>(url, cada)
  const [, repintar] = useState(0)
  const vence = lectura.leidoEn && lectura.leidoEn + 45_000
  useEffect(() => {
    if (!vence || vence <= Date.now()) return
    const reloj = setTimeout(() => repintar(vence), vence - Date.now() + 1)
    return () => clearTimeout(reloj)
  }, [vence])
  if (lectura.data?.error || (vence && vence <= Date.now())) {
    return { ...lectura, data: undefined, error: lectura.error ?? lectura.data?.error ?? tr('Sin lectura actual') }
  }
  return lectura
}
