/**
 * Fase 1c · la cuenta sencilla contra la simulación (3 dic 2026). Dos condiciones nuevas para las 14 preguntas:
 *
 * - **compromiso**: la media de posiciones ponderada por capacidad × prominencia (Achen; la que ganó en el DEU, 162
 *   temas; DOSSIER de Bueno de Mesquita §2.3 y §3.2). Un codificador (Haiku 5.5, `config.json → modelos.compromiso`)
 *   lee las fichas de la 1b SIN precios de mercado y da por actor x (posición declarada), s (prominencia), c (capacidad)
 *   y su rango; tres codificaciones independientes por pregunta y se usa la media. x̂ = Σc·s·x / Σc·s y
 *   P(SÍ) = media sobre N sorteos dentro de los rangos de Φ((x̂ − T)/σ), recortada.
 * - **statu quo**: P(SÍ) fija del prerregistro (0.05 si el SÍ exige un cambio, 0.95 si el SÍ es que nada cambie).
 *
 * Todo parámetro vive en el prerregistro (`fase-1c/PRERREGISTRO-1c.json` del laboratorio), sellado y empujado ANTES de
 * codificar. Aquí solo la mecánica: lectura y redacción de documentos, prompt, validación, cálculo y fiabilidad.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { rellenar, sha256 } from './datos.js'
import type { ModeloElegido } from './modelo.js'
import { llamadaV3, type CtxLlamadaV3, type RegistroV3 } from './motor3.js'
import { leerJson } from './partida.js'
import type { Pregunta } from './tipos.js'

// ── Prerregistro ──
export interface ActorPre { id: string; nombre: string; ficha: string }
export interface PreguntaPre {
  id: string
  documentos: string[]
  continuo: string
  anclas: Record<'0' | '25' | '50' | '75' | '100', string>
  statu_quo: number
  actores: ActorPre[]
}
export interface Prerregistro {
  fase: string
  fecha: string
  codificacion: { esfuerzo: string; codificaciones_por_pregunta: number }
  calculo: { T: number; sigma: number; recorte: [number, number]; sorteos: number; semilla: string }
  etiquetas: { coercitiva: string[]; institucional: string[] }
  preguntas: PreguntaPre[]
}

export function validarPrerregistro(p: Prerregistro): string[] {
  const e: string[] = []
  if (p.preguntas.length !== 14) e.push(`hay ${p.preguntas.length} preguntas, no 14`)
  const ids = p.preguntas.map(q => q.id)
  const etiquetadas = [...p.etiquetas.coercitiva, ...p.etiquetas.institucional]
  for (const id of ids) if (etiquetadas.filter(x => x === id).length !== 1) e.push(`${id}: debe tener exactamente una etiqueta`)
  for (const q of p.preguntas) {
    if (!q.actores.length) e.push(`${q.id}: sin actores`)
    if (new Set(q.actores.map(a => a.id)).size !== q.actores.length) e.push(`${q.id}: actores repetidos`)
    for (const k of ['0', '25', '50', '75', '100'] as const) if (!q.anclas[k]) e.push(`${q.id}: falta el ancla ${k}`)
    if (!/^MÍNIMO SÍ:/.test(q.anclas['50'] ?? '')) e.push(`${q.id}: el ancla 50 debe ser el mínimo SÍ`)
    if (!(q.statu_quo > 0 && q.statu_quo < 1)) e.push(`${q.id}: statu quo fuera de (0, 1)`)
    for (const a of q.actores) if (!q.documentos.includes(a.ficha)) e.push(`${q.id}/${a.id}: su ficha ${a.ficha} no está en documentos`)
  }
  const c = p.calculo
  if (!(c.sigma > 0) || !(c.sorteos > 0) || !(c.recorte[0] < c.recorte[1])) e.push('cálculo: σ, sorteos o recorte inválidos')
  return e
}

// ── Documentos sin mercado ──
const MERCADO = /polymarket|mercado P\d{2}/i
/**
 * Quita del texto toda mención a mercados de predicción: primero los paréntesis que la contienen, luego las oraciones
 * (una referencia de fuente a Polymarket es una «oración» y desaparece entera). Devuelve cuántas piezas quitó.
 */
