/**
 * Motor v3 (3 dic 2026): el mundo completo, en dos niveles y con pagos de suma no cero. Brief:
 * `docs/builds/2026-12-02-modelo-del-mundo/motor-3/BRIEF.md`. Daniel: «¿es un juego de suma cero, o múltiples factores
 * influyen como la economía y la política de cada país?».
 *
 * 1. MUNDO COMPLETO. Los 11 actores juegan juntos y UNA partida adjudica las 14 preguntas, cada una en el turno de su
 *    fecha (calendario de `motores/v3.json`). Cada partida completa aporta una muestra a cada pregunta.
 * 2. EL DADO DECIDE LA EJECUCIÓN, NUNCA LA INTENCIÓN (de v2, más estricto y re-verificado en `motor3.test.ts`). Los
 *    dados los tira `tirar` (motor2.ts): una abstención nunca se tira; una acción solo puede fallar ella misma; un
 *    dependiente solo se tira si su disparador ocurrió. Además en v3: un evento del mundo cuyo SUJETO es un jugador
 *    (el texto empieza por él) se rechaza, y un hecho de la crónica que empieza por un jugador, o que le atribuye algo,
 *    necesita una ACCIÓN suya ejecutada o fallida (o su declaración): una abstención no justifica ningún hecho. La
 *    auditoría lo cuenta: `abstencionesConvertidas` (debe ser 0) y `hechosSinDecision`.
 * 3. EL ÁRBITRO NO VE FICHAS. Perfil público, estado público (incluido el estado interno público de cada país que
 *    lleva el motor) y los actos. `fugasDeFichas` revisa también las viñetas de `interno`.
 * 4. DOS NIVELES. Cada jugador ve su ficha entera (con `interno`, si la ficha lo trae) y su estado interno vigente.
 *    Cada decisión trae `costo_interno` (quién se opone en casa y cuánto) y `para_el_estado` / `para_el_gobierno`; sin
 *    `costo_interno` se rechaza y vuelve al jugador. El árbitro pone `efectos` a cada decisión (si se ejecuta y si
 *    falla) y a cada evento (si ocurre): por actor, [seguridad, economía, respaldo_interno] en −3..+3. El motor aplica
 *    el que toque según el dado y lleva el marcador (`pagos.json`); la crónica actualiza el estado interno público.
 * 5. SUMA NO CERO. El motor nunca normaliza ni fuerza que los pagos sumen cero; la auditoría mide qué fracción de
 *    desenlaces con dos o más actores fue de suma cero, y cuántos fueron ganar-ganar y perder-perder.
 * 6. ROBUSTO CON HAIKU. JSON reparado (bloque sin cerrar, comas colgantes, saltos de línea en cadenas, respuesta
 *    cortada) y reintentos con el motivo; cada registro cuenta errores de formato y reparaciones; cada partida, sus
 *    llamadas, segundos, tokens y costo a precio de lista. Un jugador que no contesta tras sus intentos juega ese
 *    turno sin decisiones (queda en la auditoría); un árbitro que no contesta invalida la partida.
 * 7. THROUGHPUT. El tope de procesos `claude` sigue siendo duro (`config.json → concurrencia`, máx. 3): un cupo
 *    compartido por varias partidas en vuelo (`partida.enVuelo`), para que el cupo no quede vacío mientras un árbitro
 *    piensa. Reanudable sin repetir llamadas: cada llamada queda en su archivo y una partida terminada (completa o
 *    inválida) no se vuelve a jugar.
 */
import { randomBytes } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { EJES_PAGO, etiqueta, rellenar, type Config, type ConfigV3, type Fichas, type Preguntas, type Prompts } from './datos.js'
import { jeffreys, normal } from './fase1.js'
import { extraerJson, llamarClaude, modeloPara, entornoCasa, type Lanzador, type Lectura, type ModeloElegido } from './modelo.js'
import {
  adjudicacionDe, claveV2, decisionesDe, decisionesTexto, fugasDeFichas, jugadasTexto, modelosTexto, modelosV2, nombrados, perfilPublico,
  preguntasTexto, semillaDados, tirar, turnoDeCierre, validarAdjudicacion, validarCronica,
  type AuditoriaV2, type CondicionV2, type Decision, type Desenlace, type ModelosV2, type Resultado,
} from './motor2.js'
import { correrCorrida, Cupo, dados as dadosDe, dossiersTexto, escribir, fechaEs, fichaTexto, leerJson, validarDiplomacia, type Condicion, type Corrida, type Registro, type TurnoDef } from './partida.js'
import { Detenido, esDetenido, todos, type Presupuesto } from './presupuesto.js'
import type { Ficha, Pregunta } from './tipos.js'

const lista = (xs: unknown): Record<string, unknown>[] => Array.isArray(xs) ? xs.filter(x => x && typeof x === 'object' && !Array.isArray(x)) as Record<string, unknown>[] : []
const texto = (v: unknown) => typeof v === 'string' ? v.trim() : ''
const obj = (v: unknown): Record<string, unknown> | null => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null
/** Aviso de formato: una reparación del motor sobre la respuesta (cuenta en `reparaciones`). */
const FORMATO = 'formato: '

// ── JSON robusto ──
/**
 * El JSON de la respuesta, reparando lo que Haiku suele romper. Primero el extractor estricto de v2; si falla, en orden:
 * bloque ```json sin cerrar, del primer «{» en adelante, saltos de línea crudos dentro de cadenas, comas colgantes y,
 * si la respuesta vino cortada, se corta en la última coma completa y se cierran llaves y corchetes. Devuelve qué
 * reparó (cada reparación cuenta como error de formato reparado).
 */
export function repararJson(t: string): { valor: Record<string, unknown>; reparaciones: string[] } {
  try { return { valor: extraerJson(t), reparaciones: [] } } catch { /* a reparar */ }
  const rep: string[] = []
  const bloque = t.match(/```(?:json)?\s*([\s\S]*?)(?:```|$)/)
  let c = bloque ? bloque[1] : t
  const i = c.indexOf('{')
  if (i < 0) throw new Error('la respuesta no trae un objeto JSON')
  c = c.slice(i)
  if (bloque && !/```(?:json)?[\s\S]*?```/.test(t)) rep.push('bloque ```json sin cerrar')
  const ultimo = c.lastIndexOf('}')
  const intentar = (s: string): Record<string, unknown> | null => {
    try { const v = JSON.parse(s) as unknown; return obj(v) } catch { return null }
  }
  // 1 · recorte al último «}» (texto después del JSON)
  if (ultimo > 0) { const v = intentar(c.slice(0, ultimo + 1)); if (v) { rep.push('texto alrededor del JSON'); return { valor: v, reparaciones: rep } } }
  // 2 · caracteres de control crudos dentro de cadenas
  let dentro = false, esc = false, s = ''
  for (const ch of c) {
    if (dentro) {
      if (esc) { esc = false; s += ch; continue }
      if (ch === '\\') { esc = true; s += ch; continue }
      if (ch === '"') { dentro = false; s += ch; continue }
      if (ch === '\n') { s += '\\n'; continue }
      if (ch === '\r') continue
      if (ch === '\t') { s += '\\t'; continue }
      s += ch
    } else { if (ch === '"') dentro = true; s += ch }
  }
  if (s !== c) rep.push('saltos de línea crudos dentro de cadenas')
  // 3 · comas colgantes
  const sinComas = s.replace(/,(\s*[}\]])/g, '$1')
  if (sinComas !== s) rep.push('comas colgantes')
  s = sinComas
  const u = s.lastIndexOf('}')
  if (u > 0) { const v = intentar(s.slice(0, u + 1)); if (v) return { valor: v, reparaciones: rep } }
  { const v = intentar(s); if (v) return { valor: v, reparaciones: rep } }
  // 4 · respuesta cortada: cortar en la última coma de nivel ≥ 1 y cerrar lo abierto en ese punto
  const pila: string[] = []
  const cortes: { en: number; pila: string }[] = []
  dentro = false; esc = false
  for (let k = 0; k < s.length; k++) {
    const ch = s[k]
    if (dentro) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') dentro = false; continue }
    if (ch === '"') dentro = true
    else if (ch === '{' || ch === '[') pila.push(ch === '{' ? '}' : ']')
    else if (ch === '}' || ch === ']') pila.pop()
    else if (ch === ',' && pila.length) cortes.push({ en: k, pila: pila.join('') })
  }
  for (let k = cortes.length - 1; k >= 0 && k >= cortes.length - 40; k--) {
    const cierre = cortes[k].pila.split('').reverse().join('')
    const v = intentar((s.slice(0, cortes[k].en) + cierre).replace(/,(\s*[}\]])/g, '$1'))
    if (v) { rep.push('respuesta cortada: se cerró en el último elemento completo'); return { valor: v, reparaciones: rep } }
  }
  throw new Error('JSON ilegible aun reparado')
}

// ── Llamada con conteo de formato ──
export interface RegistroV3 extends Registro {
  /** Intentos rechazados por formato (JSON ilegible o validación que no pasó): cada uno costó un reintento. */
  erroresFormato: number
  /** Lo que el motor reparó en la respuesta aceptada (JSON y normalizaciones blandas). */
  reparaciones: string[]
  /** Intentos que fallaron por el proceso (error del CLI, corte por tiempo). */
  erroresProceso: number
  /** El jugador no contestó tras sus intentos: juega el turno sin decisiones. */
  fallida?: boolean
}

export interface OpcionesV3 {
  etiqueta: string
  rol: Registro['rol']
  actor?: string | null
  modelo: ModeloElegido
  esfuerzo: string | null
  sistema: string
  entrada: string
  intentos: number
  validar: (r: Record<string, unknown>, avisos: string[]) => Record<string, unknown>
}
export interface CtxLlamadaV3 { lanzar: Lanzador; cupo: Cupo; config: Pick<ConfigV3, 'tiempoLlamada'>; log?: (s: string) => void; ahora?: () => Date }

export class FalloLlamada extends Error {
  constructor(mensaje: string, readonly medido: Omit<RegistroV3, 'respuesta' | 'texto' | 'avisos'>) { super(mensaje); this.name = 'FalloLlamada' }
}

/**
 * Una llamada con caché en disco, reparación de JSON y reintentos que llevan el motivo del rechazo. Segundos, tokens y
 * costo del registro SUMAN todos los intentos. Un `Detenido` (presupuesto o límite) sale tal cual.
 */
