/**
 * Piezas flotantes del editor (menú «/», burbuja, menú del asa): van en <body> por portal, fuera del zoom de la pestaña y
 * de cualquier `container-type` que haría de caja a un `position: fixed`. El zoom de la app (⌘+/−) vive en <html>:
 * las medidas de `getBoundingClientRect` vienen escaladas y las coordenadas CSS no, por eso se divide.
 */
export function zoomRaiz(): number {
  if (typeof document === 'undefined') return 1
  const z = parseFloat(getComputedStyle(document.documentElement).zoom || '1')
  return Number.isFinite(z) && z > 0 ? z : 1
}

/** ¿Pantalla táctil? (en el teléfono la burbuja va debajo: arriba sale el menú del sistema). */
export const esTactil = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

/**
 * Coloca una caja de `ancho` × `alto` junto a `rect` (debajo, o arriba si no cabe sobre el teclado), dentro de la
 * ventana visible. Devuelve `left`/`top` en px CSS para `position: fixed`.
 */
export function colocar(rect: { left: number; top: number; bottom: number }, ancho: number, alto: number, preferir: 'arriba' | 'abajo' = 'abajo') {
  const z = zoomRaiz()
  const vv = typeof window !== 'undefined' ? window.visualViewport : null
  const vw = (vv?.width ?? window.innerWidth) / z
  const vh = ((vv?.height ?? window.innerHeight) + (vv?.offsetTop ?? 0)) / z
  const arriba = rect.top / z - alto - 8, abajo = rect.bottom / z + 8
  let top = preferir === 'arriba' ? (arriba >= 8 ? arriba : abajo) : (abajo + alto <= vh - 8 ? abajo : Math.max(8, arriba))
  top = Math.min(top, Math.max(8, vh - alto - 8))
  const left = Math.min(Math.max(8, rect.left / z), Math.max(8, vw - ancho - 8))
  return { left, top }
}
