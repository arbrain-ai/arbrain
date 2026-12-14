/**
 * El marcador del modelo del mundo (etapa 2, 2 dic 2026; CONTRATO etapa 2 §4): lógica pura, sin disco ni red.
 *
 * Tres condiciones apostaron a 14 preguntas de geopolítica el 2 dic 2026 (PREDICCIONES.csv, sellado en git): el precio del
 * mercado (Polymarket), la IA directa (Opus 5.5 contestando sin simular) y la simulación de agentes (6 partidas). La
 * realidad las califica conforme resuelven los mercados (RESOLUCIONES.csv).
 *
 * El Brier y el log-score son EXACTAMENTE los de motor/calificar.py del laboratorio (tests/mundo/marcador-brier.test.ts lo
 * corre contra él): Brier por pregunta = (p − resultado)²; el de cada condición, el promedio de las resueltas; solo cuentan
 * los resultados `1` y `0`; `anulada`, vacío o cualquier otra cosa quedan fuera. 0 es perfecto; 0.25 es decir siempre 50 %.
 */

export type Condicion = 'mercado' | 'modelo_directo' | 'simulacion'
/** El orden de las columnas de PREDICCIONES.csv y de calificar.py. */
export const CONDICIONES: readonly Condicion[] = ['mercado', 'modelo_directo', 'simulacion']
export const NOMBRE_CONDICION: Record<Condicion, string> = { mercado: 'El mercado', modelo_directo: 'La IA directa', simulacion: 'La simulación' }
export const CORTO_CONDICION: Record<Condicion, string> = { mercado: 'Mercado', modelo_directo: 'IA directa', simulacion: 'Simulación' }
export const QUIEN_ES: Record<Condicion, string> = {
  mercado: 'El precio de Polymarket el 2 dic: lo que apuesta la gente con dinero',
  modelo_directo: 'Opus 5.5 contestando directo, sin simular (5 muestras)',
  simulacion: '11 países jugados por agentes, 6 partidas de 7 meses',
}

/** Con 14 preguntas correlacionadas, una diferencia de Brier menor a esto no distingue nada (MARCADOR.md de la fase 1). */
export const UMBRAL_RUIDO = 0.03
/** El primer corte con sentido (MARCADOR.md): el 31 mar 2027 quedan 8 de 14 resueltas. */
export const CORTE_CON_SENTIDO = 8

// ── CSV (RFC 4180: comillas dobles, comas y saltos dentro de comillas) ──

export function filasCsv(texto: string): string[][] {
  const t = texto.replace(/^﻿/, '')
  const filas: string[][] = []
  let fila: string[] = [], campo = '', comillas = false, hay = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (comillas) {
      if (c === '"') { if (t[i + 1] === '"') { campo += '"'; i++ } else comillas = false } else campo += c
      continue
    }
    if (c === '"') { comillas = true; hay = true } else if (c === ',') { fila.push(campo); campo = ''; hay = true } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++
      fila.push(campo); filas.push(fila); fila = []; campo = ''; hay = false
    } else { campo += c; hay = true }
  }
  if (hay || fila.length) { fila.push(campo); filas.push(fila) }
  return filas.filter(f => !(f.length === 1 && f[0] === ''))
}

/** Como csv.DictReader de Python: la primera fila son las llaves (tal cual), cada fila un objeto. */
export function leerCsv(texto: string): Record<string, string>[] {
  const [enc, ...resto] = filasCsv(texto)
  if (!enc) return []
  return resto.map(f => Object.fromEntries(enc.map((k, i) => [k, f[i] ?? ''])))
}

// ── Predicciones y resoluciones ──

export interface Prediccion {
  id: string
  pregunta: string
  /** El título exacto del contrato en Polymarket. */
  original: string
  /** Fecha de resolución, AAAA-MM-DD. */
  fecha: string
  teatro: string
  actores: string[]
  /** Probabilidad de SÍ de cada condición, 0–1, tal cual quedó sellada. */
  p: Record<Condicion, number>
  simK: number | null
  simN: number | null
  liquidezBaja: boolean
  url: string
}

const num = (v: string | undefined) => { const n = Number((v ?? '').trim()); return (v ?? '').trim() !== '' && Number.isFinite(n) ? n : null }

