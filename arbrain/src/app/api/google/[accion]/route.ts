import { alDaemon, NOCACHE, soloAppCliente } from '@/lib/daemon-local'
import { ACCIONES_GOOGLE, cuerpoGoogle, esAccionGoogle } from '@/features/google/lib/rutas'

// Ajustes › Google de la edición cliente (16 dic 2026): la puerta de la pantalla al daemon (contrato v1, rutas /google/*).
//   GET  /api/google/estado
//   POST /api/google/conectar {permisos}       con el secreto de la app (X-Arbrain-Confirmar)
//   POST /api/google/cancelar
//   POST /api/google/probar {servicio}
//   POST /api/google/credencial {json}|{quitar} con el secreto de la app
//   POST /api/google/desconectar {permisos?}
// Solo la app de escritorio y con origen propio en lo que escribe. Ninguna respuesta trae tokens (lo garantiza el daemon).

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ accion: string }> }

async function pasar(request: Request, ctx: Ctx, metodo: 'GET' | 'POST') {
  const { accion } = await ctx.params
  if (!esAccionGoogle(accion) || ACCIONES_GOOGLE[accion].metodo !== metodo) return Response.json({ error: 'No existe.' }, { status: 404, headers: NOCACHE })
  const no = await soloAppCliente(request, metodo === 'POST')
  if (no) return no
  const def = ACCIONES_GOOGLE[accion]
  if (metodo === 'GET') return alDaemon(`/google/${accion}`, { plazoMs: def.plazoMs })
  const c = cuerpoGoogle(accion, await request.json().catch(() => null))
  if (!c.ok) return Response.json({ ok: false, code: c.code }, { status: 400, headers: NOCACHE })
  return alDaemon(`/google/${accion}`, { method: 'POST', body: JSON.stringify(c.cuerpo), confirmar: def.confirmar, plazoMs: def.plazoMs })
}

export async function GET(request: Request, ctx: Ctx) { return pasar(request, ctx, 'GET') }
export async function POST(request: Request, ctx: Ctx) { return pasar(request, ctx, 'POST') }