export function redactarMercado(texto: string): { texto: string; quitadas: number } {
  let quitadas = 0
  const lineas = texto.split('\n').map(l => {
    if (!MERCADO.test(l)) return l
    let s = l.replace(/\s*\([^()]*\)/g, m => (MERCADO.test(m) ? (quitadas++, '') : m))
    if (!MERCADO.test(s)) return s
    // oraciones: corte tras . ! ? seguido de espacio (sin romper decimales como «4,35%» ni abreviaturas «EE.UU.»)
    const partes = s.split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑ¿"«\[(*-])/)
    const quedan = partes.filter(o => (MERCADO.test(o) ? (quitadas++, false) : true))
    s = quedan.join(' ')
    // si la línea era una viñeta o referencia y quedó solo su marca, se va
    return /^\s*(?:[-*]\s*)?(?:\*\*[^*]*\*\*)?\s*(?:\[\d+\]|\d+\.)?\s*$/.test(s) ? null : s
  })
  return { texto: lineas.filter((l): l is string => l !== null).join('\n'), quitadas }
}

export interface Documento { archivo: string; texto: string; sha256: string; quitadas: number }
/**
 * Lee los documentos de la 1b (`<dir1b>/<rel>`), verifica que su SHA-256 sea el del índice de las fichas v2 (las mismas
 * que vieron las partidas) y les quita el mercado.
 */
export function cargarDocumentos(dir1b: string, rels: string[], hashes: Record<string, string>): Record<string, Documento> {
  const out: Record<string, Documento> = {}
  for (const rel of rels) {
    const f = join(dir1b, rel)
    if (!existsSync(f)) throw new Error(`Falta el documento ${f}`)
    const crudo = readFileSync(f, 'utf8')
    const h = sha256(crudo)
    if (!hashes[rel]) throw new Error(`${rel} no está en el índice de las fichas v2`)
    if (hashes[rel] !== h) throw new Error(`${rel}: SHA-256 ${h.slice(0, 12)} no es el de las fichas v2 (${hashes[rel].slice(0, 12)})`)
    const r = redactarMercado(crudo)
    out[rel] = { archivo: rel, texto: r.texto, sha256: h, quitadas: r.quitadas }
  }
  return out
}

// ── Prompt ──
export const anclaParaCodificador = (t: string) => t.replace(/^MÍNIMO SÍ:\s*/, '')
export function entradaCodificador(o: { q: PreguntaPre; pregunta: Pregunta; documentos: Record<string, Documento>; plantilla: string; fecha: string }): string {
  const docs = o.q.documentos.map(rel => { const d = o.documentos[rel]; if (!d) throw new Error(`${o.q.id}: falta ${rel}`); return `----- ${rel} -----\n${d.texto.trim()}` }).join('\n\n')
  const entrada = rellenar(o.plantilla, {
    documentos: docs, fecha: o.fecha, id: o.q.id, pregunta: o.pregunta.preguntaEs, fecha_resolucion: o.pregunta.fechaResolucion,
    criterio: o.pregunta.criterio.trim(), continuo: o.q.continuo,
    anclas: (['0', '25', '50', '75', '100'] as const).map(k => `- ${k} = ${anclaParaCodificador(o.q.anclas[k])}`).join('\n'),
    actores: o.q.actores.map(a => `- ${a.id}: ${a.nombre}`).join('\n'),
  }, `compromiso/${o.q.id}`)
  if (MERCADO.test(entrada)) throw new Error(`${o.q.id}: la entrada del codificador todavía menciona un mercado`)
  return entrada
}

// ── Validación de una codificación ──
export const CAMPOS = ['x', 's', 'c'] as const
export type Campo = typeof CAMPOS[number]
export interface ActorCod { id: string; x: number; x_min: number; x_max: number; s: number; s_min: number; s_max: number; c: number; c_min: number; c_max: number; sin_dato: boolean; base: string }
export interface Codificacion { pregunta: string; actores: ActorCod[] }

