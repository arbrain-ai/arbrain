/**
 * Los nombres del mundo, pintados en un lienzo encima del globo (2 dic 2026). No usan glifos de MapLibre: la letra es la de
 * la marca (Inter para países y ciudades, serif itálica para el agua y el relieve, como en los atlas) y la luz sigue a
 * Luminorphism: lo iluminado en oro, lo demás en marfil bajo, y con algo iluminado el resto se retira a la penumbra.
 * Colisión voraz por prioridad: primero lo grande e importante; lo que choca no se pinta. Puro salvo `pintar`.
 */
import type { Pais, Ciudad, Fisico } from './lugares'

export interface Candidato {
  id: string
  texto: string
  tipo: 'pais' | 'ciudad' | 'agua' | 'relieve' | 'aqui'
  lon: number; lat: number
  /** Mayor = se coloca antes. */
  prioridad: number
  /** Zoom a partir del cual aparece. */
  desde: number
  iluminado?: boolean
  /** Ciudades: capital (punto dorado). */
  capital?: boolean
  /** Países: colonia o territorio (itálica). */
  dependencia?: boolean
  /** Años históricos: no es como hoy (se lleva el oro; lo demás pasa a penumbra). */
  distinto?: boolean
}

export interface Colocada {
  c: Candidato; x: number; y: number; w: number; h: number; alfa: number; fuente: string; color: string
  /** «Tú estás aquí»: dónde va su punto (px CSS) y si su leyenda no cupo (entonces solo el punto). */
  punto?: { x: number; y: number }; soloPunto?: boolean
}

/** Letra mínima legible (px CSS): ningún nombre baja de aquí aunque el panel sea angosto. */
export const LETRA_MINIMA = 8.5
/**
 * El tamaño de letra por tipo y zoom (px CSS). `escala` < 1 en el panel de 520 px y en el planisferio entero: el mapa es más
 * chico y la letra al tamaño del Studio ahogaba al globo (crítica de la ronda 1).
 */
export function tamanoLetra(c: Candidato, zoom: number, escala = 1): number {
  const s = Math.max(0, Math.min(1, (zoom - 1) / 5))
  const px = c.tipo === 'pais' ? (c.iluminado ? 13 + 4 * s : (c.prioridad > 6 ? 10.5 + 3 * s : 9.5 + 2.5 * s))
    : c.tipo === 'ciudad' ? (c.capital ? 10.5 + 2 * s : 9.5 + 1.5 * s)
    : c.tipo === 'agua' ? (c.prioridad > 8 ? 12 + 3 * s : 10 + 2.5 * s)
    : c.tipo === 'aqui' ? 11 + 1.5 * s
    : 9.5 + 2 * s
  // En medios puntos: al acercarse la letra crece a saltos imperceptibles y cada nombre se dibuja pocas veces (sellos).
  return Math.round(Math.max(LETRA_MINIMA, px * escala) * 2) / 2
}

/** Espaciado entre letras: los países en versalitas espaciadas (como en los atlas); lo demás casi junto. */
export const espaciadoDe = (c: Candidato) => c.tipo === 'pais' ? (c.iluminado ? '0.14em' : '0.12em') : '0.01em'
/** El espaciado en px de una letra de `px` (lo que se suma por letra al medir y al dibujar a mano). */
export const espaciadoPx = (espaciado: string, px: number) => espaciado.endsWith('em') ? parseFloat(espaciado) * px : parseFloat(espaciado) || 0

/** Rótulos de atlas para los nombres que no caben (el nombre completo sigue en la ficha y en lo que se le dice a Levy). */
const ROTULO: Record<string, string> = {
  'República Democrática del Congo': 'R. D. del Congo', 'República Centroafricana': 'R. Centroafricana',
  'Bosnia y Herzegovina': 'Bosnia y Herz.', 'San Vicente y las Granadinas': 'San Vicente y Gr.',
}

/**
 * Candidatos de países: los grandes antes; un microestado solo aparece de cerca. `distintos` (años históricos): los que no
 * son como hoy pasan antes y se rotulan en oro.
 */
