/**
 * El estilo del planeta (2 dic 2026). Luminorphism (paleta: núcleo de marca → `.claude/skills/diseno-de-marca/references/nucleo.md`
 * §2, familia Luminorphism): la noche violeta casi negra es el vacío, el oro es la luz sobre lo que importa en cada momento.
 *
 * Cómo se lee la geografía mirando:
 *  · Un solo modelo de elevación pinta tierra Y fondo marino. El mar va de casi negro (fosas y llanuras abisales) a un violeta
 *    más claro en la plataforma continental (0 a −200 m): se ve por qué Taiwán (estrecho de ~70 m) y el mar Amarillo son la
 *    misma plataforma que China, y dónde empieza el océano de verdad.
 *  · La tierra baja es un gris cálido apagado; la altura sube hacia el ámbar y solo las cumbres más altas (Himalaya, Andes)
 *    llegan al oro claro. Las sombras del relieve son violetas; la luz rasante viene del noroeste, dorada.
 *  · Costas con un filo cálido tenue; ríos y lagos en lavanda; fronteras en marfil bajo. Lo iluminado (por Levy o por un
 *    clic) se enciende en oro y lo demás pasa a penumbra. En modo historia, las fronteras del año toman la luz.
 *
 * Puro: arma especificaciones; Globo.tsx las agrega al mapa en el orden de ORDEN según van llegando los datos.
 */
import type { LayerSpecification, SourceSpecification, ExpressionSpecification } from 'maplibre-gl'
import type { CapaMundo, Piel } from './control'
import type { Manifiesto } from './datos'
import { absoluta } from './datos'
import { EXPR_CLAVE } from './lugares'
import { vestir, capaPapel, cieloDe } from './pieles'

// Paleta derivada del núcleo (#09090b, #8C27F1, #ff9101 y sus variantes declaradas #ffac3d, #cc7301, #ffb64d).
export const COLOR = {
  vacio: '#09090b',
  noche: '#07050d',
  morado: '#8C27F1',
  oro: '#ff9101',
  oroClaro: '#ffac3d',
  oroSuave: '#ffb64d',
  oroOscuro: '#cc7301',
  marfil: '#f3e6d3',
  lavanda: '#b49cff',
} as const

/** Rampa de elevación (m) → color: fondo marino violeta, tierra cálida, cumbres doradas. */
export const RAMPA_RELIEVE: [number, string][] = [
  // Mar: violeta apagado, casi negro en las llanuras abisales y más claro en la plataforma continental (0 a −200 m).
  [-10500, '#040309'], [-7000, '#06050c'], [-5500, '#090713'], [-4500, '#0c0a19'], [-3500, '#100d20'], [-2500, '#141027'],
  [-1500, '#18132e'], [-800, '#1d1736'], [-400, '#231c40'], [-200, '#2c2449'], [-120, '#31284f'], [-50, '#362c55'], [-1, '#3b305a'],
  // Tierra: materia neutra y cálida (la luz dorada la pone el sombreado); las cumbres suben a marfil, no a naranja.
  [0, '#353038'], [150, '#3a343b'], [400, '#433c3e'], [800, '#504643'], [1300, '#5f524a'], [2000, '#6f6153'], [3000, '#857360'],
  [4000, '#9d8975'], [5000, '#b6a28c'], [6000, '#d1c0a8'], [7500, '#eee4d2'],
]

/** El velo del mar (por elevación): violeta translúcido bajo el nivel del mar, transparente en tierra. Más denso en el abismo. */
export const RAMPA_VELO_MAR: [number, string][] = [
  [-10500, 'rgba(10,5,26,0.5)'], [-5000, 'rgba(14,8,34,0.44)'], [-2500, 'rgba(20,12,46,0.38)'], [-600, 'rgba(28,18,60,0.3)'],
  [-150, 'rgba(36,24,72,0.22)'], [-1, 'rgba(40,28,80,0.16)'], [0, 'rgba(0,0,0,0)'],
]
/** La penumbra de Luminorphism: violeta casi negro (lo que no importa ahora). */
export const COLOR_PENUMBRA = '#0d0620'

/**
 * «Tú estás aquí» (ronda 3): dónde vive Daniel. Constante única: cambiarla aquí mueve el punto en el globo, en el plano y en
 * lo que lee Levy. Morelia, Michoacán (Natural Earth, ne_10m_populated_places).
 */
export const AQUI = { nombre: 'Morelia', region: 'Michoacán', lon: -101.1895, lat: 19.7334 } as const

