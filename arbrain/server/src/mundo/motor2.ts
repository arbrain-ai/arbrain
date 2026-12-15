/**
 * Motor v2 (2 dic 2026): la partida v1 con las cuatro lecciones de la fase 1 (`ENTREGA.md` del laboratorio).
 *
 * 1. El árbitro no ve las fichas completas. Ve el PERFIL PÚBLICO de cada jugador (`motores/v2.json → arbitro.perfil`,
 *    solo campos de `CAMPOS_PUBLICOS`) y sus ACTOS (declaración, mensajes, decisiones, respuestas), nunca su
 *    `lectura` ni su `nota_para_mi`. `fugasDeFichas` lo revisa antes de cada llamada del árbitro: si lo que arma el
 *    motor lleva una ficha o una viñeta privada, la partida se detiene.
 * 2. El dado decide la EJECUCIÓN, no la intención. Cada decisión de un jugador lleva un id (`israel.d1`). El árbitro,
 *    sin ver dados, le pone a cada una su probabilidad de ejecutarse y qué pasa si sale o falla; el MOTOR tira los
 *    dados (`tirar`). Una abstención («no atacar») nunca se tira. Los eventos del mundo llevan «quien» y no pueden ser
 *    de un jugador. Luego el árbitro narra lo que salió citando ids: un hecho de un jugador sin decisión suya se
 *    rechaza, y una pregunta decidida cita lo que la decidió. (En la partida 5 de la fase 1, Israel decidió no atacar
 *    y un dado de 1 contra 7 % lo hizo atacar; aquí eso no tiene por dónde entrar.)
 * 3. El modelo de cada actor sale de un solo lugar: `modeloPara` (config.json → modelos, si no el default del harness).
 *    Cada registro guarda el modelo pedido, su origen y el que reportó el CLI (evento init).
 * 4. Todo versionado: motor (`motores/v2.json`@huella), prompts, fichas, preguntas y modelos entran en la clave de la
 *    condición; los dados salen de una semilla sin azar de corrida (`semilla|pregunta|partidaG|turno`), así otro modelo
 *    juega con los mismos dados y la comparación es pareada.
 *
 * Una partida v2 = los actores de una pregunta (la principal), en los turnos del calendario de la fase 1, adjudicando
 * la principal y sus ACOMPAÑANTES (las preguntas cuyos actores juegan todos y cuya fecha cae en el calendario). Se
 * juega hasta que todas quedan decididas. Probabilidad por pregunta: (k + 0.5)/(n + 1), como la fase 1.
 */
import { randomBytes } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { CAMPOS_PRIVADOS, CAMPOS_PUBLICOS, etiqueta, rellenar, type ConfigV2, type Fichas, type Preguntas, type Prompts, type Version } from './datos.js'
import { jeffreys, normal } from './fase1.js'
import { entornoCasa, modeloPara, type Lanzador, type Lectura, type ModeloElegido } from './modelo.js'
import { Cupo, dados as dadosDe, dossiersTexto, escribir, fechaEs, fichaTexto, leerJson, llamada, validarDiplomacia, type CtxLlamada, type Registro, type TurnoDef } from './partida.js'
import { Detenido, esDetenido, estimarV2, todos, type Presupuesto } from './presupuesto.js'
import type { Ficha, Pregunta, Vineta } from './tipos.js'

const lista = (xs: unknown): Record<string, unknown>[] => Array.isArray(xs) ? xs.filter(x => x && typeof x === 'object') as Record<string, unknown>[] : []
const texto = (v: unknown) => typeof v === 'string' ? v.trim() : ''
const prob = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1

// ── Lección 1: lo que ve el árbitro ──
const vin = (xs: Vineta[]) => xs.map(x => `- ${x.lectura && !/^\s*(\*\*)?lectura/i.test(x.texto) ? '(lectura) ' : ''}${x.texto}`).join('\n') || '- (sin datos)'

/** El perfil público de un jugador: solo campos de `CAMPOS_PUBLICOS`. Pedir uno privado es un error de diseño. */
export function perfilPublico(f: Ficha, campos: readonly string[]): string {
  const fuera = campos.filter(c => !(CAMPOS_PUBLICOS as readonly string[]).includes(c))
  if (fuera.length) throw new Error(`lección 1: el perfil del árbitro no puede llevar ${fuera.join(', ')}`)
  const partes: string[] = []
  for (const c of campos) {
    if (c === 'actor') partes.push(`# ${f.actor} (id: ${f.id})`)
    if (c === 'rol') partes.push(`Rol en el tablero: ${f.rol}`)
    if (c === 'rango' && f.rango) partes.push(`Clase: ${f.rango}`)
    if (c === 'quienDecide') partes.push(`Quién decide de verdad: ${f.quienDecide}`)
    if (c === 'recursos') partes.push(`Con qué cuenta (recursos):\n${vin(f.recursos)}`)
  }
  return partes.join('\n')
}

/** Viñetas privadas de una ficha (lo que quiere, calla, sabe y lee), para buscarlas en lo que va al árbitro. */
const privadas = (f: Ficha) => (CAMPOS_PRIVADOS.filter(c => c !== 'fuentes' && c !== 'otras') as (keyof Ficha)[])
  .flatMap(c => ((f[c] as Vineta[] | undefined) ?? []).map(v => ({ campo: String(c), texto: v.texto.trim() })))
  .concat(f.otras.flatMap(o => o.vinetas.map(v => ({ campo: `otras:${o.titulo}`, texto: v.texto.trim() }))))

/**
 * Lección 1 en tiempo de corrida: lo que el motor arma para el árbitro (sistema y plantillas, sin el texto que
 * escribieron los modelos) no puede llevar la ficha completa de un jugador ni ninguna de sus viñetas privadas.
 */
export function fugasDeFichas(t: string, fichas: Ficha[]): string[] {
  const out: string[] = []
  for (const f of fichas) {
    if (t.includes(fichaTexto(f))) out.push(`${f.id}: la ficha completa`)
    for (const p of privadas(f)) if (p.texto.length >= 40 && t.includes(p.texto)) { out.push(`${f.id}.${p.campo}: «${p.texto.slice(0, 60)}…»`); break }
  }
  return out
}

// ── Nombres: un «evento del mundo» no puede ser un acto de un jugador ──
/** Jugadores que un texto nombra (id, nombre del actor o alias de `motores/v2.json`), por palabra completa. */
export function nombrados(t: string, jugadores: string[], fichas: Record<string, Ficha>, alias: Record<string, string[]>): string[] {
  const s = ` ${normal(t)} `
  return jugadores.filter(j => [j, fichas[j]?.actor ?? '', ...(alias[j] ?? [])].some(a => { const n = normal(a); return n.length > 1 && s.includes(` ${n} `) }))
}

// ── Decisiones con id ──
export interface Decision { id: string; actor: string; accion: string; tipo: 'accion' | 'abstencion'; cuando: string; condicion: string }

