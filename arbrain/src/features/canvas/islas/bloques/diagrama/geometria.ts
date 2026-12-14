/**
 * El bloque `diagrama` · la GEOMETRÍA (11 dic 2026): dónde va cada nodo, por dónde corre cada arista y por dónde viaja la
 * señal. La comparten el componente vivo (`Diagrama.tsx`) y el dibujo ligero del lienzo (`pintar.ts`): de lejos y de cerca,
 * cada cosa en su sitio.
 *
 * Todo vive en el ESPACIO DEL DIAGRAMA (px lógicos, el de dagre). El bloque lo encaja en su caja con un solo `encajar`
 * (escala y traslado); la mano guarda sus posiciones en este mismo espacio, así que cambiar el tamaño del bloque no las mueve.
 *
 *   1. Acomodo: dagre ordena los nodos sin posición por el flujo (las aristas de vuelta no cuentan: subirían lo de abajo);
 *      los que traen x, y (de la receta o de la mano) se quedan donde están.
 *   2. Puertos: cada arista sale por el lado del nodo que mira al otro; varias por el mismo lado se reparten.
 *   3. Trazo: curva entre puertos; la VUELTA (el lazo que se cierra) rodea el dibujo por fuera, por su carril.
 *   4. Muestreo: cada trazo se convierte en una polilínea con su largo acumulado; la señal avanza por ella.
 *
 * Puro: sin React ni DOM (tests/canvas/islas-diagrama.test.ts).
 */
import dagre from 'dagre'
import { TAMANOS, claveArista, type DiagramaD, type Forma, type NodoD, type TipoArista } from './modelo'

export interface Punto { x: number; y: number }
export interface Caja { x: number; y: number; w: number; h: number }
export type Lado = 'arriba' | 'abajo' | 'izq' | 'der'

export interface NodoGeo {
  id: string
  /** Centro y tamaño en el espacio del diagrama. */
  cx: number; cy: number; w: number; h: number
  caja: Caja
  forma: Forma
  /** Tiene posición propia (receta o mano): el acomodo no lo movió. */
  fijo: boolean
}

export interface AristaGeo {
  clave: string
  desde: string; hacia: string
  tipo: TipoArista
  /** El trazo SVG. */
  d: string
  /** La polilínea muestreada y su largo acumulado (la señal viaja por aquí). */
  puntos: Punto[]
  acumulado: number[]
  largo: number
  /** La punta de flecha: dónde y hacia dónde. */
  punta: { x: number; y: number; ang: number }
  /** Dónde va la etiqueta (a la mitad del trazo). */
  ancla: Punto
  texto?: string
  porConstruir?: boolean
  tasa?: boolean
}

export interface DiagramaGeo {
  nodos: Map<string, NodoGeo>; aristas: AristaGeo[]; limites: Caja; direccion: 'abajo' | 'derecha' | 'lazo'
  /** El centro del lazo (su para qué), si lo hay: una elipse con la proporción del anillo. */
  centro?: { x: number; y: number; rx: number; ry: number }
}

// ── tamaños ──

/** Ancho medio de una letra (px) por estilo: Inter 760 a 22 px para el título, 500 a 15 px para el detalle. Una cuenta de
 *  diseño, sin DOM (el mismo número en el servidor, en la prueba y en el navegador): un poco holgada a propósito. */
const LETRA = { titulo: 14.4, detalle: 9.0 }
const RENGLON = { titulo: 30, detalle: 23, fila: 27, dato: 50, accion: 38, hueco: 8 }

const renglones = (t: string | undefined, porLetra: number, ancho: number, max: number) => (!t ? 0 : Math.max(1, Math.min(max, Math.ceil((t.length * porLetra) / Math.max(40, ancho)))))

type Medible = Pick<NodoD, 'forma' | 'tamano' | 'w' | 'h'> & Partial<Pick<NodoD, 'texto' | 'detalle' | 'dato' | 'destino' | 'icono' | 'sello' | 'cuello'>>

/** El alto que pide el contenido del nodo a un ancho de texto dado: fila (ícono y sello), título, dato o detalle y la acción. */
export function altoContenido(n: Medible, anchoTexto: number): number {
  const filas: number[] = []
  if (n.icono || n.sello || n.cuello) filas.push(RENGLON.fila)
  if (n.texto) filas.push(renglones(n.texto, LETRA.titulo, anchoTexto, 3) * RENGLON.titulo)
  if (n.dato) filas.push(RENGLON.dato)
  else if (n.detalle) filas.push(renglones(n.detalle, LETRA.detalle, anchoTexto, 2) * RENGLON.detalle)
  if (n.destino) filas.push(RENGLON.accion)
  return filas.reduce((a, b) => a + b, 0) + RENGLON.hueco * Math.max(0, filas.length - 1)
}

