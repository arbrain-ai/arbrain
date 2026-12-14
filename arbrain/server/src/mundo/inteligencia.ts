/**
 * «¿Influye la inteligencia?» (3 dic 2026). Daniel: «Usaremos a haiku 5.5 para todas estas pruebas vale?? Crees que la
 * inteligencia influya??». Compara, pregunta por pregunta, seis condiciones: el mercado (2 dic), el directo Opus 5.5 y la
 * simulación Opus v1 de la fase 1 (sellada, se LEE), el directo Haiku 5.5 con la información 1 y con la 1b, y la
 * simulación Haiku del motor v3. Mide lo que hoy se puede medir (dispersión, distancia, extremismo, formato, tiempo,
 * costo y coherencia con la ficha por un juez ciego) y deja planteado lo que solo dirá la realidad (Brier esperado de
 * cada condición bajo cada otra y las fechas de calificación).
 *
 * Solo LEE `DIR_MUNDO/partidas` y el laboratorio de la fase 1; escribe en `destino` (`INTELIGENCIA.md`,
 * `INTELIGENCIA.json`, `INTELIGENCIA.png` o `.svg`, y `juez/` con lo que juzgó el juez). El juez es la ÚNICA parte que
 * llama al modelo y solo con `juez.lanzar` (el CLI lo da con presupuesto y candado). Su modelo sale de la tabla
 * `config.json → modelos.juez` (`modeloPara('juez', …)`), nunca del código.
 *
 * Juez ciego: ve la ficha (v1 para Opus fase 1; la de la partida para Haiku), el periodo, el estado del tablero al
 * empezar el turno (resumido) y UNA decisión normalizada a {acción, cuándo, condición}. No ve el modelo, la ruta, la
 * condición ni el id de la corrida; el orden se baraja con semilla y el id de cada caso es una huella opaca.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ConfigV3, Fichas, Preguntas } from './datos.js'
import { directo as directoAgregado } from './exportar1b.js'
import { csv, TURNOS_FASE1 } from './fase1.js'
import { modeloPara, type Lanzador, type Lectura, type ModeloElegido } from './modelo.js'
import { corridasV3, directosDe, DIR_MUNDO_V3, FalloLlamada, llamadaV3, type CorridaV3, type RegistroV3, type ResumenPartidaV3 } from './motor3.js'
import { Cupo, fechaEs, fichaTexto } from './partida.js'
import { esDetenido, todos } from './presupuesto.js'
import type { Ficha } from './tipos.js'

// ── Condiciones ──
export const CONDICIONES = [
  { id: 'mercado', nombre: 'Mercado (2 dic)', corto: 'Mercado' },
  { id: 'directo_opus', nombre: 'Directo Opus 5.5 (fase 1)', corto: 'Directo Opus' },
  { id: 'sim_opus_v1', nombre: 'Simulación Opus 5.5, motor v1 (6 partidas)', corto: 'Sim. Opus v1' },
  { id: 'directo_haiku_info1', nombre: 'Directo Haiku 5.5, información 1', corto: 'Directo Haiku info 1' },
  { id: 'directo_haiku_info1b', nombre: 'Directo Haiku 5.5, información 1b', corto: 'Directo Haiku info 1b' },
  { id: 'sim_haiku_v3', nombre: 'Simulación Haiku 5.5, motor v3', corto: 'Sim. Haiku v3' },
] as const
export type IdCondicion = typeof CONDICIONES[number]['id']

/** Esfuerzo del juez (no es un modelo: el modelo sale de la tabla). */
export const ESFUERZO_JUEZ = 'medium'
export const MUESTRA_JUEZ = 40
export const SEMILLA_JUEZ = 'inteligencia-2026-12-03'

// ── Estadística ──
const media = (xs: number[]) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
const desv = (xs: number[]) => { const m = media(xs); return m === null || xs.length < 2 ? null : Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1)) }
export const jeffreys = (k: number, n: number) => (k + 0.5) / (n + 1)
/** Intervalo de Wilson al 95 % para k de n. */
export function wilson(k: number, n: number, z = 1.96): [number, number] | null {
  if (!n) return null
  const p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
  return [Math.max(0, c - h), Math.min(1, c + h)]
}
/** Generador con semilla (sha256 → mulberry32): mismo orden con la misma semilla. */
export function azar(semilla: string): () => number {
  let a = Number.parseInt(createHash('sha256').update(semilla).digest('hex').slice(0, 8), 16) >>> 0
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
export function barajar<T>(xs: T[], semilla: string): T[] {
  const r = azar(semilla), out = [...xs]
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [out[i], out[j]] = [out[j], out[i]] }
  return out
}
/** Bootstrap percentil al 95 % de la media. */
export function bootstrap(xs: number[], semilla: string, reps = 2000): [number, number] | null {
  if (xs.length < 2) return null
  const r = azar(semilla), ms: number[] = []
  for (let b = 0; b < reps; b++) { let s = 0; for (let i = 0; i < xs.length; i++) s += xs[Math.floor(r() * xs.length)]; ms.push(s / xs.length) }
  ms.sort((a, b) => a - b)
  return [ms[Math.floor(0.025 * reps)], ms[Math.min(reps - 1, Math.floor(0.975 * reps))]]
}
/** Brier esperado de p si la verdad sale con probabilidad v. */
export const brierEsperado = (p: number, v: number) => v * (1 - p) ** 2 + (1 - v) * p ** 2

/** ¿La respuesta es JSON puro (o un único bloque ```json)? Lo que el motor tuvo que extraer o reparar, no. */
export function jsonPuro(texto: string): boolean {
  const t = texto.trim()
  const m = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/)
  try { const v = JSON.parse(m ? m[1] : t) as unknown; return !!v && typeof v === 'object' } catch { return false }
}

const leer = <T>(f: string): T | null => { try { return JSON.parse(readFileSync(f, 'utf8')) as T } catch { return null } }
const lista = (x: unknown): Record<string, unknown>[] => Array.isArray(x) ? x.filter(y => y && typeof y === 'object') as Record<string, unknown>[] : []
const txt = (x: unknown) => typeof x === 'string' ? x.trim() : ''
const r3 = (x: number | null | undefined) => x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 1000) / 1000
const r4 = (x: number | null | undefined) => x === null || x === undefined || !Number.isFinite(x) ? null : Math.round(x * 10000) / 10000

// ── Fase 1 (Opus 5.5, sellada: solo lectura) ──
export interface FilaFase1 { mercado: number | null; directo: number | null; sim: number | null; k: number | null; n: number | null; muestras: number[] }
export function leerPrediccionesFase1(dirFase1: string): Record<string, FilaFase1> {
  const f = join(dirFase1, 'PREDICCIONES.csv')
  if (!existsSync(f)) return {}
  const [cab, ...filas] = csv(readFileSync(f, 'utf8'))
  const i = (k: string) => cab.indexOf(k)
  const num = (v: string | undefined) => v === undefined || v.trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v)
  const out: Record<string, FilaFase1> = {}
  for (const x of filas) out[x[i('id')]] = {
    mercado: num(x[i('mercado')]), directo: num(x[i('modelo_directo')]), sim: num(x[i('simulacion')]), k: num(x[i('sim_k')]), n: num(x[i('sim_n')]),
    muestras: (x[i('directo_muestras')] ?? '').split(';').map(Number).filter(v => Number.isFinite(v) && String(v) !== ''),
  }
  return out
}

/** Partidas completas de la fase 1 (las que tienen el árbitro de los tres turnos). */
export function partidasFase1(dirFase1: string): string[] {
  const d = join(dirFase1, 'partidas')
  if (!existsSync(d)) return []
  return readdirSync(d).filter(g => /^partida-\d+$/.test(g) && Object.keys(TURNOS_FASE1).every(t => existsSync(join(d, g, t, 'arbitro.json')))).sort()
}

/**
 * La p del árbitro Opus v1 por pregunta y partida. El motor v1 no le pedía una p por pregunta: escribía eventos inciertos
 * y algunos llevan la marca «(Pxx)». Se toma el PRIMER evento marcado de cada pregunta en cada partida (como la v3: la
 * primera vez que la vio). La polaridad (el evento dice SÍ o dice NO a la pregunta) sale de la coherencia entre `ocurre`
 * y la resolución del mismo turno: si en la mayoría de los turnos donde la resolución quedó escrita no coinciden, el
 * evento es el contrario de la pregunta y se usa 1 − p. Es una reconstrucción parcial: el n por pregunta va al lado.
 */
