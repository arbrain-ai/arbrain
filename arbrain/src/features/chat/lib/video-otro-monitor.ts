/** Abrir video del chat en un monitor distinto, sin cambiar «Dónde abre Levy». */
import { mismaRuta } from '@/features/cabina/panel/bus-puro'
import type { MostrarInput } from '@/features/cabina/model'
import type { Medida } from '@/features/cabina/panel/destino-levy'
import { elegirVentana } from '@/features/cabina/panel/destino-levy'
import type { Donde } from '@/features/cabina/panel/menu-orden'
import { esVentana } from '@/features/cabina/panel/pestanas-fuera'
import { monitorDestino, type MonitorL } from '@/features/editor/ventana'

const VIDEO = /\.(mp4|mov|m4v|webm)$/i

/** ¿Se ofrece el botón? Escritorio, no teléfono, archivo visible y video. */
export const ofreceOtroMonitor = (o: { escritorio: boolean; telefono: boolean; ver: boolean; nombre: string }) =>
  o.escritorio && !o.telefono && o.ver && VIDEO.test(o.nombre)

export const inputVideo = (ruta: string, nombre: string, tiempo?: number): MostrarInput =>
  ({ vista: 'documento', ruta, titulo: nombre, ...(tiempo && Number.isFinite(tiempo) && tiempo > 0 ? { tiempo } : {}) })

export type PlanVideo =
  | { tipo: 'traer'; id: string }
  | { tipo: 'ventana'; ventana: string }
  /** `punto`: dónde nace (con el cursor sobre su cabecera; Rust la encaja entera en ese monitor). */
  | { tipo: 'nueva'; punto: { x: number; y: number }; tamano: { ancho: number; alto: number } }
  | { tipo: 'aqui'; motivo: 'un-monitor' | 'sin-monitores' }

export interface Entrada {
  ruta: string
  pestanas: readonly { id: string; input: MostrarInput }[]
  /** La ventana donde está el chat (en la app: la principal). */
  propia: string
  donde: Donde
  medidas: Medida[]
  /** null = no se pudieron leer los monitores. */
  monitores: MonitorL[] | null
  centro: { x: number; y: number } | null
}

export function planVideo(e: Entrada): PlanVideo {
  const ya = e.pestanas.find(f => f.input.vista === 'documento' && mismaRuta(f.input.ruta, e.ruta))
  if (ya) return { tipo: 'traer', id: ya.id }
  if (!e.monitores?.length || !e.centro) return { tipo: 'aqui', motivo: 'sin-monitores' }
  const contiene = (m: MonitorL, p: { x: number; y: number }) =>
    p.x >= m.x && p.x < m.x + m.ancho && p.y >= m.y && p.y < m.y + m.alto
  const centro = e.centro
  if (!e.monitores.some(m => contiene(m, centro))) return { tipo: 'aqui', motivo: 'sin-monitores' }
  const otras = e.monitores.filter(m => !contiene(m, centro))
  if (!otras.length) return { tipo: 'aqui', motivo: 'un-monitor' }
  // Una ventana flotante encima del chat no cuenta. El centro también distingue pantallas apiladas.
  const candidatas = e.medidas.filter(v => v.ventana !== e.propia && esVentana(v.ventana) &&
    Number.isFinite(v.izquierda) && otras.some(m => contiene(m, v.centro ?? { x: v.izquierda, y: centro.y })))
  if (candidatas.length) {
    const elegida = elegirVentana(e.donde, candidatas)
    return { tipo: 'ventana', ventana: esVentana(elegida) ? elegida : candidatas[0].ventana }
  }
  const m = monitorDestino(otras, centro)!
  return { tipo: 'nueva', punto: { x: m.x + 100, y: m.y + 60 }, tamano: { ancho: m.ancho, alto: m.alto } }
}
