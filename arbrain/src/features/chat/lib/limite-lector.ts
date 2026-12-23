import type { Caja, Vista } from '@/shared/lib/popover-anclado'

/**
 * Dónde puede estar la pastilla del lector (21 dic 2026). Las zonas seguras del equipo quedan fuera: ahí iOS no entrega
 * los toques a la página, así que una pastilla arrastrada detrás de la barra de estado ya no se podía mover ni cerrar.
 * Geometría pura, en px CSS de la pastilla; la medición del DOM vive en PastillaLector.tsx.
 */
export type Punto = { x: number; y: number }
export type Tamano = { ancho: number; alto: number }
export const MARGEN_LECTOR = 6

/** Lo visible menos las zonas seguras y el margen. El teclado ya cubre la zona de abajo: no se descuenta dos veces. */
export function areaLector({ alto, ancho, visible: v }: Vista, zona: Caja): Caja {
  const left = v.left + zona.left + MARGEN_LECTOR
  const top = v.top + zona.top + MARGEN_LECTOR
  return {
    left, top,
    right: Math.max(left, Math.min(v.right, ancho - zona.right) - MARGEN_LECTOR),
    bottom: Math.max(top, Math.min(v.bottom, alto - zona.bottom) - MARGEN_LECTOR),
  }
}

/** Recorrido de la esquina superior izquierda. Si la pastilla no cabe, manda el inicio: sus mandos quedan alcanzables. */
export function recorridoLector(area: Caja, { ancho, alto }: Tamano): Caja {
  return { left: area.left, top: area.top, right: Math.max(area.left, area.right - ancho), bottom: Math.max(area.top, area.bottom - alto) }
}

export const limitar = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))

export function dentroDe(r: Caja, p: Punto): Punto {
  return { x: limitar(p.x, r.left, r.right), y: limitar(p.y, r.top, r.bottom) }
}

/**
 * La preferencia se guarda como fracción del recorrido, no de la pantalla: un extremo sigue siendo el mismo extremo al
 * girar, con otro zoom o con el teclado. Por eso una y=0 guardada bajo la isla entra sola a la zona alcanzable al abrir.
 */
export function desdePreferencia(r: Caja, p: Punto): Punto {
  return dentroDe(r, { x: r.left + p.x * (r.right - r.left), y: r.top + p.y * (r.bottom - r.top) })
}
export function aPreferencia(r: Caja, p: Punto): Punto {
  return { x: (p.x - r.left) / (r.right - r.left || 1), y: (p.y - r.top) / (r.bottom - r.top || 1) }
}
