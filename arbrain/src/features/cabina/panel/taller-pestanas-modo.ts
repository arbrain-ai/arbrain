/**
 * Cómo se dicen las pestañas del Taller según el ancho (24 nov 2026, el dueño ante «Age… His… Rut… Me… Comput…»: «mira
 * como se parte y se rompe»). Regla: un nombre se dice entero o no se dice; nunca con «…».
 *
 *  · `nombres`  si todas caben con ícono y nombre completo.
 *  · `iconos`   si no: solo el ícono, con el nombre en el tooltip y en aria-label; la activa conserva su nombre.
 *
 * Es una función pura para fijarla con una prueba (tests/cabina/taller-pestanas-modo.test.ts): la barra mide el ancho
 * real de cada nombre con la fuente de la página y le pregunta aquí. Las medidas salen de taller.module.css
 * (.segmentos y .segmento); si cambian allá, cambian aquí.
 */
export type ModoPestanas = 'nombres' | 'iconos'

export const MEDIDAS_PESTANA = {
  /** Relleno de la barra a cada lado (.segmentos padding). */
  rellenoBarra: 3,
  /** Hueco entre pestañas (.segmentos gap). */
  hueco: 2,
  /** Relleno de la pestaña a cada lado (.segmento padding). */
  rellenoPestana: 8,
  /** El ícono (15 px) y el hueco hasta su nombre (5 px). */
  icono: 15,
  huecoNombre: 5,
  /** Lo que se deja de holgura para que un redondeo de subpíxel no corte la última letra. */
  holgura: 4,
} as const

const M = MEDIDAS_PESTANA
/** Ancho de una pestaña que solo enseña su ícono. */
export const ANCHO_SOLO_ICONO = M.rellenoPestana * 2 + M.icono
/** Ancho de una pestaña con ícono y un nombre de `texto` px (el nombre ya incluye su cuenta, si la lleva). */
export const anchoConNombre = (texto: number) => M.rellenoPestana * 2 + M.icono + M.huecoNombre + Math.ceil(texto)

/** Lo que mide la barra entera si cada pestaña ocupa lo que dice `anchos`. */
const total = (anchos: number[]) => anchos.reduce((a, b) => a + b, 0) + M.hueco * Math.max(0, anchos.length - 1) + M.rellenoBarra * 2

/**
 * @param ancho     ancho disponible de la barra, en px.
 * @param nombres   ancho en px del texto de cada pestaña (nombre y cuenta), en el orden de la barra.
 */
export function modoPestanas(ancho: number, nombres: number[]): ModoPestanas {
  if (!(ancho > 0) || !nombres.length) return 'nombres'
  return total(nombres.map(anchoConNombre)) + M.holgura <= ancho ? 'nombres' : 'iconos'
}

/** Lo mínimo que necesita la barra en modo `iconos` con la pestaña `activa` nombrada: la prueba fija que a 320 px de panel cabe. */
export function anchoMinimoIconos(nombres: number[], activa: number): number {
  return total(nombres.map((t, i) => i === activa ? anchoConNombre(t) : ANCHO_SOLO_ICONO)) + M.holgura
}

/**
 * Estimación del ancho de un texto cuando no hay lienzo para medirlo (servidor, pruebas): 7.2 px por letra es lo que mide
 * la fuente de la casa a 12.5 px y peso 550 en su letra más ancha de media; mejor sobrar que cortar.
 */
export const estimarTexto = (texto: string) => texto.length * 7.2
