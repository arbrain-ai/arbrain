/**
 * Servidor MCP por stdio `google` del chat de la edición cliente (18 dic 2026). JSON-RPC por líneas, como la Cabina.
 *
 * No toca Google ni tokens: cada llamada va al daemon (`POST /google/agente`, con el pase de agente) y el daemon lee
 * con la conexión que la persona aprobó en Ajustes. Lo que vuelve ya viene recortado; aquí se envuelve como contenido
 * de terceros (`textoParaModelo`). Herramientas: `lectura.ts › HERRAMIENTAS_GOOGLE` (todas de solo lectura).
 */
import { createInterface } from 'node:readline'
import { HERRAMIENTAS_GOOGLE, detalleParaAgente, textoParaModelo, type ResultadoAgente } from './lectura.js'

type Msg = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> }
export type Llamar = (herramienta: string, args: unknown) => Promise<ResultadoAgente>

/** Llamada real al daemon. `fetcher` y `env` inyectables para las pruebas. */
export function llamarDaemon(env: NodeJS.ProcessEnv = process.env, fetcher: typeof fetch = fetch): Llamar {
  return async (herramienta, args) => {
    const puerto = env.MC_SERVER_PORT, pase = env.ARBRAIN_PASE_AGENTE
    if (!puerto || !/^\d+$/.test(puerto) || !pase) return { ok: false, herramienta, code: 'sin_daemon', detalle: detalleParaAgente('sin_daemon') }
    try {
      const r = await fetcher(`http://127.0.0.1:${puerto}/google/agente`, { method: 'POST', headers: { Authorization: `Bearer ${pase}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ herramienta, args: args ?? {} }), signal: AbortSignal.timeout(60_000) })
      const j = await r.json().catch(() => null) as ResultadoAgente | null
      if (!r.ok || !j || typeof j.ok !== 'boolean') return { ok: false, herramienta, code: 'sin_daemon', detalle: detalleParaAgente('sin_daemon') }
      return j
    } catch { return { ok: false, herramienta, code: 'sin_daemon', detalle: detalleParaAgente('sin_daemon') } }
  }
}

export const herramientasMcp = () => HERRAMIENTAS_GOOGLE.map(h => ({ name: h.name, description: h.description, inputSchema: h.inputSchema, annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true } }))

export async function handle(msg: Msg, llamar: Llamar): Promise<Record<string, unknown> | null> {
  const { id, method, params } = msg
  if (id === undefined || id === null) return null
  if (method === 'initialize') return { id, result: { protocolVersion: typeof params?.protocolVersion === 'string' ? params.protocolVersion : '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'google', version: '1.0.0' } } }
  if (method === 'ping') return { id, result: {} }
  if (method === 'tools/list') return { id, result: { tools: herramientasMcp() } }
  if (method === 'tools/call') {
    const r = textoParaModelo(await llamar(String(params?.name ?? ''), params?.arguments))
    return { id, result: { content: [{ type: 'text', text: r.text }], isError: r.error } }
  }
  return { id, error: { code: -32601, message: `Método no soportado: ${method}` } }
}

if (process.argv[1] && /google[\\/]mcp-stdio\.(js|ts)$/.test(process.argv[1])) {
  const llamar = llamarDaemon()
  const send = (payload: Record<string, unknown>) => { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...payload }) + '\n') }
  const rl = createInterface({ input: process.stdin })
  rl.on('line', line => {
    if (!line.trim()) return
    let msg: Msg
    try { msg = JSON.parse(line) } catch { send({ id: null, error: { code: -32700, message: 'JSON inválido' } }); return }
    void handle(msg, llamar).then(reply => { if (reply) send(reply) })
  })
  rl.on('close', () => process.exit(0))
}
