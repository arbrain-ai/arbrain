/**
 * Lugares del mundo a partir de los GeoJSON del manifiesto (2 dic 2026). Puro: geometría plana en grados, suficiente para
 * poner un nombre dentro de su país, saber cuánto ocupa y a qué zoom se ve entero. Lo usan el control (resolver «Corea del
 * Sur»), las etiquetas y la lectura de «qué está en pantalla». Probado en tests/mundo/globo-lugares.test.ts.
 */
import type { Lugar, TipoLugar } from './control'

type Props = Record<string, unknown>
/** Lo mínimo de un FeatureCollection que se lee aquí. */
export type Coleccion = { features: readonly { type?: string; properties: Props | null; geometry: GeoJSON.Geometry | null }[] }
type Anillo = number[][]

/** La clave de un país en su capa: ISO3 si es real (Natural Earth usa «-99» para los que no tienen), si no su nombre. */
export function clavePais(p: Props): string {
  const iso = typeof p.iso_a3 === 'string' ? p.iso_a3.trim().toUpperCase() : ''
  if (iso && iso !== '-99' && /^[A-Z]{3}$/.test(iso)) return iso
  return String(p.nombre_es ?? p.nombre_en ?? p.name ?? '').trim()
}

/** La misma clave como expresión de MapLibre (para iluminar y velar por `match`, sin ids de entidad). */
export const EXPR_CLAVE = ['let', 'iso', ['upcase', ['to-string', ['coalesce', ['get', 'iso_a3'], '']]],
  ['case', ['all', ['==', ['length', ['var', 'iso']], 3], ['!=', ['var', 'iso'], '-99']], ['var', 'iso'],
    ['to-string', ['coalesce', ['get', 'nombre_es'], ['get', 'nombre_en'], ['get', 'name'], '']]]] as const

const texto = (v: unknown) => typeof v === 'string' && v.trim() ? v.trim() : null
export const nombreEs = (p: Props) => texto(p.nombre_es) ?? texto(p.nombre_en) ?? texto(p.name) ?? texto(p.nombre) ?? ''

/** Área con signo de un anillo en grados² (fórmula del zapato). */
function areaAnillo(r: Anillo): number {
  let a = 0
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1])
  return a / 2
}
/** Área aproximada en km² de un anillo (corrige por la latitud media). */
const kmCuadrados = (r: Anillo) => { const lat = r.reduce((s, p) => s + p[1], 0) / Math.max(1, r.length); return Math.abs(areaAnillo(r)) * 111.32 * 111.32 * Math.cos(lat * Math.PI / 180) }

function dentro(x: number, y: number, r: Anillo): boolean {
  let d = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j]
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) d = !d
  }
  return d
}

/**
 * Un punto bueno para el nombre dentro del polígono: el centroide si cae dentro; si no (Chile, Croacia, Indonesia), el centro
 * del tramo interior más ancho en la latitud del centroide, y si tampoco, el de la latitud media del cuadro.
 */
export function puntoEtiqueta(poligono: Anillo[]): [number, number] {
  const ext = poligono[0]
  let cx = 0, cy = 0, a = 0
  for (let i = 0, j = ext.length - 1; i < ext.length; j = i++) {
    const f = ext[j][0] * ext[i][1] - ext[i][0] * ext[j][1]
    cx += (ext[j][0] + ext[i][0]) * f; cy += (ext[j][1] + ext[i][1]) * f; a += f
  }
  if (a !== 0) { cx /= 3 * a; cy /= 3 * a }
  else { cx = ext[0][0]; cy = ext[0][1] }
  const enPoligono = (x: number, y: number) => dentro(x, y, ext) && !poligono.slice(1).some(h => dentro(x, y, h))
  if (enPoligono(cx, cy)) return [cx, cy]
  const [, s, , n] = cajaDe(poligono)
  for (const y of [cy, (s + n) / 2, s + (n - s) * 0.35, s + (n - s) * 0.65]) {
    const cortes: number[] = []
    for (const r of poligono) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j]
      if ((yi > y) !== (yj > y)) cortes.push((xj - xi) * (y - yi) / (yj - yi) + xi)
    }
    cortes.sort((p, q) => p - q)
    let mejor: [number, number] | null = null, ancho = 0
    for (let k = 0; k + 1 < cortes.length; k += 2) if (cortes[k + 1] - cortes[k] > ancho) { ancho = cortes[k + 1] - cortes[k]; mejor = [(cortes[k] + cortes[k + 1]) / 2, y] }
    if (mejor) return mejor
  }
  return [cx, cy]
}

