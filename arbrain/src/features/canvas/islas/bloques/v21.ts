/**
 * Mapa v21 «Sistema nervioso» (30 nov 2026) · la parte PURA de los dos bloques nuevos, compartida por el componente vivo
 * (`registro.tsx`) y el dibujo ligero (`pintar.ts`): de lejos y de cerca, cada cosa en el mismo sitio.
 *
 *   foco        el núcleo del mapa: los videos largos de la semana contra su piso (3 arcos) y los del mes (12 marcas)
 *   calendario  el calendario real de la app; de lejos, la semana de la fuente `agenda` en siete columnas
 *
 * Daniel (30 nov): «en el centro me gusta lo del foco y 3 videos» · «Quiero incluir un widget, esto sí, un widget visible
 * de mi calendario. Con un filtro de día, mes, semana. Y hábitos, incluso si con un botón si quiero abrir el widget como tal
 * del calendario». Sin dato, «sin dato» (nunca un 0 inventado).
 */
import type { LecturaFuente } from '../fuentes'

// ── El foco ──

export interface LecturaFoco { semana: { hechos: number; meta: number; desde?: string; hasta?: string }; mes: { hechos: number; meta: number; nombre: string } }

/** El foco leído con tolerancia; null si la fuente no trae su forma. */
export function focoDe(l: LecturaFuente | undefined): LecturaFoco | null {
  if (!l || l.estado !== 'ok' || !l.valor || typeof l.valor !== 'object') return null
  const v = l.valor as Partial<LecturaFoco>
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.floor(x) : null)
  const sh = n(v.semana?.hechos), sm = n(v.semana?.meta), mh = n(v.mes?.hechos), mm = n(v.mes?.meta)
  if (sh === null || !sm || mh === null || !mm) return null
  return { semana: { hechos: sh, meta: sm, desde: v.semana?.desde, hasta: v.semana?.hasta }, mes: { hechos: mh, meta: mm, nombre: String(v.mes?.nombre ?? 'el mes') } }
}

export interface ArcoFoco { a0: number; a1: number; lleno: boolean; siguiente: boolean }
export interface MarcaFoco { a: number; lleno: boolean }

/**
 * La geometría del anillo, en ángulos (radianes, 0 = arriba, sentido del reloj): los arcos de la semana con un hueco entre
 * ellos y las marcas del mes repartidas en la vuelta. `siguiente` es el lugar que toca llenar (el que late de cerca).
 */
export function anilloFoco(f: LecturaFoco | null, metaS = 3, metaM = 12): { arcos: ArcoFoco[]; marcas: MarcaFoco[] } {
  const nS = f?.semana.hechos ?? -1, mS = f?.semana.meta ?? metaS
  const nM = f?.mes.hechos ?? -1, mM = f?.mes.meta ?? metaM
  const paso = (Math.PI * 2) / mS, hueco = 0.09
  const arcos = Array.from({ length: mS }, (_, i) => ({ a0: i * paso + hueco, a1: (i + 1) * paso - hueco, lleno: i < nS, siguiente: f !== null && i === nS }))
  const marcas = Array.from({ length: mM }, (_, i) => ({ a: (i + 0.5) * (Math.PI * 2) / mM, lleno: i < nM }))
  return { arcos, marcas }
}

/** Punto de un ángulo del anillo (0 = arriba). */
export const enAnillo = (cx: number, cy: number, r: number, a: number) => ({ x: cx + Math.sin(a) * r, y: cy - Math.cos(a) * r })

/** Las medidas del anillo dentro de su caja: centro, radios y dónde van los botones (abajo). */
export function medidasFoco(c: { x: number; y: number; w: number; h: number }, botones: number) {
  const pie = botones ? 96 : 0
  const R = Math.max(40, Math.min(c.w, c.h - pie) / 2 - 8)
  const cx = c.x + c.w / 2, cy = c.y + (c.h - pie) / 2
  return { cx, cy, R, rMarcas: R * 0.93, rArcos: R * 0.8, rDisco: R * 0.68, grueso: R * 0.075, pieY: c.y + c.h - pie + 22 }
}

// ── El calendario: la semana de lejos ──

export interface EventoAgenda { titulo: string; inicio: string; fin: string; todoElDia: boolean }
export interface LecturaAgenda { hoy: string; eventos: EventoAgenda[] }

export function agendaDe(l: LecturaFuente | undefined): LecturaAgenda | null {
  if (!l || l.estado !== 'ok' || !l.valor || typeof l.valor !== 'object') return null
  const v = l.valor as Partial<LecturaAgenda>
  if (typeof v.hoy !== 'string' || !Array.isArray(v.eventos)) return null
  return { hoy: v.hoy, eventos: v.eventos.filter(e => e && typeof e.inicio === 'string' && typeof e.fin === 'string') }
}

const sumar = (dia: string, n: number) => { const d = new Date(`${dia}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
/** Lunes de la semana del día (civil). */
export const lunesDe = (dia: string) => sumar(dia, -((new Date(`${dia}T12:00:00Z`).getUTCDay() + 6) % 7))
const INICIAL = ['L', 'M', 'M', 'J', 'V', 'S', 'D']

/** El día civil y la hora decimal de un ISO en la zona dada (por defecto la del dueño original). */
export function civilYHora(iso: string, zona = 'America/Mexico_City'): { dia: string; hora: number } | null {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return { dia: iso, hora: 0 }
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(t))
  const g = (k: string) => p.find(x => x.type === k)?.value ?? '00'
  return { dia: `${g('year')}-${g('month')}-${g('day')}`, hora: Number(g('hour')) + Number(g('minute')) / 60 }
}

export interface ColumnaSemana { dia: string; inicial: string; numero: number; hoy: boolean; bloques: Array<{ titulo: string; h0: number; h1: number }>; todoElDia: string[] }

/**
 * La semana en siete columnas (lunes a domingo) con sus bloques entre `desde` y `hasta` horas (lo de antes o después se
 * recorta a la ventana; lo de todo el día va arriba, aparte). Puro.
 */
export function semanaDe(a: LecturaAgenda, desde = 5, hasta = 22, zona?: string): ColumnaSemana[] {
  const lunes = lunesDe(a.hoy)
  const cols: ColumnaSemana[] = Array.from({ length: 7 }, (_, i) => { const dia = sumar(lunes, i); return { dia, inicial: INICIAL[i], numero: Number(dia.slice(8)), hoy: dia === a.hoy, bloques: [], todoElDia: [] } })
  for (const e of a.eventos) {
    const i0 = civilYHora(e.inicio, zona), i1 = civilYHora(e.fin, zona)
    if (!i0 || !i1) continue
    const col = cols.find(c => c.dia === i0.dia)
    if (!col) continue
    if (e.todoElDia) { if (col.todoElDia.length < 3) col.todoElDia.push(e.titulo); continue }
    const h0 = Math.max(desde, i0.hora), h1 = Math.min(hasta, i1.dia === i0.dia ? i1.hora : hasta)
    if (h1 - h0 < 0.1) continue
    col.bloques.push({ titulo: e.titulo, h0, h1 })
  }
  return cols
}