export function candidatosPaises(paises: Pais[], iluminados: ReadonlySet<string>, distintos?: ReadonlySet<string>): Candidato[] {
  return paises.map(p => {
    const km = Math.max(1, p.km2)
    // 17 M km² (Rusia) ≈ 7.2 · 1 000 km² ≈ 3 · microestado ≈ 0
    const peso = Math.log10(km)
    const porArea = peso > 6.3 ? 0 : peso > 5.8 ? 1.5 : peso > 5.3 ? 2.2 : peso > 4.7 ? 3 : peso > 4 ? 3.8 : 4.8
    // Con el dato de Natural Earth (min_etiqueta), el más generoso de los dos: los nombres grandes llegan antes.
    const desde0 = p.zoomEtiqueta != null ? Math.min(porArea, p.zoomEtiqueta + 0.4) : porArea
    // Un Estado reconstruido (historia larga) aparece antes y gana el lugar a sus vecinos y a «tú estás aquí» (6.2).
    const desde = p.realce ? Math.min(desde0, 3.2) : desde0
    const ilu = iluminados.has(p.clave), dist = !!distintos?.has(p.clave)
    return { id: `p:${p.clave}`, texto: ROTULO[p.corto] ?? p.corto, tipo: 'pais', lon: p.lon, lat: p.lat, prioridad: (ilu ? 100 : 0) + peso - (p.dependencia ? 0.6 : 0) + (dist ? 1.2 : 0) + (p.realce ? 1.6 : 0), desde: ilu ? 0 : desde, iluminado: ilu, dependencia: p.dependencia, distinto: dist }
  })
}

export function candidatosCiudades(ciudades: Ciudad[]): Candidato[] {
  return ciudades.slice(0, 2500).map(c => ({
    id: `c:${c.nombre}:${c.lon.toFixed(2)}`, texto: c.nombre, tipo: 'ciudad', lon: c.lon, lat: c.lat,
    prioridad: (c.capital ? 4 : 2) + Math.log10(Math.max(1, c.poblacion)) / 4 - c.rango * 0.2,
    desde: Math.max(c.capital ? 2.6 : 3.4, c.zoomMin != null ? c.zoomMin + 0.8 : c.capital ? (c.poblacion > 5e6 ? 2.6 : 3.2) : c.poblacion > 5e6 ? 3.6 : c.poblacion > 1e6 ? 4.6 : 5.6),
    capital: c.capital,
  }))
}

/**
 * «Tú estás aquí» (ronda 3, para el niño de 10): un punto con su anillo y su leyenda, discreto, en el lugar de AQUI
 * (estilo.ts). Pasa antes que los nombres comunes; nunca antes que lo iluminado.
 */
export function candidatoAqui(aqui: { lon: number; lat: number }, texto: string): Candidato {
  // Después de los países grandes (México conserva su nombre) y antes que ciudades, mares y países chicos.
  return { id: 'aqui', texto, tipo: 'aqui', lon: aqui.lon, lat: aqui.lat, prioridad: 6.2, desde: 0 }
}

const DESDE_FISICO: Record<Fisico['tipo'], number> = { oceano: 0, mar: 2.4, golfo: 3.4, cordillera: 2.6, pico: 6, desierto: 2.6, meseta: 3.4, llanura: 3.6, isla: 4.5, continente: 99, otro: 4.6 }
export function candidatosFisicos(fisicos: Fisico[]): Candidato[] {
  // Los continentes no se rotulan (los países ya dicen dónde estás); los picos, solo de cerca.
  return fisicos.filter(f => f.tipo !== 'continente').map(f => ({
    id: `f:${f.nombre}`, texto: f.nombre, tipo: f.agua ? 'agua' : 'relieve', lon: f.lon, lat: f.lat,
    prioridad: (f.tipo === 'oceano' ? 9.5 : f.agua ? 5 : f.tipo === 'cordillera' ? 4 : 3) - f.rango * 0.25,
    desde: Math.max(DESDE_FISICO[f.tipo], f.zoomMin != null ? f.zoomMin + 0.3 : f.rango > 4 ? DESDE_FISICO[f.tipo] + 0.8 : 0),
  }))
}

