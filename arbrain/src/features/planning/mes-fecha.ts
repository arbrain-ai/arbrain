import { addDays, addMonths, endOfMonth, format, parseISO, startOfMonth, startOfWeek } from 'date-fns'
import { dayKey } from './model'

/** El mes propio del menú de la fecha (22 dic 2026). Lógica pura, sin React (tests/planning/mes-fecha.test.ts). */

export interface DiaDelMes { dia: string; numero: string; enMes: boolean; hoy: boolean; elegido: boolean; /** Primer y último día del tramo elegido (la Semana a la vista). */ inicio: boolean; fin: boolean }

/** Seis semanas de lunes a domingo, siempre seis: el menú no cambia de alto al pasar de mes. `desde`–`hasta`: lo que se ve en el calendario. */
export function semanasDelMes(mes: Date, hoy: string, desde: string | null, hasta: string | null = desde): DiaDelMes[][] {
  const primero = startOfWeek(startOfMonth(mes), { weekStartsOn: 1 })
  return Array.from({ length: 6 }, (_, s) => Array.from({ length: 7 }, (_, d) => {
    const f = addDays(primero, s * 7 + d), dia = dayKey(f)
    return { dia, numero: format(f, 'd'), enMes: f.getMonth() === mes.getMonth(), hoy: dia === hoy,
      elegido: desde !== null && hasta !== null && dia >= desde && dia <= hasta, inicio: dia === desde, fin: dia === hasta }
  }))
}

/** El mismo día en otro mes; si no existe (31 → febrero), el último. */
export function enOtroMes(dia: string, meses: number): string { return dayKey(addMonths(parseISO(dia), meses)) }

/**
 * A qué día lleva cada tecla (el patrón de selector de fecha de WAI-ARIA): ← → un día, ↑ ↓ una semana, Inicio/Fin el lunes y el domingo,
 * Re Pág/Av Pág un mes y con ⇧ un año. null: la tecla no es del mes.
 */
export function diaConTecla(dia: string, tecla: string, mayus = false): string | null {
  const f = parseISO(dia)
  switch (tecla) {
    case 'ArrowLeft': return dayKey(addDays(f, -1))
    case 'ArrowRight': return dayKey(addDays(f, 1))
    case 'ArrowUp': return dayKey(addDays(f, -7))
    case 'ArrowDown': return dayKey(addDays(f, 7))
    case 'Home': return dayKey(startOfWeek(f, { weekStartsOn: 1 }))
    case 'End': return dayKey(addDays(startOfWeek(f, { weekStartsOn: 1 }), 6))
    case 'PageUp': return enOtroMes(dia, mayus ? -12 : -1)
    case 'PageDown': return enOtroMes(dia, mayus ? 12 : 1)
    default: return null
  }
}

/** El día que recibe el foco al cambiar de mes con las flechas del menú: el mismo número, sin salirse del mes. */
export function focoEnMes(dia: string, mes: Date): string {
  const n = Math.min(parseISO(dia).getDate(), endOfMonth(mes).getDate())
  return dayKey(new Date(mes.getFullYear(), mes.getMonth(), n))
}
