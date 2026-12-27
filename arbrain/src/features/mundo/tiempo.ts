/**
 * El tiempo largo del planeta (17 dic 2026, frente A del mundo de 3000 años: docs/builds/2026-12-02-modelo-del-mundo/historia-larga).
 * La regla va de 1000 a. C. a hoy en una escala POR TRAMOS (lo reciente tiene más espacio), con accesos por era, imán a los
 * años donde cambia el dato y el play de cambio en cambio. Puro: Globo.tsx lo pinta; tests/mundo/globo-tiempo.test.ts lo prueba.
 *
 * Años astronómicos, como Cliopatria: 0 = 1 a. C., −1 = 2 a. C., −1000 = 1001 a. C. Para personas, `textoAnio`.
 * Dos fuentes: antes de la costura (1886) la historia larga (un archivo por tramo, `indice.tramos`); desde 1886, CShapes año
 * por año (`historia.rango`). La costura se ve en la regla: ahí cambia la fuente.
 */
import { tr, trMarca } from '@/shared/i18n'
import { fraseCambios, nombresQueCambiaron, relevancia, type CambiosAnio, type RelatoAnio, type ALaVista } from './relato'

export interface TramoLargo {
  desde: number; hasta: number; archivo: string; regimen?: 'difuso' | 'nitido'
  entidades?: number; relaciones?: number; reconstruidas?: number; cobertura?: number; bytes?: number
  /** Entidades con trama (sujetas a otra) y uniones o alianzas con contorno punteado en este tramo. */
  sujetas?: number; uniones?: number
  cambios_desde_el_anterior?: CambiosAnio
  resumen?: { titular?: string; frases?: string[]; destacados?: string[] }
}
export interface IndiceLargo {
  rango: [number, number]; costura?: number; westfalia?: number; tramos: TramoLargo[]
  reconstruccion?: { regiones?: { region: string; entidades?: { id: string; nombre_es?: string; desde: number; hasta: number }[] }[]; errores?: unknown[] }
}

/** Antes de la Paz de Westfalia las fronteras se dibujan difusas; desde 1886, CShapes (firme). */
export const WESTFALIA = 1648
export const COSTURA = 1886

/** «1000 a. C.», «1 a. C.», «117 d. C.», «1550». */
export function textoAnio(a: number): string {
  if (!Number.isFinite(a)) return String(a)
  const n = Math.round(a)
  if (n <= 0) return tr('{n} a. C.', { n: 1 - n })
  return n < 1000 ? tr('{n} d. C.', { n }) : String(n)
}

/** Un intervalo para personas: «117–126 d. C.», «3–1 a. C.», «10 a. C.–5 d. C.», «1547–1551». */
export function textoTramo(desde: number, hasta: number): string {
  if (desde === hasta) return textoAnio(desde)
  if (desde <= 0 && hasta <= 0) return tr('{a}–{b} a. C.', { a: 1 - desde, b: 1 - hasta })
  if (desde > 0 && hasta < 1000) return tr('{a}–{b} d. C.', { a: desde, b: hasta })
  return `${textoAnio(desde)}–${textoAnio(hasta)}`
}

/** El régimen visual de un año. */
export const regimenDe = (anio: number): 'difuso' | 'nitido' | 'firme' => anio < WESTFALIA ? 'difuso' : anio < COSTURA ? 'nitido' : 'firme'

