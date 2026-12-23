'use client'
/**
 * El planeta (2 dic 2026, obra docs/builds/2026-12-02-modelo-del-mundo). Un solo componente para la sección /mundo, la
 * pestaña `mundo` del panel y la tarjeta en el hilo: globo 3D con relieve real de tierra y fondo marino, costas, ríos,
 * lagos, fronteras y ciudades; modo 2D con transición continua (el globo se desenrolla en el mapa); control de año con las
 * fronteras de esa época; la fuente siempre visible. Se registra en control.ts para que Levy lo mueva desde el chat.
 *
 * Capas, de abajo arriba: el halo (lienzo detrás, violeta con el filo dorado del lado de la luz), el mapa (MapLibre GL 5,
 * WebGL), y el lienzo de encima (el volumen del globo en claroscuro y los nombres). MapLibre se carga solo al montar (import
 * dinámico) y su contexto WebGL se libera al desmontar.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { pantallaCompletaDisponible, verEnPantallaCompleta } from '@/features/cabina/panel/PantallaCompleta'
import { Layers, Maximize2, Mountain, Waves, Landmark, MapPin, Type, Droplets, Route, Play, Pause, X } from 'lucide-react'
import type { Map as MapaML, MapGeoJSONFeature, GeoJSONSource } from 'maplibre-gl'
import {
  CAPAS, NOMBRE_CAPA, registrarMapa, marcarActivo, recordarCamara, camaraRecordada, aplicarOrden, estadoMapa, describirEstado, vueloDe, volarYEsperar,
  aplicarOrdenJuego, estadoPartida, listarPartidas, PIELES, NOMBRE_PIEL, pielRecordada, recordarPiel,
  type CapaMundo, type Piel, type EstadoMapa, type MapaMontado, type Camara, type JuegoMontado,
} from './control'
import { usePartida } from './ModoPartida'
import { zoomPara } from './lugares'
import { leerManifiesto, leerGeo, leerJson, absoluta, urlHistoria, urlTramo, faltantes, atribuciones, type Manifiesto } from './datos'
import { tramas } from './tramas'
import {
  escalaTiempo, marcasDe, ERAS, eraDe, textoAnio, textoTramo, tramoLargoDe, rangoTotal, esLargo, siguienteCambio, anteriorCambio, imanar, relatoLargo,
  regimenDe, COSTURA, WESTFALIA, type IndiceLargo, type Rangos, type TramoLargo,
} from './tiempo'
import { paisesDe, ciudadesDe, fisicosDe, lugaresDe, clavePais, nombreEs, nombreCorto, type Pais, type Ciudad, type Fisico } from './lugares'
import { ORDEN, CAPAS_DE, capaDe, fuentesDe, fuenteDeCapa, estiloBase, escalones, luces, exageracion, reticula, degradadoLeyenda, posLeyenda, AQUI, type IdCapa } from './estilo'
import { TINTAS, seVeEn, cieloDe, llavesDePintura, colorearPaises, expresionAcuarela } from './pieles'
import { cargarHachura, fijarDemHachuras } from './hachuras'
import { EXPR_CLAVE } from './lugares'
import { candidatosPaises, candidatosCiudades, candidatosFisicos, candidatoAqui, colocar, pintar, fijarFamiliaSans, fijarPielEtiquetas, ordenarCandidatos, sinRepetidos, medirTexto, olvidarMedidas, type Candidato, type Caja, type Colocada, type Proyector } from './etiquetas'
import { instalarGlobalidad, instalarCobertura, pedirTeselas, ajustarPlano, animarGlobalidad, zoomGloboEntero, encuadrePlano, radioDisco, bordesTransicion, type Globalidad } from './transicion'
import { instalarTexturasQuietas } from './texturas'
import { instalarMarPlano } from './terreno'
import { relatoDe, distintoDeHoy, type IndiceHistoria } from './relato'
import { tr, trNodos, trMarca } from '@/shared/i18n'
import s from './mundo.module.css'

// En desarrollo, el control queda a mano en la consola y para las capturas (window.__mundo.aplicarOrden({ que: 'leer' })).
const DEV = process.env.NODE_ENV !== 'production'
/** Solo en desarrollo: cuánto cuesta el lienzo de encima por cuadro (para medir, no para decidir nada). */
const perf = { cuadros: 0, ms: 0, fondo: 0, nombres: 0 }
if (typeof window !== 'undefined' && DEV) (window as unknown as { __mundo?: unknown }).__mundo = { aplicarOrden, estadoMapa, describirEstado, perf, aplicarOrdenJuego, estadoPartida, listarPartidas }

export interface InicioMundo { lon?: number; lat?: number; zoom?: number; modo?: '2d' | '3d'; anio?: number | null }

const CAPAS_INICIO: Record<CapaMundo, boolean> = { relieve: true, rios: true, lagos: true, fronteras: true, ciudades: true, fisico: true, etiquetas: true }
const ICONO_CAPA: Record<CapaMundo, typeof Layers> = { relieve: Mountain, rios: Route, lagos: Droplets, fronteras: Landmark, ciudades: MapPin, fisico: Waves, etiquetas: Type }
const POLL_MS = 15_000
/** El Atlántico de frente: las Américas, África y Europa, y la dorsal mesoatlántica entre ellas. */
const CENTRO_INICIAL = { lon: -32, lat: 18 }

type Info = { x: number; y: number; nombre: string; otro: string | null; detalle: string | null; nota?: string | null }
/** La ficha de una entidad de la historia larga (al tocarla): lo que dice la fuente y de dónde sale. */
type Ficha = { props: Record<string, unknown> }
/** Lo que MapLibre devuelve de las propiedades anidadas (listas, objetos) llega como texto JSON: se lee de vuelta. */
const leerLista = (v: unknown): unknown[] => { if (Array.isArray(v)) return v; if (typeof v === 'string' && v.startsWith('[')) { try { const j = JSON.parse(v); return Array.isArray(j) ? j : [] } catch { return [] } } return [] }
const NOMBRE_FORMA: Record<string, string> = { estado: trMarca('Estado'), confederacion: trMarca('Confederación'), tributario: trMarca('Provincia tributaria'), zona_influencia: trMarca('Zona de influencia'), cultura: trMarca('Cultura (sin Estado)') }
const NOMBRE_CONFIANZA: Record<string, string> = { firme: trMarca('firme'), aproximada: trMarca('aproximada'), especulativa: trMarca('especulativa') }
const compactoDe = (donde: 'seccion' | 'panel') => donde === 'panel'
/** El protocolo del grabado a trazos se registra una sola vez por página (MapLibre lo guarda global). */
let protocoloHachura = false
/** Lo que dice cada piel en el selector (su carácter en una línea). */
const DICHO_PIEL: Record<Piel, string> = {
  noche: 'El relieve en la noche, con oro en lo que importa',
  satelite: 'La Tierra como foto de día (NASA)',
  papel: 'Atlas grabado: crema, tinta y relieve a trazos',
}
/** La leyenda del punto de Daniel (fuera de `dibujar`, donde `tr` es el transform del mapa). */
const textoAqui = () => tr('tú estás aquí')

