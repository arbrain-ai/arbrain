/**
 * Catálogo de permisos de Google de la edición cliente (16 dic 2026; contrato `google-contrato.md` v1).
 *
 * Cada permiso que pinta la UI se traduce a los alcances MÍNIMOS de Google que lo cumplen. La clase (no sensible,
 * sensible, restringido) es la de las tablas oficiales de Google (Gmail, Calendar y Drive API › «Choose scopes»,
 * leídas el 16 dic 2026) y decide qué aviso ve la persona antes de abrir el navegador. Pura.
 */

export type Servicio = 'gmail' | 'calendar' | 'drive'
export type ClaseGoogle = 'no_sensible' | 'sensible' | 'restringido'
export type IdPermiso = 'gmail.leer' | 'gmail.borradores' | 'calendar.leer' | 'calendar.escribir' | 'drive.archivos' | 'drive.leer'

export interface Permiso {
  id: IdPermiso
  servicio: Servicio
  alcances: readonly string[]
  clase: ClaseGoogle
  porDefecto: boolean
}

const G = 'https://www.googleapis.com/auth/'

export const PERMISOS: readonly Permiso[] = [
  { id: 'gmail.leer', servicio: 'gmail', alcances: [`${G}gmail.readonly`], clase: 'restringido', porDefecto: true },
  // gmail.compose permite crear borradores y, según Google, también enviar: nunca por defecto.
  { id: 'gmail.borradores', servicio: 'gmail', alcances: [`${G}gmail.compose`], clase: 'restringido', porDefecto: false },
  { id: 'calendar.leer', servicio: 'calendar', alcances: [`${G}calendar.events.readonly`, `${G}calendar.calendarlist.readonly`], clase: 'sensible', porDefecto: true },
  { id: 'calendar.escribir', servicio: 'calendar', alcances: [`${G}calendar.events`], clase: 'sensible', porDefecto: false },
  // drive.file: solo lo que Arbrain crea o la persona abre con él. No sensible: sin verificación de alcances.
  { id: 'drive.archivos', servicio: 'drive', alcances: [`${G}drive.file`], clase: 'no_sensible', porDefecto: true },
  { id: 'drive.leer', servicio: 'drive', alcances: [`${G}drive.readonly`], clase: 'restringido', porDefecto: false },
]

/** Para saber qué cuenta aceptó (no sensibles). */
export const ALCANCES_IDENTIDAD = ['openid', 'email'] as const

export const SERVICIOS: readonly Servicio[] = ['gmail', 'calendar', 'drive']

const POR_ID = new Map(PERMISOS.map(p => [p.id, p]))
export const permiso = (id: string): Permiso | undefined => POR_ID.get(id as IdPermiso)
export const esIdPermiso = (id: unknown): id is IdPermiso => typeof id === 'string' && POR_ID.has(id as IdPermiso)

/** Alcances de Google para un pedido (sin repetir, con los de identidad). */
export function alcancesDe(ids: readonly IdPermiso[]): string[] {
  const s = new Set<string>(ALCANCES_IDENTIDAD)
  for (const id of ids) for (const a of POR_ID.get(id)!.alcances) s.add(a)
  return [...s]
}

/** Permisos que un conjunto de alcances concedidos cumple por completo. */
export function permisosCumplidos(concedidos: Iterable<string>, entre: readonly IdPermiso[] = PERMISOS.map(p => p.id)): IdPermiso[] {
  const c = new Set(concedidos)
  return entre.filter(id => POR_ID.get(id)!.alcances.every(a => c.has(a)))
}

/** ¿Algún alcance de este servicio? (para escoger con qué concesión leer). */
export const alcancesDelServicio = (s: Servicio): string[] => PERMISOS.filter(p => p.servicio === s).flatMap(p => p.alcances)