export function validarAccionesV2(r: Record<string, unknown>) {
  const ds = lista(r.decisiones)
  if (!ds.length) throw new Error('acciones sin decisiones')
  for (const d of ds) {
    if (!texto(d.accion)) throw new Error('acciones: cada decisión necesita «accion»')
    d.tipo = normal(String(d.tipo ?? '')).startsWith('absten') ? 'abstencion' : 'accion'
  }
  r.decisiones = ds.slice(0, 5)
  if (typeof (r.nota_para_mi ?? '') !== 'string') throw new Error('acciones: nota_para_mi no es texto')
  return r
}

export const decisionesDe = (acc: Record<string, Registro>, jugadores: string[]): Decision[] =>
  jugadores.flatMap(j => lista(acc[j].respuesta.decisiones).map((d, i) => ({
    id: `${j}.d${i + 1}`, actor: j, accion: texto(d.accion), tipo: d.tipo === 'abstencion' ? 'abstencion' as const : 'accion' as const, cuando: texto(d.cuando), condicion: texto(d.condicion),
  })))

// ── Fase A: adjudicar (sin dados) ──
export interface Lugar { nombre: string; lon: number; lat: number; origen: string }
export interface AdjDecision { id: string; p: number; siEjecuta: string; siFalla: string; dependeDe: string[]; aplica: boolean; lugar: Lugar | null }
export interface EventoMundo { id: string; evento: string; quien: string; p: number; siOcurre: string; dependeDe: string[]; lugar: Lugar | null }
export interface Adjudicacion { pPreguntas: Record<string, number>; decisiones: AdjDecision[]; eventos: EventoMundo[] }

const ORIGEN_ARBITRO = 'árbitro (coordenada del modelo, sin verificar)'
function lugarDe(x: Record<string, unknown>, avisos?: string[], id?: string): Lugar | null {
  const lon = Number(x.lon), lat = Number(x.lat)
  if (x.lon === undefined && x.lat === undefined) return null
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90 || (lon === 0 && lat === 0)) { avisos?.push(`${id ?? '?'}: coordenada inválida (${String(x.lon)}, ${String(x.lat)}), descartada`); return null }
  return { nombre: texto(x.lugar) || '(sin nombre)', lon, lat, origen: ORIGEN_ARBITRO }
}

export interface ReglasAdjudicar { decisiones: Decision[]; preguntas: string[]; jugadores: string[]; fichas: Record<string, Ficha>; alias: Record<string, string[]>; maxEventos: number }

/** Valida (y normaliza en su sitio) la respuesta de la fase A. Junta todos los errores para que el reintento los vea. */
export function validarAdjudicacion(r: Record<string, unknown>, o: ReglasAdjudicar, avisos: string[] = []): Record<string, unknown> {
  const err: string[] = []
  const pq = (r.p_preguntas && typeof r.p_preguntas === 'object' ? r.p_preguntas : {}) as Record<string, unknown>
  for (const q of o.preguntas) if (!prob(pq[q])) err.push(`p_preguntas.${q} debe ser un número entre 0 y 1`)
  const esperadas = new Map(o.decisiones.map(d => [d.id, d]))
  const evs = lista(r.eventos_mundo ?? [])
  if (evs.length > o.maxEventos) err.push(`eventos_mundo: ${evs.length} > ${o.maxEventos}`)
  evs.forEach((e, i) => { if (!texto(e.id)) e.id = `m${i + 1}` })
  const idsEv = evs.map(e => String(e.id))
  const conocidos = new Set([...esperadas.keys(), ...idsEv])
  const deps = (x: Record<string, unknown>, id: string) => {
    const d = Array.isArray(x.depende_de) ? x.depende_de.map(String) : []
    for (const k of d) if (!conocidos.has(k) || k === id) err.push(`${id}: depende_de «${k}» no es una decisión ni un evento de este turno`)
    x.depende_de = d
  }
  const vistas = new Set<string>()
  for (const x of lista(r.decisiones)) {
    const id = texto(x.id)
    const d = esperadas.get(id)
    if (!d) { err.push(`decisiones: «${id}» no es un id de este turno (son ${[...esperadas.keys()].join(', ')})`); continue }
    if (vistas.has(id)) { err.push(`decisiones: «${id}» aparece dos veces`); continue }
    vistas.add(id)
    if (d.tipo === 'abstencion') { if (x.p !== 1) avisos.push(`${id}: abstención con p=${String(x.p)}; se cumple siempre (p 1)`); x.p = 1 }
    else {
      if (!prob(x.p)) err.push(`${id}: p debe ser un número entre 0 y 1`)
      if (!texto(x.si_ejecuta) || !texto(x.si_falla)) err.push(`${id}: faltan si_ejecuta o si_falla`)
    }
    deps(x, id)
    x.aplica = x.aplica !== false
  }
  for (const id of esperadas.keys()) if (!vistas.has(id)) err.push(`decisiones: falta «${id}»`)
  if (new Set(idsEv).size !== idsEv.length) err.push('eventos_mundo: ids repetidos')
  for (const e of evs) {
    const id = String(e.id)
    if (esperadas.has(id)) err.push(`eventos_mundo: «${id}» es un id de decisión`)
    if (!texto(e.evento)) err.push(`${id}: falta «evento»`)
    if (!prob(e.p)) err.push(`${id}: p debe ser un número entre 0 y 1`)
    const quien = texto(e.quien)
    if (!quien) err.push(`${id}: «quien» es obligatorio (el actor que no juega y lo hace, o «nadie»)`)
    else {
      const n = nombrados(quien, o.jugadores, o.fichas, o.alias)
      if (n.length) err.push(`${id}: «quien» = «${quien}» es o nombra a un jugador (${n.join(', ')}). Un acto de un jugador solo sale de sus decisiones; un evento del mundo es de quien no juega (nómbralo sin mencionar a un jugador) o de «nadie»`)
    }
    deps(e, id)
  }
  if (err.length) throw new Error(`adjudicación rechazada: ${err.slice(0, 10).join(' · ')}${err.length > 10 ? ` · (+${err.length - 10})` : ''}`)
  r.eventos_mundo = evs
  return r
}

export function adjudicacionDe(r: Record<string, unknown>, avisos: string[] = []): Adjudicacion {
  return {
    pPreguntas: Object.fromEntries(Object.entries((r.p_preguntas ?? {}) as Record<string, number>)),
    decisiones: lista(r.decisiones).map(x => ({ id: texto(x.id), p: Number(x.p), siEjecuta: texto(x.si_ejecuta), siFalla: texto(x.si_falla), dependeDe: (x.depende_de as string[]) ?? [], aplica: x.aplica !== false, lugar: lugarDe(x, avisos, texto(x.id)) })),
    eventos: lista(r.eventos_mundo).map(e => ({ id: String(e.id), evento: texto(e.evento), quien: texto(e.quien), p: Number(e.p), siOcurre: texto(e.si_ocurre), dependeDe: (e.depende_de as string[]) ?? [], lugar: lugarDe(e, avisos, String(e.id)) })),
  }
}

