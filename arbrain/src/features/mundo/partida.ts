/**
 * Una partida sobre el globo (2 dic 2026, obra docs/builds/2026-12-02-modelo-del-mundo/etapa-2, nodo REPRODUCTOR).
 *
 * EL FORMATO (CONTRATO §2 de la etapa 2). Lo produce arbrain/scripts/mundo/partidas.mjs en DIR_MUNDO/juego/partidas/ y se pide
 * por /api/mundo/juego/partidas/<archivo>. `indice.json` lista las partidas; cada archivo es una `Partida`: actores (con su
 * sede y los países que se encienden), preguntas, y por turno una lista de PASOS en el orden en que el motor los jugó:
 *   declaracion (jugador) → acciones (jugador) → evento (dado: p contra un d100) → hecho (árbitro, por fecha) → cierre (árbitro).
 * Cada paso dice quién lo decidió (`decide`): un jugador, el dado o el árbitro. Cada evento y cada hecho trae su lugar con
 * lon/lat y de dónde salió la coordenada (`origen`: gazetteer | sede | anotacion; `via`: texto | modelo | actor).
 *
 * Aquí, la lógica pura del reproductor: moverse por pasos y turnos, el reloj, qué se ilumina, a dónde mira la cámara, los
 * textos cortos que se leen mirando. Probado en tests/mundo/partida-pasos.test.ts. El globo (Globo.tsx) y la tarjeta
 * (ModoPartida.tsx) solo pintan lo que esto decide.
 */

import { BASES_MOTOR, desdeGlobo, FORMATO_GLOBO, unirIndices } from './partida-globo'

// ── El formato ───────────────────────────────────────────────────────────────────────────────────────────────────────

export interface LugarPartida {
  nombre: string; lon: number; lat: number
  /** De dónde salió la coordenada: los datos del planeta, la capital del actor o una anotación a mano (con su nota). */
  origen: 'gazetteer' | 'sede' | 'anotacion'
  /** Quién eligió el NOMBRE: aparece en el texto, lo eligió el modelo (y el gazetteer lo ubicó) o no había lugar (sede). */
  via: 'texto' | 'modelo' | 'actor'
  capa: string; pais: string | null; fuente: string
  nota?: string; detalle?: string; dudoso?: string
}
export interface ActorPartida {
  id: string; nombre: string; corto: string; clase: 'emperador' | 'secundario' | 'periferico' | string; decisor: string; teatros: string[]
  sede: LugarPartida | null
  /** ISO3 de los países que se encienden cuando este jugador mueve. */
  paises: string[]
}
export interface PreguntaPartida { id: string; pregunta: string; corta: string | null; fecha_resolucion: string | null; actores: string[]; teatro: string | null }
export type Decide = 'jugador' | 'dado' | 'arbitro'
interface PasoBase { id: string; n: number; decide: Decide; actor: string | null; actores: string[]; fecha: string }
export interface PasoDeclaracion extends PasoBase { tipo: 'declaracion'; decide: 'jugador'; actor: string; declaracion: string; mensajes: { para: string; texto: string }[]; lectura: string }
export interface PasoAcciones extends PasoBase { tipo: 'acciones'; decide: 'jugador'; actor: string; decisiones: { accion: string; cuando: string; condicion: string }[]; respuestas: { a: string; respuesta: string }[]; nota: string }
export interface PasoEvento extends PasoBase {
  tipo: 'evento'; decide: 'dado'; texto: string; p: number; dado: string; valor: number; ocurre: boolean
  /** 100·p: ocurre si el d100 cae en o por debajo. */
  umbral: number; coherente: boolean; preguntas: string[]; lugar: LugarPartida | null
  /** La decisión de un jugador (cita literal) a favor o en contra; `encima` = el dado fue contra lo que el jugador decidió. */
  jugador?: { actor: string; cita: string; sentido: 'a_favor' | 'en_contra'; decision: string; encima: boolean }
}
export interface PasoHecho extends PasoBase { tipo: 'hecho'; decide: 'arbitro'; texto: string; lugar: LugarPartida | null }
export interface ResolucionTurno {
  id: string; estado: 'si' | 'no' | 'abierta'; si: boolean; fecha: string | null; vence: string | null
  /** Su fecha de resolución cae en este turno. */
  venceEsteTurno: boolean
  /** Salió SÍ en este turno (una que salió SÍ antes sigue en SÍ, pero ya no es noticia). */
  nuevaEsteTurno?: boolean
  explicacion: string
}
export interface PasoCierre extends PasoBase { tipo: 'cierre'; decide: 'arbitro'; tablero: string; resoluciones: ResolucionTurno[] }
export type Paso = PasoDeclaracion | PasoAcciones | PasoEvento | PasoHecho | PasoCierre
export interface TurnoPartida { id: string; n: number; desde: string; hasta: string; dados: number[]; pasos: Paso[] }
export interface Partida {
  version: number; id: string; origen: string; numero: number; titulo: string; desde: string; hasta: string
  fuente: Record<string, unknown> | null
  actores: ActorPartida[]; preguntas: PreguntaPartida[]
  resultado: { id: string; si: boolean; fecha: string | null; turno: string | null; explicacion: string }[]
  turnos: TurnoPartida[]
}
export interface EntradaIndice {
  id: string; origen: string; numero: number; titulo: string; turnos: number; desde: string; hasta: string
  /** 0 = el índice no lo dice (las partidas de los motores v2/v3 no lo cuentan en su índice). */
  pasos: number; archivo: string; huella: string
  /** Motores v2/v3 (partida-globo.ts): la corrida de la que salió y si fue de prueba. */
  corrida?: string; proposito?: string
}
export interface IndicePartidas { version: number; partidas: EntradaIndice[] }