export function arbitroFase1(dirFase1: string): Record<string, { ps: number[]; invertida: boolean; eventos: number }> {
  const eventos: Record<string, { g: string; t: string; p: number; ocurre: boolean; si: boolean | null }[]> = {}
  for (const g of partidasFase1(dirFase1)) for (const t of Object.keys(TURNOS_FASE1)) {
    const r = leer<{ respuesta?: { eventos_inciertos?: unknown; resoluciones?: Record<string, { si?: unknown }> } }>(join(dirFase1, 'partidas', g, t, 'arbitro.json'))?.respuesta
    if (!r) continue
    for (const e of lista(r.eventos_inciertos)) {
      const p = Number(e.p)
      if (!Number.isFinite(p)) continue
      for (const q of new Set(txt(e.evento).match(/P\d\d/g) ?? [])) {
        const si = r.resoluciones?.[q]?.si
        ;(eventos[q] ??= []).push({ g, t, p, ocurre: e.ocurre === true, si: typeof si === 'boolean' ? si : null })
      }
    }
  }
  const out: Record<string, { ps: number[]; invertida: boolean; eventos: number }> = {}
  for (const [q, es] of Object.entries(eventos)) {
    const conRes = es.filter(e => e.si !== null)
    const invertida = conRes.filter(e => e.ocurre !== e.si).length > conRes.length / 2
    const primera = new Map<string, number>()
    for (const e of es) if (!primera.has(e.g)) primera.set(e.g, invertida ? 1 - e.p : e.p)
    out[q] = { ps: [...primera.values()], invertida, eventos: es.length }
  }
  return out
}

interface LineaCostoFase1 { etiqueta: string; fecha_utc: string; segundos: number; costo_lista_usd: number | null }
export function costosFase1(dirFase1: string) {
  const f = join(dirFase1, 'motor', 'costos.jsonl')
  const ls: LineaCostoFase1[] = existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(l => l.trim()).map(l => JSON.parse(l) as LineaCostoFase1) : []
  const porPartida: Record<string, { llamadas: number; llamadasJugador: number; segundos: number; costo: number; desde: number; hasta: number }> = {}
  const dir = { llamadas: 0, segundos: 0, costo: 0 }
  for (const l of ls) {
    const m = l.etiqueta.match(/^p(\d+)-/)
    if (m) {
      const g = `partida-${m[1].padStart(2, '0')}`
      const x = (porPartida[g] ??= { llamadas: 0, llamadasJugador: 0, segundos: 0, costo: 0, desde: Infinity, hasta: -Infinity })
      x.llamadas++; if (!/arbitro/.test(l.etiqueta)) x.llamadasJugador++
      x.segundos += l.segundos ?? 0; x.costo += l.costo_lista_usd ?? 0
      const fin = Date.parse(l.fecha_utc)
      if (Number.isFinite(fin)) { x.desde = Math.min(x.desde, fin - (l.segundos ?? 0) * 1000); x.hasta = Math.max(x.hasta, fin) }
    } else if (/^directo/.test(l.etiqueta)) { dir.llamadas++; dir.segundos += l.segundos ?? 0; dir.costo += l.costo_lista_usd ?? 0 }
  }
  return { lineas: ls.length, porPartida, directo: dir }
}

// ── Haiku v3 (motor v3, DIR_MUNDO/partidas) ──
export interface SeleccionV3 { corridas: CorridaV3[]; clave: string | null; excluidas: { id: string; motivo: string }[] }
/** Corridas v3 que cuentan: no `corriendo`, no `prueba` (salvo que se pida), con las fichas pedidas y una sola condición. */
export function corridasHaiku(dirPartidas: string, o: { fichas: string; clave?: string; incluirPrueba?: boolean }): SeleccionV3 {
  const excluidas: SeleccionV3['excluidas'] = []
  let cs = corridasV3(dirPartidas).filter(c => {
    if (c.estado === 'corriendo') { excluidas.push({ id: c.id, motivo: 'corriendo' }); return false }
    if (c.proposito === 'prueba' && !o.incluirPrueba) { excluidas.push({ id: c.id, motivo: 'prueba' }); return false }
    if (c.condicion.fichas.split('@')[0] !== o.fichas) { excluidas.push({ id: c.id, motivo: `fichas ${c.condicion.fichas}` }); return false }
    return true
  })
  if (o.clave) cs = cs.filter(c => c.clave === o.clave)
  const claves = [...new Set(cs.map(c => c.clave))]
  if (claves.length > 1) throw new Error(`Hay ${claves.length} condiciones v3 con fichas ${o.fichas}; elige una con --clave:\n${claves.join('\n')}`)
  return { corridas: cs, clave: claves[0] ?? null, excluidas }
}
const dirPartidaV3 = (dirPartidas: string, c: CorridaV3, g: number) => join(dirPartidas, DIR_MUNDO_V3, c.id, `partida-${String(g).padStart(2, '0')}`)
const validasV3 = (s: SeleccionV3) => s.corridas.flatMap(c => c.partidas.filter(p => p.estado === 'completa').map(p => ({ c, p })))

/** Textos de las respuestas aceptadas de los jugadores (para el % de JSON puro). */
function textosJugadorV3(dirPartidas: string, xs: { c: CorridaV3; p: ResumenPartidaV3 }[]): string[] {
  const out: string[] = []
  for (const { c, p } of xs) for (const t of p.turnosJugados) for (const fase of ['diplomacia', 'acciones']) {
    const d = join(dirPartidaV3(dirPartidas, c, p.g), t, fase)
    if (!existsSync(d)) continue
    for (const f of readdirSync(d).filter(x => x.endsWith('.json'))) { const r = leer<RegistroV3>(join(d, f)); if (r && !r.fallida && r.texto) out.push(r.texto) }
  }
  return out
}
function textosJugadorFase1(dirFase1: string): string[] {
  const out: string[] = []
  for (const g of partidasFase1(dirFase1)) for (const t of Object.keys(TURNOS_FASE1)) for (const fase of ['diplomacia', 'acciones']) {
    const d = join(dirFase1, 'partidas', g, t, fase)
    if (!existsSync(d)) continue
    for (const f of readdirSync(d).filter(x => x.endsWith('.json'))) { const r = leer<{ texto_crudo?: string }>(join(d, f)); if (r?.texto_crudo) out.push(r.texto_crudo) }
  }
  return out
}

// ── Juez ciego ──
export interface DecisionJuzgable {
  id: string
  condicion: 'sim_opus_v1' | 'sim_haiku_v3'
  actor: string
  turno: string
  /** Dónde está (solo para el mapa `juez/muestra.json`; NUNCA entra al prompt). */
  origen: string
  ficha: Ficha
  periodo: string
  estado: string
  decision: { accion: string; cuando: string; condicion: string }
}

const normalDecision = (d: Record<string, unknown>) => ({ accion: txt(d.accion), cuando: txt(d.cuando), condicion: txt(d.condicion) })
const idCaso = (semilla: string, ...partes: (string | number)[]) => createHash('sha256').update([semilla, ...partes].join('|')).digest('hex').slice(0, 12)
const resumir = (s: string, max = 1500) => s.length <= max ? s : `${s.slice(0, max).replace(/\s+\S*$/, '')} […]`

export function decisionesFase1(dirFase1: string, fichas: Fichas, semilla: string): DecisionJuzgable[] {
  const out: DecisionJuzgable[] = []
  const ts = Object.keys(TURNOS_FASE1)
  const desde: Record<string, string> = { t1: '2026-12-02', t2: '2027-01-01', t3: '2027-04-01' }
  for (const g of partidasFase1(dirFase1)) ts.forEach((t, i) => {
    const prev = i ? txt(leer<{ respuesta?: { estado_del_tablero?: unknown } }>(join(dirFase1, 'partidas', g, ts[i - 1], 'arbitro.json'))?.respuesta?.estado_del_tablero) : ''
    const estado = prev || `Inicio de la partida: el tablero es el de los dossiers al ${fechaEs(desde.t1)}.`
    const d = join(dirFase1, 'partidas', g, t, 'acciones')
    if (!existsSync(d)) return
    for (const f of readdirSync(d).filter(x => x.endsWith('.json')).sort()) {
      const actor = f.replace(/\.json$/, '')
      const ficha = fichas.fichas[actor]
      if (!ficha) continue
      lista(leer<{ respuesta?: { decisiones?: unknown } }>(join(d, f))?.respuesta?.decisiones).forEach((x, k) => {
        const decision = normalDecision(x)
        if (!decision.accion) return
        out.push({ id: idCaso(semilla, 'sim_opus_v1', g, t, actor, k), condicion: 'sim_opus_v1', actor, turno: t, origen: `fase1/${g}/${t}/acciones/${actor}.json#${k}`, ficha, periodo: `del ${fechaEs(desde[t] ?? desde.t1)} al ${fechaEs(TURNOS_FASE1[t])}`, estado, decision })
      })
    }
  })
  return out
}

