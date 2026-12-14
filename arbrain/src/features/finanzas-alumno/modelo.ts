/**
 * Finanzas del alumno (26 nov 2026). Daniel, para Rumbo: «quiero que sepa que hay una seccion de finanzas en el cerebro
 * artificial, y que lo unico que debe hacer es subir sus estado de cuenta cada mes, simple… una rutina de levy puede
 * recordaselo».
 *
 * Un espejo por mes: lo que entró, lo que salió y el espacio (entró − salió), leído de los cierres que el alumno hace con
 * su Levy en `.claude/memory/project/mi-rumbo/finanzas/AAAA-MM.md` (el formato del canon de Rumbo y de la habilidad
 * finance-os, references/metodo.md › «El cierre del mes»). Sin impuestos ni «te queda» (feedback de Daniel del 6 nov:
 * Finanzas es un espejo). La app no calcula ni redacta nada: muestra lo que dice cada archivo, y lo que no dice, «sin dato».
 *
 * Módulo puro (sin node:*): lo usan la ruta, la sección y las pruebas.
 */
import { localeIntl, tr } from '@/shared/i18n'

export * from '../../../server/src/cliente/finanzas-cierres'
import { type MesFinanzas, type EstadoSubido, type RutinaFinanzas } from '../../../server/src/cliente/finanzas-cierres'

export const URL_MIS_FINANZAS = '/api/mis-finanzas'
export const URL_SUBIR_ESTADO = '/api/mis-finanzas/estados'
export interface RespuestaFinanzas {
  activo: true
  carpeta: string
  meses: MesFinanzas[]
  estados: EstadoSubido[]
  rutina: RutinaFinanzas | null
}

/** `$32,500` (o `$32,500 MXN`); null → «sin dato». */
export function formatoMonto(n: number | null, moneda: string | null = null): string {
  if (n === null) return tr('sin dato')
  const abs = Math.abs(n).toLocaleString(localeIntl(), { maximumFractionDigits: Number.isInteger(n) ? 0 : 2, minimumFractionDigits: Number.isInteger(n) ? 0 : 2 })
  return `${n < 0 ? '−' : ''}$${abs}${moneda ? ` ${moneda}` : ''}`
}

/** «octubre de 2026» para `2026-10` (en el idioma de la interfaz). */
export function nombreMes(mes: string): string {
  const [a, m] = mes.split('-').map(Number)
  if (!a || !m) return mes
  return new Date(Date.UTC(a, m - 1, 15)).toLocaleDateString(localeIntl(), { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

/** La línea del hilo y del resumen: el último mes cerrado, sin juicio. Puro. */
export function resumenFinanzasAlumno(d: RespuestaFinanzas | undefined): string | null {
  if (!d) return null
  const m = d.meses[0]
  if (!m) return d.estados.length ? tr('Tienes {n} estados subidos y ningún mes cerrado todavía.', { n: d.estados.length }) : tr('Todavía no hay meses cerrados.')
  return tr('{mes}: entró {entro}, salió {salio}, espacio {espacio}.', { mes: nombreMes(m.mes), entro: formatoMonto(m.entro, m.moneda), salio: formatoMonto(m.salio, m.moneda), espacio: formatoMonto(m.espacio, m.moneda) })
}
