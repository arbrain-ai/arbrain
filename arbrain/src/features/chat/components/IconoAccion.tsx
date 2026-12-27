'use client'
/**
 * Un ícono por tipo de acción en el rastro del turno (15 dic 2026, mapa de T3 Code; ver lib/rastro · TipoAccion).
 * comando = Terminal · leer = Eye · editar = SquarePen · web = Globe · buscar en código = Search · subagente = Bot ·
 * razonamiento = Brain · mezcla = Hammer · otro = Wrench · tareas = ListTodo · error = CircleAlert.
 * Se copió la forma, no el código. El estado (en curso, listo, falló) lo pinta el renglón con `data-estado`.
 */
import { Bot, Brain, CircleAlert, Eye, Globe, Hammer, ListTodo, Search, SquarePen, Terminal, Wrench, type LucideIcon } from 'lucide-react'
import type { TipoAccion } from '../lib/rastro'

export const ICONO_ACCION: Record<TipoAccion, LucideIcon> = {
  comando: Terminal,
  leer: Eye,
  editar: SquarePen,
  web: Globe,
  buscar: Search,
  agente: Bot,
  razonamiento: Brain,
  mezcla: Hammer,
  otro: Wrench,
  tareas: ListTodo,
  error: CircleAlert,
}

export function IconoAccion({ tipo, className }: { tipo: TipoAccion; className?: string }) {
  const Icono = ICONO_ACCION[tipo]
  return <Icono className={className} data-accion={tipo} strokeWidth={1.75} aria-hidden />
}