/** Caja de texto aproximada sin medir (para pruebas y para el primer cuadro): 0.58 em por letra; mayúsculas espaciadas más. */
export const anchoEstimado = (texto: string, px: number, mayus: boolean) => texto.length * px * (mayus ? 0.74 : 0.56)

export interface Proyector {
  /** Posición en pantalla (px CSS) o null si queda detrás del globo o fuera. `borde` 0..1: qué tan cerca del limbo está (1 = en el borde). */
  proyectar(lon: number, lat: number): { x: number; y: number; borde: number } | null
  ancho: number; alto: number; zoom: number
  /** El disco del globo en pantalla (px CSS), si se ve de frente: ningún nombre cuelga fuera de él. */
  disco?: { cx: number; cy: number; r: number } | null
}

/** ¿La caja cabe entera dentro del disco (con un margen)? Sus cuatro esquinas, adentro. */
export function cabeEnDisco(x: number, y: number, w: number, h: number, d: { cx: number; cy: number; r: number }, margen = 3): boolean {
  const r2 = (d.r - margen) ** 2
  for (const [px, py] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) if ((px - d.cx) ** 2 + (py - d.cy) ** 2 > r2) return false
  return true
}

/** Un rectángulo en px CSS del lienzo (la cabecera, las herramientas, la línea del tiempo: ahí no se rotula). */
export interface Caja { x: number; y: number; w: number; h: number }

/** Ordena una vez por prioridad (mayor primero). `colocar` con `ordenados: true` se ahorra ordenar en cada cuadro. */
export const ordenarCandidatos = (cands: Candidato[]): Candidato[] => [...cands].sort((a, b) => b.prioridad - a.prioridad)

const sinAcento = (t: string) => t.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()
/** Un rasgo físico que se llama igual que un país (el archipiélago «Japón» junto al país Japón) se dice una sola vez. */
export function sinRepetidos(cands: Candidato[]): Candidato[] {
  const paises = new Set(cands.filter(c => c.tipo === 'pais').map(c => sinAcento(c.texto)))
  return cands.filter(c => c.tipo === 'pais' || c.tipo === 'ciudad' || !paises.has(sinAcento(c.texto)))
}

/** Rejilla de colisión: cada caja se anota en las celdas que toca; chocar es mirar solo esas celdas. */
class Rejilla {
  private celdas = new Map<number, Caja[]>()
  constructor(private lado = 64) {}
  private llaves(x: number, y: number, w: number, h: number): number[] {
    const l = this.lado, out: number[] = []
    for (let cx = Math.floor(x / l); cx <= Math.floor((x + w) / l); cx++) for (let cy = Math.floor(y / l); cy <= Math.floor((y + h) / l); cy++) out.push(cx * 100003 + cy)
    return out
  }
  choca(x: number, y: number, w: number, h: number): boolean {
    for (const k of this.llaves(x, y, w, h)) for (const o of this.celdas.get(k) ?? []) if (x < o.x + o.w && x + w > o.x && y < o.y + o.h && y + h > o.y) return true
    return false
  }
  poner(c: Caja) { for (const k of this.llaves(c.x, c.y, c.w, c.h)) { const v = this.celdas.get(k); if (v) v.push(c); else this.celdas.set(k, [c]) } }
}

/**
 * Coloca lo que cabe. Lo iluminado entra siempre; con algo iluminado, lo demás baja su alfa (penumbra). `medir` devuelve el
 * ancho real del texto con su fuente (en el navegador, `measureText` con caché). `vetadas`: zonas de la interfaz (cabecera,
 * herramientas, línea del tiempo) donde ningún nombre se pinta, ni siquiera lo iluminado: un nombre bajo el titular no se lee.
 */
