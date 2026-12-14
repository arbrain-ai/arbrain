/**
 * Guion ⇄ lo que se dijo (fase 4, 7 dic 2026). Puro: lo usan la retención sobre el guion (qué párrafo estaba sonando en
 * cada punto de la curva), la radiografía de un video de la competencia (sus segmentos contra su estructura) y el ensayo
 * grabado (qué se dijo igual, qué se improvisó y qué se omitió). Lo prueba tests/cabina/documento-notion-fase34.test.ts.
 *
 * Método: palabras normalizadas (minúsculas, sin acentos ni puntuación). Anclas = trigramas que aparecen UNA vez en el
 * guion y UNA vez en lo dicho; de ellas se queda la cadena creciente más larga (descarta anclas cruzadas). Entre anclas, LCS
 * por programación dinámica (acotada en tamaño). Así tolera improvisación, párrafos saltados y repeticiones de toma.
 */

export interface Segmento { inicio: number; fin: number; texto: string }
export interface Alineado {
  /** Segundos donde empieza y termina el párrafo en lo dicho; null si no se encontró. */
  inicio: number | null
  fin: number | null
  /** Fracción de las palabras del párrafo que sí se dijeron (0 a 1). */
  cobertura: number
}
export type TipoTramo = 'igual' | 'improvisado' | 'omitido'
export interface Tramo { tipo: TipoTramo; texto: string }

const DP_MAX = 4_000_000

/** Una palabra comparable: minúsculas, sin acentos ni puntuación («¿Qué?» → «que»). */
export function normalizarPalabra(p: string): string {
  return p.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

/** Texto → palabras originales y normalizadas (se descartan las que quedan vacías, como «—»). */
export function palabras(texto: string): { orig: string[]; norm: string[] } {
  const orig: string[] = [], norm: string[] = []
  for (const w of texto.split(/\s+/)) { const n = normalizarPalabra(w); if (n) { orig.push(w); norm.push(n) } }
  return { orig, norm }
}

/** LCS entre a y b → pares [i, j] en orden. Si es muy grande, null (quien llama usa anclas). */
function lcs(a: readonly string[], b: readonly string[], offA = 0, offB = 0): [number, number][] | null {
  const n = a.length, m = b.length
  if (!n || !m) return []
  if (n * m > DP_MAX) return null
  const t = new Uint32Array((n + 1) * (m + 1))
  const w = m + 1
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    t[i * w + j] = a[i] === b[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1])
  }
  const out: [number, number][] = []
  let i = 0, j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push([i + offA, j + offB]); i++; j++ }
    else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) i++
    else j++
  }
  return out
}

/** Anclas: n-gramas únicos en los dos lados, luego la subsecuencia creciente más larga. */
function anclas(a: readonly string[], b: readonly string[], n: number): [number, number][] {
  const contar = (x: readonly string[]) => {
    const c = new Map<string, number>()
    for (let i = 0; i + n <= x.length; i++) { const k = x.slice(i, i + n).join(' '); c.set(k, c.has(k) ? -1 : i) }
    return c
  }
  const ca = contar(a), cb = contar(b)
  const pares: [number, number][] = []
  for (const [k, i] of ca) { if (i < 0) continue; const j = cb.get(k); if (j !== undefined && j >= 0) pares.push([i, j]) }
  pares.sort((x, y) => x[0] - y[0])
  // LIS por j (paciencia), con reconstrucción.
  const colas: number[] = [], prev = new Int32Array(pares.length).fill(-1), idx: number[] = []
  for (let k = 0; k < pares.length; k++) {
    const j = pares[k][1]
    let lo = 0, hi = colas.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (colas[mid] < j) lo = mid + 1; else hi = mid }
    colas[lo] = j; idx[lo] = k; prev[k] = lo > 0 ? idx[lo - 1] : -1
  }
  const out: [number, number][] = []
  for (let k = colas.length ? idx[colas.length - 1] : -1; k >= 0; k = prev[k]) out.push(pares[k])
  return out.reverse()
}

/** Pares [i en a, j en b] de palabras iguales, en orden creciente en los dos lados. */
export function emparejar(a: readonly string[], b: readonly string[]): [number, number][] {
  const directo = lcs(a, b)
  if (directo) return directo
  let ancla = anclas(a, b, 3)
  if (ancla.length < 2) ancla = anclas(a, b, 2)
  const out: [number, number][] = []
  let pa = 0, pb = 0
  const hueco = (ha: number, hb: number) => {
    const r = lcs(a.slice(pa, ha), b.slice(pb, hb), pa, pb)
    if (r) out.push(...r)
  }
  for (const [i, j] of ancla) {
    if (i < pa || j < pb) continue
    hueco(i, j)
    // El ancla abarca su n-grama: se empareja entero.
    let k = 0
    while (i + k < a.length && j + k < b.length && a[i + k] === b[j + k]) { out.push([i + k, j + k]); k++ }
    pa = i + k; pb = j + k
  }
  hueco(a.length, b.length)
  return out
}