export function validarCodificacion(r: Record<string, unknown>, q: PreguntaPre): Codificacion {
  const lista = Array.isArray(r.actores) ? r.actores as Record<string, unknown>[] : null
  if (!lista) throw new Error('falta «actores» (lista)')
  const esperados = q.actores.map(a => a.id)
  const vistos = lista.map(a => String(a?.id ?? ''))
  const faltan = esperados.filter(id => !vistos.includes(id)), sobran = vistos.filter(id => !esperados.includes(id))
  if (faltan.length || sobran.length || vistos.length !== esperados.length) throw new Error(`actores: faltan [${faltan.join(', ')}], sobran o se repiten [${sobran.join(', ')}]; deben ser exactamente ${esperados.join(', ')}`)
  const actores = esperados.map(id => {
    const a = lista.find(x => String(x.id) === id)!
    const n = (k: string) => {
      const v = typeof a[k] === 'string' ? Number(a[k]) : a[k]
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100) throw new Error(`${id}.${k}: debe ser un número de 0 a 100 (vino ${JSON.stringify(a[k])})`)
      return v
    }
    const o: ActorCod = { id, x: n('x'), x_min: n('x_min'), x_max: n('x_max'), s: n('s'), s_min: n('s_min'), s_max: n('s_max'), c: n('c'), c_min: n('c_min'), c_max: n('c_max'), sin_dato: a.sin_dato === true || a.sin_dato === 'true', base: String(a.base ?? '').slice(0, 400) }
    for (const k of CAMPOS) if (!(o[`${k}_min`] <= o[k] && o[k] <= o[`${k}_max`])) throw new Error(`${id}: debe cumplirse ${k}_min ≤ ${k} ≤ ${k}_max (vino ${o[`${k}_min`]} ≤ ${o[k]} ≤ ${o[`${k}_max`]})`)
    return o
  })
  if (!actores.some(a => a.c * a.s > 0)) throw new Error('todas las c·s son 0: no hay media ponderada')
  return { pregunta: q.id, actores }
}

/** La media, campo por campo, de varias codificaciones de la misma pregunta (centros, mínimos y máximos). */
export function promediar(cods: Codificacion[]): ActorCod[] {
  if (!cods.length) throw new Error('sin codificaciones')
  const m = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
  return cods[0].actores.map(a0 => {
    const de = cods.map(c => { const a = c.actores.find(x => x.id === a0.id); if (!a) throw new Error(`falta ${a0.id} en una codificación`); return a })
    const r = { id: a0.id, sin_dato: de.filter(a => a.sin_dato).length * 2 > de.length, base: a0.base } as ActorCod
    for (const k of CAMPOS) for (const suf of ['', '_min', '_max'] as const) (r as unknown as Record<string, number>)[`${k}${suf}`] = m(de.map(a => (a as unknown as Record<string, number>)[`${k}${suf}`]))
    return r
  })
}

// ── Matemática ──
/** Φ, la normal estándar acumulada (Abramowitz–Stegun 7.1.26 para erf; error < 1.5e-7). */
export function phi(z: number): number {
  const x = Math.abs(z) / Math.SQRT2
  const t = 1 / (1 + 0.3275911 * x)
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x)
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf)
}
/** Generador mulberry32: reproducible y sin dependencias. */
export function mulberry32(semilla: number): () => number {
  let a = semilla >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export const semillaDe = (s: string) => Number.parseInt(sha256(s).slice(0, 8), 16)

export interface Punto { x: number; c: number; s: number }
export function mediaPonderada(ps: Punto[]): number {
  let num = 0, den = 0
  for (const p of ps) { const w = p.c * p.s; num += w * p.x; den += w }
  if (!(den > 0)) throw new Error('Σ c·s = 0: no hay media ponderada')
  return num / den
}
/** Mediana ponderada por c·s: la primera x (ordenadas) donde el peso acumulado llega a la mitad. */
export function medianaPonderada(ps: Punto[]): number {
  const o = ps.filter(p => p.c * p.s > 0).sort((a, b) => a.x - b.x)
  const total = o.reduce((s, p) => s + p.c * p.s, 0)
  if (!(total > 0)) throw new Error('Σ c·s = 0: no hay mediana ponderada')
  let acc = 0
  for (const p of o) { acc += p.c * p.s; if (acc >= total / 2 - 1e-12) return p.x }
  return o[o.length - 1].x
}
export const recortar = (p: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, p))

export interface Probabilidad {
  /** x̂ y mediana con los valores centrales. */
  xhat: number
  xmed: number
  /** P(SÍ) de la media (la condición) y de la mediana (variante), ya recortadas. */
  p: number
  pMediana: number
  /** Sin recorte, para auditar. */
  pCruda: number
  pMedianaCruda: number
  /** Percentiles 5 y 95 de x̂ en los sorteos. */
  xhatP5: number
  xhatP95: number
}
/**
 * P(SÍ) = media de Φ((x̂_sorteo − T)/σ) sobre `sorteos`; en cada sorteo, x, s y c de cada actor salen de una uniforme
 * independiente en su rango. Lo mismo con la mediana ponderada (variante). Semilla fija → resultado reproducible.
 */