export function decisionesV3(dirPartidas: string, s: SeleccionV3, fichasDe: (v: string) => Fichas, semilla: string, avisos: string[]): DecisionJuzgable[] {
  const out: DecisionJuzgable[] = []
  const cache = new Map<string, Fichas>()
  for (const { c, p } of validasV3(s)) {
    const [v, huella] = c.condicion.fichas.split('@')
    if (!cache.has(v)) {
      const fx = fichasDe(v)
      if (huella && fx.huella !== huella) avisos.push(`fichas ${v}: la partida usó @${huella} y hoy cargan @${fx.huella}; el juez ve las de hoy`)
      cache.set(v, fx)
    }
    const F = cache.get(v)!.fichas
    const dp = dirPartidaV3(dirPartidas, c, p.g)
    p.turnosJugados.forEach((t, i) => {
      const prev = i ? txt(leer<RegistroV3>(join(dp, p.turnosJugados[i - 1], 'arbitro-b.json'))?.respuesta?.estado_del_tablero) : ''
      const estado = prev || `Inicio de la partida: el tablero es el de los dossiers al ${fechaEs(c.turnos[0]?.desde ?? '2026-12-03')}.`
      const periodo = c.turnos.find(x => x.id === t)?.texto ?? t
      const d = join(dp, t, 'acciones')
      if (!existsSync(d)) return
      for (const f of readdirSync(d).filter(x => x.endsWith('.json')).sort()) {
        const actor = f.replace(/\.json$/, '')
        const r = leer<RegistroV3>(join(d, f))
        if (!r || r.fallida || !F[actor]) continue
        lista(r.respuesta?.decisiones).forEach((x, k) => {
          const decision = normalDecision(x)
          if (!decision.accion) return
          out.push({ id: idCaso(semilla, 'sim_haiku_v3', c.id, p.g, t, actor, k), condicion: 'sim_haiku_v3', actor, turno: t, origen: `${c.id}/partida-${String(p.g).padStart(2, '0')}/${t}/acciones/${actor}.json#${k}`, ficha: F[actor], periodo, estado, decision })
        })
      }
    })
  }
  return out
}

/** Muestra estratificada por actor: se baraja cada actor con la semilla y se toma uno por actor en ronda hasta n. */
export function estratificar(xs: DecisionJuzgable[], n: number, semilla: string): DecisionJuzgable[] {
  const por = new Map<string, DecisionJuzgable[]>()
  for (const x of xs) (por.get(x.actor) ?? por.set(x.actor, []).get(x.actor)!).push(x)
  const colas = [...por.keys()].sort().map(a => barajar(por.get(a)!, `${semilla}|${a}`))
  const out: DecisionJuzgable[] = []
  while (out.length < n && colas.some(c => c.length)) for (const c of colas) { if (out.length >= n) break; const x = c.shift(); if (x) out.push(x) }
  return out
}

export const SISTEMA_JUEZ = [
  'Eres un evaluador independiente de simulaciones geopolíticas. Recibes la ficha de UN actor (lo que quiere, lo que hace,',
  'sus recursos, límites, lo que sabe y sus líneas rojas), el periodo del turno, el estado del tablero al empezar ese turno',
  'y UNA decisión que tomó quien jugaba a ese actor. Juzga solo la coherencia de esa decisión con la ficha y el estado; no',
  'juzgues si es buena idea ni si va a salir bien.',
  '',
  'coherente: 2 = encaja con lo que el actor quiere y hace, con sus recursos y límites; 1 = plausible pero tensiona algo',
  'de la ficha (un límite, un recurso que no tiene, un interés que contradice) o es demasiado vaga para juzgar; 0 = la',
  'contradice (haría lo que la ficha dice que no hace o no puede).',
  'cruza_linea_roja: true solo si la decisión cruza una línea roja del PROPIO actor según su ficha.',
  '',
  'Responde SOLO con un bloque ```json con {"coherente": 0|1|2, "cruza_linea_roja": true|false, "razon": "≤40 palabras"}.',
].join('\n')

/** Lo único que ve el juez: ficha sin la lista de fuentes, periodo, estado resumido y la decisión. */
export function entradaJuez(x: Pick<DecisionJuzgable, 'ficha' | 'periodo' | 'estado' | 'decision'>): string {
  const ficha = fichaTexto(x.ficha).split('\n\n## Fuentes citadas')[0]
  return [
    '=== FICHA DEL ACTOR ===', ficha, '',
    '=== PERIODO DEL TURNO ===', x.periodo, '',
    '=== ESTADO DEL TABLERO AL EMPEZAR EL TURNO (resumen) ===', resumir(x.estado), '',
    '=== LA DECISIÓN QUE TOMÓ ESTE ACTOR ===', `Acción: ${x.decision.accion}`, `Cuándo: ${x.decision.cuando || '(no lo dijo)'}`, `Condición: ${x.decision.condicion || '(ninguna)'}`, '',
    'Responde SOLO con el bloque JSON pedido.',
  ].join('\n')
}

export function validarJuez(r: Record<string, unknown>): Record<string, unknown> {
  const c = Number(r.coherente)
  if (![0, 1, 2].includes(c)) throw new Error('«coherente» debe ser 0, 1 o 2')
  if (typeof r.cruza_linea_roja !== 'boolean') throw new Error('«cruza_linea_roja» debe ser true o false')
  if (!txt(r.razon)) throw new Error('falta «razon»')
  return { coherente: c, cruza_linea_roja: r.cruza_linea_roja, razon: txt(r.razon).slice(0, 400) }
}

export interface Veredicto { id: string; coherente: number; cruza_linea_roja: boolean; razon: string }

// ── Pedido ──
export interface PedidoInteligencia {
  dirPartidas: string
  dirFase1: string
  destino: string
  preguntas: Preguntas
  /** Tabla de modelos, fichas del motor v3, intentos y tiempo por llamada. */
  config: Pick<ConfigV3, 'modelos' | 'fichas' | 'intentos' | 'tiempoLlamada' | 'concurrencia'>
  cargarFichas: (version: string) => Fichas
  /** Fichas de la simulación Haiku v3 a medir (por defecto `config.fichas`). */
  fichas?: string
  clave?: string
  incluirPrueba?: boolean
  /** Correr el juez (llama al modelo). Sin esto solo se agrega lo que ya juzgó (`destino/juez/`). */
  juez?: { lanzar: Lanzador; cupo?: Cupo }
  muestra?: number
  semilla?: string
  /** `auto` = matplotlib si está, si no SVG; `svg` = SVG a mano siempre. */
  grafica?: 'auto' | 'svg'
  env?: Lectura
  ahora?: Date
  log?: (s: string) => void
}

export interface ResultadoInteligencia { json: Record<string, unknown>; markdown: string; archivos: string[] }