export function colocar(cands: Candidato[], p: Proyector, opciones: {
  hayLuz: boolean; medir?: (texto: string, fuente: string, espaciado: string) => number; tope?: number; vetadas?: readonly Caja[]; ordenados?: boolean
  /** Años históricos: lo que no es como hoy lleva el oro y los demás países bajan a penumbra. */
  hayFoco?: boolean
  /** Letra relativa (panel angosto, planisferio entero). */
  escala?: number
  /** Cuánto se adelanta el zoom para decidir qué nombres entran (el planisferio entero es un mapa más chico: sin esto, diez nombres). */
  adelanto?: number
}): Colocada[] {
  const orden = opciones.ordenados ? cands : ordenarCandidatos(cands)
  const puestas: Colocada[] = []
  const tope = opciones.tope ?? 180
  const ocupado = new Rejilla()
  const vetadas = opciones.vetadas ?? []
  const escala = opciones.escala ?? 1, zoomNombres = p.zoom + (opciones.adelanto ?? 0)
  for (const c of orden) {
    if (puestas.length >= tope) break
    if (!(zoomNombres + 0.001 >= c.desde || c.iluminado)) continue
    const pt = p.proyectar(c.lon, c.lat)
    if (!pt) continue
    const px = tamanoLetra(c, zoomNombres, escala)
    const mayus = c.tipo === 'pais'
    const fuente = fuenteDe(c, px)
    const texto = mayus ? c.texto.toUpperCase() : c.texto
    const anchoTexto = opciones.medir ? opciones.medir(texto, fuente, espaciadoDe(c)) : anchoEstimado(texto, px, mayus)
    const h = px * 1.25
    const pad = c.iluminado ? 2 : c.tipo === 'pais' ? 5 : 4
    // Dónde puede ir el nombre. Casi todos, en un solo lugar; «tú estás aquí» prueba abajo, a la derecha, a la izquierda y
    // arriba de su punto (el país de al lado conserva su nombre) y, si no cabe en ninguno, se queda solo el punto.
    const lugares: { x: number; y: number; w: number }[] = c.tipo === 'aqui'
      ? [{ x: pt.x - anchoTexto / 2, y: pt.y + px * 0.7, w: anchoTexto }, { x: pt.x + px * 0.85, y: pt.y - h / 2, w: anchoTexto },
          { x: pt.x - px * 0.85 - anchoTexto, y: pt.y - h / 2, w: anchoTexto }, { x: pt.x - anchoTexto / 2, y: pt.y - px * 0.7 - h, w: anchoTexto }]
      : c.tipo === 'ciudad' ? [{ x: pt.x - px * 0.45, y: pt.y - h / 2, w: anchoTexto + px * 0.9 }]
      : [{ x: pt.x - anchoTexto / 2, y: pt.y - h / 2, w: anchoTexto }]
    const cabe = (x: number, y: number, w: number) => {
      if (x < 2 || y < 2 || x + w > p.ancho - 2 || y + h > p.alto - 2) return false
      if (vetadas.some(v => x < v.x + v.w && x + w > v.x && y < v.y + v.h && y + h > v.y)) return false
      // En el globo de frente, un nombre que cuelga fuera del planeta se lee como letrero suelto en el vacío.
      if (p.disco && !cabeEnDisco(x, y, w, h, p.disco)) return false
      return c.iluminado || !ocupado.choca(x - pad, y - pad, w + pad * 2, h + pad * 2)
    }
    let elegido: { x: number; y: number; w: number } | null = null
    for (const l of lugares) {
      // Un nombre cortado por el borde no se lee: entra entero o no entra. Lo iluminado, si su lugar está a la vista, se
      // recorre hacia adentro para que quepa.
      const x = c.iluminado && pt.x >= 0 && pt.x <= p.ancho && l.w < p.ancho - 8 ? Math.max(4, Math.min(p.ancho - 4 - l.w, l.x)) : l.x
      if (cabe(x, l.y, l.w)) { elegido = { ...l, x }; break }
    }
    if (c.tipo === 'aqui') {
      // El punto siempre (si se ve y no queda bajo la interfaz); su leyenda, si cupo.
      const r = px * 0.7
      if (pt.x < r || pt.y < r || pt.x > p.ancho - r || pt.y > p.alto - r || vetadas.some(v => pt.x > v.x && pt.x < v.x + v.w && pt.y > v.y && pt.y < v.y + v.h)) continue
      const o: Colocada = elegido ? { c, x: elegido.x, y: elegido.y, w: elegido.w, h, alfa: 1, fuente, color: colorDe(c), punto: { x: pt.x, y: pt.y } }
        : { c, x: pt.x - r, y: pt.y - r, w: 2 * r, h: 2 * r, alfa: 1, fuente, color: colorDe(c), punto: { x: pt.x, y: pt.y }, soloPunto: true }
      ocupado.poner(o); ocupado.poner({ x: pt.x - r, y: pt.y - r, w: 2 * r, h: 2 * r })
      puestas.push(o)
      continue
    }
    if (!elegido) continue
    const { x, y, w } = { ...elegido, y: elegido.y }
    // Cerca del limbo, los nombres se desvanecen (la curvatura los aplasta).
    const limbo = pt.borde > 0.82 ? Math.max(0, 1 - (pt.borde - 0.82) / 0.13) : 1
    const aparece = c.iluminado ? 1 : Math.min(1, Math.max(0, (zoomNombres - c.desde) / 0.5 + 0.35))
    // En la noche, lo que no importa se apaga hacia el vacío. Sobre foto o papel, apagar la tinta es aclararla hasta perderla
    // contra el fondo (contraste medido, pieles/REPORTE.md): ahí la penumbra es leve y el oro hace la diferencia.
    const leve = PIEL !== 'noche'
    // La noche (3 dic, 1:3:1 de Levy, opción 2): su penumbra se queda, pero menos honda; a 0.45–0.58 los nombres de lo que no
    // importa caían a 2.3:1 contra su contorno (medido en pieles/evidencia/noche-nombres).
    const penumbra = opciones.hayLuz && !c.iluminado ? (leve ? 0.78 : 0.62) : opciones.hayFoco && !c.distinto ? (leve ? 0.9 : c.tipo === 'pais' ? 0.8 : 0.85) : 1
    // En papel la tinta no se transparenta a medias (un nombre a media opacidad sobre crema queda gris y no se lee): lo que se
    // ve, se ve con tinta casi plena; lo que se va (limbo, todavía no aparece) sigue apagándose.
    const a0 = limbo * aparece * penumbra
    // De noche, lo mismo solo para el agua y lo que queda en penumbra: el resto de la noche conserva su fundido.
    const alfa = PIEL === 'papel' && a0 >= 0.35 ? Math.min(1, 0.55 + a0 * 0.5)
      // Con algo iluminado no: ahí la penumbra es la que hace brillar lo iluminado (Luminorphism).
      : PIEL === 'noche' && !(opciones.hayLuz && !c.iluminado) && (c.tipo === 'agua' || penumbra < 1) && a0 >= 0.35 ? Math.min(1, 0.5 + a0 * 0.55) : a0
    const o: Colocada = { c, x, y, w, h, alfa, fuente, color: colorDe(c) }
    ocupado.poner(o)
    puestas.push(o)
  }
  return puestas
}

