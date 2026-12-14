/**
 * Proveedores ChatGPT del selector (11 dic 2026): el Codex App Server con un login de ChatGPT. El plan y el correo
 * salen de `account/read`; los modelos, sus niveles de esfuerzo y sus velocidades, de `model/list`. Nada a mano:
 * lo que OpenAI publique hoy (p. ej. GPT-6.3 Astra) aparece sin tocar código.
 */
import type { RuntimeModel } from '../chat-runtime/codex-pool.js'
import { nearestEffort } from '../chat-runtime/effort-control.js'
import { tr } from '../i18n/tr.js'
import { nombrePlan } from './claude.js'
import type { EstadoProveedor, FuenteProveedor, ModeloProveedor } from './tipos.js'

export interface LectorCodex {
  cuenta(account: string): Promise<{ tipo: string | null; email: string | null; plan: string | null }>
  models(account: string): Promise<RuntimeModel[]>
}

/** `priority` es el único nivel de servicio que el chat sabe pedir (el interruptor «fast» de la conversación). */
export function modelosCodex(models: RuntimeModel[]): ModeloProveedor[] {
  return models.map(m => {
    const rapido = m.serviceTiers.find(t => t.id === 'priority')
    return {
      id: m.value,
      nombre: m.displayName,
      ...(m.description ? { descripcion: m.description } : {}),
      esfuerzos: m.supportedEfforts,
      // La app arranca en «medium» o el nivel anunciado más cercano (codex-pool.resolveSelection).
      esfuerzoDefault: nearestEffort(m.supportedEfforts) ?? m.defaultEffort,
      ...(rapido ? { velocidades: [{ id: 'standard', nombre: tr('Estándar') }, { id: 'fast', nombre: tr('Rápido') }] } : {}),
      ventana: m.contextWindow,
    }
  })
}

export function fuenteChatGpt(opciones: { id: string; cuenta: string; lector: LectorCodex }): FuenteProveedor {
  const { lector, cuenta } = opciones
  return {
    id: opciones.id,
    harness: 'codex',
    etiqueta: 'ChatGPT',
    cuenta,
    facturacion: 'suscripcion',
    async estado(): Promise<EstadoProveedor> {
      const c = await lector.cuenta(cuenta)
      if (c.tipo !== 'chatgpt') return { conectado: false, plan: null, detalle: tr('Codex no tiene un login de ChatGPT en esta cuenta.'), accion: { etiqueta: tr('Iniciar sesión'), comando: 'codex login' } }
      return { conectado: true, plan: nombrePlan(c.plan), detalle: c.email }
    },
    async modelos() { return modelosCodex(await lector.models(cuenta)) },
  }
}