export function Globo({ donde, inicio, alto }: { donde: 'seccion' | 'panel'; inicio?: InicioMundo; alto?: number }) {
  const router = useRouter()
  const caja = useRef<HTMLDivElement>(null)
  const lienzoMapa = useRef<HTMLDivElement>(null)
  const halo = useRef<HTMLCanvasElement>(null)
  const volumen = useRef<HTMLCanvasElement>(null)
  const encima = useRef<HTMLCanvasElement>(null)
  const mapa = useRef<MapaML | null>(null)
  const globalidad = useRef<Globalidad>({ g: 1 })

  const [manifiesto, setManifiesto] = useState<Manifiesto | null>(null)
  const [leido, setLeido] = useState(false)
  const [errorDatos, setErrorDatos] = useState<string | null>(null)
  const [errorMapa, setErrorMapa] = useState<string | null>(null)
  const [listo, setListo] = useState(false)
  const recordada = useMemo(() => camaraRecordada(), [])
  const [modo, setModo] = useState<'2d' | '3d'>(inicio?.modo ?? recordada?.modo ?? '3d')
  const [anio, setAnio] = useState<number | null>(inicio?.anio !== undefined ? inicio.anio : recordada?.anio ?? null)
  const [capas, setCapas] = useState<Record<CapaMundo, boolean>>(CAPAS_INICIO)
  // La piel (pieles.ts): se recuerda en este equipo; cambiarla no toca cámara, año, luz ni capas.
  const [piel, setPiel] = useState<Piel>(() => pielRecordada())
  const [verPieles, setVerPieles] = useState(false)
  const [iluminados, setIluminados] = useState<string[]>([])
  const [nota, setNota] = useState<string | null>(null)
  const [info, setInfo] = useState<Info | null>(null)
  const [verCapas, setVerCapas] = useState(false)
  const [verFuentes, setVerFuentes] = useState(false)
  const [transitando, setTransitando] = useState(false)
  const [inclinado, setInclinado] = useState(false)
  // El relato del tiempo (relato.ts): el índice de la historia, lo distinto del año a la vista y si el play corre.
  const [indice, setIndice] = useState<IndiceHistoria | null>(null)
  // La historia larga (17 dic 2026): el índice de tramos de Cliopatria (1000 a. C. a 1885) y la ficha de lo que se tocó.
  const [indiceLargo, setIndiceLargo] = useState<IndiceLargo | null>(null)
  const [ficha, setFicha] = useState<Ficha | null>(null)
  const [distintosAnio, setDistintosAnio] = useState<{ anio: number; paises: Pais[] } | null>(null)
  const [anioCargado, setAnioCargado] = useState<number | null>(null)
  const [tocando, setTocando] = useState(false)
  const indiceRef = useRef<IndiceHistoria | null>(null)
  indiceRef.current = indice
  // Los países a la vista, del centro hacia afuera: el relato habla de lo que se ve (se mide al quedar quieta la cámara).
  const [aLaVista, setALaVista] = useState<Pais[]>([])
  // La nota de la época (guerra, corrección de frontera) del país con nota cuyo nombre queda más cerca del centro de la vista
  // (por su punto de nombre, no por la rejilla: Corea es chica y la rejilla no siempre la toca).
  const [notaCerca, setNotaCerca] = useState<string | null>(null)
  const medirVista = useRef<() => void>(() => {})

  // Lo que el lienzo de encima y el control leen sin re-render (refs vivas).
  const vivo = useRef({
    paisesHoy: [] as Pais[], paisesAnio: [] as Pais[], ciudades: [] as Ciudad[], fisicos: [] as Fisico[],
    iluminados: new Set<string>(), capas: CAPAS_INICIO, anio: null as number | null, modo: modo as '2d' | '3d',
    puestas: [] as Colocada[], anioCargado: null as number | null, manifiesto: null as Manifiesto | null,
    /** Sube con cada cambio de datos, luz o capas: los candidatos a nombre se rehacen solo entonces, no en cada cuadro. */
    version: 0, candidatos: { version: -1, lista: [] as Candidato[] },
    /** Zonas de la interfaz donde no se rotula (px CSS del lienzo). */
    vetadas: [] as Caja[],
    /** El espacio libre entre la cabecera y la línea del tiempo: ahí manda el planeta. */
    encuadre: { arriba: 0, abajo: 0 },
    /** El halo y el volumen solo se repintan si cambia su geometría (girar el globo no los cambia). */
    llaveFondo: '',
    /** Años históricos: las claves de lo que no es como hoy (se lleva el oro). */
    distintos: new Set<string>(),
    /** Etapa 2: con una partida puesta, el clic no cambia la luz (la luz es del jugador que mueve). */
    enPartida: false,
    /** Etapa 2: en el paso del dado el jugador va en oro tenue (el protagonista es el dado). */
    luzSuave: false,
    /** La piel a la vista (pieles.ts). */
    piel: 'noche' as Piel,
    /** Historia larga: los rangos de las dos fuentes y el tramo cargado (null en CShapes y en hoy). */
    rangos: { largo: null, corto: null } as Rangos,
    tramo: null as TramoLargo | null,
    /** La URL ya puesta en la fuente `historia` (dos años del mismo tramo no la recargan). */
    urlCargada: null as string | null,
  })
  // Mientras llega el año siguiente se queda el último año cargado (no los países de hoy): en el play no parpadean los nombres.
  const paisesActuales = () => vivo.current.anio != null && vivo.current.anioCargado != null ? vivo.current.paisesAnio : vivo.current.paisesHoy

  // ── El manifiesto: se relee mientras falten capas (los datos llegan por partes) ──
  useEffect(() => {
    let vivoEfecto = true, t: ReturnType<typeof setTimeout> | null = null
    const ctrl = new AbortController()
    const leer = async () => {
      const { manifiesto: m, error } = await leerManifiesto(ctrl.signal)
      if (!vivoEfecto) return
      setLeido(true); setErrorDatos(error)
      if (m) setManifiesto(prev => prev && JSON.stringify(prev) === JSON.stringify(m) ? prev : m)
      if (!m || faltantes(m).length) t = setTimeout(leer, POLL_MS)
    }
    void leer()
    return () => { vivoEfecto = false; ctrl.abort(); if (t) clearTimeout(t) }
  }, [])
  useEffect(() => { vivo.current.manifiesto = manifiesto }, [manifiesto])
  // El índice de la historia (conteos y cambios por año, y el resumen contra hoy cuando el nodo de datos lo publique).
  const urlIndice = manifiesto?.historia?.indice
  useEffect(() => {
    if (!urlIndice) return
    let vigente = true
    void leerJson<IndiceHistoria>(absoluta(urlIndice)).then(i => { if (vigente && i && typeof i === 'object' && i.anios) setIndice(i) })
    return () => { vigente = false }
  }, [urlIndice])
  const urlIndiceLargo = manifiesto?.historia_larga?.indice
  useEffect(() => {
    if (!urlIndiceLargo) return
    let vigente = true
    void leerJson<IndiceLargo>(absoluta(urlIndiceLargo)).then(i => { if (vigente && i && Array.isArray(i.tramos) && i.tramos.length) setIndiceLargo(i) })
    return () => { vigente = false }
  }, [urlIndiceLargo])
  const rangos: Rangos = useMemo(() => ({ largo: indiceLargo, corto: manifiesto?.historia?.rango ?? null }), [indiceLargo, manifiesto?.historia?.rango])
  vivo.current.rangos = rangos
  // «Expandir» y volver abren donde estabas: también el año y el modo, aunque la cámara no se haya movido.
  useEffect(() => {
    const m = mapa.current
    if (!m || !listo) return
    const c = m.getCenter()
    recordarCamara({ lon: c.lng, lat: c.lat, zoom: m.getZoom(), modo, anio, inclinacion: m.getPitch(), rumbo: m.getBearing() })
  }, [anio, modo, listo])

  // ── Los lienzos: el halo detrás del mapa, el volumen encima y los nombres hasta arriba ──
  const dibujar = useCallback(() => {
    const m = mapa.current, c = encima.current, h = halo.current, v = volumen.current, el = lienzoMapa.current
    if (!m || !c || !h || !v || !el) return
    const t0 = DEV ? performance.now() : 0
    const ancho = el.clientWidth, altoPx = el.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1)
    for (const cv of [c, h, v]) if (cv.width !== Math.round(ancho * dpr) || cv.height !== Math.round(altoPx * dpr)) { cv.width = Math.round(ancho * dpr); cv.height = Math.round(altoPx * dpr); vivo.current.llaveFondo = '' }
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, c.width, c.height)
    const g = globalidad.current.g, pitch = m.getPitch(), zoom = m.getZoom(), centro = m.getCenter()
    const tr = m.transform as unknown as { worldSize: number; cameraToCenterDistance: number; isLocationOccluded?: (ll: { lng: number; lat: number }) => boolean }
    // El centro del globo en pantalla: el centro del espacio libre (el mapa lleva padding arriba y abajo), no el del lienzo.
    const pc = m.project(centro), cx = Number.isFinite(pc.x) ? pc.x : ancho / 2, cy = Number.isFinite(pc.y) ? pc.y : altoPx / 2
    const r = radioDisco(tr.worldSize, centro.lat, tr.cameraToCenterDistance)
    // Al aplanar, el disco se va antes que la esfera (g³): a media transición la superficie ya no es un círculo. Al inclinar, también.
    const disco = g * g * g * Math.max(0, 1 - Math.max(0, pitch - 8) / 22)
    const transitando = g > 0.002 && g < 0.998
    // En plano, la penumbra de los polos depende de dónde caen los paralelos en pantalla.
    const yLat = (lat: number) => m.project([centro.lng, lat]).y
    // Ojo: con cualquier g > 0 MapLibre proyecta los puntos como globo (aunque la superficie ya casi sea plano); lo que depende de
    // dónde caen los paralelos en el plano solo vale con g = 0 exacto.
    // El foco de la luz (Luminorphism): lo iluminado por Levy o por Daniel; si nada, lo que se mira (el centro del planeta).
    const st = vivo.current
    const foco = focoDeLuz(m, st.iluminados, paisesActuales(), { cx, cy, r: disco > 0.01 ? r : Math.min(ancho, altoPx) * 0.42 })
    const llaveFoco = foco ? `${Math.round(foco.x / 4)}|${Math.round(foco.y / 4)}|${Math.round(foco.r / 4)}|${st.iluminados.size}` : '-'
    const llave = disco > 0.01 || transitando ? `g${g.toFixed(4)}|${cx.toFixed(1)}|${cy.toFixed(1)}|${r.toFixed(1)}|${disco.toFixed(3)}|${ancho}x${altoPx}@${dpr}|${llaveFoco}`
      : g === 0 ? `p|${Math.round(yLat(70))}|${Math.round(yLat(82))}|${Math.round(yLat(-55))}|${Math.round(yLat(-64))}|${Math.round(yLat(85.05))}|${Math.round(yLat(-85.05))}|${ancho}x${altoPx}@${dpr}|${llaveFoco}` : 'nada'
    if (llave + st.piel !== vivo.current.llaveFondo) {
      vivo.current.llaveFondo = llave + st.piel
      pintarFondo(h, v, { ancho, alto: altoPx, dpr, g, disco, cx, cy, r, transitando, yLat, mundo: tr.worldSize, latCentro: centro.lat, foco, hayLuz: st.iluminados.size > 0, piel: pielBase(m, st.piel) })
      if (DEV) perf.fondo++
    }
    // Nombres.
    if (!st.capas.etiquetas) { st.puestas = []; return }
    const lat0 = centro.lat * Math.PI / 180, lon0 = centro.lng * Math.PI / 180
    const proyector: Proyector = {
      ancho, alto: altoPx, zoom,
      // De frente, ningún nombre cuelga fuera del planeta (en el panel se leían como letreros sueltos en el vacío).
      disco: g >= 0.999 && pitch < 8 ? { cx, cy, r } : null,
      proyectar(lon, lat) {
        if (g > 0.001 && tr.isLocationOccluded?.({ lng: lon, lat } as never)) return null
        // En el plano, los casquetes van en penumbra: sin nombres ahí (la Antártida no se rotula en el planisferio).
        if (g === 0 && (lat < -62 || lat > 80)) return null
        const p = m.project([lon, lat])
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null
        const la = lat * Math.PI / 180, dl = lon * Math.PI / 180 - lon0
        const cosAng = Math.sin(lat0) * Math.sin(la) + Math.cos(lat0) * Math.cos(la) * Math.cos(dl)
        const borde = g * Math.acos(Math.max(-1, Math.min(1, cosAng))) / (Math.PI / 2)
        return { x: p.x, y: p.y, borde }
      },
    }
    // Los candidatos se rehacen (y se ordenan) solo cuando cambian los datos, la luz o las capas; no en cada cuadro.
    const hist = st.anio != null && st.anioCargado != null
    if (st.candidatos.version !== st.version) st.candidatos = { version: st.version, lista: ordenarCandidatos(sinRepetidos([
      ...candidatosPaises(paisesActuales(), st.iluminados, hist ? st.distintos : undefined),
      // Las ciudades son de hoy (Natural Earth): en la historia larga no se rotulan (Londres o Nairobi en 334 a. C. serían anacronismo).
      ...(st.capas.ciudades && !(hist && st.tramo) ? candidatosCiudades(st.ciudades) : []),
      ...(st.capas.fisico ? candidatosFisicos(st.fisicos) : []),
      candidatoAqui(AQUI, textoAqui()),
    ])) }
    // A media transición MapLibre proyecta los puntos como globo aunque la superficie ya vaya en camino al plano: los nombres
    // se apagan mientras la superficie viaja y vuelven al llegar (y no se colocan: nadie los vería).
    const viaje = g === 0 || g >= 0.999 ? 1 : g > 0.6 ? ((g - 0.6) / 0.4) ** 2 : 0
    if (viaje <= 0.02) { st.puestas = []; return }
    // La letra va al tamaño del mapa: en el panel angosto y en el planisferio entero, más chica; y el planisferio entero
    // adelanta el zoom de los nombres (es un mapa más chico, con los mismos países que rotular).
    const plano = g === 0
    const escala = (donde === 'panel' ? 0.9 : 1) * (plano && zoom < 1.6 ? 0.9 : 1)
    const adelanto = plano ? Math.max(0, Math.min(1.25, 1.9 - zoom)) : 0
    st.puestas = colocar(st.candidatos.lista, proyector, {
      hayLuz: st.iluminados.size > 0, hayFoco: hist && st.distintos.size > 0, medir: medirTexto, tope: donde === 'panel' ? 90 : 220,
      vetadas: st.vetadas, ordenados: true, escala, adelanto,
    })
    pintar(ctx, viaje >= 1 ? st.puestas : st.puestas.map(o => ({ ...o, alfa: o.alfa * viaje })), dpr)
    if (DEV) { perf.cuadros++; perf.ms += performance.now() - t0; perf.nombres += st.puestas.length }
  }, [donde]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── El encuadre: el planeta manda en el espacio libre entre la cabecera y la línea del tiempo ──
  /** Cuánto ocupan arriba la cabecera (hasta el titular) y abajo la línea del tiempo, en px CSS del lienzo. */
  const medirEncuadre = useCallback(() => {
    const c = caja.current, el = lienzoMapa.current
    if (!c || !el) return { arriba: 0, abajo: 0 }
    const r = el.getBoundingClientRect()
    const t = c.querySelector('[data-encuadre-arriba]')?.getBoundingClientRect()
    const b = c.querySelector('[data-encuadre-abajo]')?.getBoundingClientRect()
    // El planeta puede asomar detrás del titular (su atmósfera pasa bajo la letra); solo su disco queda debajo de él.
    const arriba = t && t.height ? Math.max(0, Math.round(t.bottom - r.top - 12)) : 0
    const abajo = b && b.height ? Math.max(0, Math.round(r.bottom - b.top + 6)) : 0
    // Nunca más de la mitad del lienzo entre los dos (un lienzo muy bajo conserva su globo).
    const tope = r.height * 0.45
    return { arriba: Math.min(arriba, tope / 2), abajo: Math.min(abajo, tope / 2 + 40) }
  }, [])
  /** El espacio libre y su centro vertical (px CSS). */
  const libre = () => {
    const el = lienzoMapa.current, { arriba, abajo } = vivo.current.encuadre
    const ancho = el?.clientWidth || 520, alto = el?.clientHeight || 520
    return { ancho, alto, anchoLibre: ancho, altoLibre: Math.max(120, alto - arriba - abajo), cy: arriba + Math.max(120, alto - arriba - abajo) / 2 }
  }
  /** Zoom del mundo entero: el globo según el espacio libre; el plano, el mundo habitado entero a lo ancho (encuadrePlano). */
  const zoomEntero = (modo: '2d' | '3d') => {
    const l = libre()
    return modo === '3d' ? zoomGloboEntero(l.anchoLibre, l.altoLibre, l.alto, mapa.current?.getCenter().lat ?? CENTRO_INICIAL.lat) : encuadrePlano(l.anchoLibre, l.altoLibre).zoom
  }
  const aplicarEncuadre = useCallback(() => {
    const m = mapa.current
    const e = medirEncuadre()
    const antes = vivo.current.encuadre
    if (Math.abs(e.arriba - antes.arriba) < 2 && Math.abs(e.abajo - antes.abajo) < 2 && m && m.getPadding().top === antes.arriba) return
    vivo.current.encuadre = e
    if (m) { m.setPadding({ top: e.arriba, bottom: e.abajo, left: 0, right: 0 }); vivo.current.llaveFondo = ''; m.triggerRepaint() }
  }, [medirEncuadre])

  // ── Dónde no rotular: la cabecera, las herramientas, la línea del tiempo, la leyenda y las fuentes ──
  const medirVetadas = useCallback(() => {
    const c = caja.current, el = lienzoMapa.current
    if (!c || !el) return
    const r = el.getBoundingClientRect()
    const cajas: Caja[] = []
    c.querySelectorAll('[data-veta]').forEach(n => {
      const b = n.getBoundingClientRect()
      if (b.width > 0 && b.height > 0) cajas.push({ x: b.left - r.left - 4, y: b.top - r.top - 3, w: b.width + 8, h: b.height + 6 })
    })
    const antes = vivo.current.vetadas
    if (antes.length === cajas.length && antes.every((a, i) => Math.abs(a.x - cajas[i].x) < 1 && Math.abs(a.y - cajas[i].y) < 1 && Math.abs(a.w - cajas[i].w) < 1 && Math.abs(a.h - cajas[i].h) < 1)) return
    vivo.current.vetadas = cajas
    mapa.current?.triggerRepaint()
  }, [])

  // ── El mapa: nace una vez por montaje ──
  useEffect(() => {
    const el = lienzoMapa.current
    if (!el) return
    let destruido = false, mapaLocal: MapaML | null = null
    const fam = getComputedStyle(el).getPropertyValue('--font-inter').trim()
    if (fam) fijarFamiliaSans(`${fam}, Inter, ui-sans-serif, system-ui, -apple-system, sans-serif`)
    ;(async () => {
      let ml: typeof import('maplibre-gl')
      try { ml = await import('maplibre-gl') } catch (e) { if (!destruido) setErrorMapa(tr('No se pudo cargar el motor del mapa ({error}).', { error: e instanceof Error ? e.message : String(e) })); return }
      if (destruido) return
      if (!protocoloHachura) { try { ml.addProtocol('hachura', cargarHachura as never); protocoloHachura = true } catch (e) { console.warn('[mundo] hachuras', e) } }
      const cam = inicio?.lon != null && inicio.lat != null ? { lon: inicio.lon, lat: inicio.lat, zoom: inicio.zoom } : recordada ? { lon: recordada.lon, lat: recordada.lat, zoom: recordada.zoom } : null
      const plano = vivo.current.modo === '2d'
      globalidad.current.g = plano ? 0 : 1
      vivo.current.encuadre = medirEncuadre()
      const l = libre(), enPlano = encuadrePlano(l.anchoLibre, l.altoLibre)
      // En plano, MapLibre agranda el mapa hasta que cubra el alto del lienzo (su límite de ±85°): en el panel alto y angosto
      // eso dejaba fuera a Asia y Oceanía. Aquí el plano puede quedar más chico que el lienzo (lo que sobra va en penumbra);
      // el globo conserva el límite de siempre.
      // Ojo: el transform del mapa cambia al cargar el estilo (Mercator → globo): se lee el vigente en cada llamada.
      type ConLimite = { defaultConstrain?: (c: unknown, z: number) => { center: unknown; zoom: number } }
      const limite = (c: InstanceType<typeof ml.LngLat>, z: number) => {
        if (globalidad.current.g === 0 && vivo.current.modo === '2d') {
          return { center: new ml.LngLat(((c.lng + 540) % 360) - 180, Math.max(-60, Math.min(78, c.lat))), zoom: Math.max(-0.5, Math.min(9.5, z)) }
        }
        const d = (mapa.current?.transform as unknown as ConLimite | undefined)?.defaultConstrain?.(c, z) as { center: InstanceType<typeof ml.LngLat>; zoom: number } | undefined
        return d ?? { center: new ml.LngLat(c.lng, Math.max(-85.05, Math.min(85.05, c.lat))), zoom: Math.max(-0.5, Math.min(9.5, z)) }
      }
      try {
        mapaLocal = new ml.Map({
          container: el, style: estiloBase(vivo.current.piel),
          center: [cam?.lon ?? (plano ? enPlano.lon : CENTRO_INICIAL.lon), cam?.lat ?? (plano ? enPlano.lat : CENTRO_INICIAL.lat)],
          zoom: cam?.zoom ?? (plano ? enPlano.zoom : zoomEntero('3d')), transformConstrain: limite,
          pitch: recordada?.inclinacion ?? 0, bearing: recordada?.rumbo ?? 0,
          attributionControl: false, maxPitch: 72, minZoom: -0.5, maxZoom: 9.5, fadeDuration: 180, renderWorldCopies: true,
          canvasContextAttributes: { antialias: true, preserveDrawingBuffer: false }, maxTileCacheSize: 400, dragRotate: true, pitchWithRotate: true,
        })
      } catch (e) {
        setErrorMapa(tr('Este equipo no pudo encender el globo (WebGL): {error}', { error: e instanceof Error ? e.message : String(e) }))
        return
      }
      mapa.current = mapaLocal
      const m = mapaLocal
      if (DEV) Object.assign((window as unknown as { __mundo: object }).__mundo, {
        mapa: m,
        // Para las capturas: cuántos nombres hay y si alguno se pisa, se corta en el borde o cuelga fuera del disco.
        nombres: () => {
          const ps = vivo.current.puestas, el = lienzoMapa.current
          const W = el?.clientWidth ?? 0, H = el?.clientHeight ?? 0
          let choques = 0
          for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
            const a = ps[i], b = ps[j]
            if (a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y) choques++
          }
          const cortados = ps.filter(o => o.x < 0 || o.y < 0 || o.x + o.w > W || o.y + o.h > H).length
          return { total: ps.length, paises: ps.filter(o => o.c.tipo === 'pais').length, choques, cortados, aqui: ps.some(o => o.c.tipo === 'aqui') }
        },
        // Para medir el contraste de cada nombre contra lo que tiene debajo (pieles/capturas.mjs): caja, tinta y opacidad.
        nombresDetalle: () => vivo.current.puestas.filter(o => !o.soloPunto).map(o => ({ texto: o.c.texto, tipo: o.c.tipo, x: o.x, y: o.y, w: o.w, h: o.h, color: o.color, alfa: o.alfa })),
      })
      m.setPadding({ top: vivo.current.encuadre.arriba, bottom: vivo.current.encuadre.abajo, left: 0, right: 0 })
      m.on('error', ev => { const msg = (ev as { error?: Error }).error?.message ?? ''; if (!/404|Not Found|Failed to fetch|AbortError/i.test(msg)) console.warn('[mundo]', msg) })
      m.on('load', () => {
        if (destruido) return
        instalarGlobalidad(m, globalidad.current)
        instalarCobertura(m, globalidad.current)
        // Las tramas de la historia larga (punteado de la tierra sin Estado, raya de lo reclamado), una por piel.
        for (const { nombre, imagen } of tramas()) try { if (!m.hasImage(nombre)) m.addImage(nombre, imagen, { pixelRatio: 2 }) } catch (e) { console.warn('[mundo] trama', nombre, e) }
        // La retícula no depende de los datos: aun sin manifiesto el globo se lee como globo.
        try { if (!m.getSource('reticula')) { m.addSource('reticula', { type: 'geojson', data: reticula() }); m.addLayer(capaDe('reticula', vivo.current.piel)) } } catch (e) { console.warn('[mundo] retícula', e) }
        m.triggerRepaint()
        setListo(true)
        // La entrada: el planeta llega girando un poco desde el oeste y se asienta (una vez; nunca si se viene de otra vista
        // con su cámara, ni con «reducir movimiento»).
        if (!cam && !plano && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
          const c = m.getCenter(), z = m.getZoom()
          m.jumpTo({ center: [c.lng + 38, c.lat + 6], zoom: z - 0.35 })
          m.easeTo({ center: [c.lng, c.lat], zoom: z, duration: 2600, easing: t => 1 - Math.pow(1 - t, 4) })
        }
      })
      m.on('render', dibujar)
      // El terreno 3D levanta la tierra y deja el mar como superficie (terreno.ts).
      instalarMarPlano(m)
      // La letra de la marca llega después del primer cuadro: lo medido con la de respaldo se olvida y se vuelve a medir.
      const alCargarLetra = () => { olvidarMedidas(); vivo.current.version++; m.triggerRepaint() }
      document.fonts?.addEventListener?.('loadingdone', alCargarLetra)
      m.once('remove', () => document.fonts?.removeEventListener?.('loadingdone', alCargarLetra))
      // El relieve sin resubir su elevación a la GPU en cada cuadro (texturas.ts): se instala con la primera tesela pintada.
      const texturas = () => { if (instalarTexturasQuietas(m)) m.off('render', texturas) }
      m.on('render', texturas)
      // Sin GPU o con el contexto perdido (otra pestaña se lo llevó, la máquina durmió): se dice, no se queda negro.
      m.on('webglcontextlost', () => setErrorMapa(tr('El navegador soltó el contexto gráfico del globo (WebGL). Suele volver solo; si no, cierra y abre la vista.')))
      m.on('webglcontextrestored', () => { setErrorMapa(null); m.triggerRepaint() })
      // Con el terreno levantado, MapLibre pinta cada tesela del terreno a una textura y la guarda; si esa foto se tomó antes de
      // que el sombreado de su tesela estuviera listo (o antes de que llegara la vecina que rellena su borde), queda una costura:
      // un rectángulo más claro o más oscuro que no se va. Cuando todo llegó, se rehace una vez con lo que de verdad hay.
      let rttSucio = false
      m.on('sourcedata', e => { if (e.sourceId === 'dem' && (e as { tile?: unknown }).tile && m.getTerrain()) rttSucio = true })
      // Reposo (para las capturas y para quien espere al mapa): todo cargado, quieto y, con terreno, con su foto rehecha.
      m.on('idle', () => {
        const tm = (m as unknown as { terrain?: { tileManager?: { freeRtt?: () => void } } }).terrain?.tileManager
        const rehacer = rttSucio && !!m.getTerrain() && typeof tm?.freeRtt === 'function' && !(window as unknown as { __mundoSinRtt?: boolean }).__mundoSinRtt
        rttSucio = false
        if (rehacer) { tm!.freeRtt!(); m.triggerRepaint(); return }
        caja.current?.setAttribute('data-reposo', '1')
      })
      // En plano, la cámara queda donde MapLibre de verdad pinta (ver ajustarPlano). Y el relato mide qué se ve.
      m.on('moveend', () => { if (globalidad.current.g === 0 && vivo.current.modo === '2d') ajustarPlano(m); medirVista.current() })
      m.on('dataloading', () => caja.current?.removeAttribute('data-reposo'))
      m.on('movestart', () => caja.current?.removeAttribute('data-reposo'))
      m.on('resize', dibujar)
      let ultimo = 0
      m.on('move', () => {
        const ahora = performance.now()
        if (ahora - ultimo < 250) return
        ultimo = ahora
        const c = m.getCenter()
        recordarCamara({ lon: c.lng, lat: c.lat, zoom: m.getZoom(), modo: vivo.current.modo, anio: vivo.current.anio, inclinacion: m.getPitch(), rumbo: m.getBearing() } satisfies Camara)
      })
      m.on('zoomend', () => { if (m.getTerrain() && vivo.current.modo === '3d') m.setTerrain({ source: 'dem-terreno', exaggeration: exageracion(m.getZoom()) }) })
      // Inclinar levanta el relieve; volver de frente lo baja.
      m.on('pitchend', () => { terrenoRef.current(); setInclinado(m.getPitch() > 8) })
      m.on('pitch', () => { if (!m.getTerrain() && m.getPitch() > 8) terrenoRef.current() })
      // Pasar el mouse: el nombre del país (o del de ese año) y su borde en oro tenue.
      let hover: { fuente: string; id: string | number } | null = null
      const quitarHover = () => { if (hover) { try { m.setFeatureState({ source: hover.fuente, id: hover.id }, { hover: false }) } catch { /* fuente recargada */ } hover = null } }
      m.on('mousemove', ev => {
        const capa = vivo.current.anio != null ? 'historia-luz' : 'paises-luz'
        if (!m.getLayer(capa)) return
        const f = m.queryRenderedFeatures(ev.point, { layers: [capa] })[0] as MapGeoJSONFeature | undefined
        if (!f || f.id == null) {
          quitarHover(); m.getCanvas().style.cursor = ''
          // La tierra sin Estado también se explica al pasar: no es vacío, es lo que la fuente no registra.
          const sin = vivo.current.anio != null && m.getLayer('historia-sin-estado') ? m.queryRenderedFeatures(ev.point, { layers: ['historia-sin-estado'] })[0] : undefined
          setInfo(sin ? { x: ev.point.x, y: ev.point.y, nombre: tr('Pueblos sin Estado o sin dato'), otro: null, detalle: tr('Cliopatria no registra un Estado aquí en este tramo'), nota: null } : null)
          return
        }
        if (!hover || hover.id !== f.id || hover.fuente !== f.source) {
          quitarHover(); hover = { fuente: f.source, id: f.id }
          m.setFeatureState({ source: f.source, id: f.id }, { hover: true })
        }
        const p = (f.properties ?? {}) as Record<string, unknown>
        // En un año histórico, el nombre de esa época primero; el de hoy (o el inglés) debajo.
        const epoca = vivo.current.anio != null && typeof p.nombre_epoca === 'string' && p.nombre_epoca.trim() ? p.nombre_epoca.trim() : null
        const nombre = epoca ?? nombreEs(p)
        const en = epoca && nombreCorto(nombreEs(p)) !== epoca ? nombreEs(p) : typeof p.nombre_en === 'string' && p.nombre_en !== nombre ? p.nombre_en : null
        const desde = p.desde != null ? String(p.desde).slice(0, 4) : null, hasta = p.hasta != null ? String(p.hasta).slice(0, 4) : null
        // Historia larga: años astronómicos (números) y, en la reconstruida, su confianza.
        const larga = typeof p.desde === 'number' && typeof p.hasta === 'number'
        const detalle = vivo.current.anio == null ? null : larga
          ? [p.clase === 'reconstruida' ? tr('reconstruido · confianza {c}', { c: tr(NOMBRE_CONFIANZA[String(p.confianza)] ?? String(p.confianza)) }) : null, textoTramo(p.desde as number, p.hasta as number)].filter(Boolean).join(' · ')
          : [p.tipo === 'dependencia' ? tr('dependencia') : null, desde || hasta ? `${desde ?? '…'}–${hasta && !/^(9999|2999)/.test(hasta) ? hasta : tr('hoy')}` : null].filter(Boolean).join(' · ') || null
        m.getCanvas().style.cursor = 'pointer'
        setInfo({ x: ev.point.x, y: ev.point.y, nombre, otro: en, detalle, nota: vivo.current.anio != null && typeof p.nota_epoca === 'string' ? p.nota_epoca : larga && typeof p.sujeto_a === 'string' && p.sujeto_a ? (p.sujecion_nominal ? tr('sujeto en lo nominal a {x}', { x: p.sujeto_a }) : tr('sujeto a {x}', { x: p.sujeto_a })) : null })
      })
      m.on('mouseout', () => { quitarHover(); setInfo(null) })
      // Un clic enciende ese país (y otro clic en el mismo lo apaga). La cámara no se mueve sola.
      m.on('click', ev => {
        if (vivo.current.enPartida) return
        const capa = vivo.current.anio != null ? 'historia-luz' : 'paises-luz'
        if (!m.getLayer(capa)) return
        const f = m.queryRenderedFeatures(ev.point, { layers: [capa] })[0]
        if (!f) { setIluminados([]); setNota(null); setFicha(null); return }
        const props = (f.properties ?? {}) as Record<string, unknown>
        // Historia larga: tocar una entidad abre su ficha con fuentes (y la enciende, como siempre).
        if (typeof props.clase === 'string') setFicha(prev => prev && prev.props.nombre_es === props.nombre_es && prev.props.desde === props.desde ? null : { props })
        else setFicha(null)
        const clave = clavePais(props)
        setIluminados(prev => prev.length === 1 && prev[0] === clave ? [] : [clave]); setNota(null)
      })
      m.on('mousedown', () => { if (registro.current) marcarActivo(registro.current) })
      m.getCanvas().addEventListener('keydown', e => { if (e.key === 'Escape' && !vivo.current.enPartida) { setIluminados([]); setNota(null) } })
    })()
    return () => {
      destruido = true
      const m = mapaLocal
      mapa.current = null
      if (m) {
        const lienzo = m.getCanvas()
        try { m.remove() } catch { /* ya removido */ }
        // Liberar el contexto WebGL ya (el navegador tiene un tope de contextos vivos).
        try { (lienzo.getContext('webgl2') ?? lienzo.getContext('webgl'))?.getExtension('WEBGL_lose_context')?.loseContext() } catch { /* sin extensión */ }
      }
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Fuentes y capas: se agregan en su orden según llegan ──
  useEffect(() => {
    const m = mapa.current
    if (!m || !listo || !manifiesto) return
    const fuentes = fuentesDe(manifiesto)
    if (manifiesto.relieve) fijarDemHachuras(absoluta(manifiesto.relieve.teselas), manifiesto.relieve.maxzoom)
    for (const [id, f] of Object.entries(fuentes)) if (!m.getSource(id)) {
      m.addSource(id, f)
      // El relieve con la cámara inclinada: MapLibre carga teselas de varios niveles según la distancia, y su sombreado
      // depende del nivel de cada tesela (más plano en las de más detalle): de Delhi al Tíbet se veían rectángulos más claros
      // y más oscuros. Un solo nivel en pantalla para el relieve (y el terreno) deja el sombreado parejo.
      // `__mundoSinLod` (solo desarrollo): sin esto, para fotografiar el antes en las capturas de control.
      const sinLod = DEV && !!(window as unknown as { __mundoSinLod?: boolean }).__mundoSinLod
      if ((id === 'dem' || id === 'dem-terreno') && !sinLod) try { m.setSourceTileLodParams(1, 3, id) } catch { /* MapLibre sin LOD por fuente */ }
    }
    for (let i = 0; i < ORDEN.length; i++) {
      const id = ORDEN[i]
      if (m.getLayer(id)) continue
      const fuente = fuenteDeCapa(id)
      if (fuente && !m.getSource(fuente)) continue
      const despues = ORDEN.slice(i + 1).find(x => m.getLayer(x))
      try { m.addLayer(capaDe(id, vivo.current.piel), despues) } catch (e) { console.warn('[mundo] capa', id, e) }
    }
    aplicarVisibilidad(); aplicarLuz(); aplicarTerreno(); aplicarTinte()
    // Los datos en el hilo principal: nombres, lugares y «qué está en pantalla».
    const v = manifiesto.vectores ?? {}
    const cargar = async () => {
      const [paises, ciudades, fisico] = await Promise.all([
        v.paises ? leerGeo(absoluta(v.paises.url)) : null, v.ciudades ? leerGeo(absoluta(v.ciudades.url)) : null, v.fisico ? leerGeo(absoluta(v.fisico.url)) : null,
      ])
      vivo.current.paisesHoy = paisesDe(paises); vivo.current.ciudades = ciudadesDe(ciudades); vivo.current.fisicos = fisicosDe(fisico)
      vivo.current.version++
      aplicarTinte()
      m.triggerRepaint()
      caja.current?.setAttribute('data-datos', faltantes(manifiesto).length ? 'parciales' : 'completos')
    }
    void cargar()
  }, [manifiesto, listo]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Visibilidad por capa y por año ──
  const aplicarVisibilidad = useCallback(() => {
    const m = mapa.current
    if (!m) return
    const st = vivo.current, hist = st.anio != null
    // La piel decide qué capas existen a la vista (pieles.ts › SOLO_EN). Sin la foto satelital en este equipo, la piel
    // satélite se apoya en el relieve de la noche (y la interfaz lo dice) en lugar de quedarse sin suelo.
    const base = pielBase(m, st.piel)
    const ver = (id: IdCapa, si: boolean) => { if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', si && seVeEn(id, base) ? 'visible' : 'none') }
    for (const id of ORDEN) if (!Object.values(CAPAS_DE).some(ids => ids.includes(id))) ver(id, true)
    for (const [capa, ids] of Object.entries(CAPAS_DE) as [Exclude<CapaMundo, 'etiquetas'>, IdCapa[]][]) for (const id of ids) ver(id, st.capas[capa])
    const hayRelieve = !!m.getSource('dem') && st.capas.relieve
    ver('tierra-sin-relieve', base === 'satelite' ? false : !hayRelieve)
    for (const id of ['paises-velo', 'paises-luz', 'paises-hover', 'paises-luz-borde'] as IdCapa[]) ver(id, !hist)
    for (const id of ['historia-velo', 'historia-luz', 'historia-hover', 'historia-luz-borde', 'historia-distinto', 'historia-cambio'] as IdCapa[]) ver(id, hist)
    ver('fronteras', st.capas.fronteras && !hist)
    ver('historia-fronteras', st.capas.fronteras && hist)
    ver('historia-distinto-borde', st.capas.fronteras && hist)
    ver('papel-tinte-paises', st.capas.fronteras && !hist)
    ver('papel-tinte-historia', st.capas.fronteras && hist)
    // Historia larga: la textura sin Estado, la trama de lo reclamado y la capa reconstruida van con el año; sus líneas, con «Fronteras».
    for (const id of ['historia-sin-estado', 'historia-trama', 'reconstruida-relleno', 'reconstruida-borde-firme', 'reconstruida-borde-aproximada', 'reconstruida-borde-especulativa'] as IdCapa[]) ver(id, hist)
    for (const id of ['historia-fronteras-difusa', 'historia-fronteras-larga', 'historia-reclamo-borde'] as IdCapa[]) ver(id, st.capas.fronteras && hist)
    // Los puntos de las ciudades de hoy tampoco van en la historia larga.
    if (hist && st.tramo) ver('ciudades', false)
    m.triggerRepaint()
  }, [])

  // La luz (Luminorphism): tres escalones por clave. Lo iluminado por Levy o por Daniel; en un año histórico, lo que no es
  // como hoy; y lo demás en penumbra violeta (estilo.ts › luces).
  const aplicarLuz = useCallback(() => {
    const m = mapa.current
    if (!m) return
    const ilu = [...vivo.current.iluminados]
    for (const pre of ['paises', 'historia'] as const) {
      // Lo distinto del último año cargado (mientras llega el siguiente, el oro no parpadea).
      const dist = pre === 'historia' && vivo.current.anio != null && vivo.current.anioCargado != null ? [...vivo.current.distintos] : []
      const L0 = luces(ilu.length > 0, dist.length > 0)
      const L = vivo.current.luzSuave ? { ...L0, luz: { ...L0.luz, ilu: L0.luz.ilu * 0.35 }, borde: { ...L0.borde, ilu: 0.7 } } : L0
      const poner = (id: string, prop: string, n: { ilu: number; dist: number; resto: number }) => {
        if (!m.getLayer(id)) return
        m.setPaintProperty(id, prop, n.ilu === n.dist && n.dist === n.resto ? n.resto : escalones(ilu, dist, n.ilu, n.dist, n.resto))
      }
      poner(`${pre}-luz`, 'fill-opacity', L.luz)
      poner(`${pre}-velo`, 'fill-opacity', L.velo)
      poner(`${pre}-luz-borde`, 'line-opacity', L.borde)
      if (pre === 'historia') { poner('historia-distinto', 'fill-opacity', L.distinto); poner('historia-distinto-borde', 'line-opacity', L.distintoBorde) }
    }
    m.triggerRepaint()
  }, [])

  // ── La piel (pieles.ts): el mismo planeta repintado en su sitio ──
  /** La aguada del atlas de papel: un tono por país, distinto del de sus vecinos (hoy y en el año a la vista). */
  const tintes = useRef<{ hoy: unknown; anio: unknown }>({ hoy: null, anio: null })
  const aplicarTinte = useCallback(() => {
    const m = mapa.current
    if (!m) return
    const st = vivo.current
    for (const [id, lista, k] of [['papel-tinte-paises', st.paisesHoy, 'hoy'], ['papel-tinte-historia', st.paisesAnio, 'anio']] as const) {
      if (!m.getLayer(id) || !lista.length || tintes.current[k] === lista) continue
      tintes.current[k] = lista
      try { m.setPaintProperty(id, 'fill-color', expresionAcuarela(colorearPaises(lista), EXPR_CLAVE)) } catch (e) { console.warn('[mundo] aguada', e) }
    }
  }, [])

  /** Repinta todas las capas con la piel (sin quitar ni volver a cargar nada) y resuelve cuando la nueva ya se pintó. */
  const aplicarPiel = useCallback((): Promise<void> => {
    const m = mapa.current
    if (!m) return Promise.resolve()
    const p = pielBase(m, vivo.current.piel)
    for (const id of ORDEN) {
      if (!m.getLayer(id)) continue
      const spec = capaDe(id, p) as { paint?: Record<string, unknown> }
      for (const k of llavesDePintura(id, q => capaDe(id, q))) {
        try { m.setPaintProperty(id, k, spec.paint?.[k] as never) } catch { /* propiedad que esa capa no tiene */ }
      }
    }
    if (m.getLayer('reticula')) for (const k of llavesDePintura('reticula', q => capaDe('reticula', q))) try { m.setPaintProperty('reticula', k, (capaDe('reticula', p) as { paint?: Record<string, unknown> }).paint?.[k] as never) } catch { /* nada */ }
    try { m.setSky(cieloDe(p) as never) } catch { /* MapLibre sin cielo */ }
    fijarPielEtiquetas(p)
    tintes.current = { hoy: null, anio: null }
    aplicarVisibilidad(); aplicarLuz(); aplicarTinte()
    vivo.current.version++; vivo.current.llaveFondo = ''
    caja.current?.removeAttribute('data-reposo')
    m.triggerRepaint()
    return new Promise<void>(resolve => { const t = setTimeout(resolve, 4000); m.once('idle', () => { clearTimeout(t); resolve() }) })
  }, [aplicarVisibilidad, aplicarLuz, aplicarTinte])
  const esperaPiel = useRef<(() => void)[]>([])
  useEffect(() => {
    vivo.current.piel = piel
    recordarPiel(piel)
    if (!mapa.current || !listo) { fijarPielEtiquetas(piel); return }
    void aplicarPiel().then(() => { const pend = esperaPiel.current.splice(0); pend.forEach(f => f()) })
  }, [piel, listo, manifiesto?.satelite != null, aplicarPiel]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Durante el play, lo que cambió ESE año se enciende un instante y se apaga: se ve pasar el tiempo. */
  const destello = useRef<ReturnType<typeof setTimeout> | null>(null)
  const destellar = useCallback((claves: string[]) => {
    const m = mapa.current
    if (!m || !m.getLayer('historia-cambio') || !claves.length) return
    if (destello.current) clearTimeout(destello.current)
    m.setPaintProperty('historia-cambio', 'fill-opacity-transition', { duration: 120, delay: 0 })
    m.setPaintProperty('historia-cambio', 'fill-opacity', escalones(claves, [], 0.5, 0, 0))
    destello.current = setTimeout(() => {
      if (!mapa.current?.getLayer('historia-cambio')) return
      mapa.current.setPaintProperty('historia-cambio', 'fill-opacity-transition', { duration: 1400, delay: 0 })
      mapa.current.setPaintProperty('historia-cambio', 'fill-opacity', 0)
    }, 420)
  }, [])

  // El terreno en volumen (las montañas que se levantan) solo existe con la cámara inclinada: visto de frente no se nota,
  // cuesta GPU y su render a textura mete costuras entre teselas de distinto zoom. Al inclinar, crece de 0 a su altura.
  const subida = useRef<number>(0)
  const aplicarTerreno = useCallback(() => {
    const m = mapa.current
    if (!m) return
    const quiere = vivo.current.modo === '3d' && vivo.current.capas.relieve && !!m.getSource('dem-terreno') && m.getPitch() > 8
    try {
      cancelAnimationFrame(subida.current)
      const meta = exageracion(m.getZoom())
      if (quiere && !m.getTerrain()) {
        const t0 = performance.now()
        const paso = (t: number) => {
          const k = Math.min(1, (t - t0) / 900), e = meta * (1 - Math.pow(1 - k, 3))
          if (!mapa.current) return
          m.setTerrain({ source: 'dem-terreno', exaggeration: Math.max(0.01, e) })
          if (k < 1) subida.current = requestAnimationFrame(paso)
        }
        subida.current = requestAnimationFrame(paso)
      } else if (quiere) m.setTerrain({ source: 'dem-terreno', exaggeration: meta })
      else if (!quiere && m.getTerrain()) m.setTerrain(null)
    } catch (e) { console.warn('[mundo] terreno', e) }
  }, [])

  const terrenoRef = useRef(aplicarTerreno)
  terrenoRef.current = aplicarTerreno
  useEffect(() => { vivo.current.capas = capas; vivo.current.version++; aplicarVisibilidad(); aplicarTerreno(); mapa.current?.triggerRepaint() }, [capas, aplicarVisibilidad, aplicarTerreno])
  useEffect(() => { vivo.current.iluminados = new Set(iluminados); vivo.current.version++; aplicarLuz() }, [iluminados, aplicarLuz])

  // ── El año: las fronteras de esa época (o las de hoy) ──
  // Antes de 1886, el tramo de la historia larga que contiene el año (Cliopatria + reconstruida); desde 1886, CShapes por año.
  const [tramoCargado, setTramoCargado] = useState<TramoLargo | null>(null)
  const esperaAnio = useRef<{ anio: number | null; resolver: () => void }[]>([])
  useEffect(() => {
    vivo.current.anio = anio; vivo.current.version++
    const m = mapa.current
    const resolver = () => { const pend = esperaAnio.current.filter(e => e.anio === anio); esperaAnio.current = esperaAnio.current.filter(e => e.anio !== anio); pend.forEach(e => e.resolver()) }
    if (!m || !listo) return
    aplicarVisibilidad(); aplicarLuz()
    if (anio == null || !(manifiesto?.historia || manifiesto?.historia_larga)) { vivo.current.tramo = null; setTramoCargado(null); aplicarVisibilidad(); resolver(); m.triggerRepaint(); return }
    const corta0 = manifiesto.historia?.rango[0] ?? COSTURA
    const quiereLarga = !!manifiesto.historia_larga && anio < corta0
    // La historia larga necesita su índice para saber qué archivo vale ese año: si no ha llegado, el efecto vuelve con él.
    if (quiereLarga && !indiceLargo) return
    const tramo = quiereLarga ? tramoLargoDe(indiceLargo, anio) ?? indiceLargo!.tramos[0] : null
    const url = tramo ? urlTramo(manifiesto, tramo.desde) : urlHistoria(manifiesto, anio)
    const fuente = m.getSource('historia') as GeoJSONSource | undefined
    if (!url || !fuente) { resolver(); return }
    let vigente = true
    const previo = vivo.current.anioCargado, tramoPrevio = vivo.current.tramo
    const mismo = vivo.current.urlCargada === url
    if (!mismo) fuente.setData(absoluta(url))
    vivo.current.urlCargada = url
    void leerGeo(absoluta(url)).then(geo => {
      if (!vigente) return
      const paises = paisesDe(geo)
      // Lo que no es como hoy (el dato manda; si no lo trae, la regla de relato.ts contra los países de hoy). En la historia
      // larga el dato dice otra cosa: lo que aparece o cambia de frontera en ese tramo.
      const hoyPorIso = new Map(vivo.current.paisesHoy.filter(p => p.iso3).map(p => [p.iso3!, p]))
      const distintos = paises.filter(p => distintoDeHoy(p, hoyPorIso))
      vivo.current.paisesAnio = paises; vivo.current.anioCargado = anio; vivo.current.tramo = tramo; vivo.current.distintos = new Set(distintos.map(p => p.clave)); vivo.current.version++
      aplicarTinte(); aplicarVisibilidad()
      caja.current?.setAttribute('data-anio-cargado', String(anio))
      setDistintosAnio({ anio, paises: distintos }); setAnioCargado(anio); setTramoCargado(tramo)
      // Qué se ve del año nuevo: cuando el mapa ya lo pintó.
      m.once('idle', () => medirVista.current())
      aplicarLuz()
      // Un paso (el play, o la flecha): lo que cambió destella. En la historia larga, un paso es el tramo siguiente.
      const iT = tramo && indiceLargo ? indiceLargo.tramos.indexOf(tramo) : -1, iP = tramoPrevio && indiceLargo ? indiceLargo.tramos.indexOf(tramoPrevio) : -1
      const paso = tramo ? !mismo && iP >= 0 && iT === iP + 1 : previo != null && Math.abs(anio - previo) <= 2
      if (paso) {
        const nombres = new Set(tramo ? relatoLargo(tramo).cambiaron : relatoDe(indiceRef.current, anio).cambiaron)
        destellar(paises.filter(p => nombres.has(p.nombre)).map(p => p.clave))
      }
      // El play adelanta lo que sigue (un año o un tramo pesa ~1 MB: llega antes de que lo pida).
      if (tramo && indiceLargo) for (const t of indiceLargo.tramos.slice(iT + 1, iT + 3)) { const u = urlTramo(manifiesto!, t.desde); if (u) void leerGeo(absoluta(u)) }
      const rango = manifiesto?.historia?.rango
      if (!tramo && rango) for (const sig of [anio + 1, anio + 2]) if (sig <= rango[1]) { const u = urlHistoria(manifiesto!, sig); if (u) void leerGeo(absoluta(u)) }
      m.triggerRepaint()
      m.once('idle', resolver)
      setTimeout(resolver, mismo ? 200 : 2500)
    })
    return () => { vigente = false }
  }, [anio, listo, manifiesto, indiceLargo, aplicarVisibilidad, aplicarLuz, destellar, aplicarTinte])
  // La ficha es de una fila de un tramo: al cambiar de tramo (o salir de la historia larga) se cierra.
  useEffect(() => { setFicha(null) }, [tramoCargado?.desde, tramoCargado == null])

  // ── 2D ↔ 3D: el globo se desenrolla en el mapa (y al revés) ──
  const animacion = useRef<{ parar: () => void } | null>(null)
  const cambiarModo = useCallback((nuevo: '2d' | '3d'): Promise<void> => {
    const m = mapa.current
    vivo.current.modo = nuevo
    setModo(nuevo)
    if (!m) return Promise.resolve()
    animacion.current?.parar()
    // `__mundoLento` (solo para capturas en desarrollo): estira la transición para fotografiarla a la mitad.
    const zoom = m.getZoom(), ms = 1500 * Math.max(1, Number((window as unknown as { __mundoLento?: number }).__mundoLento) || 1)
    const instalado = instalarGlobalidad(m, globalidad.current)
    // Mientras dura, MapLibre carga también lo que el globo esconde tras el horizonte (las orillas que el plano destapa).
    instalarCobertura(m, globalidad.current)
    if (!instalado) {
      // Sin el detalle interno: cambio directo (sigue funcionando, sin la animación de la superficie).
      m.setProjection({ type: nuevo === '3d' ? 'globe' : 'mercator' })
      globalidad.current.g = nuevo === '3d' ? 1 : 0
      aplicarTerreno(); dibujar()
      return Promise.resolve()
    }
    if (nuevo === '3d') aplicarTerreno()
    setTransitando(true)
    // De lejos, el globo entero se vuelve el mapa entero (y al revés); de cerca, la región se queda donde está.
    // El plano del mundo entero cubre el lienzo de punta a punta (sin franjas vacías arriba y abajo).
    // De lejos, el globo se desenrolla en el planisferio del mundo habitado entero (costura en Bering, encuadrePlano).
    const l = libre(), enPlano = encuadrePlano(l.anchoLibre, l.altoLibre)
    const c = m.getCenter(), mundoEntero = nuevo === '2d' && zoom < 3
    const destinoZoom = nuevo === '2d' ? (mundoEntero ? enPlano.zoom : zoom) : (zoom < 2.2 ? Math.max(zoom, zoomEntero('3d')) : zoom)
    // El camino más corto en longitud hacia el centro del planisferio (sin dar la vuelta al mundo).
    const lonPlano = c.lng + ((((enPlano.lon - c.lng) % 360) + 540) % 360) - 180
    m.easeTo({ center: mundoEntero ? [lonPlano, enPlano.lat] : [c.lng, c.lat], zoom: destinoZoom, pitch: 0, bearing: 0, duration: ms, easing: t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2 })
    // Cada cuadro pide teselas otra vez (de cerca la cámara no se mueve y MapLibre no recalcularía qué le falta).
    const a = animarGlobalidad(globalidad.current, nuevo === '3d' ? 1 : 0, ms, () => pedirTeselas(m))
    animacion.current = a
    return a.listo.then(() => {
      pedirTeselas(m)
      if (nuevo === '2d') ajustarPlano(m)
      if (nuevo === '2d') aplicarTerreno()
      m.setMaxPitch(nuevo === '2d' ? 0 : 72)
      m.dragRotate[nuevo === '2d' ? 'disable' : 'enable']()
      setTransitando(false)
      m.triggerRepaint()
    })
  }, [aplicarTerreno, dibujar])
  useEffect(() => {
    const m = mapa.current
    if (!m || !listo) return
    if (vivo.current.modo === '2d') { m.setMaxPitch(0); m.dragRotate.disable() }
  }, [listo])

  medirVista.current = () => {
    const m = mapa.current, el = lienzoMapa.current
    // Solo hace falta en un año histórico (el relato de «hoy» no depende de lo que se ve).
    if (!m || !el || vivo.current.anio == null) return
    const capa = vivo.current.anio != null ? 'historia-luz' : 'paises-luz'
    if (!m.getLayer(capa)) return
    // Una rejilla de 9×9 puntos sobre el espacio libre: cada país pesa cuántos puntos de la pantalla ocupa (lo pintado de
    // verdad, no su punto de nombre). Así el relato habla de lo que más se ve.
    const W = el.clientWidth, { arriba, abajo } = vivo.current.encuadre, H = el.clientHeight - arriba - abajo
    const hits = new Map<string, number>()
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) {
      const f = m.queryRenderedFeatures([W * (i + 0.5) / 9, arriba + H * (j + 0.5) / 9], { layers: [capa] })[0]
      if (!f) continue
      const k = clavePais((f.properties ?? {}) as Record<string, unknown>)
      hits.set(k, (hits.get(k) ?? 0) + 1)
    }
    const porClave = new Map(paisesActuales().map(p => [p.clave, p]))
    const c = m.project(m.getCenter())
    const vista = [...hits].map(([k, n]) => ({ p: porClave.get(k), n })).filter((x): x is { p: Pais; n: number } => !!x.p).sort((a, b) => b.n - a.n).slice(0, 40)
      .map(x => Object.assign(Object.create(x.p) as Pais, x.p, { peso: x.n }) as Pais & { peso: number })
    setALaVista(prev => prev.length === vista.length && prev.every((x, i) => x.clave === vista[i].clave && (x as { peso?: number }).peso === vista[i].peso) ? prev : vista)
    let nota: string | null = null, mejor = Infinity
    const trm = m.transform as unknown as { isLocationOccluded?: (ll: { lng: number; lat: number }) => boolean }
    for (const p of paisesActuales()) {
      if (!p.nota || (globalidad.current.g > 0.001 && trm.isLocationOccluded?.({ lng: p.lon, lat: p.lat }))) continue
      const q = m.project([p.lon, p.lat])
      if (!(q.x >= 0 && q.x <= W && q.y >= arriba && q.y <= arriba + H)) continue
      const d = Math.hypot(q.x - c.x, q.y - c.y)
      if (d < mejor) { mejor = d; nota = p.nota }
    }
    setNotaCerca(nota)
  }

  // ── Etapa 2: ver jugar una partida sobre este globo (ModoPartida.tsx) ──
  const antesDePartida = useRef<{ anio: number | null; iluminados: string[]; nota: string | null; camara: { lon: number; lat: number; zoom: number; pitch: number; bearing: number } | null } | null>(null)
  const inicialPartida = useMemo(() => {
    if (donde !== 'seccion' || typeof window === 'undefined') return null
    const q = new URLSearchParams(window.location.search)
    const id = q.get('partida')
    const n = (k: string) => { const v = Number(q.get(k)); return Number.isInteger(v) && v > 0 ? v : undefined }
    return id ? { id, turno: n('turno'), paso: n('paso') } : null
  }, [donde])
  const juego = usePartida({
    donde, mapa, listo, inicial: inicialPartida,
    centroPais: iso => { const p = vivo.current.paisesHoy.find(x => x.iso3 === iso || x.clave === iso); return p ? [p.lon, p.lat] : null },
    zoomPara: grados => zoomPara(grados, libre().anchoLibre),
    zoomMundo: () => zoomEntero(vivo.current.modo),
    alEntrar: () => {
      const m = mapa.current, c = m?.getCenter()
      antesDePartida.current = { anio: vivo.current.anio, iluminados: [...vivo.current.iluminados], nota, camara: m && c ? { lon: c.lng, lat: c.lat, zoom: m.getZoom(), pitch: m.getPitch(), bearing: m.getBearing() } : null }
      vivo.current.enPartida = true
      // Las partidas pasan en 2026–2027: fronteras de hoy, sin el play de los años ni el panel de capas abierto.
      setTocando(false); setVerCapas(false); setInfo(null)
      if (vivo.current.anio != null) setAnio(null)
    },
    alSalir: () => {
      vivo.current.enPartida = false; vivo.current.luzSuave = false
      const a = antesDePartida.current
      antesDePartida.current = null
      setIluminados(a?.iluminados ?? []); setNota(a?.nota ?? null)
      if (a && a.anio !== vivo.current.anio) setAnio(a.anio)
      // Después de que el globo reacomode su encuadre (la línea del tiempo vuelve y cambia el padding: un setPadding a media
      // animación la cortaría y la cámara se quedaría en el último paso de la partida).
      const cam = a?.camara
      if (cam) setTimeout(() => {
        mapa.current?.flyTo({ center: [cam.lon, cam.lat], zoom: cam.zoom, pitch: vivo.current.modo === '3d' ? cam.pitch : 0, bearing: cam.bearing, duration: 1200, essential: true })
      }, 120)
    },
    ponerLuz: (claves, suave) => {
      const cambio = vivo.current.luzSuave !== !!suave
      vivo.current.luzSuave = !!suave
      setIluminados(prev => prev.length === claves.length && prev.every((x, i) => x === claves[i]) ? prev : claves); setNota(null)
      if (cambio) aplicarLuz()
    },
    alCambiarForma: () => { aplicarEncuadre(); medirVetadas() },
    oculto: (lon, lat) => {
      const t = mapa.current?.transform as unknown as { isLocationOccluded?: (ll: { lng: number; lat: number }) => boolean } | undefined
      return globalidad.current.g > 0.001 && !!t?.isLocationOccluded?.({ lng: lon, lat })
    },
  })
  const juegoRef = useRef<JuegoMontado>(juego.juego)
  juegoRef.current = juego.juego

  // ── El registro para Levy (control.ts) ──
  const registro = useRef<MapaMontado | null>(null)
  useEffect(() => {
    if (!listo) return
    const leerEstado = (): EstadoMapa => {
      const m = mapa.current, st = vivo.current
      const c = m?.getCenter()
      const ancho = lienzoMapa.current?.clientWidth ?? 0, altoPx = lienzoMapa.current?.clientHeight ?? 0
      const g = globalidad.current.g
      const tr = m?.transform as unknown as { isLocationOccluded?: (ll: unknown) => boolean } | undefined
      const enPantalla = (lon: number, lat: number) => {
        if (!m) return false
        if (g > 0.001 && tr?.isLocationOccluded?.({ lng: lon, lat })) return false
        const p = m.project([lon, lat]); return p.x >= 0 && p.y >= 0 && p.x <= ancho && p.y <= altoPx
      }
      const paises = paisesActuales().filter(p => enPantalla(p.lon, p.lat)).sort((a, b) => b.km2 - a.km2).map(p => p.nombre).slice(0, 30)
      const ciudades = st.puestas.filter(o => o.c.tipo === 'ciudad').map(o => o.c.texto).slice(0, 20)
      const nombres = new Map(paisesActuales().map(p => [p.clave, p.nombre]))
      return {
        donde, modo: st.modo, anio: st.anio, piel: st.piel,
        tramo: st.anio == null ? null : st.tramo ? { desde: st.tramo.desde, hasta: st.tramo.hasta, fuente: 'Cliopatria (Seshat)' } : { desde: st.anio, hasta: st.anio, fuente: 'CShapes 2.0' },
        centro: { lon: +(c?.lng ?? 0).toFixed(3), lat: +(c?.lat ?? 0).toFixed(3) }, zoom: +(m?.getZoom() ?? 0).toFixed(2),
        inclinacion: Math.round(m?.getPitch() ?? 0), rumbo: Math.round(m?.getBearing() ?? 0),
        capas: { ...st.capas }, iluminados: [...st.iluminados].map(k => nombres.get(k) ?? k), visibles: { paises, ciudades },
        ...(juegoRef.current.estado() ? { partida: juegoRef.current.estado()! } : {}),
      }
    }
    const montado: MapaMontado = {
      donde,
      rango: () => rangoTotal(vivo.current.rangos),
      lugares: () => lugaresDe(paisesActuales(), vivo.current.ciudades, vivo.current.fisicos, Math.min(lienzoMapa.current?.clientWidth ?? 520, lienzoMapa.current?.clientHeight ?? 520)),
      volar: (destino) => {
        const m = mapa.current
        if (!m) return Promise.resolve()
        // Sin llaves vacías: `duration: undefined` hace NaN dentro de MapLibre y la cámara no se mueve (vueloDe, probado).
        // Y el fin del vuelo se escucha DESPUÉS de arrancarlo (volarYEsperar, probado): no el `moveend` de la animación que corta.
        return volarYEsperar(m, vueloDe(destino, m.getZoom()), { maxDuration: 6000, essential: true, curve: 1.5 })
      },
      ponerAnio: (a) => new Promise<void>(resolve => {
        if (a === vivo.current.anio && (a == null || vivo.current.anioCargado === a)) return resolve()
        esperaAnio.current.push({ anio: a, resolver: resolve })
        setAnio(a)
      }),
      iluminar: (claves, n) => { setIluminados(claves); setNota(claves.length ? n ?? null : null) },
      capas: cambios => setCapas(prev => ({ ...prev, ...cambios })),
      modo: m => vivo.current.modo === m && !transitandoRef.current ? Promise.resolve() : cambiarModo(m),
      piel: p => new Promise<void>(resolve => {
        if (p === vivo.current.piel) return resolve()
        esperaPiel.current.push(resolve)
        setPiel(p)
      }),
      estado: leerEstado,
      juego: {
        cargar: (id, d) => juegoRef.current.cargar(id, d),
        ir: (t, p) => juegoRef.current.ir(t, p),
        reproducir: () => juegoRef.current.reproducir(),
        pausar: () => juegoRef.current.pausar(),
        salir: () => juegoRef.current.salir(),
        estado: () => juegoRef.current.estado(),
        describir: () => juegoRef.current.describir(),
      },
    }
    registro.current = montado
    const quitar = registrarMapa(montado)
    return () => { quitar(); registro.current = null }
  }, [listo, donde, cambiarModo]) // eslint-disable-line react-hooks/exhaustive-deps
  const transitandoRef = useRef(false)
  useEffect(() => { transitandoRef.current = transitando }, [transitando])

  // La regla del tiempo se compacta por ancho, no solo en el panel (17 dic 2026): en el teléfono la sección mide ~390 px
  // y las etiquetas de 1000 a. C., 1 d. C. y 500 d. C. se encimaban.
  const [reglaAngosta, setReglaAngosta] = useState(false)
  useEffect(() => {
    const c = caja.current
    if (!c || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => setReglaAngosta((e?.contentRect.width ?? c.clientWidth) < 600))
    ro.observe(c)
    return () => ro.disconnect()
  }, [])

  // El encuadre y las zonas sin nombres se miden al montar, al cambiar de tamaño y cuando cambia lo que se pinta encima.
  useEffect(() => {
    const c = caja.current
    if (!c || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => { aplicarEncuadre(); medirVetadas() })
    ro.observe(c)
    const cab = c.querySelector('[data-encuadre-arriba]'), tiempo = c.querySelector('[data-encuadre-abajo]')
    if (cab) ro.observe(cab)
    if (tiempo) ro.observe(tiempo)
    // La letra del titular llega después (fuente web): el alto de la cabecera puede cambiar una vez.
    void document.fonts?.ready.then(() => { aplicarEncuadre(); medirVetadas() })
    return () => ro.disconnect()
  }, [listo, manifiesto != null, aplicarEncuadre, medirVetadas]) // eslint-disable-line react-hooks/exhaustive-deps
  // Lo que cambia la forma de lo que va encima (no en cada render: el tooltip se mueve con el ratón).
  const formaEncima = `${anio}|${tramoCargado?.desde ?? ''}|${ficha ? 1 : 0}|${iluminados.join(',')}|${nota ?? ''}|${verCapas}|${verFuentes}|${verPieles}|${piel}|${modo}|${inclinado}|${listo}|${manifiesto ? faltantes(manifiesto).length : -1}|${juego.forma}`
  useLayoutEffect(() => { medirVetadas() }, [formaEncima, medirVetadas])

  // ── Lo que se ve encima del mapa ──
  const falta = faltantes(manifiesto)
  // La historia larga a la vista: el tramo del año (si la historia larga lo pinta) y su régimen visual.
  const tramoVista = anio != null && esLargo(anio, rangos) ? tramoLargoDe(indiceLargo, anio) : null
  const fuentesVisibles = atribuciones(manifiesto, anio == null ? false : tramoVista ? 'larga' : 'corta', piel === 'satelite' && manifiesto?.satelite ? 'satelite' : 'noche', (tramoVista?.reconstruidas ?? 0) > 0)
  const sinFoto = piel === 'satelite' && !!manifiesto && !manifiesto.satelite
  // La muestra de la piel satélite es una tesela real de la foto (Europa y África, nivel 2).
  const muestraSatelite = manifiesto?.satelite ? absoluta(manifiesto.satelite.teselas).replace('{z}', '2').replace('{x}', '2').replace('{y}', '1') : null
  const rango = rangoTotal(rangos)
  const nombresLuz = iluminados.map(k => paisesActuales().find(p => p.clave === k)?.corto ?? k)
  const compacto = donde === 'panel'
  const Titulo = compacto ? 'h2' : 'h1'
  // Lo iluminado se dice una vez: si Levy dejó una nota, la nota (los nombres ya brillan en el mapa); si no, los nombres.
  const lineaLuz = nota ?? (nombresLuz.length > 4 ? tr('{lista} y {n} más', { lista: nombresLuz.slice(0, 4).join(' · '), n: nombresLuz.length - 4 }) : nombresLuz.join(' · '))
  // El relato del año (relato.ts): el titular-veredicto contra hoy y, en el play, lo que cambió ESE año.
  const relato = anio == null ? null : tramoVista ? relatoLargo(tramoVista, aLaVista) : relatoDe(indice, anio, { distintos: distintosAnio?.anio === anio ? distintosAnio.paises : [], aLaVista })
  // La nota de la época (guerra, corrección de frontera) del país a la vista más cercano al centro que la tenga.
  const notaEpoca = anio != null && anioCargado === anio && !compactoDe(donde) ? notaCerca : null
  const enPlay = tocando && anio != null
  const veredicto = relato ? (enPlay ? relato.eseAnio ?? tr('Sin cambios de fronteras ese año.') : relato.veredicto) : null
  // La línea del oro dice UNA lista: lo iluminado (si alguien iluminó) o lo que no es como hoy (en un año histórico).
  const destacados = !iluminados.length && !enPlay && relato && anioCargado === anio ? relato.destacados : []
  // El play se detiene más en los años en que algo nace, se independiza o desaparece.
  // Más tiempo cuanto más pasó (para leer el titular y ver el destello): de 0.87 s con un cambio grande a 1.75 s con cinco.
  const pausa = useCallback((a: number) => {
    // En la historia larga cada paso es un tramo (años o décadas): se queda un poco más para leer qué cambió.
    const tl = esLargo(a, rangos) ? tramoLargoDe(indiceLargo, a) : null
    if (tl) { const c = tl.cambios_desde_el_anterior; const n = (c?.aparecen?.length ?? 0) + (c?.desaparecen?.length ?? 0); return 900 + 180 * Math.min(5, n) }
    const c = indice?.anios?.[String(a)]?.cambios_desde_el_anterior
    if (!c) return 220
    const grandes = (['independencia', 'aparecen', 'desaparecen', 'pierde_independencia'] as const).reduce((n, k) => n + (c[k]?.length ?? 0), 0)
    return grandes ? 650 + 220 * Math.min(5, grandes) : 450
  }, [indice, indiceLargo, rangos])

  const enPartida = juego.activa
  const ep = juego.partida ? juegoRef.current.estado() : null
  return <div ref={caja} className={`${s.mundo} ${juego.clase}`} data-donde={donde} data-modo={modo} data-piel={piel} data-testid="mundo" data-listo={listo || undefined}
    data-anio={anio ?? 'hoy'} data-partida={juego.partida?.id} data-paso={ep ? `${ep.turno}-${ep.paso}` : undefined}
    style={alto ? { height: alto } : undefined} onPointerDown={() => { if (registro.current) marcarActivo(registro.current) }}>
    <canvas ref={halo} className={s.halo} aria-hidden />
    <div ref={lienzoMapa} className={s.mapa} role="application" aria-label={anio == null ? tr('Globo de la Tierra con las fronteras de hoy') : tr('Globo de la Tierra con las fronteras de {anio}', { anio: textoAnio(anio) })} />
    <canvas ref={volumen} className={s.volumen} aria-hidden />
    <canvas ref={encima} className={s.encima} aria-hidden />
    {juego.ui.pines}

    {/* Cabecera: dónde estás en el tiempo (en una partida, su reloj: ModoPartida.tsx). */}
    {enPartida ? juego.ui.cabecera : <header className={s.cabecera}>
      <p className={s.ceja} data-veta>{tr('Mundo')} · <b>{anio == null ? tr('hoy') : textoAnio(anio)}</b>
        {modo === '2d' ? ` · ${tr('plano')}` : ''}</p>
      <Titulo className={s.titulo} data-veta data-encuadre-arriba>{anio == null ? trNodos('La Tierra, {hoy}', { hoy: <em>{tr('hoy')}</em> }) : trNodos('El mundo en {anio}', { anio: <em>{textoAnio(anio)}</em> })}</Titulo>
      {veredicto && <p key={veredicto} className={s.veredicto} data-veta data-play={enPlay || undefined} aria-live={enPlay ? 'polite' : undefined}>{veredicto}</p>}
      {!compacto && anio != null && tramoVista && <p className={s.vigencia} data-veta data-regimen={regimenDe(anio)} title={relato?.cuentaLarga ?? undefined}>
        <b>{tramoVista.desde === tramoVista.hasta ? tr('Mapa válido solo en {tramo}', { tramo: textoAnio(tramoVista.desde) }) : tr('Mapa válido de {tramo}', { tramo: textoTramo(tramoVista.desde, tramoVista.hasta) })}</b>
        {' · '}{regimenDe(anio) === 'difuso' ? tr('fronteras difusas: antes de 1648 eran zonas, no líneas') : tr('después de Westfalia (1648), líneas nítidas')}
        {' · '}{tr('Cliopatria; desde 1886, CShapes')}</p>}
      {/* En el panel, el tramo de validez en una línea corta bajo el titular. */}
      {compacto && anio != null && tramoVista && <p className={s.vigencia} data-veta data-regimen={regimenDe(anio)}>
        <b>{tramoVista.desde === tramoVista.hasta ? tr('Mapa válido solo en {tramo}', { tramo: textoAnio(tramoVista.desde) }) : tr('Mapa válido de {tramo}', { tramo: textoTramo(tramoVista.desde, tramoVista.hasta) })}</b>
        {' · '}{regimenDe(anio) === 'difuso' ? tr('fronteras difusas') : tr('líneas nítidas')}</p>}
      {!compacto && anio != null && !tramoVista && <p className={s.vigencia} data-veta title={relato?.cuentaLarga ?? undefined}>
        {tr('Fronteras vigentes el 1 de julio de {anio}', { anio })}{relato?.cuenta ? <> · {relato.cuenta}</> : null}
        {manifiesto?.historia_larga && anio < COSTURA + 4 ? <> · <b>{tr('desde 1886 cambia la fuente (CShapes)')}</b></> : null}</p>}
      {notaEpoca && !enPlay && <p className={s.notaEpoca} data-veta>{notaEpoca}</p>}
      {lineaLuz && iluminados.length > 0 && <p className={s.luz} data-veta title={nota ? nombresLuz.join(' · ') : undefined}><i aria-hidden />{lineaLuz}</p>}
      {destacados.length > 0 && <p className={s.oro} data-veta title={destacados.join(' · ')}><i aria-hidden /><b>{tramoVista ? tr('En oro, lo que cambió en este tramo:') : tr('En oro, lo que no es como hoy:')}</b> {destacados.join(' · ')}</p>}
      {/* Cómo leer la historia larga: la tierra sin Estado, lo sujeto a otro, las uniones y lo reconstruido (lo que trae el tramo). */}
      {tramoVista && <LeyendaLarga tramo={tramoVista} compacto={compacto} />}
    </header>}

    {/* Herramientas: 2D/3D, capas y Expandir (en el panel). */}
    <div className={s.herramientas} data-veta>
      <div className={s.modo} role="radiogroup" aria-label={tr('Vista del mapa')} data-modo={modo}>
        <span className={s.modoLuz} aria-hidden />
        <button role="radio" aria-checked={modo === '3d'} onClick={() => { if (modo !== '3d') void cambiarModo('3d') }} title={tr('Globo 3D (relieve en volumen)')}>3D</button>
        <button role="radio" aria-checked={modo === '2d'} onClick={() => { if (modo !== '2d') void cambiarModo('2d') }} title={tr('Mapa plano 2D')}>2D</button>
      </div>
      {modo === '3d' && !juego.activa && <button className={s.icono} aria-pressed={inclinado} aria-label={inclinado ? tr('Ver de frente') : tr('Inclinar: el relieve en volumen')}
        title={inclinado ? tr('Ver de frente') : tr('Inclinar: las montañas se levantan')} onClick={() => {
          const m = mapa.current; if (!m) return
          const subir = m.getPitch() <= 8
          m.easeTo({ pitch: subir ? 58 : 0, bearing: subir ? m.getBearing() - 12 : 0, zoom: subir ? Math.max(m.getZoom(), 3.2) : m.getZoom(), duration: 1400 })
        }}><Mountain size={15} aria-hidden /></button>}
      {juego.ui.herramientas}
      <button className={s.icono} aria-expanded={verCapas} aria-label={tr('Capas del mapa')} title={tr('Capas')} onClick={() => setVerCapas(v => !v)}><Layers size={15} aria-hidden /></button>
      {compacto && <a href="/mundo" className={s.icono} data-expandir aria-label={tr('Abrir Mundo en su sección')} title={tr('Expandir: Mundo a pantalla completa (Levy sigue a la mano)')}
        onClick={e => {
          // Como las demás vistas (Cabina › AbrirCompleto): en el escritorio, la pestaña a pantalla completa con el chat montado;
          // fuera del escritorio (teléfono, web suelta), la ruta /mundo. La cámara, el año y el modo viajan (control.ts).
          e.preventDefault()
          if (pantallaCompletaDisponible() && document.querySelector('[data-shell-main]')) verEnPantallaCompleta({ vista: 'mundo' })
          else router.push('/mundo')
        }}><Maximize2 size={14} aria-hidden /></a>}
      {verCapas && <div className={s.capas} role="group" aria-label={tr('Capas')} data-veta>
        {CAPAS.map(c => { const Ic = ICONO_CAPA[c]; return <button key={c} role="switch" aria-checked={capas[c]} onClick={() => setCapas(p => ({ ...p, [c]: !p[c] }))}>
          <Ic size={13} aria-hidden /><span>{tr(NOMBRE_CAPA[c])}</span><i aria-hidden />
        </button> })}
      </div>}
    </div>

    {/* Cómo leer el color: profundidad del mar y altura de la tierra (solo donde hay espacio). */}
    {!compacto && !enPartida && piel === 'noche' && capas.relieve && manifiesto?.relieve && <figure className={s.leyenda} data-veta aria-label={tr('Leyenda del relieve: profundidad del mar y altura de la tierra')}>
      <figcaption>{tr('Profundidad')} <i aria-hidden>·</i> {tr('altura')}</figcaption>
      <span className={s.leyendaBarra} style={{ background: degradadoLeyenda() }} aria-hidden>
        <i style={{ left: `${posLeyenda(-200) * 100}%` }} />
        <i data-cero style={{ left: `${posLeyenda(0) * 100}%` }} />
      </span>
      <span className={s.leyendaMarcas} aria-hidden>
        {/* Tres marcas que nunca se pisan: el fondo, el nivel del mar (el 0) y la cumbre. */}
        {([[-6000, '−6 km'], [0, tr('nivel del mar')], [6000, '6 km']] as const).map(([m, t]) =>
          <small key={m} style={{ left: `${posLeyenda(m) * 100}%` }}>{t}</small>)}
      </span>
    </figure>}

    {/* Las pieles, como el botón de capas de Google Maps: la misma Tierra de noche, en foto o en papel. */}
    {!enPartida && <SelectorPiel piel={piel} abierto={verPieles} setAbierto={setVerPieles} muestraSatelite={muestraSatelite}
      onPiel={p => { setPiel(p); setVerPieles(false); if (registro.current) marcarActivo(registro.current) }} />}
    {sinFoto && <p className={s.llegando} role="status" data-veta><i aria-hidden />{tr('La foto satelital aún no está en este equipo (arbrain/scripts/mundo/descargar.mjs satelite): por ahora, el relieve.')}</p>}

    {/* El tiempo. */}
    {enPartida ? juego.ui.abajo
      : <LineaTiempo rango={rango} rangos={rangos} anio={anio} compacto={compacto || reglaAngosta} onAnio={setAnio} tocando={tocando} setTocando={setTocando} cargado={anio == null || anioCargado === anio} pausa={pausa} />}

    {ficha && !enPartida && <FichaEntidad ficha={ficha} compacto={compacto} onCerrar={() => setFicha(null)} />}

    {/* La fuente, siempre a la vista. */}
    <footer className={s.fuentes} aria-label={tr('Fuentes de los datos')}>
      {fuentesVisibles.length ? <button type="button" className={s.fuentesBoton} data-veta aria-expanded={verFuentes} onClick={() => setVerFuentes(v => !v)} title={tr('Fuentes y licencias')}>
        <span className={s.fuentesCeja}>{tr('Fuentes')}</span>{fuentesVisibles.map((f, i) => <span key={f.id}>{i > 0 && <i aria-hidden>·</i>}{f.corto}</span>)}
      </button> : <span data-veta>{leido ? tr('Sin datos todavía') : tr('Leyendo los datos…')}</span>}
    </footer>
    {verFuentes && fuentesVisibles.length > 0 && <div className={s.fuentesLista} role="dialog" aria-label={tr('Fuentes y licencias')} data-veta>
      {fuentesVisibles.map(f => <p key={f.id}>{/^https?:\/\//.test(f.url) ? <a href={f.url} target="_blank" rel="noreferrer">{f.texto}</a> : <b>{f.texto}</b>}{f.licencia && <small>{f.licencia}</small>}</p>)}
    </div>}

    {/* Lo que falta, dicho con honestidad. */}
    {leido && !manifiesto && <div className={s.aviso} role="status">
      <b>{tr('Los datos del planeta todavía no están en este equipo.')}</b>
      <span>{errorDatos ? tr('No se pudieron leer ({error}).', { error: errorDatos }) : tr('Se descargan de fuentes abiertas con arbrain/scripts/mundo; en cuanto lleguen, el globo los pinta solo.')}</span>
    </div>}
    {manifiesto && falta.length > 0 && <p className={s.llegando} role="status" data-veta><i aria-hidden />{tr('Llegando: {lista}', { lista: falta.join(', ') })}</p>}
    {errorMapa && <div className={s.aviso} role="alert"><b>{tr('El globo no pudo encenderse.')}</b><span>{errorMapa}</span></div>}

    {info && <div className={s.info} style={{ left: info.x, top: info.y }} role="tooltip">
      <b>{info.nombre}</b>{info.otro && <small>{info.otro}</small>}{info.detalle && <em>{info.detalle}</em>}{info.nota && <small data-nota>{info.nota}</small>}
    </div>}
  </div>
}

/**
 * El selector de piel (Google Maps › Capas): una muestra con la piel a la vista; al tocarla se abren las tres, cada una con
 * su muestra (la satélite es una tesela real de la foto) y su carácter en una línea. Cambiar no mueve nada más.
 */
function SelectorPiel({ piel, abierto, setAbierto, onPiel, muestraSatelite }: {
  piel: Piel; abierto: boolean; setAbierto: (v: boolean | ((v: boolean) => boolean)) => void; onPiel: (p: Piel) => void; muestraSatelite: string | null
}) {
  const muestra = (p: Piel) => <span className={s.pielMuestra} data-muestra={p} aria-hidden
    style={p === 'satelite' && muestraSatelite ? { backgroundImage: `radial-gradient(circle at 50% 50%, transparent 58%, rgba(0,0,0,0.35) 100%), url("${muestraSatelite}")` } : undefined} />
  return <div className={s.pieles} data-veta data-abierto={abierto || undefined} onKeyDown={e => { if (e.key === 'Escape') setAbierto(false) }}>
    {abierto && <div className={s.pielesLista} role="radiogroup" aria-label={tr('Piel del mapa')}>
      {PIELES.map(p => <button key={p} type="button" role="radio" aria-checked={p === piel} title={tr(DICHO_PIEL[p])} onClick={() => onPiel(p)} data-piel-opcion={p}>
        {muestra(p)}<span className={s.pielNombre}>{tr(NOMBRE_PIEL[p])}</span>
      </button>)}
    </div>}
    <button type="button" className={s.pielActual} aria-expanded={abierto} aria-label={tr('Piel del mapa: {piel}. Cambiar', { piel: tr(NOMBRE_PIEL[piel]) })}
      title={tr('Piel: noche, satélite o papel')} onClick={() => setAbierto(v => !v)} data-piel-boton>
      {muestra(piel)}<span className={s.pielNombre}><Layers size={11} aria-hidden />{tr(NOMBRE_PIEL[piel])}</span>
    </button>
  </div>
}

/** La piel que de verdad se pinta: la satélite sin su foto en este equipo se apoya en el relieve de la noche. */
function pielBase(m: MapaML, p: Piel): Piel { return p === 'satelite' && !m.getSource('satelite') ? 'noche' : p }

// ── El fondo del globo: halo, luz del borde, volumen y penumbras ─────────────────────────────────────────────────────

interface Fondo {
  ancho: number; alto: number; dpr: number; g: number; disco: number; cx: number; cy: number; r: number
  transitando: boolean; yLat: (lat: number) => number; mundo: number; latCentro: number
  /** Dónde cae la luz (px CSS): lo iluminado, o lo que se mira. Lo demás se retira a la penumbra violeta. */
  foco: { x: number; y: number; r: number } | null; hayLuz: boolean
  /** La piel (pieles.ts): cada una tiene su vacío, su penumbra y su luz del borde. */
  piel: Piel
}

/**
 * El foco de la luz en pantalla. Con algo iluminado (por Levy o por un clic), el cuadro de lo iluminado; si no, lo que se
 * mira: el centro del planeta, corrido hacia la luz del noroeste. Así la tierra nunca está toda igual de encendida.
 */
function focoDeLuz(m: MapaML, iluminados: ReadonlySet<string>, paises: readonly Pais[], d: { cx: number; cy: number; r: number }): { x: number; y: number; r: number } | null {
  if (iluminados.size) {
    const tr = m.transform as unknown as { isLocationOccluded?: (ll: { lng: number; lat: number }) => boolean }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const p of paises) {
      if (!iluminados.has(p.clave)) continue
      const [w, sur, e, n] = p.caja
      for (const [lon, lat] of [[p.lon, p.lat], [w, sur], [e, sur], [w, n], [e, n], [(w + e) / 2, (sur + n) / 2]]) {
        if (tr.isLocationOccluded?.({ lng: lon, lat })) continue
        const q = m.project([lon, lat])
        if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) continue
        x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y)
      }
    }
    if (Number.isFinite(x0)) return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, r: Math.max(40, Math.hypot(x1 - x0, y1 - y0) / 2) }
  }
  return { x: d.cx - d.r * 0.1, y: d.cy - d.r * 0.08, r: d.r * 0.6 }
}
let lienzoFilo: HTMLCanvasElement | OffscreenCanvas | null = null

/**
 * La luz del sol en el borde del planeta (Luminorphism: el oro es la luz). Viene del noroeste, como el sombreado del relieve.
 * Concéntrica por construcción: un anillo radial centrado en el globo, cuya intensidad baja con el coseno del ángulo a la luz
 * (una máscara lineal a lo largo del eje de la luz), así que se lee como luz que roza el limbo, nunca como un disco corrido.
 * `dentro`: el filo fino sobre la esfera (va encima del mapa); si no, el resplandor de afuera (va detrás).
 */
function pintarFiloDeLuz(ctx: CanvasRenderingContext2D, f: Fondo, dentro: boolean, tono: readonly [number, number, number] = [255, 172, 61]) {
  const { cx, cy, r, ancho, alto, dpr } = f
  const W = Math.round(ancho * dpr), H = Math.round(alto * dpr)
  if (!lienzoFilo || lienzoFilo.width !== W || lienzoFilo.height !== H) {
    lienzoFilo = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H })
  }
  const o = lienzoFilo.getContext('2d') as CanvasRenderingContext2D | null
  if (!o) return
  o.setTransform(1, 0, 0, 1, 0, 0); o.globalCompositeOperation = 'source-over'; o.clearRect(0, 0, W, H); o.scale(dpr, dpr)
  const anillo = dentro ? o.createRadialGradient(cx, cy, r * 0.955, cx, cy, r * 1.002) : o.createRadialGradient(cx, cy, r * 0.995, cx, cy, r * 1.17)
  const c = (a: number) => `rgba(${tono[0]},${tono[1]},${tono[2]},${a})`
  if (dentro) {
    anillo.addColorStop(0, c(0)); anillo.addColorStop(0.7, c(0.10)); anillo.addColorStop(0.94, c(0.42)); anillo.addColorStop(1, c(0))
  } else {
    anillo.addColorStop(0, c(0.5)); anillo.addColorStop(0.08, c(0.26)); anillo.addColorStop(0.3, c(0.07)); anillo.addColorStop(1, c(0))
  }
  o.fillStyle = anillo; o.fillRect(0, 0, ancho, alto)
  // La máscara: plena en el punto del limbo que mira a la luz, nada a 90° de ella.
  const ux = -Math.SQRT1_2, uy = -Math.SQRT1_2
  const mascara = o.createLinearGradient(cx, cy, cx + ux * r, cy + uy * r)
  mascara.addColorStop(0, 'rgba(0,0,0,0)'); mascara.addColorStop(0.3, 'rgba(0,0,0,0.12)'); mascara.addColorStop(0.7, 'rgba(0,0,0,0.6)'); mascara.addColorStop(1, 'rgba(0,0,0,1)')
  o.globalCompositeOperation = 'destination-in'
  o.fillStyle = mascara; o.fillRect(0, 0, ancho, alto)
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalCompositeOperation = dentro ? 'source-over' : 'lighter'
  ctx.globalAlpha = f.disco
  ctx.drawImage(lienzoFilo as CanvasImageSource, 0, 0)
  ctx.restore()
}