/** Las filas de PREDICCIONES.csv. Una fila sin probabilidad válida no se inventa: queda fuera y se dice. */
export function prediccionesDe(filas: Record<string, string>[]): { predicciones: Prediccion[]; errores: string[] } {
  const predicciones: Prediccion[] = [], errores: string[] = []
  for (const f of filas) {
    const id = (f.id ?? '').trim()
    if (!id) continue
    const p = Object.fromEntries(CONDICIONES.map(c => [c, num(f[c])])) as Record<Condicion, number | null>
    const malas = CONDICIONES.filter(c => p[c] == null || p[c]! < 0 || p[c]! > 1)
    if (malas.length) { errores.push(`${id}: sin probabilidad válida en ${malas.join(', ')}.`); continue }
    predicciones.push({
      id, pregunta: f.pregunta ?? '', original: f.pregunta_original ?? '', fecha: (f.fecha_resolucion ?? '').trim(), teatro: f.teatro ?? '',
      actores: (f.actores ?? '').split(';').map(a => a.trim()).filter(Boolean), p: p as Record<Condicion, number>,
      simK: num(f.sim_k), simN: num(f.sim_n), liquidezBaja: (f.mercado_liquidez_baja ?? '').trim() === '1', url: f.url_mercado ?? '',
    })
  }
  return { predicciones, errores }
}

export type Resultado = 0 | 1 | 'anulada' | null
export interface Resolucion { id: string; resultado: Resultado; fecha: string | null; fuente: string | null }

/** `1` SÍ, `0` NO, `anulada`; vacío (o cualquier otra cosa) = pendiente. */
export function resultadoDe(v: string | undefined): Resultado {
  const s = (v ?? '').trim()
  return s === '1' ? 1 : s === '0' ? 0 : s.toLowerCase() === 'anulada' ? 'anulada' : null
}

export function resolucionesDe(filas: Record<string, string>[]): Map<string, Resolucion> {
  const m = new Map<string, Resolucion>()
  for (const f of filas) {
    const id = (f.id ?? '').trim()
    if (!id) continue
    m.set(id, { id, resultado: resultadoDe(f.resultado), fecha: (f.fecha ?? '').trim() || null, fuente: (f.fuente ?? '').trim() || null })
  }
  return m
}

// ── El puntaje (espejo de motor/calificar.py) ──

export const brier = (p: number, y: 0 | 1) => (p - y) ** 2
export const logScore = (p: number, y: 0 | 1) => -Math.log(Math.max(1e-6, y ? p : 1 - p))
/** round(x, 4) de Python para mostrar; las comparaciones internas usan el valor sin redondear. */
export const r4 = (x: number) => Math.round(x * 1e4) / 1e4

export interface Calificacion {
  resueltas: number
  por_pregunta: Array<{ id: string; resultado: 0 | 1 } & Record<Condicion, number>>
  brier_promedio: Record<Condicion, number | null>
  log_promedio: Record<Condicion, number | null>
}

/** La misma salida que motor/calificar.py (motor/marcador.json). `redondear: false` da los promedios exactos. */
export function calificar(predicciones: Prediccion[], resoluciones: Map<string, Resolucion>, { redondear = true } = {}): Calificacion {
  const rd = redondear ? r4 : (x: number) => x
  const por_pregunta: Calificacion['por_pregunta'] = []
  const tot = Object.fromEntries(CONDICIONES.map(c => [c, [] as Array<[number, number]>])) as Record<Condicion, Array<[number, number]>>
  for (const p of predicciones) {
    const y = resoluciones.get(p.id)?.resultado
    if (y !== 0 && y !== 1) continue
    const fila = { id: p.id, resultado: y } as Calificacion['por_pregunta'][number]
    for (const c of CONDICIONES) {
      const b = brier(p.p[c], y)
      fila[c] = rd(b)
      tot[c].push([b, logScore(p.p[c], y)])
    }
    por_pregunta.push(fila)
  }
  const prom = (i: 0 | 1) => Object.fromEntries(CONDICIONES.map(c => [c, tot[c].length ? rd(tot[c].reduce((s, v) => s + v[i], 0) / tot[c].length) : null])) as Record<Condicion, number | null>
  return { resueltas: por_pregunta.length, por_pregunta, brier_promedio: prom(0), log_promedio: prom(1) }
}

// ── El marcador para la vista ──

export interface RevisionPregunta { estado: string; detalle: string }
/** Lo que dejó la última corrida de la rutina de resoluciones (DIR_MUNDO/marcador/revision.json). */
export interface Revision { revisado: string; preguntas: Record<string, RevisionPregunta>; commit?: string | null }