/** [oeste, sur, este, norte] de un polígono (sus anillos). */
export function cajaDe(poligono: Anillo[]): [number, number, number, number] {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity
  for (const r of poligono) for (const [x, y] of r) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y }
  return [w, s, e, n]
}

/** Los polígonos de una geometría (Polygon o MultiPolygon), como listas de anillos. */
export function poligonosDe(g: GeoJSON.Geometry | null | undefined): Anillo[][] {
  if (!g) return []
  if (g.type === 'Polygon') return [g.coordinates as Anillo[]]
  if (g.type === 'MultiPolygon') return g.coordinates as Anillo[][]
  return []
}

/**
 * El zoom al que un tramo de `grados` (el mayor de ancho y alto corregido) ocupa ~70 % de un lienzo de `anchoPx`.
 * Mosaico de 512 px: a zoom z el mundo mide 512·2^z px.
 */
export function zoomPara(grados: number, anchoPx = 520): number {
  const g = Math.max(0.05, grados)
  return Math.max(1, Math.min(7.5, Math.log2((anchoPx * 0.7 * 360) / (g * 512))))
}

/** «Taiwán (República de China)» → «Taiwán»; «Vietnam (Indochina francesa: …)» → «Vietnam». El nombre completo queda en `nombre`. */
export const nombreCorto = (n: string) => /^(.+?)\s*\(.*\)\s*$/.exec(n)?.[1] ?? n

export interface Pais {
  clave: string; nombre: string; nombreEn: string | null; iso3: string | null
  /** Historia larga: Estado reconstruido por Arbrain (su nombre pasa antes que los vecinos). */
  realce?: boolean
  /** Para rotular: sin el paréntesis aclaratorio. */
  corto: string
  /** Colonia, protectorado o territorio: se rotula en itálica (convención de atlas). */
  dependencia: boolean
  /** Punto del nombre (en el polígono mayor). */
  lon: number; lat: number
  /** Cuadro del polígono mayor y área total aproximada (km²). */
  caja: [number, number, number, number]; km2: number
  tipo: string | null; desde: string | null; hasta: string | null
  /** Zoom (mosaico de 512 px) desde el que su nombre cabe, si los datos lo traen (`min_etiqueta` de Natural Earth). */
  zoomEtiqueta: number | null
  /** Años históricos: cómo se llamaba ESE año (`nombre_epoca` del dato), si difiere del nombre de hoy. */
  epoca?: string | null
  /** Años históricos: `distinto_de_hoy` del dato (null si el dato no lo trae: relato.ts decide con su regla). */
  distintoDato?: boolean | null
  /** Años históricos: la misma entidad hoy (`nombre_hoy`) y la nota de la época (`nota_epoca`: guerra, corrección…). */
  nombreHoy?: string | null
  nota?: string | null
}

