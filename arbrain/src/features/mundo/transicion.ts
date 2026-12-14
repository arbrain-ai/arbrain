/**
 * La transición 2D ↔ 3D (2 dic 2026). MapLibre 5 sabe interpolar el globo con el plano Mercator vértice por vértice
 * (`u_projection_transition`: cada punto de la superficie viaja de su lugar en la esfera a su lugar en el mapa), pero solo
 * lo expone atado al zoom (globo hasta z 11, plano desde z 12) y `setProjection` recrea la proyección completa. Aquí se
 * desata: la proyección de globo del estilo lee su «globalidad» de una variable nuestra, que se anima en el tiempo. Así el
 * globo se desenrolla en el mapa (y el mapa se enrolla en el globo) a cualquier zoom, sin recargar teselas.
 *
 * Depende de un detalle interno de maplibre-gl 5.24 (`style.projection.transitionState`), fijado en package.json. Si una
 * versión futura lo cambia, `instalarGlobalidad` devuelve false y el globo cae al cambio instantáneo de `setProjection`.
 */
import type { Map as MapaML } from 'maplibre-gl'

export interface Globalidad { g: number }

type Malla = (contexto: unknown, tesela: unknown, conBorde: boolean, conPolos: boolean, uso: unknown) => unknown
interface ProyeccionInterna { transitionState: number; __mundo?: Globalidad; getMeshFromTileID?: Malla }

/**
 * Ata la proyección de globo del estilo a `estado.g` (1 = globo, 0 = plano). Repetirla tras recrear la proyección.
 * A media transición los casquetes polares (más allá de ±85°, que el plano Mercator no tiene) se estiran en columnas de
 * pantalla a pantalla: mientras dura, las mallas se piden sin polos. En globo quieto y en plano, como siempre.
 */
export function instalarGlobalidad(mapa: MapaML, estado: Globalidad): boolean {
  const proj = (mapa as unknown as { style?: { projection?: ProyeccionInterna } }).style?.projection
  if (!proj || typeof proj.transitionState !== 'number') return false
  if (proj.__mundo === estado) return true
  try {
    Object.defineProperty(proj, 'transitionState', { configurable: true, get: () => estado.g })
    const malla = proj.getMeshFromTileID
    if (typeof malla === 'function') proj.getMeshFromTileID = (c, t, b, polos, u) => malla.call(proj, c, t, b, polos && (estado.g >= 0.999 || estado.g <= 0.001), u)
    proj.__mundo = estado
    return true
  } catch { return false }
}

type FrustumInterno = { constructor: { fromInvProjectionMatrix?: (inv: Float64Array, mundo?: number, zoom?: number, horizonte?: unknown, invertido?: boolean) => unknown } }
interface TransformInterno {
  getCameraFrustum(): FrustumInterno
  getClippingPlane(): unknown
  _verticalPerspectiveTransform?: { _globeViewProjMatrixNoCorrectionInverted?: ArrayLike<number> }
  __mundoCobertura?: Globalidad
}

/**
 * A media transición la superficie que se desenrolla deja ver lo que en el globo queda detrás del horizonte (el Pacífico
 * cuando se mira el Atlántico). MapLibre pide teselas solo hasta el horizonte (el plano de recorte y el fondo del frustum
 * lo cortan ahí), así que esas orillas salían vacías o con teselas viejas. Mientras dura la transición se le quita el
 * horizonte a la cobertura: carga también la cara de atrás (de lejos, a zoom bajo: pocas teselas). Solo toca la cobertura
 * de teselas; el dibujo sigue recortando la cara oculta como siempre. Repetirla tras recrear el transform.
 */
export function instalarCobertura(mapa: MapaML, estado: Globalidad): boolean {
  const tr = (mapa as unknown as { transform?: TransformInterno }).transform
  if (!tr || typeof tr.getCameraFrustum !== 'function' || typeof tr.getClippingPlane !== 'function') return false
  if (tr.__mundoCobertura === estado) return true
  const frustum = tr.getCameraFrustum.bind(tr), plano = tr.getClippingPlane.bind(tr)
  const transitando = () => estado.g > 0.001 && estado.g < 0.999
  let cache: { llave: unknown; f: unknown } | null = null
  const sinHorizonte = (): unknown => {
    const inv = tr._verticalPerspectiveTransform?._globeViewProjMatrixNoCorrectionInverted
    const F = frustum()?.constructor
    if (!inv || typeof F?.fromInvProjectionMatrix !== 'function') return null
    if (cache?.llave === inv) return cache.f
    // La misma matriz con la que MapLibre arma su frustum del globo (invertida y con z volteada), sin el plano del horizonte.
    const m = Float64Array.from(inv as ArrayLike<number>)
    for (const i of [8, 9, 10, 11]) m[i] = -m[i]
    try { cache = { llave: inv, f: F.fromInvProjectionMatrix(m, 1, 0, undefined, true) } } catch { cache = { llave: inv, f: null } }
    return cache.f
  }
  try {
    tr.getClippingPlane = () => transitando() ? null : plano()
    tr.getCameraFrustum = () => (transitando() ? sinHorizonte() as FrustumInterno | null : null) ?? frustum()
    tr.__mundoCobertura = estado
    return true
  } catch { return false }
}

