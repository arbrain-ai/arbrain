/**
 * Las pieles del planeta (2 dic 2026, noche, docs/builds/2026-12-02-modelo-del-mundo/pieles/BRIEF.md). La misma Tierra con
 * tres trajes, como el botón de capas de Google Maps; cambiar de traje repinta las capas en su sitio (Globo.tsx › aplicarPiel),
 * así que la cámara, el año, la luz y las capas encendidas no se mueven.
 *
 *  · Noche (estilo.ts): Luminorphism, la de siempre. Aquí no se toca.
 *  · Satélite: la Tierra de día como la vio la NASA (Blue Marble: Next Generation con relieve y batimetría, dominio público).
 *    Encima, solo lo que la foto no dice: fronteras en blanco nítido, nombres blancos con halo negro (como se rotula sobre
 *    foto aérea), ríos y lagos en azul frío, y el oro de la marca para lo iluminado y lo que no es como hoy.
 *  · Papel: el atlas grabado del siglo XIX. Crema y tinta sepia; el mar con líneas de agua que siguen la costa; el relieve a
 *    trazos (hachuras.ts); cada país con su aguada de acuarela (cuatro tonos que nunca se repiten entre vecinos según su
 *    cuadro); fronteras de raya y punto; letra con serifa. La piel natural para la historia y la de los videos de papel.
 *
 * Puro: arma pinturas y expresiones. La paleta de marca manda (núcleo §2–3): el oro #ff9101 y sus variantes; el crema del
 * papel parte de #faf6ef (adaptación clara del núcleo) envejecido hacia el pliego de atlas.
 */
import type { LayerSpecification, ExpressionSpecification } from 'maplibre-gl'
import type { Piel } from './control'
import type { IdCapa } from './estilo'
import type { Pais } from './lugares'

const z = (...pares: number[]) => ['interpolate', ['exponential', 1.4], ['zoom'], ...pares] as unknown as ExpressionSpecification
const E = (x: unknown) => x as ExpressionSpecification
const CAPITAL = ['==', ['get', 'capital'], 'pais'] as const

/** Los colores de cada piel que no viven en MapLibre: el vacío alrededor del planeta, la penumbra y la tinta de los nombres. */
export const TINTAS = {
  noche: { vacio: '#07050d', penumbra: [13, 6, 32] as const, claro: false },
  satelite: { vacio: '#010309', penumbra: [0, 3, 10] as const, claro: false },
  papel: { vacio: '#ece2cb', penumbra: [242, 233, 212] as const, claro: true },
} satisfies Record<Piel, { vacio: string; penumbra: readonly [number, number, number]; claro: boolean }>

/** El papel: crema de pliego, mar gris verdoso de aguada y tinta sepia. */
export const PAPEL = {
  tierra: '#f4ebd6',
  mar: '#d8dfd8',
  tinta: '#2f2418',
  tintaSuave: 'rgba(47,36,24,0.72)',
  oroTinta: '#9a4d00', // el oro de la marca, tostado para leerse sobre crema (contraste medido en el reporte)
  agua: '#2f5468',
} as const

/** La aguada política del atlas: cuatro tonos de acuarela (rosa salmón, ocre, salvia, azul pizarra) y dos de respaldo. */
export const ACUARELA = ['#e8b49b', '#e6cb86', '#b9cd94', '#a7c1cf', '#cbb0cc', '#dcc0a0'] as const

/** El sombreado multidireccional con la luz de la piel (tres luces: noroeste dominante, oeste y norte). */
const sombra = (luz: string[], som: string[], exa: unknown) => ({
  'hillshade-method': 'multidirectional', 'hillshade-illumination-anchor': 'map',
  'hillshade-illumination-direction': [315, 250, 20], 'hillshade-illumination-altitude': [32, 26, 40],
  'hillshade-highlight-color': luz, 'hillshade-shadow-color': som, 'hillshade-exaggeration': E(exa),
}) as NonNullable<Extract<LayerSpecification, { type: 'hillshade' }>['paint']>