// ── Eras ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface Era { id: 'antiguedad' | 'media' | 'moderna' | 'contemporanea'; nombre: string; corto: string; desde: number; hasta: number | null; dicho: string }
/** Las cuatro edades de la historiografía en español; cada acceso salta a un año que la representa. */
export const ERAS: readonly Era[] = [
  { id: 'antiguedad', nombre: trMarca('Antigüedad'), corto: trMarca('Antigua'), desde: -1000, hasta: 475, dicho: trMarca('Hasta la caída de Roma en Occidente (476)') },
  { id: 'media', nombre: trMarca('Edad Media'), corto: trMarca('Media'), desde: 476, hasta: 1491, dicho: trMarca('De 476 a 1492') },
  { id: 'moderna', nombre: trMarca('Edad Moderna'), corto: trMarca('Moderna'), desde: 1492, hasta: 1788, dicho: trMarca('De 1492 a la Revolución francesa (1789)') },
  { id: 'contemporanea', nombre: trMarca('Edad Contemporánea'), corto: trMarca('Contemp.'), desde: 1789, hasta: null, dicho: trMarca('De 1789 a hoy') },
]
/** La era de un año (null = hoy, contemporánea). */
export const eraDe = (anio: number | null): Era => anio == null ? ERAS[3] : ERAS.find(e => anio >= e.desde && (e.hasta == null || anio <= e.hasta)) ?? ERAS[0]

// ── La escala por tramos ─────────────────────────────────────────────────────────────────────────────────────────────

/** Cortes y su peso en la regla: −1000 a 0 el 15 %, 0–1000 el 20 %, 1000–1500 el 15 %, 1500–1886 el 20 %, 1886–hoy el 30 %. */
const CORTES: readonly [number, number][] = [[-1000, 15], [0, 20], [1000, 15], [1500, 20], [COSTURA, 30]]

export interface Escala {
  desde: number; hoy: number
  /** 0..1 a lo largo de la regla. `hoy` = 1. */
  pos(anio: number): number
  /** El año (entero) en esa posición 0..1. */
  anio(p: number): number
  /** Los segmentos [desde, hasta, p0, p1] (para pintar el régimen en la regla). */
  segmentos: [number, number, number, number][]
}

/**
 * La escala de la regla entre `desde` y `hoy` (el valor «Hoy» es hoy = último año + 1). Con todo el rango, por tramos;
 * si solo hay CShapes (1886–2019), lineal como antes.
 */
export function escalaTiempo(desde: number, hoy: number): Escala {
  const puntos: [number, number][] = []
  for (let i = 0; i < CORTES.length; i++) {
    const a = Math.max(desde, CORTES[i][0]), b = Math.min(hoy, i + 1 < CORTES.length ? CORTES[i + 1][0] : hoy)
    if (b > a) puntos.push([a, CORTES[i][1] * (b - a) / ((i + 1 < CORTES.length ? CORTES[i + 1][0] : hoy) - CORTES[i][0] || 1)])
  }
  if (!puntos.length) puntos.push([desde, 1])
  const total = puntos.reduce((s, [, w]) => s + w, 0)
  const segmentos: [number, number, number, number][] = []
  let acc = 0
  for (let i = 0; i < puntos.length; i++) {
    const a = puntos[i][0], b = i + 1 < puntos.length ? puntos[i + 1][0] : hoy
    const p0 = acc / total, p1 = (acc + puntos[i][1]) / total
    segmentos.push([a, b, p0, p1]); acc += puntos[i][1]
  }
  const pos = (anio: number) => {
    if (anio <= desde) return 0
    if (anio >= hoy) return 1
    const s = segmentos.find(([a, b]) => anio >= a && anio <= b) ?? segmentos[segmentos.length - 1]
    return s[2] + (s[3] - s[2]) * (anio - s[0]) / ((s[1] - s[0]) || 1)
  }
  const anio = (p: number) => {
    if (p <= 0) return desde
    if (p >= 1) return hoy
    const s = segmentos.find(([, , p0, p1]) => p >= p0 && p <= p1) ?? segmentos[segmentos.length - 1]
    return Math.round(s[0] + (s[1] - s[0]) * (p - s[2]) / ((s[3] - s[2]) || 1))
  }
  return { desde, hoy, pos, anio, segmentos }
}

export interface Marca { anio: number; texto: string; tipo?: 'costura' | 'westfalia' | 'hoy' }
/**
 * Las marcas de la regla que caben: en la sección más; en el panel (520 px) solo las que no se pisan. `minSep` en fracción
 * de la regla (≈ 46 px de 520). Las especiales (costura, hoy) mandan.
 */