/** El tamaño de un nodo: el de su forma y su talla, y más alto (o un círculo más grande) si su contenido lo pide. */
export function medirNodo(n: Medible): { w: number; h: number } {
  const t = TAMANOS[n.tamano] ?? TAMANOS.m
  let w: number, h: number
  if (n.w !== undefined || n.h !== undefined) { w = n.w ?? t.w; h = n.h ?? t.h }
  else switch (n.forma) {
    case 'circulo': w = h = Math.round(t.h * 1.45); break
    case 'rombo': w = Math.round(t.w * 1.18); h = Math.round(t.h * 1.42); break
    case 'pastilla': w = t.w; h = Math.round(t.h * 0.78); break
    case 'base': w = t.w; h = Math.round(t.h * 1.12); break
    default: w = t.w; h = t.h
  }
  if (n.forma === 'circulo') w = h = Math.max(w, h)
  if (!n.texto) return { w, h }
  // Dos vueltas: crecer puede cambiar el ancho de texto (el círculo y el rombo crecen en los dos ejes).
  for (let k = 0; k < 3; k++) {
    const a = areaTexto(n.forma, w, h)
    const pide = altoContenido(n, a.w)
    if (pide <= a.h + 0.5) break
    if (n.forma === 'circulo' || n.forma === 'rombo') { const f = Math.min(1.8, pide / a.h); w = Math.round(w * Math.sqrt(f) + 2); h = n.forma === 'circulo' ? w : Math.round(h * Math.sqrt(f) + 2) }
    else h = Math.round(h + (pide - a.h) / (areaTexto(n.forma, w, 1000).h / 1000) + 2)
  }
  return { w, h }
}

/** El hueco de adentro de la forma donde cabe el texto (relativo a la esquina del nodo). */
export function areaTexto(forma: Forma, w: number, h: number): Caja {
  switch (forma) {
    case 'circulo': { const i = w * 0.16; return { x: i, y: h * 0.17, w: w - 2 * i, h: h * 0.66 } }
    case 'rombo': return { x: w * 0.22, y: h * 0.2, w: w * 0.56, h: h * 0.6 }
    case 'hexagono': { const p = Math.min(h * 0.36, w * 0.2); return { x: p * 1.02, y: 14, w: w - p * 2.04, h: h - 28 } }
    case 'pastilla': return { x: h * 0.32, y: 10, w: w - h * 0.64, h: h - 20 }
    case 'base': return { x: 18, y: h * 0.2, w: w - 36, h: h * 0.72 }
    case 'nota': return { x: 18, y: 16, w: w - 46, h: h - 32 }
    default: return { x: 20, y: 16, w: w - 40, h: h - 32 }
  }
}

// ── las formas, como trazo SVG relativo a la esquina del nodo (el canvas lo pinta con Path2D) ──

const f = (n: number) => (Math.round(n * 10) / 10).toString()

export function trazoForma(forma: Forma, w: number, h: number): string {
  switch (forma) {
    case 'pastilla': return rectRedondo(w, h, h / 2)
    case 'circulo': return `M ${f(w / 2)} 0 A ${f(w / 2)} ${f(h / 2)} 0 1 1 ${f(w / 2)} ${f(h)} A ${f(w / 2)} ${f(h / 2)} 0 1 1 ${f(w / 2)} 0 Z`
    case 'rombo': {
      const r = Math.min(w, h) * 0.06
      const P = [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]
      return poligonoRedondo(P, r)
    }
    case 'hexagono': {
      const p = Math.min(h * 0.36, w * 0.2)
      return poligonoRedondo([[p, 0], [w - p, 0], [w, h / 2], [w - p, h], [p, h], [0, h / 2]], 10)
    }
    case 'nota': {
      const c = Math.min(30, w * 0.16)
      return `M 16 0 L ${f(w - c)} 0 L ${f(w)} ${f(c)} L ${f(w)} ${f(h - 16)} Q ${f(w)} ${f(h)} ${f(w - 16)} ${f(h)} L 16 ${f(h)} Q 0 ${f(h)} 0 ${f(h - 16)} L 0 16 Q 0 0 16 0 Z`
    }
    case 'base': {
      const e = Math.min(h * 0.16, 26)
      return `M 0 ${f(e)} A ${f(w / 2)} ${f(e)} 0 0 1 ${f(w)} ${f(e)} L ${f(w)} ${f(h - e)} A ${f(w / 2)} ${f(e)} 0 0 1 0 ${f(h - e)} Z`
    }
    default: return rectRedondo(w, h, Math.min(24, h / 2.4))
  }
}

/** El detalle que acompaña a la forma (el doblez de la nota, la tapa de la base). Vacío si no lleva. */
export function trazoDetalle(forma: Forma, w: number, h: number): string {
  if (forma === 'nota') { const c = Math.min(30, w * 0.16); return `M ${f(w - c)} 0 L ${f(w - c)} ${f(c)} L ${f(w)} ${f(c)}` }
  if (forma === 'base') { const e = Math.min(h * 0.16, 26); return `M 0 ${f(e)} A ${f(w / 2)} ${f(e)} 0 0 0 ${f(w)} ${f(e)}` }
  return ''
}