/** Halo detrás y volumen encima del globo (o la penumbra de los polos en el plano). Solo se llama si cambió la geometría. */
function pintarFondo(h: HTMLCanvasElement, v: HTMLCanvasElement, f: Fondo) {
  const hx = h.getContext('2d'), vx = v.getContext('2d')
  if (!hx || !vx) return
  hx.setTransform(1, 0, 0, 1, 0, 0); vx.setTransform(1, 0, 0, 1, 0, 0)
  hx.clearRect(0, 0, h.width, h.height); vx.clearRect(0, 0, v.width, v.height)
  const { ancho, alto, dpr, cx, cy, r, disco } = f
  const T = TINTAS[f.piel]
  const PENUMBRA = (a: number) => `rgba(${T.penumbra[0]},${T.penumbra[1]},${T.penumbra[2]},${a})`
  const [vr, vg, vb] = [1, 3, 5].map(i => parseInt(T.vacio.slice(i, i + 2), 16))
  const VACIO = (a: number) => `rgba(${vr},${vg},${vb},${a})`
  const NOCHE = T.vacio
  if (disco > 0.01 && f.piel === 'satelite') pintarGloboSatelite(hx, vx, f, PENUMBRA)
  else if (disco > 0.01 && f.piel === 'papel') pintarGloboPapel(hx, vx, f, PENUMBRA)
  else if (disco > 0.01) {
    // La atmósfera: violeta, concéntrica, que se apaga hacia el vacío (la penumbra alrededor de lo que importa).
    hx.save(); hx.scale(dpr, dpr); hx.globalAlpha = disco
    const atm = hx.createRadialGradient(cx, cy, r * 0.97, cx, cy, r * 1.3)
    atm.addColorStop(0, 'rgba(140,39,241,0.34)'); atm.addColorStop(0.16, 'rgba(118,40,214,0.15)'); atm.addColorStop(0.5, 'rgba(88,30,168,0.05)'); atm.addColorStop(1, 'rgba(60,20,120,0)')
    hx.fillStyle = atm; hx.fillRect(0, 0, ancho, alto)
    hx.restore()
    pintarFiloDeLuz(hx, f, false)
    // Volumen: claroscuro sobre la esfera; la cara lejos de la luz se hunde en violeta.
    vx.save(); vx.scale(dpr, dpr); vx.globalAlpha = disco
    vx.beginPath(); vx.arc(cx, cy, r * 1.002, 0, Math.PI * 2); vx.clip()
    const vol = vx.createRadialGradient(cx - r * 0.38, cy - r * 0.42, r * 0.1, cx - r * 0.2, cy - r * 0.2, r * 1.45)
    vol.addColorStop(0, 'rgba(255,170,80,0.06)'); vol.addColorStop(0.42, 'rgba(0,0,0,0)'); vol.addColorStop(0.78, 'rgba(14,4,30,0.30)'); vol.addColorStop(1, 'rgba(6,2,14,0.72)')
    vx.fillStyle = vol; vx.fillRect(0, 0, ancho, alto)
    const borde = vx.createRadialGradient(cx, cy, r * 0.86, cx, cy, r)
    borde.addColorStop(0, 'rgba(120,50,230,0)'); borde.addColorStop(1, 'rgba(150,70,255,0.2)')
    vx.fillStyle = borde; vx.fillRect(0, 0, ancho, alto)
    // El foco: la luz sobre lo que importa ahora; lo demás del planeta, en penumbra violeta (más honda si alguien iluminó algo).
    if (f.foco) {
      const fo = vx.createRadialGradient(f.foco.x, f.foco.y, f.foco.r * 0.85, f.foco.x, f.foco.y, f.foco.r * 0.85 + Math.max(r * 0.9, f.foco.r * 1.4))
      fo.addColorStop(0, PENUMBRA(0)); fo.addColorStop(0.55, PENUMBRA(f.hayLuz ? 0.22 : 0.14)); fo.addColorStop(1, PENUMBRA(f.hayLuz ? 0.44 : 0.34))
      vx.fillStyle = fo; vx.fillRect(0, 0, ancho, alto)
    }
    vx.restore()
    pintarFiloDeLuz(vx, f, true)
  } else if (f.g === 0) {
    // Plano: el foco (lo que se mira o lo iluminado) en luz y lo demás en penumbra violeta; los polos se disuelven en la noche.
    // Mercator infla los casquetes: sin esto, el hielo de la Antártida era lo más brillante del mapa y se comía una quinta
    // parte del panel. El mundo habitado (57° S a 78° N) queda en luz; más allá, la noche.
    vx.save(); vx.scale(dpr, dpr)
    const fo = f.foco ?? { x: cx, y: cy, r: Math.min(ancho, alto) * 0.35 }
    const vi = vx.createRadialGradient(fo.x, fo.y, fo.r, fo.x, fo.y, fo.r + Math.hypot(ancho, alto) * 0.55)
    const k = T.claro ? 0.6 : 1
    vi.addColorStop(0, PENUMBRA(0)); vi.addColorStop(1, PENUMBRA((f.hayLuz ? 0.5 : 0.38) * k))
    vx.fillStyle = vi; vx.fillRect(0, 0, ancho, alto)
    const polo = (yClaro: number, yOscuro: number, yFin: number, tope: number) => {
      if (![yClaro, yOscuro].every(Number.isFinite) || Math.abs(yOscuro - yClaro) < 1) return
      const gr = vx.createLinearGradient(0, yClaro, 0, yOscuro)
      gr.addColorStop(0, VACIO(0)); gr.addColorStop(1, VACIO(tope))
      vx.fillStyle = gr
      const arriba = yOscuro < yClaro
      if (arriba) vx.fillRect(0, yOscuro, ancho, yClaro - yOscuro); else vx.fillRect(0, yClaro, ancho, yOscuro - yClaro)
      // Del casquete al borde del mundo la penumbra se va cerrando hasta la noche entera, sin una línea dura en el borde (±85°).
      if (Number.isFinite(yFin) && Math.abs(yFin - yOscuro) >= 1) {
        const cierre = vx.createLinearGradient(0, yOscuro, 0, yFin)
        cierre.addColorStop(0, VACIO(tope)); cierre.addColorStop(1, NOCHE)
        vx.fillStyle = cierre
        if (arriba) vx.fillRect(0, yFin, ancho, yOscuro - yFin); else vx.fillRect(0, yOscuro, ancho, yFin - yOscuro)
      }
      // Un píxel de traslape con el degradado: sin él, el borde fraccionario dejaba un hilo más claro.
      vx.fillStyle = NOCHE
      if (arriba) vx.fillRect(0, 0, ancho, Math.max(0, yFin + 1)); else vx.fillRect(0, yFin - 1, ancho, Math.max(0, alto - yFin + 1))
    }
    polo(f.yLat(70), f.yLat(82), f.yLat(85.05), 0.78); polo(f.yLat(-55), f.yLat(-64), f.yLat(-85.05), 0.9)
    vx.restore()
  }
  // A media transición, los casquetes polares se estiran en columnas: se cubren con la noche del fondo.
  if (f.transitando) {
    const { arriba, abajo } = bordesTransicion(f.g, { alto, mundo: f.mundo, latCentro: f.latCentro, radio: r, cy })
    vx.save(); vx.scale(dpr, dpr); vx.fillStyle = NOCHE
    const b = 18
    if (arriba > 0) { const gr = vx.createLinearGradient(0, arriba - b, 0, arriba + 2); gr.addColorStop(0, NOCHE); gr.addColorStop(1, VACIO(0)); vx.fillRect(0, 0, ancho, Math.max(0, arriba - b)); vx.fillStyle = gr; vx.fillRect(0, arriba - b, ancho, b + 2); vx.fillStyle = NOCHE }
    if (abajo < alto) { const gr = vx.createLinearGradient(0, abajo - 2, 0, abajo + b); gr.addColorStop(0, VACIO(0)); gr.addColorStop(1, NOCHE); vx.fillStyle = gr; vx.fillRect(0, abajo - 2, ancho, b + 2); vx.fillStyle = NOCHE; vx.fillRect(0, abajo + b, ancho, alto) }
    vx.restore()
  }
}