const SERIF = "'Cormorant Garamond', 'Iowan Old Style', 'New York', ui-serif, Georgia, serif"
/** El canvas no entiende `var(...)`: el globo pasa la familia ya resuelta. */
export let FAMILIA_SANS = 'Inter, ui-sans-serif, system-ui, -apple-system, sans-serif'
export function fijarFamiliaSans(f: string) { if (f) FAMILIA_SANS = f }

/**
 * La piel de los nombres (2 dic 2026, noche, pieles.ts). Noche: marfil con contorno violeta. Satélite: blanco con halo negro,
 * como se rotula sobre foto aérea. Papel: tinta sepia con halo de pliego y letra con serifa de libro (la de los pergaminos de
 * la marca: Iowan Old Style / Palatino), que a 10 px sigue leyéndose.
 */
export type PielNombres = 'noche' | 'satelite' | 'papel'
let PIEL: PielNombres = 'noche'
export function fijarPielEtiquetas(p: PielNombres) { if (p !== PIEL) { PIEL = p; sellos.clear() } }
export const pielEtiquetas = () => PIEL
const LIBRO = "'Iowan Old Style', 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, ui-serif, serif"

export function fuenteDe(c: Candidato, px: number): string {
  if (PIEL === 'papel') switch (c.tipo) {
    case 'pais': return `${c.dependencia ? 'italic ' : ''}${c.iluminado ? 700 : 600} ${(px * 1.06).toFixed(1)}px ${LIBRO}`
    case 'ciudad': return `${c.capital ? 600 : 400} ${(px * 1.04).toFixed(1)}px ${LIBRO}`
    case 'agua': return `italic 400 ${(px * 1.02).toFixed(1)}px ${LIBRO}`
    case 'relieve': return `italic 600 ${px.toFixed(1)}px ${LIBRO}`
    case 'aqui': return `italic 600 ${px.toFixed(1)}px ${LIBRO}`
  }
  switch (c.tipo) {
    case 'pais': return `${c.dependencia ? 'italic ' : ''}${c.iluminado ? 700 : c.dependencia ? 500 : 600} ${px.toFixed(1)}px ${FAMILIA_SANS}`
    case 'ciudad': return `${c.capital ? 600 : 500} ${px.toFixed(1)}px ${FAMILIA_SANS}`
    case 'agua': return `italic 500 ${px.toFixed(1)}px ${SERIF}`
    case 'relieve': return `italic 600 ${px.toFixed(1)}px ${SERIF}`
    case 'aqui': return `italic 600 ${px.toFixed(1)}px ${SERIF}`
  }
}