function rectRedondo(w: number, h: number, r: number): string {
  const q = Math.min(r, w / 2, h / 2)
  return `M ${f(q)} 0 L ${f(w - q)} 0 Q ${f(w)} 0 ${f(w)} ${f(q)} L ${f(w)} ${f(h - q)} Q ${f(w)} ${f(h)} ${f(w - q)} ${f(h)} L ${f(q)} ${f(h)} Q 0 ${f(h)} 0 ${f(h - q)} L 0 ${f(q)} Q 0 0 ${f(q)} 0 Z`
}

function poligonoRedondo(P: number[][], r: number): string {
  const n = P.length
  let d = ''
  for (let i = 0; i < n; i++) {
    const a = P[(i - 1 + n) % n], b = P[i], c = P[(i + 1) % n]
    const ab = Math.hypot(b[0] - a[0], b[1] - a[1]), bc = Math.hypot(c[0] - b[0], c[1] - b[1])
    const k1 = Math.min(r, ab / 2) / ab, k2 = Math.min(r, bc / 2) / bc
    const p1 = [b[0] + (a[0] - b[0]) * k1, b[1] + (a[1] - b[1]) * k1]
    const p2 = [b[0] + (c[0] - b[0]) * k2, b[1] + (c[1] - b[1]) * k2]
    d += `${i === 0 ? 'M' : 'L'} ${f(p1[0])} ${f(p1[1])} Q ${f(b[0])} ${f(b[1])} ${f(p2[0])} ${f(p2[1])} `
  }
  return `${d}Z`
}

// ── el acomodo ──

export const SEPARACION = { nodos: 72, rangos: 118, margen: 40 }

/** Centro de cada nodo: los fijos donde dicen; los demás, por dagre. */
export function acomodar(d: DiagramaD, direccion: 'abajo' | 'derecha' = d.direccion === 'derecha' ? 'derecha' : 'abajo'): Map<string, NodoGeo> {
  const medidas = new Map(d.nodos.map(n => [n.id, medirNodo(n)]))
  const libres = d.nodos.filter(n => n.x === undefined || n.y === undefined)
  const pos = new Map<string, Punto>()
  if (libres.length) {
    const g = new dagre.graphlib.Graph()
    g.setGraph({ rankdir: direccion === 'derecha' ? 'LR' : 'TB', nodesep: SEPARACION.nodos, ranksep: direccion === 'derecha' ? SEPARACION.rangos + 40 : SEPARACION.rangos, marginx: 0, marginy: 0 })
    g.setDefaultEdgeLabel(() => ({}))
    for (const n of d.nodos) { const m = medidas.get(n.id)!; g.setNode(n.id, { width: m.w, height: m.h }) }
    for (const a of d.aristas) {
      if (a.tipo === 'vuelta') continue
      const lbl = a.texto ? { width: Math.min(260, 9 * a.texto.length + 34), height: 34, labelpos: 'c' } : {}
      g.setEdge(a.desde, a.hacia, lbl)
    }
    dagre.layout(g)
    for (const n of d.nodos) { const q = g.node(n.id); if (q) pos.set(n.id, { x: q.x, y: q.y }) }
  }
  const out = new Map<string, NodoGeo>()
  for (const n of d.nodos) {
    const m = medidas.get(n.id)!
    const fijo = n.x !== undefined && n.y !== undefined
    const c = fijo ? { x: n.x!, y: n.y! } : pos.get(n.id) ?? { x: 0, y: 0 }
    out.set(n.id, { id: n.id, cx: c.x, cy: c.y, w: m.w, h: m.h, caja: { x: c.x - m.w / 2, y: c.y - m.h / 2, w: m.w, h: m.h }, forma: n.forma, fijo })
  }
  return out
}

// ── el lazo: un volante ──

/** El camino principal: el más largo desde la primera estación por aristas que no son vuelta (sin repetir nodos). */
export function caminoPrincipal(d: DiagramaD): string[] {
  const sale = new Map<string, string[]>()
  for (const a of d.aristas) if (a.tipo !== 'vuelta') { const l = sale.get(a.desde) ?? []; l.push(a.hacia); sale.set(a.desde, l) }
  const recibe = new Set(d.aristas.filter(a => a.tipo !== 'vuelta').map(a => a.hacia))
  const inicio = d.nodos.find(n => !recibe.has(n.id))?.id ?? d.nodos[0].id
  const largo = (id: string, en: Set<string>, prof: number): string[] => {
    if (prof > 40) return [id]
    let mejor: string[] = []
    for (const h of sale.get(id) ?? []) {
      if (en.has(h)) continue
      en.add(h); const c = largo(h, en, prof + 1); en.delete(h)
      if (c.length > mejor.length) mejor = c
    }
    return [id, ...mejor]
  }
  return largo(inicio, new Set([inicio]), 0)
}