/** Qué pieles muestran cada capa (las que no están aquí se ven en las tres). */
export const SOLO_EN: Partial<Record<IdCapa, readonly Piel[]>> = {
  'relieve-color': ['noche'], 'mar-velo': ['noche'], 'costas-halo': ['noche'],
  satelite: ['satelite'], 'relieve-sombra': ['noche', 'satelite'], 'tierra-sin-relieve': ['noche', 'satelite'],
  'papel-ondas-3': ['papel'], 'papel-ondas-3h': ['papel'], 'papel-ondas-2': ['papel'], 'papel-ondas-2h': ['papel'], 'papel-ondas-1': ['papel'],
  'papel-tierra': ['papel'], 'papel-altura': ['papel'], 'papel-tinte-paises': ['papel'], 'papel-tinte-historia': ['papel'], 'papel-sombra': ['papel'], 'papel-hachuras': ['papel'],
}
export const seVeEn = (id: IdCapa, piel: Piel) => !SOLO_EN[id] || SOLO_EN[id]!.includes(piel)

/** Las líneas de agua del grabado: tres ondas que siguen la costa (distancia desde la orilla en px, a zoom 4). */
const ONDAS = { 1: 2.4, 2: 5.2, 3: 8.6 } as const
const onda = (d: number, hueco: boolean) => z(1, (2 * d + (hueco ? -0.75 : 0.75)) * 0.62, 4, 2 * d + (hueco ? -0.8 : 0.8), 8, (2 * d + (hueco ? -0.9 : 0.9)) * 1.35)

/** Las capas propias del papel (de noche y en satélite existen apagadas). */
export function capaPapel(id: IdCapa): LayerSpecification {
  switch (id) {
    case 'papel-ondas-3': case 'papel-ondas-2': case 'papel-ondas-1': {
      const n = Number(id.slice(-1)) as 1 | 2 | 3
      return { id, type: 'line', source: 'costas', layout: { 'line-join': 'round' }, paint: { 'line-color': `rgba(47,62,70,${[0, 0.34, 0.24, 0.15][n]})`, 'line-width': onda(ONDAS[n], false) } }
    }
    case 'papel-ondas-3h': case 'papel-ondas-2h': {
      const n = Number(id.slice(-2, -1)) as 2 | 3
      return { id, type: 'line', source: 'costas', layout: { 'line-join': 'round' }, paint: { 'line-color': PAPEL.mar, 'line-width': onda(ONDAS[n], true) } }
    }
    case 'papel-tierra': return { id, type: 'fill', source: 'tierra', paint: { 'fill-color': PAPEL.tierra, 'fill-antialias': true } }
    // La altura en sepia muy suave (la forma la dicen los trazos; esto solo calienta las tierras altas).
    case 'papel-altura': return {
      id, type: 'color-relief', source: 'dem',
      paint: { 'color-relief-color': E(['interpolate', ['linear'], ['elevation'], -1, 'rgba(0,0,0,0)', 0, 'rgba(232,214,178,0)', 400, 'rgba(226,204,164,0.22)', 1200, 'rgba(214,186,140,0.38)', 2600, 'rgba(198,166,118,0.48)', 4800, 'rgba(184,150,106,0.55)']), 'color-relief-opacity': 1 },
    }
    case 'papel-tinte-paises': return { id, type: 'fill', source: 'paises', paint: { 'fill-color': ACUARELA[1], 'fill-opacity': 0.34 } }
    // Solo las entidades (CShapes o Cliopatria): la tierra sin Estado queda en el crema del pliego, con su punteado.
    case 'papel-tinte-historia': return { id, type: 'fill', source: 'historia', filter: E(['any', ['!', ['has', 'clase']], ['==', ['get', 'clase'], 'entidad']]), paint: { 'fill-color': ACUARELA[1], 'fill-opacity': 0.34 } }
    case 'papel-sombra': return {
      id, type: 'hillshade', source: 'dem',
      paint: sombra(['rgba(255,252,240,0.16)', 'rgba(255,250,235,0.06)', 'rgba(255,250,235,0.04)'], ['rgba(92,64,36,0.30)', 'rgba(92,64,36,0.14)', 'rgba(60,42,24,0.08)'],
        ['interpolate', ['linear'], ['zoom'], 0, 0.7, 4, 0.55, 8, 0.4]),
    }
    case 'papel-hachuras': return { id, type: 'raster', source: 'hachuras', paint: { 'raster-opacity': 0.92, 'raster-fade-duration': 200, 'raster-resampling': 'linear' } }
    default: throw new Error(`capa de papel desconocida: ${id}`)
  }
}

