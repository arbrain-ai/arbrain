'use client'
// El hilo puede pedir Agentes aunque el Taller ya esté abierto en otra vista o ventana.
import { mostrarPanel } from '@/features/cabina/panel/ventanas'
import { pedirSegmentoTaller } from '@/features/cabina/panel/taller-segmento'

export function abrirTallerDelPanel() {
  pedirSegmentoTaller('terminales')
  mostrarPanel('taller')
}