/** El punto a la distancia `s` del perímetro de un rectángulo redondeado (centro 0,0; semiejes A, B; radio r), en el sentido
 *  del reloj, empezando en el extremo izquierdo de su lado de arriba. */
function enPerimetro(A: number, B: number, r: number, s: number): Punto {
  const lx = 2 * (A - r), ly = 2 * (B - r), q = (Math.PI * r) / 2
  const tramos: Array<[number, (t: number) => Punto]> = [
    [lx, t => ({ x: -A + r + t, y: -B })],
    [q, t => { const a = -Math.PI / 2 + t / r; return { x: A - r + r * Math.cos(a), y: -B + r + r * Math.sin(a) } }],
    [ly, t => ({ x: A, y: -B + r + t })],
    [q, t => { const a = t / r; return { x: A - r + r * Math.cos(a), y: B - r + r * Math.sin(a) } }],
    [lx, t => ({ x: A - r - t, y: B })],
    [q, t => { const a = Math.PI / 2 + t / r; return { x: -A + r + r * Math.cos(a), y: B - r + r * Math.sin(a) } }],
    [ly, t => ({ x: -A, y: B - r - t })],
    [q, t => { const a = Math.PI + t / r; return { x: -A + r + r * Math.cos(a), y: -B + r + r * Math.sin(a) } }],
  ]
  const P = tramos.reduce((a, [l]) => a + l, 0)
  let u = ((s % P) + P) % P
  for (const [l, f] of tramos) { if (u <= l) return f(u); u -= l }
  return tramos[0][1](0)
}

/**
 * El acomodo en LAZO: el camino principal en un anillo (rectángulo redondeado con la proporción del área), en el sentido
 * del reloj desde arriba a la izquierda, así que su vuelta cierra el anillo; lo que no está en el camino va adentro, cerca
 * de con quién se conecta; al centro, el para qué. Los que traen x, y se quedan donde dicen.
 */
export function acomodarLazo(d: DiagramaD, aspecto: number): { nodos: Map<string, NodoGeo>; anillo: string[]; centro?: { x: number; y: number; rx: number; ry: number } } {
  const med = new Map(d.nodos.map(n => [n.id, medirNodo(n)]))
  const anillo = caminoPrincipal(d)
  const N = anillo.length
  const a = Math.max(0.38, Math.min(2.4, aspecto))
  const maxW = Math.max(...anillo.map(id => med.get(id)!.w)), maxH = Math.max(...anillo.map(id => med.get(id)!.h))
  // El paso entre estaciones deja sitio a la etiqueta más larga del anillo (en dos renglones de ~240 px).
  const etiquetaMax = Math.max(0, ...d.aristas.filter(x => anillo.includes(x.desde) && anillo.includes(x.hacia) && x.texto).map(x => Math.min(250, 8.6 * x.texto!.length + 40)))
  const S = Math.max(maxW + 120, maxH + 150, maxW + etiquetaMax + 90)
  const m = Math.min(a, 1)
  // Con para qué al centro, el anillo le deja sitio (lo de adentro va pegado a su vecino y el centro se encoge lo justo).
  let B = (N * S) / (4 * (a + 1) - (8 - 2 * Math.PI) * 0.45 * m)
  B = Math.max(B, maxH + 90, d.centro ? maxH / 2 + 250 : 0)
  const A = Math.max(a * B, maxW + 110, d.centro ? maxW / 2 + 250 : 0)
  const r = 0.45 * Math.min(A, B)
  // El perímetro real con esos semiejes: las estaciones se reparten parejo en él.
  const P = 4 * (A + B) - (8 - 2 * Math.PI) * r
  const pos = new Map<string, Punto>()
  anillo.forEach((id, i) => pos.set(id, enPerimetro(A, B, r, (i * P) / N)))
  // Lo de adentro: pegado al borde interior del anillo, frente a con quién se conecta (por la normal del anillo en ese
  // punto, no rumbo al centro: el centro es del para qué).
  const resto = d.nodos.filter(n => !pos.has(n.id))
  const cajas: Array<{ x: number; y: number; w: number; h: number }> = []
  resto.forEach((n, k) => {
    const vecinos = d.aristas.flatMap(x => (x.desde === n.id ? [x.hacia] : x.hacia === n.id ? [x.desde] : [])).filter(id => anillo.includes(id))
    const ms = med.get(n.id)!
    if (!vecinos.length) { const q = { x: 0, y: B * 0.55 + k * (ms.h + 40) }; pos.set(n.id, q); cajas.push({ ...q, w: ms.w / 2, h: ms.h / 2 }); return }
    const qs = vecinos.map(id => pos.get(id)!)
    const base = { x: qs.reduce((s, q) => s + q.x, 0) / qs.length, y: qs.reduce((s, q) => s + q.y, 0) / qs.length }
    let nx = Math.max(-A + r, Math.min(A - r, base.x)) - base.x, ny = Math.max(-B + r, Math.min(B - r, base.y)) - base.y
    let L = Math.hypot(nx, ny)
    if (L < 1) { nx = -base.x; ny = -base.y; L = Math.hypot(nx, ny) || 1 }
    nx /= L; ny /= L
    if (d.centro) { nx = -nx; ny = -ny }
    const mv = med.get(vecinos[0])!
    const t = Math.abs(nx) * (mv.w + ms.w) / 2 + Math.abs(ny) * (mv.h + ms.h) / 2 + 130
    const q = { x: base.x + nx * t, y: base.y + ny * t }
    pos.set(n.id, q)
    cajas.push({ ...q, w: ms.w / 2, h: ms.h / 2 })
  })
  // El centro: una elipse con la proporción del anillo, que se encoge lo justo para no tocar lo de adentro.
  let rx = Math.min(A - maxW / 2 - 80, 600), ry = Math.min(B - maxH / 2 - 80, 330)
  rx = Math.min(rx, ry * 2.1)
  for (const q of cajas) {
    const qx = Math.max(Math.abs(q.x) - q.w - 34, 0), qy = Math.max(Math.abs(q.y) - q.h - 34, 0)
    const v = (qx / rx) ** 2 + (qy / ry) ** 2
    if (v >= 1) continue
    if (!qx && !qy) { rx = ry = 0; break }
    const k = Math.sqrt(v)
    rx *= k; ry *= k
  }
  const R = ry >= 90 && rx >= 130 ? { rx, ry } : null
  const out = new Map<string, NodoGeo>()
  for (const n of d.nodos) {
    const q = med.get(n.id)!
    const fijo = n.x !== undefined && n.y !== undefined
    const c = fijo ? { x: n.x!, y: n.y! } : pos.get(n.id)!
    out.set(n.id, { id: n.id, cx: c.x, cy: c.y, w: q.w, h: q.h, caja: { x: c.x - q.w / 2, y: c.y - q.h / 2, w: q.w, h: q.h }, forma: n.forma, fijo })
  }
  return { nodos: out, anillo, ...(d.centro && R ? { centro: { x: 0, y: 0, rx: R.rx, ry: R.ry } } : {}) }
}