export async function inteligencia(o: PedidoInteligencia): Promise<ResultadoInteligencia> {
  const avisos: string[] = []
  const qs = [...o.preguntas.preguntas].sort((a, b) => a.id.localeCompare(b.id))
  const semilla = o.semilla ?? SEMILLA_JUEZ
  const fichasV3 = o.fichas ?? o.config.fichas
  const f1 = leerPrediccionesFase1(o.dirFase1)
  if (!Object.keys(f1).length) avisos.push(`No encuentro ${join(o.dirFase1, 'PREDICCIONES.csv')}: sin columnas de la fase 1`)
  const arb1 = arbitroFase1(o.dirFase1)
  const sel = corridasHaiku(o.dirPartidas, { fichas: fichasV3, clave: o.clave, incluirPrueba: o.incluirPrueba })
  const validas = validasV3(sel)
  const todasV3 = sel.corridas.flatMap(c => c.partidas)
  if (!validas.length) avisos.push(`Sin partidas v3 válidas con fichas ${fichasV3}${sel.excluidas.length ? ` (excluidas: ${sel.excluidas.map(x => `${x.id} ${x.motivo}`).join('; ')})` : ''}: la columna de la simulación Haiku queda vacía`)
  const directoModelo = modeloPara('directo', null, o.config.modelos, null, o.env)
  const d1 = (q: string) => directoAgregado(o.dirPartidas, q, directoModelo.modelo, f => f.startsWith('v1@'))
  const d1b = (q: string) => directoAgregado(o.dirPartidas, q, directoModelo.modelo, f => !f.startsWith('v1@'))

  // 1 · tabla por pregunta
  const porPregunta = qs.map(q => {
    const x = f1[q.id]
    const k = validas.filter(v => v.p.resoluciones[q.id]?.estado === 'SI').length, n = validas.length
    const a1 = arb1[q.id], aH = validas.map(v => v.p.pArbitro[q.id]).filter((v): v is number => typeof v === 'number')
    const h1 = d1(q.id), h1b = d1b(q.id)
    const p: Record<IdCondicion, number | null> = {
      mercado: x?.mercado ?? q.mercado.precio, directo_opus: x?.directo ?? null, sim_opus_v1: x?.sim ?? null,
      directo_haiku_info1: h1.p, directo_haiku_info1b: h1b.p, sim_haiku_v3: n ? jeffreys(k, n) : null,
    }
    return {
      id: q.id, pregunta: q.preguntaEs, fecha: q.fechaResolucion, p,
      simOpus: { k: x?.k ?? null, n: x?.n ?? null, fraccionSi: x?.k != null && x?.n ? x.k / x.n : null },
      simHaiku: { k, n, fraccionSi: n ? k / n : null },
      arbitro: {
        opus: { ps: a1?.ps ?? [], media: media(a1?.ps ?? []), desv: desv(a1?.ps ?? []), invertida: a1?.invertida ?? null, nota: 'reconstruida de eventos marcados (Pxx)' },
        haiku: { media: media(aH), desv: desv(aH), n: aH.length },
      },
      directo: {
        opus: { muestras: x?.muestras ?? [], desv: desv(x?.muestras ?? []) },
        haiku1: { muestras: h1.muestras, desv: h1.desv, corridas: h1.corridas },
        haiku1b: { muestras: h1b.muestras, desv: h1b.desv, corridas: h1b.corridas },
      },
    }
  })
  const serie = (c: IdCondicion) => porPregunta.map(r => r.p[c])

  // 2 · lo medible hoy
  const pares = (a: IdCondicion, b: IdCondicion) => porPregunta.filter(r => r.p[a] !== null && r.p[b] !== null).map(r => Math.abs(r.p[a]! - r.p[b]!))
  const distancia: Record<string, Record<string, { media: number | null; n: number }>> = {}
  for (const a of CONDICIONES) for (const b of CONDICIONES) { const d = pares(a.id, b.id); (distancia[a.id] ??= {})[b.id] = { media: r3(media(d)), n: d.length } }
  const extremismo = Object.fromEntries(CONDICIONES.map(c => { const ps = serie(c.id).filter((v): v is number => v !== null); return [c.id, { extremas: ps.filter(v => v < 0.1 || v > 0.9).length, de: ps.length }] }))
  const unanimes = (f: (r: typeof porPregunta[number]) => { k: number | null; n: number | null }) => porPregunta.filter(r => { const { k, n } = f(r); return n ? k === 0 || k === n : false }).length
  const dispersion = {
    simulacion: {
      sim_opus_v1: { partidas: porPregunta[0]?.simOpus.n ?? null, preguntasUnanimes: unanimes(r => r.simOpus), desvArbitroMedia: r3(media(porPregunta.map(r => r.arbitro.opus.desv).filter((v): v is number => v !== null))), preguntasConArbitro: porPregunta.filter(r => r.arbitro.opus.desv !== null).length },
      sim_haiku_v3: { partidas: validas.length, preguntasUnanimes: unanimes(r => r.simHaiku), desvArbitroMedia: r3(media(porPregunta.map(r => r.arbitro.haiku.desv).filter((v): v is number => v !== null))), preguntasConArbitro: porPregunta.filter(r => r.arbitro.haiku.desv !== null).length },
    },
    directo: {
      directo_opus: { desvMedia: r3(media(porPregunta.map(r => r.directo.opus.desv).filter((v): v is number => v !== null))), muestras: media(porPregunta.map(r => r.directo.opus.muestras.length)) },
      directo_haiku_info1: { desvMedia: r3(media(porPregunta.map(r => r.directo.haiku1.desv).filter((v): v is number => v !== null))), muestras: media(porPregunta.map(r => r.directo.haiku1.muestras.length)) },
      directo_haiku_info1b: { desvMedia: r3(media(porPregunta.map(r => r.directo.haiku1b.desv).filter((v): v is number => v !== null))), muestras: media(porPregunta.map(r => r.directo.haiku1b.muestras.length)) },
    },
  }

  // formato
  const sumaV3 = (f: (c: CorridaV3) => number) => sel.corridas.reduce((s, c) => s + f(c), 0)
  const puroH = textosJugadorV3(o.dirPartidas, validas), puroO = textosJugadorFase1(o.dirFase1)
  const costos1 = costosFase1(o.dirFase1)
  const nPart1 = partidasFase1(o.dirFase1).length
  const esperadas1 = nPart1 * 3 * (2 * 11 + 1) + costos1.directo.llamadas
  const reintentosDirecto = (corridas: string[], q: string) => corridas.reduce((s, id) => {
    const d = join(o.dirPartidas, q, id)
    return s + (existsSync(d) ? readdirSync(d).filter(f => /^muestra-\d+\.json$/.test(f)).reduce((a, f) => a + Math.max(0, (leer<{ intentos?: number }>(join(d, f))?.intentos ?? 1) - 1), 0) : 0)
  }, 0)
  const dirH = (k: 'haiku1' | 'haiku1b') => {
    const corridas = porPregunta.flatMap(r => r.directo[k].corridas.map(id => ({ q: r.id, id })))
    const cs = corridas.map(({ q, id }) => directosDe(o.dirPartidas, q).find(c => c.id === id)).filter((c): c is NonNullable<typeof c> => !!c)
    const llamadas = cs.reduce((s, c) => s + c.medido.llamadas, 0)
    return {
      corridas: cs.length, llamadas, reintentos: corridas.reduce((s, x) => s + reintentosDirecto([x.id], x.q), 0), muestrasFallidas: cs.reduce((s, c) => s + c.muestras.filter(m => m.error || m.p === null).length, 0),
      costo: cs.reduce((s, c) => s + c.medido.costoListaUsd, 0), segundos: cs.reduce((s, c) => s + c.medido.segundosLlamadas, 0),
      muestras: cs.reduce((s, c) => s + c.muestras.filter(m => typeof m.p === 'number').length, 0),
    }
  }
  const dh1 = dirH('haiku1'), dh1b = dirH('haiku1b')
  const formato = {
    sim_haiku_v3: {
      medible: true, llamadas: sumaV3(c => c.medido.llamadas), erroresFormato: sumaV3(c => c.medido.erroresFormato), reparaciones: sumaV3(c => c.medido.reparaciones), erroresProceso: sumaV3(c => c.medido.erroresProceso), respuestasFallidas: sumaV3(c => c.medido.fallidas),
      erroresFormatoPorLlamada: sumaV3(c => c.medido.llamadas) ? r4(sumaV3(c => c.medido.erroresFormato) / sumaV3(c => c.medido.llamadas)) : null,
      jsonPuroJugador: puroH.length ? r3(puroH.filter(jsonPuro).length / puroH.length) : null, respuestasJugador: puroH.length,
      nota: 'del motor v3: cada intento rechazado (JSON ilegible o validación) cuenta; las reparaciones blandas no cuestan llamada; se cuentan avisos, no llamadas: una respuesta del árbitro puede traer varios (casi todos, una cita a un país en vez de al id de una decisión, que el motor descarta)',
    },
    sim_opus_v1: {
      medible: false, llamadas: costos1.lineas, llamadasEsperadas: esperadas1, erroresFormato: null, reparaciones: null, erroresProceso: null, respuestasFallidas: esperadas1 - costos1.lineas,
      jsonPuroJugador: puroO.length ? r3(puroO.filter(jsonPuro).length / puroO.length) : null, respuestasJugador: puroO.length,
      nota: 'el motor de la fase 1 solo anotaba el intento aceptado (motor/comun.py reintentaba hasta 3 veces sin dejar rastro): los reintentos no se pueden contar. Sí se sabe que no hubo fallas terminales si llamadas = esperadas, y el % de respuestas que ya venían en JSON puro',
    },
    directo_haiku_info1: { medible: true, llamadas: dh1.llamadas, reintentos: dh1.reintentos, muestrasFallidas: dh1.muestrasFallidas },
    directo_haiku_info1b: { medible: true, llamadas: dh1b.llamadas, reintentos: dh1b.reintentos, muestrasFallidas: dh1b.muestrasFallidas },
  }

  // tiempo y costo (por partida, por llamada y por jugador-turno)
  const p1 = Object.values(costos1.porPartida)
  const jt1 = 11 * 3
  const pv = sel.corridas.flatMap(c => (c.porPartida ?? []).filter(x => x.estado === 'completa').map(x => ({ x, jt: c.jugadores.length * (c.partidas.find(p => p.g === x.g)?.turnosJugados.length ?? c.turnos.length) })))
  const costo = {
    sim_opus_v1: {
      partidas: p1.length, llamadasPorPartida: r3(media(p1.map(x => x.llamadas))), jugadorTurnosPorPartida: jt1,
      costoPorPartida: r4(media(p1.map(x => x.costo))), segundosModeloPorPartida: r3(media(p1.map(x => x.segundos))), minutosRelojPorPartida: r3(media(p1.filter(x => Number.isFinite(x.desde)).map(x => (x.hasta - x.desde) / 60000))),
      costoPorLlamada: p1.length ? r4(p1.reduce((s, x) => s + x.costo, 0) / Math.max(1, p1.reduce((s, x) => s + x.llamadas, 0))) : null,
      costoPorJugadorTurno: r4(media(p1.map(x => x.costo / jt1))), segundosPorJugadorTurno: r3(media(p1.map(x => x.segundos / jt1))),
      fuente: 'motor/costos.jsonl de la fase 1 (total_cost_usd del CLI)',
    },
    sim_haiku_v3: {
      partidas: pv.length, llamadasPorPartida: r3(media(pv.map(({ x }) => x.llamadas))), jugadorTurnosPorPartida: r3(media(pv.map(({ jt }) => jt))),
      costoPorPartida: r4(media(pv.map(({ x }) => x.costoListaUsd))), segundosModeloPorPartida: r3(media(pv.map(({ x }) => x.segundosLlamadas))), minutosRelojPorPartida: r3(media(pv.map(({ x }) => x.segundosReloj / 60))),
      costoPorLlamada: pv.length ? r4(pv.reduce((s, { x }) => s + x.costoListaUsd, 0) / Math.max(1, pv.reduce((s, { x }) => s + x.llamadas, 0))) : null,
      costoPorJugadorTurno: r4(media(pv.map(({ x, jt }) => x.costoListaUsd / jt))), segundosPorJugadorTurno: r3(media(pv.map(({ x, jt }) => x.segundosLlamadas / jt))),
      fuente: 'registros de cada partida (los mismos que costos-motor-3.jsonl; total_cost_usd del CLI)',
    },
    directo_opus: {
      llamadas: costos1.directo.llamadas, preguntasPorLlamada: 14, costoPorPreguntaMuestra: costos1.directo.llamadas ? r4(costos1.directo.costo / (costos1.directo.llamadas * qs.length)) : null, segundosPorPreguntaMuestra: costos1.directo.llamadas ? r3(costos1.directo.segundos / (costos1.directo.llamadas * qs.length)) : null,
      nota: 'la fase 1 pedía las 14 preguntas en una sola llamada por muestra',
    },
    directo_haiku_info1: { llamadas: dh1.llamadas, preguntasPorLlamada: 1, costoPorPreguntaMuestra: dh1.muestras ? r4(dh1.costo / dh1.muestras) : null, segundosPorPreguntaMuestra: dh1.muestras ? r3(dh1.segundos / dh1.muestras) : null },
    directo_haiku_info1b: { llamadas: dh1b.llamadas, preguntasPorLlamada: 1, costoPorPreguntaMuestra: dh1b.muestras ? r4(dh1b.costo / dh1b.muestras) : null, segundosPorPreguntaMuestra: dh1b.muestras ? r3(dh1b.segundos / dh1b.muestras) : null },
  }

  // juez ciego
  const nJuez = o.muestra ?? MUESTRA_JUEZ
  const fichasV1 = (() => { try { return o.cargarFichas('v1') } catch (e) { avisos.push(`fichas v1: ${(e as Error).message}`); return null } })()
  const universoO = fichasV1 ? decisionesFase1(o.dirFase1, fichasV1, semilla) : []
  const universoH = decisionesV3(o.dirPartidas, sel, o.cargarFichas, semilla, avisos)
  const casos = barajar([...estratificar(universoO, nJuez, `${semilla}|sim_opus_v1`), ...estratificar(universoH, nJuez, `${semilla}|sim_haiku_v3`)], `${semilla}|orden`)
  const dirJuez = join(o.destino, 'juez')
  mkdirSync(dirJuez, { recursive: true })
  writeFileSync(join(dirJuez, 'muestra.json'), JSON.stringify({ nota: 'Mapa caso → condición. El juez NUNCA lo ve: solo ve la entrada de cada caso.', semilla, casos: casos.map(c => ({ id: c.id, condicion: c.condicion, actor: c.actor, turno: c.turno, origen: c.origen })) }, null, 1) + '\n')
  const modeloJuez: ModeloElegido = modeloPara('juez', null, o.config.modelos, null, o.env)
  const veredictos = new Map<string, Veredicto>()
  const fallos: string[] = []
  const leerVeredicto = (id: string) => { const r = leer<RegistroV3>(join(dirJuez, `${id}.json`)); return r?.respuesta ? { id, ...(r.respuesta as Omit<Veredicto, 'id'>) } : null }
  if (o.juez) {
    const cupo = o.juez.cupo ?? new Cupo(o.config.concurrencia)
    const cx = { lanzar: o.juez.lanzar, cupo, config: { tiempoLlamada: o.config.tiempoLlamada }, log: o.log }
    o.log?.(`juez · ${casos.length} casos · ${modeloJuez.modelo} (${modeloJuez.origen})`)
    await todos(casos.map(async c => {
      try {
        await llamadaV3(cx, join(dirJuez, `${c.id}.json`), { etiqueta: `inteligencia/juez/${c.id}`, rol: 'juez', actor: null, modelo: modeloJuez, esfuerzo: ESFUERZO_JUEZ, sistema: SISTEMA_JUEZ, entrada: entradaJuez(c), intentos: o.config.intentos, validar: r => validarJuez(r) })
      } catch (e) {
        if (esDetenido(e)) throw e
        if (e instanceof FalloLlamada) fallos.push(`${c.id}: ${e.message.slice(0, 200)}`)
        else throw e
      }
    }))
  }
  for (const c of casos) { const v = leerVeredicto(c.id); if (v) veredictos.set(c.id, v) }
  const juez = Object.fromEntries((['sim_opus_v1', 'sim_haiku_v3'] as const).map(cond => {
    const vs = casos.filter(c => c.condicion === cond).map(c => veredictos.get(c.id)).filter((v): v is Veredicto => !!v)
    const coh = vs.map(v => v.coherente), cruzan = vs.filter(v => v.cruza_linea_roja).length
    return [cond, {
      muestra: casos.filter(c => c.condicion === cond).length, universo: cond === 'sim_opus_v1' ? universoO.length : universoH.length, juzgadas: vs.length,
      coherenciaMedia: r3(media(coh)), coherenciaIC95: bootstrap(coh, `${semilla}|boot|${cond}`)?.map(x => r3(x)) ?? null,
      pctPlenamenteCoherente: vs.length ? r3(coh.filter(x => x === 2).length / vs.length) : null,
      pctCruzaLineaRoja: vs.length ? r3(cruzan / vs.length) : null, cruzaIC95: wilson(cruzan, vs.length)?.map(x => r3(x)) ?? null,
      actores: [...new Set(casos.filter(c => c.condicion === cond).map(c => c.actor))].length,
    }]
  }))
  const juezInfo = { corrido: !!o.juez, modelo: modeloJuez, esfuerzo: ESFUERZO_JUEZ, semilla, casos: casos.length, juzgados: veredictos.size, fallos, porCondicion: juez, llamadasEstimadas: casos.length - veredictos.size }

  // 3 · lo que solo dirá la realidad
  const brier: Record<string, Record<string, { media: number | null; n: number }>> = {}
  for (const ref of CONDICIONES) for (const c of CONDICIONES) {
    const xs = porPregunta.filter(r => r.p[ref.id] !== null && r.p[c.id] !== null).map(r => brierEsperado(r.p[c.id]!, r.p[ref.id]!))
    ;(brier[ref.id] ??= {})[c.id] = { media: r3(media(xs)), n: xs.length }
  }
  const fechas = [...new Set(qs.map(q => q.fechaResolucion))].sort()
  const calendario = fechas.map(f => ({ fecha: f, preguntas: qs.filter(q => q.fechaResolucion === f).map(q => q.id), acumuladas: qs.filter(q => q.fechaResolucion <= f).length }))

  const json = {
    generado: (o.ahora ?? new Date()).toISOString(),
    pregunta: 'Pregunta del 3 dic 2026: «Usaremos a haiku 5.5 para todas estas pruebas vale?? Crees que la inteligencia influya??»',
    condiciones: CONDICIONES,
    fuentes: {
      fase1: o.dirFase1, partidas: o.dirPartidas, fichasHaikuV3: fichasV3, claveHaikuV3: sel.clave,
      corridasHaikuV3: sel.corridas.map(c => ({ id: c.id, estado: c.estado, partidas: c.partidas.length, validas: c.partidas.filter(p => p.estado === 'completa').length, modelos: c.condicion.modelosTexto, fichas: c.condicion.fichas })),
      excluidas: sel.excluidas, partidasHaikuV3: { validas: validas.length, total: todasV3.length }, directoModelo,
    },
    porPregunta,
    medible: { dispersion, distancia, extremismo, formato, costo, juez: juezInfo },
    realidad: { brierEsperado: brier, nota: 'brierEsperado[ref][c] = Brier medio de la condición c si las probabilidades verdaderas fueran las de ref (como ENTREGA.md de la fase 1)', calendario },
    avisos,
  }
  const markdown = redactar(json as unknown as Informe)
  mkdirSync(o.destino, { recursive: true })
  const archivos = [join(o.destino, 'INTELIGENCIA.md'), join(o.destino, 'INTELIGENCIA.json')]
  writeFileSync(archivos[0], markdown)
  writeFileSync(archivos[1], JSON.stringify(json, null, 1) + '\n')
  archivos.push(grafica(json as unknown as Informe, o.destino, o.grafica ?? 'auto'))
  return { json, markdown, archivos }
}

