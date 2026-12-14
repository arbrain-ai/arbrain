/**
 * El mar no se hunde (ronda 3, 2 dic 2026, obra docs/builds/2026-12-02-modelo-del-mundo). El modelo de elevación trae tierra
 * Y fondo marino en un solo DEM; con la exageración que hace falta para que el Himalaya se levante (×15 a zoom 4), el fondo
 * del mar se hundía igual de exagerado y las costas se volvían acantilados sobre un pozo. Un globo de relieve de museo hace lo
 * contrario: la tierra sube y el agua es una superficie (su profundidad ya la dicen el color y el sombreado).
 *
 * Solo toca la fuente del TERRENO 3D (`dem-terreno`); la del color y el sombreado (`dem`) sigue con su batimetría. Codificación
 * terrarium: alto = R·256 + G + B/256 − 32768, así que bajo el nivel del mar ⇔ R < 128, y 0 m es R=128, G=0, B=0.
 * Depende de un detalle interno de MapLibre 5.24 (`tile.dem.data`, un Uint32Array RGBA con un píxel de borde); si no lo
 * encuentra, no hace nada y el mar se hunde como antes.
 */
import type { Map as MapaML } from 'maplibre-gl'

/** 0 m en terrarium como Uint32 RGBA (little-endian): A=255, B=0, G=0, R=128. */
export const CERO_TERRARIUM = 0xff000080

/** Deja en 0 m todo píxel bajo el nivel del mar. true si cambió alguno. Puro. */
export function aplanarMar(datos: Uint32Array, desde = 0, hasta = datos.length): boolean {
  let cambio = false
  for (let i = desde; i < hasta; i++) if ((datos[i] & 0xff) < 128) { datos[i] = CERO_TERRARIUM; cambio = true }
  return cambio
}

/** Solo el marco de un píxel de una tesela de `lado`×`lado` (lo que MapLibre rellena con la vecina al llegar). */
export function aplanarBorde(datos: Uint32Array, lado: number): boolean {
  let cambio = aplanarMar(datos, 0, lado) || false
  cambio = aplanarMar(datos, (lado - 1) * lado, lado * lado) || cambio
  for (let y = 1; y < lado - 1; y++) {
    cambio = aplanarMar(datos, y * lado, y * lado + 1) || cambio
    cambio = aplanarMar(datos, y * lado + lado - 1, y * lado + lado) || cambio
  }
  return cambio
}

interface DemInterno { data?: Uint32Array; stride?: number; redFactor?: number; baseShift?: number; min?: number; max?: number }
interface TeselaInterna { dem?: DemInterno; needsTerrainPrepare?: boolean }
type Gestor = { getIds(): string[]; getTileByID(id: string): TeselaInterna | undefined }

/**
 * Cada tesela del terreno que llega se aplana una vez; las ya vistas solo en su marco (el relleno con la vecina trae el
 * fondo marino de ella). Devuelve la función que lo quita.
 */
export function instalarMarPlano(mapa: MapaML, fuente = 'dem-terreno'): () => void {
  const vistas = new WeakSet<object>()
  const alLlegar = (e: { sourceId?: string; tile?: unknown }) => {
    if (e.sourceId !== fuente || !e.tile) return
    try {
      const tm = (mapa as unknown as { style?: { tileManagers?: Record<string, Gestor> } }).style?.tileManagers?.[fuente]
      if (!tm || typeof tm.getIds !== 'function') return
      for (const id of tm.getIds()) {
        const t = tm.getTileByID(id), dem = t?.dem
        // Solo terrarium (factor rojo 256 y desplazamiento 32768).
        if (!t || !dem?.data || !dem.stride || dem.redFactor !== 256 || dem.baseShift !== 32768) continue
        const nueva = !vistas.has(dem)
        const cambio = nueva ? aplanarMar(dem.data) : aplanarBorde(dem.data, dem.stride)
        if (nueva) { vistas.add(dem); if (typeof dem.min === 'number') dem.min = Math.max(0, dem.min); if (typeof dem.max === 'number') dem.max = Math.max(0, dem.max) }
        if (cambio) t.needsTerrainPrepare = true
      }
    } catch { /* sin el detalle interno: el mar se hunde como antes */ }
  }
  mapa.on('sourcedata', alLlegar)
  return () => { mapa.off('sourcedata', alLlegar) }
}
