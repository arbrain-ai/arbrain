/**
 * Las tramas de la historia larga (17 dic 2026): el punteado de la tierra sin Estado y la raya diagonal de lo reclamado,
 * dibujadas píxel a píxel (sin lienzo: también corren en las pruebas). Globo.tsx las registra en MapLibre con `addImage`
 * (pixelRatio 2) y las capas `historia-sin-estado` e `historia-trama` las usan como `fill-pattern` (estilo.ts, pieles.ts).
 *
 * Tinta por piel: de noche marfil (el mismo de las fronteras), en satélite blanco, en papel sepia de tinta.
 */
import type { Piel } from './control'

export interface ImagenTrama { width: number; height: number; data: Uint8ClampedArray }

const TINTA: Record<Piel, readonly [number, number, number]> = { noche: [243, 230, 211], satelite: [255, 255, 255], papel: [64, 44, 26] }
/** Opacidad máxima de cada trama por piel (medida a ojo en las capturas: se lee como textura, nunca como mancha). */
const ALFA = { sinEstado: { noche: 0.42, satelite: 0.5, papel: 0.5 }, reclamo: { noche: 0.34, satelite: 0.42, papel: 0.4 } } as const

const suave = (d: number, r: number) => Math.max(0, Math.min(1, r + 0.5 - d))

/** Punteado escalonado: dos puntos por celda de 16 px (8 px de pantalla), como el grabado de «terra incognita». */
export function tramaSinEstado(piel: Piel): ImagenTrama {
  const n = 16, data = new Uint8ClampedArray(n * n * 4), [r, g, b] = TINTA[piel], a = ALFA.sinEstado[piel]
  const puntos: [number, number][] = [[4, 4], [12, 12]]
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let k = 0
    for (const [px, py] of puntos) {
      // Distancia en el toro (la imagen se repite): los puntos del borde no se cortan.
      const dx = Math.min(Math.abs(x + 0.5 - px), n - Math.abs(x + 0.5 - px)), dy = Math.min(Math.abs(y + 0.5 - py), n - Math.abs(y + 0.5 - py))
      k = Math.max(k, suave(Math.hypot(dx, dy), 1.25))
    }
    const i = (y * n + x) * 4
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = Math.round(255 * a * k)
  }
  return { width: n, height: n, data }
}

/** Raya diagonal a 45° cada 12 px (6 px de pantalla), de 1.6 px de grueso: «reclamado, no controlado». */
export function tramaReclamo(piel: Piel): ImagenTrama {
  const n = 12, data = new Uint8ClampedArray(n * n * 4), [r, g, b] = TINTA[piel], a = ALFA.reclamo[piel]
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    // Distancia a la diagonal x + y ≡ 0 (mod n), medida perpendicular a ella.
    const t = ((x + 0.5 + y + 0.5) % n + n) % n
    const d = Math.min(t, n - t) / Math.SQRT2
    const i = (y * n + x) * 4
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = Math.round(255 * a * suave(d, 0.8))
  }
  return { width: n, height: n, data }
}

/** Todas las imágenes que usan las capas, con el nombre que esperan (de noche sin sufijo). */
export function tramas(): { nombre: string; imagen: ImagenTrama }[] {
  const out: { nombre: string; imagen: ImagenTrama }[] = []
  for (const piel of ['noche', 'satelite', 'papel'] as const) {
    const suf = piel === 'noche' ? '' : `-${piel}`
    out.push({ nombre: `trama-sin-estado${suf}`, imagen: tramaSinEstado(piel) }, { nombre: `trama-reclamo${suf}`, imagen: tramaReclamo(piel) })
  }
  return out
}