/**
 * Satélite: la Tierra vista desde el espacio. Una atmósfera azul fina en el limbo (la de las fotos de la NASA, sin el halo
 * violeta de la marca), la cara lejos del sol más oscura y una bruma azul en el borde del disco. La luz del borde es blanca.
 */
function pintarGloboSatelite(hx: CanvasRenderingContext2D, vx: CanvasRenderingContext2D, f: Fondo, PENUMBRA: (a: number) => string) {
  const { ancho, alto, dpr, cx, cy, r, disco } = f
  hx.save(); hx.scale(dpr, dpr); hx.globalAlpha = disco
  const atm = hx.createRadialGradient(cx, cy, r * 0.985, cx, cy, r * 1.11)
  atm.addColorStop(0, 'rgba(160,205,255,0.62)'); atm.addColorStop(0.16, 'rgba(110,165,255,0.30)'); atm.addColorStop(0.5, 'rgba(60,110,230,0.08)'); atm.addColorStop(1, 'rgba(40,80,200,0)')
  hx.fillStyle = atm; hx.fillRect(0, 0, ancho, alto)
  const lejos = hx.createRadialGradient(cx, cy, r, cx, cy, r * 1.45)
  lejos.addColorStop(0, 'rgba(50,90,200,0.10)'); lejos.addColorStop(1, 'rgba(30,60,160,0)')
  hx.fillStyle = lejos; hx.fillRect(0, 0, ancho, alto)
  hx.restore()
  pintarFiloDeLuz(hx, f, false, [210, 228, 255])
  vx.save(); vx.scale(dpr, dpr); vx.globalAlpha = disco
  vx.beginPath(); vx.arc(cx, cy, r * 1.002, 0, Math.PI * 2); vx.clip()
  const vol = vx.createRadialGradient(cx - r * 0.38, cy - r * 0.42, r * 0.1, cx - r * 0.2, cy - r * 0.2, r * 1.45)
  vol.addColorStop(0, 'rgba(255,255,255,0.05)'); vol.addColorStop(0.45, 'rgba(0,0,0,0)'); vol.addColorStop(0.8, 'rgba(0,2,10,0.26)'); vol.addColorStop(1, 'rgba(0,1,6,0.62)')
  vx.fillStyle = vol; vx.fillRect(0, 0, ancho, alto)
  const bruma = vx.createRadialGradient(cx, cy, r * 0.82, cx, cy, r)
  bruma.addColorStop(0, 'rgba(120,170,255,0)'); bruma.addColorStop(1, 'rgba(140,190,255,0.30)')
  vx.fillStyle = bruma; vx.fillRect(0, 0, ancho, alto)
  if (f.foco) {
    const fo = vx.createRadialGradient(f.foco.x, f.foco.y, f.foco.r * 0.85, f.foco.x, f.foco.y, f.foco.r * 0.85 + Math.max(r * 0.9, f.foco.r * 1.4))
    fo.addColorStop(0, PENUMBRA(0)); fo.addColorStop(0.55, PENUMBRA(f.hayLuz ? 0.24 : 0.1)); fo.addColorStop(1, PENUMBRA(f.hayLuz ? 0.46 : 0.24))
    vx.fillStyle = fo; vx.fillRect(0, 0, ancho, alto)
  }
  vx.restore()
  pintarFiloDeLuz(vx, f, true, [225, 238, 255])
}

