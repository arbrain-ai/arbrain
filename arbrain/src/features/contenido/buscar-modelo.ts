/**
 * Buscador de canales (24 nov 2026): lo puro de la pantalla, sin red ni React, para poder probarlo.
 */

/** Lo que se manda a buscar: sin espacios de sobra, de 2 a 200 letras; si no alcanza, null. */
export function textoValido(q: unknown): string | null {
  const t = typeof q === 'string' ? q.trim().replace(/\s+/g, ' ') : ''
  return t.length >= 2 && t.length <= 200 ? t : null
}

/** Las búsquedas recientes: la nueva primero, sin repetir (sin importar mayúsculas ni acentos), hasta 6. */
export function recordarBusqueda(antes: string[], q: string, tope = 6): string[] {
  const clave = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  return [q, ...antes.filter(x => clave(x) !== clave(q))].slice(0, tope)
}