/** Cada piel con su tinta (el contraste de cada una se mide en las capturas: docs/builds/…/pieles/REPORTE.md). */
export function colorDe(c: Candidato): string {
  if (PIEL === 'satelite') {
    if (c.iluminado) return '#ffc46b'
    switch (c.tipo) {
      case 'pais': return c.distinto ? '#ffcf8a' : c.dependencia ? 'rgba(255,255,255,0.82)' : '#ffffff'
      case 'ciudad': return c.capital ? '#ffe7c4' : 'rgba(255,255,255,0.9)'
      case 'agua': return '#c4e2ff'
      case 'relieve': return '#ffe1b8'
      case 'aqui': return '#ffd49a'
    }
  }
  if (PIEL === 'papel') {
    if (c.iluminado) return '#8a4200'
    switch (c.tipo) {
      case 'pais': return c.distinto ? '#8f4700' : c.dependencia ? '#5b4a38' : '#2f2418'
      case 'ciudad': return c.capital ? '#2a1f14' : '#45372a'
      case 'agua': return '#21465a'
      case 'relieve': return '#5e4128'
      case 'aqui': return '#8a4200'
    }
  }
  if (c.iluminado) return '#ffb64d'
  switch (c.tipo) {
    case 'pais': return c.distinto ? (c.dependencia ? 'rgba(255,190,112,0.82)' : 'rgba(255,198,128,0.95)') : c.dependencia ? 'rgba(243,230,211,0.6)' : 'rgba(243,230,211,0.82)'
    case 'ciudad': return c.capital ? 'rgba(255,214,170,0.92)' : 'rgba(243,230,211,0.72)'
    // Lavanda más clara y casi opaca (antes rgba(190,168,255,0.62): mares a 2.3:1 sobre el fondo violeta).
    case 'agua': return 'rgba(210,196,255,0.93)'
    case 'relieve': return 'rgba(232,190,140,0.66)'
    case 'aqui': return 'rgba(255,214,170,0.95)'
  }
}

type Lienzo2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
type Sello = { lienzo: HTMLCanvasElement | OffscreenCanvas; dx: number; dy: number }
const sellos = new Map<string, Sello>()
const TOPE_SELLOS = 1600

function crearLienzo(w: number, h: number): HTMLCanvasElement | OffscreenCanvas | null {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h)
  if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = w; c.height = h; return c }
  return null
}