let lienzoTrama: HTMLCanvasElement | OffscreenCanvas | null = null
/**
 * Papel: el globo como lámina de atlas. Sobre el pliego proyecta una sombra cálida; su cara lejos de la luz se sombrea con
 * trama de grabado (rayas finas, y cruzadas en lo más hondo) en lugar de con un degradado; lo enmarca un doble filete de tinta.
 */
function pintarGloboPapel(hx: CanvasRenderingContext2D, vx: CanvasRenderingContext2D, f: Fondo, PENUMBRA: (a: number) => string) {
  const { ancho, alto, dpr, cx, cy, r, disco } = f
  // La sombra del globo sobre el papel (abajo a la derecha: la luz viene del noroeste).
  hx.save(); hx.scale(dpr, dpr); hx.globalAlpha = disco
  const sx = cx + r * 0.06, sy = cy + r * 0.09
  const so = hx.createRadialGradient(sx, sy, r * 0.9, sx, sy, r * 1.16)
  so.addColorStop(0, 'rgba(96,66,34,0.22)'); so.addColorStop(0.45, 'rgba(96,66,34,0.08)'); so.addColorStop(1, 'rgba(96,66,34,0)')
  hx.fillStyle = so; hx.fillRect(0, 0, ancho, alto)
  hx.restore()
  // La trama: rayas a 45° en la cara de sombra, cruzadas en el creciente más hondo.
  const W = Math.round(ancho * dpr), H = Math.round(alto * dpr)
  if (!lienzoTrama || lienzoTrama.width !== W || lienzoTrama.height !== H) lienzoTrama = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H })
  const o = lienzoTrama.getContext('2d') as CanvasRenderingContext2D | null
  if (o) {
    const capa = (angulo: number, paso: number, desde: number, alfa: number) => {
      o.setTransform(1, 0, 0, 1, 0, 0); o.globalCompositeOperation = 'source-over'; o.clearRect(0, 0, W, H); o.scale(dpr, dpr)
      o.save(); o.beginPath(); o.arc(cx, cy, r * 0.999, 0, Math.PI * 2); o.clip()
      o.strokeStyle = 'rgba(52,36,20,1)'; o.lineWidth = 0.6
      o.translate(cx, cy); o.rotate(angulo)
      o.beginPath()
      for (let d = -r * 1.5; d <= r * 1.5; d += paso) { o.moveTo(-r * 1.5, d); o.lineTo(r * 1.5, d) }
      o.stroke(); o.restore()
      // La máscara: nada del lado de la luz, plena en el limbo opuesto.
      const lx = cx - r * 0.5, ly = cy - r * 0.55
      const ma = o.createRadialGradient(lx, ly, r * desde, lx, ly, r * 1.85)
      ma.addColorStop(0, 'rgba(0,0,0,0)'); ma.addColorStop(0.45, 'rgba(0,0,0,0.35)'); ma.addColorStop(1, 'rgba(0,0,0,1)')
      o.globalCompositeOperation = 'destination-in'; o.fillStyle = ma; o.fillRect(0, 0, ancho, alto)
      vx.save(); vx.setTransform(1, 0, 0, 1, 0, 0); vx.globalAlpha = disco * alfa; vx.drawImage(lienzoTrama as CanvasImageSource, 0, 0); vx.restore()
    }
    capa(-Math.PI / 4, 3.4, 0.95, 0.42)
    capa(Math.PI / 4, 4.2, 1.35, 0.3)
  }
  vx.save(); vx.scale(dpr, dpr); vx.globalAlpha = disco
  // Un velo cálido en el limbo (el papel se tiñe hacia el borde de la lámina) y el foco: lejos de lo que importa, el pliego.
  vx.save(); vx.beginPath(); vx.arc(cx, cy, r * 1.002, 0, Math.PI * 2); vx.clip()
  const borde = vx.createRadialGradient(cx, cy, r * 0.8, cx, cy, r)
  borde.addColorStop(0, 'rgba(150,110,60,0)'); borde.addColorStop(1, 'rgba(150,110,60,0.16)')
  vx.fillStyle = borde; vx.fillRect(0, 0, ancho, alto)
  if (f.foco && f.hayLuz) {
    const fo = vx.createRadialGradient(f.foco.x, f.foco.y, f.foco.r * 0.85, f.foco.x, f.foco.y, f.foco.r * 0.85 + Math.max(r * 0.9, f.foco.r * 1.4))
    fo.addColorStop(0, PENUMBRA(0)); fo.addColorStop(1, PENUMBRA(0.3))
    vx.fillStyle = fo; vx.fillRect(0, 0, ancho, alto)
  }
  vx.restore()
  // El doble filete del grabado.
  vx.strokeStyle = 'rgba(40,28,16,0.9)'; vx.lineWidth = 1.3
  vx.beginPath(); vx.arc(cx, cy, r, 0, Math.PI * 2); vx.stroke()
  vx.strokeStyle = 'rgba(40,28,16,0.55)'; vx.lineWidth = 0.6
  vx.beginPath(); vx.arc(cx, cy, r + 5, 0, Math.PI * 2); vx.stroke()
  vx.restore()
}

