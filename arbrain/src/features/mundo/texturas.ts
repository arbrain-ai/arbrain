/**
 * El relieve sin resubir (2 dic 2026, ronda 2 de docs/builds/2026-12-02-modelo-del-mundo). MapLibre 5.24 pinta las capas
 * `color-relief` resubiendo a la GPU el modelo de elevación de CADA tesela en CADA cuadro (`draw_color_relief.ts`:
 * `demTexture.update(dem.getPixels())`), y aquí hay dos capas así (el color del relieve y el velo del mar): medido en el
 * Studio, ~4.5 ms de los ~6.5 ms de JS por cuadro al girar el globo. En el panel, que Daniel tiene abierto mientras conversa,
 * eso es la mitad del cuadro del hilo principal.
 *
 * La textura de una tesela ya tiene esos mismos bytes: si lo que se sube es el mismo búfer y su borde no cambió (MapLibre
 * rellena el borde de una tesela cuando llega su vecina, sobre el mismo búfer), la subida se salta. Cualquier otra subida
 * (otro búfer, otro tamaño, parcial, con premultiplicado) pasa intacta. Depende de un detalle interno (el prototipo de
 * `Texture`); si no lo encuentra, no hace nada y el mapa sigue igual, solo más caro.
 */
import type { Map as MapaML } from 'maplibre-gl'

type Imagen = { width?: number; height?: number; data?: Uint8Array | null }
type Opciones = { premultiply?: boolean } | null | undefined
interface TexturaInterna {
  size?: [number, number]
  update(imagen: Imagen, opciones?: Opciones, posicion?: unknown): void
  __mundoBufer?: ArrayBufferLike | null
  __mundoFirma?: number
}
const MARCA = Symbol.for('arbrain.mundo.texturasQuietas')
/** El `update` original queda guardado aquí (para medir con y sin, en las capturas de desarrollo). */
export const ORIGINAL = Symbol.for('arbrain.mundo.texturasOriginal')

/** Firma del borde de una tesela cuadrada RGBA (lo único que cambia sobre el mismo búfer: el relleno con sus vecinas). */
export function firmaBorde(datos: Uint8Array, lado: number): number {
  if (lado < 2 || datos.byteLength < lado * lado * 4) return -1
  const px = new Uint32Array(datos.buffer, datos.byteOffset, lado * lado)
  let h = 2166136261
  const mezclar = (v: number) => { h = Math.imul(h ^ v, 16777619) >>> 0 }
  for (let i = 0; i < lado; i++) { mezclar(px[i]); mezclar(px[(lado - 1) * lado + i]); mezclar(px[i * lado]); mezclar(px[i * lado + lado - 1]) }
  return h
}

/** Envuelve `update` del prototipo de las texturas de MapLibre (una vez por página). true si quedó instalado. */
export function envolverTexturas(proto: TexturaInterna & Record<symbol, unknown>): boolean {
  if (proto[MARCA]) return true
  const original = proto.update
  if (typeof original !== 'function') return false
  proto.update = function (this: TexturaInterna, imagen: Imagen, opciones?: Opciones, posicion?: unknown) {
    const datos = imagen?.data
    const lado = imagen?.width
    const elegible = !posicion && opciones?.premultiply === false && datos instanceof Uint8Array && typeof lado === 'number' && lado === imagen.height
    if (!elegible) { this.__mundoBufer = null; return original.call(this, imagen, opciones, posicion) }
    const firma = firmaBorde(datos, lado)
    if (this.__mundoBufer === datos.buffer && this.__mundoFirma === firma && this.size?.[0] === lado && this.size?.[1] === lado) return
    original.call(this, imagen, opciones, posicion)
    this.__mundoBufer = datos.buffer; this.__mundoFirma = firma
  }
  proto[MARCA] = true
  proto[ORIGINAL] = original
  return true
}

/** Busca una textura de relieve ya creada (la primera tesela pintada) y envuelve su prototipo. Llamar en cada `render` hasta true. */
export function instalarTexturasQuietas(mapa: MapaML, fuente = 'dem'): boolean {
  try {
    const tm = (mapa as unknown as { style?: { tileManagers?: Record<string, { getIds(): string[]; getTileByID(id: string): { demTexture?: object } | undefined }> } }).style?.tileManagers?.[fuente]
    if (!tm || typeof tm.getIds !== 'function') return false
    for (const id of tm.getIds()) {
      const tex = tm.getTileByID(id)?.demTexture
      if (tex) return envolverTexturas(Object.getPrototypeOf(tex))
    }
  } catch { /* sin el detalle interno */ }
  return false
}