/** Pide a MapLibre que recalcule qué teselas necesita en el siguiente cuadro (la cámara puede no moverse en una transición). */
export function pedirTeselas(mapa: MapaML) {
  const m = mapa as unknown as { _update?: (estilo?: boolean) => unknown }
  if (typeof m._update === 'function') m._update(false)
  else mapa.triggerRepaint()
}

/** Curva de la transición: arranca y llega suave (el ojo sigue la superficie, no la velocidad). */
export const suave = (t: number) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2

/** Anima la globalidad hasta `hacia` en `ms`. `alCuadro` corre en cada paso (repintar). Devuelve una promesa y un freno. */
export function animarGlobalidad(estado: Globalidad, hacia: 0 | 1, ms: number, alCuadro: () => void): { listo: Promise<void>; parar: () => void } {
  const desde = estado.g
  let parado = false, id = 0
  const listo = new Promise<void>(resolve => {
    if (desde === hacia || ms <= 0) { estado.g = hacia; alCuadro(); resolve(); return }
    const t0 = performance.now()
    const paso = (t: number) => {
      if (parado) { resolve(); return }
      const k = Math.min(1, (t - t0) / ms)
      estado.g = desde + (hacia - desde) * suave(k)
      alCuadro()
      if (k < 1) id = requestAnimationFrame(paso)
      else { estado.g = hacia; alCuadro(); resolve() }
    }
    id = requestAnimationFrame(paso)
  })
  return { listo, parar: () => { parado = true; cancelAnimationFrame(id) } }
}

/** Apertura vertical de la cámara de MapLibre (grados; su valor por omisión). */
export const FOV_MAPLIBRE = 36.8699

/**
 * El zoom al que el disco del globo (lo que se ve, con su perspectiva) manda en el espacio libre entre la cabecera y la
 * línea del tiempo. En un lienzo ancho ocupa ~88 % del alto libre; en un panel alto y angosto (el de 520 px) toca los dos
 * bordes: el planeta llena el ancho y su atmósfera se sale del cuadro, en vez de quedarse chico con aire arriba y abajo.
 * `altoLienzo` (la cámara está a 1.5 altos de lienzo del centro) y `lat` (MapLibre agranda el globo hacia los polos para que
 * el zoom signifique lo mismo) afinan el tamaño real del disco; sin ellos, se estiman.
 */
export function zoomGloboEntero(ancho: number, alto: number, altoLienzo = alto, lat = 0): number {
  const angosto = alto > ancho * 1.15
  const r = Math.min(ancho * (angosto ? RADIO_ANGOSTO : 0.45), alto * 0.44)
  // Del radio del disco en pantalla (r) al radio del globo (R): r = D·R / √(D² + 2·D·R), con D la distancia de la cámara.
  const D = altoLienzo / 2 / Math.tan(FOV_MAPLIBRE / 2 * Math.PI / 180)
  const R = (r * r + r * Math.sqrt(r * r + D * D)) / D
  return Math.log2((R * 2 * Math.PI * Math.max(0.05, Math.cos(lat * Math.PI / 180))) / 512)
}
/** Radio del disco / ancho del panel angosto (0.5 = el planeta toca los dos bordes). */
export const RADIO_ANGOSTO = 0.5

/** El zoom al que el mapa plano del mundo entero llena el ancho. */
export const zoomPlanoEntero = (ancho: number) => Math.log2(Math.max(64, ancho) / 512)

/**
 * Radio en pantalla del disco del globo (px CSS) visto de frente: la cámara de MapLibre está a `distanciaCamara` px del
 * punto central y el globo mide `mundo / 2π / cos(lat)` (se agranda hacia los polos para que el zoom signifique lo mismo).
 */