/**
 * La línea del tiempo (17 dic 2026, mundo de 3000 años): de 1000 a. C. a hoy en una escala POR TRAMOS (lo reciente tiene más
 * espacio: tiempo.ts › escalaTiempo), con accesos por era, imán a los años donde cambia el dato y la costura de 1886 a la
 * vista (ahí cambia la fuente). El play va de cambio en cambio (nunca inventa años intermedios); desde 1886, año con año.
 * Teclado: ← → al cambio anterior o siguiente, Re Pág/Av Pág ±100 años, Inicio y Fin.
 */
function LineaTiempo({ rango, rangos, anio, compacto, onAnio, tocando, setTocando, cargado, pausa }: {
  rango: readonly [number, number] | null; rangos: Rangos; anio: number | null; compacto: boolean; onAnio: (a: number | null) => void
  tocando: boolean; setTocando: (v: boolean | ((v: boolean) => boolean)) => void; cargado: boolean; pausa: (anio: number) => number
}) {
  const [arrastre, setArrastre] = useState<number | null>(null)
  const t = useRef<ReturnType<typeof setTimeout> | null>(null)
  const arrastrando = useRef(false)
  const escala = useMemo(() => rango ? escalaTiempo(rango[0], rango[1] + 1) : null, [rango?.[0], rango?.[1]]) // eslint-disable-line react-hooks/exhaustive-deps
  // Reproducir: de cambio en cambio (desde el año a la vista, o desde el principio si está en hoy).
  useEffect(() => {
    if (!tocando || !rango || !cargado) return
    const id = setTimeout(() => {
      const sig = anio == null ? rango[0] : siguienteCambio(anio, rangos)
      onAnio(sig)
      if (sig == null) setTocando(false)
    }, anio == null ? 0 : pausa(anio))
    return () => clearTimeout(id)
  }, [tocando, anio, rango, rangos, onAnio, cargado, pausa, setTocando])
  if (!rango || !escala) return <div className={s.tiempo} data-vacio data-veta data-encuadre-abajo>
    <span className={s.tiempoEtiqueta}>{tr('Fronteras de hoy')}</span>
    <span className={s.tiempoNota}>{tr('La historia llega con los datos.')}</span>
  </div>
  const [desde, hasta] = rango
  const HOY = hasta + 1
  const largo = desde < (rangos.corto?.[0] ?? COSTURA)
  const valor = arrastre ?? anio ?? HOY
  const pct = (v: number) => `${escala.pos(v) * 100}%`
  const marcas = marcasDe(escala, compacto)
  const fijar = (v: number, ya = false) => {
    setArrastre(v)
    if (t.current) clearTimeout(t.current)
    t.current = setTimeout(() => { setArrastre(null); onAnio(v >= HOY ? null : v) }, ya ? 0 : 140)
  }
  const era = eraDe(valor >= HOY ? null : valor)
  const tecla = (e: React.KeyboardEvent) => {
    const a = anio
    let v: number | null | undefined
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') v = a == null ? undefined : siguienteCambio(a, rangos)
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') v = anteriorCambio(a, rangos)
    else if (e.key === 'PageUp') v = Math.min(HOY, (a ?? HOY) + 100)
    else if (e.key === 'PageDown') v = Math.max(desde, (a ?? HOY) - 100)
    else if (e.key === 'Home') v = desde
    else if (e.key === 'End') v = null
    else return
    e.preventDefault(); setTocando(false)
    if (v !== undefined) fijar(v ?? HOY, true)
  }
  const costura = rangos.corto?.[0] ?? COSTURA
  // Arrastre propio con puntero (17 dic 2026): en iOS el range nativo invisible solo se mueve si el dedo cae en su
  // pulgar nativo, que no coincide con el punto dibujado. La pista entera recibe el dedo (o el ratón): tocar salta,
  // arrastrar recorre, y el año se imanta a los cambios como con el teclado. El input queda para teclado y lectores.
  const anioDePuntero = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const p = Math.min(1, Math.max(0, (e.clientX - r.left) / Math.max(1, r.width)))
    const v = escala.anio(p)
    return v >= HOY ? HOY : imanar(v, rangos, escala)
  }
  const bajar = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    arrastrando.current = true
    setTocando(false)
    fijar(anioDePuntero(e))
  }
  const mover = (e: React.PointerEvent<HTMLDivElement>) => { if (arrastrando.current) fijar(anioDePuntero(e)) }
  const soltar = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!arrastrando.current) return
    arrastrando.current = false
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    fijar(anioDePuntero(e), true)
  }
  return <div className={s.tiempo} data-hoy={valor >= HOY || undefined} data-tocando={tocando || undefined} data-largo={largo || undefined} data-veta data-encuadre-abajo>
    {/* Accesos por era: cada uno salta al principio de su edad; la de ahora va encendida. */}
    {largo && <div className={s.tiempoEras} role="group" aria-label={tr('Eras')}>
      {ERAS.filter(e => e.desde >= desde || (e.hasta ?? HOY) >= desde).map(e => <button key={e.id} type="button" aria-pressed={era.id === e.id} title={tr(e.dicho)}
        onClick={() => { setTocando(false); fijar(Math.max(desde, e.desde), true) }}>{tr(compacto ? e.corto : e.nombre)}</button>)}
    </div>}
    <button type="button" className={s.tiempoPlay} aria-pressed={tocando} aria-label={tocando ? tr('Pausar el recorrido del tiempo') : tr('Recorrer las fronteras de cambio en cambio')}
      title={tocando ? tr('Pausar') : tr('Recorrer el tiempo')} onClick={() => { if (!tocando && (anio == null || anio >= hasta)) onAnio(desde); setTocando(v => !v) }}>
      {tocando ? <Pause size={13} aria-hidden /> : <Play size={13} aria-hidden />}
    </button>
    <div className={s.tiempoPista} data-testid="tiempo-pista" onPointerDown={bajar} onPointerMove={mover} onPointerUp={soltar}
      onPointerCancel={() => { arrastrando.current = false }}>
      <div className={s.tiempoRiel} aria-hidden>
        {/* El régimen en la regla: antes de 1648, la pista misma se difumina (fronteras que eran zonas). */}
        {largo && <span className={s.tiempoDifuso} style={{ left: 0, width: pct(Math.min(WESTFALIA, HOY)) }} />}
        {marcas.map(m => <span key={m.anio} className={s.tiempoMarca} data-tipo={m.tipo} data-borde={escala.pos(m.anio) < 0.04 || undefined} style={{ left: pct(m.anio) }}
          title={m.tipo === 'costura' ? tr('1886: cambia la fuente (Cliopatria → CShapes)') : m.tipo === 'westfalia' ? tr('1648, Paz de Westfalia: de aquí en adelante, fronteras nítidas') : undefined}><small>{m.texto}</small></span>)}
        {largo && !marcas.some(m => m.tipo === 'costura') && <span className={s.tiempoMarca} data-tipo="costura" style={{ left: pct(costura) }} />}
        <span className={s.tiempoMarca} data-hoy style={{ left: '100%' }}><small>{tr('Hoy')}</small></span>
        <span className={s.tiempoLleno} style={{ width: pct(Math.min(valor, HOY)) }} />
        <span className={s.tiempoPunto} style={{ left: pct(Math.min(valor, HOY)) }}><b>{valor >= HOY ? tr('Hoy') : textoAnio(valor)}</b></span>
      </div>
      <input type="range" min={0} max={1000} step={1} value={Math.round(escala.pos(Math.min(valor, HOY)) * 1000)} aria-label={tr('Año de las fronteras')}
        aria-valuetext={valor >= HOY ? tr('Hoy') : textoAnio(valor)} onKeyDown={tecla}
        onChange={e => { setTocando(false); const v = escala.anio(Number(e.target.value) / 1000); fijar(v >= HOY ? HOY : imanar(v, rangos, escala)) }} className={s.tiempoEntrada} />
    </div>
  </div>
}

