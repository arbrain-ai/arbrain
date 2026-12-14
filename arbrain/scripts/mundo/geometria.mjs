// Geometría pura para corregir fronteras históricas (nodo DATOS ronda 2, 2 dic 2026). Sin dependencias ni disco: la
// usan `correcciones.mjs`, `descargar.mjs`, `verificar.mjs` y las pruebas `tests/mundo/datos-*.test.ts`.
//
// Por qué así y no con una librería de recorte general: los polígonos de CShapes salen de UNA topología de mapshaper
// (descargar.mjs simplifica todas las épocas juntas), así que dos entidades vecinas o dos épocas de la misma entidad
// comparten EXACTAMENTE los vértices de su borde común. Con eso, unión y diferencia se resuelven cancelando aristas
// opuestas (a→b contra b→a) y volviendo a enlazar lo que queda, sin aproximaciones; y el corte por un paralelo o un
// meridiano se hace insertando los cruces en las aristas. Las pruebas cubren los casos con agujeros y varias piezas.

const EPS = 1e-9

// ---------------------------------------------------------------------------------------------------------------
// Anillos y orientación
// ---------------------------------------------------------------------------------------------------------------

/** Área firmada (shoelace, en grados²): positiva = antihoraria. */
export function areaFirmada(anillo) {
  let s = 0
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) s += (anillo[j][0] - anillo[i][0]) * (anillo[j][1] + anillo[i][1])
  return s / 2
}

/** Polígonos (cada uno: [exterior, ...agujeros]) de un Polygon/MultiPolygon GeoJSON. */
export function poligonosDe(g) {
  if (!g) return []
  if (g.type === 'Polygon') return g.coordinates.length ? [g.coordinates] : []
  if (g.type === 'MultiPolygon') return g.coordinates.filter(p => p.length)
  return []
}

/** Geometría GeoJSON a partir de una lista de polígonos (null si no queda nada). */
export function aGeometria(polis) {
  const ps = polis.filter(p => p.length && p[0].length >= 4)
  if (!ps.length) return null
  return ps.length === 1 ? { type: 'Polygon', coordinates: ps[0] } : { type: 'MultiPolygon', coordinates: ps }
}

const cerrado = a => (a.length && (a[0][0] !== a[a.length - 1][0] || a[0][1] !== a[a.length - 1][1]) ? [...a, a[0]] : a)
const orientar = (anillo, antihorario) => { const a = cerrado(anillo); return (areaFirmada(a) > 0) === antihorario ? a : [...a].reverse() }

/** Exterior antihorario y agujeros horarios (RFC 7946 §3.1.6). */
export function normalizar(g) {
  return aGeometria(poligonosDe(g).map(p => p.map((r, i) => orientar(r, i === 0))))
}

// ---------------------------------------------------------------------------------------------------------------
// Aristas: unión y diferencia por cancelación
// ---------------------------------------------------------------------------------------------------------------

const clave = p => `${p[0]},${p[1]}`

/** Aristas dirigidas [a, b] de una geometría normalizada; `invertir` las da vuelta (para restar). */
export function aristas(g, invertir = false) {
  const out = []
  for (const p of poligonosDe(normalizar(g))) for (const r of p)
    for (let i = 0; i + 1 < r.length; i++) {
      const a = r[i], b = r[i + 1]
      if (a[0] === b[0] && a[1] === b[1]) continue
      out.push(invertir ? [b, a] : [a, b])
    }
  return out
}

/** Punto dentro de un anillo (paridad de cruces). */
export function enAnillo(x, y, anillo) {
  let dentro = false
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i], [xj, yj] = anillo[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dentro = !dentro
  }
  return dentro
}

/**
 * Enlaza aristas dirigidas en anillos y los arma en polígonos: los antihorarios son exteriores y los horarios
 * agujeros del exterior más chico que los contiene. Antes cancela cada par a→b / b→a (el borde que dos piezas
 * comparten desaparece). Devuelve { geometria, canceladas, sueltas }.
 */
