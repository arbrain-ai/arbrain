/**
 * Rutas de salud del servidor (23 nov 2026), en las dos ediciones. Ya pasó el Bearer.
 *  - GET  /salud/resumen        → diagnóstico por causa raíz (diagnostico.ts): sesión de Claude en vivo + foto del centinela.
 *  - POST /salud/claude/login   → lanza el login OFICIAL del CLI (`claude auth login`); el navegador se abre en esta
 *                                 máquina. Arbrain no ve la página, el código ni el token.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { diagnosticar } from './diagnostico.js'

type Enviar = (res: ServerResponse, status: number, data: unknown) => void

function fotoCentinela(storeDir: string): { problemas: string[]; revisadoEn: string | null } {
  try {
    const d = JSON.parse(readFileSync(join(storeDir, 'health_sentinel_state.json'), 'utf8')) as { problems?: unknown; checked_at?: unknown }
    const problemas = Array.isArray(d.problems) ? d.problems.filter((p): p is string => typeof p === 'string') : []
    const revisadoEn = typeof d.checked_at === 'number' ? new Date(d.checked_at * 1000).toISOString() : null
    return { problemas, revisadoEn }
  } catch { return { problemas: [], revisadoEn: null } }
}

export async function rutasSalud(req: IncomingMessage, res: ServerResponse, ruta: string, op: { storeDir: string; conPase: boolean; enviar: Enviar }): Promise<boolean> {
  if (req.method === 'GET' && ruta === '/salud/resumen') {
    const { detectarSuscripcion, estadoLogin } = await import('../cliente/suscripcion.js')
    const fresco = /[?&]fresco=1\b/.test(req.url ?? '')
    // Con llave de API el chat no depende de la sesión de Claude Code: no se mide para no alarmar de más.
    const conLlave = !!(process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_CODE_OAUTH_TOKEN)
    let claudeSesion: boolean | null = null
    if (!conLlave) {
      try { claudeSesion = (await detectarSuscripcion({ fresco })).sesion } catch { claudeSesion = null }
    }
    const foto = fotoCentinela(op.storeDir)
    op.enviar(res, 200, { ...diagnosticar({ claudeSesion, ...foto }), login: estadoLogin() })
    return true
  }
  if (req.method === 'POST' && ruta === '/salud/claude/login') {
    if (op.conPase) { op.enviar(res, 403, { error: 'Solo la app puede iniciar sesión.' }); return true }
    const { iniciarSesionClaude } = await import('../cliente/suscripcion.js')
    const login = iniciarSesionClaude()
    op.enviar(res, login.estado === 'fallo' ? 409 : 202, { login })
    return true
  }
  return false
}
