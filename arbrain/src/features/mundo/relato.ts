/**
 * El relato del tiempo (ronda 3, 2 dic 2026, obra docs/builds/2026-12-02-modelo-del-mundo). Mirar un año histórico tiene que
 * decir QUÉ cambió, no solo pintar fronteras: un titular-veredicto en una frase («82 estados y 90 colonias; hoy, 196»), el oro
 * solo sobre lo que no es como hoy, y en el play, lo que cambió ESE año.
 *
 * Lee lo que publica el nodo de datos y no se rompe si todavía no está:
 *  · por polígono, `distinto_de_hoy` (booleano) y `nombre_epoca` (cómo se llamaba ese año); sin ellos, una regla honesta
 *    (colonia o territorio, o un estado sin par de hoy, o con otra superficie) y el nombre en español sin su paréntesis;
 *  · por año, en `historia/indice.json`: conteos, `cambios_desde_el_anterior` y (ronda 2 de datos) un resumen contra hoy.
 *    El resumen se lee con nombres tolerantes porque su forma llega en paralelo.
 * Puro: Globo.tsx lo pinta; tests/mundo/globo-relato.test.ts lo prueba.
 */
import { tr, trn } from '@/shared/i18n'
import { nombreCorto, type Pais } from './lugares'

export interface CambiosAnio {
  aparecen?: string[]; desaparecen?: string[]; cambia_frontera?: string[]
  independencia?: string[]; pierde_independencia?: string[]; cambia_nombre?: string[]
}
export interface AnioIndice {
  poligonos?: number; estados?: number; dependencias?: number
  cambios_desde_el_anterior?: CambiosAnio
  [otro: string]: unknown
}
export interface IndiceHistoria { rango?: [number, number]; hoy?: { anio?: number; estados?: number }; anios: Record<string, AnioIndice> }

export interface RelatoAnio {
  /** El titular-veredicto: lo que más salta ese año contra hoy, en una frase (de lo que se ve, si se sabe qué se ve). */
  veredicto: string | null
  /** La cuenta corta: «82 estados y 90 territorios dependientes; hoy, 174». */
  cuenta: string | null
  /** La cuenta larga del nodo de datos (con su aclaración del sistema de estados), para el `title`. */
  cuentaLarga: string | null
  /** Lo que más salta contra hoy (3–5 nombres de época): la línea del oro. */
  destacados: string[]
  /** Lo que cambió ESE año respecto al anterior, en una frase (el play la dice). null si nada cambió. */
  eseAnio: string | null
  /** Los nombres (es) de lo que cambió ese año: se encienden un instante durante el play. */
  cambiaron: string[]
}

/**
 * Lo que se ve en pantalla, para elegir de qué hablar: los países a la vista con `peso` = cuánto de la pantalla ocupan
 * (Globo.tsx lo mide con una rejilla de puntos sobre el mapa pintado). Sin peso, cada uno cuenta 1.
 */
export type ALaVista = readonly (Pick<Pais, 'nombre' | 'corto' | 'epoca' | 'nombreHoy' | 'clave' | 'km2'> & { peso?: number })[]

const num = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null
const txt = (v: unknown): string | null => typeof v === 'string' && v.trim() ? v.trim() : null
const textos = (v: unknown): string[] => !Array.isArray(v) ? [] : v.map(x => txt(x) ?? (x && typeof x === 'object' ? txt((x as Record<string, unknown>).nombre_epoca) ?? txt((x as Record<string, unknown>).nombre) ?? txt((x as Record<string, unknown>).texto) : null)).filter((x): x is string => !!x)

/** «X», «X y Y», «X, Y y Z», «X, Y, Z y 4 más». */
export function enLista(xs: readonly string[], max = 3): string {
  const v = [...new Set(xs)]
  if (v.length <= 1) return v[0] ?? ''
  if (v.length <= max) return `${v.slice(0, -1).join(', ')} ${tr('y')} ${v[v.length - 1]}`
  return tr('{lista} y {n} más', { lista: v.slice(0, max).join(', '), n: v.length - max })
}