// ── Los dados los tira el motor ──
export type Resultado = 'ejecuta' | 'falla' | 'no_aplica' | 'ocurre' | 'no_ocurre'
export interface Desenlace {
  id: string
  clase: 'decision' | 'mundo'
  /** Id del jugador (decisiones) o null (mundo). */
  actor: string | null
  /** Quién lo hace: el id del jugador o el «quien» del evento. */
  quien: string
  tipo: 'accion' | 'abstencion' | 'evento'
  /** La decisión del jugador o el evento propuesto por el árbitro. */
  texto: string
  p: number | null
  dado: string | null
  valor: number | null
  resultado: Resultado
  /** Lo que pasó: si_ejecuta / si_falla / si_ocurre, o la decisión misma (abstención). */
  consecuencia: string
  /** La intención la decide siempre el jugador; la ejecución, el dado. Sin dado: la abstención es del jugador y lo
   *  que no aplica, del árbitro (que mapeó su condición). */
  decide: 'jugador' | 'dado' | 'arbitro'
  dependeDe: string[]
  lugar: Lugar | null
}
export const OCURRIO: Resultado[] = ['ejecuta', 'ocurre']

/**
 * Tira los dados de un turno. Cada acción aplicable y cada evento del mundo recibe un dado por orden (decisiones en el
 * orden de los jugadores y luego eventos); la asignación no depende de lo que salga. Un dependiente se tira solo si lo
 * que lo dispara ocurrió. Ocurre si dado ≤ round(100·p), la regla de la fase 1.
 */
export function tirar(decisiones: Decision[], adj: Adjudicacion, d: number[], sedes: ConfigV2['sedes'] = {}): { desenlaces: Desenlace[]; avisos: string[] } {
  const avisos: string[] = []
  const porId = new Map(adj.decisiones.map(x => [x.id, x]))
  type Item = { id: string; dec?: Decision; adj?: AdjDecision; ev?: EventoMundo; k: number | null }
  const items: Item[] = []
  let k = 0
  for (const dec of decisiones) {
    const a = porId.get(dec.id)
    if (!a) throw new Error(`sin adjudicación para ${dec.id}`)
    items.push({ id: dec.id, dec, adj: a, k: dec.tipo === 'accion' && a.aplica ? k++ : null })
  }
  for (const ev of adj.eventos) items.push({ id: ev.id, ev, k: k++ })
  if (k > d.length) throw new Error(`faltan dados: el turno pide ${k} y hay ${d.length} (motores/v2.json → partida.dados)`)
  const res = new Map<string, Resultado>()
  const lugarDec = (dec: Decision, a: AdjDecision): Lugar | null => a.lugar ?? (sedes[dec.actor] ? { nombre: sedes[dec.actor].lugar, lon: sedes[dec.actor].lon, lat: sedes[dec.actor].lat, origen: 'sede del actor (motores/v2.json → sedes)' } : null)
  const fuera: Record<string, { p: number | null; dado: string | null; valor: number | null }> = {}
  for (let vuelta = 0; vuelta <= items.length; vuelta++) {
    let avanzo = false
    for (const it of items) {
      if (res.has(it.id)) continue
      const deps = it.dec ? (it.dec.tipo === 'abstencion' ? [] : it.adj!.dependeDe) : it.ev!.dependeDe
      if (deps.some(x => !res.has(x))) continue
      avanzo = true
      const disparo = deps.every(x => OCURRIO.includes(res.get(x)!))
      if (it.dec?.tipo === 'abstencion') { res.set(it.id, 'ejecuta'); fuera[it.id] = { p: 1, dado: null, valor: null }; continue }
      const p = it.dec ? it.adj!.p : it.ev!.p
      if ((it.dec && !it.adj!.aplica) || !disparo || it.k === null) { res.set(it.id, it.dec ? 'no_aplica' : 'no_ocurre'); fuera[it.id] = { p, dado: null, valor: null }; continue }
      const valor = d[it.k]
      const sale = valor <= Math.round(100 * p)
      res.set(it.id, it.dec ? (sale ? 'ejecuta' : 'falla') : (sale ? 'ocurre' : 'no_ocurre'))
      fuera[it.id] = { p, dado: `D${it.k + 1}`, valor }
    }
    if (!avanzo) break
  }
  for (const it of items) if (!res.has(it.id)) { avisos.push(`${it.id}: dependencia circular; no aplica`); res.set(it.id, it.dec ? 'no_aplica' : 'no_ocurre'); fuera[it.id] = { p: it.dec ? it.adj!.p : it.ev!.p, dado: null, valor: null } }
  const desenlaces = items.map((it): Desenlace => {
    const r = res.get(it.id)!, f = fuera[it.id]
    if (it.dec) {
      const a = it.adj!
      const consecuencia = it.dec.tipo === 'abstencion' ? it.dec.accion : r === 'ejecuta' ? a.siEjecuta : r === 'falla' ? a.siFalla : ''
      return { id: it.id, clase: 'decision', actor: it.dec.actor, quien: it.dec.actor, tipo: it.dec.tipo, texto: it.dec.accion, ...f, resultado: r, consecuencia, decide: f.dado ? 'dado' : it.dec.tipo === 'abstencion' ? 'jugador' : 'arbitro', dependeDe: it.dec.tipo === 'abstencion' ? [] : a.dependeDe, lugar: lugarDec(it.dec, a) }
    }
    const e = it.ev!
    return { id: e.id, clase: 'mundo', actor: null, quien: e.quien, tipo: 'evento', texto: e.evento, ...f, resultado: r, consecuencia: r === 'ocurre' ? (e.siOcurre || e.evento) : '', decide: f.dado ? 'dado' : 'arbitro', dependeDe: e.dependeDe, lugar: e.lugar }
  })
  return { desenlaces, avisos }
}

// ── Fase B: crónica ──
export interface HechoV2 { fecha: string; hecho: string; quien: string; por: string[]; lugar: Lugar | null }
export interface ResolucionV2 { estado: 'SI' | 'NO' | 'ABIERTA'; fecha: string | null; explicacion: string; por: string[]; porDefecto: boolean }
export interface ReglasCronica { desenlaces: Desenlace[]; declarantes: string[]; jugadores: string[]; fichas: Record<string, Ficha>; alias: Record<string, string[]>; abiertas: { id: string; cierra: boolean }[] }