// ── los trazos ──

const normal: Record<Lado, Punto> = { arriba: { x: 0, y: -1 }, abajo: { x: 0, y: 1 }, izq: { x: -1, y: 0 }, der: { x: 1, y: 0 } }

/** El lado de A que mira a B (y el de B que mira a A). `abajo` prefiere salir por abajo si B está debajo. */
export function lados(A: NodoGeo, B: NodoGeo, direccion: 'abajo' | 'derecha' | 'lazo'): [Lado, Lado] {
  const dx = B.cx - A.cx, dy = B.cy - A.cy
  const vertical = Math.abs(dy) / ((A.h + B.h) / 2 + 1) >= Math.abs(dx) / ((A.w + B.w) / 2 + 1) * (direccion === 'abajo' ? 0.8 : direccion === 'derecha' ? 1.25 : 1)
  if (vertical) return dy >= 0 ? ['abajo', 'arriba'] : ['arriba', 'abajo']
  return dx >= 0 ? ['der', 'izq'] : ['izq', 'der']
}

/** Las formas redondas convergen en un solo puerto por lado (la sinapsis); las rectas reparten. */
const convergen = (forma: Forma) => forma === 'circulo' || forma === 'rombo' || forma === 'hexagono'

/** El punto de un lado a la fracción `t` (0..1) de su largo; en las formas que convergen, siempre el centro del lado. */
export function puerto(n: NodoGeo, lado: Lado, t = 0.5): Punto {
  const u = convergen(n.forma) ? 0.5 : t
  const { x, y, w, h } = n.caja
  switch (lado) {
    case 'arriba': return { x: x + w * u, y }
    case 'abajo': return { x: x + w * u, y: y + h }
    case 'izq': return { x, y: y + h * u }
    default: return { x: x + w, y: y + h * u }
  }
}

/** Una cúbica muestreada. */
function cubica(p0: Punto, p1: Punto, p2: Punto, p3: Punto, n = 40): Punto[] {
  const out: Punto[] = []
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t
    out.push({ x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x, y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y })
  }
  return out
}