export const VELO_MAR: ExpressionSpecification = ['interpolate', ['linear'], ['elevation'], ...RAMPA_VELO_MAR.flat()] as ExpressionSpecification

export const MODO_ELEVACION: ExpressionSpecification = ['interpolate', ['linear'], ['elevation'], ...RAMPA_RELIEVE.flat()] as ExpressionSpecification

/** Orden de abajo arriba. Cada capa nace en su lugar aunque sus datos lleguen tarde. */
export const ORDEN = [
  'fondo', 'relieve-color', 'satelite', 'relieve-sombra', 'mar-velo',
  // Atlas de papel (pieles.ts): las líneas de agua nacen en la costa y la tierra crema tapa su mitad de tierra; encima, la
  // altura en sepia, el color político de acuarela, el sombreado y el grabado a trazos.
  'papel-ondas-3', 'papel-ondas-3h', 'papel-ondas-2', 'papel-ondas-2h', 'papel-ondas-1', 'papel-tierra', 'papel-altura',
  'papel-tinte-paises', 'papel-tinte-historia', 'papel-sombra', 'papel-hachuras',
  // Historia larga (17 dic 2026): la tierra sin Estado (punteada), la capa reconstruida y la trama de lo reclamado, bajo el agua
  // y las costas; sus fronteras (difusas antes de 1648, nítidas después) junto a las de CShapes.
  'tierra-sin-relieve', 'historia-sin-estado', 'reconstruida-relleno', 'historia-trama',
  'reticula', 'lagos', 'lagos-borde', 'rios', 'costas-halo', 'costas',
  'paises-velo', 'historia-velo', 'paises-luz', 'historia-luz', 'historia-distinto', 'historia-cambio', 'fronteras', 'fronteras-disputa', 'historia-fronteras',
  'historia-fronteras-difusa', 'historia-fronteras-larga', 'historia-reclamo-borde', 'reconstruida-borde-firme', 'reconstruida-borde-aproximada', 'reconstruida-borde-especulativa',
  'historia-distinto-borde', 'paises-hover', 'historia-hover', 'paises-luz-borde', 'historia-luz-borde', 'ciudades',
] as const
export type IdCapa = typeof ORDEN[number]

/** Qué capas de MapLibre gobierna cada capa que nombra Levy (las etiquetas las pinta el lienzo encima). */
export const CAPAS_DE: Record<Exclude<CapaMundo, 'etiquetas'>, IdCapa[]> = {
  relieve: ['relieve-color', 'relieve-sombra', 'mar-velo', 'papel-altura', 'papel-sombra', 'papel-hachuras'],
  rios: ['rios'],
  lagos: ['lagos', 'lagos-borde'],
  fronteras: ['fronteras', 'fronteras-disputa', 'historia-fronteras', 'historia-fronteras-difusa', 'historia-fronteras-larga', 'historia-reclamo-borde', 'historia-distinto-borde', 'papel-tinte-paises', 'papel-tinte-historia'],
  ciudades: ['ciudades'],
  fisico: ['reticula'],
}

const CAPITAL = ['==', ['get', 'capital'], 'pais'] as const
// La fuente `historia` lleva CShapes (sin `clase`) o un tramo de la historia larga (con `clase`): cada capa toma lo suyo.
const CLASE = ['get', 'clase'] as const
/** Lo que es una entidad política (se ilumina, se nombra, se vela): CShapes, Cliopatria o la reconstruida. */
export const FILTRO_ENTIDAD = ['any', ['!', ['has', 'clase']], ['in', CLASE, ['literal', ['entidad', 'reconstruida']]]] as unknown as ExpressionSpecification
/** Los contornos de CShapes (la historia larga trae sus fronteras como líneas aparte, sin la costa). */
export const FILTRO_CORTA = ['!', ['has', 'clase']] as unknown as ExpressionSpecification
const deClase = (c: string, ...mas: unknown[]) => (mas.length ? ['all', ['==', CLASE, c], ...mas] : ['==', CLASE, c]) as unknown as ExpressionSpecification
/**
 * La trama de lo reclamado: la entidad sujeta a otra en ese tramo («Joseon, sujeto en lo nominal a la dinastía Ming»), y los
 * tributarios y zonas de influencia reconstruidos. El soberano no lleva trama: él sí controla lo suyo.
 */