/**
 * El resumen contra hoy del nodo de datos (ronda 2 de DATOS: `anios[a].resumen = { estados, dependencias, estados_hoy,
 * distintos_de_hoy, titular, frases[2–5], notas[] }`; `frases[0]` es la cuenta). Nombres tolerantes por si la forma cambia.
 */
function resumenDatos(a: AnioIndice): { titular: string | null; frases: string[]; cuentaLarga: string | null; destacados: string[]; estados: number | null; dependencias: number | null; hoy: number | null } | null {
  const r = [a.resumen, a.contra_hoy, a.resumen_contra_hoy, a.frente_a_hoy].find(x => x && typeof x === 'object') as Record<string, unknown> | undefined
  if (!r) return null
  const frases = textos(r.frases)
  // La primera frase es la cuenta si habla de estados: no compite por el titular.
  const cuentaLarga = frases.length && /estados/i.test(frases[0]) ? frases[0] : null
  return {
    titular: txt(r.titular) ?? txt(r.frase) ?? txt(r.veredicto) ?? txt(r.texto),
    frases: cuentaLarga ? frases.slice(1) : frases,
    cuentaLarga,
    destacados: [r.destacados, r.cambios, r.saltan, r.principales, r.lo_que_salta].map(textos).find(x => x.length) ?? [],
    estados: num(r.estados) ?? num(a.estados),
    dependencias: num(r.dependencias) ?? num(a.dependencias),
    hoy: num(r.estados_hoy) ?? num(r.hoy),
  }
}

const plano = (t: string) => t.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()
/** Cuánto habla una frase de lo que se ve: el peso en pantalla de los países a la vista que nombra (por su nombre, de época o de hoy). */
export function relevancia(frase: string, vista: ALaVista): number {
  const f = plano(frase)
  let n = 0
  for (const p of vista) {
    const nombres = [p.nombre, nombreCorto(p.nombre), p.epoca, p.corto, p.nombreHoy].filter((x): x is string => !!x && x.length >= 4)
    if (nombres.some(x => f.includes(plano(x)))) n += p.peso ?? 1
  }
  return n
}

/** La frase de lo que cambió ese año (las dos clases de cambio que más pesan, a lo más). */
export function fraseCambios(c: CambiosAnio | undefined): string | null {
  if (!c) return null
  const n = (xs?: string[]) => (xs ?? []).map(nombreCorto)
  const partes: string[] = []
  const ind = n(c.independencia), ap = n(c.aparecen), des = n(c.desaparecen), pierde = n(c.pierde_independencia), fr = n(c.cambia_frontera)
  if (ind.length) partes.push(trn(ind.length, 'Se independiza {lista}', 'Se independizan {lista}', { lista: enLista(ind) }))
  if (ap.length) partes.push(trn(ap.length, 'Aparece {lista}', 'Aparecen {lista}', { lista: enLista(ap) }))
  if (des.length) partes.push(trn(des.length, 'Desaparece {lista}', 'Desaparecen {lista}', { lista: enLista(des) }))
  if (pierde.length) partes.push(trn(pierde.length, '{lista} pierde su independencia', '{lista} pierden su independencia', { lista: enLista(pierde) }))
  const nombre = (c.cambia_nombre ?? [])[0]?.split('→').map(x => nombreCorto(x.trim()))
  if (nombre?.length === 2 && nombre[0] !== nombre[1]) partes.push(tr('{antes} pasa a llamarse {despues}', { antes: nombre[0], despues: nombre[1] }))
  if (fr.length) partes.push(trn(fr.length, 'Cambia la frontera de {lista}', 'Cambian las fronteras de {lista}', { lista: enLista(fr, 2) }))
  return partes.length ? partes.slice(0, 2).join('. ') + '.' : null
}

/** Todos los nombres (es) que cambiaron ese año (los de «cambia_nombre» por su nombre nuevo). */
export function nombresQueCambiaron(c: CambiosAnio | undefined): string[] {
  if (!c) return []
  return [...new Set([
    ...(c.independencia ?? []), ...(c.aparecen ?? []), ...(c.pierde_independencia ?? []), ...(c.cambia_frontera ?? []),
    ...(c.cambia_nombre ?? []).map(x => x.split('→').pop()!.trim()),
  ])]
}