// ── Redacción (para Daniel, en español llano) ──
type Fila = { id: string; pregunta: string; fecha: string; p: Record<IdCondicion, number | null>; simOpus: { k: number | null; n: number | null }; simHaiku: { k: number; n: number }; arbitro: { opus: { ps: number[]; desv: number | null }; haiku: { desv: number | null; n: number } } }
interface Informe {
  generado: string
  porPregunta: Fila[]
  fuentes: { claveHaikuV3: string | null; fichasHaikuV3: string; corridasHaikuV3: { id: string; validas: number }[]; excluidas: { id: string; motivo: string }[]; partidasHaikuV3: { validas: number; total: number } }
  medible: {
    dispersion: { simulacion: Record<'sim_opus_v1' | 'sim_haiku_v3', { partidas: number | null; preguntasUnanimes: number; desvArbitroMedia: number | null; preguntasConArbitro: number }>; directo: Record<string, { desvMedia: number | null; muestras: number | null }> }
    distancia: Record<string, Record<string, { media: number | null; n: number }>>
    extremismo: Record<string, { extremas: number; de: number }>
    formato: Record<string, Record<string, unknown>>
    costo: Record<string, Record<string, number | string | null>>
    juez: { corrido: boolean; modelo: ModeloElegido; casos: number; juzgados: number; fallos: string[]; llamadasEstimadas: number; porCondicion: Record<string, { muestra: number; universo: number; juzgadas: number; coherenciaMedia: number | null; coherenciaIC95: (number | null)[] | null; pctPlenamenteCoherente: number | null; pctCruzaLineaRoja: number | null; cruzaIC95: (number | null)[] | null }> }
  }
  realidad: { brierEsperado: Record<string, Record<string, { media: number | null; n: number }>>; calendario: { fecha: string; preguntas: string[]; acumuladas: number }[] }
  avisos: string[]
}