/** Una línea quebrada con esquinas redondeadas (radio r), muestreada, y su trazo SVG. */
function quebrada(P: Punto[], r = 34): { d: string; puntos: Punto[] } {
  let d = `M ${f(P[0].x)} ${f(P[0].y)}`
  const puntos: Punto[] = [P[0]]
  for (let i = 1; i < P.length - 1; i++) {
    const a = P[i - 1], b = P[i], c = P[i + 1]
    const ab = Math.hypot(b.x - a.x, b.y - a.y), bc = Math.hypot(c.x - b.x, c.y - b.y)
    const q = Math.min(r, ab / 2, bc / 2)
    const p1 = { x: b.x + ((a.x - b.x) / ab) * q, y: b.y + ((a.y - b.y) / ab) * q }
    const p2 = { x: b.x + ((c.x - b.x) / bc) * q, y: b.y + ((c.y - b.y) / bc) * q }
    d += ` L ${f(p1.x)} ${f(p1.y)} Q ${f(b.x)} ${f(b.y)} ${f(p2.x)} ${f(p2.y)}`
    puntos.push(p1)
    for (let k = 1; k <= 8; k++) { const t = k / 8, u = 1 - t; puntos.push({ x: u * u * p1.x + 2 * u * t * b.x + t * t * p2.x, y: u * u * p1.y + 2 * u * t * b.y + t * t * p2.y }) }
  }
  const z = P[P.length - 1]
  d += ` L ${f(z.x)} ${f(z.y)}`
  puntos.push(z)
  return { d, puntos }
}

function acumular(P: Punto[]): { acumulado: number[]; largo: number } {
  const acumulado = [0]
  for (let i = 1; i < P.length; i++) acumulado.push(acumulado[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y))
  return { acumulado, largo: acumulado[acumulado.length - 1] }
}

/** El punto a la distancia `s` del inicio (la señal en su viaje) y su dirección. */
export function enTrazo(a: Pick<AristaGeo, 'puntos' | 'acumulado' | 'largo'>, s: number): { x: number; y: number; ang: number } {
  const P = a.puntos, A = a.acumulado
  if (P.length < 2) return { x: P[0]?.x ?? 0, y: P[0]?.y ?? 0, ang: 0 }
  const d = Math.max(0, Math.min(a.largo, s))
  let lo = 0, hi = A.length - 1
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (A[m] <= d) lo = m; else hi = m }
  const seg = A[hi] - A[lo] || 1, t = (d - A[lo]) / seg
  return { x: P[lo].x + (P[hi].x - P[lo].x) * t, y: P[lo].y + (P[hi].y - P[lo].y) * t, ang: Math.atan2(P[hi].y - P[lo].y, P[hi].x - P[lo].x) }
}

/**
 * El diagrama entero, listo para pintar: nodos, aristas con su trazo y los límites de todo (para encajarlo). Con dirección
 * `auto` y el área donde va, compila las dos direcciones y se queda con la que deja los nodos más grandes (la que se lee
 * mejor en esa caja), como el compilador del lienzo; sin área, hacia abajo.
 */
export function disponer(d: DiagramaD, area?: Caja): DiagramaGeo {
  if (d.disposicion === 'lazo' && d.nodos.length >= 3) return disponerEn(d, 'lazo', area)
  if (d.direccion === 'auto') {
    const abajo = disponerEn(d, 'abajo')
    if (!area) return abajo
    const derecha = disponerEn(d, 'derecha')
    return encajar(derecha.limites, area).s > encajar(abajo.limites, area).s * 1.04 ? derecha : abajo
  }
  return disponerEn(d, d.direccion)
}