/**
 * El relato de un año. `estadosHoy`: cuántos estados hay hoy (si no lo dice el resumen de datos, el último año del índice).
 * `distintos`: los países del año que no son como hoy, ya resueltos (para los destacados si el índice no los trae).
 */
export function relatoDe(indice: IndiceHistoria | null, anio: number, opciones: { distintos?: readonly Pais[]; aLaVista?: ALaVista } = {}): RelatoAnio {
  const a = indice?.anios?.[String(anio)]
  const vista = opciones.aLaVista ?? []
  // Lo distinto que se ve, primero; si no se sabe qué se ve, lo distinto más grande.
  // Lo distinto que más pantalla ocupa va primero en la línea del oro.
  const peso = new Map(vista.map(p => [p.clave, p.peso ?? 1]))
  const distintosVistos = vista.length ? (opciones.distintos ?? []).filter(p => peso.has(p.clave)).sort((a, b) => peso.get(b.clave)! - peso.get(a.clave)!) : (opciones.distintos ?? [])
  const destacadosVistos = vista.length ? distintosVistos.slice(0, 4).map(p => p.corto) : destacadosPorArea(distintosVistos)
  if (!a) return { veredicto: null, cuenta: null, cuentaLarga: null, destacados: destacadosVistos, eseAnio: null, cambiaron: [] }
  const datos = resumenDatos(a)
  const ultimo = indice?.rango ? indice.anios?.[String(indice.rango[1])] : null
  const estados = datos?.estados ?? num(a.estados), deps = datos?.dependencias ?? num(a.dependencias)
  const hoy = datos?.hoy ?? num(indice?.hoy?.estados) ?? num(ultimo?.estados)
  let cuenta: string | null = null
  if (estados != null) {
    const base = deps ? trn(deps, '{e} estados y una colonia o territorio', '{e} estados y {n} colonias y territorios', { e: estados, n: deps }) : tr('{e} estados', { e: estados })
    cuenta = hoy != null && hoy !== estados ? tr('{base}; hoy, {hoy} estados.', { base, hoy }) : tr('{base}, como hoy.', { base })
  }
  // El titular: de las frases del año, la que más habla de lo que se ve (empate: el titular del nodo de datos, que es lo que
  // más salta en el mundo). Sin resumen de datos, la cuenta.
  const candidatas = datos ? [datos.titular, ...datos.frases].filter((x): x is string => !!x) : []
  let veredicto: string | null = candidatas[0] ?? null
  if (vista.length && candidatas.length > 1) {
    let mejor = relevancia(candidatas[0], vista)
    for (const c of candidatas.slice(1)) { const r = relevancia(c, vista); if (r > mejor) { mejor = r; veredicto = c } }
  }
  if (!veredicto) veredicto = cuenta
  const destacados = datos?.destacados.length ? datos.destacados.slice(0, 5) : destacadosVistos
  return { veredicto, cuenta: veredicto === cuenta ? null : cuenta, cuentaLarga: datos?.cuentaLarga ?? null, destacados, eseAnio: fraseCambios(a.cambios_desde_el_anterior), cambiaron: nombresQueCambiaron(a.cambios_desde_el_anterior) }
}

/** Sin resumen de datos: lo distinto más grande (por superficie) es lo que más salta a la vista. */
export function destacadosPorArea(distintos: readonly Pais[], max = 4): string[] {
  return [...distintos].sort((a, b) => b.km2 - a.km2).slice(0, max).map(p => p.corto)
}

/**
 * ¿Este polígono del año no es como hoy? Manda `distinto_de_hoy` del dato; sin él: una colonia o territorio, un estado sin
 * par de hoy (por ISO3), o con ±12 % de superficie, es distinto.
 */
export function distintoDeHoy(p: Pais & { distintoDato?: boolean | null }, hoyPorIso: ReadonlyMap<string, { km2: number }>): boolean {
  if (typeof p.distintoDato === 'boolean') return p.distintoDato
  if (p.dependencia || !p.iso3) return true
  const hoy = hoyPorIso.get(p.iso3)
  if (!hoy || !(hoy.km2 > 0)) return true
  const r = p.km2 / hoy.km2
  return r < 0.88 || r > 1.12
}
