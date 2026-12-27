/**
 * Google desde el chat con Codex como motor (edición cliente, 18 dic 2026). Codex no recibe servidores MCP en la
 * edición cliente (guardia-codex.ts), así que las mismas lecturas van como herramientas dinámicas `google_<nombre>`,
 * atendidas dentro del daemon con la misma conexión. La guardia las ve como `mcp__google__<nombre>`, igual que en
 * Claude: mismo veredicto, misma marca de contenido de afuera tras leer.
 */
import { googleMcpConfig } from './mcp-config.js'
import { HERRAMIENTAS_GOOGLE, textoParaModelo, type ResultadoAgente } from './lectura.js'

export const PREFIJO_GOOGLE_CODEX = 'google_'

/** Herramientas dinámicas para un hilo nuevo de Codex. Vacío fuera de la edición cliente o con el puente apagado. */
export function googleDynamicTools(env: NodeJS.ProcessEnv = process.env): { name: string; description: string; inputSchema: Record<string, unknown> }[] {
  if (!googleMcpConfig(env)) return []
  return HERRAMIENTAS_GOOGLE.map(h => ({ name: `${PREFIJO_GOOGLE_CODEX}${h.name}`, description: h.description, inputSchema: h.inputSchema }))
}

export interface GuardiaGoogle {
  herramientaGoogle: (nombre: string, args: unknown, signal?: AbortSignal) => Promise<{ ok: true } | { ok: false; razon: string }>
  despuesGoogle: (nombre: string, args: unknown) => Promise<void>
}

/** Corre una herramienta `google_*` de Codex: guardia antes, lectura en el daemon, marca de afuera después. */
export async function ejecutarGoogleCodex(tool: string, args: unknown, guardia: GuardiaGoogle | undefined, leer?: (nombre: string, args: unknown) => Promise<ResultadoAgente>, signal?: AbortSignal): Promise<{ text: string; error: boolean }> {
  const nombre = tool.slice(PREFIJO_GOOGLE_CODEX.length)
  // Sin guardia no hay lectura: estas herramientas solo existen bajo la guardia de la edición cliente.
  if (!guardia) return { text: 'Google desde el chat solo existe en la edición cliente.', error: true }
  const v = await guardia.herramientaGoogle(nombre, args ?? {}, signal)
  if (!v.ok) return { text: v.razon, error: true }
  const lector = leer ?? (async (n: string, a: unknown) => { const { conexionGoogle } = await import('./rutas.js'); return (await conexionGoogle()).agente(n, a) })
  const r = textoParaModelo(await lector(nombre, args ?? {}))
  await guardia.despuesGoogle(nombre, args ?? {})
  return r
}