export async function llamadaV3(cx: CtxLlamadaV3, archivo: string, o: OpcionesV3): Promise<RegistroV3> {
  if (existsSync(archivo)) return leerJson<RegistroV3>(archivo)
  const rechazos: string[] = []
  let ultimo = '', erroresFormato = 0, erroresProceso = 0, seg = 0, tokens = 0, costo = 0
  let s: Awaited<ReturnType<typeof llamarClaude>> | null = null
  const medido = (i: number) => ({
    etiqueta: o.etiqueta, rol: o.rol, actor: o.actor ?? null, modeloPedido: o.modelo.modelo, modeloOrigen: o.modelo.origen, modeloEfectivo: s?.modeloEfectivo ?? null,
    apiKeySource: s?.apiKeySource ?? null, herramientas: s?.herramientas ?? null, versionCli: s?.version ?? null, esfuerzo: o.esfuerzo, fecha: (cx.ahora?.() ?? new Date()).toISOString(),
    segundos: Math.round(seg * 10) / 10, tokens, costoListaUsd: Math.round(costo * 1e6) / 1e6, intentos: i, ...(rechazos.length ? { rechazos } : {}), erroresFormato, erroresProceso, reparaciones: [] as string[],
  })
  for (let i = 1; i <= o.intentos; i++) {
    const entrada = ultimo ? `${o.entrada}\n\n=== TU RESPUESTA ANTERIOR FUE RECHAZADA POR EL MOTOR ===\n${ultimo}\nCorrígela y responde de nuevo SOLO con el bloque JSON pedido.` : o.entrada
    s = await cx.cupo.con(() => llamarClaude(cx.lanzar, { modelo: o.modelo.modelo, esfuerzo: o.esfuerzo, sistema: o.sistema, entrada, tiempoMs: cx.config.tiempoLlamada * 1000, etiqueta: o.etiqueta, rol: o.rol, actor: o.actor ?? null }))
    seg += s.ms / 1000; tokens += s.tokens; costo += s.costoListaUsd ?? 0
    if (s.error) {
      erroresProceso++
      ultimo = `el proceso falló: ${s.error.slice(0, 300)}`
      rechazos.push(ultimo)
      cx.log?.(`${o.etiqueta} · intento ${i}: ${ultimo.slice(0, 160)}`)
      continue
    }
    const avisos: string[] = []
    try {
      const { valor, reparaciones } = repararJson(s.final)
      const respuesta = o.validar(valor, avisos)
      const reg: RegistroV3 = { ...medido(i), reparaciones: [...reparaciones, ...avisos.filter(a => a.startsWith(FORMATO)).map(a => a.slice(FORMATO.length))], avisos: avisos.filter(a => !a.startsWith(FORMATO)), respuesta, texto: s.final }
      escribir(archivo, reg)
      cx.log?.(`${o.etiqueta} · ${reg.segundos}s · ${s.modeloEfectivo ?? 'modelo sin reportar'}${reg.reparaciones.length ? ` · reparado (${reg.reparaciones.length})` : ''}${i > 1 ? ` · intento ${i}` : ''}`)
      return reg
    } catch (e) {
      if (esDetenido(e)) throw e
      erroresFormato++
      ultimo = (e as Error).message
      rechazos.push(ultimo.slice(0, 500))
      cx.log?.(`${o.etiqueta} · intento ${i} rechazado: ${ultimo.slice(0, 200)}`)
    }
  }
  throw new FalloLlamada(`${o.etiqueta}: ${ultimo}`, medido(o.intentos))
}

// ── Sujeto de un texto ──
/** Palabras que pueden ir antes del sujeto («Las fuerzas de…», «El gobierno de…»). */
const ANTES_DEL_SUJETO = new Set(['el', 'la', 'los', 'las', 'un', 'una', 'fuerzas', 'fuerza', 'tropas', 'ejercito', 'armada', 'marina', 'aviacion', 'aerea', 'naval', 'armadas', 'gobierno', 'regimen', 'presidente', 'presidenta', 'primer', 'primera', 'ministro', 'ministra', 'lider', 'liderazgo', 'cancilleria', 'canciller', 'jefe', 'de', 'del', 'nuevo', 'nueva'])
/**
 * El SUJETO de un texto, si es un jugador: los jugadores por los que EMPIEZA (tras artículos y «fuerzas de», «gobierno
 * de», etc.). «Israel bombardea…», «Las FDI atacan…», «Fuerzas israelíes…», «El Kremlin ordena…» → sujeto; «Protestas
 * en Teherán», «Hezbolá dispara contra Israel», «La economía rusa se contrae» → no.
 */
export function sujeto(t: string, jugadores: string[], fichas: Record<string, Ficha>, alias: Record<string, string[]>): string[] {
  const ps = normal(t).split(' ').filter(Boolean)
  let k = 0
  while (k < ps.length - 1 && ANTES_DEL_SUJETO.has(ps[k])) k++
  const resto = ` ${ps.slice(k).join(' ')} `
  return jugadores.filter(j => [j, fichas[j]?.actor ?? '', ...(alias[j] ?? [])].some(a => { const n = normal(a); return n.length > 1 && resto.startsWith(` ${n} `) }))
}

// ── Pagos (suma no cero) ──
export type Vector = [number, number, number]
export type Efecto = Record<string, Vector>
export interface Pago { seguridad: number; economia: number; respaldo_interno: number }
export type ClaseSuma = 'sin_efecto' | 'un_actor' | 'suma_cero' | 'ganar_ganar' | 'perder_perder' | 'mixto'
const pagoVacio = (): Pago => ({ seguridad: 0, economia: 0, respaldo_interno: 0 })
const SIGNO = (n: number) => n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0'
export const vectorTexto = (v: Vector | Pago) => { const x = Array.isArray(v) ? v : [v.seguridad, v.economia, v.respaldo_interno]; return `seguridad ${SIGNO(x[0])}, economía ${SIGNO(x[1])}, respaldo interno ${SIGNO(x[2])}` }

/**
 * Lee un mapa de efectos `{ "<actor>": [seg, eco, resp] }` (o `{seguridad, economia, respaldo_interno}`). Enteros en
 * [min, max]: lo que se sale se recorta y lo no entero se redondea (reparación de formato); un actor escrito con su
 * nombre se traduce a su id; uno que no juega se descarta (reparación). Lo que no es número es error.
 */
export function leerEfecto(v: unknown, donde: string, o: { jugadores: string[]; fichas: Record<string, Ficha>; alias: Record<string, string[]>; min: number; max: number }, err: string[], avisos: string[]): Efecto {
  const m = obj(v)
  if (v === undefined || v === null) return {}
  if (!m) { err.push(`${donde}: debe ser un objeto {"<id jugador>": [seguridad, economía, respaldo_interno]}`); return {} }
  const out: Efecto = {}
  for (const [k0, x] of Object.entries(m)) {
    let k = k0.trim().toLowerCase()
    if (!o.jugadores.includes(k)) {
      const n = nombrados(k0, o.jugadores, o.fichas, o.alias)
      if (n.length === 1) { avisos.push(`${FORMATO}${donde}: «${k0}» → ${n[0]}`); k = n[0] } else { avisos.push(`${FORMATO}${donde}: «${k0}» no es un jugador; descartado`); continue }
    }
    const xo = obj(x)
    const arr = Array.isArray(x) ? x : xo ? [xo.seguridad, xo.economia ?? xo['economía'], xo.respaldo_interno ?? xo.respaldo] : null
    if (!arr || arr.length !== 3) { err.push(`${donde}.${k}: debe ser [seguridad, economía, respaldo_interno]`); continue }
    const vec: number[] = []
    for (const y of arr) {
      const n = typeof y === 'number' ? y : typeof y === 'string' && y.trim() !== '' ? Number(y.replace('−', '-')) : NaN
      if (!Number.isFinite(n)) { err.push(`${donde}.${k}: «${String(y)}» no es un número`); break }
      let r = Math.round(n)
      if (r !== n) avisos.push(`${FORMATO}${donde}.${k}: ${n} redondeado a ${r}`)
      if (r < o.min || r > o.max) { const c = Math.max(o.min, Math.min(o.max, r)); avisos.push(`${FORMATO}${donde}.${k}: ${r} recortado a ${c}`); r = c }
      vec.push(r)
    }
    if (vec.length === 3) out[k] = (out[k] ? out[k].map((a, i) => Math.max(o.min, Math.min(o.max, a + vec[i]))) : vec) as Vector
  }
  return out
}

/** El efecto que el motor aplica a un desenlace: el de su resultado. Nunca se normaliza. */
export function efectoAplicado(d: Desenlace, ef: { ejecuta?: Efecto; falla?: Efecto; ocurre?: Efecto } | undefined): Efecto {
  if (!ef) return {}
  if (d.clase === 'mundo') return d.resultado === 'ocurre' ? ef.ocurre ?? {} : {}
  if (d.tipo === 'abstencion') return ef.ejecuta ?? {}
  return d.resultado === 'ejecuta' ? ef.ejecuta ?? {} : d.resultado === 'falla' ? ef.falla ?? {} : {}
}

/** Clase de un desenlace según su efecto: con dos o más actores tocados, suma cero / ganar-ganar / perder-perder / mixto. */
export function claseSuma(e: Efecto): ClaseSuma {
  const tocados = Object.entries(e).filter(([, v]) => v.some(x => x !== 0))
  if (!tocados.length) return 'sin_efecto'
  if (tocados.length === 1) return 'un_actor'
  const tot = tocados.map(([, v]) => v[0] + v[1] + v[2])
  if (tot.every(x => x > 0)) return 'ganar_ganar'
  if (tot.every(x => x < 0)) return 'perder_perder'
  if (tot.reduce((a, b) => a + b, 0) === 0 && tot.some(x => x > 0) && tot.some(x => x < 0)) return 'suma_cero'
  return 'mixto'
}

/** Suma un efecto al marcador TAL CUAL (sin normalizar ni forzar suma cero). */
export function sumarAlMarcador(m: Record<string, Pago>, e: Efecto) {
  for (const [a, v] of Object.entries(e)) { const p = (m[a] ??= pagoVacio()); p.seguridad += v[0]; p.economia += v[1]; p.respaldo_interno += v[2] }
}

// ── Validación de los jugadores (dos niveles) ──
const CUANTO: Record<string, string> = { nulo: 'nulo', ninguno: 'nulo', bajo: 'bajo', baja: 'bajo', medio: 'medio', media: 'medio', moderado: 'medio', alto: 'alto', alta: 'alto', '0': 'nulo', '1': 'bajo', '2': 'medio', '3': 'alto' }