export function armar(lista) {
  const cuenta = new Map()
  for (const [a, b] of lista) { const k = `${clave(a)}>${clave(b)}`; cuenta.set(k, (cuenta.get(k) ?? 0) + 1) }
  let canceladas = 0
  const vivas = []
  for (const [a, b] of lista) {
    const k = `${clave(a)}>${clave(b)}`, inv = `${clave(b)}>${clave(a)}`
    if ((cuenta.get(k) ?? 0) > 0 && (cuenta.get(inv) ?? 0) > 0) { cuenta.set(k, cuenta.get(k) - 1); cuenta.set(inv, cuenta.get(inv) - 1); canceladas++; continue }
    if ((cuenta.get(k) ?? 0) > 0) { cuenta.set(k, cuenta.get(k) - 1); vivas.push([a, b]) }
  }
  const salen = new Map()
  for (const e of vivas) { const k = clave(e[0]); if (!salen.has(k)) salen.set(k, []); salen.get(k).push(e) }
  const usadas = new Set()
  const anillos = []
  let sueltas = 0
  for (const e0 of vivas) {
    if (usadas.has(e0)) continue
    const anillo = [e0[0]]
    let e = e0
    for (let paso = 0; paso <= vivas.length; paso++) {
      usadas.add(e)
      anillo.push(e[1])
      if (clave(e[1]) === clave(anillo[0])) break
      const cand = (salen.get(clave(e[1])) ?? []).filter(x => !usadas.has(x))
      if (!cand.length) { sueltas++; break }
      // En un vértice con varias salidas (dos piezas que se tocan en un punto) se toma el giro más a la derecha
      // respecto a la llegada: así cada anillo rodea una sola pieza.
      const ang = (p, q) => Math.atan2(q[1] - p[1], q[0] - p[0])
      const llegada = ang(e[0], e[1]) + Math.PI
      e = cand.length === 1 ? cand[0] : cand.reduce((m, c) => {
        const giro = x => { let d = ang(x[0], x[1]) - llegada; while (d <= 0) d += 2 * Math.PI; while (d > 2 * Math.PI) d -= 2 * Math.PI; return d }
        return giro(c) < giro(m) ? c : m
      })
    }
    if (anillo.length >= 4 && clave(anillo[0]) === clave(anillo[anillo.length - 1]) && Math.abs(areaFirmada(anillo)) > EPS) anillos.push(anillo)
  }
  const ext = anillos.filter(a => areaFirmada(a) > 0).map(a => ({ a, area: areaFirmada(a), agujeros: [] }))
  for (const h of anillos.filter(a => areaFirmada(a) < 0)) {
    const [x, y] = [(h[0][0] + h[1][0]) / 2, (h[0][1] + h[1][1]) / 2]
    const madre = ext.filter(e => enAnillo(x, y, e.a)).sort((p, q) => p.area - q.area)[0]
    if (madre) madre.agujeros.push(h)
  }
  ext.sort((p, q) => q.area - p.area)
  return { geometria: aGeometria(ext.map(e => [e.a, ...e.agujeros])), canceladas, sueltas }
}

/** Unión de geometrías que comparten topología (bordes comunes con los mismos vértices). */
export const union = (...gs) => armar(gs.flatMap(g => aristas(g))).geometria
/** a − b, con b dentro de a o tocándolo por bordes comunes. */
export const diferencia = (a, b) => armar([...aristas(a), ...aristas(b, true)]).geometria

// ---------------------------------------------------------------------------------------------------------------
// Corte por un paralelo (eje 'lat') o un meridiano (eje 'lon')
// ---------------------------------------------------------------------------------------------------------------

/**
 * Parte una geometría por la recta lat = valor (o lon = valor). Devuelve { menor, mayor }: lo que queda al sur (oeste)
 * y al norte (este). Los dos lados comparten exactamente los vértices del corte, así que se pueden volver a unir.
 * Un vértice justo sobre la recta cuenta del lado mayor.
 */
