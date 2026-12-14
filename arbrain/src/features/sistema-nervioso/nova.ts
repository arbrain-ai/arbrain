/**
 * Arquitectura de Marketing en NOVA (nicho · oferta · vehículo · atención), leída de `mi-negocio/nova.json` con tolerancia.
 * La pinta el órgano de marketing del cerebro vivo; nada de su contenido vive en el código (es del dueño, no de la app).
 * Y la respuesta de /api/negocio/norte, que junta esto con «Mis términos».
 */
import type { Norte } from './modelo'
import type { Campos } from './campos'

export const RUTA_NOVA = '.claude/memory/project/mi-negocio/nova.json'
export const ESQUEMA_NOVA = 'arbrain.nova/v1'
export const URL_NORTE = '/api/negocio/norte'

export type EstadoNova = 'firmado' | 'dicho' | 'revision' | 'opera' | 'abierto' | 'lectura'
export interface ItemNova { estado: EstadoNova; rotulo: string; texto: string; cita: boolean }
export interface LetraNova { letra: string; nombre: string; pregunta: string; items: ItemNova[] }
export interface Nova { actualizado: string | null; letras: LetraNova[] }

const obj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
const txt = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim() : null)
const ESTADOS: readonly EstadoNova[] = ['firmado', 'dicho', 'revision', 'opera', 'abierto', 'lectura']

export function leerNova(x: unknown): { nova: Nova | null; errores: string[] } {
  if (!obj(x) || !Array.isArray(x.letras)) return { nova: null, errores: ['nova.json no trae «letras».'] }
  const errores: string[] = []
  if (x.esquema !== ESQUEMA_NOVA) errores.push(`«esquema» debería ser «${ESQUEMA_NOVA}».`)
  const letras: LetraNova[] = []
  for (const l of x.letras) {
    if (!obj(l) || !txt(l.letra) || !txt(l.nombre)) { errores.push('Una letra sin «letra» o «nombre».'); continue }
    const items = (Array.isArray(l.items) ? l.items : []).filter(obj).map(i => ({
      estado: (ESTADOS as readonly unknown[]).includes(i.estado) ? i.estado as EstadoNova : 'lectura',
      rotulo: txt(i.rotulo) ?? '', texto: txt(i.texto) ?? '', cita: i.cita === true,
    })).filter(i => i.texto)
    letras.push({ letra: txt(l.letra)!.slice(0, 2), nombre: txt(l.nombre)!, pregunta: txt(l.pregunta) ?? '', items })
  }
  return { nova: letras.length ? { actualizado: txt(x.actualizado), letras } : null, errores }
}

export type RespuestaNorte =
  | { activo: false }
  | {
    activo: true
    norte: Norte | null
    /** Cuándo se tocó el archivo de los términos por última vez (ISO), o null. */
    norteEn: string | null
    norteRuta: string | null
    nova: Nova | null
    novaEn: string | null
    /** Las neuronas: los campos del conocimiento y su estado (estudia, en Levy, podado). */
    campos: Campos | null
    camposEn: string | null
    errores: string[]
  }