/**
 * Acciones v3: 1..maxDecisiones decisiones, cada una con `tipo` y con `costo_interno` {quien_se_opone, cuanto}
 * obligatorio (sin él se rechaza y vuelve al jugador). `para_el_estado` / `para_el_gobierno` faltantes se dejan vacíos
 * (reparación de formato).
 */
export function validarAccionesV3(r: Record<string, unknown>, maxDecisiones: number, avisos: string[] = []) {
  const ds = lista(r.decisiones)
  if (!ds.length) throw new Error('acciones sin decisiones (1 a ' + maxDecisiones + ')')
  if (ds.length > maxDecisiones) avisos.push(`${FORMATO}${ds.length} decisiones; se quedan las primeras ${maxDecisiones}`)
  const err: string[] = []
  ds.slice(0, maxDecisiones).forEach((d, i) => {
    const et = `decisión ${i + 1}`
    if (!texto(d.accion)) err.push(`${et}: falta «accion»`)
    d.tipo = normal(String(d.tipo ?? '')).startsWith('absten') ? 'abstencion' : 'accion'
    const c = obj(d.costo_interno)
    const quien = c ? texto(c.quien_se_opone ?? c.quien) : ''
    const cuanto = c ? CUANTO[normal(String(c.cuanto ?? ''))] : undefined
    if (!c || !quien || !cuanto) err.push(`${et} («${texto(d.accion).slice(0, 60)}»): falta «costo_interno» {"quien_se_opone": "quién en tu país se opone", "cuanto": "nulo | bajo | medio | alto"}. Toda decisión, también una abstención, carga su costo en casa`)
    else d.costo_interno = { quien_se_opone: quien, cuanto }
    for (const k of ['para_el_estado', 'para_el_gobierno']) if (!texto(d[k])) { avisos.push(`${FORMATO}${et}: falta «${k}»`); d[k] = '' }
  })
  if (err.length) throw new Error(`acciones rechazadas: ${err.join(' · ')}`)
  r.decisiones = ds.slice(0, maxDecisiones)
  if (typeof (r.nota_para_mi ?? '') !== 'string') { avisos.push(`${FORMATO}nota_para_mi no era texto`); r.nota_para_mi = JSON.stringify(r.nota_para_mi) }
  if (!Array.isArray(r.respuestas ?? [])) { avisos.push(`${FORMATO}respuestas no era lista`); r.respuestas = [] }
  return r
}

// ── Validación del árbitro ──
export interface ReglasAdjudicarV3 { decisiones: Decision[]; preguntas: string[]; jugadores: string[]; fichas: Record<string, Ficha>; alias: Record<string, string[]>; maxEventos: number; pagos: { min: number; max: number } }
const sinPrefijo = (m: string) => m.replace(/^(adjudicación|crónica) rechazada: /, '')

/** ¿Este «quien» es un jugador? Su id exacto, o un texto que EMPIEZA por él (la regla del sujeto). «Manifestantes en
 *  Irán» o «Vecinos de La Habana» no lo son: son política interna que el liderazgo no controla. */
export function quienEsJugador(q: string, jugadores: string[], fichas: Record<string, Ficha>, alias: Record<string, string[]>): string[] {
  const t = q.trim().toLowerCase()
  return jugadores.includes(t) ? [t] : sujeto(q, jugadores, fichas, alias)
}

/**
 * Fase A v3: las reglas de v2 + `efectos` de cada decisión y evento + un evento cuyo «quien» o cuyo texto tenga a un
 * jugador de SUJETO se rechaza (v2 rechazaba cualquier mención; en v3 la política interna de un país, hecha por quien
 * no es su gobierno, es un evento del mundo legítimo). `si_ejecuta` / `si_falla` faltantes se reparan (formato).
 */
export function validarAdjudicacionV3(r: Record<string, unknown>, o: ReglasAdjudicarV3, avisos: string[] = []): Record<string, unknown> {
  const err: string[] = []
  const tipos = new Map(o.decisiones.map(d => [d.id, d]))
  for (const x of lista(r.decisiones)) {
    const d = tipos.get(texto(x.id))
    if (!d || d.tipo === 'abstencion') continue
    if (!texto(x.si_ejecuta)) { x.si_ejecuta = `Se ejecuta: ${d.accion}`.slice(0, 200); avisos.push(`${FORMATO}${d.id}: sin «si_ejecuta»; se toma la decisión misma`) }
    if (!texto(x.si_falla)) { x.si_falla = 'La acción no se concreta en el periodo.'; avisos.push(`${FORMATO}${d.id}: sin «si_falla»; «no se concreta en el periodo»`) }
  }
  const evs = lista(r.eventos_mundo)
  if (evs.length > o.maxEventos) { avisos.push(`${FORMATO}${evs.length} eventos del mundo; se quedan ${o.maxEventos}`); r.eventos_mundo = evs.slice(0, o.maxEventos) }
  // v2 sin su regla de nombres (jugadores: []): la de v3 es la del sujeto, abajo
  try { validarAdjudicacion(r, { ...o, jugadores: [] }, avisos) } catch (e) { err.push(sinPrefijo((e as Error).message)) }
  for (const e of lista(r.eventos_mundo)) {
    const q = texto(e.quien)
    const n = q ? quienEsJugador(q, o.jugadores, o.fichas, o.alias) : []
    if (n.length) err.push(`${texto(e.id)}: «quien» = «${q}» es un jugador (${n.join(', ')}). Un acto de un jugador solo sale de sus decisiones; un evento del mundo es de quien no juega (la oposición, manifestantes, un tercero) o de «nadie»`)
  }
  const ctx = { jugadores: o.jugadores, fichas: o.fichas, alias: o.alias, min: o.pagos.min, max: o.pagos.max }
  for (const x of lista(r.decisiones)) {
    const id = texto(x.id), d = tipos.get(id)
    if (!d) continue
    const ef = obj(x.efectos)
    if (d.tipo === 'abstencion') { x.efectos = { ejecuta: leerEfecto(ef?.ejecuta, `${id}.efectos.ejecuta`, ctx, err, avisos) }; continue }
    if (!ef || !obj(ef.ejecuta)) { err.push(`${id}: faltan «efectos» {"ejecuta": {"<id>": [seg, eco, resp]}, "falla": {…}}`); continue }
    const ejecuta = leerEfecto(ef.ejecuta, `${id}.efectos.ejecuta`, ctx, err, avisos)
    if (!Object.keys(ejecuta).length) err.push(`${id}: «efectos.ejecuta» debe incluir al menos a quien decide (${d.actor})`)
    if (ef.falla === undefined) avisos.push(`${FORMATO}${id}: sin «efectos.falla»; se toma {}`)
    x.efectos = { ejecuta, falla: leerEfecto(ef.falla, `${id}.efectos.falla`, ctx, err, avisos) }
  }
  for (const e of lista(r.eventos_mundo)) {
    const id = texto(e.id)
    const s = sujeto(texto(e.evento), o.jugadores, o.fichas, o.alias)
    if (s.length) err.push(`${id}: el evento empieza por ${s.join(', ')} (un jugador): un acto de un jugador solo sale de sus decisiones. Si le pasa a un país sin que lo decida su gobierno, empieza por lo que pasa («Protestas en…»), no por el país`)
    const ef = obj(e.efectos)
    e.efectos = { ocurre: leerEfecto(ef ? ef.ocurre ?? (Object.values(ef).every(v => Array.isArray(v)) ? ef : undefined) : undefined, `${id}.efectos.ocurre`, ctx, err, avisos) }
  }
  if (err.length) throw new Error(`adjudicación rechazada: ${err.slice(0, 12).join(' · ')}${err.length > 12 ? ` · (+${err.length - 12})` : ''}`)
  return r
}

export interface EstadoInterno { economia: string; coalicion: string; opinion: string; calendario: string; turno: string | null }
const CAMPOS_INTERNO = ['economia', 'coalicion', 'opinion', 'calendario'] as const

export interface ReglasCronicaV3 { desenlaces: Desenlace[]; declarantes: string[]; jugadores: string[]; fichas: Record<string, Ficha>; alias: Record<string, string[]>; abiertas: { id: string; cierra: boolean }[]; maxHechos: number }

/** Justifica un hecho de `j`: su declaración o una ACCIÓN suya ejecutada o fallida (nunca una abstención). */
const justifica = (k: string, j: string, des: Map<string, Desenlace>) => k === `${j}.pub` || (des.get(k)?.actor === j && des.get(k)!.tipo === 'accion' && ['ejecuta', 'falla'].includes(des.get(k)!.resultado))