export const URL_INDICE_PARTIDAS = '/api/mundo/juego/partidas/indice.json'

/**
 * Lo mínimo para no tumbar el globo con un archivo a medias: forma de la partida o null. Una partida de los motores v2/v3
 * (formato `arbrain-mundo-partida/1`) se convierte antes (partida-globo.ts); `numero` es el que le dio el índice unido.
 */
export function normalizarPartida(crudo: unknown, numero?: number): Partida | null {
  if (!crudo || typeof crudo !== 'object') return null
  const p = ((crudo as { formato?: unknown }).formato === FORMATO_GLOBO ? desdeGlobo(crudo, numero) : crudo) as Partida
  if (!p) return null
  if (typeof p.id !== 'string' || !Array.isArray(p.turnos) || !Array.isArray(p.actores)) return null
  if (!p.turnos.length || p.turnos.some(t => !Array.isArray(t.pasos) || !t.pasos.length)) return null
  return p
}
export function normalizarIndice(crudo: unknown): IndicePartidas | null {
  if (!crudo || typeof crudo !== 'object' || !Array.isArray((crudo as IndicePartidas).partidas)) return null
  const i = crudo as IndicePartidas
  return { version: Number(i.version) || 1, partidas: i.partidas.filter(e => e && typeof e.id === 'string' && typeof e.archivo === 'string') }
}

/**
 * Todas las partidas que hay para reproducir: la fase 1 (/api/mundo/juego/partidas) y las de los motores v2 y v3
 * (/api/mundo/partidas/v2|v3), en un solo índice (partida-globo.ts › unirIndices). Un índice que falta no tumba a los demás.
 */
export async function leerIndicePartidas(leer: (url: string) => Promise<unknown> = leerSinCache): Promise<IndicePartidas | null> {
  const [fase1, ...motores] = await Promise.all([URL_INDICE_PARTIDAS, ...BASES_MOTOR.map(b => `${b}/indice.json`)].map(u => leer(u).catch(() => null)))
  return unirIndices(normalizarIndice(fase1), motores.map((crudo, i) => ({ base: BASES_MOTOR[i], crudo })))
}
const leerSinCache = async (url: string) => {
  const r = await fetch(url, { cache: 'no-cache', credentials: 'same-origin' })
  return r.ok ? r.json() : null
}

// ── Dónde estamos ────────────────────────────────────────────────────────────────────────────────────────────────────

/** Posición interna (base 0). Hacia afuera (EstadoPartida, OrdenJuego) los turnos y pasos se cuentan desde 1. */
export interface Pos { t: number; p: number }