export function partirPorLinea(g, eje, valor) {
  const w = eje === 'lat' ? 1 : 0, u = 1 - w
  const lado = p => (p[w] >= valor ? 1 : 0)
  const cortes = []
  const arriba = [], abajo = []
  for (const [a, b] of aristas(g)) {
    const la = lado(a), lb = lado(b)
    if (la === lb) { (la ? arriba : abajo).push([a, b]); continue }
    const t = (valor - a[w]) / (b[w] - a[w])
    const p = [0, 0]
    p[w] = valor
    p[u] = Math.round((a[u] + t * (b[u] - a[u])) * 1e6) / 1e6
    const sube = la === 0
    cortes.push({ p, sube })
    if (sube) { abajo.push([a, p]); arriba.push([p, b]) } else { arriba.push([a, p]); abajo.push([p, b]) }
  }
  cortes.sort((x, y) => x.p[u] - y.p[u])
  for (let i = 0; i + 1 < cortes.length; i += 2) {
    const c1 = cortes[i], c2 = cortes[i + 1]
    const baja = c1.sube ? c2 : c1, sube = c1.sube ? c1 : c2
    if (baja === sube || clave(baja.p) === clave(sube.p)) continue
    arriba.push([baja.p, sube.p])
    abajo.push([sube.p, baja.p])
  }
  return { menor: armar(abajo).geometria, mayor: armar(arriba).geometria }
}

/** Aristas que dos geometrías comparten (en `a` como a→b y en `b` como b→a): su borde común. */
export function bordeComun(a, b) {
  const deB = new Set(aristas(b).map(([p, q]) => `${clave(q)}>${clave(p)}`))
  return aristas(a).filter(([p, q]) => deB.has(`${clave(p)}>${clave(q)}`))
}

/** Largo en km de una lista de aristas (gran círculo). */
export function largoKm(lista) {
  const rad = Math.PI / 180
  let s = 0
  for (const [[x1, y1], [x2, y2]] of lista) {
    const h = Math.sin(((y2 - y1) * rad) / 2) ** 2 + Math.cos(y1 * rad) * Math.cos(y2 * rad) * Math.sin(((x2 - x1) * rad) / 2) ** 2
    s += 2 * 6371 * Math.asin(Math.sqrt(h))
  }
  return s
}

/** Polígonos de `g` cuyos vértices caen TODOS dentro de alguna caja [oeste, sur, este, norte] (islas enteras). */
export function separarIslas(g, cajas) {
  const dentro = p => p[0].every(([x, y]) => cajas.some(([o, s, e, n]) => x >= o && x <= e && y >= s && y <= n))
  const polis = poligonosDe(g)
  return { islas: aGeometria(polis.filter(dentro)), resto: aGeometria(polis.filter(p => !dentro(p))) }
}

/** Caja [oeste, sur, este, norte] de una geometría. */
export function caja(g) {
  let o = Infinity, s = Infinity, e = -Infinity, n = -Infinity
  for (const p of poligonosDe(g)) for (const [x, y] of p[0]) { if (x < o) o = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y }
  return [o, s, e, n]
}

/** Centro de masa aproximado (exteriores, en grados) para elegir piezas. */
export function centroide(g) {
  let ax = 0, ay = 0, aa = 0
  for (const p of poligonosDe(g)) {
    const r = p[0]
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const f = r[j][0] * r[i][1] - r[i][0] * r[j][1]
      ax += (r[j][0] + r[i][0]) * f; ay += (r[j][1] + r[i][1]) * f; aa += f
    }
  }
  return aa ? [ax / (3 * aa), ay / (3 * aa)] : null
}

/** Las piezas (polígonos) de g que cumplen `fn(pieza)`; útil para quedarse con «la parte al norte de 68.5°». */
export const piezas = (g, fn) => aGeometria(poligonosDe(g).filter(p => fn({ type: 'Polygon', coordinates: p })))

// ---------------------------------------------------------------------------------------------------------------
// Ráster de igual área para comparar formas (distinto_de_hoy, sucesores de hoy)
// ---------------------------------------------------------------------------------------------------------------

const KM_POR_GRADO = 111.32

/**
 * Rasteriza (Multi)Polígonos en una malla global de `res` grados: celdas cuyo centro cae dentro (paridad, agujeros
 * incluidos). Devuelve { res, filas: Map<fila, number[] pares [c0, c1)> } en índices globales (fila 0 = 90° N).
 */
