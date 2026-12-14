/**
 * Los datos del planeta en el cliente (2 dic 2026, CONTRATO §1). La única puerta es `manifiesto.json`, servido por
 * GET /api/mundo/<ruta> desde el disco del Studio. Los datos llegan por capas (vectores, luego relieve, luego historia):
 * el globo vuelve a leer el manifiesto mientras falte algo y agrega lo que aparezca. Nada de esto escribe.
 */

export interface FuenteMundo { nombre: string; url: string; licencia: string; atribucion: string }
export interface CapaVector { url: string; fuente: string }
export type NombreVector = 'tierra' | 'costas' | 'rios' | 'lagos' | 'fronteras' | 'paises' | 'ciudades' | 'fisico'
export interface Manifiesto {
  version: string
  generado?: string
  fuentes: Record<string, FuenteMundo>
  relieve?: { teselas: string; codificacion: 'terrarium' | 'mapbox'; tamano: 256 | 512; minzoom: number; maxzoom: number; fuente: string }
  /** Piel satélite (2 dic 2026, noche): la foto de la Tierra en teselas raster (descargar.mjs › satelite). */
  satelite?: { teselas: string; tamano: 256 | 512; minzoom: number; maxzoom: number; fuente: string }
  vectores?: Partial<Record<NombreVector, CapaVector>>
  glifos?: string
  historia?: { rango: [number, number]; url: string; propiedades?: string; fuente: string; indice?: string }
}

export const URL_MANIFIESTO = '/api/mundo/manifiesto.json'

/** El manifiesto tal como lo dejó el nodo de datos, o null si todavía no existe (o no se pudo leer). Nunca lanza. */
export async function leerManifiesto(senal?: AbortSignal): Promise<{ manifiesto: Manifiesto | null; error: string | null }> {
  try {
    const r = await fetch(URL_MANIFIESTO, { cache: 'no-cache', credentials: 'same-origin', signal: senal })
    if (r.status === 404) return { manifiesto: null, error: null }
    if (!r.ok) return { manifiesto: null, error: `El servidor respondió ${r.status}` }
    return { manifiesto: normalizarManifiesto(await r.json()), error: null }
  } catch (e) {
    if ((e as { name?: string })?.name === 'AbortError') return { manifiesto: null, error: null }
    return { manifiesto: null, error: e instanceof Error ? e.message : String(e) }
  }
}

const esTexto = (v: unknown): v is string => typeof v === 'string' && v.length > 0
const esAnio = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 3000

/** Lo que llegó, filtrado a la forma del contrato: una capa a medias se ignora en lugar de tumbar el globo. */
export function normalizarManifiesto(crudo: unknown): Manifiesto | null {
  if (!crudo || typeof crudo !== 'object') return null
  const o = crudo as Record<string, unknown>
  const fuentes: Record<string, FuenteMundo> = {}
  if (o.fuentes && typeof o.fuentes === 'object') for (const [id, f] of Object.entries(o.fuentes as Record<string, Record<string, unknown>>)) {
    if (f && typeof f === 'object') fuentes[id] = { nombre: String(f.nombre ?? id), url: String(f.url ?? ''), licencia: String(f.licencia ?? ''), atribucion: String(f.atribucion ?? f.nombre ?? id) }
  }
  const m: Manifiesto = { version: String(o.version ?? 'v1'), generado: esTexto(o.generado) ? o.generado : undefined, fuentes }
  const r = o.relieve as Record<string, unknown> | undefined
  if (r && esTexto(r.teselas)) m.relieve = {
    teselas: r.teselas, codificacion: r.codificacion === 'mapbox' ? 'mapbox' : 'terrarium', tamano: r.tamano === 512 ? 512 : 256,
    minzoom: typeof r.minzoom === 'number' ? r.minzoom : 0, maxzoom: typeof r.maxzoom === 'number' ? r.maxzoom : 6, fuente: String(r.fuente ?? ''),
  }
  const sat = o.satelite as Record<string, unknown> | undefined
  if (sat && esTexto(sat.teselas)) m.satelite = {
    teselas: sat.teselas, tamano: sat.tamano === 512 ? 512 : 256,
    minzoom: typeof sat.minzoom === 'number' ? sat.minzoom : 0, maxzoom: typeof sat.maxzoom === 'number' ? sat.maxzoom : 6, fuente: String(sat.fuente ?? ''),
  }
  const v = o.vectores as Record<string, Record<string, unknown>> | undefined
  if (v && typeof v === 'object') {
    m.vectores = {}
    for (const [k, c] of Object.entries(v)) if (c && esTexto(c.url)) m.vectores[k as NombreVector] = { url: c.url, fuente: String(c.fuente ?? '') }
  }
  if (esTexto(o.glifos)) m.glifos = o.glifos
  const h = o.historia as Record<string, unknown> | undefined
  if (h && esTexto(h.url) && Array.isArray(h.rango) && esAnio(h.rango[0]) && esAnio(h.rango[1]) && h.rango[0] <= h.rango[1])
    m.historia = { rango: [h.rango[0], h.rango[1]], url: h.url, propiedades: esTexto(h.propiedades) ? h.propiedades : undefined, fuente: String(h.fuente ?? ''), indice: esTexto(h.indice) ? h.indice : undefined }
  return m
}