/** Repinta una capa común con la piel (satélite o papel). Lo que no cambia queda como de noche. */
export function vestir(id: IdCapa, base: LayerSpecification, piel: Exclude<Piel, 'noche'>): LayerSpecification {
  const p = piel === 'satelite' ? pinturaSatelite(id) : pinturaPapel(id)
  if (!p) return base
  const paint: Record<string, unknown> = { ...('paint' in base ? base.paint : {}), ...p }
  for (const k of Object.keys(paint)) if (paint[k] === undefined) delete paint[k]
  return { ...base, paint } as LayerSpecification
}

type Pintura = Record<string, unknown>

function pinturaSatelite(id: IdCapa): Pintura | null {
  switch (id) {
    case 'fondo': return { 'background-color': '#05080f' }
    // La foto ya trae su relieve sombreado; de cerca (z ≥ 5, donde la foto se ablanda) un sombreado neutro le devuelve filo.
    case 'relieve-sombra': return sombra(['rgba(255,255,255,0.10)', 'rgba(255,255,255,0.04)', 'rgba(255,255,255,0.03)'], ['rgba(0,4,12,0.34)', 'rgba(0,4,12,0.16)', 'rgba(0,4,12,0.08)'],
      ['interpolate', ['linear'], ['zoom'], 0, 0, 4, 0, 5.5, 0.32, 9, 0.42])
    case 'tierra-sin-relieve': return { 'fill-color': '#25301f' }
    case 'reticula': return { 'line-color': E(['match', ['get', 'tipo'], 'ecuador', 'rgba(255,255,255,0.26)', 'rgba(255,255,255,0.11)']) }
    case 'lagos': return { 'fill-color': '#0b1f38', 'fill-opacity': 0.3 }
    case 'lagos-borde': return { 'line-color': 'rgba(160,205,255,0.4)' }
    case 'rios': return { 'line-color': '#8cc4f2' }
    case 'costas': return { 'line-color': 'rgba(255,255,255,0.2)', 'line-width': z(1, 0.35, 4, 0.6, 8, 1) }
    case 'paises-velo': case 'historia-velo': return { 'fill-color': '#000308' }
    case 'fronteras': return { 'line-color': 'rgba(255,255,255,0.8)', 'line-width': z(1, 0.55, 4, 1.05, 8, 1.8) }
    case 'fronteras-disputa': return { 'line-color': 'rgba(255,255,255,0.72)', 'line-width': z(1, 0.55, 4, 1, 8, 1.6) }
    case 'historia-fronteras': return { 'line-color': 'rgba(255,255,255,0.8)', 'line-width': z(1, 0.55, 4, 1.05, 8, 1.8) }
    case 'historia-distinto': return { 'fill-color': '#ffb64d' }
    case 'historia-distinto-borde': return { 'line-color': '#ffc46b' }
    case 'historia-sin-estado': return { 'fill-pattern': 'trama-sin-estado-satelite' }
    case 'historia-trama': return { 'fill-pattern': 'trama-reclamo-satelite' }
    case 'historia-fronteras-difusa': return { 'line-color': 'rgba(255,255,255,0.2)' }
    case 'historia-fronteras-larga': return { 'line-color': E(['match', ['get', 'regimen'], 'difuso', 'rgba(255,255,255,0.62)', 'rgba(255,255,255,0.82)']) }
    case 'historia-reclamo-borde': return { 'line-color': 'rgba(255,255,255,0.7)' }
    case 'reconstruida-relleno': return { 'fill-color': '#d6c8ff' }
    case 'reconstruida-borde-firme': case 'reconstruida-borde-aproximada': case 'reconstruida-borde-especulativa': return { 'line-color': '#e2d8ff' }
    case 'ciudades': return {
      'circle-color': E(['case', CAPITAL, '#ffd9a6', '#ffffff']),
      'circle-stroke-color': 'rgba(0,0,0,0.75)', 'circle-stroke-width': E(['interpolate', ['linear'], ['zoom'], 2, 0.6, 5, 1]),
    }
    default: return null
  }
}

