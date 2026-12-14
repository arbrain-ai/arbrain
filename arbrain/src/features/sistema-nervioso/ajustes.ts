'use client'
/**
 * Los dos ajustes del cerebro vivo, recordados en este equipo (localStorage) y avisados a las demás vistas abiertas:
 *  · Modo en vivo: oculta Dinero y vela las cifras sensibles. Si el modo directo de la app está prendido, también.
 *  · El panel anterior de «Tu negocio» (El pulso): se conserva y se ve con este ajuste.
 *  · El cerebro vivo: desde el 30 nov Tu negocio abre El panel del cerebro; el cerebro vivo se ve con su ajuste.
 */
import { useSyncExternalStore } from 'react'

export const LLAVE_EN_VIVO = 'arbrain.cerebro.enVivo'
export const LLAVE_PANEL_ANTERIOR = 'arbrain.negocio.panelAnterior'
/** El cerebro vivo (30 nov 2026): desde El panel del cerebro queda como favorito, apagado por defecto (se ve con este ajuste). */
export const LLAVE_CEREBRO_VIVO = 'arbrain.negocio.cerebroVivo'
const EVENTO = 'arbrain:cerebro-ajustes'

const leer = (llave: string) => { try { return typeof window !== 'undefined' && window.localStorage.getItem(llave) === '1' } catch { return false } }

export function ponerAjuste(llave: string, valor: boolean) {
  try { window.localStorage.setItem(llave, valor ? '1' : '0') } catch { /* modo privado: solo esta sesión */ }
  window.dispatchEvent(new CustomEvent(EVENTO))
}

function suscribir(fn: () => void) {
  const alStorage = (e: StorageEvent) => { if (e.key === LLAVE_EN_VIVO || e.key === LLAVE_PANEL_ANTERIOR || e.key === LLAVE_CEREBRO_VIVO) fn() }
  window.addEventListener(EVENTO, fn)
  window.addEventListener('storage', alStorage)
  return () => { window.removeEventListener(EVENTO, fn); window.removeEventListener('storage', alStorage) }
}

export function useAjuste(llave: string): boolean {
  return useSyncExternalStore(suscribir, () => leer(llave), () => false)
}
