/**
 * Color de la franja de los semáforos en la app de escritorio (17 dic 2026). Desde macOS 26 esa franja la pinta WebKit
 * con el color que muestreó del armazón fijo de la página AL CARGAR, y un cambio de tema no lo re-muestrea: la principal
 * se quedaba blanca de noche. La web le dice al nativo qué fondo poner (`tema_nativo`, src-tauri/src/tema.rs).
 * Sin dependencias del DOM para poder probarlo en Node.
 */

/** `--background` de globals.css por tema: lo que vale si el fondo de la página no se puede leer (mismo par que tema.rs). */
export const FONDO_BARRA = { light: '#f4f4f5', dark: '#09090b' } as const

const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, '0')

/** Color CSS computado → `#rrggbb`. Solo colores opacos: transparente o translúcido no sirve de barra (`null`). */
export function colorAHex(css: string | null | undefined): string | null {
  const s = (css ?? '').trim().toLowerCase()
  if (/^#[0-9a-f]{6}$/.test(s)) return s
  const m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/)
  if (!m) return null
  const alfa = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4])
  if (!(alfa >= 1)) return null
  const canales = [m[1], m[2], m[3]].map(Number)
  if (canales.some(c => !Number.isFinite(c) || c < 0 || c > 255)) return null
  return '#' + canales.map(hex2).join('')
}

/** El fondo que debe llevar la barra: el del `<body>` ya con el tema nuevo, o el del tema si no se puede leer. */
export function fondoDeBarra(fondoBody: string | null | undefined, tema: 'light' | 'dark'): string {
  return colorAHex(fondoBody) ?? FONDO_BARRA[tema]
}