export function marcasDe(e: Escala, compacto: boolean): Marca[] {
  const todas: Marca[] = e.desde < 0
    ? [
        { anio: -999, texto: textoAnio(-999) }, { anio: -499, texto: textoAnio(-499) }, { anio: 1, texto: textoAnio(1) },
        { anio: 500, texto: textoAnio(500) }, { anio: 1000, texto: '1000' }, { anio: 1250, texto: '1250' }, { anio: 1500, texto: '1500' },
        { anio: WESTFALIA, texto: '1648', tipo: 'westfalia' }, { anio: 1750, texto: '1750' }, { anio: COSTURA, texto: '1886', tipo: 'costura' },
        { anio: 1914, texto: '1914' }, { anio: 1950, texto: '1950' }, { anio: 1990, texto: '1990' },
      ]
    : Array.from({ length: Math.floor((e.hoy - 1 - Math.ceil(e.desde / 10) * 10) / (compacto ? 25 : 10)) + 1 }, (_, i) => Math.ceil(e.desde / (compacto ? 25 : 10)) * (compacto ? 25 : 10) + i * (compacto ? 25 : 10))
      .filter(a => a >= e.desde && a < e.hoy).map(a => ({ anio: a, texto: String(a) }))
  const enRango = todas.filter(m => m.anio >= e.desde && m.anio < e.hoy)
  // Las etiquetas «1000 a. C.» son más anchas que «1950»: con años antes de Cristo, más aire entre marcas.
  const minSep = e.desde < 0 ? (compacto ? 0.14 : 0.085) : compacto ? 0.105 : 0.06
  const prioridad = (m: Marca) => (m.tipo === 'costura' ? 0 : m.tipo === 'westfalia' ? 2 : [-999, 1, 1000, 1500].includes(m.anio) ? 1 : 3)
  const elegidas: Marca[] = []
  const finDerecho = 1 - minSep * 0.8 // el «Hoy» ocupa el extremo
  for (const m of [...enRango].sort((a, b) => prioridad(a) - prioridad(b))) {
    const p = e.pos(m.anio)
    if (p > finDerecho) continue
    // En el panel, «1 d. C.» chocaría con «1000 a. C.» (la etiqueta del borde es ancha): la regla dice 1000 a. C., 1000, 1500…
    if (compacto && (m.tipo === 'westfalia' || m.anio === 1)) continue
    if (elegidas.every(x => Math.abs(e.pos(x.anio) - p) >= minSep)) elegidas.push(m)
  }
  return elegidas.sort((a, b) => a.anio - b.anio)
}

// ── Tramos: dónde cambia el dato ─────────────────────────────────────────────────────────────────────────────────────

/** El tramo de la historia larga que contiene `anio` (búsqueda binaria). */
export function tramoLargoDe(indice: IndiceLargo | null, anio: number): TramoLargo | null {
  const ts = indice?.tramos
  if (!ts?.length) return null
  let lo = 0, hi = ts.length - 1
  while (lo <= hi) {
    const m = (lo + hi) >> 1
    if (anio < ts[m].desde) hi = m - 1
    else if (anio > ts[m].hasta) lo = m + 1
    else return ts[m]
  }
  return null
}

export interface Rangos { largo: IndiceLargo | null; corto: readonly [number, number] | null }

/** El primer año que el globo puede pintar y el último con fronteras históricas (después, hoy). */
export function rangoTotal(r: Rangos): [number, number] | null {
  const d = r.largo?.tramos?.length ? r.largo.tramos[0].desde : r.corto?.[0]
  const h = r.corto?.[1] ?? (r.largo?.tramos?.length ? r.largo.tramos[r.largo.tramos.length - 1].hasta : undefined)
  return d != null && h != null ? [d, h] : null
}

/** ¿Ese año lo pinta la historia larga? (antes de la costura y con su índice). */
export const esLargo = (anio: number | null, r: Rangos): anio is number =>
  anio != null && !!r.largo?.tramos?.length && anio < (r.corto?.[0] ?? COSTURA) && anio >= r.largo.tramos[0].desde