export function validarCronica(r: Record<string, unknown>, o: ReglasCronica, avisos: string[] = []): Record<string, unknown> {
  const err: string[] = []
  const des = new Map(o.desenlaces.map(d => [d.id, d]))
  const pub = new Set(o.declarantes.map(j => `${j}.pub`))
  const existe = (k: string) => des.has(k) || pub.has(k)
  const crono = lista(r.cronologia)
  if (!crono.length) err.push('cronologia vacía')
  if (crono.length > 15) { avisos.push(`cronologia con ${crono.length} hechos: se quedan 15`); crono.splice(15) }
  crono.forEach((h, i) => {
    const et = `cronologia[${i}]`
    if (!texto(h.hecho)) err.push(`${et}: falta «hecho»`)
    const por = Array.isArray(h.por) ? h.por.map(String) : []
    for (const k of por) if (!existe(k)) err.push(`${et}: por «${k}» no es un id de este turno`)
    // «quien» es quien LO HACE: un jugador (o varios, si es conjunto) o «mundo» / un actor que no juega.
    const q = texto(h.quien)
    const js = o.jugadores.includes(q) ? [q] : !q || normal(q) === 'mundo' ? [] : nombrados(q, o.jugadores, o.fichas, o.alias)
    h.quien = js[0] ?? 'mundo'
    if (js.length > 1) h.quienes = js
    if (q && q !== h.quien) h.quien_texto = q
    for (const j of js) if (!por.some(k => k === `${j}.pub` || (des.get(k)?.actor === j && des.get(k)?.resultado !== 'no_aplica'))) err.push(`${et}: hecho atribuido a ${j} sin una decisión suya que haya aplicado (por: ${por.join(', ') || 'vacío'}); un jugador solo hace lo que decidió. Si lo hace alguien que no juega, ponlo en «quien» sin nombrar a un jugador`)
    h.por = por
  })
  if (!texto(r.estado_del_tablero)) err.push('falta estado_del_tablero')
  const res = (r.resoluciones && typeof r.resoluciones === 'object' ? r.resoluciones : {}) as Record<string, Record<string, unknown>>
  for (const q of o.abiertas) {
    const x = res[q.id]
    if (!x || typeof x !== 'object') { err.push(`resoluciones: falta ${q.id}`); continue }
    const estado = normal(String(x.estado ?? '')).toUpperCase()
    if (!['SI', 'NO', 'ABIERTA'].includes(estado)) { err.push(`${q.id}: estado debe ser SI, NO o ABIERTA`); continue }
    x.estado = estado
    if (q.cierra && estado === 'ABIERTA') err.push(`${q.id}: es su último turno; no puede quedar ABIERTA`)
    const por = Array.isArray(x.por) ? x.por.map(String) : []
    for (const k of por) {
      if (!existe(k)) err.push(`${q.id}: por «${k}» no es un id de este turno`)
      else if (des.has(k) && !['ejecuta', 'falla', 'ocurre'].includes(des.get(k)!.resultado)) err.push(`${q.id}: por «${k}» no pasó (${des.get(k)!.resultado}); no puede decidir la pregunta`)
    }
    x.por = por
    x.por_defecto = x.por_defecto === true
    if (estado !== 'ABIERTA' && !por.length && !(x.por_defecto && q.cierra)) err.push(`${q.id}: ${estado} sin causa. Cita en «por» los ids que la deciden, o «por_defecto»: true solo si se decide en su fecha límite porque no pasó nada`)
    if (x.por_defecto && !q.cierra) err.push(`${q.id}: «por_defecto» solo vale en su último turno`)
    // No hacer algo no cambia el mundo: una pregunta no se decide antes de tiempo citando solo abstenciones.
    if (estado !== 'ABIERTA' && por.length && !x.por_defecto && !por.some(k => pub.has(k) || (des.has(k) && des.get(k)!.tipo !== 'abstencion'))) err.push(`${q.id}: ${estado} citando solo abstenciones; cita lo que pasó (una acción ejecutada o fallida, un evento del mundo, una declaración), o «por_defecto» en su último turno`)
  }
  for (const k of Object.keys(res)) if (!o.abiertas.some(q => q.id === k)) { avisos.push(`resoluciones: ${k} no estaba abierta; se ignora`); delete res[k] }
  if (err.length) throw new Error(`crónica rechazada: ${err.slice(0, 10).join(' · ')}${err.length > 10 ? ` · (+${err.length - 10})` : ''}`)
  r.cronologia = crono
  r.resoluciones = res
  return r
}

// ── Textos para las plantillas ──
const listaMensajes = (xs: unknown, campo: string) => lista(xs).map(m => `  - a ${String(m[campo])}: ${texto(m.texto ?? m.respuesta)}`).join('\n')

/** Los ACTOS de cada jugador para el árbitro (lección 1): ni su lectura ni su nota para sí. */
export function jugadasTexto(jugadores: string[], fichas: Record<string, Ficha>, dip: Record<string, Registro>, acc: Record<string, Registro>): string {
  return jugadores.map(j => {
    const d = dip[j].respuesta, a = acc[j].respuesta
    return [`## ${j} (${fichas[j].actor})`, `Declaración pública: ${texto(d.declaracion_publica) || '(ninguna)'}`,
      `Mensajes privados que envió:\n${listaMensajes(d.mensajes_privados, 'para') || '  (ninguno)'}`,
      `Respuestas a mensajes recibidos:\n${lista(a.respuestas).map(x => `  - a ${String(x.a)}: ${texto(x.respuesta)}`).join('\n') || '  (ninguna)'}`].join('\n')
  }).join('\n\n')
}

export const decisionesTexto = (ds: Decision[], fichas: Record<string, Ficha>) =>
  ds.map(d => `- ${d.id} · ${fichas[d.actor].actor} · ${d.tipo === 'abstencion' ? 'ABSTENCIÓN' : 'acción'} · cuándo: ${d.cuando || '—'} · condición: ${d.condicion || '—'}\n  «${d.accion}»`).join('\n')

export function preguntasTexto(qs: Pregunta[], t: TurnoDef): string {
  return qs.map(q => `### ${q.id} (fecha límite ${q.fechaResolucion}${q.fechaResolucion <= t.hasta ? ' · SE CIERRA EN ESTE TURNO' : ''}): ${q.preguntaEs}\nOriginal: ${q.preguntaOriginal}\nSolo cuentan hechos posteriores a la creación del mercado (${q.mercadoCreado.slice(0, 10)}).\nCriterio exacto:\n${q.criterio}`).join('\n\n')
}

const RESULTADO_TXT: Record<Resultado, string> = { ejecuta: 'EJECUTA', falla: 'FALLA', no_aplica: 'NO APLICA (su condición no se dio)', ocurre: 'OCURRE', no_ocurre: 'NO OCURRE' }
export function desenlacesTexto(ds: Desenlace[], fichas: Record<string, Ficha>): string {
  return ds.map(d => {
    const quien = d.clase === 'decision' ? fichas[d.actor!].actor : `mundo (${d.quien})`
    const azar = d.dado ? ` · p=${d.p} · ${d.dado}=${d.valor}` : d.tipo === 'abstencion' ? ' · abstención, sin dado' : ''
    const res = d.tipo === 'abstencion' ? 'SE CUMPLE' : RESULTADO_TXT[d.resultado]
    return `- ${d.id} · ${quien}${azar} → ${res}${d.consecuencia && d.tipo !== 'abstencion' ? `: ${d.consecuencia}` : ''}\n  [${d.clase === 'decision' ? 'decisión' : 'evento'}: ${d.texto}]`
  }).join('\n')
}

// ── Condición, turnos y preguntas ──
export interface ModelosV2 { arbitro: ModeloElegido; jugadores: Record<string, ModeloElegido> }
export interface CondicionV2 { motor: Version; prompts: Version; fichas: Version; preguntas: Version; jugadores: string[]; modelos: ModelosV2 }

