import { tr } from '@/shared/i18n'
import { tipoDeLlamada, type Tramo, type TipoAccion } from './rastro'

/** Proyección del registro para la vista. Nunca llevar argumentos, salidas, pensamiento o resúmenes libres al DOM. */
export interface PasoPublico {
  id: string
  accion: string
  tipo: TipoAccion
  estado: 'corriendo' | 'listo' | 'error' | 'incierto'
  situacion: string
  duracion?: string
}

export type FilaPublica = { texto: string } | { paso: PasoPublico; numero: number }

/** El orden viene de la cronología. Solo las llamadas públicas suman pasos. */
export function actividadPublica(tramos: Tramo[], vivo: boolean) {
  const pasos: PasoPublico[] = []
  const filas: FilaPublica[] = []
  const vistos = new Set<string>()
  for (const tramo of tramos) {
    if (tramo.tipo === 'texto') filas.push({ texto: tramo.texto })
    if (tramo.tipo !== 'herramientas') continue
    for (const grupo of tramo.grupos) for (const llamada of grupo.llamadas) {
      const { tool, output } = llamada
      if (vistos.has(tool.toolId)) continue
      vistos.add(tool.toolId)
      const estado = !vivo && llamada.estado === 'corriendo' ? 'incierto' : llamada.estado
      const situacion = estado === 'listo' ? tr('Listo') : estado === 'corriendo' ? tr('En curso')
        : estado === 'incierto' ? tr('Sin confirmar')
        : output?.kind === 'denied' ? tr('denegada') : output?.kind === 'interrupted' ? tr('interrumpida')
        : output?.kind === 'cancelled' ? tr('cancelada') : tr('Falló')
      const ms = output?.durationMs
      const duracion = ms == null || !Number.isFinite(ms) || ms < 0 ? undefined
        : ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(1) + ' s'
      const paso: PasoPublico = { id: tool.toolId, accion: llamada.accion, tipo: tipoDeLlamada(llamada), estado, situacion, duracion }
      pasos.push(paso)
      filas.push({ paso, numero: pasos.length })
    }
  }
  return { pasos, filas }
}

export function registroPublico(tramos: Tramo[], vivo: boolean): PasoPublico[] {
  return actividadPublica(tramos, vivo).pasos
}

/** La fija sustituye a la línea del turno solo tras medir que salió de la vista. */
export function mostrarLineaFija({ vivo, lineaVivaALaVista, siempre = false }: { vivo: boolean; lineaVivaALaVista: boolean | null; siempre?: boolean }): boolean {
  return vivo && (siempre || lineaVivaALaVista === false)
}