export const pasoDe = (pt: Partida, pos: Pos): Paso => pt.turnos[pos.t].pasos[pos.p]

/** La posición válida más cercana (turno y paso en rango). */
export function acotar(pt: Partida, pos: Pos): Pos {
  const t = Math.max(0, Math.min(pt.turnos.length - 1, Math.round(pos.t) || 0))
  const p = Math.max(0, Math.min(pt.turnos[t].pasos.length - 1, Math.round(pos.p) || 0))
  return { t, p }
}

/** Un paso adelante o atrás, cruzando de turno; en los extremos se queda. */
export function moverPaso(pt: Partida, pos: Pos, d: 1 | -1): Pos {
  const { t, p } = acotar(pt, pos)
  if (d > 0) return p + 1 < pt.turnos[t].pasos.length ? { t, p: p + 1 } : t + 1 < pt.turnos.length ? { t: t + 1, p: 0 } : { t, p }
  return p > 0 ? { t, p: p - 1 } : t > 0 ? { t: t - 1, p: pt.turnos[t - 1].pasos.length - 1 } : { t, p }
}
/** Al principio del turno siguiente o del anterior (atrás desde la mitad de un turno: a su principio). */
export function moverTurno(pt: Partida, pos: Pos, d: 1 | -1): Pos {
  const { t, p } = acotar(pt, pos)
  if (d > 0) return t + 1 < pt.turnos.length ? { t: t + 1, p: 0 } : { t, p: pt.turnos[t].pasos.length - 1 }
  return p > 0 ? { t, p: 0 } : { t: Math.max(0, t - 1), p: 0 }
}
export const esUltimo = (pt: Partida, pos: Pos) => pos.t === pt.turnos.length - 1 && pos.p === pt.turnos[pos.t].pasos.length - 1

/** El primer paso de un tipo dentro de un turno (para saltar «al dado» o «al cierre»). */
export function primeroDe(pt: Partida, t: number, tipo: Paso['tipo']): number {
  const i = pt.turnos[t]?.pasos.findIndex(p => p.tipo === tipo) ?? -1
  return Math.max(0, i)
}

/** Cuánto dura un paso en la reproducción (ms): lo que se tarda en leerlo mirando. */
export function duracionPaso(p: Paso): number {
  switch (p.tipo) {
    case 'declaracion': return 4600
    case 'acciones': return 4600
    case 'evento': return p.jugador?.encima ? 5200 : p.ocurre ? 3200 : 2300
    case 'hecho': return 3800
    case 'cierre': return 7500
  }
}

// ── El reloj ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const MESES_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** «2026-12-27» → { dia: '27', mes: 'dic', anio: '2026' } (sin zona horaria: es una fecha del calendario de la partida). */
export function partesFecha(iso: string, idioma: 'es' | 'en' = 'es'): { dia: string; mes: string; anio: string } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '')
  if (!m) return null
  return { dia: String(Number(m[3])), mes: (idioma === 'en' ? MESES_EN : MESES)[Number(m[2]) - 1] ?? m[2], anio: m[1] }
}
export function fechaCorta(iso: string, idioma: 'es' | 'en' = 'es'): string {
  const f = partesFecha(iso, idioma)
  if (!f) return iso ?? ''
  return idioma === 'en' ? `${f.mes} ${f.dia}, ${f.anio}` : `${f.dia} ${f.mes} ${f.anio}`
}
/**
 * Lo que marca el reloj en un paso. Los jugadores deciden y el dado adjudica para TODO el turno: el reloj muestra el periodo
 * («dic 2026», «ene–mar 2027»). Lo que pasó lleva su día; el cierre, el último día del turno.
 */
export function relojDe(turno: TurnoPartida, paso: Paso, idioma: 'es' | 'en' = 'es'): { periodo: boolean; grande: string; resto: string } {
  if (paso.tipo === 'hecho' || paso.tipo === 'cierre') {
    const f = partesFecha(paso.fecha, idioma)
    if (f) return { periodo: false, grande: f.dia, resto: idioma === 'en' ? `${f.mes} · ${f.anio}` : `${f.mes} ${f.anio}` }
  }
  const a = partesFecha(turno.desde, idioma), b = partesFecha(turno.hasta, idioma)
  if (!a || !b) return { periodo: true, grande: turno.id, resto: '' }
  return { periodo: true, grande: a.mes === b.mes ? a.mes : `${a.mes}–${b.mes}`, resto: b.anio }
}