/**
 * Cada párrafo del guion → dónde se dijo. Los segmentos se reparten sus palabras de manera uniforme en su tramo de
 * tiempo (un transcript por frases no trae tiempos por palabra).
 */
export function alinear(parrafos: readonly string[], segmentos: readonly Segmento[]): Alineado[] {
  const guion: string[] = [], dueno: number[] = []
  const totales = parrafos.map((p, k) => { const { norm } = palabras(p); for (const w of norm) { guion.push(w); dueno.push(k) } return norm.length })
  const dicho: string[] = [], tIni: number[] = [], tFin: number[] = []
  for (const s of segmentos) {
    const { norm } = palabras(s.texto)
    const dur = Math.max(0, s.fin - s.inicio)
    norm.forEach((w, i) => { dicho.push(w); tIni.push(s.inicio + (dur * i) / norm.length); tFin.push(s.inicio + (dur * (i + 1)) / norm.length) })
  }
  const pares = emparejar(guion, dicho)
  const out: Alineado[] = parrafos.map(() => ({ inicio: null, fin: null, cobertura: 0 }))
  const dichas = parrafos.map(() => 0)
  for (const [i, j] of pares) {
    const k = dueno[i], o = out[k]
    dichas[k]++
    if (o.inicio === null || tIni[j] < o.inicio) o.inicio = round(tIni[j])
    if (o.fin === null || tFin[j] > o.fin) o.fin = round(tFin[j])
  }
  return out.map((o, k) => ({ ...o, cobertura: totales[k] ? round(dichas[k] / totales[k]) : 0 }))
}

const round = (x: number) => Math.round(x * 1000) / 1000

/** Un párrafo del guion contra lo que se dijo de él → tramos igual / improvisado / omitido, con las palabras originales. */
export function diferencias(parrafo: string, textoDicho: string): Tramo[] {
  const a = palabras(parrafo), b = palabras(textoDicho)
  const pares = emparejar(a.norm, b.norm)
  const out: Tramo[] = []
  const poner = (tipo: TipoTramo, ws: string[]) => {
    if (!ws.length) return
    const ult = out[out.length - 1]
    if (ult && ult.tipo === tipo) ult.texto += ` ${ws.join(' ')}`
    else out.push({ tipo, texto: ws.join(' ') })
  }
  let pa = 0, pb = 0
  for (const [i, j] of [...pares, [a.norm.length, b.norm.length] as [number, number]]) {
    poner('omitido', a.orig.slice(pa, i))
    poner('improvisado', b.orig.slice(pb, j))
    if (i < a.norm.length) poner('igual', [a.orig[i]])
    pa = i + 1; pb = j + 1
  }
  return out
}

/** Lo dicho entre dos tiempos (para `diferencias` de un párrafo ya alineado). */
export function textoEntre(segmentos: readonly Segmento[], inicio: number, fin: number): string {
  return segmentos.filter(s => s.fin > inicio && s.inicio < fin).map(s => s.texto).join(' ')
}

/** Texto de la línea de tiempo «0:00» / «1:02:03» → segundos. */
export function segundosDe(marca: string): number | null {
  const p = marca.trim().split(':').map(Number)
  if (p.length < 2 || p.length > 3 || p.some(x => !Number.isFinite(x))) return null
  return p.reduce((s, x) => s * 60 + x, 0)
}

/** Velocidad de habla para estimar el fin del último segmento cuando no viene (palabras por segundo). */
const PPS = 2.5

/** Cierra cada segmento en el inicio del siguiente; el último, por su número de palabras. */
function cerrar(crudos: { inicio: number; texto: string }[]): Segmento[] {
  return crudos.map((s, i) => ({ inicio: s.inicio, fin: i + 1 < crudos.length ? Math.max(s.inicio, crudos[i + 1].inicio) : s.inicio + Math.max(1, palabras(s.texto).norm.length / PPS), texto: s.texto }))
}