/** Un país por clave (si una clave trae varios rasgos, como en algunos años históricos, se queda el de mayor área). */
export function paisesDe(geo: Coleccion | null): Pais[] {
  if (!geo) return []
  const porClave = new Map<string, Pais>()
  for (const f of geo.features) {
    const p = f.properties ?? {}
    // Historia larga: la tierra sin Estado, las relaciones (trama) y las líneas de frontera no son países que nombrar.
    if (typeof p.clase === 'string' && p.clase !== 'entidad' && p.clase !== 'reconstruida') continue
    const clave = clavePais(p)
    const polis = poligonosDe(f.geometry)
    if (!clave || !polis.length) continue
    let mayor = polis[0], mayorKm = 0, total = 0
    for (const pol of polis) { const km = kmCuadrados(pol[0]); total += km; if (km > mayorKm) { mayorKm = km; mayor = pol } }
    const previo = porClave.get(clave)
    if (previo && previo.km2 >= total) continue
    // Natural Earth trae el punto del nombre puesto a mano (`etiqueta`); si no, se calcula dentro del polígono mayor.
    const [lon, lat] = Array.isArray(p.etiqueta) && p.etiqueta.length === 2 && p.etiqueta.every(v => typeof v === 'number' && Number.isFinite(v)) ? p.etiqueta as [number, number] : puntoEtiqueta(mayor)
    const minEt = Number(p.min_etiqueta)
    const iso = typeof p.iso_a3 === 'string' && /^[A-Z]{3}$/.test(p.iso_a3.trim().toUpperCase()) && p.iso_a3.trim() !== '-99' ? p.iso_a3.trim().toUpperCase() : null
    const epoca = texto(p.nombre_epoca)
    porClave.set(clave, {
      clave, nombre: nombreEs(p) || clave, corto: nombreCorto(epoca ?? (nombreEs(p) || clave)), epoca,
      distintoDato: typeof p.distinto_de_hoy === 'boolean' ? p.distinto_de_hoy : null, nombreHoy: texto(p.nombre_hoy), nota: texto(p.nota_epoca), dependencia: p.tipo === 'dependencia', nombreEn: texto(p.nombre_en) ?? texto(p.name), iso3: iso, lon, lat, caja: cajaDe(mayor), km2: total,
      tipo: texto(p.tipo), desde: p.desde == null ? null : String(p.desde), hasta: p.hasta == null ? null : String(p.hasta),
      // Historia larga: un Estado o confederación reconstruido por Arbrain se rotula antes (es lo que su región viene a enseñar;
      // sus provincias tributarias, no: si no, tapaban al núcleo).
      realce: p.clase === 'reconstruida' && (p.forma === 'estado' || p.forma === 'confederacion'),
      // Natural Earth cuenta el zoom en mosaicos de 256 px; MapLibre en 512: un nivel menos.
      zoomEtiqueta: Number.isFinite(minEt) && p.min_etiqueta != null ? Math.max(0, minEt - 1) : null,
    })
  }
  return [...porClave.values()]
}

export interface Ciudad { nombre: string; nombreEn: string | null; lon: number; lat: number; poblacion: number; rango: number; capital: boolean; zoomMin: number | null }
export function ciudadesDe(geo: Coleccion | null): Ciudad[] {
  if (!geo) return []
  const out: Ciudad[] = []
  for (const f of geo.features) {
    if (f.geometry?.type !== 'Point') continue
    const p = f.properties ?? {}
    const nombre = nombreEs(p)
    if (!nombre) continue
    const [lon, lat] = f.geometry.coordinates
    const poblacion = Number(p.poblacion ?? p.pop_max ?? 0) || 0
    const rango = Number(p.rango ?? p.scalerank ?? 9)
    const minZ = Number(p.min_zoom)
    out.push({ nombre, nombreEn: texto(p.nombre_en) ?? texto(p.name), lon, lat, poblacion, rango: Number.isFinite(rango) ? rango : 9,
      capital: p.capital === 'pais' || (p.capital == null && rango <= 1), zoomMin: p.min_zoom != null && Number.isFinite(minZ) ? Math.max(0, minZ - 1) : null })
  }
  return out.sort((a, b) => Number(b.capital) - Number(a.capital) || a.rango - b.rango || b.poblacion - a.poblacion)
}

export type TipoFisico = 'oceano' | 'mar' | 'golfo' | 'cordillera' | 'pico' | 'desierto' | 'meseta' | 'llanura' | 'isla' | 'continente' | 'otro'
export interface Fisico { nombre: string; nombreEn: string | null; tipo: TipoFisico; lon: number; lat: number; caja: [number, number, number, number] | null; rango: number; agua: boolean; zoomMin: number | null }