function pinturaPapel(id: IdCapa): Pintura | null {
  switch (id) {
    case 'fondo': return { 'background-color': PAPEL.mar }
    case 'reticula': return {
      'line-color': E(['match', ['get', 'tipo'], 'ecuador', 'rgba(47,36,24,0.5)', 'tropico', 'rgba(47,36,24,0.3)', 'polar', 'rgba(47,36,24,0.3)', 'rgba(47,36,24,0.22)']),
      // Línea llena (sin la raya de la noche): la retícula del grabado es un hilo continuo.
      'line-width': E(['match', ['get', 'tipo'], 'ecuador', 0.85, 0.5]), 'line-dasharray': undefined,
    }
    case 'lagos': return { 'fill-color': PAPEL.mar, 'fill-opacity': 1 }
    case 'lagos-borde': return { 'line-color': 'rgba(47,36,24,0.7)', 'line-width': z(1, 0.35, 5, 0.75, 8, 1.1) }
    case 'rios': return { 'line-color': '#3f6276' }
    case 'costas': return { 'line-color': 'rgba(40,30,20,0.88)', 'line-width': z(1, 0.45, 4, 0.85, 8, 1.35) }
    // La penumbra del papel es aclarar: lo que no importa ahora se retira al pliego.
    case 'paises-velo': case 'historia-velo': return { 'fill-color': '#f6efde' }
    case 'paises-luz': case 'historia-luz': return { 'fill-color': '#ef8a14' }
    case 'historia-distinto': return { 'fill-color': '#e9963a' }
    case 'historia-cambio': return { 'fill-color': '#f0a040' }
    case 'fronteras': return { 'line-color': 'rgba(64,44,26,0.82)', 'line-width': z(1, 0.5, 4, 0.95, 8, 1.5), 'line-dasharray': [4, 1.6, 1, 1.6] }
    case 'fronteras-disputa': return { 'line-color': 'rgba(64,44,26,0.62)', 'line-width': z(1, 0.5, 4, 0.85, 8, 1.3), 'line-dasharray': [1.2, 1.8] }
    case 'historia-fronteras': return { 'line-color': 'rgba(64,44,26,0.82)', 'line-width': z(1, 0.5, 4, 0.95, 8, 1.5), 'line-dasharray': [4, 1.6, 1, 1.6] }
    case 'historia-distinto-borde': return { 'line-color': '#a85500' }
    case 'historia-sin-estado': return { 'fill-pattern': 'trama-sin-estado-papel' }
    case 'historia-trama': return { 'fill-pattern': 'trama-reclamo-papel' }
    case 'historia-fronteras-difusa': return { 'line-color': 'rgba(64,44,26,0.13)' }
    case 'historia-fronteras-larga': return {
      'line-color': E(['match', ['get', 'regimen'], 'difuso', 'rgba(64,44,26,0.6)', 'rgba(64,44,26,0.82)']),
      'line-dasharray': [4, 1.6, 1, 1.6],
    }
    case 'historia-reclamo-borde': return { 'line-color': 'rgba(64,44,26,0.6)' }
    // La reconstruida en papel: un morado de tinta (el violeta de la marca oscurecido para leerse sobre crema).
    case 'reconstruida-relleno': return { 'fill-color': '#6a3aa8' }
    case 'reconstruida-borde-firme': case 'reconstruida-borde-aproximada': case 'reconstruida-borde-especulativa': return { 'line-color': '#5b2a9a' }
    case 'paises-hover': case 'historia-hover': return { 'line-color': '#a85500' }
    case 'paises-luz-borde': case 'historia-luz-borde': return { 'line-color': '#9a4d00', 'line-blur': 0 }
    case 'ciudades': return {
      'circle-color': E(['case', CAPITAL, PAPEL.tinta, '#fbf6ea']),
      'circle-stroke-color': E(['case', CAPITAL, '#fbf6ea', PAPEL.tinta]), 'circle-stroke-width': E(['case', CAPITAL, 1.1, 0.9]),
      'circle-radius': E(['interpolate', ['linear'], ['zoom'], 1, ['case', CAPITAL, 1.9, 1.2], 4, ['case', CAPITAL, 3, 1.9], 7, ['case', CAPITAL, 4, 2.8]]),
    }
    default: return null
  }
}