/** Cómo leer la historia larga, en una línea: la tierra sin Estado, lo reclamado y lo reconstruido (lo que este tramo trae). */
function LeyendaLarga({ tramo, compacto }: { tramo: TramoLargo; compacto: boolean }) {
  return <p className={s.leyendaLarga} data-veta role="note" aria-label={tr('Cómo leer este mapa')}>
    <span><i data-muestra="sin-estado" aria-hidden />{compacto ? tr('sin Estado o sin dato') : tr('pueblos sin Estado o sin dato')}</span>
    {(tramo.sujetas ?? 0) > 0 && <span><i data-muestra="reclamo" aria-hidden />{compacto ? tr('sujeto a otro') : tr('sujeto a otro (reclamado, no controlado)')}</span>}
    {(tramo.uniones ?? 0) > 0 && <span><i data-muestra="union" aria-hidden />{tr('unión o alianza')}</span>}
    {(tramo.reconstruidas ?? 0) > 0 && <span><i data-muestra="reconstruida" aria-hidden />{tr('reconstruido por Arbrain · fuentes en la ficha')}</span>}
  </p>
}

/** La ficha de una entidad tocada: nombres, tramo, forma y confianza (si es reconstruida) y sus fuentes con enlace. */
function FichaEntidad({ ficha, compacto, onCerrar }: { ficha: Ficha; compacto: boolean; onCerrar: () => void }) {
  const p = ficha.props
  const txt = (k: string) => typeof p[k] === 'string' && (p[k] as string).trim() ? (p[k] as string).trim() : null
  const reconstruida = p.clase === 'reconstruida'
  const desde = typeof p.desde === 'number' ? p.desde : null, hasta = typeof p.hasta === 'number' ? p.hasta : null
  const original = reconstruida ? txt('nombre') : txt('nombre_en')
  const fuentes: { cita: string; url: string }[] = reconstruida
    ? leerLista(p.fuentes).map(f => f as { cita?: unknown; url?: unknown }).filter(f => typeof f?.url === 'string').map(f => ({ cita: String(f.cita ?? f.url), url: String(f.url) }))
    : [
        { cita: tr('Cliopatria v0.2.2 (Seshat Global History Databank) · CC BY 4.0'), url: 'https://github.com/Seshat-Global-History-Databank/cliopatria' },
        ...(txt('wikipedia') ? [{ cita: tr('Wikipedia: {pagina}', { pagina: txt('wikipedia')! }), url: `https://en.wikipedia.org/wiki/${encodeURIComponent(txt('wikipedia')!.replace(/ /g, '_'))}` }] : []),
        ...(txt('wikidata') ? [{ cita: tr('Wikidata {id} (nombre en español)', { id: txt('wikidata')! }), url: `https://www.wikidata.org/wiki/${txt('wikidata')}` }] : []),
        ...(txt('seshat') && !txt('seshat')!.includes(';') ? [{ cita: tr('Seshat: {id}', { id: txt('seshat')! }), url: `https://seshat-db.com/core/polity/${txt('seshat')}` }] : []),
      ]
  const correcciones = leerLista(p.correcciones).filter((x): x is string => typeof x === 'string')
  return <aside className={s.ficha} data-veta data-compacto={compacto || undefined} data-reconstruida={reconstruida || undefined} role="dialog" aria-label={tr('Ficha de {nombre}', { nombre: txt('nombre_es') ?? '' })}>
    <button type="button" className={s.fichaCerrar} onClick={onCerrar} aria-label={tr('Cerrar la ficha')}><X size={13} aria-hidden /></button>
    <p className={s.fichaCeja}>{reconstruida ? tr('Reconstruido por Arbrain') : tr('Cliopatria (Seshat)')}</p>
    <h3 className={s.fichaNombre}>{txt('nombre_es')}</h3>
    {original && original !== txt('nombre_es') && <p className={s.fichaOriginal}>{original}</p>}
    <p className={s.fichaDatos}>
      {desde != null && hasta != null && <span>{textoTramo(desde, hasta)}</span>}
      {reconstruida && txt('forma') && <span>{tr(NOMBRE_FORMA[txt('forma')!] ?? txt('forma')!)}</span>}
      {reconstruida && txt('confianza') && <span data-confianza={txt('confianza')}>{tr('confianza {c}', { c: tr(NOMBRE_CONFIANZA[txt('confianza')!] ?? txt('confianza')!) })}</span>}
      {!reconstruida && txt('sujeto_a') && <span>{p.sujecion_nominal ? tr('sujeto en lo nominal a {x}', { x: txt('sujeto_a')! }) : tr('sujeto a {x}', { x: txt('sujeto_a')! })}</span>}
      {!reconstruida && txt('miembro_de') && txt('miembro_de') !== txt('nombre_es') && <span>{tr('en el conjunto «{x}»', { x: txt('miembro_de')! })}</span>}
    </p>
    {reconstruida && txt('notas') && <p className={s.fichaNotas}>{txt('notas')}</p>}
    {correcciones.length > 0 && <p className={s.fichaNotas}>{tr('Con una corrección declarada sobre la fuente ({ids}); fuentes en arbrain/scripts/mundo/correcciones.mjs.', { ids: correcciones.join(', ') })}</p>}
    {fuentes.length > 0 && <ul className={s.fichaFuentes}>{fuentes.map(f => <li key={f.url}><a href={f.url} target="_blank" rel="noreferrer">{f.cita}</a></li>)}</ul>}
  </aside>
}