/** Natural Earth y los nombres en español traen el tipo de muchas formas; aquí se reduce a lo que cambia cómo se pinta. */
export function tipoFisico(t: unknown): TipoFisico {
  const s = String(t ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()
  if (/ocean/.test(s)) return 'oceano'
  if (/continent/.test(s)) return 'continente'
  if (/^pico|peak|volcan|cumbre/.test(s)) return 'pico'
  if (/isla|island|archipiel|peninsul|istmo|isthmus|cabo|cape/.test(s)) return 'isla'
  if (/golf|bahia|bay|gulf|estrecho|strait|canal|channel|sound|fiord|fjord/.test(s)) return 'golfo'
  if (/mar\b|sea|lago|lake/.test(s)) return 'mar'
  if (/cordill|sierra|range|mountain|montan|monte|mts|peak|pico/.test(s)) return 'cordillera'
  if (/desier|desert/.test(s)) return 'desierto'
  if (/meseta|plateau|altiplano/.test(s)) return 'meseta'
  if (/llanura|plain|basin|cuenca|valle|valley|delta/.test(s)) return 'llanura'
  return 'otro'
}

export function fisicosDe(geo: Coleccion | null): Fisico[] {
  if (!geo) return []
  const out: Fisico[] = []
  for (const f of geo.features) {
    const p = f.properties ?? {}
    const nombre = nombreEs(p)
    if (!nombre || !f.geometry) continue
    const tipo = tipoFisico(p.tipo ?? p.featurecla)
    const rango = Number(p.rango ?? p.scalerank ?? p.min_label ?? 5)
    let lon: number, lat: number, caja: Fisico['caja'] = null
    if (f.geometry.type === 'Point') [lon, lat] = f.geometry.coordinates
    else {
      const polis = poligonosDe(f.geometry)
      if (!polis.length) continue
      let mayor = polis[0], km = 0
      for (const pol of polis) { const k = kmCuadrados(pol[0]); if (k > km) { km = k; mayor = pol } }
      ;[lon, lat] = puntoEtiqueta(mayor); caja = cajaDe(mayor)
    }
    const minZ = Number(p.min_zoom)
    const agua = p.marino === true || tipo === 'oceano' || tipo === 'mar' || tipo === 'golfo'
    out.push({ nombre, nombreEn: texto(p.nombre_en) ?? texto(p.name), tipo, lon, lat, caja, rango: Number.isFinite(rango) ? rango : 5, agua,
      zoomMin: p.min_zoom != null && Number.isFinite(minZ) ? Math.max(0, minZ - 1) : null })
  }
  return out.sort((a, b) => a.rango - b.rango)
}

const ZOOM_FISICO: Record<TipoFisico, number> = { oceano: 1.6, mar: 3.6, golfo: 4.4, cordillera: 4, pico: 6.5, desierto: 3.8, meseta: 4.2, llanura: 4.2, isla: 5, continente: 1.4, otro: 4.5 }

/** Todo lo nombrable, para el control: países (del año a la vista), ciudades y rasgos físicos. */
export function lugaresDe(paises: Pais[], ciudades: Ciudad[], fisicos: Fisico[], anchoPx = 520): Lugar[] {
  const out: Lugar[] = []
  for (const p of paises) {
    const [w, s, e, n] = p.caja
    const grados = Math.max(e - w, (n - s) * 1.25)
    const nombres = [p.nombre, p.corto !== p.nombre ? p.corto : null, p.epoca ?? null, p.nombreEn, p.nombreEn ? nombreCorto(p.nombreEn) : null, p.iso3].filter((x): x is string => !!x)
    out.push({ tipo: 'pais' as TipoLugar, clave: p.clave, nombre: p.nombre, nombres: [...new Set(nombres)], lon: p.lon, lat: p.lat, zoom: zoomPara(grados, anchoPx) })
  }
  for (const c of ciudades) out.push({ tipo: 'ciudad', clave: c.nombre, nombre: c.nombre, nombres: [c.nombre, c.nombreEn].filter((x): x is string => !!x), lon: c.lon, lat: c.lat, zoom: c.rango <= 1 ? 5.2 : 6, rango: c.rango, poblacion: c.poblacion })
  for (const f of fisicos) {
    const zoom = f.caja ? zoomPara(Math.max(f.caja[2] - f.caja[0], (f.caja[3] - f.caja[1]) * 1.25), anchoPx) : ZOOM_FISICO[f.tipo]
    out.push({ tipo: 'fisico', clave: f.nombre, nombre: f.nombre, nombres: [f.nombre, f.nombreEn].filter((x): x is string => !!x), lon: f.lon, lat: f.lat, zoom, rango: f.rango })
  }
  return out
}
