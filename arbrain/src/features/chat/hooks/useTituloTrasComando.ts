import { useEffect } from 'react'
import type { ChatSession } from './useChatHistory'
import { titularTrasComando } from '../lib/acciones-conversacion'
import { tituloEnVivo } from '../lib/titulo-comando'

/** Deja pasar el cambio de conversación y la creación en la nube antes de escribir. */
const DEMORA_MS = 600

interface Vista {
  sesion: ChatSession | null
  /** El título vigente en la lista (la conversación abierta puede traer uno viejo tras renombrarla). */
  titulo: string | undefined
  mensajes: readonly { role: string; content: string; timestamp: Date }[]
  /** El hilo está cargado desde su primer mensaje: sin eso no se sabe cuál fue el primero. */
  completo: boolean
}

/**
 * La conversación que nació con /model o /effort toma el nombre del primer mensaje real (22 dic 2026). Mira el hilo a la
 * vista y no cada vía de envío: así vale igual para el texto, la nota de voz, la fila y lo que salió desde otro aparato.
 */
export function useTituloTrasComando({ sesion, titulo, mensajes, completo }: Vista) {
  const id = sesion && !sesion.isSDKOnly && !sesion.id.startsWith('sdk:') ? sesion.id : null
  const nuevo = id && titulo && completo ? tituloEnVivo(titulo, mensajes, Date.now()) : null
  // Si la red falló, el siguiente mensaje lo vuelve a intentar.
  const enviados = nuevo ? mensajes.filter((m) => m.role === 'user').length : 0
  useEffect(() => {
    if (!id || !titulo || !nuevo) return
    const t = setTimeout(() => { void titularTrasComando(id, titulo, nuevo) }, DEMORA_MS)
    return () => clearTimeout(t)
  }, [id, titulo, nuevo, enviados])
}