/** Los modelos de una partida, uno por actor (lección 3). */
export function modelosV2(jugadores: string[], tabla: ConfigV2['modelos'], override?: string | null, env: Lectura = entornoCasa): ModelosV2 {
  return { arbitro: modeloPara('arbitro', null, tabla, override, env), jugadores: Object.fromEntries(jugadores.map(j => [j, modeloPara('jugador', j, tabla, override, env)])) }
}
export function modelosTexto(m: ModelosV2): string {
  const todos = [m.arbitro.modelo, ...Object.values(m.jugadores).map(x => x.modelo)]
  if (new Set(todos).size === 1) return todos[0]
  return [`arbitro=${m.arbitro.modelo}`, ...Object.keys(m.jugadores).sort().map(j => `${j}=${m.jugadores[j].modelo}`)].join(';')
}
/** Clave de la condición: lo que hace que dos corridas sean comparables y se sumen en el arnés. */
export const claveV2 = (c: CondicionV2) =>
  `simulacion|motor ${etiqueta(c.motor)}|modelos ${modelosTexto(c.modelos)}|prompts ${etiqueta(c.prompts)}|fichas ${etiqueta(c.fichas)}|jugadores ${[...c.jugadores].sort().join(',')}`

/** La principal y, si se pide, sus acompañantes: preguntas cuyos actores juegan todos y cuya fecha cae en el calendario. */
export function preguntasDePartida(principal: Pregunta, todas: Pregunta[], jugadores: string[], cal: ConfigV2['calendario'], acompanantes: boolean): Pregunta[] {
  const desde = cal.turnos[0].desde, hasta = cal.turnos.at(-1)!.hasta
  const dentro = (q: Pregunta) => q.fechaResolucion >= desde && q.fechaResolucion <= hasta
  if (!dentro(principal)) throw new Error(`${principal.id} resuelve el ${principal.fechaResolucion}, fuera del calendario (${desde} a ${hasta})`)
  const otras = acompanantes ? todas.filter(q => q.id !== principal.id && dentro(q) && q.actores.every(a => jugadores.includes(a))) : []
  return [principal, ...otras].sort((a, b) => a.id.localeCompare(b.id))
}

/** Los turnos del calendario hasta el que cierra la última pregunta. */
export function turnosV2(cal: ConfigV2['calendario'], preguntas: Pregunta[]): TurnoDef[] {
  const fin = preguntas.map(q => q.fechaResolucion).sort().at(-1)!
  const n = cal.turnos.findIndex(t => t.desde <= fin && fin <= t.hasta) + 1
  return cal.turnos.slice(0, n).map((t, i) => ({ id: t.id, n: i + 1, desde: t.desde, hasta: t.hasta, texto: `del ${fechaEs(t.desde)} al ${fechaEs(t.hasta)}`, ultimo: i === n - 1 }))
}
export const turnoDeCierre = (q: Pregunta, ts: TurnoDef[]) => ts.find(t => t.desde <= q.fechaResolucion && q.fechaResolucion <= t.hasta)!.n

/** Semilla de los dados de un turno: sin azar de corrida, para que otro modelo juegue con los mismos dados. */
export const semillaDados = (semilla: string, principal: string, g: number, turno: string) => `${semilla}|${principal}|partida${g}|${turno}`

// ── Partida ──
export interface AuditoriaV2 {
  decisiones: number; abstenciones: number; ejecutadas: number; fallidas: number; noAplica: number
  eventosMundo: number; eventosOcurridos: number
  /** Respuestas del árbitro que el motor rechazó (y por qué): cada una costó un reintento. */
  rechazosArbitro: string[]
  /** Eventos del mundo cuyo texto nombra a un jugador: para revisar a mano que no sean un acto suyo disfrazado. */
  mundoNombraJugador: { turno: string; id: string; quien: string; texto: string; nombra: string[]; resultado: Resultado }[]
  /** Acciones a las que el árbitro les dio p < 0.2: ¿ejecución difícil o una intención vetada por la puerta de atrás? */
  ejecucionImprobable: { turno: string; id: string; p: number; texto: string; resultado: Resultado }[]
  fugas: string[]
}
const auditoriaVacia = (): AuditoriaV2 => ({ decisiones: 0, abstenciones: 0, ejecutadas: 0, fallidas: 0, noAplica: 0, eventosMundo: 0, eventosOcurridos: 0, rechazosArbitro: [], mundoNombraJugador: [], ejecucionImprobable: [], fugas: [] })

export interface ResumenPartidaV2 {
  g: number
  estado: 'completa' | 'invalida'
  resoluciones: Record<string, { estado: 'SI' | 'NO'; turno: string; fecha: string | null; explicacion: string; por: string[]; porDefecto: boolean }>
  /** La p que el árbitro escribió para cada pregunta la primera vez que la vio abierta (antes de dados). */
  pArbitro: Record<string, number>
  turnosJugados: string[]
  auditoria: AuditoriaV2
  error?: string
}

export interface CorridaV2 {
  id: string
  motor: 'v2'
  pregunta: string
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
  partidas: ResumenPartidaV2[]
  resultados: Record<string, { p: number | null; k: number; n: number; pCruda: number | null; pArbitro: number | null; invalidas: number }>
  /** El de la pregunta principal, con la forma de v1 (para quien lea `resultado`). */
  resultado: { p: number | null; k: number; n: number; pCruda: number | null; pArbitroT1: number | null; invalidas: number }
  medido: { modelosEfectivos: string[]; porActor: Record<string, string[]>; apiKeySources: string[]; herramientas: number[]; llamadas: number; reintentos: number; segundosLlamadas: number; costoListaUsd: number; versionesCli: string[] }
  auditoria: AuditoriaV2
  presupuesto?: { antes: number; despues: number; tope: number; registro: string }
  avisos: string[]
}

export interface CtxV2 extends CtxLlamada {
  dir: string
  config: ConfigV2
  prompts: Prompts
  fichas: Fichas
  condicion: CondicionV2
  principal: Pregunta
  preguntas: Pregunta[]
  turnos: TurnoDef[]
  /** Los dados (inyectable en pruebas). */
  tirarDados?: (semilla: string, n: number) => number[]
}

const tid = (g: number) => `partida-${String(g).padStart(2, '0')}`

