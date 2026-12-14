/**
 * Exporta la fase 1b (3 dic 2026): `PREDICCIONES-1b.csv` con las MISMAS columnas que el `PREDICCIONES.csv` sellado de
 * la fase 1 (mercado = precio de `preguntas/<v>.json`) más columnas extra, y `METRICAS-1b.json` por pregunta y global
 * (dispersión entre partidas, errores de formato, segundos y costo por partida, llamadas y auditorías). Solo LEE las
 * corridas (`DIR_MUNDO/partidas`) y, para el volumen del mercado, el CSV sellado de la fase 1; escribe en `--destino`.
 *
 * Columnas base: `simulacion` = la simulación v3, `modelo_directo` = el directo de la tabla de modelos con la
 * información 1b (fichas ≠ v1) si existe, si no con la información 1. Extra: `simulacion_v3` ((k+0.5)/(n+1)),
 * `arbitro_p_media` (la p del árbitro antes de dados, media entre partidas), `directo_haiku_info1` y
 * `directo_haiku_info1b` (el directo con fichas v1 y con las de la fase 1b; el nombre de la columna es el del encargo:
 * el modelo real va en METRICAS-1b.json).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ConfigV3, Preguntas } from './datos.js'
import { csv } from './fase1.js'
import { modeloPara, type Lectura } from './modelo.js'
import { corridasV3, directosDe, type CorridaV3 } from './motor3.js'
import type { Corrida } from './partida.js'

export const COLUMNAS_FASE1 = ['id', 'pregunta', 'pregunta_original', 'fecha_resolucion', 'teatro', 'actores', 'mercado', 'modelo_directo', 'simulacion', 'sim_k', 'sim_n', 'sim_frecuencia', 'directo_muestras', 'mercado_bid', 'mercado_ask', 'mercado_volumen_usd', 'mercado_liquidez_baja', 'url_mercado', 'mercado_capturado_utc'] as const
export const COLUMNAS_EXTRA = ['simulacion_v3', 'arbitro_p_media', 'directo_haiku_info1', 'directo_haiku_info1b'] as const

const r4 = (x: number | null | undefined) => x === null || x === undefined || !Number.isFinite(x) ? '' : String(Math.round(x * 10000) / 10000)
const celda = (v: string) => /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
const media = (xs: number[]) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
const desv = (xs: number[]) => { const m = media(xs); return m === null || xs.length < 2 ? null : Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1)) }

export interface PedidoExportar {
  dirPartidas: string
  destino: string
  preguntas: Preguntas
  config: ConfigV3
  /** Versión de fichas de la simulación v3 a exportar (por defecto la de `motores/v3.json`). */
  fichas?: string
  /** Si hay varias condiciones v3 con esas fichas, cuál (la clave completa). */
  clave?: string
  incluirPrueba?: boolean
  /** `PREDICCIONES.csv` sellado de la fase 1 (solo se lee el volumen del mercado). */
  csvFase1?: string
  env?: Lectura
  ahora?: Date
}

/** Directo agregado por pregunta (media de las muestras de todas las corridas completas de esa condición). También lo
 *  usa `inteligencia.ts`. */
export function directo(dirPartidas: string, qid: string, modelo: string, fichas: (f: string) => boolean): { p: number | null; muestras: number[]; corridas: string[]; desv: number | null; fichas: string[] } {
  const cs = directosDe(dirPartidas, qid).filter(c => c.estado !== 'corriendo' && c.condicion.modelo === modelo && c.condicion.prompts.startsWith('v3@') && fichas(c.condicion.fichas))
  const muestras = cs.flatMap((c: Corrida) => c.muestras.map(m => m.p).filter((x): x is number => typeof x === 'number'))
  return { p: media(muestras), muestras, corridas: cs.map(c => c.id), desv: desv(muestras), fichas: [...new Set(cs.map(c => c.condicion.fichas))] }
}