let medidor: Lienzo2D | null = null
const medidas = new Map<string, number>()
const pxDe = (fuente: string) => parseFloat(fuente.match(/([\d.]+)px/)?.[1] ?? '10')
type ConEspaciado = Lienzo2D & { letterSpacing?: string }
/** ¿Este lienzo sabe espaciar letras? (WebKit viejo y algunos OffscreenCanvas no: ahí se espacia a mano, letra por letra). */
const sabeEspaciar = (ctx: Lienzo2D) => typeof (ctx as ConEspaciado).letterSpacing === 'string'
/**
 * Ancho real de un texto con su letra y su espaciado (px CSS), con caché. Se mide SIN espaciado y el espaciado se suma a mano
 * (una vez por letra, como lo dibuja el navegador): así lo medido y lo dibujado coinciden aunque el lienzo que mide no sepa
 * espaciar. Sin eso, «MAURITANIA» se medía más corta de lo que se pintaba y chocaba con «MALÍ».
 */
export function medirTexto(texto: string, fuente: string, espaciado: string): number {
  const llave = `${fuente}|${espaciado}|${texto}`
  const hay = medidas.get(llave)
  if (hay != null) return hay
  if (!medidor) medidor = (crearLienzo(8, 8)?.getContext('2d') as Lienzo2D | null) ?? null
  if (!medidor) return anchoEstimado(texto, pxDe(fuente), texto === texto.toUpperCase())
  medidor.font = fuente
  if (sabeEspaciar(medidor)) (medidor as ConEspaciado).letterSpacing = '0px'
  const w = medidor.measureText(texto).width + espaciadoPx(espaciado, pxDe(fuente)) * [...texto].length
  if (medidas.size > 6000) medidas.clear()
  medidas.set(llave, w)
  return w
}

/**
 * La letra de la marca llega después del primer cuadro (fuente web): lo medido y los sellos con la letra de respaldo quedan
 * más angostos que lo que se pinta después. Al cargar fuentes, se olvida todo y se vuelve a medir.
 */
export function olvidarMedidas() { medidas.clear(); sellos.clear() }

/** Escribe con espaciado: con `letterSpacing` si el lienzo lo sabe; si no, letra por letra (mismo ancho que `medirTexto`). */
function escribir(ctx: Lienzo2D, texto: string, x: number, y: number, espaciado: string, trazo: boolean) {
  if (sabeEspaciar(ctx)) {
    (ctx as ConEspaciado).letterSpacing = espaciado
    if (trazo) ctx.strokeText(texto, x, y); else ctx.fillText(texto, x, y)
    return
  }
  const s = espaciadoPx(espaciado, pxDe(ctx.font))
  let cx = x
  for (const letra of texto) { if (trazo) ctx.strokeText(letra, cx, y); else ctx.fillText(letra, cx, y); cx += ctx.measureText(letra).width + s }
}

function dibujarTexto(ctx: Lienzo2D, o: Colocada, texto: string, x: number, yMedio: number) {
  ctx.font = o.fuente
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  const esp = espaciadoDe(o.c)
  // Contorno oscuro suave: el nombre se despega del relieve sin caja.
  ctx.lineJoin = 'round'
  if (PIEL === 'satelite') {
    // Sobre foto: una sombra difusa que aparta la textura del suelo y un halo negro firme.
    ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = 5
    ctx.strokeStyle = 'rgba(0,0,0,0.78)'; ctx.lineWidth = o.c.iluminado ? 3.8 : 3.2
    escribir(ctx, texto, x, yMedio, esp, true)
    ctx.shadowBlur = 0
    if (o.c.iluminado) { ctx.shadowColor = 'rgba(255,145,1,0.6)'; ctx.shadowBlur = 12 }
  } else if (PIEL === 'papel') {
    // El halo del pliego: el nombre «recorta» el grabado como en una plancha de atlas.
    ctx.strokeStyle = 'rgba(247,241,226,0.92)'; ctx.lineWidth = o.c.iluminado ? 4 : 3.4
    escribir(ctx, texto, x, yMedio, esp, true)
  } else {
    ctx.strokeStyle = o.c.iluminado ? 'rgba(20,8,2,0.78)' : 'rgba(7,5,13,0.82)'
    ctx.lineWidth = o.c.iluminado ? 3.6 : 3
    escribir(ctx, texto, x, yMedio, esp, true)
    if (o.c.iluminado) { ctx.shadowColor = 'rgba(255,145,1,0.55)'; ctx.shadowBlur = 14 }
    else if (o.c.distinto) { ctx.shadowColor = 'rgba(255,145,1,0.32)'; ctx.shadowBlur = 8 }
  }
  ctx.fillStyle = o.color
  escribir(ctx, texto, x, yMedio, esp, false)
  ctx.shadowBlur = 0
}

