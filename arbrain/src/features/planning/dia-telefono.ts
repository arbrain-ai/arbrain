/**
 * Día en el teléfono (20 dic 2026, Daniel, con capturas): bajo las 22 h quedaba un hueco muerto, «No se pudo leer el
 * objetivo» aparecía mientras la agenda todavía estaba leyendo, y un refresco fallido no decía qué se estaba viendo.
 * Aquí viven las tres decisiones, sin DOM, para poder probarlas.
 */

/** Alto de una hora cuando el día se estira para llenar la pantalla. Nunca menos que el alto normal (no se recorta ni la
 *  etiqueta ni un evento tardío) y nunca tanto que el día parezca vacío en una pantalla muy alta. */
export const HORA_ESTIRADA_MAX = 54
export function pxHoraEstirada(disponible: number, horas: number, base: number, margen = 14) {
  if (!(disponible > 0) || !(horas > 0)) return base
  return Math.max(base, Math.min(HORA_ESTIRADA_MAX, Math.floor((disponible - margen) / horas * 10) / 10))
}

export type ObjetivoVacio = 'leyendo' | 'error' | 'sin-objetivo'
/**
 * Qué decir cuando no hay objetivo que mostrar. El objetivo puede venir de dos lecturas: la de objetivos y la agenda (un
 * evento marcado). Si la de objetivos falló pero la agenda aún no llega, todavía no se sabe: es «leyendo», no error. El
 * error del objetivo se declara solo con la agenda ya resuelta; el de la agenda tiene su propio aviso.
 */
export function objetivoVacio(o: { hayDatos: boolean; errorObjetivo: boolean; agendaPendiente: boolean }): ObjetivoVacio {
  if (o.errorObjetivo) return o.agendaPendiente ? 'leyendo' : 'error'
  return o.hayDatos ? 'sin-objetivo' : 'leyendo'
}

/** Reintentos de una lectura fallida: dos, pronto; después manda el sondeo de siempre (30 s, foco, volver la red). */
export const REINTENTOS_LECTURA_MS = [3_000, 10_000] as const
export function esperaReintento(fallosSeguidos: number): number | null {
  return REINTENTOS_LECTURA_MS[fallosSeguidos - 1] ?? null
}