/** URL absoluta (el worker del mapa resuelve contra su propio origen `blob:`, no contra la página). */
/** Sin pasar por `new URL`: codificaría las llaves de la plantilla de teselas (`{z}` → `%7Bz%7D`) y MapLibre ya no las llenaría. */
export function absoluta(url: string, origen = typeof location !== 'undefined' ? location.origin : 'http://localhost'): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return url
  const base = origen.replace(/\/+$/, '')
  return url.startsWith('/') ? base + url : `${base}/${url}`
}

export const urlHistoria = (m: Manifiesto, anio: number) => m.historia ? m.historia.url.replace('{anio}', String(anio)) : null

/** Qué falta del manifiesto, en palabras (para el aviso de «llegando…»). */
export function faltantes(m: Manifiesto | null): string[] {
  if (!m) return ['todo']
  const f: string[] = []
  if (!m.vectores?.paises) f.push('países')
  if (!m.vectores?.costas && !m.vectores?.tierra) f.push('costas')
  if (!m.relieve) f.push('relieve')
  if (!m.vectores?.rios) f.push('ríos')
  if (!m.vectores?.ciudades) f.push('ciudades')
  if (!m.historia) f.push('historia')
  return f
}

/** Las atribuciones visibles, sin repetir, en el orden: la foto (piel satélite), relieve, mapa de hoy, historia. */
export function atribuciones(m: Manifiesto | null, conHistoria: boolean, piel: 'noche' | 'satelite' | 'papel' = 'noche'): { id: string; texto: string; corto: string; url: string; licencia: string }[] {
  if (!m) return []
  const ids = [piel === 'satelite' ? m.satelite?.fuente : undefined, m.relieve?.fuente, m.vectores?.paises?.fuente, m.vectores?.costas?.fuente, m.vectores?.rios?.fuente, m.vectores?.ciudades?.fuente, conHistoria ? m.historia?.fuente : undefined]
  const vistos = new Set<string>(), out: { id: string; texto: string; corto: string; url: string; licencia: string }[] = []
  for (const id of ids) {
    if (!id || vistos.has(id) || !m.fuentes[id]) continue
    vistos.add(id); const f = m.fuentes[id]
    // `corto`: el nombre sin su paréntesis («Natural Earth 1:10m», «CShapes 2.0»), para la línea siempre visible.
    out.push({ id, texto: f.atribucion || f.nombre, corto: (f.nombre || f.atribucion).split(' (')[0].split(',')[0].trim(), url: f.url, licencia: f.licencia })
  }
  return out
}

// ── Lectura de GeoJSON en el hilo principal (para nombrar, rotular y responder «qué ve Daniel») ──

export type Geo = GeoJSON.FeatureCollection<GeoJSON.Geometry | null, Record<string, unknown>>
const cache = new Map<string, Promise<Geo | null>>()

/** Un JSON cualquiera del manifiesto (el índice de la historia), una vez por URL. null si no existe o no se pudo leer. */
const jsons = new Map<string, Promise<unknown>>()
export function leerJson<T>(url: string): Promise<T | null> {
  let p = jsons.get(url)
  if (!p) {
    p = fetch(url, { credentials: 'same-origin' }).then(r => r.ok ? r.json() : null).catch(() => null)
    p.then(v => { if (v == null) jsons.delete(url) })
    jsons.set(url, p)
  }
  return p as Promise<T | null>
}

/** El GeoJSON de una URL del manifiesto, una sola vez por URL. null si no existe todavía. */
export function leerGeo(url: string): Promise<Geo | null> {
  let p = cache.get(url)
  if (!p) {
    p = fetch(url, { credentials: 'same-origin' }).then(async r => {
      if (!r.ok) { cache.delete(url); return null }
      const j = await r.json() as Geo
      return j && Array.isArray(j.features) ? j : null
    }).catch(() => { cache.delete(url); return null })
    cache.set(url, p)
    // Un año pesa ~1 MB: la historia se recorre (y se reproduce) sin que la memoria crezca sin tope.
    const anios = [...cache.keys()].filter(k => k.includes('/historia/'))
    if (anios.length > 8) cache.delete(anios[0])
  }
  return p
}
