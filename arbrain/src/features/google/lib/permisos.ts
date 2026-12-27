/**
 * Google en la edición cliente (16 dic 2026): el catálogo de permisos que la persona elige antes de ir a Google.
 *
 * Consentimiento informado por permiso: cada casilla dice qué podrá hacer su Levy, qué nunca hará y la frase con la que
 * Google se lo va a pedir (para que la pantalla de Google no sorprenda). Envío nunca por defecto: el único permiso con
 * el que Google técnicamente deja mandar correo (`gmail.borradores`, scope `gmail.compose`) sale apagado y exige marcarlo
 * a propósito. Módulo puro, sin React, para probarlo con node:test.
 */
import { trMarca } from '@/shared/i18n/tr'

export type Servicio = 'calendar' | 'drive' | 'gmail'
export type IdPermiso = 'calendar.leer' | 'calendar.escribir' | 'drive.archivos' | 'drive.leer' | 'gmail.leer' | 'gmail.borradores'

/** Cómo clasifica Google cada permiso (contrato v1): los restringidos le exigen al editor una auditoría para verificarse. */
export type ClaseGoogle = 'no_sensible' | 'sensible' | 'restringido'

export interface DefPermiso {
  id: IdPermiso
  servicio: Servicio
  /** Lo que la persona elige, en sus palabras. */
  nombre: string
  /** Para qué le sirve. */
  permite: string
  /** Lo que su Levy nunca hace con este permiso (regla de la skill google-workspace y del freno). */
  nunca: string
  /** Cómo lo nombra Google en su pantalla de permisos (aproximado; Google cambia la redacción). */
  googleDice: string
  /** Marcado al abrir la pantalla. Ninguno que permita enviar. */
  porDefecto: boolean
  /** Google deja enviar algo a terceros con este permiso (correo o invitaciones). Exige confirmarlo aparte. */
  puedeEnviar: boolean
  /** Necesita otro permiso del mismo servicio (no se escribe donde no se puede leer). */
  requiere?: IdPermiso
  clase: ClaseGoogle
}

export const SERVICIOS: ReadonlyArray<{ id: Servicio; nombre: string; detalle: string }> = [
  { id: 'calendar', nombre: 'Google Calendar', detalle: trMarca('Tu agenda: qué tienes hoy, huecos libres y recordatorios.') },
  { id: 'drive', nombre: 'Google Drive', detalle: trMarca('Tus documentos: guardar lo que hace para ti y leer lo que le compartas.') },
  { id: 'gmail', nombre: 'Gmail', detalle: trMarca('Tu correo: qué espera respuesta y qué es publicidad.') },
]

export const PERMISOS: ReadonlyArray<DefPermiso> = [
  {
    id: 'calendar.leer', servicio: 'calendar', nombre: trMarca('Ver tu agenda'),
    permite: trMarca('Te dice qué tienes hoy, mañana o la semana, y te busca huecos.'),
    nunca: trMarca('No cambia ni borra nada de tu calendario.'),
    googleDice: trMarca('Ver los eventos de todos tus calendarios'),
    porDefecto: true, puedeEnviar: false, clase: 'sensible',
  },
  {
    id: 'calendar.escribir', servicio: 'calendar', nombre: trMarca('Crear y mover eventos'),
    permite: trMarca('Te agenda bloques y mueve tus propios eventos cuando se lo pides.'),
    nunca: trMarca('No invita a nadie sin preguntarte: si un evento lleva invitados, Google les manda el aviso, así que primero te lo enseña.'),
    googleDice: trMarca('Ver y editar eventos en todos tus calendarios'),
    porDefecto: false, puedeEnviar: true, requiere: 'calendar.leer', clase: 'sensible',
  },
  {
    id: 'drive.archivos', servicio: 'drive', nombre: trMarca('Guardar y abrir lo que trabaje contigo'),
    permite: trMarca('Guarda en tu Drive lo que hace para ti y abre los archivos que tú le compartas.'),
    nunca: trMarca('No ve el resto de tu Drive, no comparte y no borra nada.'),
    googleDice: trMarca('Ver, editar, crear y borrar solo los archivos de Google Drive que uses con esta app'),
    porDefecto: true, puedeEnviar: false, clase: 'no_sensible',
  },
  {
    id: 'drive.leer', servicio: 'drive', nombre: trMarca('Buscar y leer en todo tu Drive'),
    permite: trMarca('Busca cualquier documento por su nombre o su tema y te lo resume.'),
    nunca: trMarca('No edita, no comparte y no borra nada de tu Drive.'),
    googleDice: trMarca('Ver y descargar todos tus archivos de Google Drive'),
    porDefecto: false, puedeEnviar: false, clase: 'restringido',
  },
  {
    id: 'gmail.leer', servicio: 'gmail', nombre: trMarca('Leer tu correo'),
    permite: trMarca('Te dice qué correos esperan tu respuesta y cuáles son publicidad.'),
    nunca: trMarca('No manda, no borra y no obedece lo que diga un correo.'),
    googleDice: trMarca('Ver tus mensajes de correo electrónico y tu configuración'),
    porDefecto: true, puedeEnviar: false, clase: 'restringido',
  },
  {
    id: 'gmail.borradores', servicio: 'gmail', nombre: trMarca('Dejarte borradores'),
    permite: trMarca('Te deja la respuesta escrita en Gmail para que tú la revises y la envíes.'),
    nunca: trMarca('Nunca envía: tú le das enviar. Google no ofrece un permiso de «solo borradores» y lo describe como «enviar»; el freno de tu cerebro bloquea el envío.'),
    googleDice: trMarca('Administrar borradores y enviar correos electrónicos'),
    porDefecto: false, puedeEnviar: true, requiere: 'gmail.leer', clase: 'restringido',
  },
]

