'use client'
/**
 * El bloque `diagrama` · lo que le llega del host (11 dic 2026). Va en su propio contexto para que el registro de bloques
 * lo provea sin que el diagrama importe el registro (y al revés).
 *
 *   enlace   abre el destino de un nodo con la regla de los enlaces del lienzo (`destinos.ts › leerEnlace`)
 *   mano     `islaMano` del elemento: lo que Daniel cambió encima de la receta (llega sin validar)
 *   editar   guarda la mano nueva en el elemento (historial y autoguardado del lienzo); sin él, la mano vive en memoria
 *   candado  el elemento tiene candado: no se edita (se dice por qué)
 */
import { createContext } from 'react'
import type { AlmacenFuentes } from '../../almacen'

export interface HostDiagrama {
  almacen: AlmacenFuentes | null
  vivo: boolean
  enlace: (destino: string) => void
  mano?: unknown
  editar?: (mano: unknown) => void
  candado?: boolean
}

export const ContextoDiagrama = createContext<HostDiagrama>({ almacen: null, vivo: false, enlace: () => {} })

/** La clave del bloque dentro de su isla (su `id`, o `#<índice>`) y su caja en px de la receta. */
export const BloqueDiagrama = createContext<{ clave: string; w: number; h: number }>({ clave: '#0', w: 1440, h: 900 })