export interface FilaMarcador {
  id: string
  /** Lo que dice la pregunta en pocas palabras (la tabla de ENTREGA.md); si no hay, la pregunta completa. */
  etiqueta: string
  pregunta: string
  original: string
  fecha: string
  teatro: string
  p: Record<Condicion, number>
  simK: number | null
  simN: number | null
  liquidezBaja: boolean
  url: string
  resultado: Resultado
  fechaResultado: string | null
  fuente: string | null
  /** Brier de cada condición en esta pregunta (solo con resultado 1 o 0). */
  brier: Record<Condicion, number> | null
  /** La(s) condición(es) que más se acercaron en esta pregunta. */
  mejores: Condicion[]
  /** Días civiles hasta su fecha (negativo: ya pasó y espera la resolución oficial). Null si ya resolvió. */
  dias: number | null
  /** Lo que la rutina dejó para revisar a mano (el criterio del mercado cambió, una resolución rara…). */
  revision: string | null
}

export interface Corte { fecha: string; ids: string[]; acumuladas: number; resueltas: number; pasado: boolean; proximo: boolean }

export interface Marcador {
  hoy: string
  total: number
  /** Con resultado 1 o 0: las que califican. */
  resueltas: number
  anuladas: number
  pendientes: number
  brier: Record<Condicion, number | null>
  log: Record<Condicion, number | null>
  /** Probabilidad de SÍ promedio de cada condición sobre las 14: qué tanto espera que el mundo cambie. */
  promedio: Record<Condicion, number | null>
  /** De mejor a peor Brier (sin dato, al final, en el orden de siempre). */
  orden: Condicion[]
  /** La(s) de menor Brier; vacío si todavía no resuelve ninguna. */
  lider: Condicion[]
  /** Brier del segundo lugar menos el del primero. */
  ventaja: number | null
  /** ¿La diferencia todavía es ruido? (menos de UMBRAL_RUIDO o menos de CORTE_CON_SENTIDO resueltas) */
  ruido: boolean
  filas: FilaMarcador[]
  cortes: Corte[]
  /** La siguiente fecha con preguntas que esperan al mercado y cuántos días faltan (negativo o 0: ya llegó, espera su resolución). */
  proxima: { fecha: string; ids: string[]; dias: number } | null
}

/** Días civiles entre dos fechas AAAA-MM-DD (b − a). */
export function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
}

/** Las etiquetas cortas de la tabla de ENTREGA.md: «| P01 | Sigue el alto el fuego Israel–Irán (31 dic) | …». */
export function etiquetasDeEntrega(md: string): Record<string, string> {
  const r: Record<string, string> = {}
  for (const m of md.matchAll(/^\|\s*(P\d{2})\s*\|\s*([^|\n]+?)\s*\|/gm)) {
    const t = m[2].replace(/\s*\([^()]*\)\s*$/, '').trim()
    if (!r[m[1]] && t && !/^\d/.test(t)) r[m[1]] = t
  }
  return r
}