export const FILTRO_RECLAMO = ['all', ['in', CLASE, ['literal', ['entidad', 'reconstruida']]], ['==', ['get', 'reclamado'], true]] as unknown as ExpressionSpecification
/** Los nombres de las imágenes de trama por piel (tramas.ts las dibuja y Globo.tsx las registra). */
export const TRAMA = { sinEstado: 'trama-sin-estado', reclamo: 'trama-reclamo' } as const
const MIN_CIUDAD = ['to-number', ['coalesce', ['get', 'min_zoom'], ['*', 1.5, ['to-number', ['coalesce', ['get', 'rango'], 4]]]]] as const
/** De lejos solo las capitales grandes; cada ciudad aparece desde su zoom (min_zoom de Natural Earth, mosaicos de 256 px). */
const OPACIDAD_CIUDAD = ['interpolate', ['linear'], ['zoom'],
  1, ['case', ['all', CAPITAL, ['<=', MIN_CIUDAD, 2.5]], 0.85, 0],
  3, ['case', CAPITAL, 0.9, ['<=', MIN_CIUDAD, 3], 0.6, 0],
  4.5, ['case', ['<=', MIN_CIUDAD, 5], 0.85, 0],
  6, ['case', ['<=', MIN_CIUDAD, 6.6], 0.85, 0],
  7.5, 0.85] as unknown as ExpressionSpecification
const DISPUTA = ['disputada', 'linea_de_control', 'indefinida', 'indeterminada', 'no_reconocida', 'limite_superpuesto']
const CLAVE = EXPR_CLAVE as unknown as ExpressionSpecification
/** `match` contra la lista de claves (MapLibre exige al menos una etiqueta: con lista vacía, una que no existe). */
export const coincide = (claves: readonly string[], si: unknown, no: unknown): ExpressionSpecification =>
  ['match', CLAVE, claves.length ? [...claves] : ['__nadie__'], si, no] as unknown as ExpressionSpecification
/**
 * Tres escalones de luz por clave (ronda 3): lo iluminado por Levy o por Daniel, luego lo que no es como hoy (años
 * históricos) y al final todo lo demás. Una clave en las dos listas toma el primer escalón.
 */
export const escalones = (iluminados: readonly string[], distintos: readonly string[], ilu: unknown, dist: unknown, resto: unknown): ExpressionSpecification =>
  coincide(iluminados, ilu, coincide(distintos, dist, resto))

/**
 * Las luces de un año, en cifras (opacidades). Luminorphism: el oro solo sobre lo que importa ahora y lo demás en penumbra
 * violeta. Sin luz de nadie, en un año histórico importa lo que no es como hoy; con luz, lo iluminado manda y lo distinto
 * queda como un hilo tenue.
 */
export function luces(hayLuz: boolean, hayDistintos: boolean) {
  return {
    velo: { ilu: 0, dist: hayLuz ? 0.42 : 0, resto: hayLuz ? 0.46 : hayDistintos ? 0.34 : 0 },
    luz: { ilu: 0.17, dist: 0, resto: 0 },
    // Un oro tenue de relleno: en años donde casi todo cambió (Asia en 1950) el relleno pleno doraba el continente entero;
    // el contorno y el nombre en oro dicen lo distinto, y el relleno solo lo separa de la penumbra.
    distinto: { ilu: 0, dist: hayLuz ? 0 : 0.075, resto: 0 },
    distintoBorde: { ilu: 0, dist: hayLuz ? 0.28 : 0.82, resto: 0 },
    borde: { ilu: 0.95, dist: 0, resto: 0 },
  }
}

/** Las fuentes que existen con este manifiesto. GeoJSON por URL: el worker del mapa las baja con la sesión de la página. */
export function fuentesDe(m: Manifiesto | null, origen?: string): Record<string, SourceSpecification> {
  const out: Record<string, SourceSpecification> = {}
  if (!m) return out
  if (m.relieve) {
    const dem = { type: 'raster-dem' as const, tiles: [absoluta(m.relieve.teselas, origen)], tileSize: m.relieve.tamano, minzoom: m.relieve.minzoom, maxzoom: m.relieve.maxzoom, encoding: m.relieve.codificacion }
    out.dem = dem
    // MapLibre pide una fuente propia para el terreno 3D (el sombreado y el terreno no comparten caché de teselas).
    out['dem-terreno'] = { ...dem }
  }
  // Piel satélite: la foto de la NASA en teselas (descargar.mjs › satelite). Piel de papel: el grabado a trazos se dibuja en el
  // navegador desde el mismo relieve (hachuras.ts, protocolo hachura://), hasta dos niveles más allá del relieve.
  if (m.satelite) out.satelite = { type: 'raster', tiles: [absoluta(m.satelite.teselas, origen)], tileSize: m.satelite.tamano, minzoom: m.satelite.minzoom, maxzoom: m.satelite.maxzoom }
  if (m.relieve) out.hachuras = { type: 'raster', tiles: ['hachura://{z}/{x}/{y}'], tileSize: 256, minzoom: 0, maxzoom: Math.min(10, m.relieve.maxzoom + 2) }
  const v = m.vectores ?? {}
  for (const k of ['tierra', 'costas', 'rios', 'lagos', 'fronteras', 'paises', 'ciudades'] as const) {
    const c = v[k]
    if (c) out[k] = { type: 'geojson', data: absoluta(c.url, origen), generateId: true, ...(k === 'paises' ? {} : {}) }
  }
  if (m.historia || m.historia_larga) out.historia = { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, generateId: true }
  return out
}

