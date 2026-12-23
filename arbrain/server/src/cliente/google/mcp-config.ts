/**
 * Config MCP (JSON puro, estable entre turnos) del servidor `google` del chat de la edición cliente (18 dic 2026).
 * Mismo patrón que la Cabina y las manos: el Node del daemon y su `dist` (o el fuente con tsx en desarrollo).
 *
 * Solo edición cliente: la instalación original sigue con `gog` y sin este servidor. `ARBRAIN_GOOGLE_CHAT=0` lo apaga.
 * El hijo no recibe tokens de Google: habla con el daemon por `/google/agente` con el pase de agente que hereda del CLI
 * (`cofre.ts`), igual que el MCP de manos.
 */
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { esEdicionCliente } from '../../edicion.js'

export type ConfigMcp = { type: 'stdio'; command: string; args: string[]; env: Record<string, string> }

export function googleMcpConfig(env: NodeJS.ProcessEnv = process.env, existe: (ruta: string) => boolean = existsSync): ConfigMcp | null {
  if (!esEdicionCliente(env) || env.ARBRAIN_GOOGLE_CHAT === '0') return null
  const e: Record<string, string> = { ARBRAIN_EDICION: 'cliente' }
  if (env.MC_SERVER_PORT) e.MC_SERVER_PORT = env.MC_SERVER_PORT
  const compilado = fileURLToPath(new URL('./mcp-stdio.js', import.meta.url))
  if (existe(compilado)) return { type: 'stdio', command: process.execPath, args: [compilado], env: e }
  const fuente = fileURLToPath(new URL('./mcp-stdio.ts', import.meta.url))
  if (existe(fuente)) return { type: 'stdio', command: process.execPath, args: ['--import', 'tsx', fuente], env: e }
  return null
}