/** Fase B v3: las reglas de v2 + sujeto del hecho + ninguna abstención justifica un hecho + `estado_interno`. */
export function validarCronicaV3(r: Record<string, unknown>, o: ReglasCronicaV3, avisos: string[] = []): Record<string, unknown> {
  const err: string[] = []
  const crono = lista(r.cronologia)
  if (crono.length > o.maxHechos) { avisos.push(`${FORMATO}cronologia con ${crono.length} hechos; se quedan ${o.maxHechos}`); r.cronologia = crono.slice(0, o.maxHechos) }
  // el sujeto del hecho manda sobre su «quien»: un hecho que empieza por un jugador es un acto suyo
  // «quien» se normaliza a ids de jugador o «mundo» con la regla del sujeto: «Manifestantes en Teherán» es mundo
  // (v2 lo atribuía a Irán por mencionarlo), «Israel bombardea…» es de Israel aunque diga «mundo».
  for (const h of lista(r.cronologia)) {
    const q = texto(h.quien)
    const qn = q.toLowerCase()
    const deQuien = !q || qn === 'mundo' ? [] : q.split(/\s*(?:,|\by\b|\+|\/)\s*/i).flatMap(x => quienEsJugador(x, o.jugadores, o.fichas, o.alias))
    const js = [...new Set([...deQuien, ...sujeto(texto(h.hecho), o.jugadores, o.fichas, o.alias)])]
    if (q && qn !== 'mundo' && !(js.length === 1 && js[0] === qn)) h.quien_declarado = q
    h.quien = js.length ? js.join(' y ') : 'mundo'
  }
  const des = new Map(o.desenlaces.map(d => [d.id, d]))
  const pubs = new Set(o.declarantes.map(j => `${j}.pub`))
  // Un hecho de un jugador sin una ACCIÓN suya (ejecutada o fallida) ni su declaración NO entra al mundo: se descarta
  // (reparación contada). Si no queda ninguno, se rechaza con los motivos.
  const descartes: string[] = []
  // ids que no existen en «por» de un hecho (p. ej. «golfo» en vez de «golfo.d1») se quitan antes de juzgarlo
  lista(r.cronologia).forEach((h, i) => {
    const por = Array.isArray(h.por) ? h.por.map(String) : []
    const ok = por.filter(k => pubs.has(k) || des.has(k))
    if (ok.length !== por.length) { avisos.push(`${FORMATO}cronologia[${i}]: por sin ${por.filter(k => !ok.includes(k)).join(', ')} (no son ids de este turno)`); h.por = ok }
  })
  const quedan = lista(r.cronologia).filter((h, i) => {
    const js = String(h.quien).split(' y ').filter(j => o.jugadores.includes(j))
    const por = Array.isArray(h.por) ? h.por.map(String) : []
    const sin = js.filter(j => !por.some(k => justifica(k, j, des)))
    if (!sin.length) return true
    descartes.push(`cronologia[${i}]: hecho de ${sin.join(', ')} («${texto(h.hecho).slice(0, 60)}») sin una ACCIÓN suya que se haya ejecutado o fallado ni su declaración (por: ${por.join(', ') || 'vacío'}). Una abstención no se narra como hecho ni se vuelve acción; si lo hace otro, empieza por él`)
    return false
  })
  for (const d of descartes) avisos.push(`${FORMATO}hecho descartado: ${d}`)
  if (!quedan.length && descartes.length) err.push(...descartes)
  r.cronologia = quedan.length ? quedan : r.cronologia
  // resoluciones: ids citados que no existen o no pasaron se quitan; un SI/NO sin causa en su último turno es por defecto
  const res = obj(r.resoluciones) ?? {}
  for (const q of o.abiertas) {
    const x = obj(res[q.id])
    if (!x) continue
    const por = Array.isArray(x.por) ? x.por.map(String) : []
    const validos = por.filter(k => pubs.has(k) || (des.has(k) && ['ejecuta', 'falla', 'ocurre'].includes(des.get(k)!.resultado)))
    if (validos.length !== por.length) avisos.push(`${FORMATO}${q.id}: por sin ${por.filter(k => !validos.includes(k)).join(', ')} (no existen o no pasaron)`)
    x.por = validos
    const estado = normal(String(x.estado ?? '')).toUpperCase()
    const soloAbst = validos.length > 0 && validos.every(k => des.get(k)?.tipo === 'abstencion')
    if (!q.cierra && x.por_defecto === true) { x.por_defecto = false; avisos.push(`${FORMATO}${q.id}: «por_defecto» solo vale en su último turno; se quita`) }
    if (q.cierra && (estado === 'SI' || estado === 'NO') && (!validos.length || soloAbst) && x.por_defecto !== true) { x.por_defecto = true; if (soloAbst) x.por = []; avisos.push(`${FORMATO}${q.id}: ${estado} en su último turno sin causa citada; por defecto`) }
  }
  try { validarCronica(r, o, avisos) } catch (e) { err.push(sinPrefijo((e as Error).message)) }
  // estado interno: blando (lo que falte se conserva del turno anterior)
  const ei = obj(r.estado_interno) ?? {}
  if (!obj(r.estado_interno)) avisos.push(`${FORMATO}sin «estado_interno»; se conserva el anterior`)
  const out: Record<string, Partial<EstadoInterno>> = {}
  for (const [k0, v] of Object.entries(ei)) {
    let k = k0.trim().toLowerCase()
    if (!o.jugadores.includes(k)) { const n = nombrados(k0, o.jugadores, o.fichas, o.alias); if (n.length !== 1) { avisos.push(`${FORMATO}estado_interno: «${k0}» no es un jugador`); continue } k = n[0] }
    const x = obj(v)
    if (!x) { avisos.push(`${FORMATO}estado_interno.${k} no es objeto`); continue }
    const e: Partial<EstadoInterno> = {}
    for (const c of CAMPOS_INTERNO) { const t = texto(x[c] ?? (c === 'economia' ? x['economía'] : c === 'coalicion' ? x['coalición'] : c === 'opinion' ? x['opinión'] : undefined)); if (t) e[c] = t.slice(0, 300) }
    out[k] = e
  }
  const faltan = o.jugadores.filter(j => !out[j] || CAMPOS_INTERNO.some(c => !out[j][c]))
  if (faltan.length) avisos.push(`${FORMATO}estado_interno incompleto para ${faltan.join(', ')}; se conserva lo anterior`)
  r.estado_interno = out
  if (err.length) throw new Error(`crónica rechazada: ${err.slice(0, 12).join(' · ')}${err.length > 12 ? ` · (+${err.length - 12})` : ''}`)
  return r
}

// ── Textos ──
const CUANTO_ORDEN = ['nulo', 'bajo', 'medio', 'alto'] as const
export const internoInicial = (fecha: string): EstadoInterno => ({ economia: `la de los dossiers al ${fecha}`, coalicion: `la de los dossiers al ${fecha}`, opinion: `la de los dossiers al ${fecha}`, calendario: `el de los dossiers al ${fecha}`, turno: null })
const internoLinea = (e: EstadoInterno) => `economía: ${e.economia} · coalición: ${e.coalicion} · opinión: ${e.opinion} · calendario: ${e.calendario}`
export function internosTexto(ids: string[], F: Record<string, Ficha>, internos: Record<string, EstadoInterno>, marcador: Record<string, Pago>): string {
  return ids.map(j => `- ${j} (${F[j].actor}) · ${internoLinea(internos[j])} · marcador acumulado: ${vectorTexto(marcador[j] ?? pagoVacio())}`).join('\n')
}
const RESULTADO_TXT: Record<Resultado, string> = { ejecuta: 'EJECUTA', falla: 'FALLA', no_aplica: 'NO APLICA (su condición no se dio)', ocurre: 'OCURRE', no_ocurre: 'NO OCURRE' }
const efectoTexto = (e: Efecto) => Object.keys(e).length ? Object.entries(e).map(([a, v]) => `${a} [${v.map(SIGNO).join(', ')}]`).join('; ') : 'sin efecto'

export interface DesenlaceV3 extends Desenlace { efecto: Efecto; claseSuma: ClaseSuma; costoInterno?: { quien_se_opone: string; cuanto: string } | null }
export function desenlacesTextoV3(ds: DesenlaceV3[], F: Record<string, Ficha>): string {
  return ds.map(d => {
    const quien = d.clase === 'decision' ? F[d.actor!].actor : `mundo (${d.quien})`
    const azar = d.dado ? ` · p=${d.p} · ${d.dado}=${d.valor}` : d.tipo === 'abstencion' ? ' · abstención, sin dado' : ''
    const res = d.tipo === 'abstencion' ? 'SE CUMPLE' : RESULTADO_TXT[d.resultado]
    return `- ${d.id} · ${quien}${azar} → ${res}${d.consecuencia && d.tipo !== 'abstencion' ? `: ${d.consecuencia}` : ''}\n  [${d.clase === 'decision' ? 'decisión' : 'evento'}: ${d.texto}] · efecto aplicado [seguridad, economía, respaldo]: ${efectoTexto(d.efecto)}`
  }).join('\n')
}

// ── Auditoría ──
export interface AuditoriaV3 extends AuditoriaV2 {
  /** Abstenciones que se tiraron, no se cumplieron, cambiaron de texto o justificaron un hecho de su jugador (debe ser 0). */
  abstencionesConvertidas: number
  /** Hechos aceptados atribuidos a un jugador sin una acción suya ejecutada o fallida ni su declaración (debe ser 0). */
  hechosSinDecision: number
  /** Hechos de un jugador justificados SOLO por su declaración: para revisar a mano. */
  hechosSoloDeclaracion: number
  /** Hechos que el árbitro le atribuyó a un jugador sin una acción suya: el motor los descartó (no entraron al mundo). */
  hechosDescartados: number
  /** Turnos en que un jugador no contestó tras sus intentos (jugó sin decisiones). */
  faltasJugador: string[]
  /** Rechazos a jugadores (p. ej. decisión sin costo_interno): cada uno costó un reintento. */
  rechazosJugador: string[]
  costosInternos: Record<'nulo' | 'bajo' | 'medio' | 'alto', number>
  pagos: { conEfecto: number; multiActor: number; sumaCero: number; ganarGanar: number; perderPerder: number; mixto: number; unActor: number; pctSumaCero: number | null }
}
export const auditoriaVaciaV3 = (): AuditoriaV3 => ({
  decisiones: 0, abstenciones: 0, ejecutadas: 0, fallidas: 0, noAplica: 0, eventosMundo: 0, eventosOcurridos: 0, rechazosArbitro: [], mundoNombraJugador: [], ejecucionImprobable: [], fugas: [],
  abstencionesConvertidas: 0, hechosSinDecision: 0, hechosSoloDeclaracion: 0, hechosDescartados: 0, faltasJugador: [], rechazosJugador: [], costosInternos: { nulo: 0, bajo: 0, medio: 0, alto: 0 },
  pagos: { conEfecto: 0, multiActor: 0, sumaCero: 0, ganarGanar: 0, perderPerder: 0, mixto: 0, unActor: 0, pctSumaCero: null },
})
const pct = (a: number, b: number) => b ? Math.round(1000 * a / b) / 10 : null

/** Suma las auditorías de varias partidas (los textos llevan el prefijo de la partida). */
export function sumarAuditorias(xs: { g: number; auditoria: AuditoriaV3 }[]): AuditoriaV3 {
  const a = auditoriaVaciaV3()
  for (const { g, auditoria: x } of xs) {
    for (const k of ['decisiones', 'abstenciones', 'ejecutadas', 'fallidas', 'noAplica', 'eventosMundo', 'eventosOcurridos', 'abstencionesConvertidas', 'hechosSinDecision', 'hechosSoloDeclaracion', 'hechosDescartados'] as const) a[k] += x[k] ?? 0
    for (const k of ['rechazosArbitro', 'fugas', 'faltasJugador', 'rechazosJugador'] as const) a[k].push(...x[k].map(s => `p${g} ${s}`))
    a.mundoNombraJugador.push(...x.mundoNombraJugador.map(s => ({ ...s, turno: `p${g}/${s.turno}` })))
    a.ejecucionImprobable.push(...x.ejecucionImprobable.map(s => ({ ...s, turno: `p${g}/${s.turno}` })))
    for (const k of CUANTO_ORDEN) a.costosInternos[k] += x.costosInternos[k]
    for (const k of ['conEfecto', 'multiActor', 'sumaCero', 'ganarGanar', 'perderPerder', 'mixto', 'unActor'] as const) a.pagos[k] += x.pagos[k]
  }
  a.pagos.pctSumaCero = pct(a.pagos.sumaCero, a.pagos.multiActor)
  return a
}

