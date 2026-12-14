/**
 * El relieve a trazos del atlas de papel (2 dic 2026, noche, docs/builds/2026-12-02-modelo-del-mundo/pieles). Como en los
 * atlas grabados del siglo XIX (Dufour, Stieler): cada ladera se dibuja con trazos cortos en la línea de máxima pendiente,
 * más gruesos y oscuros cuanto más empinada, y más cargados en la cara que no ve la luz del noroeste. Lo llano queda en blanco.
 *
 * No hay datos nuevos: cada tesela `hachura://z/x/y` se dibuja en el navegador a partir de la tesela del mismo modelo de
 * elevación que ya usa el relieve (terrarium, /api/mundo/dem). La rejilla de trazos es global (alineada al píxel del mundo y con
 * un temblor que depende solo de la posición), así que dos teselas vecinas continúan el mismo grabado.
 *
 * Puro hasta `cargarHachura`: `trazosDe` decide qué trazos van (probado en tests/mundo/pieles.test.ts sin lienzo).
 */

/** De dónde sale la elevación (la plantilla de teselas del manifiesto, ya absoluta) y hasta qué nivel existe. */
let dem: { plantilla: string; maxzoom: number } | null = null
export function fijarDemHachuras(plantilla: string, maxzoom: number) { dem = { plantilla, maxzoom } }

export const TINTA_HACHURA = [58, 40, 24] as const
/** Separación de la rejilla de trazos (px de una tesela de 256). */
export const PASO = 5
/**
 * Resolución de cada tesela dibujada: 1.5× (384 px) para que el trazo fino siga fino en pantallas Retina sin llenar la memoria
 * de imágenes (a 2×, el panel en Retina guardaba cientos de teselas de 1 MB y el navegador dejaba de poder crear más).
 */
const ESCALA = 1.5

/** Metros por píxel de una tesela de 256 px en el nivel `z` a la latitud `lat`. */
export const metrosPorPixel = (z: number, lat: number) => 40075016.686 * Math.cos(lat * Math.PI / 180) / (256 * 2 ** z)
/** La latitud del centro de una tesela (fila `y` en el nivel `z`). */
export const latDeFila = (y: number, z: number) => { const n = Math.PI - 2 * Math.PI * (y + 0.5) / 2 ** z; return 180 / Math.PI * Math.atan(Math.sinh(n)) }
/** Temblor determinista en [0,1) por posición global: el mismo punto da el mismo trazo en cualquier tesela. */
const temblor = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s) }

/**
 * Cuánto pesa una pendiente en la tinta (0..1). La pendiente que mide un modelo de elevación baja cuando su píxel crece
 * (de 1 km a 40 km, el Himalaya pasa de ~0.4 a ~0.07): se compensa con el tamaño del píxel (exponente medido a ojo de grabador,
 * 0.46), para que una cordillera pese lo mismo de lejos que de cerca y una llanura siga en blanco.
 */
export function tono(pendiente: number, mpp: number): number {
  const t = pendiente * Math.pow(Math.max(1, mpp) / 1000, 0.46) / 0.32
  return t <= 0 ? 0 : t >= 1 ? 1 : t
}

export interface Trazo { x0: number; y0: number; x1: number; y1: number; ancho: number; alfa: number }
/**
 * Los trazos de una tesela. `altura(u, v)` da metros en px de la tesela de salida (0..256, con borde). `origen` = píxel global
 * de la esquina de la tesela (x·256, y·256) para que la rejilla y el temblor sean del mundo, no de la tesela.
 */
export function trazosDe(altura: (u: number, v: number) => number, mpp: number, origen: { x: number; y: number }, paso = PASO): Trazo[] {
  const out: Trazo[] = []
  const i0 = (paso - (origen.x % paso)) % paso, j0 = (paso - (origen.y % paso)) % paso
  for (let v = j0; v < 256; v += paso) for (let u = i0; u < 256; u += paso) {
    const gu = origen.x + u, gv = origen.y + v
    const x = u + (temblor(gu, gv) - 0.5) * paso * 0.55, y = v + (temblor(gv, gu) - 0.5) * paso * 0.55
    const e = altura(x, y)
    if (!(e > 2)) continue // el mar y la orilla quedan limpios (las líneas de agua son del mar)
    const h = 1.5
    const dx = (altura(x + h, y) - altura(x - h, y)) / (2 * h), dy = (altura(x, y + h) - altura(x, y - h)) / (2 * h)
    const g = Math.hypot(dx, dy)
    const t = tono(g / mpp, mpp)
    if (t < 0.07) continue
    // Cuesta abajo (en pantalla, y crece hacia el sur). La luz viene del noroeste: una ladera que baja hacia el sureste no la ve.
    const ax = -dx / g, ay = -dy / g
    const sombra = 0.5 + 0.5 * (ax + ay) * Math.SQRT1_2
    const largo = paso * (0.55 + 0.45 * t)
    out.push({
      x0: x - ax * largo / 2, y0: y - ay * largo / 2, x1: x + ax * largo / 2, y1: y + ay * largo / 2,
      ancho: 0.32 + 1.15 * Math.pow(t, 0.85) * (0.55 + 0.9 * sombra),
      alfa: Math.min(0.92, 0.22 + 0.62 * t * (0.7 + 0.5 * sombra)),
    })
  }
  return out
}

