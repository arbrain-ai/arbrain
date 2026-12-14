/**
 * Proveedores Claude del selector (11 dic 2026): el Claude Agent SDK con una cuenta de suscripción. Estado y modelos
 * salen del catálogo vivo del CLI de esa cuenta (`accountInfo` + `initializationResult`), nunca de una lista a mano.
 */
import type { ModelInfo } from '@anthropic-ai/claude-agent-sdk'
import type { ClaudeCapabilities } from '../chat-runtime/claude-capabilities.js'
import { pinnedClaudeModel } from '../chat-runtime/claude-capabilities.js'
import { tr, trMarca } from '../i18n/tr.js'
import type { EstadoProveedor, FuenteProveedor, ModeloProveedor } from './tipos.js'

export interface LectorClaude { read(account: string): Promise<ClaudeCapabilities> }

/** «max» → «Max»; «Claude Ultra» → «Ultra» (la marca ya la dice el proveedor). El texto es el que da el CLI. */
export const nombrePlan = (plan: string | null | undefined): string | null => {
  const limpio = plan?.trim().replace(/^(claude|chatgpt)\s+/i, '').replace(/_/g, ' ')
  return limpio ? limpio.charAt(0).toUpperCase() + limpio.slice(1) : null
}

/** Una línea en español por familia; el nombre y los niveles siempre vienen del SDK. */
const LINEAS: Array<[RegExp, string]> = [
  [/opus/i, trMarca('El más capaz para el trabajo de todos los días')],
  [/fable/i, trMarca('Para lo más difícil y largo; gasta más suscripción')],
  [/sonnet/i, trMarca('Rápido para tareas de rutina')],
  [/haiku/i, trMarca('El más rápido, para respuestas cortas')],
]

/** «Opus 5.5 · Best for…» → «Opus 5.5»; «Custom model (claude-fable-5-2)» con displayName «Fable 5.2» → «Fable 5.2». */
export function nombreClaude(row: Pick<ModelInfo, 'displayName' | 'description'>): string {
  const antes = row.description?.split(' · ')[0]?.trim()
  if (antes && antes !== row.description && /\d/.test(antes)) return antes
  return row.displayName
}

/** Filas del SDK → modelos del selector. Sin alias sueltos ni la fila «default»: el id es el modelo fijo que corre. */
export function modelosClaude(models: ModelInfo[]): ModeloProveedor[] {
  const vistos = new Set<string>()
  const out: ModeloProveedor[] = []
  for (const row of models) {
    if (row.value === 'default') continue
    const id = pinnedClaudeModel(row) ?? row.value
    if (vistos.has(id)) continue
    vistos.add(id)
    const nombre = nombreClaude(row)
    const linea = LINEAS.find(([re]) => re.test(id))?.[1]
    out.push({
      id,
      nombre,
      ...(linea ? { descripcion: tr(linea) } : {}),
      esfuerzos: row.supportedEffortLevels ?? [],
      // La app arranca en «medium» (effort-control.ts) cuando el modelo lo anuncia.
      esfuerzoDefault: row.supportedEffortLevels?.includes('medium') ? 'medium' : row.supportedEffortLevels?.[0] ?? null,
      ...(row.supportsFastMode === true ? { velocidades: [{ id: 'standard', nombre: tr('Estándar') }, { id: 'fast', nombre: tr('Rápido') }] } : {}),
      ventana: /\[1m\]$/.test(id) ? 1_000_000 : null,
    })
  }
  return out
}

export function fuenteClaude(opciones: { id: string; cuenta: string; lector: LectorClaude }): FuenteProveedor {
  const { lector, cuenta } = opciones
  return {
    id: opciones.id,
    harness: 'claude',
    etiqueta: 'Claude',
    cuenta,
    facturacion: 'suscripcion',
    async estado(): Promise<EstadoProveedor> {
      const c = await lector.read(cuenta)
      return { conectado: true, plan: nombrePlan(c.identidad?.plan), detalle: c.identidad?.email ?? null }
    },
    async modelos() { return modelosClaude((await lector.read(cuenta)).models) },
  }
}