export function armarMarcador(o: {
  predicciones: Prediccion[]
  resoluciones: Map<string, Resolucion>
  /** Hoy, fecha civil AAAA-MM-DD. */
  hoy: string
  etiquetas?: Record<string, string>
  revision?: Revision | null
}): Marcador {
  const { predicciones, resoluciones, hoy } = o
  const cal = calificar(predicciones, resoluciones, { redondear: false })
  const brierDe = new Map(cal.por_pregunta.map(f => [f.id, f]))
  const filas: FilaMarcador[] = predicciones.map(p => {
    const r = resoluciones.get(p.id)
    const resultado = r?.resultado ?? null
    const b = brierDe.get(p.id)
    const brierFila = b ? Object.fromEntries(CONDICIONES.map(c => [c, b[c]])) as Record<Condicion, number> : null
    const min = brierFila ? Math.min(...CONDICIONES.map(c => brierFila[c])) : null
    const rev = o.revision?.preguntas?.[p.id]
    return {
      id: p.id, etiqueta: o.etiquetas?.[p.id] ?? p.pregunta, pregunta: p.pregunta, original: p.original, fecha: p.fecha, teatro: p.teatro,
      p: p.p, simK: p.simK, simN: p.simN, liquidezBaja: p.liquidezBaja, url: p.url,
      resultado, fechaResultado: r?.fecha ?? null, fuente: r?.fuente ?? null,
      brier: brierFila, mejores: brierFila && min != null ? CONDICIONES.filter(c => brierFila[c] - min < 1e-12) : [],
      dias: resultado == null && p.fecha ? diasEntre(hoy, p.fecha) : null,
      revision: resultado == null && rev?.estado === 'revisar' ? rev.detalle : null,
    }
  })
  const fechas = [...new Set(filas.map(f => f.fecha).filter(Boolean))].sort()
  let acumuladas = 0
  const pendientes = filas.filter(f => f.resultado == null)
  // La próxima calificación: la fecha más temprana con preguntas pendientes que esperan al mercado. Una pregunta en revisión
  // a mano no espera al mercado sino al dueño: solo cuenta si ya no queda otra.
  const esperan = pendientes.filter(f => !f.revision)
  const candidatas = esperan.length ? esperan : pendientes
  const fechaProxima = candidatas.map(f => f.fecha).filter(Boolean).sort()[0] ?? null
  const cortes: Corte[] = fechas.map(fecha => {
    const delCorte = filas.filter(f => f.fecha === fecha)
    acumuladas += delCorte.length
    return { fecha, ids: delCorte.map(f => f.id), acumuladas, resueltas: delCorte.filter(f => f.resultado != null).length, pasado: fecha < hoy, proximo: fecha === fechaProxima }
  })
  const conDato = CONDICIONES.filter(c => cal.brier_promedio[c] != null)
  const orden = [...conDato].sort((a, b) => cal.brier_promedio[a]! - cal.brier_promedio[b]!).concat(CONDICIONES.filter(c => !conDato.includes(c)))
  const mejor = conDato.length ? cal.brier_promedio[orden[0]]! : null
  const lider = mejor == null ? [] : conDato.filter(c => cal.brier_promedio[c]! - mejor < 1e-12)
  const resto = conDato.filter(c => !lider.includes(c)).map(c => cal.brier_promedio[c]!)
  const ventaja = mejor == null ? null : resto.length ? Math.min(...resto) - mejor : 0
  return {
    hoy, total: filas.length, resueltas: cal.resueltas, anuladas: filas.filter(f => f.resultado === 'anulada').length, pendientes: pendientes.length,
    brier: cal.brier_promedio, log: cal.log_promedio, orden, lider, ventaja,
    promedio: Object.fromEntries(CONDICIONES.map(c => [c, predicciones.length ? predicciones.reduce((s, p) => s + p.p[c], 0) / predicciones.length : null])) as Record<Condicion, number | null>,
    ruido: mejor == null || ventaja == null || ventaja < UMBRAL_RUIDO || cal.resueltas < CORTE_CON_SENTIDO,
    filas, cortes,
    proxima: fechaProxima ? { fecha: fechaProxima, ids: candidatas.filter(f => f.fecha === fechaProxima).map(f => f.id), dias: diasEntre(hoy, fechaProxima) } : null,
  }
}

// ── Formato (español de México) ──

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
/** «31 dic» o, con año, «31 dic 2026». */
export function fechaCorta(fecha: string, conAnio = false): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(fecha)
  if (!m) return fecha
  return `${Number(m[3])} ${MESES[Number(m[2]) - 1]}${conAnio ? ` ${m[1]}` : ''}`
}
/** 0.785 → «78.5 %», 0.55 → «55 %», 0.0714 → «7.1 %». */
export function porcentaje(p: number): string {
  const v = Math.round(p * 1000) / 10
  return `${Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1)} %`
}
/** Brier con tres decimales (la tabla de MARCADOR.md). */
export const fmtBrier = (b: number | null | undefined) => b == null ? '—' : b.toFixed(3)
/** «faltan 29 días», «mañana», «hoy», «hace 3 días». */
export function cuantoFalta(dias: number): string {
  if (dias === 0) return 'hoy'
  if (dias === 1) return 'mañana'
  if (dias > 1) return `faltan ${dias} días`
  return dias === -1 ? 'ayer' : `hace ${-dias} días`
}
/** «el mercado», «la IA directa y la simulación». */
export function quienes(cs: Condicion[]): string {
  const n = cs.map(c => NOMBRE_CONDICION[c].replace(/^E/, 'e').replace(/^L/, 'l'))
  return n.length <= 1 ? (n[0] ?? '') : `${n.slice(0, -1).join(', ')} y ${n.at(-1)}`
}