// ── Medición por carpeta ──
export interface MedidoV3 { llamadas: number; reintentos: number; segundosLlamadas: number; tokens: number; costoListaUsd: number; erroresFormato: number; reparaciones: number; erroresProceso: number; fallidas: number; registros: number; modelosEfectivos: string[]; porActor: Record<string, string[]>; apiKeySources: string[]; herramientas: number[]; versionesCli: string[] }
const REG = /(^|\/)t\d+\/(diplomacia\/[^/]+|acciones\/[^/]+|arbitro-[ab](\.fallo)?)\.json$/
export function medirV3(dir: string): MedidoV3 {
  const m: MedidoV3 = { llamadas: 0, reintentos: 0, segundosLlamadas: 0, tokens: 0, costoListaUsd: 0, erroresFormato: 0, reparaciones: 0, erroresProceso: 0, fallidas: 0, registros: 0, modelosEfectivos: [], porActor: {}, apiKeySources: [], herramientas: [], versionesCli: [] }
  const add = <T>(xs: T[], v: T | null | undefined) => { if (v !== null && v !== undefined && !xs.includes(v)) xs.push(v) }
  const andar = (d: string) => {
    for (const n of readdirSync(d).sort()) {
      const p = join(d, n)
      if (statSync(p).isDirectory()) { andar(p); continue }
      if (!REG.test(relative(dir, p).split(sep).join('/'))) continue
      const r = leerJson<RegistroV3>(p)
      m.registros++; m.llamadas += r.intentos; m.reintentos += r.intentos - 1; m.segundosLlamadas += r.segundos; m.tokens += r.tokens ?? 0; m.costoListaUsd += r.costoListaUsd ?? 0
      m.erroresFormato += r.erroresFormato ?? 0; m.reparaciones += r.reparaciones?.length ?? 0; m.erroresProceso += r.erroresProceso ?? 0
      if (r.fallida || n.endsWith('.fallo.json')) m.fallidas++
      add(m.modelosEfectivos, r.modeloEfectivo); add(m.apiKeySources, r.apiKeySource); add(m.herramientas, r.herramientas); add(m.versionesCli, r.versionCli)
      add((m.porActor[r.actor ?? r.rol] ??= []), r.modeloEfectivo)
    }
  }
  if (existsSync(dir)) andar(dir)
  m.segundosLlamadas = Math.round(m.segundosLlamadas); m.costoListaUsd = Math.round(m.costoListaUsd * 1000) / 1000
  return m
}

// ── Partida ──
export interface ResumenPartidaV3 {
  g: number
  estado: 'completa' | 'invalida'
  resoluciones: Record<string, { estado: 'SI' | 'NO'; turno: string; fecha: string | null; explicacion: string; por: string[]; porDefecto: boolean }>
  /** La p que el árbitro escribió para cada pregunta la primera vez que la vio abierta (antes de dados). */
  pArbitro: Record<string, number>
  /** La p del árbitro por pregunta y turno. */
  pArbitroTurnos: Record<string, Record<string, number>>
  turnosJugados: string[]
  /** Marcador acumulado por actor al terminar (suma tal cual de los efectos aplicados). */
  pagos: Record<string, Pago>
  auditoria: AuditoriaV3
  medido: MedidoV3
  reloj: { inicio: string; fin: string; segundos: number }
  error?: string
}

export interface CondicionV3 extends CondicionV2 {}
export interface CtxV3 extends CtxLlamadaV3 {
  dir: string
  config: ConfigV3
  prompts: Prompts
  fichas: Fichas
  condicion: CondicionV3
  preguntas: Pregunta[]
  turnos: TurnoDef[]
  tirarDados?: (semilla: string, n: number) => number[]
}

const tid = (g: number) => `partida-${String(g).padStart(2, '0')}`
const DIPLOMACIA_VACIA = { lectura: '', declaracion_publica: '', mensajes_privados: [] }
const ACCIONES_VACIAS = { decisiones: [], respuestas: [], nota_para_mi: '' }

