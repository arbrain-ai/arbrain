'use client'
import type { CalendarMode } from '@/features/planning/types'
import { useOrdenCalendario } from '@/features/planning/orden-panel'
import { useLayoutStore } from '@/shared/stores/layout-store'
import { hoyCivil, type Alcance } from '../model'
import { useEffect } from 'react'
import { usePanelFijadas, ventanaPropia } from './fijadas'
import { pestanaActiva, PRINCIPAL, tiraDe, todasLasClaves } from './pestanas-fuera'
import { mostrarPanel } from './ventanas'

/** La pestaña recuerda día, semana o mes; 4 días cuenta como semana (igual que `ALCANCE_DE` en Secciones). */
const ALCANCE: Record<CalendarMode, Alcance> = { day: 'dia', fourDays: 'semana', week: 'semana', agenda: 'semana', month: 'mes', year: 'mes', crons: 'semana', habits: 'dia' }

/** Ctrl+D/X/W/M: la pestaña Calendario (la abre si no está, y el panel si está cerrado), a la vista y en hoy con esa escala. */
export function calendarioEn(modo: CalendarMode) {
  // Como abrirSeccion (Secciones.tsx): id `mano-` (vista del «+», no se guarda) y una sola pestaña por vista. Solo en el panel principal.
  const id = usePanelFijadas.getState().fijar(`mano-calendario-${Date.now().toString(36)}`, { vista: 'calendario', alcance: ALCANCE[modo] })
  mostrarPanel(id)
  useOrdenCalendario.getState().pedir(hoyCivil(), modo)
}

/** Ctrl+Q: cierra la pestaña que se ve en el panel (o en esta ventana aparte). Con el panel cerrado no cierra nada que no se vea. */
export function cerrarPestanaActiva(): boolean {
  const lay = useLayoutStore.getState(), propia = ventanaPropia()
  if (propia === PRINCIPAL && !lay.panelDerechoOpen && !lay.enfoquePanel) return false
  const st = usePanelFijadas.getState()
  const tira = tiraDe(todasLasClaves(st.orden, st.taller), st.enVentana, propia)
  const activa = pestanaActiva(st.activa, tira)
  if (!activa) return false
  st.cerrar(activa)
  // A pantalla completa, cerrar la última deja la pantalla vacía: se vuelve al chat.
  if (tira.length === 1 && lay.enfoquePanel) lay.setEnfoquePanel(false)
  return true
}

/** Vuelve a abrir la última pestaña que cerraste en esta ventana y la deja a la vista. */
export function reabrirUltima(): boolean {
  const id = usePanelFijadas.getState().reabrirCerrada()
  if (id) mostrarPanel(id)
  return !!id
}

/**
 * Las teclas de lo que antes eran botones de la barra (22 dic 2026): Ctrl+T abre el menú de secciones y Ctrl+⇧+T reabre la
 * última cerrada. Cerrar ya era Ctrl+Q (atajos-ctrl.ts). Es Ctrl y no ⌘ porque ⌘T es del navegador. Dentro de una terminal
 * son de la shell.
 */
export function useTeclasBarra(abrirMenu: () => void) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.code !== 'KeyT' || !e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return
      if ((e.target as Element | null)?.closest?.('.xterm')) return
      if (!e.shiftKey) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) abrirMenu(); return }
      if (!usePanelFijadas.getState().cerradas.length) return
      e.preventDefault(); e.stopImmediatePropagation()
      if (!e.repeat) reabrirUltima()
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [abrirMenu])
}