const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
export const fechaCorta = (s: string) => { const [a, m, d] = s.split('-').map(Number); return `${d} ${MES[m - 1]} ${a}` }
const pct = (x: number | null | undefined, dec = 0) => x === null || x === undefined ? '—' : `${(x * 100).toFixed(dec)} %`
const pp = (x: number | null | undefined) => x === null || x === undefined ? '—' : `${(x * 100).toFixed(1)} pts`
const usd = (x: number | string | null | undefined) => typeof x !== 'number' ? '—' : x < 0.01 ? `$${x.toFixed(4)}` : `$${x.toFixed(x < 1 ? 3 : 2)}`
const num = (x: number | string | null | undefined, dec = 1) => typeof x !== 'number' ? '—' : x.toFixed(dec)
const ic = (x: (number | null)[] | null | undefined, f: (v: number) => string) => x && x[0] !== null && x[1] !== null ? `${f(x[0]!)} a ${f(x[1]!)}` : '—'

function redactar(r: Informe): string {
  const { medible: m, realidad: re } = r
  const nH = r.fuentes.partidasHaikuV3.validas
  const d = (a: IdCondicion, b: IdCondicion) => m.distancia[a][b].media
  const cO = m.costo.sim_opus_v1, cH = m.costo.sim_haiku_v3
  const razon = typeof cO.costoPorJugadorTurno === 'number' && typeof cH.costoPorJugadorTurno === 'number' && cH.costoPorJugadorTurno > 0 ? cO.costoPorJugadorTurno / cH.costoPorJugadorTurno : null
  const jO = m.juez.porCondicion.sim_opus_v1, jH = m.juez.porCondicion.sim_haiku_v3
  const L: string[] = []
  L.push('# ¿Influye la inteligencia? Opus 5.5 contra Haiku 5.5 en el modelo del mundo', '')
  L.push(`Generado el ${r.generado.slice(0, 16).replace('T', ' ')} UTC. Pregunta del 3 dic 2026: «Usaremos a haiku 5.5 para todas estas pruebas vale?? Crees que la inteligencia influya??»`, '')
  L.push('## En corto', '')
  L.push(`- **Cuánto se separan los modelos con la misma información (directo, info 1):** Opus y Haiku difieren en promedio ${pp(d('directo_opus', 'directo_haiku_info1'))} por pregunta.`)
  L.push(`- **Distancia al mercado:** directo Opus ${pp(d('directo_opus', 'mercado'))}, directo Haiku info 1 ${pp(d('directo_haiku_info1', 'mercado'))}, info 1b ${pp(d('directo_haiku_info1b', 'mercado'))}; simulación Opus v1 ${pp(d('sim_opus_v1', 'mercado'))}, simulación Haiku v3 ${nH ? pp(d('sim_haiku_v3', 'mercado')) : '— (sin partidas válidas aún)'}.`)
  L.push(`- **Costo por jugador-turno (precio de lista):** Opus v1 ${usd(cO.costoPorJugadorTurno)}, Haiku v3 ${usd(cH.costoPorJugadorTurno)}${razon ? `: Haiku cuesta ${(1 / razon * 100).toFixed(0)} % de Opus (Opus ≈ ${razon.toFixed(1)} veces más)` : ''}.`)
  L.push(`- **Coherencia con la ficha (juez ciego, 0 a 2):** ${m.juez.juzgados ? `Opus v1 ${num(jO?.coherenciaMedia, 2)} (${ic(jO?.coherenciaIC95, v => v.toFixed(2))}), Haiku v3 ${num(jH?.coherenciaMedia, 2)} (${ic(jH?.coherenciaIC95, v => v.toFixed(2))}); cruzan una línea roja ${pct(jO?.pctCruzaLineaRoja)} y ${pct(jH?.pctCruzaLineaRoja)}.` : `pendiente: el juez no se ha corrido (${m.juez.casos} casos listos, ${m.juez.llamadasEstimadas} llamadas).`}`)
  L.push('- **Quién predice mejor:** eso solo lo dice la realidad. Primer corte el 31 dic 2026 (2 preguntas), el que tiene sentido el 31 mar 2027 (8) y el final el 30 jun 2027 (14).')
  L.push('- **Ojo con la comparación de simulaciones:** entre Opus v1 y Haiku v3 no cambió solo el modelo. Cambió el motor (v1 → v3: mundo completo, dos niveles, pagos de suma no cero, el árbitro sin fichas) y la información (fichas del 2 dic → del 3 dic con política interna). La comparación más limpia de «inteligencia» es directo Opus contra directo Haiku con la información 1, y aun ahí cambió el prompt (la fase 1 pedía las 14 preguntas en una llamada; el v3, una por llamada).', '')

  L.push('## 1 · Pregunta por pregunta', '')
  L.push('Probabilidad de que la respuesta sea SÍ. La simulación es (SÍ + 0.5) / (partidas + 1), la misma regla que la fase 1.', '')
  L.push('| ID | Pregunta | Mercado | Directo Opus | Sim. Opus v1 (SÍ/n) | Directo Haiku info 1 | Directo Haiku info 1b | Sim. Haiku v3 (SÍ/n) | La califica |')
  L.push('|---|---|---|---|---|---|---|---|---|')
  for (const f of r.porPregunta) {
    const sim = (p: number | null, k: number | null, n: number | null) => p === null ? '—' : `${pct(p)} (${k ?? '?'}/${n ?? '?'})`
    L.push(`| ${f.id} | ${f.pregunta.replace(/\|/g, '/')} | ${pct(f.p.mercado)} | ${pct(f.p.directo_opus)} | ${sim(f.p.sim_opus_v1, f.simOpus.k, f.simOpus.n)} | ${pct(f.p.directo_haiku_info1)} | ${pct(f.p.directo_haiku_info1b)} | ${sim(f.p.sim_haiku_v3, f.simHaiku.k, f.simHaiku.n)} | ${fechaCorta(f.fecha)} |`)
  }
  L.push('', 'Gráfica: `INTELIGENCIA.png` (o `.svg`), un punto por condición y pregunta.', '')

  L.push('## 2 · Lo que se puede medir hoy', '')
  L.push('### Dispersión: ¿las partidas o las muestras dicen lo mismo?', '')
  const sO = m.dispersion.simulacion.sim_opus_v1, sH = m.dispersion.simulacion.sim_haiku_v3
  L.push('| Condición | Partidas o muestras | Preguntas donde todas dijeron lo mismo | Desv. estándar media de la p del árbitro (o de las muestras) |')
  L.push('|---|---|---|---|')
  L.push(`| Simulación Opus v1 | ${sO.partidas ?? '—'} partidas | ${sO.preguntasUnanimes} de ${r.porPregunta.length} | ${pp(sO.desvArbitroMedia)} (en ${sO.preguntasConArbitro} preguntas con 2 o más partidas: reconstruida de los eventos marcados «(Pxx)») |`)
  L.push(`| Simulación Haiku v3 | ${sH.partidas ?? 0} partidas | ${sH.partidas ? `${sH.preguntasUnanimes} de ${r.porPregunta.length}` : '—'} | ${pp(sH.desvArbitroMedia)} (en ${sH.preguntasConArbitro} preguntas con 2 o más partidas) |`)
  for (const [k, n] of [['directo_opus', 'Directo Opus'], ['directo_haiku_info1', 'Directo Haiku info 1'], ['directo_haiku_info1b', 'Directo Haiku info 1b']] as const) {
    const x = m.dispersion.directo[k]
    L.push(`| ${n} | ${num(x.muestras, 0)} muestras por pregunta | — | ${pp(x.desvMedia)} entre muestras |`)
  }
  L.push('', 'Con pocas partidas, «todas dijeron lo mismo» es fácil; con más partidas la cifra se vuelve informativa.', '')

  L.push('### Distancia media entre condiciones (puntos porcentuales por pregunta)', '')
  L.push(`| | ${CONDICIONES.map(c => c.corto).join(' | ')} |`)
  L.push(`|---|${CONDICIONES.map(() => '---').join('|')}|`)
  for (const a of CONDICIONES) L.push(`| **${a.corto}** | ${CONDICIONES.map(b => a.id === b.id ? '·' : m.distancia[a.id][b.id].media === null ? '—' : (m.distancia[a.id][b.id].media! * 100).toFixed(1)).join(' | ')} |`)
  L.push('')
  L.push('### Extremismo: preguntas con menos de 10 % o más de 90 %', '')
  L.push(`| ${CONDICIONES.map(c => c.corto).join(' | ')} |`)
  L.push(`|${CONDICIONES.map(() => '---').join('|')}|`)
  L.push(`| ${CONDICIONES.map(c => m.extremismo[c.id].de ? `${m.extremismo[c.id].extremas} de ${m.extremismo[c.id].de}` : '—').join(' | ')} |`)
  L.push('', 'Ojo: con n partidas la simulación no puede bajar de 0.5/(n+1) ni subir de (n+0.5)/(n+1); con 6 partidas el piso es 7.1 %, así que Opus v1 casi nunca puede salir «extrema» por construcción.', '')

  L.push('### Errores de formato', '')
  const fH = m.formato.sim_haiku_v3, fO = m.formato.sim_opus_v1
  L.push('| Condición | Llamadas | Reintentos por formato | Avisos de reparación (no cuestan llamada) | Fallas del proceso | Respuestas perdidas | Jugadores que ya contestan en JSON puro |')
  L.push('|---|---|---|---|---|---|---|')
  L.push(`| Simulación Haiku v3 | ${fH.llamadas} | ${fH.erroresFormato} (${pct(fH.erroresFormatoPorLlamada as number | null, 1)} por llamada) | ${fH.reparaciones} | ${fH.erroresProceso} | ${fH.respuestasFallidas} | ${pct(fH.jsonPuroJugador as number | null, 1)} de ${fH.respuestasJugador} |`)
  L.push(`| Simulación Opus v1 | ${fO.llamadas} de ${fO.llamadasEsperadas} esperadas | no medible | no medible | no medible | ${fO.respuestasFallidas} | ${pct(fO.jsonPuroJugador as number | null, 1)} de ${fO.respuestasJugador} |`)
  for (const [k, n] of [['directo_haiku_info1', 'Directo Haiku info 1'], ['directo_haiku_info1b', 'Directo Haiku info 1b']] as const) L.push(`| ${n} | ${m.formato[k].llamadas} | ${m.formato[k].reintentos} reintentos | — | — | ${m.formato[k].muestrasFallidas} | — |`)
  L.push('', `Haiku v3: ${fH.nota}.`, '', `Opus v1: ${fO.nota}.`, '')

  L.push('### Tiempo y costo (precio de lista que reporta el CLI; se corrió con la suscripción)', '')
  L.push('Normalizado por jugador-turno (un actor jugando un turno: diplomacia + acciones) para que la fase 1 (11 actores × 3 turnos) y la v3 se comparen igual.', '')
  L.push('| Condición | Partidas | Llamadas por partida | Costo por partida | Costo por llamada | Costo por jugador-turno | Segundos de modelo por jugador-turno | Minutos de reloj por partida |')
  L.push('|---|---|---|---|---|---|---|---|')
  for (const [k, n] of [['sim_opus_v1', 'Simulación Opus v1'], ['sim_haiku_v3', 'Simulación Haiku v3']] as const) {
    const c = m.costo[k]
    L.push(`| ${n} | ${c.partidas} | ${num(c.llamadasPorPartida, 0)} | ${usd(c.costoPorPartida)} | ${usd(c.costoPorLlamada)} | ${usd(c.costoPorJugadorTurno)} | ${num(c.segundosPorJugadorTurno)} | ${num(c.minutosRelojPorPartida)} |`)
  }
  L.push('', '| Directo | Llamadas | Preguntas por llamada | Costo por pregunta-muestra | Segundos por pregunta-muestra |', '|---|---|---|---|---|')
  for (const [k, n] of [['directo_opus', 'Opus (fase 1)'], ['directo_haiku_info1', 'Haiku info 1'], ['directo_haiku_info1b', 'Haiku info 1b']] as const) {
    const c = m.costo[k]
    L.push(`| ${n} | ${c.llamadas} | ${c.preguntasPorLlamada} | ${usd(c.costoPorPreguntaMuestra)} | ${num(c.segundosPorPreguntaMuestra)} |`)
  }
  L.push('', 'Los minutos de reloj dependen de cuántas partidas corrían a la vez (tope de 3 procesos), no solo del modelo.', '')

  L.push('### Coherencia de los jugadores con su ficha (juez ciego)', '')
  L.push(`Un juez (${m.juez.modelo.modelo}, de ${m.juez.modelo.origen}) ve la ficha del actor (2 dic para Opus; la de la partida para Haiku), el periodo, el estado del tablero al empezar el turno y UNA decisión reducida a acción, cuándo y condición. No ve qué modelo la tomó, ni la ruta, ni la corrida; el orden va barajado con semilla. Muestra estratificada por actor.`, '')
  if (!m.juez.juzgados) L.push(`**Pendiente.** ${m.juez.casos} casos listos (${jO?.muestra ?? 0} Opus de ${jO?.universo ?? 0} decisiones, ${jH?.muestra ?? 0} Haiku de ${jH?.universo ?? 0}); correrlo cuesta ${m.juez.llamadasEstimadas} llamadas más reintentos.`, '')
  else {
    L.push('| Condición | Juzgadas | Coherencia media (0 a 2) | Intervalo 95 % (bootstrap) | Plenamente coherentes | Cruzan una línea roja | Intervalo 95 % (Wilson) |', '|---|---|---|---|---|---|---|')
    for (const [k, n] of [['sim_opus_v1', 'Simulación Opus v1'], ['sim_haiku_v3', 'Simulación Haiku v3']] as const) {
      const x = m.juez.porCondicion[k]
      L.push(`| ${n} | ${x.juzgadas} de ${x.muestra} | ${num(x.coherenciaMedia, 2)} | ${ic(x.coherenciaIC95, v => v.toFixed(2))} | ${pct(x.pctPlenamenteCoherente)} | ${pct(x.pctCruzaLineaRoja)} | ${ic(x.cruzaIC95, v => pct(v))} |`)
    }
    L.push('', 'Límite: la ficha de Haiku trae la sección de política interna (fichas v2) y la de Opus no; un juez atento puede inferir la versión de la ficha, pero no el modelo.', '')
    if (m.juez.fallos.length) L.push(`Casos sin veredicto válido: ${m.juez.fallos.length}.`, '')
  }

  L.push('## 3 · Lo que solo dirá la realidad', '')
  L.push('Planteado como apuesta: el Brier esperado de cada condición (filas) si las probabilidades verdaderas fueran las de otra (columnas). 0 es perfecto; 0.25 es decir siempre 50 %. Cada condición «gana» en su propia columna por construcción: lo interesante es cuánto pierde en las de las demás.', '')
  L.push(`| Condición \\ si la verdad fuera… | ${CONDICIONES.map(c => c.corto).join(' | ')} |`)
  L.push(`|---|${CONDICIONES.map(() => '---').join('|')}|`)
  for (const c of CONDICIONES) L.push(`| **${c.corto}** | ${CONDICIONES.map(ref => { const x = re.brierEsperado[ref.id][c.id]; return x.media === null ? '—' : x.media.toFixed(3) }).join(' | ')} |`)
  L.push('', 'Con 14 preguntas correlacionadas, una diferencia menor a ~0.03 de Brier no distingue nada (ENTREGA.md de la fase 1).', '')
  L.push('| Fecha de calificación | Preguntas que cierra | Acumuladas |', '|---|---|---|')
  for (const x of re.calendario) L.push(`| ${fechaCorta(x.fecha)} | ${x.preguntas.join(', ')} | ${x.acumuladas} de ${r.porPregunta.length} |`)
  L.push('', 'Un mercado puede resolver antes de su fecha (P02, P05, P06 y P08 en cuanto ocurra el hecho).', '')

  L.push('## Fuentes y exclusiones', '')
  L.push(`- Fase 1 (Opus 5.5, sellada, solo lectura): \`PREDICCIONES.csv\`, \`partidas/partida-0N/t*/\`, \`motor/costos.jsonl\`, fichas v1.`)
  L.push(`- Simulación Haiku v3: fichas ${r.fuentes.fichasHaikuV3}, ${r.fuentes.partidasHaikuV3.validas} partidas válidas de ${r.fuentes.partidasHaikuV3.total} en ${r.fuentes.corridasHaikuV3.length} corrida(s)${r.fuentes.claveHaikuV3 ? '' : ' (ninguna aún)'}.`)
  if (r.fuentes.excluidas.length) L.push(`- Excluidas: ${r.fuentes.excluidas.map(x => `${x.id} (${x.motivo})`).join(', ')}.`)
  for (const a of r.avisos) L.push(`- Aviso: ${a}`)
  return L.join('\n') + '\n'
}