/** Juega UNA partida v3 (o devuelve la ya terminada). Un fallo del árbitro la marca inválida; un `Detenido` se propaga. */
export async function jugarPartidaV3(cx: CtxV3, corridaId: string, g: number): Promise<ResumenPartidaV3> {
  const dirP = join(cx.dir, tid(g))
  if (existsSync(join(dirP, 'partida.json'))) return leerJson<ResumenPartidaV3>(join(dirP, 'partida.json'))
  const { prompts, fichas, config, condicion } = cx
  const F = fichas.fichas
  const ids = condicion.jugadores
  const avisos: string[] = []
  const aud = auditoriaVaciaV3()
  const dossiers = dossiersTexto(fichas)
  const inicio = config.calendario.turnos[0].desde
  const fin = cx.turnos.at(-1)!.hasta
  const t0 = cx.ahora?.() ?? new Date()
  const sisJugador = rellenar(prompts.plantillas['jugador-sistema'], { dossiers, fecha_inicio: fechaEs(inicio), fecha_fin: fechaEs(fin), n_turnos: String(cx.turnos.length) }, 'jugador-sistema', avisos)
  const vigilar = (t: string, donde: string) => { const f = fugasDeFichas(t, ids.map(j => F[j])); if (f.length) { aud.fugas.push(...f.map(x => `${donde}: ${x}`)); throw new Error(`el árbitro no ve fichas: lo que el motor arma (${donde}) lleva ${f.join('; ')}`) } }
  const crono: Record<string, unknown>[] = []
  let estado = `Es el inicio de la partida: el tablero es el de los dossiers al ${fechaEs(inicio)}.`
  const memoria: Record<string, string[]> = Object.fromEntries(ids.map(j => [j, []]))
  const internos: Record<string, EstadoInterno> = Object.fromEntries(ids.map(j => [j, internoInicial(fechaEs(inicio))]))
  const marcador: Record<string, Pago> = Object.fromEntries(ids.map(j => [j, pagoVacio()]))
  const pagosTurnos: Record<string, Record<string, Pago>> = {}
  const decididas: ResumenPartidaV3['resoluciones'] = {}
  const pArbitro: Record<string, number> = {}
  const pArbitroTurnos: Record<string, Record<string, number>> = {}
  const jugados: string[] = []
  const resumen = (e: ResumenPartidaV3['estado'], error?: string): ResumenPartidaV3 => {
    const t1 = cx.ahora?.() ?? new Date()
    aud.pagos.pctSumaCero = pct(aud.pagos.sumaCero, aud.pagos.multiActor)
    return { g, estado: e, resoluciones: decididas, pArbitro, pArbitroTurnos, turnosJugados: jugados, pagos: marcador, auditoria: aud, medido: medirV3(dirP), reloj: { inicio: t0.toISOString(), fin: t1.toISOString(), segundos: Math.round((t1.getTime() - t0.getTime()) / 1000) }, ...(error ? { error } : {}) }
  }
  /** Un jugador que no contesta juega el turno sin decisiones: queda su registro (con lo medido) y la falta. */
  const deJugador = async (archivo: string, o: OpcionesV3, vacia: Record<string, unknown>, t: string): Promise<RegistroV3> => {
    try {
      const r = await llamadaV3(cx, archivo, o)
      for (const x of r.rechazos ?? []) aud.rechazosJugador.push(`${t}/${o.actor}: ${x.slice(0, 200)}`)
      return r
    } catch (e) {
      if (!(e instanceof FalloLlamada)) throw e
      aud.faltasJugador.push(`${t}/${o.actor}: ${e.message.slice(0, 200)}`)
      const reg: RegistroV3 = { ...e.medido, fallida: true, avisos: [`sin respuesta válida tras ${e.medido.intentos} intentos: juega el turno sin decisiones`], respuesta: vacia, texto: '' }
      escribir(archivo, reg)
      return reg
    }
  }
  try {
    const perfiles = ids.map(j => perfilPublico(F[j], config.arbitro.perfil)).join('\n\n---\n\n')
    const sisArbitro = rellenar(prompts.plantillas['arbitro-sistema'], { dossiers, perfiles, fecha_inicio: fechaEs(inicio), fecha_fin: fechaEs(fin) }, 'arbitro-sistema', avisos)
    vigilar(sisArbitro, 'arbitro-sistema')
    for (const t of cx.turnos) {
      const abiertas = cx.preguntas.filter(q => !decididas[q.id] && turnoDeCierre(q, cx.turnos) >= t.n)
      if (!abiertas.length) break
      jugados.push(t.id)
      const dirT = join(dirP, t.id)
      const et = `${corridaId}/p${g}/${t.id}`
      const cronoTxt = crono.length ? JSON.stringify(crono.map(c => ({ fecha: c.fecha, hecho: c.hecho })), null, 0) : '(nada aún)'
      const internosTxt = internosTexto(ids, F, internos, marcador)
      const propio = (j: string) => `${internoLinea(internos[j])}\nTu marcador acumulado (lo lleva el motor; no suma cero): ${vectorTexto(marcador[j])}${jugados.length > 1 ? `\nEl turno pasado: ${vectorTexto(pagosTurnos[jugados.at(-2)!]?.[j] ?? pagoVacio())}` : ''}`
      const base = (j: string) => ({ actor: F[j].actor, id: j, turno: String(t.n), n_turnos: String(cx.turnos.length), periodo: t.texto, ficha: fichaTexto(F[j]), cronologia: cronoTxt, estado, estado_interno: propio(j), internos: internosTxt, memoria: memoria[j].join('\n\n') || '(primer turno: sin memoria previa)', otros: ids.filter(x => x !== j).join(', ') })
      const jug = (j: string) => condicion.modelos.jugadores[j]
      // 1 · diplomacia
      const dip = Object.fromEntries(await todos(ids.map(async j => [j, await deJugador(join(dirT, 'diplomacia', `${j}.json`), {
        etiqueta: `${et}/diplomacia/${j}`, rol: 'jugador', actor: j, modelo: jug(j), esfuerzo: config.partida.esfuerzoJugador, sistema: sisJugador, intentos: config.partida.intentosJugador,
        entrada: rellenar(prompts.plantillas['jugador-diplomacia'], base(j), 'jugador-diplomacia', avisos),
        validar: (r, a) => validarDiplomacia(r, ids.filter(x => x !== j), a),
      }, DIPLOMACIA_VACIA, t.id)] as const)))
      // 2 · acciones (simultáneas)
      const publico = ids.map(x => texto(dip[x].respuesta.declaracion_publica) ? `- ${x}: ${texto(dip[x].respuesta.declaracion_publica)}` : '').filter(Boolean).join('\n') || '(ninguna)'
      const acc = Object.fromEntries(await todos(ids.map(async j => {
        const buzon = ids.filter(x => x !== j).flatMap(x => lista(dip[x].respuesta.mensajes_privados).filter(m => String(m.para).trim().toLowerCase() === j).map(m => `- de ${x}: ${texto(m.texto)}`)).join('\n') || '(ninguno)'
        return [j, await deJugador(join(dirT, 'acciones', `${j}.json`), {
          etiqueta: `${et}/acciones/${j}`, rol: 'jugador', actor: j, modelo: jug(j), esfuerzo: config.partida.esfuerzoJugador, sistema: sisJugador, intentos: config.partida.intentosJugador,
          entrada: rellenar(prompts.plantillas['jugador-acciones'], { ...base(j), declaraciones: publico, buzon, lo_que_dijiste: JSON.stringify(dip[j].respuesta), max_decisiones: String(config.partida.maxDecisiones) }, 'jugador-acciones', avisos),
          validar: (r, a) => validarAccionesV3(r, config.partida.maxDecisiones, a),
        }, ACCIONES_VACIAS, t.id)] as const
      })))
      const decisiones = decisionesDe(acc, ids)
      const costoDe = new Map<string, { quien_se_opone: string; cuanto: string } | null>(ids.flatMap(j => lista(acc[j].respuesta.decisiones).map((d, i) => [`${j}.d${i + 1}`, obj(d.costo_interno) as { quien_se_opone: string; cuanto: string } | null] as [string, { quien_se_opone: string; cuanto: string } | null])))
      for (const c of costoDe.values()) if (c && (CUANTO_ORDEN as readonly string[]).includes(c.cuanto)) aud.costosInternos[c.cuanto as typeof CUANTO_ORDEN[number]]++
      // 3 · árbitro, fase A: adjudicar (sin dados) con efectos
      const jugadas = jugadasTexto(ids, F, dip, acc)
      const valoresA = { turno: String(t.n), n_turnos: String(cx.turnos.length), periodo: t.texto, cronologia: crono.length ? cronoTxt : '(inicio)', estado, internos: internosTxt, decisiones: decisionesTexto(decisiones, F), preguntas: preguntasTexto(abiertas, t), max_eventos: String(config.partida.maxEventosMundo), jugadores: ids.join(', ') }
      vigilar(rellenar(prompts.plantillas['arbitro-adjudicar'], { ...valoresA, jugadas: '«jugadas»', decisiones: '«decisiones»', estado: '«estado»', cronologia: '«cronología»', internos: '«internos»' }, 'arbitro-adjudicar'), 'arbitro-adjudicar')
      const arbitro = async (archivo: string, o: OpcionesV3) => {
        try { const r = await llamadaV3(cx, archivo, o); for (const x of r.rechazos ?? []) aud.rechazosArbitro.push(`${t.id}/${o.etiqueta.split('/').at(-1)}: ${x.slice(0, 300)}`); return r } catch (e) {
          if (e instanceof FalloLlamada) { escribir(archivo.replace(/\.json$/, '.fallo.json'), { ...e.medido, error: e.message.slice(0, 2000) }); for (const x of e.medido.rechazos ?? []) aud.rechazosArbitro.push(`${t.id}: ${x.slice(0, 300)}`) }
          throw e
        }
      }
      const regA = await arbitro(join(dirT, 'arbitro-a.json'), {
        etiqueta: `${et}/arbitro-adjudicar`, rol: 'arbitro', modelo: condicion.modelos.arbitro, esfuerzo: config.partida.esfuerzoArbitro, sistema: sisArbitro, intentos: config.partida.intentosArbitro,
        entrada: rellenar(prompts.plantillas['arbitro-adjudicar'], { ...valoresA, jugadas }, 'arbitro-adjudicar', avisos),
        validar: (r, a) => validarAdjudicacionV3(r, { decisiones, preguntas: abiertas.map(q => q.id), jugadores: ids, fichas: F, alias: config.alias, maxEventos: config.partida.maxEventosMundo, pagos: config.pagos }, a),
      })
      const adj = adjudicacionDe(regA.respuesta, avisos)
      const efectos = new Map([...lista(regA.respuesta.decisiones), ...lista(regA.respuesta.eventos_mundo)].map(x => [texto(x.id), x.efectos as { ejecuta?: Efecto; falla?: Efecto; ocurre?: Efecto }]))
      for (const q of abiertas) { const p = adj.pPreguntas[q.id]; if (pArbitro[q.id] === undefined) pArbitro[q.id] = p; (pArbitroTurnos[q.id] ??= {})[t.id] = p }
      // 4 · los dados los tira el motor; el efecto que aplica es el del resultado
      const semilla = semillaDados(config.partida.semilla, 'mundo', g, t.id)
      const d = (cx.tirarDados ?? dadosDe)(semilla, config.partida.dados)
      escribir(join(dirT, 'dados.json'), { semilla, formula: 'cyrb128 + mulberry32 (partida.ts → dados)', valores: d })
      const tiro = tirar(decisiones, adj, d, config.sedes)
      avisos.push(...tiro.avisos.map(x => `${t.id}: ${x}`))
      const pagosT: Record<string, Pago> = Object.fromEntries(ids.map(j => [j, pagoVacio()]))
      const desenlaces: DesenlaceV3[] = tiro.desenlaces.map(x => {
        const efecto = efectoAplicado(x, efectos.get(x.id))
        sumarAlMarcador(pagosT, efecto); sumarAlMarcador(marcador, efecto)
        return { ...x, efecto, claseSuma: claseSuma(efecto), ...(x.clase === 'decision' ? { costoInterno: costoDe.get(x.id) ?? null } : {}) }
      })
      pagosTurnos[t.id] = pagosT
      escribir(join(dirT, 'desenlaces.json'), { semilla, desenlaces })
      escribir(join(dirT, 'pagos.json'), { ejes: EJES_PAGO, nota: 'Suma tal cual de los efectos aplicados según el dado; el motor nunca normaliza ni fuerza suma cero.', porActor: pagosT, acumulado: marcador, desenlaces: desenlaces.map(x => ({ id: x.id, resultado: x.resultado, efecto: x.efecto, claseSuma: x.claseSuma })) })
      for (const x of desenlaces) {
        if (x.claseSuma !== 'sin_efecto') aud.pagos.conEfecto++
        if (['suma_cero', 'ganar_ganar', 'perder_perder', 'mixto'].includes(x.claseSuma)) aud.pagos.multiActor++
        if (x.claseSuma === 'suma_cero') aud.pagos.sumaCero++; else if (x.claseSuma === 'ganar_ganar') aud.pagos.ganarGanar++; else if (x.claseSuma === 'perder_perder') aud.pagos.perderPerder++; else if (x.claseSuma === 'mixto') aud.pagos.mixto++; else if (x.claseSuma === 'un_actor') aud.pagos.unActor++
        if (x.clase === 'decision') {
          aud.decisiones++
          if (x.tipo === 'abstencion') {
            aud.abstenciones++
            const dec = decisiones.find(y => y.id === x.id)!
            if (x.dado !== null || x.resultado !== 'ejecuta' || x.consecuencia !== dec.accion || x.decide !== 'jugador') aud.abstencionesConvertidas++
          }
          if (x.resultado === 'ejecuta') aud.ejecutadas++; else if (x.resultado === 'falla') aud.fallidas++; else aud.noAplica++
          if (x.tipo === 'accion' && x.p !== null && x.p < 0.2) aud.ejecucionImprobable.push({ turno: t.id, id: x.id, p: x.p, texto: x.texto.slice(0, 200), resultado: x.resultado })
        } else {
          aud.eventosMundo++
          if (x.resultado === 'ocurre') aud.eventosOcurridos++
          const n = nombrados(`${x.texto} ${x.consecuencia}`, ids, F, config.alias)
          if (n.length) aud.mundoNombraJugador.push({ turno: t.id, id: x.id, quien: x.quien, texto: x.texto.slice(0, 200), nombra: n, resultado: x.resultado })
          if (sujeto(x.texto, ids, F, config.alias).length && x.resultado === 'ocurre') aud.abstencionesConvertidas++
        }
      }
      // 5 · árbitro, fase B: crónica, estado interno y resoluciones
      const declarantes = ids.filter(j => texto(dip[j].respuesta.declaracion_publica))
      const publicoB = declarantes.map(x => `- ${x}.pub · ${F[x].actor}: ${texto(dip[x].respuesta.declaracion_publica)}`).join('\n') || '(ninguna)'
      const valoresB = { turno: String(t.n), n_turnos: String(cx.turnos.length), periodo: t.texto, cronologia: crono.length ? cronoTxt : '(inicio)', estado, internos: internosTexto(ids, F, internos, marcador), declaraciones: publicoB, desenlaces: desenlacesTextoV3(desenlaces, F), preguntas: preguntasTexto(abiertas, t), max_hechos: String(config.partida.maxHechos), jugadores: ids.join(', ') }
      vigilar(rellenar(prompts.plantillas['arbitro-cronica'], { ...valoresB, declaraciones: '«declaraciones»', desenlaces: '«desenlaces»', estado: '«estado»', cronologia: '«cronología»', internos: '«internos»' }, 'arbitro-cronica'), 'arbitro-cronica')
      const regB = await arbitro(join(dirT, 'arbitro-b.json'), {
        etiqueta: `${et}/arbitro-cronica`, rol: 'arbitro', modelo: condicion.modelos.arbitro, esfuerzo: config.partida.esfuerzoArbitro, sistema: sisArbitro, intentos: config.partida.intentosArbitro,
        entrada: rellenar(prompts.plantillas['arbitro-cronica'], valoresB, 'arbitro-cronica', avisos),
        validar: (r, a) => validarCronicaV3(r, { desenlaces, declarantes, jugadores: ids, fichas: F, alias: config.alias, abiertas: abiertas.map(q => ({ id: q.id, cierra: turnoDeCierre(q, cx.turnos) === t.n })), maxHechos: config.partida.maxHechos }, a),
      })
      const b = regB.respuesta
      aud.hechosDescartados += regB.reparaciones.filter(x => x.startsWith('hecho descartado')).length
      const desMap = new Map(desenlaces.map(x => [x.id, x as Desenlace]))
      for (const h of lista(b.cronologia)) {
        const js = Array.isArray(h.quienes) ? (h.quienes as string[]) : ids.includes(String(h.quien)) ? [String(h.quien)] : []
        const por = Array.isArray(h.por) ? (h.por as string[]) : []
        for (const j of js) {
          if (!por.some(k => justifica(k, j, desMap))) aud.hechosSinDecision++
          else if (!por.some(k => k !== `${j}.pub` && justifica(k, j, desMap))) aud.hechosSoloDeclaracion++
          if (por.some(k => desMap.get(k)?.actor === j && desMap.get(k)!.tipo === 'abstencion') && !por.some(k => justifica(k, j, desMap))) aud.abstencionesConvertidas++
        }
      }
      crono.push(...lista(b.cronologia))
      estado = texto(b.estado_del_tablero)
      for (const [j, e] of Object.entries((b.estado_interno ?? {}) as Record<string, Partial<EstadoInterno>>)) if (internos[j]) internos[j] = { ...internos[j], ...e, turno: t.id }
      for (const j of ids) {
        const mias = desenlaces.filter(x => x.actor === j).map(x => `${x.id} (${x.tipo === 'abstencion' ? 'abstención' : 'acción'}; costo interno: ${x.costoInterno ? `${x.costoInterno.cuanto}, ${x.costoInterno.quien_se_opone}` : '—'}): ${x.tipo === 'abstencion' ? 'se cumplió' : RESULTADO_TXT[x.resultado]}${x.consecuencia && x.tipo !== 'abstencion' ? ` — ${x.consecuencia}` : ''}`).join('\n') || '(sin decisiones este turno)'
        memoria[j].push(`[${t.id}, ${t.texto}] Tu lectura: ${texto(dip[j].respuesta.lectura)}\nTus decisiones y cómo salieron:\n${mias}\nTu marcador del turno: ${vectorTexto(pagosT[j])}\nNota para ti: ${texto(acc[j].respuesta.nota_para_mi)}`)
      }
      for (const [qid, x] of Object.entries(b.resoluciones as Record<string, Record<string, unknown>>)) {
        if (x.estado === 'SI' || x.estado === 'NO') decididas[qid] = { estado: x.estado, turno: t.id, fecha: x.fecha ? String(x.fecha) : null, explicacion: texto(x.explicacion), por: x.por as string[], porDefecto: x.por_defecto === true }
      }
      cx.log?.(`p${g} ${t.id} listo · decididas ${Object.keys(decididas).length}/${cx.preguntas.length}`)
    }
    const faltan = cx.preguntas.filter(q => !decididas[q.id]).map(q => q.id)
    if (faltan.length) throw new Error(`se acabaron los turnos sin resolver ${faltan.join(', ')}`)
    const r = resumen('completa')
    escribir(join(dirP, 'partida.json'), { ...r, avisos })
    return r
  } catch (e) {
    if (esDetenido(e)) throw e
    const r = resumen('invalida', (e as Error).message)
    escribir(join(dirP, 'partida.json'), { ...r, avisos })
    return r
  }
}

