'use client'
import { useVistaTelefono } from '@/features/cabina/panel/telefono-pestanas'
import { ChatSpeechBar } from './ChatSpeechBar'
import botonEnviar from './boton-enviar.module.css'

/**
 * El lector en el teléfono (21 dic 2026, Daniel: «como si pareciera un segundo header pero con la barra de audio»). Va en
 * el flujo del shell, a todo el ancho, debajo de la línea de navegación: los controles del chat o la fila de pestañas.
 * Una sola instancia para las dos vistas. No se arrastra ni lee `arbrain.lector.posicion`: arrastrada detrás de la isla
 * del iPhone, la pastilla quedaba donde iOS no entrega toques y volvía ahí en cada recarga.
 */
export function LectorFijo() {
  const { vista } = useVistaTelefono()
  return <ChatSpeechBar marco={{ tecla: botonEnviar.enviar, lugar: vista.tipo }} />
}
