/**
 * Mapa v22 · el bloque `embudo` (6 dic 2026), la parte PURA que comparten el componente vivo (`registro.tsx`) y el dibujo
 * ligero (`pintar.ts`): qué pasos trae la fuente, cuál es el paso donde más se cae la gente y dónde va cada cosa.
 *
 * Daniel (6 dic, 11:31): «otra cosa que quiero incluir en el lienzo son las métricas de BI, no todas, para eso está el panel
 * especial, pero sí al menos este embudo… literalmente ver todas las métricas pero ahora sí, sólido!!».
 *
 * La fuente es `bi:embudo-web` (`islas/fuentes.ts › leerSerieBI`, la misma lectura que el panel del BI, `bi/modelo.ts ›
 * leerEmbudo`). Reglas que el dibujo no rompe:
 *   - un paso sin medir (`valor: null`) dice «sin medir» y su barra es un hueco punteado: nunca 0;
 *   - un paso `aparte` (otra fuente, como Polar) va en su propia columna con su número y SIN porcentaje;
 *   - el porcentaje entre pasos es el que calculó el BI (`paso`), nunca uno nuevo; el paso con el menor se marca:
 *     «aquí se cae» (el mismo criterio que la anotación del panel).
 * Puro (tests/canvas/islas-embudo.test.ts).
 */
import type { LecturaFuente, LecturaSerieBI } from '../fuentes'

export type PasoVivo = NonNullable<LecturaSerieBI['pasos']>[number]

export interface EmbudoVivo {
  nombre: string
  /** La frase del BI («De 339 que vieron…, el paso más estrecho…»). */
  frase: string
  /** Qué cuenta y en qué ventana. */
  nota: string | null
  /** Hasta qué día cubre la lectura (AAAA-MM-DD). */
  hasta: string | null
  fuente: string
  /** Los pasos encadenados (en orden) y los que van aparte, cada uno con su índice original. */
  cadena: Array<PasoVivo & { i: number }>
  aparte: Array<PasoVivo & { i: number }>
  /** El índice (en `cadena`) del paso donde más se cae la gente; null si no hay porcentajes que comparar. */
  peor: number | null
}

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)

/**
 * La lectura de la fuente como embudo; null si no trae pasos (otra serie del BI, o sin dato). Un paso que no trae su forma
 * se descarta, no se rellena: un número inventado sería peor que un hueco.
 */
export function embudoDe(l: LecturaFuente | undefined): EmbudoVivo | null {
  if (!l || !obj(l.valor)) return null
  const v = l.valor as Partial<LecturaSerieBI>
  if (!Array.isArray(v.pasos) || !v.pasos.length) return null
  const pasos = v.pasos.filter((p): p is PasoVivo => obj(p) && typeof p.etiqueta === 'string' && (p.valor === null || (typeof p.valor === 'number' && Number.isFinite(p.valor))))
    .map((p, i) => ({ ...p, paso: typeof p.paso === 'number' && Number.isFinite(p.paso) ? p.paso : null, aparte: !!p.aparte, i }))
  const cadena = pasos.filter(p => !p.aparte), aparte = pasos.filter(p => p.aparte)
  if (!cadena.length && !aparte.length) return null
  return {
    nombre: typeof v.nombre === 'string' ? v.nombre : 'El embudo', frase: typeof v.frase === 'string' ? v.frase : '',
    nota: typeof v.nota === 'string' ? v.nota : null, hasta: typeof v.hasta === 'string' ? v.hasta : null,
    fuente: typeof v.fuente === 'string' ? v.fuente : '', cadena, aparte, peor: peorPaso(cadena),
  }
}

/** El paso de la cadena con el menor porcentaje de paso (el primero si empatan); los pasos sin porcentaje no cuentan. */
export function peorPaso(cadena: ReadonlyArray<Pick<PasoVivo, 'paso'>>): number | null {
  let peor: number | null = null
  cadena.forEach((p, k) => { if (k > 0 && p.paso !== null && (peor === null || p.paso < (cadena[peor].paso as number))) peor = k })
  return peor
}

/** «pasa 36 %», con un decimal por debajo de 10 % («0.8 %», no «1 %» ni «0 %»): el mismo redondeo que el panel. */
export function pctPaso(f: number): string {
  const p = f * 100
  return `${p > 0 && p < 10 ? Math.round(p * 10) / 10 : Math.round(p)} %`
}

/** Lo que dice el hueco entre dos pasos de la cadena (el de llegada es `b`). */
export function entrePasos(b: Pick<PasoVivo, 'valor' | 'paso'>): string {
  if (b.valor === null) return 'sin medir'
  if (b.paso === null) return 'no se puede decir'
  return `pasa ${pctPaso(b.paso)}`
}