/** Juega UNA partida v2. Un fallo de validación la marca inválida (no tumba la corrida); un `Detenido` se propaga. */
export async function jugarPartidaV2(cx: CtxV2, corridaId: string, g: number): Promise<ResumenPartidaV2> {
  const { prompts, fichas, config, condicion } = cx
  const F = fichas.fichas
  const ids = condicion.jugadores
  const dirP = join(cx.dir, tid(g))
  const avisos: string[] = []
  const aud = auditoriaVacia()
  const dossiers = dossiersTexto(fichas)
  const fin = cx.turnos.at(-1)!.hasta
  const sisJugador = rellenar(prompts.plantillas['jugador-sistema'], { dossiers, fecha_inicio: fechaEs(config.inicio), fecha_fin: fechaEs(fin), n_turnos: String(cx.turnos.length) }, 'jugador-sistema', avisos)
  const vigilar = (t: string, donde: string) => { const f = fugasDeFichas(t, ids.map(j => F[j])); if (f.length) { aud.fugas.push(...f.map(x => `${donde}: ${x}`)); throw new Error(`lección 1: lo que el motor arma para el árbitro (${donde}) lleva ${f.join('; ')}`) } }
  let sisArbitro = ''

  const crono: Record<string, unknown>[] = []
  let estado = `Es el inicio de la partida: el tablero es el de los dossiers al ${fechaEs(config.inicio)}.`
  const memoria: Record<string, string[]> = Object.fromEntries(ids.map(j => [j, []]))
  const decididas: ResumenPartidaV2['resoluciones'] = {}
  const pArbitro: Record<string, number> = {}
  const jugados: string[] = []
  const rechazos = (r: Registro, t: string) => { for (const x of r.rechazos ?? []) aud.rechazosArbitro.push(`${t}: ${x.slice(0, 300)}`) }
  const resumen = (e: ResumenPartidaV2['estado'], error?: string): ResumenPartidaV2 => ({ g, estado: e, resoluciones: decididas, pArbitro, turnosJugados: jugados, auditoria: aud, ...(error ? { error } : {}) })
  try {
    sisArbitro = rellenar(prompts.plantillas['arbitro-sistema'], { dossiers, perfiles: ids.map(j => perfilPublico(F[j], config.arbitro.perfil)).join('\n\n---\n\n'), fecha_inicio: fechaEs(config.inicio), fecha_fin: fechaEs(fin) }, 'arbitro-sistema', avisos)
    vigilar(sisArbitro, 'arbitro-sistema')
    for (const t of cx.turnos) {
      const abiertas = cx.preguntas.filter(q => !decididas[q.id] && turnoDeCierre(q, cx.turnos) >= t.n)
      if (!abiertas.length) break
      jugados.push(t.id)
      const dirT = join(dirP, t.id)
      const et = `${corridaId}/p${g}/${t.id}`
      const cronoTxt = crono.length ? JSON.stringify(crono.map(c => ({ fecha: c.fecha, hecho: c.hecho })), null, 0) : '(nada aún)'
      const base = (j: string) => ({ actor: F[j].actor, id: j, turno: String(t.n), n_turnos: String(cx.turnos.length), periodo: t.texto, ficha: fichaTexto(F[j]), cronologia: cronoTxt, estado, memoria: memoria[j].join('\n\n') || '(primer turno: sin memoria previa)', otros: ids.filter(x => x !== j).join(', ') || '(nadie más)' })
      const jug = (j: string) => condicion.modelos.jugadores[j]
      // 1 · diplomacia
      const dip = Object.fromEntries(await todos(ids.map(async j => [j, await llamada(cx, join(dirT, 'diplomacia', `${j}.json`), {
        etiqueta: `${et}/diplomacia/${j}`, rol: 'jugador', actor: j, modelo: jug(j), esfuerzo: config.partida.esfuerzoJugador, sistema: sisJugador,
        entrada: rellenar(prompts.plantillas['jugador-diplomacia'], base(j), 'jugador-diplomacia', avisos),
        validar: (r, a) => validarDiplomacia(r, ids.filter(x => x !== j), a),
      })] as const)))
      // 2 · acciones (simultáneas)
      const publico = ids.map(x => texto(dip[x].respuesta.declaracion_publica) ? `- ${x}: ${texto(dip[x].respuesta.declaracion_publica)}` : '').filter(Boolean).join('\n') || '(ninguna)'
      const acc = Object.fromEntries(await todos(ids.map(async j => {
        const buzon = ids.filter(x => x !== j).flatMap(x => lista(dip[x].respuesta.mensajes_privados).filter(m => String(m.para).trim().toLowerCase() === j).map(m => `- de ${x}: ${texto(m.texto)}`)).join('\n') || '(ninguno)'
        return [j, await llamada(cx, join(dirT, 'acciones', `${j}.json`), {
          etiqueta: `${et}/acciones/${j}`, rol: 'jugador', actor: j, modelo: jug(j), esfuerzo: config.partida.esfuerzoJugador, sistema: sisJugador,
          entrada: rellenar(prompts.plantillas['jugador-acciones'], { ...base(j), declaraciones: publico, buzon, lo_que_dijiste: JSON.stringify(dip[j].respuesta) }, 'jugador-acciones', avisos),
          validar: r => validarAccionesV2(r),
        })] as const
      })))
      const decisiones = decisionesDe(acc, ids)
      // 3 · árbitro, fase A: adjudicar sin dados
      const jugadas = jugadasTexto(ids, F, dip, acc)
      const valoresA = { turno: String(t.n), n_turnos: String(cx.turnos.length), periodo: t.texto, cronologia: crono.length ? cronoTxt : '(inicio)', estado, decisiones: decisionesTexto(decisiones, F), preguntas: preguntasTexto(abiertas, t), max_eventos: String(config.partida.maxEventosMundo) }
      vigilar(rellenar(prompts.plantillas['arbitro-adjudicar'], { ...valoresA, jugadas: '«jugadas»', decisiones: '«decisiones»', estado: '«estado»', cronologia: '«cronología»' }, 'arbitro-adjudicar'), 'arbitro-adjudicar')
      const regA = await llamada(cx, join(dirT, 'arbitro-a.json'), {
        etiqueta: `${et}/arbitro-adjudicar`, rol: 'arbitro', modelo: condicion.modelos.arbitro, esfuerzo: config.partida.esfuerzoArbitro, sistema: sisArbitro,
        entrada: rellenar(prompts.plantillas['arbitro-adjudicar'], { ...valoresA, jugadas }, 'arbitro-adjudicar', avisos),
        validar: (r, a) => validarAdjudicacion(r, { decisiones, preguntas: abiertas.map(q => q.id), jugadores: ids, fichas: F, alias: config.alias, maxEventos: config.partida.maxEventosMundo }, a),
        intentos: config.partida.intentosArbitro, corregir: true,
      })
      rechazos(regA, `${t.id}/adjudicar`)
      const adj = adjudicacionDe(regA.respuesta, avisos)
      for (const q of abiertas) if (pArbitro[q.id] === undefined) pArbitro[q.id] = adj.pPreguntas[q.id]
      // 4 · los dados los tira el motor
      const semilla = semillaDados(config.partida.semilla, cx.principal.id, g, t.id)
      const d = (cx.tirarDados ?? dadosDe)(semilla, config.partida.dados)
      escribir(join(dirT, 'dados.json'), { semilla, formula: 'cyrb128 + mulberry32 (partida.ts → dados)', valores: d })
      const tiro = tirar(decisiones, adj, d, config.sedes)
      avisos.push(...tiro.avisos.map(x => `${t.id}: ${x}`))
      escribir(join(dirT, 'desenlaces.json'), { semilla, desenlaces: tiro.desenlaces })
      for (const x of tiro.desenlaces) {
        if (x.clase === 'decision') {
          aud.decisiones++
          if (x.tipo === 'abstencion') aud.abstenciones++
          if (x.resultado === 'ejecuta') aud.ejecutadas++; else if (x.resultado === 'falla') aud.fallidas++; else aud.noAplica++
          if (x.tipo === 'accion' && x.p !== null && x.p < 0.2) aud.ejecucionImprobable.push({ turno: t.id, id: x.id, p: x.p, texto: x.texto.slice(0, 200), resultado: x.resultado })
        } else {
          aud.eventosMundo++
          if (x.resultado === 'ocurre') aud.eventosOcurridos++
          const n = nombrados(`${x.texto} ${x.consecuencia}`, ids, F, config.alias)
          if (n.length) aud.mundoNombraJugador.push({ turno: t.id, id: x.id, quien: x.quien, texto: x.texto.slice(0, 200), nombra: n, resultado: x.resultado })
        }
      }
      // 5 · árbitro, fase B: crónica y resoluciones
      const declarantes = ids.filter(j => texto(dip[j].respuesta.declaracion_publica))
      const publicoB = declarantes.map(x => `- ${x}.pub · ${F[x].actor}: ${texto(dip[x].respuesta.declaracion_publica)}`).join('\n') || '(ninguna)'
      const valoresB = { turno: String(t.n), n_turnos: String(cx.turnos.length), periodo: t.texto, cronologia: crono.length ? cronoTxt : '(inicio)', estado, declaraciones: publicoB, desenlaces: desenlacesTexto(tiro.desenlaces, F), preguntas: preguntasTexto(abiertas, t) }
      vigilar(rellenar(prompts.plantillas['arbitro-cronica'], { ...valoresB, declaraciones: '«declaraciones»', desenlaces: '«desenlaces»', estado: '«estado»', cronologia: '«cronología»' }, 'arbitro-cronica'), 'arbitro-cronica')
      const regB = await llamada(cx, join(dirT, 'arbitro-b.json'), {
        etiqueta: `${et}/arbitro-cronica`, rol: 'arbitro', modelo: condicion.modelos.arbitro, esfuerzo: config.partida.esfuerzoArbitro, sistema: sisArbitro,
        entrada: rellenar(prompts.plantillas['arbitro-cronica'], valoresB, 'arbitro-cronica', avisos),
        validar: (r, a) => validarCronica(r, { desenlaces: tiro.desenlaces, declarantes, jugadores: ids, fichas: F, alias: config.alias, abiertas: abiertas.map(q => ({ id: q.id, cierra: turnoDeCierre(q, cx.turnos) === t.n })) }, a),
        intentos: config.partida.intentosArbitro, corregir: true,
      })
      rechazos(regB, `${t.id}/cronica`)
      const b = regB.respuesta
      crono.push(...lista(b.cronologia))
      estado = texto(b.estado_del_tablero)
      for (const j of ids) {
        const mias = tiro.desenlaces.filter(x => x.actor === j).map(x => `${x.id} (${x.tipo === 'abstencion' ? 'abstención' : 'acción'}): ${x.tipo === 'abstencion' ? 'se cumplió' : RESULTADO_TXT[x.resultado]}${x.consecuencia && x.tipo !== 'abstencion' ? ` — ${x.consecuencia}` : ''}`).join('\n')
        memoria[j].push(`[${t.id}, ${t.texto}] Tu lectura: ${texto(dip[j].respuesta.lectura)}\nTus decisiones y cómo salieron:\n${mias}\nNota para ti: ${texto(acc[j].respuesta.nota_para_mi)}`)
      }
      for (const [qid, x] of Object.entries(b.resoluciones as Record<string, Record<string, unknown>>)) {
        if (x.estado === 'SI' || x.estado === 'NO') decididas[qid] = { estado: x.estado, turno: t.id, fecha: x.fecha ? String(x.fecha) : null, explicacion: texto(x.explicacion), por: x.por as string[], porDefecto: x.por_defecto === true }
      }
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

/** Lo medido en todas las llamadas de la corrida: qué modelo contestó DE VERDAD a cada actor (evento init). */
function medirV2(dir: string): CorridaV2['medido'] {
  const m: CorridaV2['medido'] = { modelosEfectivos: [], porActor: {}, apiKeySources: [], herramientas: [], llamadas: 0, reintentos: 0, segundosLlamadas: 0, costoListaUsd: 0, versionesCli: [] }
  const add = <T>(xs: T[], v: T | null | undefined) => { if (v !== null && v !== undefined && !xs.includes(v)) xs.push(v) }
  const andar = (d: string) => {
    for (const n of readdirSync(d).sort()) {
      const p = join(d, n)
      if (statSync(p).isDirectory()) { andar(p); continue }
      const rel = relative(dir, p).split(sep).join('/')
      if (!/\/t\d+\/(diplomacia\/|acciones\/|arbitro-[ab]\.json)/.test(rel)) continue
      const r = leerJson<Registro>(p)
      m.llamadas += r.intentos; m.reintentos += r.intentos - 1; m.segundosLlamadas += r.segundos; m.costoListaUsd += r.costoListaUsd ?? 0
      add(m.modelosEfectivos, r.modeloEfectivo); add(m.apiKeySources, r.apiKeySource); add(m.herramientas, r.herramientas); add(m.versionesCli, r.versionCli)
      add((m.porActor[r.actor ?? r.rol] ??= []), r.modeloEfectivo)
    }
  }
  if (existsSync(dir)) andar(dir)
  m.segundosLlamadas = Math.round(m.segundosLlamadas); m.costoListaUsd = Math.round(m.costoListaUsd * 1000) / 1000
  return m
}

/** Primera partida libre de una condición: así sumar partidas (`--nueva`) usa dados nuevos y otro modelo, los mismos. */
export function siguientePartida(dirPartidas: string, principal: string, clave: string): number {
  const d = join(dirPartidas, principal)
  if (!existsSync(d)) return 1
  let max = 0
  for (const c of readdirSync(d)) {
    const f = join(d, c, 'corrida.json')
    if (!existsSync(f)) continue
    try { const x = JSON.parse(readFileSync(f, 'utf8')) as Partial<CorridaV2>; if (x.motor === 'v2' && x.clave === clave && x.diseno) max = Math.max(max, Number(x.diseno.primera) + Number(x.diseno.n) - 1) } catch { /* ilegible: no cuenta */ }
  }
  return max + 1
}

export interface PedidoV2 {
  dirPartidas: string
  principal: Pregunta
  preguntas: Preguntas
  config: ConfigV2
  prompts: Prompts
  fichas: Fichas
  lanzar: Lanzador
  n?: number
  primera?: number
  corridaId?: string
  /** `--modelo`: pisa la tabla para todos (solo para comparar). */
  override?: string | null
  acompanantes?: boolean
  proposito?: CorridaV2['proposito']
  nota?: string
  presupuesto?: Presupuesto
  env?: Lectura
  tirarDados?: (semilla: string, n: number) => number[]
  log?: (s: string) => void
  ahora?: () => Date
}

export function prepararV2(o: Pick<PedidoV2, 'principal' | 'preguntas' | 'config' | 'prompts' | 'fichas' | 'override' | 'acompanantes' | 'env'>) {
  const jugadores = o.principal.actores
  const faltan = jugadores.filter(j => !o.fichas.fichas[j])
  if (faltan.length) throw new Error(`Sin ficha en fichas/${o.fichas.version}: ${faltan.join(', ')}`)
  if (jugadores.length > o.config.partida.maxJugadores) throw new Error(`${jugadores.length} jugadores > maxJugadores (${o.config.partida.maxJugadores})`)
  const preguntas = preguntasDePartida(o.principal, o.preguntas.preguntas, jugadores, o.config.calendario, o.acompanantes ?? o.config.partida.acompanantes)
  const turnos = turnosV2(o.config.calendario, preguntas)
  const condicion: CondicionV2 = { motor: o.config.motorVersion, prompts: o.prompts, fichas: o.fichas, preguntas: o.preguntas, jugadores, modelos: modelosV2(jugadores, o.config.modelos, o.override, o.env) }
  return { jugadores, preguntas, turnos, condicion, clave: claveV2(condicion) }
}

/** Corre (o reanuda) una corrida v2 y deja `corrida.json`. */
export async function correrCorridaV2(o: PedidoV2): Promise<CorridaV2> {
  const ahora = () => (o.ahora?.() ?? new Date())
  const { config } = o
  const p = prepararV2(o)
  const id = o.corridaId ?? `${ahora().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-')}-v2-${randomBytes(2).toString('hex')}`
  const dir = join(o.dirPartidas, o.principal.id, id)
  const f = join(dir, 'corrida.json')
  let corrida: CorridaV2
  if (existsSync(f)) {
    corrida = leerJson<CorridaV2>(f)
    if (corrida.clave !== p.clave) throw new Error(`La corrida ${id} es de otra condición (${corrida.clave}); no se mezcla con ${p.clave}`)
  } else {
    const primera = o.primera ?? siguientePartida(o.dirPartidas, o.principal.id, p.clave)
    const n = o.n ?? config.partida.partidas
    // El motor se niega antes de empezar si la corrida no cabe en lo que queda (sin contar reintentos).
    const estimadas = estimarV2(n, p.turnos.length, p.jugadores.length)
    if (o.presupuesto && estimadas > o.presupuesto.restantes()) throw new Detenido('presupuesto', `La corrida pide hasta ${estimadas} llamadas (${n} partidas × ${p.turnos.length} turnos × ${2 * p.jugadores.length + 2}, sin reintentos) y quedan ${o.presupuesto.restantes()} de ${o.presupuesto.tope}: no se empieza. Pide menos partidas (--partidas) o más presupuesto.`)
    corrida = {
      id, motor: 'v2', pregunta: o.principal.id, preguntas: p.preguntas.map(q => q.id), tipo: 'simulacion', clave: p.clave,
      proposito: o.proposito ?? 'evaluacion', nota: o.nota ?? '',
      condicion: { motor: etiqueta(config.motorVersion), prompts: etiqueta(o.prompts), fichas: etiqueta(o.fichas), preguntas: etiqueta(o.preguntas), jugadores: p.jugadores, modelos: p.condicion.modelos, modelosTexto: modelosTexto(p.condicion.modelos) },
      diseno: { primera, n, inicio: config.inicio, calendario: config.calendario, ...config.partida, arbitro: config.arbitro, semillaDados: 'motores/v2 partida.semilla | pregunta principal | partida<g> | turno', agregacion: '(k + 0.5)/(n + 1) (Jeffreys, igual que la fase 1)' },
      creada: ahora().toISOString(), actualizada: ahora().toISOString(), estado: 'corriendo', jugadores: p.jugadores, turnos: p.turnos,
      partidas: [], resultados: {}, resultado: { p: null, k: 0, n: 0, pCruda: null, pArbitroT1: null, invalidas: 0 },
      medido: { modelosEfectivos: [], porActor: {}, apiKeySources: [], herramientas: [], llamadas: 0, reintentos: 0, segundosLlamadas: 0, costoListaUsd: 0, versionesCli: [] },
      auditoria: auditoriaVacia(), avisos: [],
    }
    escribir(f, corrida)
  }
  const antes = o.presupuesto?.usadas() ?? 0
  const cx: CtxV2 = { dir, config, prompts: o.prompts, fichas: o.fichas, condicion: p.condicion, principal: o.principal, preguntas: p.preguntas, turnos: p.turnos, lanzar: o.lanzar, cupo: new Cupo(config.concurrencia), log: o.log, ahora: o.ahora, tirarDados: o.tirarDados }
  const { primera, n } = corrida.diseno
  corrida.partidas = await todos(Array.from({ length: n }, (_, i) => jugarPartidaV2(cx, corrida.id, primera + i)))
  const validas = corrida.partidas.filter(x => x.estado === 'completa')
  for (const q of corrida.preguntas) {
    const k = validas.filter(x => x.resoluciones[q]?.estado === 'SI').length
    const ps = validas.map(x => x.pArbitro[q]).filter((v): v is number => typeof v === 'number')
    corrida.resultados[q] = { k, n: validas.length, p: validas.length ? jeffreys(k, validas.length) : null, pCruda: validas.length ? k / validas.length : null, pArbitro: ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : null, invalidas: n - validas.length }
  }
  const r = corrida.resultados[corrida.pregunta]
  corrida.resultado = { p: r.p, k: r.k, n: r.n, pCruda: r.pCruda, pArbitroT1: r.pArbitro, invalidas: r.invalidas }
  const a = auditoriaVacia()
  for (const x of corrida.partidas) {
    for (const k of ['decisiones', 'abstenciones', 'ejecutadas', 'fallidas', 'noAplica', 'eventosMundo', 'eventosOcurridos'] as const) a[k] += x.auditoria[k]
    a.rechazosArbitro.push(...x.auditoria.rechazosArbitro.map(s => `p${x.g} ${s}`)); a.fugas.push(...x.auditoria.fugas.map(s => `p${x.g} ${s}`))
    a.mundoNombraJugador.push(...x.auditoria.mundoNombraJugador.map(s => ({ ...s, turno: `p${x.g}/${s.turno}` })))
    a.ejecucionImprobable.push(...x.auditoria.ejecucionImprobable.map(s => ({ ...s, turno: `p${x.g}/${s.turno}` })))
  }
  corrida.auditoria = a
  corrida.medido = medirV2(dir)
  corrida.avisos = corrida.partidas.filter(x => x.error).map(x => `p${x.g} inválida: ${x.error!.slice(0, 300)}`)
  const pedidos = new Set([p.condicion.modelos.arbitro.modelo, ...Object.values(p.condicion.modelos.jugadores).map(x => x.modelo)])
  const raros = corrida.medido.modelosEfectivos.filter(m => !pedidos.has(m))
  if (raros.length) corrida.avisos.push(`el CLI reportó ${raros.join(', ')}, que no se pidió`)
  if (corrida.medido.apiKeySources.some(s => s !== 'none')) corrida.avisos.push(`credencial distinta de la suscripción: apiKeySource=${corrida.medido.apiKeySources.join(', ')}`)
  if (o.presupuesto) corrida.presupuesto = { antes: corrida.presupuesto?.antes ?? antes, despues: o.presupuesto.usadas(), tope: o.presupuesto.tope, registro: o.presupuesto.archivo }
  corrida.estado = corrida.partidas.some(x => x.estado === 'invalida') ? 'incompleta' : 'completa'
  corrida.actualizada = ahora().toISOString()
  escribir(f, corrida)
  return corrida
}