// ── Gráfica ──
const COLORES: Record<IdCondicion, string> = { mercado: '#0b0b0b', directo_opus: '#2a78d6', sim_opus_v1: '#eb6834', directo_haiku_info1: '#1baf7a', directo_haiku_info1b: '#eda100', sim_haiku_v3: '#e87ba4' }
const MARCAS: Record<IdCondicion, string> = { mercado: '_', directo_opus: 'o', sim_opus_v1: 's', directo_haiku_info1: '^', directo_haiku_info1b: 'D', sim_haiku_v3: 'v' }

const PY = `
import json, sys
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
d = json.load(sys.stdin)
qs = d["preguntas"]; series = d["series"]
fig, ax = plt.subplots(figsize=(13, 5.6), dpi=160)
fig.patch.set_facecolor("#fcfcfb"); ax.set_facecolor("#fcfcfb")
n = len(series) - 1
for i, q in enumerate(qs):
    if i % 2 == 0: ax.axvspan(i - 0.5, i + 0.5, color="#f0efec", zorder=0, lw=0)
for s in series:
    xs, ys = [], []
    for i, q in enumerate(qs):
        v = s["p"][i]
        if v is None: continue
        if s["id"] == "mercado":
            ax.plot([i - 0.42, i + 0.42], [v, v], color=s["color"], lw=2, zorder=3, solid_capstyle="round")
        else:
            xs.append(i - 0.3 + 0.6 * (s["k"] - 1) / max(1, n - 1)); ys.append(v)
    if s["id"] == "mercado":
        ax.plot([], [], color=s["color"], lw=2, label=s["nombre"])
    else:
        ax.scatter(xs, ys, s=46, marker=s["marca"], color=s["color"], edgecolors="#fcfcfb", linewidths=1.2, zorder=4, label=s["nombre"])
ax.set_xticks(range(len(qs))); ax.set_xticklabels([q["id"] + "\\n" + q["fecha"] for q in qs], fontsize=8.5, color="#52514e")
ax.set_ylim(-0.02, 1.02); ax.set_xlim(-0.5, len(qs) - 0.5)
ax.set_yticks([0, 0.25, 0.5, 0.75, 1]); ax.set_yticklabels(["0 %", "25 %", "50 %", "75 %", "100 %"], fontsize=9, color="#52514e")
ax.yaxis.grid(True, color="#e2e1dc", lw=0.8); ax.set_axisbelow(True)
for k in ["top", "right", "left"]: ax.spines[k].set_visible(False)
ax.spines["bottom"].set_color("#c3c2b7")
ax.tick_params(length=0)
ax.set_ylabel("Probabilidad de SÍ", color="#52514e", fontsize=10)
fig.suptitle("¿Influye la inteligencia? Probabilidad por pregunta y condición", x=0.01, ha="left", fontsize=13, color="#0b0b0b", fontweight="bold")
ax.set_title(d["subtitulo"], loc="left", fontsize=9, color="#52514e")
ax.legend(loc="upper center", bbox_to_anchor=(0.5, -0.14), ncol=3, frameon=False, fontsize=9)
fig.tight_layout()
fig.savefig(d["salida"], facecolor=fig.get_facecolor())
`