export function probabilidad(actores: ActorCod[], o: { T: number; sigma: number; sorteos: number; recorte: [number, number]; semilla: string }): Probabilidad {
  const rnd = mulberry32(semillaDe(o.semilla))
  const u = (lo: number, hi: number) => lo + (hi - lo) * rnd()
  let sp = 0, sm = 0
  const xs: number[] = []
  for (let i = 0; i < o.sorteos; i++) {
    const ps = actores.map(a => ({ x: u(a.x_min, a.x_max), s: u(a.s_min, a.s_max), c: u(a.c_min, a.c_max) }))
    // un sorteo con todas las c·s en 0 (rangos que tocan 0) no tiene media: cae a los centros
    const pts = ps.some(p => p.c * p.s > 0) ? ps : actores.map(a => ({ x: a.x, s: a.s, c: a.c }))
    const xh = mediaPonderada(pts)
    xs.push(xh)
    sp += phi((xh - o.T) / o.sigma)
    sm += phi((medianaPonderada(pts) - o.T) / o.sigma)
  }
  xs.sort((a, b) => a - b)
  const pc = sp / o.sorteos, pmc = sm / o.sorteos
  const centros = actores.map(a => ({ x: a.x, s: a.s, c: a.c }))
  return {
    xhat: mediaPonderada(centros), xmed: medianaPonderada(centros), p: recortar(pc, o.recorte), pMediana: recortar(pmc, o.recorte), pCruda: pc, pMedianaCruda: pmc,
    xhatP5: xs[Math.floor(0.05 * (xs.length - 1))], xhatP95: xs[Math.ceil(0.95 * (xs.length - 1))],
  }
}

// ── Fiabilidad ──
const desv = (xs: number[]) => { if (xs.length < 2) return 0; const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1)) }
export interface Fiabilidad {
  /** Por campo: desviación estándar media y máxima entre codificaciones (sobre actores), y % de actores con desv > 15. */
  porCampo: Record<Campo, { media: number; max: number; sobre15: number }>
  /** % de valores centrales iguales a 50, múltiplos de 10 y de 5; % de actores con sin_dato. */
  en50: number
  redondos10: number
  redondos5: number
  sinDato: number
  valores: number
}
export function fiabilidad(cods: Codificacion[]): Fiabilidad {
  const ids = cods[0]?.actores.map(a => a.id) ?? []
  const porCampo = {} as Fiabilidad['porCampo']
  for (const k of CAMPOS) {
    const ds = ids.map(id => desv(cods.map(c => c.actores.find(a => a.id === id)![k])))
    porCampo[k] = { media: ds.reduce((a, b) => a + b, 0) / (ds.length || 1), max: Math.max(0, ...ds), sobre15: ds.length ? ds.filter(d => d > 15).length / ds.length : 0 }
  }
  const vals = cods.flatMap(c => c.actores.flatMap(a => CAMPOS.map(k => a[k])))
  const actores = cods.flatMap(c => c.actores)
  const pct = (n: number, d: number) => (d ? n / d : 0)
  return {
    porCampo, valores: vals.length, en50: pct(vals.filter(v => v === 50).length, vals.length),
    redondos10: pct(vals.filter(v => v % 10 === 0).length, vals.length), redondos5: pct(vals.filter(v => v % 5 === 0).length, vals.length),
    sinDato: pct(actores.filter(a => a.sin_dato).length, actores.length),
  }
}
/** Junta la fiabilidad de varias preguntas ponderando por actor (desviaciones) y por valor (porcentajes). */
export function fiabilidadGlobal(fs: { f: Fiabilidad; actores: number }[]): Fiabilidad {
  const A = fs.reduce((s, x) => s + x.actores, 0), V = fs.reduce((s, x) => s + x.f.valores, 0)
  const porCampo = {} as Fiabilidad['porCampo']
  for (const k of CAMPOS) porCampo[k] = { media: fs.reduce((s, x) => s + x.f.porCampo[k].media * x.actores, 0) / A, max: Math.max(...fs.map(x => x.f.porCampo[k].max)), sobre15: fs.reduce((s, x) => s + x.f.porCampo[k].sobre15 * x.actores, 0) / A }
  const pv = (k: 'en50' | 'redondos10' | 'redondos5') => fs.reduce((s, x) => s + x.f[k] * x.f.valores, 0) / V
  return { porCampo, valores: V, en50: pv('en50'), redondos10: pv('redondos10'), redondos5: pv('redondos5'), sinDato: fs.reduce((s, x) => s + x.f.sinDato * x.actores, 0) / A }
}