/** Días desde el principio de la partida (para la posición del reloj en su línea). */
export function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
}

// ── El estado hacia afuera (CONTRATO §3) ─────────────────────────────────────────────────────────────────────────────

export interface EstadoPartida { id: string; titulo: string; turno: number; turnos: number; paso: number; pasos: number; fecha: string; reproduciendo: boolean; actor: string | null }

export const actorDe = (pt: Partida, id: string | null | undefined) => (id ? pt.actores.find(a => a.id === id) ?? null : null)

export function estadoDe(pt: Partida, pos: Pos, reproduciendo: boolean): EstadoPartida {
  const { t, p } = acotar(pt, pos)
  const paso = pt.turnos[t].pasos[p]
  return {
    id: pt.id, titulo: pt.titulo, turno: t + 1, turnos: pt.turnos.length, paso: p + 1, pasos: pt.turnos[t].pasos.length,
    fecha: paso.fecha, reproduciendo, actor: paso.decide === 'jugador' ? actorDe(pt, paso.actor)?.corto ?? paso.actor : null,
  }
}

const VERBO: Record<Paso['tipo'], string> = { declaracion: 'habla', acciones: 'decide', evento: 'el dado', hecho: 'lo que pasó', cierre: 'cierre del turno' }
const pct = (p: number) => `${Math.round(p * 1000) / 10} %`

/** El paso en una línea, en español (para Levy y para el acuse del panel). */
export function describirPaso(pt: Partida, paso: Paso): string {
  const a = actorDe(pt, paso.actor)
  switch (paso.tipo) {
    case 'declaracion': return `${a?.corto ?? paso.actor} ${VERBO.declaracion}: «${primeraFrase(paso.declaracion, 160)}»${paso.mensajes.length ? ` · mensajes privados a ${paso.mensajes.map(m => actorDe(pt, m.para)?.corto ?? m.para).join(', ')}` : ''}`
    case 'acciones': return `${a?.corto ?? paso.actor} ${VERBO.acciones}: ${paso.decisiones.slice(0, 3).map(d => clausula(d.accion, 90)).join(' · ')}${paso.decisiones.length > 3 ? ` (y ${paso.decisiones.length - 3} más)` : ''}`
    case 'evento': {
      const j = paso.jugador?.encima ? ` · le pasó por encima a ${actorDe(pt, paso.jugador.actor)?.corto ?? paso.jugador.actor}, que había decidido «${paso.jugador.cita}»` : ''
      return `El dado (${paso.dado}): ${primeraFrase(paso.texto, 160)} · p ${pct(paso.p)}, salió ${paso.valor}: ${paso.ocurre ? 'ocurre' : 'no ocurre'}${paso.lugar ? ` · en ${paso.lugar.nombre}` : ''}${j}`
    }
    case 'hecho': return `Lo que pasó el ${fechaCorta(paso.fecha)}: ${primeraFrase(paso.texto, 180)}${paso.lugar ? ` · en ${paso.lugar.nombre}` : ''}`
    case 'cierre': {
      const { vencen } = resolucionesDelCierre(paso)
      return `Cierre del turno: ${vencen.map(r => `${r.id} ${r.estado === 'si' ? 'sí' : r.estado === 'no' ? 'no' : 'abierta'}`).join(', ') || 'ninguna pregunta vence'}`
    }
  }
}

/** El estado de la partida en una línea (lo que se agrega a describirEstado del mapa). */
export function describirPartida(e: EstadoPartida, pt?: Partida | null): string {
  const base = `Partida «${e.titulo}» · turno ${e.turno} de ${e.turnos}, paso ${e.paso} de ${e.pasos} · ${fechaCorta(e.fecha)}${e.reproduciendo ? ' · reproduciendo' : ' · en pausa'}`
  if (!pt) return base
  const paso = pasoDe(pt, { t: e.turno - 1, p: e.paso - 1 })
  return paso ? `${base} · ${describirPaso(pt, paso)}` : base
}