/** La elevación terrarium de una imagen RGBA: m = R·256 + G + B/256 − 32768. */
function decodificar(px: Uint8ClampedArray, n: number): Float32Array {
  const e = new Float32Array(n)
  for (let i = 0; i < n; i++) e[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768
  return e
}

const lienzo = (w: number, h: number) => typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h })
/** Una tesela transparente (mar, sin datos, o algo falló): el grabado simplemente no tiene trazos ahí. */
async function vacio(): Promise<{ data: ImageBitmap }> {
  const c = lienzo(2, 2)
  c.getContext('2d')
  return { data: 'transferToImageBitmap' in c ? (c as OffscreenCanvas).transferToImageBitmap() : await createImageBitmap(c as HTMLCanvasElement) }
}

/**
 * El cargador del protocolo `hachura://` (maplibregl.addProtocol). Más allá del último nivel del modelo de elevación, se
 * dibuja sobre la tesela madre ampliada (el trazo sigue nítido; la forma del terreno es la de su nivel).
 */
export async function cargarHachura(params: { url: string }, abort: AbortController): Promise<{ data: ImageBitmap }> {
  try { return await dibujarHachura(params, abort) } catch (e) {
    if ((e as { name?: string })?.name === 'AbortError') throw e
    return vacio()
  }
}

async function dibujarHachura(params: { url: string }, abort: AbortController): Promise<{ data: ImageBitmap }> {
  const m = /^hachura:\/\/(\d+)\/(\d+)\/(\d+)/.exec(params.url)
  if (!m || !dem) return vacio()
  const z = Number(m[1]), x = Number(m[2]), y = Number(m[3])
  const zd = Math.min(z, dem.maxzoom), k = 2 ** (z - zd)
  const xd = Math.floor(x / k), yd = Math.floor(y / k)
  const ox = (x - xd * k) * 256 / k, oy = (y - yd * k) * 256 / k
  const url = dem.plantilla.replace('{z}', String(zd)).replace('{x}', String(xd)).replace('{y}', String(yd))
  let r: Response
  try { r = await fetch(url, { credentials: 'same-origin', signal: abort.signal }) } catch { return vacio() }
  if (!r.ok) return vacio()
  const img = await createImageBitmap(await r.blob())
  const c0 = lienzo(img.width, img.height)
  const x0 = c0.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!x0) return vacio()
  x0.drawImage(img, 0, 0)
  const W = img.width, H = img.height
  const elev = decodificar(x0.getImageData(0, 0, W, H).data, W * H)
  img.close?.()
  const f = W / 256
  /** Altura en px de la tesela de salida (bilineal sobre la tesela madre). */
  const altura = (u: number, v: number) => {
    const px = Math.max(0, Math.min(W - 1.001, (ox + u / k) * f)), py = Math.max(0, Math.min(H - 1.001, (oy + v / k) * f))
    const i = Math.floor(px), j = Math.floor(py), a = px - i, b = py - j
    const p = j * W + i
    return elev[p] * (1 - a) * (1 - b) + elev[p + 1] * a * (1 - b) + elev[p + W] * (1 - a) * b + elev[p + W + 1] * a * b
  }
  const trazos = trazosDe(altura, metrosPorPixel(z, latDeFila(y, z)), { x: x * 256, y: y * 256 })
  if (!trazos.length) return vacio()
  const S = Math.round(256 * ESCALA)
  const c = lienzo(S, S)
  const ctx = c.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!ctx) return vacio()
  ctx.scale(ESCALA, ESCALA)
  ctx.lineCap = 'round'
  const [r0, g0, b0] = TINTA_HACHURA
  // Por cubetas de opacidad: unas pocas rutas largas en lugar de miles de trazos sueltos.
  const cubetas = new Map<number, Trazo[]>()
  for (const t of trazos) { const kq = Math.round(t.alfa * 10) * 100 + Math.round(t.ancho * 4); const l = cubetas.get(kq); if (l) l.push(t); else cubetas.set(kq, [t]) }
  for (const [kq, lista] of cubetas) {
    ctx.strokeStyle = `rgba(${r0},${g0},${b0},${Math.floor(kq / 100) / 10})`
    ctx.lineWidth = (kq % 100) / 4
    ctx.beginPath()
    for (const t of lista) { ctx.moveTo(t.x0, t.y0); ctx.lineTo(t.x1, t.y1) }
    ctx.stroke()
  }
  const bmp = 'transferToImageBitmap' in c ? (c as OffscreenCanvas).transferToImageBitmap() : await createImageBitmap(c as HTMLCanvasElement)
  return { data: bmp }
}
