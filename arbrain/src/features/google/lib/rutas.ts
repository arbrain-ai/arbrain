/**
 * Qué deja pasar `/api/google/[accion]` hacia el daemon (contrato v1 › «Reglas para la UI»). Lista cerrada: cada acción con
 * su método, si exige el secreto de la app (`confirmar`, solo conectar y credencial) y el cuerpo ya limpio. La web nunca
 * reenvía `{ ruta }` en credencial: el daemon no lee archivos que pida una página; el contenido llega del selector de
 * archivos de la persona. Módulo puro.
 */
import { esIdPermiso } from './permisos'

export type AccionGoogle = 'estado' | 'conectar' | 'cancelar' | 'probar' | 'credencial' | 'desconectar'

export const ACCIONES_GOOGLE: Readonly<Record<AccionGoogle, { metodo: 'GET' | 'POST'; confirmar: boolean; plazoMs: number }>> = {
  estado: { metodo: 'GET', confirmar: false, plazoMs: 8_000 },
  conectar: { metodo: 'POST', confirmar: true, plazoMs: 15_000 },
  cancelar: { metodo: 'POST', confirmar: false, plazoMs: 8_000 },
  probar: { metodo: 'POST', confirmar: false, plazoMs: 30_000 },
  credencial: { metodo: 'POST', confirmar: true, plazoMs: 15_000 },
  desconectar: { metodo: 'POST', confirmar: false, plazoMs: 20_000 },
}

export const esAccionGoogle = (x: unknown): x is AccionGoogle => typeof x === 'string' && Object.hasOwn(ACCIONES_GOOGLE, x)

const MAX_LLAVE = 64 * 1024
const SERVICIOS = new Set(['calendar', 'drive', 'gmail'])

export function cuerpoGoogle(accion: AccionGoogle, x: unknown): { ok: true; cuerpo: Record<string, unknown> } | { ok: false; code: string } {
  const o = (x && typeof x === 'object' && !Array.isArray(x) ? x : {}) as Record<string, unknown>
  switch (accion) {
    case 'estado':
    case 'cancelar':
      return { ok: true, cuerpo: {} }
    case 'conectar': {
      if (!Array.isArray(o.permisos) || !o.permisos.length || !o.permisos.every(esIdPermiso)) return { ok: false, code: 'permiso_invalido' }
      return { ok: true, cuerpo: { permisos: [...new Set(o.permisos)] } }
    }
    case 'probar':
      return typeof o.servicio === 'string' && SERVICIOS.has(o.servicio) ? { ok: true, cuerpo: { servicio: o.servicio } } : { ok: false, code: 'no_conectado' }
    case 'credencial': {
      if (o.quitar === true) return { ok: true, cuerpo: { quitar: true } }
      const json = typeof o.json === 'string' ? o.json : null
      if (!json || json.length > MAX_LLAVE) return { ok: false, code: 'credencial_invalida' }
      return { ok: true, cuerpo: { json } }
    }
    case 'desconectar': {
      if (o.permisos === undefined) return { ok: true, cuerpo: {} }
      const permisos = Array.isArray(o.permisos) ? [...new Set(o.permisos.filter(esIdPermiso))] : []
      return permisos.length ? { ok: true, cuerpo: { permisos } } : { ok: false, code: 'permiso_invalido' }
    }
  }
}