// ── Codificar (llama al modelo) ──
export interface OpcionesCodificar {
  pre: Prerregistro
  preguntas: Pregunta[]
  documentos: Record<string, Documento>
  plantillas: { sistema: string; pregunta: string }
  modelo: ModeloElegido
  intentos: number
  dirSalida: string
  cx: CtxLlamadaV3
  ids?: string[]
}
/** Tres (o las que diga el prerregistro) codificaciones por pregunta, cacheadas en `<dirSalida>/<P>-<k>.json`. */
export async function codificar(o: OpcionesCodificar): Promise<Record<string, RegistroV3[]>> {
  const sistema = rellenar(o.plantillas.sistema, { fecha: o.pre.fecha }, 'compromiso/sistema')
  const out: Record<string, RegistroV3[]> = {}
  const tareas: Promise<void>[] = []
  for (const q of o.pre.preguntas.filter(x => !o.ids?.length || o.ids.includes(x.id))) {
    const pregunta = o.preguntas.find(p => p.id === q.id)
    if (!pregunta) throw new Error(`${q.id} no está en las preguntas`)
    const entrada = entradaCodificador({ q, pregunta, documentos: o.documentos, plantilla: o.plantillas.pregunta, fecha: o.pre.fecha })
    out[q.id] = []
    for (let k = 1; k <= o.pre.codificacion.codificaciones_por_pregunta; k++) {
      tareas.push(llamadaV3(o.cx, join(o.dirSalida, `${q.id}-${k}.json`), {
        etiqueta: `compromiso/${q.id}/${k}`, rol: 'compromiso', actor: null, modelo: o.modelo, esfuerzo: o.pre.codificacion.esfuerzo, sistema, entrada, intentos: o.intentos,
        validar: r => validarCodificacion(r, q) as unknown as Record<string, unknown>,
      }).then(reg => { out[q.id][k - 1] = reg }))
    }
  }
  const r = await Promise.allSettled(tareas)
  const mal = r.find((x): x is PromiseRejectedResult => x.status === 'rejected')
  if (mal) throw mal.reason
  return out
}

/** Lee las codificaciones ya hechas de una pregunta (las del disco, en orden). */
export function leerCodificaciones(dirSalida: string, q: PreguntaPre, n: number): { regs: RegistroV3[]; cods: Codificacion[] } {
  const regs: RegistroV3[] = []
  for (let k = 1; k <= n; k++) {
    const f = join(dirSalida, `${q.id}-${k}.json`)
    if (!existsSync(f)) throw new Error(`Falta la codificación ${f}`)
    regs.push(leerJson<RegistroV3>(f))
  }
  return { regs, cods: regs.map(r => validarCodificacion(r.respuesta as Record<string, unknown>, q)) }
}

// ── Calcular ──
export interface ResultadoPregunta {
  id: string
  etiqueta: 'coercitiva' | 'institucional'
  prob: Probabilidad
  porCodificacion: Probabilidad[]
  statuQuo: number
  fiab: Fiabilidad
  actores: ActorCod[]
}
export function calcularPregunta(q: PreguntaPre, cods: Codificacion[], pre: Prerregistro): ResultadoPregunta {
  const c = pre.calculo
  const op = { T: c.T, sigma: c.sigma, sorteos: c.sorteos, recorte: c.recorte }
  const actores = promediar(cods)
  return {
    id: q.id, etiqueta: pre.etiquetas.coercitiva.includes(q.id) ? 'coercitiva' : 'institucional',
    prob: probabilidad(actores, { ...op, semilla: `${c.semilla}/${q.id}` }),
    porCodificacion: cods.map((cd, i) => probabilidad(cd.actores, { ...op, semilla: `${c.semilla}/${q.id}/${i + 1}` })),
    statuQuo: q.statu_quo, fiab: fiabilidad(cods), actores,
  }
}

// ── Exportar la 1c ──
/** Las condiciones previas, tal como quedaron selladas en la fase 1 y la 1b (solo lectura). */
export interface Referencia { mercado: number; directoOpus: number; simOpusV1: number; directoHaikuInfo1: number; directoHaikuInfo1b: number; simHaikuV3: number }
const r4 = (x: number) => Math.round(x * 1e4) / 1e4
const r1 = (x: number) => Math.round(x * 10) / 10
const pct = (x: number) => `${Math.round(x * 100)} %`
const csvCampo = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }

export const COLUMNAS_1C = ['id', 'pregunta', 'fecha_resolucion', 'etiqueta', 'T', 'sigma', 'compromiso', 'compromiso_mediana', 'xhat', 'xhat_p5', 'xhat_p95', 'xmed',
  'compromiso_cod1', 'compromiso_cod2', 'compromiso_cod3', 'compromiso_desv_cod', 'statu_quo', 'mercado', 'directo_opus', 'sim_opus_v1', 'directo_haiku_info1', 'directo_haiku_info1b', 'sim_haiku_v3',
  'dif_sim_haiku_v3_menos_compromiso', 'dif_sim_opus_v1_menos_compromiso', 'n_actores', 'desv_x', 'desv_s', 'desv_c', 'pct_en_50', 'pct_redondos_10', 'pct_sin_dato', 'marcada_por_defecto'] as const

export function filas1c(rs: ResultadoPregunta[], preguntas: Pregunta[], ref: Record<string, Referencia>, pre: Prerregistro): Record<typeof COLUMNAS_1C[number], string | number>[] {
  return rs.map(r => {
    const q = preguntas.find(p => p.id === r.id)!, f = ref[r.id]
    if (!f) throw new Error(`${r.id}: falta la referencia de la fase 1 o la 1b`)
    const pc = r.porCodificacion.map(x => x.p)
    return {
      id: r.id, pregunta: q.preguntaEs, fecha_resolucion: q.fechaResolucion, etiqueta: r.etiqueta, T: pre.calculo.T, sigma: pre.calculo.sigma,
      compromiso: r4(r.prob.p), compromiso_mediana: r4(r.prob.pMediana), xhat: r1(r.prob.xhat), xhat_p5: r1(r.prob.xhatP5), xhat_p95: r1(r.prob.xhatP95), xmed: r1(r.prob.xmed),
      compromiso_cod1: r4(pc[0] ?? NaN), compromiso_cod2: r4(pc[1] ?? NaN), compromiso_cod3: r4(pc[2] ?? NaN), compromiso_desv_cod: r4(desv(pc)), statu_quo: r.statuQuo,
      mercado: f.mercado, directo_opus: f.directoOpus, sim_opus_v1: f.simOpusV1, directo_haiku_info1: f.directoHaikuInfo1, directo_haiku_info1b: f.directoHaikuInfo1b, sim_haiku_v3: f.simHaikuV3,
      dif_sim_haiku_v3_menos_compromiso: r4(f.simHaikuV3 - r.prob.p), dif_sim_opus_v1_menos_compromiso: r4(f.simOpusV1 - r.prob.p),
      n_actores: r.actores.length, desv_x: r1(r.fiab.porCampo.x.media), desv_s: r1(r.fiab.porCampo.s.media), desv_c: r1(r.fiab.porCampo.c.media),
      pct_en_50: r4(r.fiab.en50), pct_redondos_10: r4(r.fiab.redondos10), pct_sin_dato: r4(r.fiab.sinDato), marcada_por_defecto: r.fiab.en50 > 0.1 ? 1 : 0,
    }
  })
}
export function csv1c(filas: ReturnType<typeof filas1c>): string {
  return [COLUMNAS_1C.join(','), ...filas.map(f => COLUMNAS_1C.map(c => csvCampo(f[c])).join(','))].join('\n') + '\n'
}

/** Tabla markdown (para LEEME-1c.md): las siete condiciones, la diferencia simulación − compromiso y la etiqueta. */
export function tabla1c(filas: ReturnType<typeof filas1c>): string {
  const n = (x: string | number) => pct(Number(x))
  const d = (x: string | number) => { const v = Math.round(Number(x) * 100); return `${v > 0 ? '+' : ''}${v}` }
  const cab = '| ID | Etiqueta | Mercado | Directo Opus | Sim. Opus v1 | Directo Haiku info 1 | Sim. Haiku v3 | **Compromiso** | Statu quo | Sim. Haiku v3 − compromiso (pts) | x̂ (T = 50) |\n|---|---|---|---|---|---|---|---|---|---|---|'
  return [cab, ...filas.map(f => `| ${f.id} | ${f.etiqueta} | ${n(f.mercado)} | ${n(f.directo_opus)} | ${n(f.sim_opus_v1)} | ${n(f.directo_haiku_info1)} | ${n(f.sim_haiku_v3)} | **${n(f.compromiso)}** | ${n(f.statu_quo)} | ${d(f.dif_sim_haiku_v3_menos_compromiso)} | ${f.xhat} (${f.xhat_p5}–${f.xhat_p95}) |`)].join('\n')
}