// ── Corrida ──
export interface ResultadoPreguntaV3 {
  p: number | null; k: number; n: number; pCruda: number | null; pArbitro: number | null; invalidas: number
  /** Dispersión entre partidas: desviación estándar de la p del árbitro (primera vez que la vio) y fracción de SÍ. */
  pArbitroDesv: number | null; fraccionSi: number | null
  /** Turno en que se decidió, por partida válida. */
  turnos: Record<string, number>
}
export interface CorridaV3 {
  id: string
  motor: 'v3'
  /** Toda la partida es del mundo: no hay pregunta principal. */
  pregunta: 'mundo'
  preguntas: string[]
  tipo: 'simulacion'
  clave: string
  proposito: 'prueba' | 'evaluacion'
  nota: string
  condicion: { motor: string; prompts: string; fichas: string; preguntas: string; jugadores: string[]; modelos: ModelosV2; modelosTexto: string }
  diseno: Record<string, unknown> & { primera: number; n: number }
  creada: string
  actualizada: string
  estado: 'corriendo' | 'completa' | 'incompleta'
  jugadores: string[]
  turnos: TurnoDef[]
  partidas: ResumenPartidaV3[]
  resultados: Record<string, ResultadoPreguntaV3>
  /** Forma de v1/v2 para quien lea `resultado`: no aplica a una partida de mundo (sin pregunta principal). */
  resultado: { p: null; k: 0; n: number; pCruda: null; pArbitroT1: null; invalidas: number }
  /** Marcador medio por actor al final de la partida (media de las partidas válidas). */
  pagos: { medioPorActor: Record<string, Pago>; sumaMediaTotal: number }
  medido: MedidoV3
  /** Por partida: llamadas, segundos, tokens, costo y errores de formato (la tabla «¿influye la inteligencia?»). */
  porPartida: { g: number; estado: string; llamadas: number; segundosLlamadas: number; segundosReloj: number; tokens: number; costoListaUsd: number; erroresFormato: number; reparaciones: number; fallidas: number }[]
  auditoria: AuditoriaV3
  presupuesto?: { antes: number; despues: number; tope: number; registro: string }
  avisos: string[]
}

export const llamadasPorPartidaV3 = (turnos: number, jugadores: number) => turnos * (2 * jugadores + 2)
export const DIR_MUNDO_V3 = 'mundo'

export function siguientePartidaV3(dirPartidas: string, clave: string): number {
  const d = join(dirPartidas, DIR_MUNDO_V3)
  if (!existsSync(d)) return 1
  let max = 0
  for (const c of readdirSync(d)) {
    const f = join(d, c, 'corrida.json')
    if (!existsSync(f)) continue
    try { const x = JSON.parse(readFileSync(f, 'utf8')) as Partial<CorridaV3>; if (x.motor === 'v3' && x.clave === clave && x.diseno) max = Math.max(max, Number(x.diseno.primera) + Number(x.diseno.n) - 1) } catch { /* ilegible */ }
  }
  return max + 1
}

export interface PedidoV3 {
  dirPartidas: string
  preguntas: Preguntas
  config: ConfigV3
  prompts: Prompts
  fichas: Fichas
  lanzar: Lanzador
  n?: number
  primera?: number
  corridaId?: string
  override?: string | null
  proposito?: CorridaV3['proposito']
  nota?: string
  presupuesto?: Presupuesto
  env?: Lectura
  tirarDados?: (semilla: string, n: number) => number[]
  log?: (s: string) => void
  ahora?: () => Date
  /** Cupo de procesos (inyectable en pruebas); por defecto `config.concurrencia` (tope duro 3). */
  cupo?: Cupo
}

/** Jugadores (todas las fichas), preguntas del calendario cuyos actores juegan, turnos, condición y clave. */
export function prepararV3(o: Pick<PedidoV3, 'preguntas' | 'config' | 'prompts' | 'fichas' | 'override' | 'env'>) {
  const jugadores = Object.keys(o.fichas.fichas).sort()
  if (jugadores.length > o.config.partida.maxJugadores) throw new Error(`${jugadores.length} jugadores > maxJugadores (${o.config.partida.maxJugadores})`)
  const cal = o.config.calendario
  const desde = cal.turnos[0].desde, hasta = cal.turnos.at(-1)!.hasta
  const fuera = o.preguntas.preguntas.filter(q => q.fechaResolucion < desde || q.fechaResolucion > hasta || !q.actores.every(a => jugadores.includes(a)))
  if (fuera.length) throw new Error(`Preguntas fuera del mundo v3 (fecha fuera de ${desde}–${hasta} o actor sin ficha): ${fuera.map(q => q.id).join(', ')}`)
  const preguntas = [...o.preguntas.preguntas].sort((a, b) => a.id.localeCompare(b.id))
  const n = cal.turnos.length
  const turnos: TurnoDef[] = cal.turnos.map((t, i) => ({ id: t.id, n: i + 1, desde: t.desde, hasta: t.hasta, texto: `del ${fechaEs(t.desde)} al ${fechaEs(t.hasta)}`, ultimo: i === n - 1 }))
  const condicion: CondicionV3 = { motor: o.config.motorVersion, prompts: o.prompts, fichas: o.fichas, preguntas: o.preguntas, jugadores, modelos: modelosV2(jugadores, o.config.modelos, o.override, o.env) }
  return { jugadores, preguntas, turnos, condicion, clave: `${claveV2(condicion)}|mundo` }
}

const media = (xs: number[]) => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
const desv = (xs: number[]) => { const m = media(xs); return m === null || xs.length < 2 ? null : Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1)) }

