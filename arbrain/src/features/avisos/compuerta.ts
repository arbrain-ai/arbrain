// La compuerta del teléfono (14 dic 2026, auditoría del regulador, frente A). Decide si un aviso que la política ya
// mandó a «push» SUENA de verdad o se queda callado en la campana. Dos reglas, en este orden:
//
//   1. Repetido: un aviso con la misma huella (temaDe, la misma con la que la campana lo cierra como «repetido») que
//      ya sonó dentro de su ventana (24 h) no vuelve a sonar. Antes se cerraba como repetido DESPUÉS de mandarlo:
//      116 de 192 avisos en 14 días (la tormenta del vigía de servidores del 7 y 8 dic fue de 64 push).
//      Solo `empeora: true` del emisor lo deja sonar otra vez antes de la ventana.
//   2. Silencio nocturno de 21:30 a 05:30 (America/Mexico_City): nada suena; lo de la noche queda en la campana y
//      entra al reporte de las 05:30. Única excepción: la clase «interrumpir» (`interrumpir: true`), que el emisor solo
//      declara para miembros sin servicio más de 30 min confirmados, dinero real o seguridad real.
//
//   0. Para saber (filtro firmado del reporte 08, nivel «Saber»): que alguien agendó su uno a uno, una lección nueva o
//      la asistencia de una clase quedan en la campana y en el reporte, sin push. No piden nada.
//
// Pura y sin red: la ruta /api/notifications/send le pasa los avisos que ya sonaron; las pruebas, fakes.

import { temaDe, type AvisoFila } from './bandeja'

export const ZONA_SILENCIO = 'America/Mexico_City'
/** Minutos civiles del día: 21:30 y 05:30. */
export const SILENCIO_DESDE_MIN = 21 * 60 + 30
export const SILENCIO_HASTA_MIN = 5 * 60 + 30
export const VENTANA_REPETIDO_H = 24

export type MotivoCallado = 'saber' | 'repetido' | 'silencio'

/** Lo que es solo «para saber»: fuente y, si hace falta, el título. */
const SABER: readonly { source: string; titulo?: RegExp }[] = [
  { source: 'ht-uno-a-uno-agendado' },
  { source: 'ht-grupales', titulo: /^Nueva lección/i },
  { source: 'sfc:reporte-clase', titulo: /^Asistencia de la clase/i },
]
export const esSaber = (a: Pick<AvisoFila, 'source' | 'title'>) => SABER.some(s => s.source === a.source && (!s.titulo || s.titulo.test(a.title)))
export type Veredicto = { sonar: true } | { sonar: false; motivo: MotivoCallado }

/** Minuto del día (0 a 1439) en la zona del dueño. */
export function minutoCivil(ahora: Date, zona = ZONA_SILENCIO): number {
  const partes = new Intl.DateTimeFormat('en-US', { timeZone: zona, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ahora)
  const h = Number(partes.find(p => p.type === 'hour')?.value ?? 0), m = Number(partes.find(p => p.type === 'minute')?.value ?? 0)
  return (h % 24) * 60 + m
}

/** ¿Es hora de dormir del dueño (21:30 a 05:30)? */
export function enSilencio(ahora: Date, zona = ZONA_SILENCIO): boolean {
  const m = minutoCivil(ahora, zona)
  return m >= SILENCIO_DESDE_MIN || m < SILENCIO_HASTA_MIN
}

/** Lo mínimo de un aviso para calcular su huella. */
export type AvisoHuella = Pick<AvisoFila, 'source' | 'title' | 'body' | 'url'>
/** Un aviso que ya sonó (fila de `avisos` con pushed = true). */
export type AvisoPrevio = AvisoHuella & { created_at: string }

const comoFila = (a: AvisoHuella): AvisoFila => ({ id: '', created_at: '', kind: 'otro', read_at: null, ...a, body: a.body ?? null, url: a.url ?? null })
export const huellaAviso = (a: AvisoHuella): string => temaDe(comoFila(a))

/** Desde cuándo hay que traer los avisos que ya sonaron para decidir el repetido. */
export const desdeVentana = (ahora: Date, horas = VENTANA_REPETIDO_H) => new Date(ahora.getTime() - horas * 3_600_000).toISOString()

export function compuerta(o: {
  aviso: AvisoHuella
  previos: readonly AvisoPrevio[]
  ahora: Date
  interrumpir?: boolean
  empeora?: boolean
  ventanaH?: number
}): Veredicto {
  const ventana = (o.ventanaH ?? VENTANA_REPETIDO_H) * 3_600_000
  if (esSaber(o.aviso)) return { sonar: false, motivo: 'saber' }
  if (!o.empeora) {
    const huella = huellaAviso(o.aviso)
    const t = o.ahora.getTime()
    if (o.previos.some(p => t - Date.parse(p.created_at) < ventana && huellaAviso(p) === huella)) return { sonar: false, motivo: 'repetido' }
  }
  if (enSilencio(o.ahora) && !o.interrumpir) return { sonar: false, motivo: 'silencio' }
  return { sonar: true }
}
