// «Qué es distinto de hoy» y el resumen de cada año (nodo DATOS ronda 2, 2 dic 2026). Puro: recibe rasgos
// { geometry, p: { gwcode }, … } ya corregidos y devuelve métricas y frases en español.
//
// Referencia «hoy» = el último corte de CShapes (1 jul 2019), NO Natural Earth: es la misma fuente y la misma topología,
// así que un borde que no cambió da diferencia 0 exacta y cualquier diferencia es un cambio real. (Natural Earth, que el
// globo usa para «hoy», difiere de CShapes 2019 en criterio en pocos lugares: Palestina, Somalilandia, Chipre del
// Norte, Sahara Occidental; se documenta en el manifiesto.)
import * as G from './geometria.mjs'

/**
 * Umbral de `distinto_de_hoy`: la entidad no existe hoy (su código de Gleditsch y Ward no está en 2019), o su forma
 * difiere de la de hoy en más del 2 % (1 − IoU, intersección sobre unión en una malla de igual área). Con 2 % entran
 * Alsacia-Lorena para Francia (≈ 2.6 %), Crimea para Ucrania (≈ 4 %) y las dos Coreas en el paralelo 38 (≈ 6–9 %); no
 * entran la frontera saudí-yemení del 2000 para Arabia Saudita (1.6 %) ni Hong Kong para China (0.01 %). Probado en tests/mundo/datos-nombres.test.ts.
 */
export const UMBRAL_DISTINTO = 0.02

const RES_SUCESORES = 0.05

export function crearComparador(rasgosHoy) {
  const hoyPorCodigo = new Map(rasgosHoy.map(r => [r.p.gwcode, r]))
  const cacheR = new Map() // geometría → Map(res → ráster)
  const cacheA = new WeakMap()
  const area = g => { if (!cacheA.has(g)) cacheA.set(g, G.areaAproximada(g)); return cacheA.get(g) }
  const raster = (g, res) => {
    if (!cacheR.has(g)) cacheR.set(g, new Map())
    const m = cacheR.get(g)
    if (!m.has(res)) m.set(res, G.rasterizar(g, res))
    return m.get(res)
  }
  const cajas = new Map(rasgosHoy.map(r => [r, G.caja(r.geometry)]))
  const tocan = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]
  const cacheComp = new WeakMap()

  /** { existe_hoy, diferencia (0–1), distinto, area_km2, area_hoy_km2, interseccion_km2 } */
  function comparar(r) {
    if (cacheComp.has(r.geometry)) { const c = cacheComp.get(r.geometry); if (c.gw === r.p.gwcode) return c.v }
    const hoy = hoyPorCodigo.get(r.p.gwcode)
    const a = area(r.geometry)
    let v
    if (!hoy) v = { existe_hoy: false, diferencia: 1, distinto: true, area_km2: a, area_hoy_km2: 0, interseccion_km2: 0 }
    else if (hoy.geometry === r.geometry) v = { existe_hoy: true, diferencia: 0, distinto: false, area_km2: a, area_hoy_km2: a, interseccion_km2: a }
    else {
      const b = area(hoy.geometry)
      const res = G.resolucionPara(a, b)
      const ra = raster(r.geometry, res), rb = raster(hoy.geometry, res)
      const A = G.areaRaster(ra), B = G.areaRaster(rb), I = G.interseccionRaster(ra, rb)
      const d = A + B - I > 0 ? 1 - I / (A + B - I) : 0
      v = { existe_hoy: true, diferencia: d, distinto: d > UMBRAL_DISTINTO, area_km2: a, area_hoy_km2: b, interseccion_km2: (I / Math.max(A, 1e-9)) * a }
    }
    cacheComp.set(r.geometry, { gw: r.p.gwcode, v })
    return v
  }

  /** Entidades de hoy que caen dentro de `r`: [{ gwcode, rasgo, fraccion_de_hoy, fraccion_de_r }] por área de hoy. */
  function sucesores(r) {
    const cr = G.caja(r.geometry)
    const rr = raster(r.geometry, RES_SUCESORES)
    const ar = G.areaRaster(rr)
    const out = []
    for (const h of rasgosHoy) {
      if (!tocan(cr, cajas.get(h))) continue
      const rh = raster(h.geometry, RES_SUCESORES)
      const ah = G.areaRaster(rh)
      if (!ah) continue
      const i = G.interseccionRaster(rr, rh)
      if (i > 0) out.push({ gwcode: h.p.gwcode, rasgo: h, fraccion_de_hoy: i / ah, fraccion_de_r: ar ? i / ar : 0, area_hoy: ah })
    }
    return out.sort((x, y) => y.area_hoy - x.area_hoy)
  }

  return { comparar, sucesores, hoyPorCodigo }
}

const lista = nombres => nombres.length <= 1 ? nombres.join('') : `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`
const listaCorta = (nombres, max = 3) => nombres.length <= max ? lista(nombres) : `${nombres.slice(0, max).join(', ')} y ${nombres.length - max} países más`
const pct = x => Math.max(1, Math.round(x * 100))

