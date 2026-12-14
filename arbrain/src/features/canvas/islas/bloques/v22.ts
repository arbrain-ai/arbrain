/**
 * Mapa v22 «Sistema nervioso · el modelo vivo» (4 dic 2026) · la parte PURA de los tres bloques que leen el modelo del
 * negocio (fuente `hipotesis`, de `project/mi-negocio/hipotesis.json`), compartida por el componente vivo (`registro.tsx`)
 * y el dibujo ligero (`pintar.ts`): de lejos y de cerca, la misma lectura en el mismo sitio.
 *
 *   cuello    el cuello actual: su etapa, su frase y la fecha en que Levy lo leyó (antes era texto fijo en la pieza)
 *   perillas  «Qué perilla mueve qué»: cada hipótesis con su perilla → lo que mueve, su estado y su fecha
 *   juegos    una decisión ABIERTA de Daniel (hoy, los cinco juegos de la transición), sus opciones y, si la firma, la elegida
 *
 * Daniel (4 dic): «ok si actualiza lo del lienzo». Sin dato, «sin dato» (nunca un texto inventado).
 */
import type { LecturaFuente } from '../fuentes'
import type { CuelloVivo, DecisionAbierta, EstadoHipotesis, HipotesisViva, ModeloNegocio } from '@/features/negocio/hipotesis'

/** El modelo leído con tolerancia; null si la fuente no trae su forma. */
export function modeloDe(l: LecturaFuente | undefined): ModeloNegocio | null {
  if (!l || l.estado !== 'ok' || !l.valor || typeof l.valor !== 'object') return null
  const v = l.valor as Partial<ModeloNegocio>
  if (!Array.isArray(v.hipotesis) || !Array.isArray(v.abiertas)) return null
  return { cuello: v.cuello ?? null, hipotesis: v.hipotesis, abiertas: v.abiertas, avisos: Array.isArray(v.avisos) ? v.avisos : [] }
}

export const cuelloDe = (l: LecturaFuente | undefined): CuelloVivo | null => modeloDe(l)?.cuello ?? null

/** La hipótesis cuya perilla es el cuello (lo que Levy cree que lo mueve); null si no hay ninguna escrita. */
export function palancaDelCuello(l: LecturaFuente | undefined): HipotesisViva | null {
  const m = modeloDe(l)
  return m?.cuello ? m.hipotesis.find(h => h.perilla === m.cuello!.etapa) ?? null : null
}

/** Las hipótesis que caben (las primeras `max`) y cuántas más hay en el archivo. */
export function perillasDe(l: LecturaFuente | undefined, max = 6): { lista: HipotesisViva[]; mas: number } | null {
  const m = modeloDe(l)
  if (!m) return null
  return { lista: m.hipotesis.slice(0, max), mas: Math.max(0, m.hipotesis.length - max) }
}

/** La decisión pedida (por id) o la primera; null si no hay. */
export function decisionDe(l: LecturaFuente | undefined, id?: string): DecisionAbierta | null {
  const m = modeloDe(l)
  if (!m) return null
  return (id ? m.abiertas.find(a => a.id === id) : m.abiertas[0]) ?? null
}

const MESES = 'ene feb mar abr may jun jul ago sep oct nov dic'.split(' ')
/** «2026-12-04» → «4 dic 2026»; sin fecha, «sin fecha». */
export function fechaCorta(f: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(f ?? '')
  return m ? `${Number(m[3])} ${MESES[Number(m[2]) - 1]} ${m[1]}` : 'sin fecha'
}

/** Cómo se ve cada estado: su palabra y su tono (oro = probada, dolor = refutada, gris = sin probar, roto = inválido). */
export function estadoHip(e: EstadoHipotesis | null): { texto: string; tono: 'oro' | 'dolor' | 'gris' | 'roto' } {
  if (e === 'probada') return { texto: 'probada', tono: 'oro' }
  if (e === 'refutada') return { texto: 'refutada', tono: 'dolor' }
  if (e === 'sin probar') return { texto: 'sin probar', tono: 'gris' }
  return { texto: 'estado inválido', tono: 'roto' }
}

/**
 * Dónde va cada opción de una decisión, en una caja de `w × h`: en un arco suave (nada de rejilla), de izquierda a derecha,
 * los extremos más altos que el centro. Devuelve el centro y el radio de cada orbe.
 */
export function arcoOpciones(n: number, w: number, h: number, x0 = 0, y0 = 0): Array<{ x: number; y: number; r: number }> {
  if (n <= 0) return []
  const paso = w / n
  const r = Math.min(paso * 0.42, h * 0.3)
  const caida = Math.max(0, h - 2 * r - h * 0.42)   // cuánto baja el centro del arco frente a los extremos
  return Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 0.5 : i / (n - 1)
    return { x: x0 + paso * (i + 0.5), y: y0 + r + caida * Math.sin(Math.PI * t), r }
  })
}

/** El arco de opciones centrado en alto dentro de `hTotal`, dejando `pie` px bajo cada orbe para su texto. */
export function arcoCentrado(n: number, w: number, hTotal: number, pie: number, x0 = 0, y0 = 0): Array<{ x: number; y: number; r: number }> {
  const a = arcoOpciones(n, w, hTotal - pie, x0, 0)
  if (!a.length) return a
  const usado = Math.max(...a.map(q => q.y + q.r)) + pie
  const dy = y0 + Math.max(0, (hTotal - usado) / 2)
  return a.map(q => ({ ...q, y: q.y + dy }))
}