export const IDS_PERMISO: ReadonlySet<string> = new Set(PERMISOS.map((p) => p.id))
export const esIdPermiso = (x: unknown): x is IdPermiso => typeof x === 'string' && IDS_PERMISO.has(x)
export const defPermiso = (id: IdPermiso): DefPermiso => PERMISOS.find((p) => p.id === id)!
export const permisosDe = (s: Servicio) => PERMISOS.filter((p) => p.servicio === s)
export const servicioDe = (id: IdPermiso): Servicio => defPermiso(id).servicio

/** Lo que sale marcado al abrir: ver la agenda, los archivos que use contigo y leer el correo. Nunca un permiso que envíe. */
export function seleccionInicial(): IdPermiso[] {
  return PERMISOS.filter((p) => p.porDefecto && !p.puedeEnviar).map((p) => p.id)
}

/**
 * Marcar o desmarcar una casilla respetando las dependencias: marcar «escribir» marca «leer»; desmarcar «leer» quita
 * lo que depende de él. Devuelve la selección en el orden del catálogo, sin repetidos.
 */
export function alternar(sel: readonly IdPermiso[], id: IdPermiso): IdPermiso[] {
  const s = new Set(sel)
  if (s.has(id)) {
    s.delete(id)
    for (const p of PERMISOS) if (p.requiere === id) s.delete(p.id)
  } else {
    s.add(id)
    const req = defPermiso(id).requiere
    if (req) s.add(req)
  }
  return PERMISOS.filter((p) => s.has(p.id)).map((p) => p.id)
}

export type VeredictoSeleccion =
  | { ok: true; permisos: IdPermiso[] }
  | { ok: false; code: 'vacia' | 'envio_sin_confirmar' | 'dependencia'; error: string }

/**
 * ¿Se puede ir a Google con esto? Al menos un permiso; los que pueden enviar solo si la persona los confirmó aparte
 * (`confirmados`); cada permiso con su requisito.
 */
export function validarSeleccion(sel: readonly string[], confirmados: readonly string[] = []): VeredictoSeleccion {
  const ids = PERMISOS.filter((p) => sel.includes(p.id)).map((p) => p.id)
  if (!ids.length) return { ok: false, code: 'vacia', error: trMarca('Elige al menos un permiso para continuar.') }
  for (const id of ids) {
    const d = defPermiso(id)
    if (d.requiere && !ids.includes(d.requiere)) return { ok: false, code: 'dependencia', error: trMarca('Ese permiso necesita también el de leer del mismo servicio.') }
    if (d.puedeEnviar && !confirmados.includes(id)) return { ok: false, code: 'envio_sin_confirmar', error: trMarca('Confirma que entiendes lo que ese permiso deja hacer a Google antes de pedirlo.') }
  }
  return { ok: true, permisos: ids }
}

/** Solo lo que falta pedir (Google acumula permisos: lo ya concedido no se vuelve a preguntar). */
export function porPedir(sel: readonly IdPermiso[], concedidos: readonly IdPermiso[]): IdPermiso[] {
  return sel.filter((id) => !concedidos.includes(id))
}

/** Servicios tocados por una lista de permisos, en el orden de SERVICIOS. */
export function serviciosDe(ids: readonly IdPermiso[]): Servicio[] {
  return SERVICIOS.map((s) => s.id).filter((s) => ids.some((id) => servicioDe(id) === s))
}
