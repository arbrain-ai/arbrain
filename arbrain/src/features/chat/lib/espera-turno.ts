import { tr, trMarca } from '@/shared/i18n'
import type { ChatMessage } from '../hooks/useChat'
import { esEspera, type MotivoEspera, type TurnoActivo } from './turnos-activos'

// Un turno aceptado que todavía no trabaja (22 dic 2026). Caso real: un grep pasó a segundo plano al agotar sus 120 s, el
// Stop cerró el turno pero no el grep, y los mensajes siguientes esperaban detrás mientras la barra decía «trabajando».
// La barra y el hilo dicen lo mismo con estas frases.
export const TITULO_ESPERA: Record<MotivoEspera, string> = {
  esperando_tareas: trMarca('En espera · Una tarea anterior sigue abierta. Levy aún no empieza tu mensaje'),
  en_fila_turno: trMarca('En fila · sale cuando termine el turno anterior de esta conversación'),
}
export const tituloEspera = (motivo: MotivoEspera) => tr(TITULO_ESPERA[motivo])

/**
 * Motivo por el que este turno espera, o null si ya trabaja. Manda el `status` del vivo; si aún no llega (al recargar, el
 * snapshot no lo trae y el aviso se repite cada minuto) cuenta lo que dice el journal. Con texto, razonamiento o
 * herramientas el turno ya arrancó, diga lo que diga un dato atrasado.
 */
export function motivoEspera(
  msg: Pick<ChatMessage, 'streaming' | 'status' | 'content' | 'thinking' | 'toolCalls'>,
  journal?: TurnoActivo,
): MotivoEspera | null {
  if (!msg.streaming || msg.content || msg.thinking || msg.toolCalls?.length) return null
  const estado = msg.status || journal
  return esEspera(estado) ? estado : null
}