/** El grosor de un río por su rango (0 = el mayor: Amazonas, Nilo, Yangtsé). */
const GROSOR_RIO = ['interpolate', ['linear'], ['to-number', ['coalesce', ['get', 'rango'], ['get', 'strokeweig'], 5]], 0, 1.8, 2, 1.25, 4, 0.9, 8, 0.55] as const
const z = (...pares: number[]) => ['interpolate', ['exponential', 1.4], ['zoom'], ...pares] as unknown as ExpressionSpecification

/**
 * La especificación de cada capa con la piel puesta (sin decidir si sus datos ya están). La de noche es la de siempre;
 * satélite y papel cambian la pintura de las capas que comparten y traen las suyas (pieles.ts).
 */
export function capaDe(id: IdCapa, piel: Piel = 'noche'): LayerSpecification {
  const base = capaNoche(id)
  return piel === 'noche' ? base : vestir(id, base, piel)
}

/** Las capas de la noche (y las propias de las otras pieles, que de noche no se ven). */
function capaNoche(id: IdCapa): LayerSpecification {
  switch (id) {
    case 'satelite': return { id, type: 'raster', source: 'satelite', paint: { 'raster-opacity': 1, 'raster-fade-duration': 160, 'raster-resampling': 'linear' } }
    case 'papel-ondas-3': case 'papel-ondas-3h': case 'papel-ondas-2': case 'papel-ondas-2h': case 'papel-ondas-1':
    case 'papel-tierra': case 'papel-altura': case 'papel-tinte-paises': case 'papel-tinte-historia': case 'papel-sombra': case 'papel-hachuras':
      return capaPapel(id)
    case 'fondo': return { id, type: 'background', paint: { 'background-color': '#120d1c' } }
    case 'relieve-color': return { id, type: 'color-relief', source: 'dem', paint: { 'color-relief-color': MODO_ELEVACION, 'color-relief-opacity': 1 } }
    case 'relieve-sombra': return {
      id, type: 'hillshade', source: 'dem',
      paint: {
        'hillshade-method': 'multidirectional',
        'hillshade-illumination-anchor': 'map',
        'hillshade-illumination-direction': [315, 250, 20],
        'hillshade-illumination-altitude': [32, 26, 40],
        'hillshade-highlight-color': ['rgba(255,166,72,0.42)', 'rgba(190,140,255,0.16)', 'rgba(255,214,160,0.10)'],
        'hillshade-shadow-color': ['rgba(10,4,22,0.62)', 'rgba(26,8,52,0.38)', 'rgba(6,3,12,0.22)'],
        'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], 0, 1, 3, 0.85, 6, 0.62, 9, 0.5] as unknown as ExpressionSpecification,
      },
    }
    // El fondo marino tiene relieve (fosas, dorsales, la plataforma) y el sombreado lo dibuja con la misma luz cálida que a la
    // tierra: de cerca, el lecho del Pacífico se leía como un continente pardo. Un velo violeta solo bajo el nivel del mar (por
    // elevación, del mismo DEM) lo enfría: la tierra queda cálida y protagonista, el mar frío y en penumbra, y su relieve sigue ahí.
    case 'mar-velo': return { id, type: 'color-relief', source: 'dem', paint: { 'color-relief-color': VELO_MAR, 'color-relief-opacity': 1 } }
    // Sin relieve (aún no llega, o apagado): la tierra con su color bajo y el mar queda en el fondo violeta.
    case 'tierra-sin-relieve': return { id, type: 'fill', source: 'tierra', paint: { 'fill-color': '#2b2530', 'fill-opacity': 1, 'fill-antialias': true } }
    // Agua dulce: el mismo violeta de la plataforma (se lee como agua junto a la costa) con un filo lavanda.
    // La retícula del atlas: meridianos y paralelos cada 30°, el ecuador un poco más presente, trópicos y círculos polares
    // punteados. Casi invisible: hace legible la curvatura del globo sin competir con la tierra.
    case 'reticula': return {
      id, type: 'line', source: 'reticula',
      paint: {
        'line-color': ['match', ['get', 'tipo'], 'ecuador', 'rgba(200,170,255,0.26)', 'rgba(190,160,255,0.11)'] as unknown as ExpressionSpecification,
        'line-width': ['match', ['get', 'tipo'], 'ecuador', 0.9, 0.6] as unknown as ExpressionSpecification,
        'line-dasharray': [3, 3],
      },
    }
    case 'lagos': return { id, type: 'fill', source: 'lagos', paint: { 'fill-color': '#30284f', 'fill-opacity': 0.97 } }
    case 'lagos-borde': return { id, type: 'line', source: 'lagos', paint: { 'line-color': 'rgba(190,172,255,0.55)', 'line-width': z(1, 0.35, 5, 0.85, 8, 1.3) } }
    case 'rios': return {
      id, type: 'line', source: 'rios', layout: { 'line-join': 'round', 'line-cap': 'round' },
      // Los ejes de lago (la línea que cruza un lago) sobran: el lago ya está pintado.
      filter: ['!=', ['get', 'tipo'], 'eje_de_lago'] as unknown as ExpressionSpecification,
      paint: {
        // Lavanda clara: frío contra la tierra cálida, se lee como agua sin ser el azul de siempre.
        'line-color': '#b9a9ff',
        'line-opacity': ['interpolate', ['linear'], ['zoom'],
          1, ['case', ['<=', ['to-number', ['coalesce', ['get', 'min_zoom'], ['get', 'scalerank'], 0]], 2.5], 0.7, 0],
          3, ['case', ['<=', ['to-number', ['coalesce', ['get', 'min_zoom'], ['get', 'scalerank'], 0]], 4.5], 0.8, 0],
          5, ['case', ['<=', ['to-number', ['coalesce', ['get', 'min_zoom'], ['get', 'scalerank'], 0]], 6.5], 0.85, 0.3],
          7, 0.88] as unknown as ExpressionSpecification,
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'],
          1, ['*', 0.5, GROSOR_RIO], 4, ['*', 1.05, GROSOR_RIO], 7, ['*', 2.1, GROSOR_RIO]] as unknown as ExpressionSpecification,
      },
    }
    case 'costas-halo': return { id, type: 'line', source: 'costas', paint: { 'line-color': 'rgba(255,170,90,0.16)', 'line-width': z(1, 2, 5, 4, 8, 6), 'line-blur': z(1, 2, 5, 4, 8, 6) } }
    case 'costas': return { id, type: 'line', source: 'costas', paint: { 'line-color': 'rgba(255,210,160,0.46)', 'line-width': z(1, 0.45, 4, 0.8, 8, 1.3) } }
    // Penumbra: con algo iluminado, lo demás se vela (la luz es relativa a la sombra).
    // La penumbra es violeta (Luminorphism), no negra: lo que no importa ahora se retira a la noche del planeta.
    case 'paises-velo': return { id, type: 'fill', source: 'paises', paint: { 'fill-color': COLOR_PENUMBRA, 'fill-opacity': 0, 'fill-opacity-transition': { duration: 700 } } }
    case 'historia-velo': return { id, type: 'fill', source: 'historia', filter: FILTRO_ENTIDAD, paint: { 'fill-color': COLOR_PENUMBRA, 'fill-opacity': 0, 'fill-opacity-transition': { duration: 700 } } }
    case 'paises-luz': return { id, type: 'fill', source: 'paises', paint: { 'fill-color': COLOR.oro, 'fill-opacity': 0, 'fill-opacity-transition': { duration: 700 } } }
    case 'historia-luz': return { id, type: 'fill', source: 'historia', filter: FILTRO_ENTIDAD, paint: { 'fill-color': COLOR.oro, 'fill-opacity': 0, 'fill-opacity-transition': { duration: 700 } } }
    // Lo que no es como hoy: un oro tenue de relleno y su contorno en oro (la luz del año).
    case 'historia-distinto': return { id, type: 'fill', source: 'historia', filter: FILTRO_ENTIDAD, paint: { 'fill-color': COLOR.oroClaro, 'fill-opacity': 0, 'fill-opacity-transition': { duration: 600 } } }
    // Lo que cambió ESE año, durante el play: se enciende un instante y se apaga (Globo.tsx anima su opacidad).
    case 'historia-cambio': return { id, type: 'fill', source: 'historia', filter: FILTRO_ENTIDAD, paint: { 'fill-color': COLOR.oroSuave, 'fill-opacity': 0, 'fill-opacity-transition': { duration: 0 } } }
    // ── Historia larga (17 dic 2026) ──
    // La tierra sin Estado no es vacío (INVESTIGACION §3): un punteado neutro de marfil que dice «aquí vivía gente sin Estado,
    // o la fuente no sabe». Sin relleno ni borde propio: la textura basta y deja ver el relieve.
    case 'historia-sin-estado': return { id, type: 'fill', source: 'historia', filter: deClase('sin_estado'), paint: { 'fill-pattern': TRAMA.sinEstado, 'fill-opacity': 0.9, 'fill-antialias': false } }
    // Reclamado no es controlado: trama diagonal sobre lo sujeto a otro (Cliopatria) y lo tributario o de influencia (reconstruida).
    case 'historia-trama': return { id, type: 'fill', source: 'historia', filter: FILTRO_RECLAMO, paint: { 'fill-pattern': TRAMA.reclamo, 'fill-opacity': 0.95, 'fill-antialias': false } }
    // La capa reconstruida por Arbrain: lavanda (la marca, no el oro), más presente cuanto más firme; una cultura apenas se tiñe.
    case 'reconstruida-relleno': return {
      id, type: 'fill', source: 'historia', filter: deClase('reconstruida'),
      paint: {
        'fill-color': COLOR.lavanda,
        'fill-opacity': ['case', ['==', ['get', 'forma'], 'cultura'], 0.05, ['match', ['get', 'confianza'], 'firme', 0.17, 'aproximada', 0.12, 0.07]] as unknown as ExpressionSpecification,
        'fill-opacity-transition': { duration: 500 },
      },
    }
    // Antes de 1648 la frontera era una zona: un halo ancho y desenfocado bajo una línea suave.
    case 'historia-fronteras-difusa': return {
      id, type: 'line', source: 'historia', filter: deClase('frontera', ['==', ['get', 'regimen'], 'difuso']), layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': 'rgba(243,230,211,0.16)', 'line-width': z(1, 3.2, 4, 6.5, 8, 13), 'line-blur': z(1, 2.8, 4, 5.8, 8, 11.5) },
    }
    // La línea de la frontera larga: suave y algo desenfocada antes de 1648, nítida después (CShapes, desde 1886, es la firme).
    case 'historia-fronteras-larga': return {
      id, type: 'line', source: 'historia', filter: deClase('frontera'), layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': ['match', ['get', 'regimen'], 'difuso', 'rgba(243,230,211,0.36)', 'rgba(243,230,211,0.5)'] as unknown as ExpressionSpecification,
        'line-width': ['interpolate', ['exponential', 1.4], ['zoom'], 1, ['match', ['get', 'regimen'], 'difuso', 0.6, 0.5], 4, ['match', ['get', 'regimen'], 'difuso', 1.1, 0.95], 8, ['match', ['get', 'regimen'], 'difuso', 1.8, 1.6]] as unknown as ExpressionSpecification,
        'line-blur': ['match', ['get', 'regimen'], 'difuso', 1.3, 0.25] as unknown as ExpressionSpecification,
      },
    }
    case 'historia-reclamo-borde': return {
      id, type: 'line', source: 'historia', filter: deClase('relacion_borde'), layout: { 'line-join': 'round' },
      paint: { 'line-color': 'rgba(243,230,211,0.5)', 'line-width': z(1, 0.55, 4, 0.95, 8, 1.5), 'line-dasharray': [2.2, 1.8] },
    }
    case 'reconstruida-borde-firme': return {
      id, type: 'line', source: 'historia', filter: deClase('reconstruida_borde', ['==', ['get', 'confianza'], 'firme']), layout: { 'line-join': 'round' },
      paint: { 'line-color': COLOR.lavanda, 'line-opacity': 0.92, 'line-width': z(1, 0.8, 4, 1.35, 8, 2.2) },
    }
    case 'reconstruida-borde-aproximada': return {
      id, type: 'line', source: 'historia', filter: deClase('reconstruida_borde', ['==', ['get', 'confianza'], 'aproximada']), layout: { 'line-join': 'round' },
      paint: { 'line-color': COLOR.lavanda, 'line-opacity': 0.85, 'line-width': z(1, 0.8, 4, 1.3, 8, 2.1), 'line-dasharray': [3, 1.6] },
    }
    case 'reconstruida-borde-especulativa': return {
      id, type: 'line', source: 'historia', filter: deClase('reconstruida_borde', ['==', ['get', 'confianza'], 'especulativa']), layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': COLOR.lavanda, 'line-opacity': 0.75, 'line-width': z(1, 0.9, 4, 1.4, 8, 2.2), 'line-dasharray': [0.1, 2.2], 'line-blur': 0.6 },
    }
    case 'historia-distinto-borde': return {
      id, type: 'line', source: 'historia', filter: FILTRO_ENTIDAD, layout: { 'line-join': 'round' },
      paint: { 'line-color': COLOR.oroSuave, 'line-width': z(1, 0.8, 4, 1.4, 8, 2.2), 'line-opacity': 0, 'line-opacity-transition': { duration: 600 } },
    }
    case 'fronteras': return {
      id, type: 'line', source: 'fronteras', layout: { 'line-join': 'round' },
      filter: ['!', ['in', ['get', 'tipo'], ['literal', DISPUTA]]] as unknown as ExpressionSpecification,
      paint: { 'line-color': 'rgba(243,230,211,0.34)', 'line-width': z(1, 0.45, 4, 0.9, 8, 1.6) },
    }
    // Lo disputado (Cachemira, el Sáhara Occidental, la línea de control) se dibuja punteado: no es una frontera acordada.
    case 'fronteras-disputa': return {
      id, type: 'line', source: 'fronteras', layout: { 'line-join': 'round' },
      filter: ['in', ['get', 'tipo'], ['literal', DISPUTA]] as unknown as ExpressionSpecification,
      paint: { 'line-color': 'rgba(243,230,211,0.42)', 'line-width': z(1, 0.5, 4, 0.9, 8, 1.5), 'line-dasharray': [2, 2] },
    }
    // Las fronteras del año en marfil, como las de hoy: el oro es solo de lo que no es como hoy (historia-distinto-borde).
    case 'historia-fronteras': return {
      id, type: 'line', source: 'historia', filter: FILTRO_CORTA, layout: { 'line-join': 'round' },
      paint: { 'line-color': 'rgba(243,230,211,0.4)', 'line-width': z(1, 0.5, 4, 0.95, 8, 1.6) },
    }
    case 'paises-hover': return { id, type: 'line', source: 'paises', paint: { 'line-color': COLOR.oroSuave, 'line-width': z(1, 0.9, 5, 1.6, 8, 2.2), 'line-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.85, 0] as unknown as ExpressionSpecification } }
    case 'historia-hover': return { id, type: 'line', source: 'historia', filter: FILTRO_ENTIDAD, paint: { 'line-color': COLOR.oroSuave, 'line-width': z(1, 0.9, 5, 1.6, 8, 2.2), 'line-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.85, 0] as unknown as ExpressionSpecification } }
    case 'paises-luz-borde': return { id, type: 'line', source: 'paises', layout: { 'line-join': 'round' }, paint: { 'line-color': COLOR.oroClaro, 'line-width': z(1, 1.2, 5, 2, 8, 2.8), 'line-blur': 0.4, 'line-opacity': 0, 'line-opacity-transition': { duration: 700 } } }
    case 'historia-luz-borde': return { id, type: 'line', source: 'historia', filter: FILTRO_ENTIDAD, layout: { 'line-join': 'round' }, paint: { 'line-color': COLOR.oroClaro, 'line-width': z(1, 1.2, 5, 2, 8, 2.8), 'line-blur': 0.4, 'line-opacity': 0, 'line-opacity-transition': { duration: 700 } } }
    case 'ciudades': return {
      id, type: 'circle', source: 'ciudades',
      paint: {
        'circle-color': ['case', CAPITAL, COLOR.oroClaro, COLOR.marfil] as unknown as ExpressionSpecification,
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, ['case', CAPITAL, 1.3, 0.8], 4, ['case', CAPITAL, 2.4, 1.4], 7, ['case', CAPITAL, 3.4, 2.3]] as unknown as ExpressionSpecification,
        // De lejos solo las capitales grandes; cada ciudad aparece desde su zoom (min_zoom de Natural Earth, mosaicos de 256 px).
        'circle-opacity': OPACIDAD_CIUDAD,
        'circle-stroke-color': 'rgba(9,9,11,0.6)', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 2, 0, 4, 0.6] as unknown as ExpressionSpecification,
        // El contorno con la misma opacidad que el punto (pieles, 2 dic): MapLibre lo pinta opaco por defecto y salían anillos de
        // ciudades que todavía no tocaban (en Asia a zoom 3, cientos).
        'circle-stroke-opacity': OPACIDAD_CIUDAD,
        'circle-pitch-alignment': 'map',
      },
    }
  }
}