// ── Textos que se leen mirando ───────────────────────────────────────────────────────────────────────────────────────

/** La primera oración (sin cortar «EE.UU.» ni «US$1.000»), y si pasa de `max`, cortada en palabra con «…». */
export function primeraFrase(texto: string, max = 150): string {
  const t = String(texto ?? '').replace(/\s+/g, ' ').trim()
  const m = /^(.+?[.!?])(?=\s+[«"¿¡(]?\p{Lu})/u.exec(t)
  let f = m ? m[1] : t
  // «EE.UU.» o una inicial no terminan una oración.
  if (m && /(?:EE\.UU\.|\b\p{Lu}\.)$/u.test(f) && f.length < t.length) {
    const resto = primeraFrase(t.slice(f.length).trim(), Math.max(20, max - f.length))
    f = `${f} ${resto}`
  }
  return recortar(f, max)
}
/** Corta en la última palabra que quepa y agrega «…». */
export function recortar(texto: string, max: number): string {
  const t = String(texto ?? '').trim()
  if (t.length <= max) return t
  const c = t.slice(0, max - 1)
  const i = c.lastIndexOf(' ')
  return `${(i > max * 0.6 ? c.slice(0, i) : c).replace(/[,;:.\s]+$/, '')}…`
}
/** La primera cláusula de una decisión larga («Mantener la Fuerza Aérea en alerta, sin atacar…» → hasta la coma que cabe). */
export function clausula(texto: string, max = 76): string {
  const t = String(texto ?? '').replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t.replace(/\.$/, '')
  // El corte natural más largo que quepa: punto, punto y coma, dos puntos o coma.
  let mejor = -1
  for (const m of t.matchAll(/[.;:,](?=\s)/g)) { if (m.index! < max && m.index! >= 24) mejor = m.index! }
  return mejor > 0 ? t.slice(0, mejor) : recortar(t, max)
}

/** Probabilidad en texto corto: 0.07 → «7 %», 0.003 → «0.3 %». */
export const porcentaje = pct

// ── Lo que se ve en el globo por paso ────────────────────────────────────────────────────────────────────────────────

export type Punto = [number, number]
export interface Arco { de: Punto; a: Punto; tipo: 'mensaje' | 'respuesta'; para: string }
export interface Pin { id: string; lon: number; lat: number; tipo: 'dado' | 'hecho'; ocurre: boolean; actual: boolean; valor?: number; nombre: string; encima?: boolean }
export interface Foco {
  /** ISO3 en oro: el jugador que mueve (o el jugador al que el dado le pasó por encima). */
  oro: string[]
  /** El oro tenue (solo el contorno se nota): en el paso del dado, el protagonista es el dado, no el jugador. */
  oroSuave: boolean
  /** ISO3 en lavanda: lo que toca el dado o el árbitro. */
  tocados: string[]
  arcos: Arco[]
  /** Los puntos que la cámara debe abarcar; el primero es el centro de interés. Vacío = el mundo entero. */
  mirar: Punto[]
  /** Grados mínimos de lo que se ve (un país grande pide más). */
  grados: number
  pines: Pin[]
  /** Nombres de los destinatarios de los mensajes, en su sede. */
  destinos: { lon: number; lat: number; nombre: string }[]
}

const unicos = <T,>(xs: T[]) => xs.filter((v, i, a) => a.indexOf(v) === i)
const puntoDe = (l: { lon: number; lat: number } | null | undefined): Punto | null => l && Number.isFinite(l.lon) && Number.isFinite(l.lat) ? [l.lon, l.lat] : null

/**
 * Qué se enciende y a dónde se mira en un paso. `centroPais(iso)` da el punto del nombre de un país (lo sabe el globo);
 * sin él, la sede del actor.
 */
export function focoDe(pt: Partida, pos: Pos, centroPais?: (iso: string) => Punto | null): Foco {
  const { t, p } = acotar(pt, pos)
  const turno = pt.turnos[t], paso = turno.pasos[p]
  const paisesDe = (ids: string[]) => unicos(ids.flatMap(id => actorDe(pt, id)?.paises ?? []))
  const puntoActor = (id: string): Punto | null => {
    const a = actorDe(pt, id)
    if (!a) return null
    // El punto del país principal (su nombre) para encuadrar el país; la sede para los arcos.
    return (a.paises.length === 1 && centroPais?.(a.paises[0])) || puntoDe(a.sede)
  }
  // El rastro del turno: lo que el dado y el árbitro ya pusieron en el mapa hasta este paso.
  const rastro: Pin[] = []
  for (const x of turno.pasos.slice(0, p + 1)) {
    if ((x.tipo !== 'evento' && x.tipo !== 'hecho') || !x.lugar) continue
    rastro.push({ id: x.id, lon: x.lugar.lon, lat: x.lugar.lat, tipo: x.tipo === 'evento' ? 'dado' : 'hecho', ocurre: x.tipo === 'hecho' || x.ocurre, actual: x === paso,
      valor: x.tipo === 'evento' ? x.valor : undefined, nombre: x.lugar.nombre, encima: x.tipo === 'evento' ? x.jugador?.encima : undefined })
  }
  const vacio: Foco = { oro: [], oroSuave: false, tocados: [], arcos: [], mirar: [], grados: 30, pines: [], destinos: [] }
  switch (paso.tipo) {
    case 'declaracion': {
      const a = actorDe(pt, paso.actor)
      const de = puntoDe(a?.sede)
      const destinos = unicos(paso.mensajes.map(m => m.para)).map(id => actorDe(pt, id)).filter((x): x is ActorPartida => !!x?.sede)
      const arcos = de ? destinos.map(d => ({ de, a: [d.sede!.lon, d.sede!.lat] as Punto, tipo: 'mensaje' as const, para: d.id })) : []
      const centro = puntoActor(paso.actor)
      return { ...vacio, oro: a?.paises ?? [], arcos, mirar: [centro, ...destinos.map(d => puntoDe(d.sede))].filter((x): x is Punto => !!x), grados: gradosActor(a),
        destinos: destinos.map(d => ({ lon: d.sede!.lon, lat: d.sede!.lat, nombre: d.corto })) }
    }
    case 'acciones': {
      const a = actorDe(pt, paso.actor)
      const centro = puntoActor(paso.actor)
      return { ...vacio, oro: a?.paises ?? [], mirar: centro ? [centro] : [], grados: gradosActor(a) }
    }
    case 'evento': {
      const oro = paso.jugador ? paisesDe([paso.jugador.actor]) : []
      const tocados = paisesDe(paso.actores).filter(x => !oro.includes(x))
      const lugar = puntoDe(paso.lugar)
      const mirar = [lugar, ...(paso.jugador ? [puntoActor(paso.jugador.actor)] : [])].filter((x): x is Punto => !!x)
      return { ...vacio, oro, oroSuave: true, tocados, mirar, grados: gradosLugar(paso.lugar), pines: rastro }
    }
    case 'hecho': {
      const lugar = puntoDe(paso.lugar)
      return { ...vacio, tocados: paisesDe(paso.actores), mirar: lugar ? [lugar] : [], grados: gradosLugar(paso.lugar), pines: rastro }
    }
    case 'cierre':
      return { ...vacio, mirar: [], grados: 180, pines: rastro.map(x => ({ ...x, actual: false })) }
  }
}

/** Un emperador o un bloque se ve de más lejos que un país chico. */
function gradosActor(a: ActorPartida | null): number {
  if (!a) return 30
  if (a.paises.length > 3) return 34
  return ({ RUS: 70, USA: 52, CHN: 48 } as Record<string, number>)[a.paises[0]] ?? 16
}
function gradosLugar(l: LugarPartida | null): number {
  if (!l) return 40
  if (l.capa === 'paises') return ({ RUS: 70, USA: 50, CHN: 46 } as Record<string, number>)[l.pais ?? ''] ?? 20
  if (l.capa === 'fisico') return 22
  return 16
}

// ── La cámara ────────────────────────────────────────────────────────────────────────────────────────────────────────

const rad = (g: number) => g * Math.PI / 180, grad = (r: number) => r * 180 / Math.PI
/** Ángulo (grados) entre dos puntos de la esfera. */
export function distanciaAngular(a: Punto, b: Punto): number {
  const [l1, f1] = [rad(a[0]), rad(a[1])], [l2, f2] = [rad(b[0]), rad(b[1])]
  const c = Math.sin(f1) * Math.sin(f2) + Math.cos(f1) * Math.cos(f2) * Math.cos(l2 - l1)
  return grad(Math.acos(Math.max(-1, Math.min(1, c))))
}

/**
 * El encuadre de un grupo de puntos en el globo: el centro (el promedio en la esfera, con el primer punto pesando doble: es el
 * protagonista) y los grados que debe abarcar la vista (el doble de la mayor distancia al centro, nunca menos que `minimo`).
 */
export function encuadre(puntos: Punto[], minimo = 20): { lon: number; lat: number; grados: number } | null {
  if (!puntos.length) return null
  let x = 0, y = 0, z = 0
  puntos.forEach((q, i) => {
    const w = i === 0 ? 2 : 1, l = rad(q[0]), f = rad(q[1])
    x += w * Math.cos(f) * Math.cos(l); y += w * Math.cos(f) * Math.sin(l); z += w * Math.sin(f)
  })
  const n = Math.hypot(x, y, z)
  const c: Punto = n < 1e-9 ? puntos[0] : [grad(Math.atan2(y, x)), grad(Math.asin(z / n))]
  const radio = Math.max(...puntos.map(q => distanciaAngular(c, q)))
  return { lon: c[0], lat: c[1], grados: Math.max(minimo, Math.min(180, radio * 2 + 8)) }
}

/** El arco de círculo máximo entre dos puntos, densificado (en el globo se curva; en el plano, la ruta corta). */
export function arcoGeodesico(a: Punto, b: Punto, pasos = 48): Punto[] {
  const [l1, f1, l2, f2] = [rad(a[0]), rad(a[1]), rad(b[0]), rad(b[1])]
  const d = rad(distanciaAngular(a, b))
  if (d < 1e-6) return [a, b]
  const out: Punto[] = []
  let lonPrev: number | null = null
  for (let i = 0; i <= pasos; i++) {
    const f = i / pasos, A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d)
    const x = A * Math.cos(f1) * Math.cos(l1) + B * Math.cos(f2) * Math.cos(l2)
    const y = A * Math.cos(f1) * Math.sin(l1) + B * Math.cos(f2) * Math.sin(l2)
    const z = A * Math.sin(f1) + B * Math.sin(f2)
    let lon = grad(Math.atan2(y, x))
    // Sin saltos de 360° al cruzar el antimeridiano (MapLibre dibuja la línea continua).
    if (lonPrev != null) while (lon - lonPrev > 180) lon -= 360
    if (lonPrev != null) while (lon - lonPrev < -180) lon += 360
    lonPrev = lon
    out.push([lon, grad(Math.atan2(z, Math.hypot(x, y)))])
  }
  return out
}

/** Los arcos como GeoJSON para la capa del globo. */
export function arcosGeo(arcos: Arco[]): GeoJSON.FeatureCollection<GeoJSON.LineString, { tipo: string; para: string }> {
  return { type: 'FeatureCollection', features: arcos.map(a => ({ type: 'Feature', properties: { tipo: a.tipo, para: a.para }, geometry: { type: 'LineString', coordinates: arcoGeodesico(a.de, a.a) } })) }
}

// ── El marcador del turno (las preguntas al cierre) ──────────────────────────────────────────────────────────────────

/** Las preguntas que importan en este cierre (las que vencen este turno o ya pasaron), y el resto. */
export function resolucionesDelCierre(paso: PasoCierre): { vencen: ResolucionTurno[]; resto: ResolucionTurno[] } {
  const vencen = paso.resoluciones.filter(r => r.venceEsteTurno || (r.estado === 'si' && r.nuevaEsteTurno !== false))
  return { vencen, resto: paso.resoluciones.filter(r => !vencen.includes(r)) }
}

/** Cómo se lee una resolución: P01 «sí» quiere decir que la pregunta salió SÍ (no que «pasó algo malo»). */
export const palabraEstado = (e: ResolucionTurno['estado']) => (e === 'si' ? 'sí' : e === 'no' ? 'no' : 'abierta')