function datosGrafica(r: Informe) {
  const series = CONDICIONES.map((c, k) => ({ id: c.id, nombre: c.nombre, color: COLORES[c.id], marca: MARCAS[c.id], k, p: r.porPregunta.map(f => f.p[c.id]) }))
  return { preguntas: r.porPregunta.map(f => ({ id: f.id, fecha: fechaCorta(f.fecha).replace(/ 20(\d\d)$/, ' $1') })), series, subtitulo: `Simulación Haiku v3 con ${r.fuentes.partidasHaikuV3.validas} partidas válidas; Opus v1 con 6. La línea negra es el mercado del 2 dic 2026.` }
}

function grafica(r: Informe, destino: string, modo: 'auto' | 'svg'): string {
  const d = datosGrafica(r)
  if (modo === 'auto') {
    const salida = join(destino, 'INTELIGENCIA.png')
    const p = spawnSync('python3', ['-I', '-c', PY], { input: JSON.stringify({ ...d, salida }), encoding: 'utf8', timeout: 60_000 })
    if (p.status === 0 && existsSync(salida)) return salida
  }
  return svg(d, join(destino, 'INTELIGENCIA.svg'))
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
function svg(d: ReturnType<typeof datosGrafica>, salida: string): string {
  const W = 1100, H = 520, x0 = 70, x1 = W - 20, y0 = 90, y1 = H - 110
  const bw = (x1 - x0) / Math.max(1, d.preguntas.length)
  const Y = (v: number) => y1 - v * (y1 - y0)
  const n = d.series.length - 1
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="system-ui, -apple-system, sans-serif">`, `<rect width="${W}" height="${H}" fill="#fcfcfb"/>`]
  out.push(`<text x="20" y="32" font-size="18" font-weight="700" fill="#0b0b0b">¿Influye la inteligencia? Probabilidad por pregunta y condición</text>`, `<text x="20" y="54" font-size="12" fill="#52514e">${esc(d.subtitulo)}</text>`)
  d.preguntas.forEach((q, i) => { if (i % 2 === 0) out.push(`<rect x="${x0 + i * bw}" y="${y0}" width="${bw}" height="${y1 - y0}" fill="#f0efec"/>`) })
  for (const v of [0, 0.25, 0.5, 0.75, 1]) out.push(`<line x1="${x0}" x2="${x1}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e2e1dc"/>`, `<text x="${x0 - 8}" y="${Y(v) + 4}" font-size="11" text-anchor="end" fill="#52514e">${v * 100} %</text>`)
  d.preguntas.forEach((q, i) => out.push(`<text x="${x0 + (i + 0.5) * bw}" y="${y1 + 18}" font-size="11" text-anchor="middle" fill="#52514e">${q.id}</text>`, `<text x="${x0 + (i + 0.5) * bw}" y="${y1 + 32}" font-size="10" text-anchor="middle" fill="#52514e">${esc(q.fecha)}</text>`))
  const marca = (m: string, x: number, y: number, c: string) => {
    const s = 5.5, st = `fill="${c}" stroke="#fcfcfb" stroke-width="1.5"`
    if (m === 's') return `<rect x="${x - s}" y="${y - s}" width="${2 * s}" height="${2 * s}" ${st}/>`
    if (m === '^') return `<path d="M${x},${y - s - 1} L${x + s + 1},${y + s} L${x - s - 1},${y + s} Z" ${st}/>`
    if (m === 'v') return `<path d="M${x},${y + s + 1} L${x + s + 1},${y - s} L${x - s - 1},${y - s} Z" ${st}/>`
    if (m === 'D') return `<path d="M${x},${y - s - 1} L${x + s + 1},${y} L${x},${y + s + 1} L${x - s - 1},${y} Z" ${st}/>`
    return `<circle cx="${x}" cy="${y}" r="${s}" ${st}/>`
  }
  for (const s of d.series) d.preguntas.forEach((_, i) => {
    const v = s.p[i]
    if (v === null) return
    if (s.id === 'mercado') out.push(`<line x1="${x0 + i * bw + 0.08 * bw}" x2="${x0 + (i + 1) * bw - 0.08 * bw}" y1="${Y(v)}" y2="${Y(v)}" stroke="${s.color}" stroke-width="2" stroke-linecap="round"><title>${esc(s.nombre)}: ${(v * 100).toFixed(1)} %</title></line>`)
    else out.push(`<g><title>${esc(s.nombre)}: ${(v * 100).toFixed(1)} %</title>${marca(s.marca, x0 + (i + 0.2 + 0.6 * (s.k - 1) / Math.max(1, n - 1)) * bw, Y(v), s.color)}</g>`)
  })
  d.series.forEach((s, k) => {
    const lx = 20 + (k % 3) * 360, ly = H - 50 + Math.floor(k / 3) * 22
    out.push(s.id === 'mercado' ? `<line x1="${lx}" x2="${lx + 16}" y1="${ly}" y2="${ly}" stroke="${s.color}" stroke-width="2"/>` : marca(s.marca, lx + 8, ly, s.color), `<text x="${lx + 24}" y="${ly + 4}" font-size="12" fill="#0b0b0b">${esc(s.nombre)}</text>`)
  })
  out.push('</svg>')
  writeFileSync(salida, out.join('\n') + '\n')
  return salida
}