function disponerEn(d: DiagramaD, direccion: 'abajo' | 'derecha' | 'lazo', area?: Caja): DiagramaGeo {
  const lazo = direccion === 'lazo' ? acomodarLazo(d, area ? area.w / Math.max(1, area.h) : 1.6) : null
  const nodos = lazo ? lazo.nodos : acomodar(d, direccion as 'abajo' | 'derecha')
  // Límites de los nodos (los carriles de vuelta corren por fuera de ellos).
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const n of nodos.values()) { x0 = Math.min(x0, n.caja.x); y0 = Math.min(y0, n.caja.y); x1 = Math.max(x1, n.caja.x + n.caja.w); y1 = Math.max(y1, n.caja.y + n.caja.h) }

  // Puertos: qué aristas salen y entran por cada lado de cada nodo, para repartirlas ordenadas por su otro extremo.
  const normales = d.aristas.filter(a => (lazo || a.tipo !== 'vuelta') && nodos.has(a.desde) && nodos.has(a.hacia))
  const cuerdaPre = (a: { desde: string; hacia: string }) => {
    if (!lazo) return false
    const i = lazo.anillo.indexOf(a.desde), j = lazo.anillo.indexOf(a.hacia)
    if (i < 0 || j < 0) return false
    const dif = Math.abs(i - j)
    return dif !== 1 && dif !== lazo.anillo.length - 1
  }
  const ladosDe = new Map<string, [Lado, Lado]>()
  const porLado = new Map<string, Array<{ clave: string; otro: NodoGeo; extremo: 'desde' | 'hacia' }>>()
  for (const a of normales) {
    if (cuerdaPre(a)) continue
    const A = nodos.get(a.desde)!, B = nodos.get(a.hacia)!
    const [la, lb] = lados(A, B, direccion === 'lazo' ? 'lazo' : direccion)
    const clave = claveArista(a.desde, a.hacia)
    ladosDe.set(clave, [la, lb])
    const meter = (n: NodoGeo, l: Lado, otro: NodoGeo, extremo: 'desde' | 'hacia') => {
      const k = `${n.id}|${l}`
      const lista = porLado.get(k) ?? []
      lista.push({ clave, otro, extremo }); porLado.set(k, lista)
    }
    meter(A, la, B, 'desde'); meter(B, lb, A, 'hacia')
  }
  const fraccion = new Map<string, number>()
  for (const [k, lista] of porLado) {
    const lado = k.split('|')[1] as Lado
    const horizontal = lado === 'arriba' || lado === 'abajo'
    lista.sort((p, q) => (horizontal ? p.otro.cx - q.otro.cx : p.otro.cy - q.otro.cy))
    lista.forEach((e, i) => fraccion.set(`${e.clave}|${e.extremo}`, lista.length === 1 ? 0.5 : 0.2 + (0.6 * (i + 0.5)) / lista.length))
  }

  const aristas: AristaGeo[] = []
  // En el lazo, una CUERDA (entre estaciones que no son vecinas en el anillo) va por dentro: sale y entra por el lado que
  // mira al centro y se curva hacia él, en vez de cruzar por encima de la estación de en medio.
  const orden = lazo ? lazo.anillo : []
  const esCuerda = (a: { desde: string; hacia: string }) => {
    if (!lazo) return false
    const i = orden.indexOf(a.desde), j = orden.indexOf(a.hacia)
    if (i < 0 || j < 0) return false
    const dif = Math.abs(i - j)
    return dif !== 1 && dif !== orden.length - 1
  }
  for (const a of normales) {
    const A = nodos.get(a.desde)!, B = nodos.get(a.hacia)!
    const clave = claveArista(a.desde, a.hacia)
    if (esCuerda(a)) {
      const centro = { id: '·', cx: 0, cy: 0, w: 1, h: 1, caja: { x: 0, y: 0, w: 1, h: 1 }, forma: 'caja' as const, fijo: true }
      const la = lados(A, centro, 'lazo')[0], lb = lados(B, centro, 'lazo')[0]
      const p0 = puerto(A, la, 0.5), p3 = puerto(B, lb, 0.5)
      const p1 = { x: p0.x * 0.62, y: p0.y * 0.62 }, p2 = { x: p3.x * 0.62, y: p3.y * 0.62 }
      aristas.push(cerrar({ clave, desde: a.desde, hacia: a.hacia, tipo: a.tipo, texto: a.texto, porConstruir: a.porConstruir, tasa: a.tasa,
        d: `M ${f(p0.x)} ${f(p0.y)} C ${f(p1.x)} ${f(p1.y)} ${f(p2.x)} ${f(p2.y)} ${f(p3.x)} ${f(p3.y)}`, puntos: cubica(p0, p1, p2, p3) }))
      continue
    }
    const [la, lb] = ladosDe.get(clave)!
    const p0 = puerto(A, la, fraccion.get(`${clave}|desde`)), p3 = puerto(B, lb, fraccion.get(`${clave}|hacia`))
    const dist = Math.hypot(p3.x - p0.x, p3.y - p0.y)
    const k = Math.max(36, Math.min(200, dist * 0.42))
    const n0 = normal[la], n1 = normal[lb]
    const p1 = { x: p0.x + n0.x * k, y: p0.y + n0.y * k }, p2 = { x: p3.x + n1.x * k, y: p3.y + n1.y * k }
    const puntos = cubica(p0, p1, p2, p3)
    aristas.push(cerrar({ clave, desde: a.desde, hacia: a.hacia, tipo: a.tipo, texto: a.texto, porConstruir: a.porConstruir, tasa: a.tasa,
      d: `M ${f(p0.x)} ${f(p0.y)} C ${f(p1.x)} ${f(p1.y)} ${f(p2.x)} ${f(p2.y)} ${f(p3.x)} ${f(p3.y)}`, puntos }))
  }

  // La vuelta: por fuera, cada una por su carril (de adentro hacia afuera en el orden declarado).
  const vueltas = lazo ? [] : d.aristas.filter(a => a.tipo === 'vuelta' && nodos.has(a.desde) && nodos.has(a.hacia))
  vueltas.forEach((a, i) => {
    const A = nodos.get(a.desde)!, B = nodos.get(a.hacia)!
    const carril = 64 + i * 40
    let P: Punto[]
    if (direccion === 'derecha') {
      const y = y1 + carril
      const s = { x: A.cx, y: A.caja.y + A.caja.h }, e = { x: B.cx, y: B.caja.y + B.caja.h }
      P = [s, { x: s.x, y }, { x: e.x, y }, e]
    } else {
      const x = x1 + carril
      const s = { x: A.caja.x + A.caja.w, y: A.cy }, e = { x: B.caja.x + B.caja.w, y: B.cy }
      P = [s, { x, y: s.y }, { x, y: e.y }, e]
    }
    const q = quebrada(P)
    aristas.push(cerrar({ clave: claveArista(a.desde, a.hacia), desde: a.desde, hacia: a.hacia, tipo: a.tipo, texto: a.texto, porConstruir: a.porConstruir, tasa: a.tasa, d: q.d, puntos: q.puntos }))
  })

  // Límites de todo (nodos, trazos y el aire de las etiquetas).
  for (const a of aristas) for (const p of a.puntos) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y) }
  for (const a of aristas) if (a.texto) {
    const w = Math.min(300, 9 * a.texto.length + 34)
    x0 = Math.min(x0, a.ancla.x - w / 2); x1 = Math.max(x1, a.ancla.x + w / 2); y0 = Math.min(y0, a.ancla.y - 20); y1 = Math.max(y1, a.ancla.y + 20)
  }
  if (lazo?.centro) { const c = lazo.centro; x0 = Math.min(x0, c.x - c.rx); x1 = Math.max(x1, c.x + c.rx); y0 = Math.min(y0, c.y - c.ry); y1 = Math.max(y1, c.y + c.ry) }
  if (!Number.isFinite(x0)) { x0 = 0; y0 = 0; x1 = 1; y1 = 1 }
  const m = SEPARACION.margen
  return { nodos, aristas, limites: { x: x0 - m, y: y0 - m, w: x1 - x0 + 2 * m, h: y1 - y0 + 2 * m }, direccion, ...(lazo?.centro ? { centro: lazo.centro } : {}) }
}