/** El punto de «tú estás aquí»: un anillo fino y un punto de oro (px CSS, centro en x, y). */
function dibujarAqui(ctx: Lienzo2D, x: number, y: number, px: number) {
  ctx.save()
  ctx.beginPath(); ctx.arc(x, y, px * 0.62, 0, Math.PI * 2)
  const papel = PIEL === 'papel'
  ctx.strokeStyle = papel ? 'rgba(247,241,226,0.95)' : 'rgba(7,5,13,0.85)'; ctx.lineWidth = 3; ctx.stroke()
  ctx.strokeStyle = papel ? '#8a4200' : 'rgba(255,190,110,0.9)'; ctx.lineWidth = 1.2; ctx.stroke()
  ctx.beginPath(); ctx.arc(x, y, px * 0.24, 0, Math.PI * 2)
  if (!papel) { ctx.shadowColor = 'rgba(255,145,1,0.8)'; ctx.shadowBlur = 8 }
  ctx.fillStyle = papel ? '#b35c00' : '#ffac3d'; ctx.fill()
  ctx.restore()
}

/**
 * Cada nombre se dibuja UNA vez (contorno, relleno y, si está iluminado, su resplandor) en un lienzo pequeño y después solo
 * se estampa: en movimiento el globo mueve decenas de nombres por cuadro y `strokeText` con espaciado y sombra es lo caro.
 */
function sello(o: Colocada, texto: string, dpr: number): Sello | null {
  const llave = `${PIEL}|${dpr}|${o.fuente}|${o.color}|${o.c.iluminado ? 1 : o.c.distinto ? 2 : 0}|${texto}`
  const hay = sellos.get(llave)
  if (hay) return hay
  const margen = o.c.iluminado ? 18 : o.c.distinto ? 10 : PIEL === 'satelite' ? 8 : 4
  const ancho = medirTexto(texto, o.fuente, espaciadoDe(o.c))
  const w = Math.ceil((ancho + margen * 2) * dpr) + 2, h = Math.ceil((o.h + margen * 2) * dpr) + 2
  const lienzo = crearLienzo(w, h)
  const ctx = lienzo?.getContext('2d') as Lienzo2D | null
  if (!lienzo || !ctx) return null
  ctx.scale(dpr, dpr)
  dibujarTexto(ctx, o, texto, margen, margen + o.h / 2)
  if (sellos.size >= TOPE_SELLOS) sellos.clear()
  const s: Sello = { lienzo, dx: -margen, dy: -margen }
  sellos.set(llave, s)
  return s
}

/** Pinta lo colocado. `dpr` = devicePixelRatio. */
export function pintar(ctx: CanvasRenderingContext2D, puestas: Colocada[], dpr: number) {
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  for (const o of puestas) {
    if (o.alfa <= 0.02) continue
    const texto = o.c.tipo === 'pais' ? o.c.texto.toUpperCase() : o.c.texto
    // El punto de la ciudad lo pinta MapLibre (capa `ciudades`); el nombre va a su derecha. El de «aquí» lo pinta este lienzo.
    const px = pxDe(o.fuente)
    const x = o.c.tipo === 'ciudad' ? o.x + px * 0.9 : o.x
    if (o.punto) { ctx.save(); ctx.globalAlpha = o.alfa; ctx.scale(dpr, dpr); dibujarAqui(ctx, o.punto.x, o.punto.y, px); ctx.restore() }
    if (o.soloPunto) continue
    const s = sello(o, texto, dpr)
    ctx.globalAlpha = o.alfa
    if (s) ctx.drawImage(s.lienzo as CanvasImageSource, Math.round((x + s.dx) * dpr), Math.round((o.y + s.dy) * dpr))
    else { ctx.save(); ctx.scale(dpr, dpr); dibujarTexto(ctx, o, texto, x, o.y + o.h / 2); ctx.restore() }
  }
  ctx.restore()
}