/**
 * El siguiente paso del play o de la flecha →: en la historia larga, el inicio del tramo siguiente (de cambio en cambio, nunca
 * se inventan años intermedios); desde la costura, año por año; después del último año, null (= hoy).
 */
export function siguienteCambio(anio: number | null, r: Rangos): number | null {
  const total = rangoTotal(r)
  if (!total) return null
  if (anio == null) return null
  if (esLargo(anio, r)) {
    const t = tramoLargoDe(r.largo, anio)
    const i = t ? r.largo!.tramos.indexOf(t) : -1
    if (i >= 0 && i + 1 < r.largo!.tramos.length) return r.largo!.tramos[i + 1].desde
    return r.corto?.[0] ?? null
  }
  return anio + 1 > total[1] ? null : anio + 1
}

/** El paso anterior (flecha ←): el inicio del tramo actual si no estás en él; si no, el del anterior. Desde la costura, −1. */
export function anteriorCambio(anio: number | null, r: Rangos): number | null {
  const total = rangoTotal(r)
  if (!total) return null
  const a = anio ?? total[1] + 1
  if (a - 1 >= (r.corto?.[0] ?? Infinity) && !esLargo(a - 1, r)) return Math.max(total[0], a - 1)
  if (r.largo?.tramos?.length) {
    const t = tramoLargoDe(r.largo, Math.min(a, (r.corto?.[0] ?? COSTURA) - 1))
    if (!t) return total[0]
    // Desde la costura (o dentro de un tramo, sin estar en su inicio): al inicio del tramo que contiene el año anterior.
    if (a > t.desde) return t.desde
    const i = r.largo.tramos.indexOf(t)
    return i > 0 ? r.largo.tramos[i - 1].desde : t.desde
  }
  return Math.max(total[0], a - 1)
}

/**
 * El imán de la regla: un año arrastrado cerca (en posición) del inicio de un tramo cae en ese inicio. `tolerancia` en
 * fracción de la regla (≈ 5 px de 520).
 */
export function imanar(anio: number, r: Rangos, e: Escala, tolerancia = 0.01): number {
  if (!esLargo(anio, r)) return anio
  const p = e.pos(anio)
  let mejor = anio, dist = Infinity
  for (const t of r.largo!.tramos) {
    const d = Math.abs(e.pos(t.desde) - p)
    if (d < dist) { dist = d; mejor = t.desde }
    if (e.pos(t.desde) - p > tolerancia) break
  }
  return dist <= tolerancia ? mejor : anio
}

/** El relato de un tramo largo: titular, cuenta y lo que cambió (misma forma que relato.ts › relatoDe). */
export function relatoLargo(t: TramoLargo | null, aLaVista: ALaVista = []): RelatoAnio {
  if (!t) return { veredicto: null, cuenta: null, cuentaLarga: null, destacados: [], eseAnio: null, cambiaron: [] }
  const frases = (t.resumen?.frases ?? []).filter(Boolean)
  const titular = t.resumen?.titular ?? null
  // El titular habla de lo que se ve si alguna frase lo nombra más que el titular del mundo.
  let veredicto = titular
  if (aLaVista.length && titular) {
    let mejor = relevancia(titular, aLaVista)
    for (const f of frases.slice(1)) { const r = relevancia(f, aLaVista); if (r > mejor) { mejor = r; veredicto = f } }
  }
  return {
    veredicto: veredicto ?? frases[0] ?? null,
    cuenta: frases[0] ?? null,
    cuentaLarga: frases.join(' ') || null,
    destacados: (t.resumen?.destacados ?? []).slice(0, 4),
    eseAnio: fraseCambios(t.cambios_desde_el_anterior),
    cambiaron: nombresQueCambiaron(t.cambios_desde_el_anterior),
  }
}

/** Para el texto del año en la regla y el titular: ¿hoy o un año? */
export const etiquetaAnio = (anio: number | null) => anio == null ? tr('Hoy') : textoAnio(anio)
