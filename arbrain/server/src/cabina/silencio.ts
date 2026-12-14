/**
 * Silencio nocturno del lado del servidor (14 dic 2026, auditoría del regulador, frente A). Espejo de
 * arbrain/src/features/avisos/compuerta.ts, que es quien de verdad calla el push: aquí solo sirve para que un emisor
 * sepa si conviene declarar la clase «interrumpir» (miembros sin servicio más de 30 min, dinero o seguridad real).
 */
import { ZONA_ORIGINAL } from '../zona.js'

export const SILENCIO_DESDE_MIN = 21 * 60 + 30
export const SILENCIO_HASTA_MIN = 5 * 60 + 30

export function minutoCivil(t: number | Date, zona = ZONA_ORIGINAL): number {
  const partes = new Intl.DateTimeFormat('en-US', { timeZone: zona, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t instanceof Date ? t : new Date(t))
  return (Number(partes.find(p => p.type === 'hour')?.value ?? 0) % 24) * 60 + Number(partes.find(p => p.type === 'minute')?.value ?? 0)
}

/** ¿Es hora de dormir del dueño (21:30 a 05:30, hora de Morelia)? */
export function enSilencio(t: number | Date = Date.now(), zona = ZONA_ORIGINAL): boolean {
  const m = minutoCivil(t, zona)
  return m >= SILENCIO_DESDE_MIN || m < SILENCIO_HASTA_MIN
}