/** El cielo de MapLibre (solo se ve con la cámara muy inclinada): el vacío de cada piel. */
export function cieloDe(piel: Piel) {
  const v = TINTAS[piel].vacio
  return piel === 'noche'
    ? { 'atmosphere-blend': 0, 'sky-color': '#07050d', 'horizon-color': '#1a0f2e', 'fog-color': '#07050d', 'sky-horizon-blend': 0.5, 'horizon-fog-blend': 0.5, 'fog-ground-blend': 1 }
    : piel === 'satelite'
      ? { 'atmosphere-blend': 0, 'sky-color': v, 'horizon-color': '#1d3a66', 'fog-color': v, 'sky-horizon-blend': 0.5, 'horizon-fog-blend': 0.5, 'fog-ground-blend': 1 }
      : { 'atmosphere-blend': 0, 'sky-color': v, 'horizon-color': '#e2d6bb', 'fog-color': v, 'sky-horizon-blend': 0.5, 'horizon-fog-blend': 0.5, 'fog-ground-blend': 1 }
}

/** Todas las propiedades de pintura que alguna piel le pone a la capa (para volver a la de otra sin arrastrar nada). */
export function llavesDePintura(id: IdCapa, todas: (piel: Piel) => LayerSpecification): string[] {
  const ks = new Set<string>()
  for (const p of ['noche', 'satelite', 'papel'] as const) { const c = todas(p); if ('paint' in c && c.paint) for (const k of Object.keys(c.paint)) ks.add(k) }
  return [...ks]
}

// ── La aguada política del atlas ──────────────────────────────────────────────────────────────────────────────────

/**
 * Un tono de acuarela por país, distinto del de sus vecinos. Vecinos = cuadros que se tocan (con medio grado de holgura);
 * sobra vecinos, nunca falta. Voraz del más grande al más chico: Rusia elige primero; si los seis tonos están tomados (Europa
 * central), el menos usado entre los vecinos. Determinista: la misma lista da los mismos colores.
 */
export function colorearPaises(paises: readonly Pick<Pais, 'clave' | 'caja' | 'km2'>[]): Map<string, number> {
  const orden = [...paises].sort((a, b) => b.km2 - a.km2 || a.clave.localeCompare(b.clave))
  const cajas = orden.map(p => {
    const [w, s, e, n] = p.caja
    // Un cuadro que cruza el antimeridiano (w > e) ocupa toda la vuelta: sobra vecinos, que es lo seguro.
    return w > e ? [-180, s - 0.5, 180, n + 0.5] : [w - 0.5, s - 0.5, e + 0.5, n + 0.5]
  })
  const toca = (i: number, j: number) => cajas[i][0] <= cajas[j][2] && cajas[j][0] <= cajas[i][2] && cajas[i][1] <= cajas[j][3] && cajas[j][1] <= cajas[i][3]
  const out = new Map<string, number>()
  const tono: number[] = []
  for (let i = 0; i < orden.length; i++) {
    const usados = new Array(ACUARELA.length).fill(0)
    for (let j = 0; j < i; j++) if (toca(i, j)) usados[tono[j]]++
    // Los cuatro tonos del atlas primero; los dos de respaldo solo si hacen falta.
    let elegido = [0, 1, 2, 3, 4, 5].find(t => usados[t] === 0)
    if (elegido == null) elegido = usados.indexOf(Math.min(...usados))
    tono.push(elegido)
    out.set(orden[i].clave, elegido)
  }
  return out
}

/** La expresión de color de la aguada (`match` por clave de país, como la luz). */
export function expresionAcuarela(tonos: ReadonlyMap<string, number>, clave: unknown): ExpressionSpecification {
  const grupos: string[][] = ACUARELA.map(() => [])
  for (const [k, t] of tonos) grupos[t].push(k)
  const partes: unknown[] = []
  grupos.forEach((g, t) => { if (g.length) partes.push(g, ACUARELA[t]) })
  return (partes.length ? ['match', clave, ...partes, ACUARELA[1]] : ACUARELA[1]) as unknown as ExpressionSpecification
}
