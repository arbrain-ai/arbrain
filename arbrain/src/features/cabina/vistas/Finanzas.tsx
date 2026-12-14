'use client'
/**
 * Finanzas en la Cabina: la MISMA pieza que la sección /finanzas (4 oct 2026). En el panel y en
 * «Ampliar» va completa (rangos, gráfica, cuentas, movimientos, cierres, cobros fijos); en la
 * tarjeta del hilo, su resumen. Un componente y un cálculo: el runway ya no se redondea distinto.
 *
 * Edición del alumno (26 nov 2026): la vista es la SUYA (features/finanzas-alumno): sus meses cerrados y sus estados de
 * cuenta, leídos de su cerebro. La de la instalación original (Polar, Finance OS) nunca se monta ahí.
 */
import { Finanzas, resumenFinanzas as resumenOriginal } from '@/features/finances/components/Finanzas'
import { urlFinanzas } from '@/features/finances/lib/finanzas'
import { FinanzasAlumno } from '@/features/finanzas-alumno/FinanzasAlumno'
import { resumenFinanzasAlumno, URL_MIS_FINANZAS, type RespuestaFinanzas } from '@/features/finanzas-alumno/modelo'
import { esEdicionCliente } from '@/lib/edicion'

const CLIENTE = esEdicionCliente()
export const URL_FINANZAS = CLIENTE ? URL_MIS_FINANZAS : urlFinanzas('30d')

export function resumenFinanzas(d: Parameters<typeof resumenOriginal>[0] | RespuestaFinanzas | undefined) {
  return CLIENTE ? resumenFinanzasAlumno(d as RespuestaFinanzas | undefined) : resumenOriginal(d as Parameters<typeof resumenOriginal>[0])
}

export function VistaFinanzas({ grande }: { grande?: boolean }) {
  if (CLIENTE) return <FinanzasAlumno grande={grande} />
  return <Finanzas donde={grande ? 'panel' : 'hilo'} />
}