/** Transcript del corpus intel (.md con líneas «`[mm:ss]` texto» o «[mm:ss] texto») → segmentos. */
export function parsearTranscriptIntel(md: string): Segmento[] {
  const crudos: { inicio: number; texto: string }[] = []
  for (const l of md.split(/\r?\n/)) {
    const m = /^\s*(?:[-*]\s+)?`?\[(\d{1,2}(?::\d{2}){1,2})\]`?\s*(.*)$/.exec(l)
    if (!m) continue
    const t = segundosDe(m[1])
    if (t !== null && m[2].trim()) crudos.push({ inicio: t, texto: m[2].trim() })
  }
  return cerrar(crudos)
}

/** .srt (o .vtt) → segmentos. */
export function parsearSrt(srt: string): Segmento[] {
  const out: Segmento[] = []
  const t = (s: string) => { const m = /(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/.exec(s); return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000 : null }
  for (const bloque of srt.replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    const lineas = bloque.split('\n')
    const k = lineas.findIndex(l => l.includes('-->'))
    if (k < 0) continue
    const [a, b] = lineas[k].split('-->')
    const inicio = t(a), fin = t(b)
    const texto = lineas.slice(k + 1).join(' ').replace(/<[^>]+>/g, '').trim()
    if (inicio !== null && fin !== null && texto) out.push({ inicio, fin, texto })
  }
  return out
}

/** Palabras con tiempo (stt_verbatim: `{ words: [{ text, start, end }] }`) → segmentos por pausa o por frase. */
export function segmentosDePalabras(words: readonly { text: string; start: number; end: number }[], pausa = 0.6, maxPalabras = 24): Segmento[] {
  const out: Segmento[] = []
  let cur: { text: string; start: number; end: number }[] = []
  const cerrarSeg = () => { if (cur.length) out.push({ inicio: cur[0].start, fin: cur[cur.length - 1].end, texto: cur.map(w => w.text).join(' ') }); cur = [] }
  for (const w of words) {
    if (!w || typeof w.text !== 'string' || !Number.isFinite(w.start)) continue
    const ult = cur[cur.length - 1]
    if (ult && (w.start - ult.end > pausa || cur.length >= maxPalabras || /[.!?…]$/.test(ult.text))) cerrarSeg()
    cur.push({ text: w.text, start: w.start, end: Number.isFinite(w.end) ? w.end : w.start })
  }
  cerrarSeg()
  return out
}

/**
 * Un .json de transcript → segmentos. Acepta: `{ words }` (stt_verbatim), `{ segments | transcript | segmentos: [...] }`
 * con `start`+`end` / `start`+`duration` / `inicio`+`fin` / `offset`, una lista suelta de esos, o solo `{ text, length_seconds }`
 * (corpus de nate-herk: un solo segmento sin tiempos finos).
 */
export function parsearTranscriptJson(json: unknown): Segmento[] {
  if (!json || typeof json !== 'object') return []
  const o = json as Record<string, unknown>
  if (Array.isArray(o.words)) return segmentosDePalabras(o.words as { text: string; start: number; end: number }[])
  const lista = Array.isArray(json) ? json : [o.segments, o.transcript, o.segmentos, o.events].find(Array.isArray)
  if (Array.isArray(lista)) {
    const crudos: Segmento[] = []
    for (const s of lista as Record<string, unknown>[]) {
      if (!s || typeof s !== 'object') continue
      const texto = String(s.text ?? s.texto ?? '').trim()
      const inicio = Number(s.start ?? s.inicio ?? s.offset ?? NaN)
      if (!texto || !Number.isFinite(inicio)) continue
      const fin = Number(s.end ?? s.fin ?? NaN)
      const dur = Number(s.duration ?? s.dur ?? NaN)
      crudos.push({ inicio, fin: Number.isFinite(fin) ? fin : Number.isFinite(dur) ? inicio + dur : NaN, texto })
    }
    return crudos.map((s, i) => Number.isFinite(s.fin) ? s : { ...s, fin: i + 1 < crudos.length ? crudos[i + 1].inicio : s.inicio + Math.max(1, palabras(s.texto).norm.length / PPS) })
  }
  const texto = typeof o.text === 'string' ? o.text.trim() : ''
  const dur = Number(o.length_seconds ?? o.duracion ?? NaN)
  return texto ? [{ inicio: 0, fin: Number.isFinite(dur) ? dur : palabras(texto).norm.length / PPS, texto }] : []
}

/** Por nombre de archivo: .md (intel), .srt/.vtt, .json. */
export function segmentosDe(nombre: string, contenido: string): Segmento[] {
  if (/\.(srt|vtt)$/i.test(nombre)) return parsearSrt(contenido)
  if (/\.json$/i.test(nombre)) { try { return parsearTranscriptJson(JSON.parse(contenido)) } catch { return [] } }
  return parsearTranscriptIntel(contenido)
}