/** La fuente que cada capa necesita (null = ninguna). */
export const fuenteDeCapa = (id: IdCapa): string | null => { const c = capaDe(id); return 'source' in c && typeof c.source === 'string' ? c.source : null }

/** El estilo base: solo el fondo y la proyección de globo. El resto se agrega en orden según llega (Globo.tsx). */
export function estiloBase(piel: Piel = 'noche'): import('maplibre-gl').StyleSpecification {
  return {
    version: 8,
    projection: { type: 'globe' },
    // La atmósfera de MapLibre es azul por física (Rayleigh): apagada. El halo y la luz del borde los pinta el lienzo.
    sky: cieloDe(piel) as import('maplibre-gl').SkySpecification,
    sources: {},
    layers: [capaDe('fondo', piel)],
  }
}

/**
 * Exageración del terreno 3D por zoom (ronda 3: «montañas que se levanten de verdad»). Con ×4 a zoom 4 el Himalaya subía
 * ~10 px y se veía plano; un relieve de museo exagera la vertical 15–25 veces para que el ojo la lea. De cerca baja: a zoom 8
 * ya se ven las montañas con poco. El fondo del mar no se hunde (terreno.ts lo deja en 0): el agua es una superficie.
 */
export function exageracion(zoom: number): number {
  const pares: [number, number][] = [[0, 26], [2, 22], [3.2, 19], [4.4, 15], [5.5, 9], [6.5, 5.5], [8, 2.8], [10, 1.6]]
  if (zoom <= pares[0][0]) return pares[0][1]
  for (let i = 1; i < pares.length; i++) if (zoom <= pares[i][0]) {
    const [z0, e0] = pares[i - 1], [z1, e1] = pares[i]
    return e0 + (e1 - e0) * (zoom - z0) / (z1 - z0)
  }
  return pares[pares.length - 1][1]
}