export function rasterizar(g, res) {
  const cruces = new Map()
  for (const p of poligonosDe(g)) for (const r of p)
    for (let i = 0; i + 1 < r.length; i++) {
      const [x1, y1] = r[i], [x2, y2] = r[i + 1]
      if (y1 === y2) continue
      const lo = Math.min(y1, y2), hi = Math.max(y1, y2)
      // filas cuyo centro y_c = 90 − (f + 0.5)·res cumple lo ≤ y_c < hi
      const fMin = Math.ceil((90 - hi) / res - 0.5), fMax = Math.floor((90 - lo) / res - 0.5)
      for (let f = fMin; f <= fMax; f++) {
        const yc = 90 - (f + 0.5) * res
        if (yc < lo || yc >= hi) continue
        const x = x1 + ((yc - y1) * (x2 - x1)) / (y2 - y1)
        if (!cruces.has(f)) cruces.set(f, [])
        cruces.get(f).push(x)
      }
    }
  const filas = new Map()
  for (const [f, xs] of cruces) {
    xs.sort((a, b) => a - b)
    const tramos = []
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const c0 = Math.ceil((xs[i] + 180) / res - 0.5), c1 = Math.floor((xs[i + 1] + 180) / res - 0.5) + 1
      if (c1 > c0) tramos.push(c0, c1)
    }
    if (tramos.length) filas.set(f, tramos)
  }
  return { res, filas }
}

const pesoFila = (f, res) => Math.cos(((90 - (f + 0.5) * res) * Math.PI) / 180) * (res * KM_POR_GRADO) ** 2

/** Área en km² de un ráster. */
export function areaRaster(r) {
  let a = 0
  for (const [f, t] of r.filas) { let n = 0; for (let i = 0; i < t.length; i += 2) n += t[i + 1] - t[i]; a += n * pesoFila(f, r.res) }
  return a
}

/** Área en km² de la intersección de dos rásteres de la misma resolución. */
export function interseccionRaster(a, b) {
  if (a.res !== b.res) throw new Error('rásteres de distinta resolución')
  const [chico, grande] = a.filas.size <= b.filas.size ? [a, b] : [b, a]
  let s = 0
  for (const [f, ta] of chico.filas) {
    const tb = grande.filas.get(f)
    if (!tb) continue
    let i = 0, j = 0, n = 0
    while (i < ta.length && j < tb.length) {
      const lo = Math.max(ta[i], tb[j]), hi = Math.min(ta[i + 1], tb[j + 1])
      if (hi > lo) n += hi - lo
      if (ta[i + 1] < tb[j + 1]) i += 2; else j += 2
    }
    s += n * pesoFila(f, a.res)
  }
  return s
}

/**
 * Área en km² en la proyección sinusoidal (de igual área: x = lon·cos lat, y = lat). Es aditiva sobre bordes comunes
 * (área(A) − área(A − R) = área(R) exacto con los mismos vértices), que es lo que usan las comprobaciones.
 */
export function areaAproximada(g) {
  let s = 0
  const rad = Math.PI / 180
  for (const p of poligonosDe(g)) p.forEach((r, i) => {
    let a = 0
    for (let k = 0, j = r.length - 1; k < r.length; j = k++) {
      const xj = r[j][0] * Math.cos(r[j][1] * rad), xk = r[k][0] * Math.cos(r[k][1] * rad)
      a += (xj - xk) * (r[j][1] + r[k][1])
    }
    s += (i === 0 ? 1 : -1) * Math.abs(a / 2) * KM_POR_GRADO ** 2
  })
  return s
}

/** Resolución de malla para comparar dos formas: unas 60 celdas a lo ancho de la más chica, entre 0.004° y 0.05°. */
export function resolucionPara(...areasKm2) {
  const lado = Math.sqrt(Math.max(1, Math.min(...areasKm2))) / KM_POR_GRADO
  const r = Math.min(0.05, Math.max(0.004, lado / 60))
  // Resoluciones de una escala fija para poder reusar rásteres en caché.
  const escala = [0.004, 0.005, 0.008, 0.01, 0.0125, 0.02, 0.025, 0.04, 0.05]
  return escala.filter(e => e <= r).pop() ?? 0.004
}