/**
 * Frase de un cambio respecto a hoy para una entidad del año. `nombreDe(rasgo)` da el nombre de época de un rasgo de
 * hoy. Devuelve { frase, peso } (peso = km² que no coinciden con hoy, para ordenar) o null si no es distinta.
 */
export function fraseCambio(r, nombre, comp, sucesores, nombreDe) {
  const c = comp.comparar(r)
  if (!c.distinto) return null
  const otros = sucesores(r).filter(s => s.gwcode !== r.p.gwcode)
  const completos = otros.filter(s => s.fraccion_de_hoy >= 0.5)
  const peso = c.existe_hoy ? c.area_km2 + c.area_hoy_km2 - 2 * c.interseccion_km2 : c.area_km2
  const nombresCompletos = completos.map(s => nombreDe(s.rasgo))
  let frase
  if (!c.existe_hoy) {
    if (completos.length === 1 && completos[0].fraccion_de_r >= 0.8) frase = `${nombre} era lo que hoy es ${nombresCompletos[0]}.`
    else if (completos.length >= 2) frase = `${nombre} abarcaba lo que hoy son ${listaCorta(nombresCompletos)}.`
    else if (otros.some(s => s.fraccion_de_r >= 0.1)) frase = `${nombre} era lo que hoy es parte de ${lista(otros.filter(s => s.fraccion_de_r >= 0.1).sort((x, y) => y.fraccion_de_r - x.fraccion_de_r).slice(0, 2).map(s => nombreDe(s.rasgo)))}.`
    else frase = `${nombre} no existe hoy.`
  } else if (completos.length) {
    const hoy = nombreDe(comp.hoyPorCodigo.get(r.p.gwcode))
    frase = `${nombre} abarcaba, además de ${hoy}, lo que hoy ${completos.length === 1 ? 'es' : 'son'} ${listaCorta(nombresCompletos)}.`
  } else {
    const rel = (c.area_km2 - c.area_hoy_km2) / c.area_hoy_km2
    if (Math.abs(rel) >= 0.03) frase = `${nombre} tenía un ${pct(Math.abs(rel))} % ${rel > 0 ? 'más' : 'menos'} de territorio que hoy.`
    else frase = `${nombre} tenía otra forma: el ${pct(c.diferencia)} % de su territorio no coincide con el de hoy.`
  }
  return { frase, peso }
}

/**
 * Resumen de un año para titular «qué cambió»: cuántos estados contra hoy, cuántos polígonos distintos y 3–5 frases.
 * `rasgos` = los vigentes ese año con { r (rasgo), nombre (de época), tipo }.
 * @param {number} anio
 * @param {{ r: any, nombre: string, tipo: string }[]} rasgos
 * @param {{ comp: any, nombreDe: (r: any) => string, estadosHoy: number, anioHoy: number, notas?: string[] }} opciones
 */
export function resumenAnio(anio, rasgos, { comp, nombreDe, estadosHoy, anioHoy, notas = [] }) {
  const estados = rasgos.filter(x => x.tipo === 'estado').length
  const dependencias = rasgos.length - estados
  const distintos = rasgos.filter(x => comp.comparar(x.r).distinto).length
  const frases = [
    anio === anioHoy
      ? `${estados} estados independientes y ${dependencias} territorios dependientes: es el último año del conjunto, la referencia de «hoy».`
      : `${estados} estados independientes y ${dependencias} territorios dependientes (hoy, ${estadosHoy} en el mismo sistema, que deja fuera a microestados como Andorra o Mónaco); ${distintos} de ${rasgos.length} polígonos son distintos de hoy.`,
  ]
  const cambios = rasgos
    .map(x => ({ x, c: comp.comparar(x.r) }))
    .filter(({ c }) => c.distinto)
    .sort((p, q) => {
      const peso = ({ c }) => (c.existe_hoy ? c.area_km2 + c.area_hoy_km2 - 2 * c.interseccion_km2 : c.area_km2)
      return peso(q) - peso(p)
    })
    .slice(0, 6)
    .map(({ x }) => fraseCambio(x.r, x.nombre, comp, r => comp.sucesores(r), nombreDe))
    .filter(Boolean)
    .sort((p, q) => q.peso - p.peso)
  frases.push(...cambios.slice(0, 3).map(c => c.frase))
  const deps = rasgos.filter(x => x.tipo === 'dependencia').sort((p, q) => comp.comparar(q.r).area_km2 - comp.comparar(p.r).area_km2)
  if (deps.length >= 3) frases.push(`Las dependencias más grandes: ${lista(deps.slice(0, 3).map(x => x.nombre))}.`)
  return {
    estados, dependencias, estados_hoy: estadosHoy, distintos_de_hoy: distintos, poligonos: rasgos.length,
    titular: frases[1] ?? frases[0], frases: frases.slice(0, 5), notas: [...new Set(notas)],
  }
}