function cerrar(a: Omit<AristaGeo, 'acumulado' | 'largo' | 'punta' | 'ancla'>): AristaGeo {
  const { acumulado, largo } = acumular(a.puntos)
  const fin = a.puntos[a.puntos.length - 1]
  const atras = enTrazo({ puntos: a.puntos, acumulado, largo }, Math.max(0, largo - 10))
  const ancla = enTrazo({ puntos: a.puntos, acumulado, largo }, largo / 2)
  return { ...a, acumulado, largo, punta: { x: fin.x, y: fin.y, ang: Math.atan2(fin.y - atras.y, fin.x - atras.x) }, ancla: { x: ancla.x, y: ancla.y } }
}

/** El triángulo de la punta de flecha (trazo SVG). */
export function trazoPunta(p: AristaGeo['punta'], l = 19): string {
  const a = p.ang, w = 0.52
  const x1 = p.x - l * Math.cos(a - w), y1 = p.y - l * Math.sin(a - w)
  const x2 = p.x - l * Math.cos(a + w), y2 = p.y - l * Math.sin(a + w)
  return `M ${f(p.x)} ${f(p.y)} L ${f(x1)} ${f(y1)} L ${f(x2)} ${f(y2)} Z`
}

// ── encajar el diagrama en la caja del bloque ──

export interface Encaje { s: number; ox: number; oy: number }

/**
 * La escala y el traslado que meten los límites del diagrama en un área (centrado). Nunca agranda más de `max` (un
 * diagrama chico no se vuelve gigante): crece hasta llenar con aire o se encoge para caber.
 */
export function encajar(lim: Caja, area: Caja, max = 1.15): Encaje {
  const s = Math.max(0.05, Math.min(max, area.w / Math.max(1, lim.w), area.h / Math.max(1, lim.h)))
  return { s, ox: area.x + (area.w - lim.w * s) / 2 - lim.x * s, oy: area.y + (area.h - lim.h * s) / 2 - lim.y * s }
}

/** Del espacio del diagrama al del bloque, y de vuelta (la mano arrastra en pantalla y guarda en el diagrama). */
export const aBloque = (e: Encaje, p: Punto): Punto => ({ x: p.x * e.s + e.ox, y: p.y * e.s + e.oy })
export const aDiagrama = (e: Encaje, p: Punto): Punto => ({ x: (p.x - e.ox) / e.s, y: (p.y - e.oy) / e.s })

/** Cuántas señales corren a la vez por un trazo y a qué paso (px del diagrama por segundo). La vuelta, lenta y en oro;
 *  lo frágil, de a poco; el hueco, nada: por construir no corre nada (sería mentir). */
export function senalesDe(tipo: TipoArista, largo: number, porConstruir = false): { cuantas: number; velocidad: number } {
  if (tipo === 'hueco' || porConstruir) return { cuantas: 0, velocidad: 0 }
  const base = Math.max(1, Math.round(largo / 210))
  if (tipo === 'fragil') return { cuantas: Math.max(1, Math.floor(base / 2)), velocidad: 70 }
  if (tipo === 'vuelta') return { cuantas: Math.max(2, Math.round(largo / 340)), velocidad: 95 }
  if (tipo === 'agente') return { cuantas: base, velocidad: 150 }
  return { cuantas: base, velocidad: 125 }
}