/** El número de un paso tal cual: su cifra, o «sin medir» (nunca 0). */
export const cifraPaso = (p: Pick<PasoVivo, 'valor' | 'cifra'>) => (p.valor === null ? 'sin medir' : p.cifra ?? String(p.valor))

/**
 * Alto de la barra de un paso frente al primero: raíz cuadrada (como el panel: los pasos chicos se siguen viendo) y un
 * mínimo visible para el 0 medido. null = sin medir (se dibuja el hueco, no una barra).
 */
export function altoBarra(v: number | null, primero: number | null, max: number): number | null {
  if (v === null) return null
  if (!primero || primero <= 0) return v > 0 ? max : Math.max(4, max * 0.012)
  return Math.max(Math.max(4, max * 0.012), Math.sqrt(Math.min(1, v / primero)) * max)
}

export interface GeomEmbudo {
  cabeza: { x: number; y: number; w: number; h: number }
  pie: { x: number; y: number; w: number; h: number }
  /** Una columna por paso encadenado: su caja, el centro de su barra y el alto máximo de barra. */
  columnas: Array<{ x: number; w: number; cx: number; barraW: number }>
  /** Banda de cada columna: etiqueta arriba, barras, número y nota. */
  filas: { etiqueta: number; barras: [number, number]; numero: number; nota: number; fin: number }
  /** La zona de los pasos aparte (null si no hay): su separador y una tarjeta por paso, apiladas. */
  aparte: { x: number; w: number; titulo: number; tarjetas: Array<{ y: number; h: number }> } | null
}

/** Dónde va cada cosa en una caja de `w × h` (px de la receta). Mismas cuentas para el componente y el dibujo. */
export function geometriaEmbudo(nCadena: number, nAparte: number, w: number, h: number, x0 = 0, y0 = 0): GeomEmbudo {
  const CABEZA = 112, PIE = 66, HUECO = 96
  const anchoAparte = nAparte ? Math.min(900, Math.round(w * 0.27)) : 0
  const anchoCadena = w - (nAparte ? anchoAparte + HUECO : 0)
  const n = Math.max(1, nCadena)
  const cw = anchoCadena / n
  const columnas = Array.from({ length: nCadena }, (_, k) => ({ x: x0 + k * cw, w: cw, cx: x0 + k * cw + cw / 2, barraW: Math.min(220, cw * 0.36) }))
  const top = y0 + CABEZA + 34, fin = y0 + h - PIE - 22
  const etiqueta = top, barras: [number, number] = [top + 92, fin - 190], numero = fin - 176, nota = fin - 94
  const ya = top, yb = fin
  // Tarjetas del alto de su contenido (etiqueta, número y nota), apiladas y centradas en alto con las barras.
  const libre = yb - (ya + 52), alto = Math.min(236, (libre - 24 * (nAparte - 1)) / Math.max(1, nAparte))
  const pila = nAparte * alto + 24 * Math.max(0, nAparte - 1)
  const y1 = Math.max(ya + 52, Math.min(yb - pila, (barras[0] + barras[1]) / 2 - pila / 2))
  const tarjetas = nAparte ? Array.from({ length: nAparte }, (_, k) => ({ y: y1 + k * (alto + 24), h: alto })) : []
  return {
    cabeza: { x: x0, y: y0, w, h: CABEZA }, pie: { x: x0, y: y0 + h - PIE, w, h: PIE }, columnas,
    filas: { etiqueta, barras, numero, nota, fin },
    aparte: nAparte ? { x: x0 + anchoCadena + HUECO, w: anchoAparte, titulo: y1 - 46, tarjetas } : null,
  }
}

/** El pie: qué cuenta, hasta cuándo y de dónde sale (las dos fuentes si hay pasos aparte). */
export function pieEmbudo(e: EmbudoVivo): string {
  const fuentes = [...new Set([e.fuente, ...e.aparte.map(p => p.fuente ?? '')].filter(Boolean))]
  const hasta = /^(\d{4})-(\d{2})-(\d{2})$/.exec(e.hasta ?? '')
  const MESES = 'ene feb mar abr may jun jul ago sep oct nov dic'.split(' ')
  return [e.nota, hasta ? `Hasta el ${Number(hasta[3])} ${MESES[Number(hasta[2]) - 1]}.` : null, fuentes.length ? `Fuente: ${fuentes.join(' · ')}.` : null].filter(Boolean).join(' ')
}
