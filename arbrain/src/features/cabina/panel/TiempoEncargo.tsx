import { localeIntl, tr } from '@/shared/i18n'
import { relojEncargo, type FilaTablero } from '../tablero-modelo'

/** Filas para el detalle del Taller y la ficha del agente. */
export function TiempoEncargo({ f, ahora, conTotal = true }: { f: FilaTablero; ahora: number; conTotal?: boolean }) {
  const { activo, inicio, turno, hasta, total, actual } = relojEncargo(f, ahora)
  const hora = (t: number) => new Date(t).toLocaleString(localeIntl(), {
    ...(new Date(t).toDateString() !== new Date(ahora).toDateString() && { year: 'numeric', month: '2-digit', day: '2-digit' }),
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  })
  return <>
    <div><dt>{tr('Empezó')}</dt><dd>{inicio == null ? '—' : hora(inicio)}</dd></div>
    <div><dt>{activo ? tr('Este turno') : tr('Último turno')}</dt>
      <dd>{actual ?? '—'}{turno != null && ` · ${tr('desde las {hora}', { hora: hora(turno) })}`}</dd></div>
    {!activo && hasta != null && <div><dt>{tr('Última señal')}</dt><dd>{hora(hasta)}</dd></div>}
    {conTotal && <div><dt>{tr('Total')}</dt><dd data-ficha-tiempo>{total ?? '—'}{total && <> · {activo
      ? tr('Tiempo transcurrido, incluidas las pausas.')
      : tr('Hasta la última señal, incluidas las pausas.')}</>}</dd></div>}
  </>
}