/** Meridianos y paralelos cada 30°, ecuador, trópicos y círculos polares, densificados cada 2° (curvan bien en el globo). */
export function reticula(): GeoJSON.FeatureCollection<GeoJSON.LineString, { tipo: string }> {
  const features: GeoJSON.Feature<GeoJSON.LineString, { tipo: string }>[] = []
  const linea = (coords: number[][], tipo: string) => features.push({ type: 'Feature', properties: { tipo }, geometry: { type: 'LineString', coordinates: coords } })
  for (let lon = -180; lon < 180; lon += 30) { const c: number[][] = []; for (let lat = -80; lat <= 80; lat += 2) c.push([lon, lat]); linea(c, 'meridiano') }
  const paralelos: [number, string][] = [[0, 'ecuador'], [30, 'paralelo'], [-30, 'paralelo'], [60, 'paralelo'], [-60, 'paralelo'], [23.44, 'tropico'], [-23.44, 'tropico'], [66.56, 'polar'], [-66.56, 'polar']]
  for (const [lat, tipo] of paralelos) { const c: number[][] = []; for (let lon = -180; lon <= 180; lon += 2) c.push([lon, lat]); linea(c, tipo) }
  return { type: 'FeatureCollection', features }
}

/** Posición (0..1) de una elevación en la leyenda: el mar a la izquierda (0–45 %), la tierra a la derecha; raíz cuadrada para
 *  que la plataforma continental y las tierras bajas, donde vive casi todo, tengan espacio. */
export function posLeyenda(m: number): number {
  return m < 0 ? 0.45 * (1 - Math.sqrt(Math.min(1, -m / 8000))) : 0.45 + 0.55 * Math.sqrt(Math.min(1, m / 7500))
}
/** El degradado CSS de la leyenda, con los mismos colores del relieve. */
export function degradadoLeyenda(): string {
  return `linear-gradient(90deg, ${RAMPA_RELIEVE.filter(([m]) => m >= -8000).map(([m, c]) => `${c} ${(posLeyenda(m) * 100).toFixed(1)}%`).join(', ')})`
}