export function exportar1b(o: PedidoExportar): { csv: string; metricas: Record<string, unknown>; archivos: string[] } {
  const fichasV = o.fichas ?? o.config.fichas
  let cs = corridasV3(o.dirPartidas).filter(c => c.estado !== 'corriendo' && c.condicion.fichas.split('@')[0] === fichasV && (o.incluirPrueba || c.proposito !== 'prueba'))
  if (o.clave) cs = cs.filter(c => c.clave === o.clave)
  const claves = [...new Set(cs.map(c => c.clave))]
  if (claves.length > 1) throw new Error(`Hay ${claves.length} condiciones v3 con fichas ${fichasV}; elige una con --clave:\n${claves.join('\n')}`)
  const directoModelo = modeloPara('directo', null, o.config.modelos, null, o.env)
  const volumen: Record<string, string> = {}
  if (o.csvFase1 && existsSync(o.csvFase1)) {
    const [cab, ...filas] = csv(readFileSync(o.csvFase1, 'utf8'))
    const iid = cab.indexOf('id'), iv = cab.indexOf('mercado_volumen_usd')
    if (iid >= 0 && iv >= 0) for (const f of filas) volumen[f[iid]] = f[iv] ?? ''
  }
  const partidas = cs.flatMap(c => c.partidas.map(p => ({ c, p })))
  const validas = partidas.filter(x => x.p.estado === 'completa')
  const filas: string[][] = []
  const porPregunta: Record<string, unknown> = {}
  for (const q of o.preguntas.preguntas) {
    const k = validas.filter(x => x.p.resoluciones[q.id]?.estado === 'SI').length
    const n = validas.length
    const ps = validas.map(x => x.p.pArbitro[q.id]).filter((v): v is number => typeof v === 'number')
    const sim = n ? (k + 0.5) / (n + 1) : null
    const d1 = directo(o.dirPartidas, q.id, directoModelo.modelo, f => f.startsWith('v1@'))
    const d1b = directo(o.dirPartidas, q.id, directoModelo.modelo, f => !f.startsWith('v1@'))
    const dir = d1b.p !== null ? d1b : d1
    const fila: Record<string, string> = {
      id: q.id, pregunta: q.preguntaEs, pregunta_original: q.preguntaOriginal, fecha_resolucion: q.fechaResolucion, teatro: q.teatro, actores: q.actores.join(';'),
      mercado: String(q.mercado.precio), modelo_directo: r4(dir.p), simulacion: r4(sim), sim_k: n ? String(k) : '', sim_n: n ? String(n) : '', sim_frecuencia: n ? r4(k / n) : '',
      directo_muestras: dir.muestras.map(x => String(x)).join(';'), mercado_bid: q.mercado.bid === null ? '' : String(q.mercado.bid), mercado_ask: q.mercado.ask === null ? '' : String(q.mercado.ask),
      mercado_volumen_usd: volumen[q.id] ?? '', mercado_liquidez_baja: q.mercado.liquidezBaja ? '1' : '0', url_mercado: q.url, mercado_capturado_utc: q.mercado.capturado ?? '',
      simulacion_v3: r4(sim), arbitro_p_media: r4(media(ps)), directo_haiku_info1: r4(d1.p), directo_haiku_info1b: r4(d1b.p),
    }
    filas.push([...COLUMNAS_FASE1, ...COLUMNAS_EXTRA].map(c => fila[c] ?? ''))
    const turnos: Record<string, number> = {}
    for (const x of validas) { const t = x.p.resoluciones[q.id]?.turno; if (t) turnos[t] = (turnos[t] ?? 0) + 1 }
    porPregunta[q.id] = {
      mercado: q.mercado.precio, fechaResolucion: q.fechaResolucion,
      simulacion: { k, n, p: sim, fraccionSi: n ? k / n : null, turnoDecidida: turnos },
      arbitro: { media: media(ps), desv: desv(ps), n: ps.length, minimo: ps.length ? Math.min(...ps) : null, maximo: ps.length ? Math.max(...ps) : null },
      directo: { modelo: directoModelo.modelo, info1: { p: d1.p, desv: d1.desv, n: d1.muestras.length, corridas: d1.corridas, fichas: d1.fichas }, info1b: { p: d1b.p, desv: d1b.desv, n: d1b.muestras.length, corridas: d1b.corridas, fichas: d1b.fichas } },
    }
  }
  const suma = (f: (c: CorridaV3) => number) => cs.reduce((s, c) => s + f(c), 0)
  const pp = cs.flatMap(c => c.porPartida ?? [])
  const pv = pp.filter(x => x.estado === 'completa')
  const aud = {
    abstencionesConvertidas: suma(c => c.auditoria.abstencionesConvertidas), hechosSinDecision: suma(c => c.auditoria.hechosSinDecision), hechosSoloDeclaracion: suma(c => c.auditoria.hechosSoloDeclaracion),
    desenlacesMultiActor: suma(c => c.auditoria.pagos.multiActor), sumaCero: suma(c => c.auditoria.pagos.sumaCero), ganarGanar: suma(c => c.auditoria.pagos.ganarGanar), perderPerder: suma(c => c.auditoria.pagos.perderPerder), mixto: suma(c => c.auditoria.pagos.mixto),
    faltasJugador: suma(c => c.auditoria.faltasJugador.length), rechazosArbitro: suma(c => c.auditoria.rechazosArbitro.length), rechazosJugador: suma(c => c.auditoria.rechazosJugador.length), fugas: suma(c => c.auditoria.fugas.length),
  }
  const metricas = {
    generado: (o.ahora ?? new Date()).toISOString(),
    nota: 'Fase 1b del modelo del mundo: simulación del motor v3 (mundo completo, dos niveles, pagos de suma no cero) y modelo directo de la tabla de modelos. Mercado = precio de preguntas/' + o.preguntas.version + '.json.',
    condicion: { clave: claves[0] ?? null, fichas: fichasV, corridas: cs.map(c => ({ id: c.id, proposito: c.proposito, estado: c.estado, partidas: c.partidas.length, modelos: c.condicion.modelosTexto })), directoModelo },
    porPregunta,
    global: {
      partidas: partidas.length, validas: validas.length, invalidas: partidas.length - validas.length,
      llamadas: suma(c => c.medido.llamadas), reintentos: suma(c => c.medido.reintentos), tokens: suma(c => c.medido.tokens), costoListaUsd: Math.round(suma(c => c.medido.costoListaUsd) * 100) / 100,
      erroresFormato: suma(c => c.medido.erroresFormato), reparaciones: suma(c => c.medido.reparaciones), erroresProceso: suma(c => c.medido.erroresProceso), llamadasFallidas: suma(c => c.medido.fallidas),
      porPartida: {
        llamadas: media(pv.map(x => x.llamadas)), segundosLlamadas: media(pv.map(x => x.segundosLlamadas)), segundosReloj: media(pv.map(x => x.segundosReloj)),
        tokens: media(pv.map(x => x.tokens)), costoListaUsd: media(pv.map(x => x.costoListaUsd)), erroresFormato: media(pv.map(x => x.erroresFormato)), reparaciones: media(pv.map(x => x.reparaciones)),
      },
      erroresFormatoPorLlamada: suma(c => c.medido.llamadas) ? suma(c => c.medido.erroresFormato) / suma(c => c.medido.llamadas) : null,
      auditoria: { ...aud, pctSumaCero: aud.desenlacesMultiActor ? Math.round(1000 * aud.sumaCero / aud.desenlacesMultiActor) / 10 : null },
      dispersion: {
        desvArbitroMedia: media(Object.values(porPregunta).map(x => (x as { arbitro: { desv: number | null } }).arbitro.desv).filter((v): v is number => v !== null)),
        nota: 'desv = desviación estándar entre partidas de la p del árbitro (primera vez que vio la pregunta, antes de dados); fraccionSi = partidas que dijeron SÍ / partidas válidas',
      },
    },
    partidas: pp,
  }
  const texto = [[...COLUMNAS_FASE1, ...COLUMNAS_EXTRA], ...filas].map(f => f.map(celda).join(',')).join('\n') + '\n'
  mkdirSync(o.destino, { recursive: true })
  const archivos = [join(o.destino, 'PREDICCIONES-1b.csv'), join(o.destino, 'METRICAS-1b.json')]
  writeFileSync(archivos[0], texto)
  writeFileSync(archivos[1], JSON.stringify(metricas, null, 1) + '\n')
  return { csv: texto, metricas, archivos }
}
