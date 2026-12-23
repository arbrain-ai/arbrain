import { tr } from '@/shared/i18n'
import { limitesDeRespuesta } from '../chat/lib/limites-plan'
import type { RespuestaProveedores } from '../chat/lib/proveedores'
import { CUENTAS_USO, motorDeCuenta, type CuentaUso, type IdentidadUso, type LecturaUso } from './vista-uso'

/** /limits puede devolver un error del proceso local en reason aun con HTTP 200.
 * Nunca llevar ese texto, correos, comandos ni respuestas de otra cuenta a la vista. */
export async function leerCuenta(id: CuentaUso, signal: AbortSignal): Promise<LecturaUso> {
  try {
    const r = await fetch(`/api/chat/limits?${new URLSearchParams({ account: id })}`, { signal, cache: 'no-store' })
    if (r.status === 401 || r.status === 403) return { oculto: true }
    if (!r.ok) return { error: tr('No se pudieron consultar los límites.') }
    const limits = limitesDeRespuesta(await r.json())
    const motor = motorDeCuenta(id)
    if (limits.account !== id || limits.engine !== motor ||
        limits.source !== (motor === 'codex' ? 'codex-rate-limits' : 'claude-usage')) {
      return { error: tr('Respuesta de límites no válida.') }
    }
    return { limits: { ...limits, reason: null } }
  } catch {
    return { error: tr('No se pudieron consultar los límites.') }
  }
}

export interface CatalogoUso {
  consultadoEn: string
  identidades: Partial<Record<CuentaUso, IdentidadUso>>
  antigravity?: { restante: string | null }
}

/** La clave es el espacio, nunca el orden de respuesta, el correo ni el alias.
 * Conservamos solo el dato público necesario. El catálogo del selector contiene además datos privados. */
export function catalogoDeUso(data: unknown): CatalogoUso | null {
  const d = data as Partial<RespuestaProveedores> | null
  if (!Array.isArray(d?.proveedores) || typeof d.consultadoEn !== 'string') return null
  const catalogo: CatalogoUso = { consultadoEn: d.consultadoEn, identidades: {} }
  const lista = d.proveedores.filter(p => p?.facturacion === 'suscripcion' && p.estado?.conectado === true)
  for (const id of CUENTAS_USO) {
    const candidatos = lista.filter(p => p.cuenta === id && p.harness === motorDeCuenta(id))
    if (candidatos.length !== 1) continue
    const p = candidatos[0]
    const otra = p.mismaCuentaQue && lista.find(o => o.id === p.mismaCuentaQue && o.harness === p.harness)
    catalogo.identidades[id] = {
      alias: typeof p.alias === 'string' && /^[\w.+-]{1,32}$/.test(p.alias) ? p.alias : null,
      compartida: otra && CUENTAS_USO.find(c => c !== id && c === otra.cuenta) || null,
    }
  }
  // El CLI de Google entrega un resumen de saldo, sin ventanas estructuradas ni hora de reinicio.
  const agy = lista.find(p => p.harness === 'antigravity' && p.cuenta === 'antigravity')
  if (agy) {
    const plan = agy.estado.plan
    const valido = typeof plan === 'string' && plan.split(' · ').every(f => /^[\w .-]{1,48} (?:100|\d\d?) % (?:diaria|semanal|daily|weekly)$/.test(f))
    catalogo.antigravity = { restante: valido ? plan : null }
  }
  return catalogo
}