/** Corre (o reanuda) una corrida v3 de mundo completo y deja `corrida.json`. */
export async function correrCorridaV3(o: PedidoV3): Promise<CorridaV3> {
  const ahora = () => (o.ahora?.() ?? new Date())
  const { config } = o
  const p = prepararV3(o)
  const id = o.corridaId ?? `${ahora().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-')}-v3-${randomBytes(2).toString('hex')}`
  const dir = join(o.dirPartidas, DIR_MUNDO_V3, id)
  const f = join(dir, 'corrida.json')
  let corrida: CorridaV3
  if (existsSync(f)) {
    corrida = leerJson<CorridaV3>(f)
    if (corrida.clave !== p.clave) throw new Error(`La corrida ${id} es de otra condición (${corrida.clave}); no se mezcla con ${p.clave}`)
  } else {
    const primera = o.primera ?? siguientePartidaV3(o.dirPartidas, p.clave)
    const n = o.n ?? config.partida.partidas
    const estimadas = n * llamadasPorPartidaV3(p.turnos.length, p.jugadores.length)
    if (o.presupuesto && estimadas > o.presupuesto.restantes()) throw new Detenido('presupuesto', `La corrida pide hasta ${estimadas} llamadas (${n} partidas × ${p.turnos.length} turnos × ${2 * p.jugadores.length + 2}, sin reintentos) y quedan ${o.presupuesto.restantes()} de ${o.presupuesto.tope}: no se empieza. Pide menos partidas (--partidas) o más presupuesto.`)
    corrida = {
      id, motor: 'v3', pregunta: 'mundo', preguntas: p.preguntas.map(q => q.id), tipo: 'simulacion', clave: p.clave, proposito: o.proposito ?? 'evaluacion', nota: o.nota ?? '',
      condicion: { motor: etiqueta(config.motorVersion), prompts: etiqueta(o.prompts), fichas: etiqueta(o.fichas), preguntas: etiqueta(o.preguntas), jugadores: p.jugadores, modelos: p.condicion.modelos, modelosTexto: modelosTexto(p.condicion.modelos) },
      diseno: { primera, n, inicio: config.inicio, calendario: config.calendario, ...config.partida, pagos: config.pagos, arbitro: config.arbitro, concurrencia: config.concurrencia, semillaDados: 'motores/v3 partida.semilla | mundo | partida<g> | turno', agregacion: '(k + 0.5)/(n + 1) (Jeffreys, igual que la fase 1)' },
      creada: ahora().toISOString(), actualizada: ahora().toISOString(), estado: 'corriendo', jugadores: p.jugadores, turnos: p.turnos,
      partidas: [], resultados: {}, resultado: { p: null, k: 0, n: 0, pCruda: null, pArbitroT1: null, invalidas: 0 }, pagos: { medioPorActor: {}, sumaMediaTotal: 0 },
      medido: medirV3(dir), porPartida: [], auditoria: auditoriaVaciaV3(), avisos: [],
    }
    escribir(f, corrida)
  }
  const antes = o.presupuesto?.usadas() ?? 0
  const cupo = o.cupo ?? new Cupo(config.concurrencia)
  const cx: CtxV3 = { dir, config, prompts: o.prompts, fichas: o.fichas, condicion: p.condicion, preguntas: p.preguntas, turnos: p.turnos, lanzar: o.lanzar, cupo, log: o.log, ahora: o.ahora, tirarDados: o.tirarDados }
  const { primera, n } = corrida.diseno
  // Varias partidas en vuelo sobre UN cupo de procesos: el cupo no queda vacío mientras un árbitro piensa.
  const cola = Array.from({ length: n }, (_, i) => primera + i)
  const hechas: ResumenPartidaV3[] = []
  let parar = false
  const trabajador = async () => {
    while (cola.length && !parar) {
      const g = cola.shift()!
      try { hechas.push(await jugarPartidaV3(cx, corrida.id, g)) } catch (e) { parar = true; throw e }
    }
  }
  await todos(Array.from({ length: Math.min(config.partida.enVuelo, n) }, trabajador))
  corrida.partidas = hechas.sort((a, b) => a.g - b.g)
  const validas = corrida.partidas.filter(x => x.estado === 'completa')
  for (const q of corrida.preguntas) {
    const k = validas.filter(x => x.resoluciones[q]?.estado === 'SI').length
    const ps = validas.map(x => x.pArbitro[q]).filter((v): v is number => typeof v === 'number')
    const turnos: Record<string, number> = {}
    for (const x of validas) { const tt = x.resoluciones[q]?.turno; if (tt) turnos[tt] = (turnos[tt] ?? 0) + 1 }
    corrida.resultados[q] = { k, n: validas.length, p: validas.length ? jeffreys(k, validas.length) : null, pCruda: validas.length ? k / validas.length : null, pArbitro: media(ps), pArbitroDesv: desv(ps), fraccionSi: validas.length ? k / validas.length : null, invalidas: n - validas.length, turnos }
  }
  corrida.resultado = { p: null, k: 0, n: validas.length, pCruda: null, pArbitroT1: null, invalidas: n - validas.length }
  const medio: Record<string, Pago> = {}
  for (const x of validas) for (const [a, v] of Object.entries(x.pagos)) { const m = (medio[a] ??= pagoVacio()); m.seguridad += v.seguridad / validas.length; m.economia += v.economia / validas.length; m.respaldo_interno += v.respaldo_interno / validas.length }
  for (const v of Object.values(medio)) for (const k of EJES_PAGO) v[k] = Math.round(v[k] * 100) / 100
  corrida.pagos = { medioPorActor: medio, sumaMediaTotal: Math.round(Object.values(medio).reduce((s, v) => s + v.seguridad + v.economia + v.respaldo_interno, 0) * 100) / 100 }
  corrida.auditoria = sumarAuditorias(corrida.partidas)
  corrida.medido = medirV3(dir)
  corrida.porPartida = corrida.partidas.map(x => ({ g: x.g, estado: x.estado, llamadas: x.medido.llamadas, segundosLlamadas: x.medido.segundosLlamadas, segundosReloj: x.reloj.segundos, tokens: x.medido.tokens, costoListaUsd: x.medido.costoListaUsd, erroresFormato: x.medido.erroresFormato, reparaciones: x.medido.reparaciones, fallidas: x.medido.fallidas }))
  corrida.avisos = corrida.partidas.filter(x => x.error).map(x => `p${x.g} inválida: ${x.error!.slice(0, 300)}`)
  const pedidos = new Set([p.condicion.modelos.arbitro.modelo, ...Object.values(p.condicion.modelos.jugadores).map(x => x.modelo)])
  const raros = corrida.medido.modelosEfectivos.filter(m => !pedidos.has(m))
  if (raros.length) corrida.avisos.push(`el CLI reportó ${raros.join(', ')}, que no se pidió`)
  if (corrida.medido.apiKeySources.some(s => s !== 'none')) corrida.avisos.push(`credencial distinta de la suscripción: apiKeySource=${corrida.medido.apiKeySources.join(', ')}`)
  if (corrida.auditoria.abstencionesConvertidas) corrida.avisos.push(`AUDITORÍA: ${corrida.auditoria.abstencionesConvertidas} abstención(es) convertida(s); debe ser 0`)
  if (corrida.auditoria.hechosSinDecision) corrida.avisos.push(`AUDITORÍA: ${corrida.auditoria.hechosSinDecision} hecho(s) de un jugador sin decisión suya; debe ser 0`)
  if (o.presupuesto) corrida.presupuesto = { antes: corrida.presupuesto?.antes ?? antes, despues: o.presupuesto.usadas(), tope: o.presupuesto.tope, registro: o.presupuesto.archivo }
  corrida.estado = corrida.partidas.some(x => x.estado === 'invalida') ? 'incompleta' : 'completa'
  corrida.actualizada = ahora().toISOString()
  escribir(f, corrida)
  return corrida
}

// ── Directo v3: el control, con la tabla de modelos y las fichas que se pidan ──
export interface PedidoDirectoV3 {
  dirPartidas: string
  preguntas: Preguntas
  ids?: string[]
  config: ConfigV3
  prompts: Prompts
  fichas: Fichas
  lanzar: Lanzador
  muestras?: number
  override?: string | null
  /** Sin `nueva`, una pregunta que ya tiene un directo completo bajo la misma condición se reutiliza. */
  nueva?: boolean
  env?: Lectura
  log?: (s: string) => void
  ahora?: () => Date
  cupo?: Cupo
}

/** La configuración con forma v1 que necesita el corredor del directo (`partida.ts`), sacada del motor v3. */
export function configDirectoV3(c: ConfigV3, prompts: Prompts, fichas: Fichas): Config {
  return { ...c, prompts: prompts.version, fichas: fichas.version, partida: { turnos: 1, partidas: 0, maxJugadores: c.partida.maxJugadores, esfuerzoJugador: '', esfuerzoArbitro: '', dados: 0, semilla: '' }, directo: { muestras: c.directo.muestras, esfuerzo: c.directo.esfuerzo ?? '' }, motorVersion: c.motorVersion }
}

/** Corre el directo de varias preguntas con UN cupo de procesos (tope duro). Devuelve las corridas (v1-forma, tipo directo). */
export async function correrDirectoV3(o: PedidoDirectoV3): Promise<Corrida[]> {
  const m = modeloPara('directo', null, o.config.modelos, o.override, o.env ?? entornoCasa)
  const cfg = configDirectoV3(o.config, o.prompts, o.fichas)
  const qs = o.preguntas.preguntas.filter(q => !o.ids || o.ids.includes(q.id))
  const cupo = o.cupo ?? new Cupo(o.config.concurrencia)
  const condicion: Condicion = { tipo: 'directo', modelo: m.modelo, modeloOrigen: m.origen, prompts: o.prompts, fichas: o.fichas, preguntas: o.preguntas, turnos: 1 }
  return todos(qs.map(async q => {
    if (!o.nueva) {
      const ya = directosDe(o.dirPartidas, q.id).find(c => c.estado === 'completa' && c.condicion.modelo === m.modelo && c.condicion.prompts === etiqueta(o.prompts) && c.condicion.fichas === etiqueta(o.fichas))
      if (ya) { o.log?.(`${q.id} · directo ya corrido (${ya.id}); se reutiliza (--nueva para sumar muestras)`); return ya }
    }
    return correrCorrida({ dirPartidas: o.dirPartidas, pregunta: q, condicion, config: cfg, prompts: o.prompts, fichas: o.fichas, lanzar: o.lanzar, n: o.muestras ?? o.config.directo.muestras, log: o.log, ahora: o.ahora, cupo })
  }))
}

/** Corridas del directo (forma v1, tipo directo) de una pregunta. */
export function directosDe(dirPartidas: string, qid: string): Corrida[] {
  const d = join(dirPartidas, qid)
  if (!existsSync(d)) return []
  const out: Corrida[] = []
  for (const c of readdirSync(d).sort()) {
    const f = join(d, c, 'corrida.json')
    if (!existsSync(f)) continue
    try { const x = JSON.parse(readFileSync(f, 'utf8')) as Corrida & { motor?: string }; if (!x.motor && x.tipo === 'directo') out.push(x) } catch { /* ilegible */ }
  }
  return out
}

/** Corridas v3 bajo `dirPartidas/mundo/`. */
export function corridasV3(dirPartidas: string): CorridaV3[] {
  const d = join(dirPartidas, DIR_MUNDO_V3)
  if (!existsSync(d)) return []
  const out: CorridaV3[] = []
  for (const c of readdirSync(d).sort()) {
    const f = join(d, c, 'corrida.json')
    if (!existsSync(f)) continue
    try { const x = JSON.parse(readFileSync(f, 'utf8')) as CorridaV3; if (x.motor === 'v3') out.push(x) } catch { /* ilegible */ }
  }
  return out
}