export function radioDisco(mundo: number, latCentro: number, distanciaCamara: number): number {
  const R = mundo / (2 * Math.PI) / Math.max(0.05, Math.cos(latCentro * Math.PI / 180))
  const d = distanciaCamara + R
  return distanciaCamara * R / Math.sqrt(Math.max(1, d * d - R * R))
}

/** y de Mercator (px de mundo) de una latitud. */
const yMercator = (lat: number, mundo: number) => {
  const f = Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI / 180
  return (1 - Math.log(Math.tan(Math.PI / 4 + f / 2)) / Math.PI) / 2 * mundo
}

/**
 * Durante la transición, dónde termina arriba y abajo la superficie que se desenrolla (px CSS). Más allá, MapLibre estira
 * los casquetes polares en columnas: el lienzo de encima tapa esa franja. Mezcla lineal como el sombreador: plano·(1−g) + globo·g.
 */
export function bordesTransicion(g: number, o: { alto: number; mundo: number; latCentro: number; radio: number; cy?: number }): { arriba: number; abajo: number } {
  const cy = o.cy ?? o.alto / 2, yc = yMercator(o.latCentro, o.mundo)
  const planoArriba = cy + (yMercator(85.0511, o.mundo) - yc), planoAbajo = cy + (yMercator(-85.0511, o.mundo) - yc)
  const lado = (lat: number) => { const d = Math.abs(lat - o.latCentro); return d >= 90 ? o.radio : o.radio * Math.sin(d * Math.PI / 180) }
  const globoArriba = cy - lado(90), globoAbajo = cy + lado(-90)
  return { arriba: planoArriba * (1 - g) + globoArriba * g, abajo: planoAbajo * (1 - g) + globoAbajo * g }
}

/**
 * En plano, MapLibre ajusta su vista Mercator para que el mapa cubra el lienzo (sube el zoom o recorre el centro) pero el globo
 * guarda la cámara sin ajustar: el estado que lee Levy decía «18° N» mientras se veía el ecuador al centro. Esto alinea la
 * cámara con lo que de verdad se ve. Sin el detalle interno, no hace nada.
 */
export function ajustarPlano(mapa: MapaML): boolean {
  const mt = (mapa as unknown as { transform?: { _mercatorTransform?: { center?: { lng: number; lat: number }; zoom?: number } } }).transform?._mercatorTransform
  if (!mt?.center || typeof mt.zoom !== 'number') return false
  const c = mapa.getCenter(), z = mapa.getZoom()
  if (Math.abs(mt.zoom - z) < 1e-3 && Math.abs(mt.center.lat - c.lat) < 1e-3 && Math.abs(mt.center.lng - c.lng) < 1e-3) return false
  mapa.jumpTo({ center: [mt.center.lng, mt.center.lat], zoom: mt.zoom })
  return true
}

/**
 * El planisferio entero (ronda 3). Mercator no tiene área igual y MapLibre no trae otra proyección plana; lo que sí se
 * puede elegir es el encuadre: el mundo HABITADO (de la Patagonia, 57° S, al norte de Groenlandia y Siberia, 78° N) entero
 * a lo ancho, con la costura en el estrecho de Bering (centro 11° E, como los planisferios de escuela), y lo que sobra
 * arriba y abajo en penumbra. Antes el plano llenaba el alto del lienzo: en el panel de 520 px eso dejaba Asia y Oceanía
 * fuera de cuadro y a la Antártida comiéndose una quinta parte.
 */
export const PLANO_HABITADO = { lon: 11, sur: -57, norte: 78 } as const
/** y de Mercator en radianes (sin escala). */
const yRad = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))
/**
 * Zoom y latitud del centro para ver el mundo habitado entero en un espacio libre de `ancho`×`altoLibre` px CSS (el centro
 * cae en el centro del espacio libre: el mapa lleva padding arriba y abajo).
 */
export function encuadrePlano(ancho: number, altoLibre: number): { zoom: number; lon: number; lat: number } {
  const { sur, norte, lon } = PLANO_HABITADO
  const banda = (yRad(norte) - yRad(sur)) / (2 * Math.PI)          // fracción del alto del mundo que ocupa la banda
  const mundo = Math.min(Math.max(64, ancho) * 0.985, Math.max(80, altoLibre) * 0.96 / banda)
  const yMedio = (yRad(norte) + yRad(sur)) / 2
  return { zoom: Math.log2(mundo / 512), lon, lat: (Math.atan(Math.sinh(yMedio)) * 180) / Math.PI }
}
